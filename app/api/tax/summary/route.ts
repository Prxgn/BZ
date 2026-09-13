import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { backOutTax, rateForClass, resolveRates, taxOn, type TaxClass } from "@/lib/tax/rates";

// What a sales tax return actually asks for: gross sales, minus exempt and
// non-taxable sales, times the rate — and then how that compares to what the
// registers actually collected. The gap is the number worth looking at. It is
// normally pennies from rounding; when it isn't, either a department is
// flagged wrong or the register is set to the wrong rate, and both cost money
// every day they go unnoticed.

const VALID: TaxClass[] = ["STANDARD", "FOOD", "FUEL", "EXEMPT"];

function classOf(raw: string | undefined, taxableFlag: boolean): TaxClass {
  if (raw && (VALID as string[]).includes(raw)) return raw as TaxClass;
  // No mapped department: fall back to whatever the register said. It's a
  // worse answer than a real tax class, but it beats assuming.
  return taxableFlag ? "STANDARD" : "EXEMPT";
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const start = p.get("start") || "";
  const end = p.get("end") || "";
  if (!start || !end) return NextResponse.json({ error: "start and end are required" }, { status: 400 });

  const storeId = session.storeId;
  const range = { gte: start, lte: end };

  const [store, departments, posDays, sales] = await Promise.all([
    prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { taxState: true, stateRateOverride: true, localRate: true, localFoodRate: true, taxIncludedInSales: true },
    }),
    prisma.department.findMany({ where: { storeId }, select: { name: true, taxClass: true } }),
    prisma.posDay.findMany({
      where: { storeId, businessDate: range },
      include: { departments: true, fuel: true },
      orderBy: { businessDate: "asc" },
    }),
    prisma.dailySale.findMany({ where: { storeId, date: range }, orderBy: { date: "asc" } }),
  ]);

  const rates = resolveRates(store);
  const inclusive = store.taxIncludedInSales;

  // Department names are matched case- and space-insensitively — registers
  // write "Non Tax Sales" where Setup says "Non-Tax Sales".
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const classByName = new Map(departments.map((d) => [norm(d.name), d.taxClass]));

  const byClass: Record<TaxClass, number> = { STANDARD: 0, FOOD: 0, FUEL: 0, EXEMPT: 0 };
  const byDept = new Map<string, { name: string; taxClass: TaxClass; base: number; tax: number; mapped: boolean }>();
  const days: {
    date: string;
    basis: "register" | "manual";
    taxableBase: number;
    taxDue: number;
    taxCollected: number;
    variance: number;
  }[] = [];

  const salesByDate = new Map(sales.map((s) => [s.date, s]));
  const seen = new Set<string>();

  for (const day of posDays) {
    seen.add(day.businessDate);
    let dayDue = 0;
    let dayBase = 0;

    for (const d of day.departments) {
      const cls = classOf(classByName.get(norm(d.name)), d.taxable);
      const rate = rateForClass(cls, rates);
      const { base, tax: embedded } = inclusive ? backOutTax(d.amount, rate) : { base: d.amount, tax: 0 };
      const tax = inclusive ? embedded : taxOn(base, rate);

      byClass[cls] += base;
      if (cls === "STANDARD" || cls === "FOOD") {
        dayBase += base;
        dayDue += tax;
      }

      const key = norm(d.name);
      const agg = byDept.get(key) ?? {
        name: d.name,
        taxClass: cls,
        base: 0,
        tax: 0,
        mapped: classByName.has(key),
      };
      agg.base += base;
      agg.tax += tax;
      byDept.set(key, agg);
    }

    // Fuel is outside the sales tax base but still part of gross sales.
    byClass.FUEL += day.fuel.reduce((s, f) => s + f.amount, 0);

    const collected = day.taxTotal || salesByDate.get(day.businessDate)?.salesTax || 0;
    days.push({
      date: day.businessDate,
      basis: "register",
      taxableBase: r2(dayBase),
      taxDue: r2(dayDue),
      taxCollected: r2(collected),
      variance: r2(collected - dayDue),
    });
  }

  // Days closed out by hand have no department breakdown, so the whole of
  // inside sales is treated as standard-rated. That's an estimate, and the
  // response says so rather than letting it pass as a computed figure.
  for (const s of sales) {
    if (seen.has(s.date)) continue;
    const rate = rates.standard;
    const { base } = inclusive ? backOutTax(s.insideSales, rate) : { base: s.insideSales };
    const due = taxOn(base, rate);
    byClass.STANDARD += base;
    byClass.FUEL += s.fuelSales;
    days.push({
      date: s.date,
      basis: "manual",
      taxableBase: r2(base),
      taxDue: r2(due),
      taxCollected: r2(s.salesTax),
      variance: r2(s.salesTax - due),
    });
  }

  days.sort((a, b) => a.date.localeCompare(b.date));

  const taxableBase = r2(byClass.STANDARD + byClass.FOOD);
  const grossSales = r2(taxableBase + byClass.FUEL + byClass.EXEMPT);
  const taxDue = r2(days.reduce((s, d) => s + d.taxDue, 0));
  const taxCollected = r2(days.reduce((s, d) => s + d.taxCollected, 0));

  return NextResponse.json({
    configured: Boolean(store.taxState),
    rates: {
      stateCode: rates.stateCode,
      stateName: rates.state?.name ?? null,
      standard: rates.standard,
      food: rates.food,
      note: rates.note,
    },
    totals: {
      grossSales,
      taxableBase,
      standardBase: r2(byClass.STANDARD),
      foodBase: r2(byClass.FOOD),
      exemptSales: r2(byClass.EXEMPT),
      fuelSales: r2(byClass.FUEL),
      taxDue,
      taxCollected,
      variance: r2(taxCollected - taxDue),
      daysCounted: days.length,
      manualDays: days.filter((d) => d.basis === "manual").length,
    },
    departments: [...byDept.values()]
      .map((d) => ({ ...d, base: r2(d.base), tax: r2(d.tax) }))
      .sort((a, b) => b.base - a.base),
    days,
    // Departments the register reported that Setup has never seen. Each one is
    // being taxed on a guess until someone assigns it a class.
    unmapped: [...byDept.values()].filter((d) => !d.mapped).map((d) => d.name),
  });
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
