import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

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
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });

  const [tanks, readings, pump] = await Promise.all([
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
    prisma.daySheetFuel.findMany({
      where: { storeId: session.storeId, date },
      select: { grade: true, gallons: true, amount: true },
    }),
  ]);

  const byTank = new Map(readings.map((r) => [r.tankId, r]));

  return NextResponse.json({
    date,
    // One row per tank, with the day's reading folded in — zeroed where
    // nobody has read it, and flagged so the screen can say which it is.
    tanks: tanks.map((t) => {
      const r = byTank.get(t.id);
      return {
        tankId: t.id,
        tankNumber: t.tankNumber,
        grade: t.grade,
        capacity: t.capacity,
        read: Boolean(r),
        openGallons: r?.openGallons ?? 0,
        deliveredGallons: r?.deliveredGallons ?? 0,
        soldGallons: r?.soldGallons ?? 0,
        actualGallons: r?.actualGallons ?? 0,
      };
    }),
    // What went through the pump, by grade, for the price per gallon.
    pump: pump.map((p) => ({ grade: p.grade, gallons: p.gallons, amount: p.amount })),
  });
}
