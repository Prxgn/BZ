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
}

export type LotteryStateCode = "FL" | "GA" | "IL" | "KY" | "NJ" | "PA" | "OTHER";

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
  books: LotteryBook[];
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
