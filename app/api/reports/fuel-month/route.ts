import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// A month of fuel, by grade, plus where each tank stands right now.
//
// The gallons come from the tank readings rather than the register: a store
// without a POS feed still sticks its tanks, and the reading is the figure a
// manager already writes down every morning.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const start = p.get("start") || "";
  const end = p.get("end") || "";
  if (!start || !end) return NextResponse.json({ error: "start and end are required" }, { status: 400 });

  const storeId = session.storeId;

  const [tanks, readings, purchases] = await Promise.all([
    prisma.fuelTank.findMany({ where: { storeId, active: true }, orderBy: { tankNumber: "asc" } }),
    prisma.tankReading.findMany({
      where: { storeId, date: { gte: start, lte: end } },
      include: { tank: true },
      orderBy: { date: "asc" },
    }),
    prisma.fuelPurchase.findMany({
      where: { storeId, date: { gte: start, lte: end } },
      include: { lines: true },
      orderBy: { date: "asc" },
    }),
  ]);

  // The latest reading each tank has, whenever it was taken — a tank stuck
  // last Tuesday still tells you what is in the ground today, and showing
  // nothing because the window happens to miss it would be worse.
  const latest = await prisma.tankReading.findMany({
    where: { storeId, tankId: { in: tanks.map((t) => t.id) } },
    orderBy: { date: "desc" },
    take: Math.max(tanks.length * 4, 8),
  });
  const latestByTank = new Map<string, (typeof latest)[number]>();
  for (const r of latest) if (!latestByTank.has(r.tankId)) latestByTank.set(r.tankId, r);

  // Delivery cost now carries a grade, because the bill of lading does.
  // What the load cost in total is still the header roll-up; what a gallon
  // of regular cost comes off the line.
  const deliveredCost = purchases.reduce((s, x) => s + x.amount + x.taxes + x.freight, 0);
  const deliveredGallonsInvoiced = purchases.reduce((s, x) => s + x.netGallons, 0);
  const costPerGallon = deliveredGallonsInvoiced > 0 ? deliveredCost / deliveredGallonsInvoiced : null;

  // Cost and invoiced gallons per grade, from the delivery lines.
  const buyByGrade = new Map<string, { gallons: number; cost: number }>();
  for (const p of purchases) {
    for (const l of p.lines) {
      const cur = buyByGrade.get(l.grade) ?? { gallons: 0, cost: 0 };
      cur.gallons += l.netGallons;
      cur.cost += l.amount + l.taxFreight;
      buyByGrade.set(l.grade, cur);
    }
  }
  // Whether every delivery in the window was broken out by grade. A month
  // that is half itemised would give half the grades a cost and leave the
  // rest at nothing, which reads as a margin rather than a gap.
  const invoicedGallons = [...buyByGrade.values()].reduce((t, g) => t + g.gallons, 0);
  const itemised = deliveredGallonsInvoiced === 0 || invoicedGallons >= deliveredGallonsInvoiced - 0.5;

  const grades = new Map<
    string,
    {
      grade: string;
      tanks: number[];
      capacity: number;
      opening: number;
      delivered: number;
      sold: number;
      actual: number | null;
      variance: number;
      /** Net gallons invoiced for this grade, and what they cost landed. */
      boughtGallons: number;
      boughtCost: number;
      costPerGallon: number | null;
      /** What the gallons that went out of the pump cost to buy. */
      soldAtCost: number | null;
      days: { date: string; opening: number; delivered: number; sold: number; actual: number; variance: number }[];
    }
  >();

  const emptyGrade = (grade: string) => ({
    grade,
    tanks: [] as number[],
    capacity: 0,
    opening: 0,
    delivered: 0,
    sold: 0,
    actual: null as number | null,
    variance: 0,
    boughtGallons: 0,
    boughtCost: 0,
    costPerGallon: null as number | null,
    soldAtCost: null as number | null,
    days: [] as { date: string; opening: number; delivered: number; sold: number; actual: number; variance: number }[],
  });

  for (const t of tanks) {
    const g = grades.get(t.grade) ?? emptyGrade(t.grade);
    g.tanks.push(t.tankNumber);
    g.capacity += t.capacity;
    grades.set(t.grade, g);
  }

  // A grade that was delivered but has no tank behind it still cost money.
  // Building this list out of the tanks alone is how an itemised month
  // quietly loses a line: the header keeps counting the gallons and the
  // cost attaches to nothing, so every other grade's margin reads wide.
  for (const grade of buyByGrade.keys()) {
    if (!grades.has(grade)) grades.set(grade, emptyGrade(grade));
  }

  const dayKey = new Map<string, Map<string, { date: string; opening: number; delivered: number; sold: number; actual: number; variance: number }>>();
  for (const r of readings) {
    const grade = r.tank.grade;
    const g = grades.get(grade);
    if (!g) continue;
    g.delivered += r.deliveredGallons;
    g.sold += r.soldGallons;
    g.variance += r.variance;

    const byDate = dayKey.get(grade) ?? new Map();
    const row = byDate.get(r.date) ?? { date: r.date, opening: 0, delivered: 0, sold: 0, actual: 0, variance: 0 };
    row.opening += r.openGallons;
    row.delivered += r.deliveredGallons;
    row.sold += r.soldGallons;
    row.actual += r.actualGallons;
    row.variance += r.variance;
    byDate.set(r.date, row);
    dayKey.set(grade, byDate);
  }

  for (const [grade, byDate] of dayKey) {
    const g = grades.get(grade);
    if (!g) continue;
    g.days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    g.opening = g.days[0]?.opening ?? 0;
    g.actual = g.days[g.days.length - 1]?.actual ?? null;
  }

  // Cost per grade, and what the gallons sold cost to buy. Only where the
  // deliveries were itemised — a grade with no line against it has no cost,
  // and zero would read as free fuel.
  for (const [grade, g] of grades) {
    const buy = buyByGrade.get(grade);
    if (!buy || buy.gallons <= 0) continue;
    g.boughtGallons = buy.gallons;
    g.boughtCost = buy.cost;
    g.costPerGallon = buy.cost / buy.gallons;
    g.soldAtCost = g.sold * g.costPerGallon;
  }

  return NextResponse.json({
    range: { start, end },
    grades: [...grades.values()].sort((a, b) => a.grade.localeCompare(b.grade)),
    tanks: tanks.map((t) => {
      const r = latestByTank.get(t.id);
      return {
        id: t.id,
        tankNumber: t.tankNumber,
        grade: t.grade,
        capacity: t.capacity,
        gallons: r?.actualGallons ?? null,
        date: r?.date ?? null,
        variance: r?.variance ?? 0,
        // Null capacity means nobody has said how big the tank is, and a
        // percentage of an unknown is not a number worth drawing.
        pct: t.capacity > 0 && r ? Math.max(0, Math.min(100, (r.actualGallons / t.capacity) * 100)) : null,
      };
    }),
    purchases: {
      cost: deliveredCost,
      gallons: deliveredGallonsInvoiced,
      costPerGallon,
      // Whether every drop in the window was broken out by grade. The screen
      // says so rather than letting a half-itemised month look complete.
      itemised,
      invoicedGallons,
    },
  });
}
