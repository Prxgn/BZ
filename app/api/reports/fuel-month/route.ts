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
    prisma.fuelPurchase.findMany({ where: { storeId, date: { gte: start, lte: end } }, orderBy: { date: "asc" } }),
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

  // Delivery cost has no grade on it — a fuel invoice covers a drop that may
  // fill more than one tank. Rather than invent a split, the cost per gallon
  // for the window is applied to each grade's delivered gallons, and the
  // response says that is what happened.
  const deliveredCost = purchases.reduce((s, x) => s + x.amount + x.taxes + x.freight, 0);
  const deliveredGallonsInvoiced = purchases.reduce((s, x) => s + x.netGallons, 0);
  const costPerGallon = deliveredGallonsInvoiced > 0 ? deliveredCost / deliveredGallonsInvoiced : null;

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
      days: { date: string; opening: number; delivered: number; sold: number; actual: number; variance: number }[];
    }
  >();

  for (const t of tanks) {
    const g = grades.get(t.grade) ?? {
      grade: t.grade,
      tanks: [],
      capacity: 0,
      opening: 0,
      delivered: 0,
      sold: 0,
      actual: null,
      variance: 0,
      days: [],
    };
    g.tanks.push(t.tankNumber);
    g.capacity += t.capacity;
    grades.set(t.grade, g);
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
      // So the screen can say the per-grade cost is apportioned rather than
      // invoiced, instead of presenting an estimate as a fact.
      apportioned: true,
    },
  });
}
