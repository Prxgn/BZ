import { prisma } from "@/lib/prisma";
import { serializeBook, serializeRemovedBook, serializeReport } from "./serialize";
import { parseLayouts } from "./scan/profiles";
import type { LotteryData } from "./types";

export async function getLotteryData(storeId: string): Promise<LotteryData | null> {
  const [store, books, removed, reports, settlements, weeks, games] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId } }),
    /* Removed books never reach the app.
       Taking a book out used to be a real DELETE, so every count, total,
       inventory walk and settlement in this app was written against a world
       where a removed book simply is not there. Keeping the row for the
       record must not change any of that, so the filter goes here, once, at
       the point the data is read — rather than in the forty places that
       would each have had to remember. */
    prisma.book.findMany({ where: { storeId, removedAt: null }, include: { readings: true } }),
    /* And the ones that did go, newest first. Capped: this is a list
       somebody scans for "what went out lately", not an archive to page
       through, and an unbounded one would grow onto every page load. */
    prisma.book.findMany({
      where: { storeId, removedAt: { not: null } },
      include: { readings: true },
      orderBy: { removedAt: "desc" },
      take: 200,
    }),
    prisma.dailyReport.findMany({ where: { storeId } }),
    prisma.settlementAdjustment.findMany({ where: { storeId } }),
    prisma.settlementWeek.findMany({ where: { storeId } }),
    prisma.game.findMany({ where: { storeId } }),
  ]);

  if (!store) return null;

  return {
    storeId: store.id,
    storeName: store.name,
    legalEntity: store.legalEntity,
    lotteryState: store.lotteryState,
    commissionRate: store.commissionRate,
    vendingMachines: store.vendingMachines,
    dailyLayout: store.dailyLayout ?? null,
    scanLayouts: parseLayouts(store.scanLayouts),
    scanProfile: {
      scanTotalDigits: store.scanTotalDigits,
      scanGameDigits: store.scanGameDigits,
      scanPackDigits: store.scanPackDigits,
      scanTicketDigits: store.scanTicketDigits,
    },
    hasManagerPin: Boolean(store.managerPinHash),
    books: books.map(serializeBook),
    removedBooks: removed.map(serializeRemovedBook),
    reportsByDate: Object.fromEntries(reports.map((r) => [r.date, serializeReport(r)])),
    settlements: settlements.map((s) => ({ id: s.id, start: s.start, end: s.end, amount: s.amount, note: s.note, settled: s.settled })),
    settlementWeeks: Object.fromEntries(
      weeks.map((w) => [w.weekStart, { weekStart: w.weekStart, settled: w.settled, dateSettled: w.dateSettled }])
    ),
    games: Object.fromEntries(
      games.map((g) => [
        g.gameNumber,
        { gameNumber: g.gameNumber, gameName: g.gameName, price: g.price, ticketCount: g.ticketCount, imageUrl: g.imageUrl },
      ])
    ),
  };
}
