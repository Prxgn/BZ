// "free" is a book that is out and selling but not settled for in cash — a
// promotional book. Separate from "counter" so every cash total can leave it
// out while every ticket count still includes it.
export type BookStatus = "safe" | "counter" | "vending" | "free" | "sold" | "returned";
export type ReturnType = "full" | "partial";

export interface LotteryBook {
  id: string;
  bookNumber: string;
  gameNumber: string;
  packNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  totalValue: number;
  status: BookStatus;
  /** Which vending machine holds it, when it's in vending. */
  vendingMachine: number | null;
  /** Physical bin number on the rack or in the machine. Null if unassigned. */
  slot: number | null;
  dateReceived: string;
  dateActivated: string | null;
  dateSoldOut: string | null;
  dateReturned: string | null;
  activationStart: number;
  returnValue: number | null;
  returnType: ReturnType | null;
  settled: boolean;
  dateSettled: string | null;
  flagged: boolean;
  lastReconciledDate: string | null;
  // date (YYYY-MM-DD) -> end-of-day ticket count reading
  readings: Record<string, number>;
}

export interface DailyReportRow {
  date: string;
  grossSales: number;
  cancels: number;
  /** Card/debit taken on online sales — already inside grossSales. */
  debits: number;
  paysOnline: number;
  couponCash: number;
  discounts: number;
  paysInstant: number;
  beginOverride: number | null;
  receivedReported: number | null;
  activatedReported: number | null;
  fullReturnReported: number | null;
  partialReturnReported: number | null;
  dayStarted: boolean;
  /** ISO timestamp of when the day was closed, or null if it has not been.
      Closing locks nothing — it records that somebody went through it. */
  closedAt?: string | null;
  /** Set together on a day brought over from another app. */
  instantImported?: number | null;
  importedAt?: string | null;
  importedFrom?: string | null;
}

export interface SettlementAdjustmentRow {
  id: string;
  start: string;
  end: string;
  amount: number;
  note: string;
  settled: boolean;
}

export interface SettlementWeekRow {
  weekStart: string;
  settled: boolean;
  dateSettled: string | null;
}

export interface GameCatalogEntry {
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  /** Ticket artwork for the customer board. Null falls back to a colour. */
  imageUrl?: string | null;
}

export type LotteryStateCode = "FL" | "GA" | "IL" | "KY" | "NJ" | "PA" | "OTHER";

/**
 * The same list at runtime, for the screens that have to offer a choice.
 *
 * It lives here, in the one file in the app that imports nothing, because
 * the screens that need it are client components. Keeping it beside the
 * server-side store creator pulled node:crypto and Prisma into the browser
 * bundle through one `import type`-shaped import that was not type-only,
 * and Turbopack refused to build the page at all.
 */
export const LOTTERY_STATES: readonly LotteryStateCode[] = ["FL", "GA", "IL", "KY", "NJ", "PA", "OTHER"];

/**
 * A book that has left the rack, and which of the two ways it left by.
 *
 * The two are not the same thing and the store cares about the difference.
 * A book returned to the lottery went back to the people it came from and
 * the store gets credit for what was unsold — "L", for lotto. A book that
 * was removed went out of the system on somebody's say-so, and the store
 * gets nothing — "R". One is a transaction; the other is a decision, and
 * the second is the one worth being able to look up a month later.
 */
/** A book taken out of the system, with the record of who took it out. */
export interface RemovedBook extends LotteryBook {
  /** The business date it was taken out on. */
  removedOn: string | null;
  /** When, to the second. */
  removedAt: string;
  removedBy: string | null;
  removedReason: string | null;
}

export interface GoneBook {
  bookNumber: string;
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  totalValue: number;
  /** "lotto" went back to the lottery; "removed" was taken out here. */
  how: "lotto" | "removed";
  /** The business date it went, YYYY-MM-DD. Empty when nobody recorded one. */
  on: string;
  /** Tickets counted as sold before it went. */
  sold: number;
  soldValue: number;
  /** What the store gets back. Nothing at all, for a removal. */
  credit: number;
  /** Where it was standing when it went. */
  lastStatus: BookStatus;
  /** Removals only: who did it, when, and why they said. */
  removedBy: string | null;
  removedAt: string | null;
  removedReason: string | null;
}

// Everything the Lottery UI needs for a store, fetched once and mutated via
// API calls — mirrors the `state` blob ticketledger_1.html used to keep in
// localStorage, now server-backed.
export interface LotteryData {
  storeId: string;
  storeName: string;
  legalEntity: string;
  lotteryState: LotteryStateCode;
  commissionRate: number;
  /** How many vending machines the store runs. At least 1. */
  vendingMachines: number;
  /** How this store arranges its daily panels; null is the stock order. */
  dailyLayout?: string | null;
  // The store's own ticket-barcode layout, learned from a real ticket.
  // Null fields mean fall back to the built-in profile for the state.
  scanProfile: {
    scanTotalDigits: number | null;
    scanGameDigits: number | null;
    scanPackDigits: number | null;
    scanTicketDigits: number | null;
  };
  /** Learned barcode splits keyed by digit count: {"14":[4,7,3]}. */
  scanLayouts: Record<string, [number, number, number]>;
  /** Whether a manager PIN has been set. Never the PIN, nor its hash. */
  hasManagerPin: boolean;
  /** Books still in the system. Removed ones are not in here. */
  books: LotteryBook[];
  /** The ones taken out of the system, kept apart so no count sees them. */
  removedBooks: RemovedBook[];
  reportsByDate: Record<string, DailyReportRow>;
  settlements: SettlementAdjustmentRow[];
  settlementWeeks: Record<string, SettlementWeekRow>;
  games: Record<string, GameCatalogEntry>;
}

export function emptyReport(date: string): DailyReportRow {
  return {
    date,
    grossSales: 0,
    cancels: 0,
    debits: 0,
    paysOnline: 0,
    couponCash: 0,
    discounts: 0,
    paysInstant: 0,
    beginOverride: null,
    receivedReported: null,
    activatedReported: null,
    fullReturnReported: null,
    partialReturnReported: null,
    dayStarted: false,
    closedAt: null,
    instantImported: null,
    importedAt: null,
    importedFrom: null,
  };
}
