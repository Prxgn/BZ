import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// Which months this store has anything in, and of what kind.
//
// The month strip was offering the last thirteen calendar months with no
// indication which of them held anything — so a store whose lottery runs to
// September opened Monthly in October, saw an empty grid, and reasonably
// concluded the screen was not reading its data. The strip now marks the
// months that have something, for the tab being looked at.
const monthOf = (d: string | null | undefined) => (d && d.length >= 7 ? d.slice(0, 7) : null);

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const storeId = session.storeId;

  const [reports, readings, books, entries, sheets, sales, posDays, purchases, expenses, tankReadings, fuelBuys] =
    await Promise.all([
      prisma.dailyReport.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.reading.findMany({ where: { book: { storeId } }, select: { date: true }, distinct: ["date"] }),
      prisma.book.findMany({
        where: { storeId },
        select: { dateReceived: true, dateActivated: true, dateReturned: true, dateSoldOut: true },
      }),
      prisma.daySheetEntry.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.daySheet.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.dailySale.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.posDay.findMany({ where: { storeId }, select: { businessDate: true }, distinct: ["businessDate"] }),
      prisma.purchase.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.expense.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.tankReading.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
      prisma.fuelPurchase.findMany({ where: { storeId }, select: { date: true }, distinct: ["date"] }),
    ]);

  const lottery = new Set<string>();
  const money = new Set<string>();
  const fuel = new Set<string>();
  const books_ = new Set<string>();

  const add = (set: Set<string>, d: string | null | undefined) => {
    const m = monthOf(d);
    if (m) set.add(m);
  };

  for (const r of reports) add(lottery, r.date);
  for (const r of readings) add(lottery, r.date);
  for (const b of books) {
    for (const d of [b.dateReceived, b.dateActivated, b.dateReturned, b.dateSoldOut]) add(lottery, d);
  }
  for (const e of entries) add(money, e.date);
  for (const x of sheets) add(money, x.date);
  for (const x of sales) add(money, x.date);
  for (const x of posDays) add(money, x.businessDate);
  for (const x of tankReadings) add(fuel, x.date);
  for (const x of fuelBuys) add(fuel, x.date);
  for (const x of purchases) add(books_, x.date);
  for (const x of expenses) add(books_, x.date);

  const all = [...new Set([...lottery, ...money, ...fuel, ...books_])].sort();

  return NextResponse.json({
    // Per tab, so the strip can mark the months that matter to what is being
    // looked at rather than to the store in general.
    lottery: [...lottery].sort(),
    money: [...money].sort(),
    fuel: [...fuel].sort(),
    accounting: [...books_].sort(),
    // Summary reads across all of them.
    summary: all,
    dept: [...new Set([...money, ...books_])].sort(),
    all,
  });
}
