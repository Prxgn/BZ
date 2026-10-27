import { prisma } from "@/lib/prisma";
import { serializeBook, serializeReport } from "./serialize";
import { parseLayouts } from "./scan/profiles";
import type { LotteryData } from "./types";

export async function getLotteryData(storeId: string): Promise<LotteryData | null> {
  const [store, books, reports, settlements, weeks, games] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId } }),
    prisma.book.findMany({ where: { storeId }, include: { readings: true } }),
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
    books: books.map(serializeBook),
    reportsByDate: Object.fromEntries(reports.map((r) => [r.date, serializeReport(r)])),
    settlements: settlements.map((s) => ({ id: s.id, start: s.start, end: s.end, amount: s.amount, note: s.note, settled: s.settled })),
    settlementWeeks: Object.fromEntries(
      weeks.map((w) => [w.weekStart, { weekStart: w.weekStart, settled: w.settled, dateSettled: w.dateSettled }])
    ),
    games: Object.fromEntries(
      games.map((g) => [g.gameNumber, { gameNumber: g.gameNumber, gameName: g.gameName, price: g.price, ticketCount: g.ticketCount }])
    ),
  };
}
