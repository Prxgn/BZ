import type { Book, Reading, DailyReport } from "@/generated/prisma/client";
import type { LotteryBook, DailyReportRow, BookStatus, ReturnType, RemovedBook } from "./types";

export function serializeBook(book: Book & { readings: Reading[] }): LotteryBook {
  return {
    id: book.id,
    bookNumber: book.bookNumber,
    gameNumber: book.gameNumber,
    packNumber: book.packNumber,
    gameName: book.gameName,
    price: book.price,
    ticketCount: book.ticketCount,
    totalValue: book.totalValue,
    status: book.status.toLowerCase() as BookStatus,
    vendingMachine: book.vendingMachine,
    slot: book.slot,
    dateReceived: book.dateReceived,
    dateActivated: book.dateActivated,
    dateSoldOut: book.dateSoldOut,
    dateReturned: book.dateReturned,
    activationStart: book.activationStart,
    returnValue: book.returnValue,
    returnType: book.returnType ? (book.returnType.toLowerCase() as ReturnType) : null,
    settled: book.settled,
    dateSettled: book.dateSettled,
    flagged: book.flagged,
    lastReconciledDate: book.lastReconciledDate,
    readings: Object.fromEntries(book.readings.map((r) => [r.date, r.endCount])),
  };
}

/** A removed book is an ordinary book plus the record of its removal. */
export function serializeRemovedBook(book: Book & { readings: Reading[] }): RemovedBook {
  return {
    ...serializeBook(book),
    removedOn: book.removedOn,
    // Only ever called for rows that have one; the fallback keeps the type
    // honest rather than inventing a date.
    removedAt: book.removedAt ? book.removedAt.toISOString() : "",
    removedBy: book.removedBy,
    removedReason: book.removedReason,
  };
}

export function serializeReport(r: DailyReport): DailyReportRow {
  return {
    date: r.date,
    grossSales: r.grossSales,
    cancels: r.cancels,
    debits: r.debits,
    paysOnline: r.paysOnline,
    couponCash: r.couponCash,
    discounts: r.discounts,
    paysInstant: r.paysInstant,
    beginOverride: r.beginOverride,
    receivedReported: r.receivedReported,
    activatedReported: r.activatedReported,
    fullReturnReported: r.fullReturnReported,
    partialReturnReported: r.partialReturnReported,
    dayStarted: r.dayStarted,
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    instantImported: r.instantImported,
    importedAt: r.importedAt ? r.importedAt.toISOString() : null,
    importedFrom: r.importedFrom,
  };
}

export function toUpperStatus(s: BookStatus): "SAFE" | "COUNTER" | "VENDING" | "SOLD" | "RETURNED" {
  return s.toUpperCase() as "SAFE" | "COUNTER" | "VENDING" | "SOLD" | "RETURNED";
}
export function toUpperReturnType(s: ReturnType | null): "FULL" | "PARTIAL" | null {
  return s ? (s.toUpperCase() as "FULL" | "PARTIAL") : null;
}
