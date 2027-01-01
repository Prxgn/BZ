import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { TANK_GRADES, lastCostPerGallon, readingEnd } from "@/lib/modules/fuel";
import { daysBetween, fuelBook } from "@/lib/modules/fuelBook";

/**
 * The fuel book for a window of days: bought, sold, in the ground and what
 * a gallon made, a day a row and a grade a block.
 *
 * It only reads, and stores nothing. The route gathers what is on file —
 * every question named to the signed-in store — and `fuelBook` does the
 * arithmetic, where it can be checked without a database.
 */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const start = p.get("start") || "";
  const end = p.get("end") || "";
  const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!isDay(start) || !isDay(end) || end < start) {
    return NextResponse.json({ error: "start and end are required" }, { status: 400 });
  }

  const storeId = session.storeId;
  const lineFields = { grade: true, grossGallons: true, netGallons: true, amount: true, taxFreight: true } as const;

  const [store, tanks, readings, sales, deliveries] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { midPremiumShare: true } }),
    prisma.fuelTank.findMany({ where: { storeId }, orderBy: { tankNumber: "asc" }, select: { id: true, grade: true } }),
    prisma.tankReading.findMany({
      where: { storeId, date: { gte: start, lte: end } },
      select: { tankId: true, date: true, openGallons: true, deliveredGallons: true, soldGallons: true, actualGallons: true },
    }),
    prisma.daySheetFuel.findMany({
      where: { storeId, date: { gte: start, lte: end } },
      select: { date: true, grade: true, gallons: true, amount: true },
    }),
    prisma.fuelPurchase.findMany({
      where: { storeId, date: { gte: start, lte: end } },
      orderBy: { date: "asc" },
      select: { date: true, lines: { select: lineFields } },
    }),
  ]);

  /* What the window opens on. Each tank's last reading before it, and each
     grade's last priced delivery before it — one question apiece, so a tank
     or a grade that has been quiet for months is still found. */
  const [earlier, priced] = await Promise.all([
    Promise.all(
      tanks.map((t) =>
        prisma.tankReading.findFirst({
          where: { storeId, tankId: t.id, date: { lt: start } },
          orderBy: { date: "desc" },
          select: { openGallons: true, deliveredGallons: true, soldGallons: true, actualGallons: true },
        })
      )
    ),
    Promise.all(
      TANK_GRADES.map(([grade]) =>
        prisma.fuelPurchase.findFirst({
          where: { storeId, date: { lt: start }, lines: { some: { grade, netGallons: { gt: 0 }, amount: { gt: 0 } } } },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          select: { date: true, lines: { select: lineFields } },
        })
      )
    ),
  ]);

  const carried: Record<string, number | null> = {};
  tanks.forEach((t, i) => {
    const before = earlier[i];
    carried[t.id] = before ? readingEnd(before) : null;
  });
  const costBefore: Record<string, number | null> = {};
  TANK_GRADES.forEach(([grade], i) => {
    const d = priced[i];
    costBefore[grade] = d ? lastCostPerGallon([d], grade)?.perGallon ?? null : null;
  });

  return NextResponse.json({
    range: { start, end },
    book: fuelBook({
      days: daysBetween(start, end),
      share: store?.midPremiumShare ?? null,
      tanks,
      carried,
      costBefore,
      readings,
      sales,
      deliveries,
    }),
  });
}
