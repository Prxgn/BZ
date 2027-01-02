import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { PACE_LOOK_BACK, dayShift, factsSince, gallonsIn, readingEnd, sellingPace } from "@/lib/modules/fuel";

/**
 * One day on the forecourt, gathered in one call.
 *
 * The four figures a fuel day is read by — begin, sold, delivered, end —
 * come from three different places: the tanks say how big they are, the
 * readings say what was in them, and the day sheet says what went through
 * the pump and for how much. A screen that fetched those separately would
 * paint three times and show a half-built strip in between.
 *
 * It returns the pieces rather than the answer. The arithmetic lives in
 * lib/modules/fuel.ts where it can be tested without a database, and this
 * route exists only so the client asks once.
 *
 * Tanks come back whether or not anybody read them today. A grade with no
 * reading is a grade nobody has counted yet, which is a thing the screen
 * should say — not a grade to leave off it.
 */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date") ?? "";
  // A day, and nothing else: it is compared as text further down.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date is required" }, { status: 400 });

  const [tanks, readings, store] = await Promise.all([
    prisma.fuelTank.findMany({
      where: { storeId: session.storeId },
      orderBy: { tankNumber: "asc" },
      select: { id: true, tankNumber: true, grade: true, capacity: true },
    }),
    prisma.tankReading.findMany({
      where: { storeId: session.storeId, date },
      select: {
        tankId: true,
        openGallons: true,
        deliveredGallons: true,
        soldGallons: true,
        actualGallons: true,
      },
    }),
    prisma.store.findUnique({ where: { id: session.storeId }, select: { midPremiumShare: true } }),
  ]);

  const byTank = new Map(readings.map((r) => [r.tankId, r]));

  /* What each tank held at its last reading before this day, and what the
     tanker left on it. Both are on file already; without them every day
     started from an empty tank and a delivery had to be typed twice. One
     question a tank rather than one for the lot: a tank last read a month
     ago must not fall off the end of a list the busy tanks filled. */
  const earlier = await Promise.all(
    tanks.map((t) =>
      prisma.tankReading.findFirst({
        where: { storeId: session.storeId, tankId: t.id, date: { lt: date } },
        orderBy: { date: "desc" },
        select: { date: true, openGallons: true, deliveredGallons: true, soldGallons: true, actualGallons: true },
      })
    )
  );

  /* A reading accounts for everything since the one before it, so the
     loads and the close-outs are read back to the oldest of those last
     readings, and at least far enough for the pace a grade is selling at.
     Only a tank last read long ago reaches far back, and it has to: those
     are the gallons its next reading must explain. */
  const lastReads = earlier.map((r) => r?.date).filter((d): d is string => Boolean(d));
  const paceFrom = dayShift(date, -PACE_LOOK_BACK);
  const from = [paceFrom, ...lastReads].sort()[0];
  const [loads, closeOuts] = await Promise.all([
    prisma.fuelPurchase.findMany({
      where: { storeId: session.storeId, date: { gt: from, lte: date } },
      select: { date: true, lines: { select: { grade: true, grossGallons: true, netGallons: true, amount: true, taxFreight: true } } },
    }),
    prisma.daySheetFuel.findMany({
      where: { storeId: session.storeId, date: { gt: from, lte: date } },
      select: { date: true, grade: true, gallons: true, amount: true },
    }),
  ]);
  const deliveries = loads.filter((d) => d.date === date);
  const pump = closeOuts.filter((p) => p.date === date);
  const cameIn = loads.flatMap((d) => Object.entries(gallonsIn([d])).map(([grade, gallons]) => ({ date: d.date, grade, gallons })));
  const facts = factsSince(
    tanks.map((t, i) => ({ id: t.id, grade: t.grade, carried: earlier[i] ? readingEnd(earlier[i]!) : null, lastRead: earlier[i]?.date ?? null })),
    date,
    cameIn,
    closeOuts,
    store?.midPremiumShare ?? null
  );

  return NextResponse.json({
    date,
    // One row per tank, with the day's reading folded in — zeroed where
    // nobody has read it, and flagged so the screen can say which it is.
    tanks: tanks.map((t, i) => {
      const r = byTank.get(t.id);
      const before = earlier[i];
      return {
        tankId: t.id,
        tankNumber: t.tankNumber,
        grade: t.grade,
        capacity: t.capacity,
        read: Boolean(r),
        // Null when it has never been read: unknown, which is not empty.
        carried: before ? readingEnd(before) : null,
        // Since that reading, where they can be said of this one tank.
        since: facts[t.id]?.since ?? null,
        cameIn: facts[t.id]?.delivered ?? null,
        pumped: facts[t.id]?.sold ?? null,
        openGallons: r?.openGallons ?? 0,
        deliveredGallons: r?.deliveredGallons ?? 0,
        soldGallons: r?.soldGallons ?? 0,
        actualGallons: r?.actualGallons ?? 0,
      };
    }),
    // Gallons the day's deliveries put in the ground, by grade.
    delivered: gallonsIn(deliveries),
    // What went through the pump, by grade, for the price per gallon.
    pump: pump.map((p) => ({ grade: p.grade, gallons: p.gallons, amount: p.amount })),
    // Gallons a day each grade of tank is selling lately, for "days left".
    pace: sellingPace(closeOuts, date, store?.midPremiumShare ?? null),
  });
}
