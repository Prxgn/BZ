"use client";

import type { BookFix } from "./correctGame";
import type { BookStatus, GameCatalogEntry, LotteryBook, LotteryData, LotteryStateCode, ReturnType } from "./types";

/** The server answered, and the answer was no. Anything else never arrived. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Whether the same request could succeed later without anything changing. */
export function worthRetrying(e: unknown): boolean {
  return !(e instanceof ApiError) || e.status >= 500 || e.status === 408 || e.status === 429;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body?.error || `Request failed (${res.status})`, res.status);
  }
  return res.json();
}

export function login(email: string, password: string) {
  return api<{ ok: true }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}
export function logout() {
  return api<{ ok: true }>("/api/auth/logout", { method: "POST" });
}
export function fetchBootstrap() {
  return api<LotteryData>("/api/lottery/bootstrap");
}

export function saveReport(
  date: string,
  patch: Record<string, number | null>,
  dayStarted?: boolean,
  /** true records the close, false re-opens a day closed by mistake. */
  closed?: boolean
) {
  return api("/api/lottery/report", {
    method: "POST",
    // Finishes even if the tab is closed on it, which is when the last
    // figure of the night is usually sent.
    keepalive: true,
    body: JSON.stringify({ date, patch, dayStarted, closed }),
  });
}

export function receiveBook(input: {
  bookNumber: string;
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  totalValue: number;
  dateReceived: string;
  packNumber?: string;
  activateTo?: "counter" | "vending" | "free" | null;
  vendingMachine?: number | null;
}) {
  return api("/api/lottery/books", { method: "POST", body: JSON.stringify(input) });
}

export function patchBook(
  bookNumber: string,
  patch: Partial<{
    status: BookStatus;
    vendingMachine: number | null;
    slot: number | null;
    dateActivated: string | null;
    dateSoldOut: string | null;
    dateReturned: string | null;
    dateSettled: string | null;
    lastReconciledDate: string | null;
    activationStart: number;
    returnValue: number | null;
    returnType: ReturnType | null;
    settled: boolean;
    flagged: boolean;
    gameNumber: string;
    packNumber: string;
  }>
) {
  return api(`/api/lottery/books/${encodeURIComponent(bookNumber)}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export interface TicketCorrection {
  bookNumber?: string;
  gameNumber?: string;
  gameName: string;
  price: number;
  ticketCount: number;
}

/** Corrects a game, by itself or through one of its books. Owner only. */
export function correctTicket(input: TicketCorrection) {
  return api<{ books: BookFix[]; game: GameCatalogEntry | null }>("/api/lottery/games/correct", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function saveGames(games: GameCatalogEntry[]) {
  return api<{ saved: number; rejected: number; games: GameCatalogEntry[] }>("/api/lottery/games", {
    method: "POST",
    body: JSON.stringify({ games }),
  });
}

/** Marks a book removed. Reversible, and no PIN: see the route's comment. */
export function deleteBook(bookNumber: string, reason: string, date: string) {
  return api(`/api/lottery/books/${encodeURIComponent(bookNumber)}`, {
    method: "DELETE",
    body: JSON.stringify({ reason, date }),
  });
}

/** What a pasted list would add, before anything is added. */
export interface ImportPreview {
  ready: { bookNumber: string; gameNumber: string; gameName: string; price: number; ticketCount: number; totalValue: number }[];
  skipped: { line: number; bookNumber: string; reason: string }[];
  total: number;
  date: string;
}

/** Reads a pasted list and answers with the plan. Writes nothing. Owner only. */
export function previewImport(text: string, date: string) {
  return api<ImportPreview>("/api/lottery/import", { method: "POST", body: JSON.stringify({ text, date }) });
}

/** Carries the same list out: every book into the safe, or none. Owner only. */
export function importSafeList(text: string, date: string) {
  return api<{ books: LotteryBook[]; games: GameCatalogEntry[]; total: number }>("/api/lottery/import", {
    method: "POST",
    body: JSON.stringify({ text, date, commit: true }),
  });
}

/** WB: activates a safe book and closes it as sold in one step. */
export function sellWholeBook(bookNumber: string, date: string) {
  return api<LotteryBook>(`/api/lottery/books/${encodeURIComponent(bookNumber)}/whole`, {
    method: "POST",
    body: JSON.stringify({ date }),
  });
}

/** Takes a whole-book sale back; the book returns to the safe. */
export function undoWholeBook(bookNumber: string) {
  return api<LotteryBook>(`/api/lottery/books/${encodeURIComponent(bookNumber)}/whole`, { method: "DELETE" });
}

export function restoreBook(bookNumber: string) {
  return api(`/api/lottery/books/${encodeURIComponent(bookNumber)}/restore`, { method: "POST" });
}

/**
 * Deletes a removed book for good.
 *
 * The PIN travels with the request because the server is what checks it —
 * a prompt on this side is a courtesy, not a control.
 */
export function purgeBook(bookNumber: string, pin: string) {
  return api(`/api/lottery/books/${encodeURIComponent(bookNumber)}/purge`, {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

export function setManagerPin(pin: string, proof: { currentPin?: string; password?: string }) {
  return api("/api/lottery/manager-pin", { method: "POST", body: JSON.stringify({ pin, ...proof }) });
}

export function clearManagerPin(proof: { currentPin?: string; password?: string }) {
  return api("/api/lottery/manager-pin", { method: "DELETE", body: JSON.stringify(proof) });
}

export function saveReading(bookNumber: string, date: string, endCount: number | null) {
  return api("/api/lottery/readings", { method: "POST", keepalive: true, body: JSON.stringify({ bookNumber, date, endCount }) });
}

export function addSettlementAdjustment(input: { start: string; end: string; amount: number; note: string }) {
  return api("/api/lottery/settlements", { method: "POST", body: JSON.stringify(input) });
}
export function toggleSettlementAdjustment(id: string, settled: boolean) {
  return api(`/api/lottery/settlements/${id}`, { method: "PATCH", body: JSON.stringify({ settled }) });
}
export function removeSettlementAdjustment(id: string) {
  return api(`/api/lottery/settlements/${id}`, { method: "DELETE" });
}
export function toggleSettlementWeek(weekStart: string, settled: boolean, dateSettled?: string | null) {
  return api("/api/lottery/settlement-weeks", { method: "POST", body: JSON.stringify({ weekStart, settled, dateSettled }) });
}

export function updateStore(patch: Partial<{ name: string; legalEntity: string; lotteryState: LotteryStateCode; commissionRate: number }>) {
  return api("/api/lottery/store", { method: "PATCH", body: JSON.stringify(patch) });
}
