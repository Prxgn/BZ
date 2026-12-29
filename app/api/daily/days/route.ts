import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { dayWindow, daysOf, type DaysWith } from "@/lib/modules/daysWith";

// Which days in a window have something recorded, for each tab of Daily.
//
// Read-only, and only ever dates: the strip of days shades the ones that
// have been done, so somebody catching up can see the gap without opening
// every day to look for it.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const window = dayWindow(p.get("from"), p.get("to"));
  if (!window) return NextResponse.json({ error: "from and to must be two days, in order, at most two months apart" }, { status: 400 });

  const storeId = session.storeId;
  const date = { gte: window.from, lte: window.to };
  const day = { distinct: ["date" as const], select: { date: true } };

  const [entries, pumps, purchases, expenses, deliveries] = await Promise.all([
    // A close-out counts once a figure is on it. A zero is a box somebody
    // cleared, and a day of cleared boxes has not been done.
    prisma.daySheetEntry.findMany({ where: { storeId, date, amount: { not: 0 } }, ...day }),
    prisma.daySheetFuel.findMany({ where: { storeId, date, OR: [{ gallons: { gt: 0 } }, { amount: { gt: 0 } }] }, ...day }),
    prisma.purchase.findMany({ where: { storeId, date }, ...day }),
    prisma.expense.findMany({ where: { storeId, date }, ...day }),
    prisma.fuelPurchase.findMany({ where: { storeId, date }, ...day }),
  ]);

  const body: DaysWith = {
    sale: daysOf(entries, pumps),
    purchase: daysOf(purchases),
    expense: daysOf(expenses),
    fuel: daysOf(deliveries),
  };
  return NextResponse.json(body);
}
