import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { asTaxClass, backOutTax, resolveRates, taxOn, type TaxClass } from "@/lib/tax/rates";
import { classTax, daySheetTotals, departmentKey } from "@/lib/modules/daySheet";
import { sheetLinesFor } from "@/lib/modules/sheetLines";

// What a sales tax return actually asks for: gross sales, minus exempt and
// non-taxable sales, times the rate — and then how that compares to what the
// registers actually collected. The gap is the number worth looking at. It is
// normally pennies from rounding; when it isn't, either a department is
// flagged wrong or the register is set to the wrong rate, and both cost money
// every day they go unnoticed.

function classOf(raw: string | undefined, taxableFlag: boolean): TaxClass {
  const chosen = asTaxClass(raw);
  if (chosen) return chosen;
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

  const [store, departments, posDays, sales, sheetLines, sheetEntries, sheets] = await Promise.all([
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
    // The close-out sheet. Each of its sales lines carries its department's
    // tax class, which is a real split rather than the whole-day estimate
    // this route had to fall back on for hand-entered days.
    sheetLinesFor(storeId),
    prisma.daySheetEntry.findMany({ where: { storeId, date: range } }),
    prisma.daySheet.findMany({ where: { storeId, date: range }, select: { date: true, salesTaxOverride: true } }),
  ]);

  const rates = resolveRates(store);
  const inclusive = store.taxIncludedInSales;

  // Department names are matched case- and space-insensitively — registers
  // write "Non Tax Sales" where Setup says "Non-Tax Sales".
  const norm = departmentKey;
  const classByName = new Map(departments.map((d) => [norm(d.name), d.taxClass]));

  const byClass: Record<TaxClass, number> = { STANDARD: 0, FOOD: 0, FUEL: 0, EXEMPT: 0 };
  const byDept = new Map<string, { name: string; taxClass: TaxClass; base: number; tax: number; mapped: boolean }>();
  const days: {
    date: string;
    basis: "register" | "manual" | "sheet";
    taxableBase: number;
    taxDue: number;
    taxCollected: number;
    variance: number;
  }[] = [];

  const salesByDate = new Map(sales.map((s) => [s.date, s]));
  const typedTax = new Map(sheets.map((s) => [s.date, s.salesTaxOverride ?? undefined]));
  let sheetUnmeasured = 0;
  const unmapped = new Map<string, string>();
  const unclassed = new Set<string>();

  /* Groceries are only part of the taxable base where the state taxes them.
     Counting them at 0% said "tax due on $5,000 taxable" to a store whose
     return should say $3,000. */
  const isTaxed = (cls: TaxClass) => cls === "STANDARD" || (cls === "FOOD" && rates.food > 0);

  // By name AND class: one name can be on the sheet as one class and come off
  // the register as another, and one row could only show one of them.
  function addDept(name: string, taxClass: TaxClass, base: number, tax: number, mapped: boolean) {
    const key = `${norm(name)}|${taxClass}`;
    const agg = byDept.get(key) ?? { name, taxClass, base: 0, tax: 0, mapped };
    agg.base += base;
    agg.tax += tax;
    agg.mapped = agg.mapped && mapped;
    byDept.set(key, agg);
  }
  const seen = new Set<string>();

  /* -------------------------------------------------------
     Days closed out on the sheet.

     Taken first, for the same reason the rest of the app takes a hand-entered
     close-out over the register feed: somebody looked at the day. The sheet
     splits its sales by tax class per line, so unlike the DailySale
     fallback further down this is a real base, not an assumption that
     everything was standard-rated.
  ------------------------------------------------------- */
  const amountsByDate = new Map<string, Record<string, number>>();
  for (const e of sheetEntries) {
    const m = amountsByDate.get(e.date) ?? {};
    m[e.lineId] = e.amount;
    amountsByDate.set(e.date, m);
  }
  for (const [date, amounts] of amountsByDate) {
    const t = daySheetTotals(sheetLines, amounts);
    if (t.empty) continue;
    seen.add(date);

    let base = 0;
    let due = 0;
    for (const cls of Object.keys(byClass) as TaxClass[]) {
      const c = classTax(t.salesByClass[cls], cls, rates, inclusive);
      byClass[cls] += c.base;
      if (isTaxed(cls)) base += c.base;
      due += c.tax;
    }
    for (const l of sheetLines) {
      if (l.section !== "SALES" || !l.active || !amounts[l.id]) continue;
      const c = classTax(l.negative ? -amounts[l.id] : amounts[l.id], l.taxClass, rates, inclusive);
      addDept(l.name, l.taxClass, c.base, c.tax, l.departmentId !== null);
      if (l.departmentId === null) unclassed.add(l.name);
    }
    const collected = typedTax.get(date) ?? salesByDate.get(date)?.salesTax;

    days.push({
      date,
      basis: "sheet",
      taxableBase: r2(base),
      taxDue: r2(due),
      // What the register collected is only known if somebody typed it.
      // Reporting a zero otherwise would show the day as a variance the size
      // of the whole liability, so it stands at the tax due, and the
      // response counts those days so the screen can say so.
      taxCollected: r2(collected ?? due),
      variance: r2((collected ?? due) - due),
    });
    if (collected === undefined) sheetUnmeasured++;
  }

  for (const day of posDays) {
    if (seen.has(day.businessDate)) continue;
    seen.add(day.businessDate);
    let dayDue = 0;
    let dayBase = 0;

    for (const d of day.departments) {
      const cls = classOf(classByName.get(norm(d.name)), d.taxable);
      const { base, tax } = classTax(d.amount, cls, rates, inclusive);

      byClass[cls] += base;
      if (isTaxed(cls)) dayBase += base;
      dayDue += tax;

      const mapped = classByName.has(norm(d.name));
      addDept(d.name, cls, base, tax, mapped);
      if (!mapped) unmapped.set(norm(d.name), d.name);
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

  const taxableBase = r2(byClass.STANDARD + (isTaxed("FOOD") ? byClass.FOOD : 0));
  const grossSales = r2(byClass.STANDARD + byClass.FOOD + byClass.FUEL + byClass.EXEMPT);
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
      sheetUnmeasured,
    },
    departments: [...byDept.values()]
      .map((d) => ({ ...d, base: r2(d.base), tax: r2(d.tax) }))
      .sort((a, b) => b.base - a.base),
    days,
    // Departments the register reported that Setup has never seen. Each one is
    // being taxed on a guess until someone assigns it a class.
    unmapped: [...unmapped.values()],
    // Close-out departments nobody has picked a class for yet.
    unclassed: [...unclassed],
  });
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
