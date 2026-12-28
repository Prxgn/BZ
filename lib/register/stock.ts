/* ---------------------------------------------------------
   Stock on hand, the arithmetic.

   Nothing here reaches the database or the network: the owner's half on
   the server and the screen both read these rules, so the number the
   owner is shown is the number the server worked out.

   What is on the shelf is never stored. It is

     the last count
     + what has come in since      (deliveries put away)
     − what has gone out since     (written off)
     − what the register has sold since, returns put back

   which means a sale writes nothing to stock, and a sale that is voided
   stops counting by itself.
--------------------------------------------------------- */

/** How many items a store keeps count of. The list is one screen. */
export const MAX_STOCK_ITEMS = 1500;
/** The most of one item a count, a delivery or a write-off can say. */
export const MAX_STOCK_QTY = 99999;
/** How many of an item's past entries are shown. */
export const STOCK_HISTORY = 20;

/** Why stock goes out other than by being sold. The first is the usual. */
export const OUT_REASONS = ["Damaged", "Out of date", "Stolen", "Used in the store", "Sent back to the vendor"] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A quantity as it is typed ("12", "12.5", "1,200"), or null.
 *
 * Nothing is a fair count — the shelf is empty — so zero is allowed
 * unless `aboveNothing` says the number is something being moved, where
 * "0 came in" is a slip of the finger and not a delivery.
 */
export function qtyOf(raw: unknown, aboveNothing = false): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.replace(/,/g, "").trim() : "";
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const n = round2(Number(text));
  if (n > MAX_STOCK_QTY || (aboveNothing && n <= 0)) return null;
  return n;
}

/** "Low at" as typed: blank means never flagged; anything else has to be a quantity. */
export function lowAtOf(raw: unknown): { ok: true; lowAt: number | null } | { ok: false } {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) return { ok: true, lowAt: null };
  const n = qtyOf(raw);
  return n === null ? { ok: false } : { ok: true, lowAt: n };
}

/** A reason for a write-off: one line, short. Blank is the usual one. */
export function reasonOf(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return text || OUT_REASONS[0];
}

/**
 * What is on the shelf.
 *
 * `moved` is deliveries less write-offs since the count; `sold` is what
 * the register rang since the count with returns taken off. It can go
 * below nothing — more was rung than the count said was there — and that
 * is shown as it is: a negative number is the count being wrong, and
 * hiding it at zero would hide that.
 */
export function onHand(counted: number, moved: number, sold: number): number {
  return round2(counted + moved - sold);
}

/** Running low: at or below the number the owner gave. No number, never. */
export function isLow(have: number, lowAt: number | null): boolean {
  return lowAt !== null && have <= lowAt;
}

/**
 * About how many days the shelf will last at the rate it sold over the
 * last week, or null where that says nothing: none sold, or none left.
 */
export function daysLeft(have: number, soldWeek: number): number | null {
  if (soldWeek <= 0 || have <= 0) return null;
  return Math.floor(have / (soldWeek / 7));
}

/** What a count found against what the books said: short (below zero), over, or even. */
export function countGap(countedNow: number, booksSaid: number): number {
  return round2(countedNow - booksSaid);
}

/** A quantity for the screen: whole where it is whole. */
export function qtyText(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
}

export interface StockRow {
  itemId: string;
  upc: string;
  description: string;
  have: number;
  counted: number;
  /** When it was last counted, as an ISO time. */
  countedAt: string;
  lowAt: number | null;
  /** Sold over the last seven days. */
  soldWeek: number;
  /** What one costs the store, in cents. */
  costCents: number;
}

/** Low first, emptiest first among them; then by name. */
export function sortStock<T extends Pick<StockRow, "have" | "lowAt" | "description">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => Number(isLow(b.have, b.lowAt)) - Number(isLow(a.have, a.lowAt)) || (isLow(a.have, a.lowAt) ? a.have - b.have : 0) || a.description.localeCompare(b.description));
}

/**
 * What the stock on the shelf cost, in cents, and how many of the items
 * on it have no cost in the price book. An item the books say there is
 * less than none of adds nothing: a wrong count must not make the shelf
 * look cheaper than it is. An item with no cost adds nothing either, and
 * is counted in `noCost` so the total is not read as the whole shelf.
 */
export function stockValue(rows: readonly Pick<StockRow, "have" | "costCents">[]): { cents: number; noCost: number } {
  return {
    cents: Math.round(rows.reduce((sum, r) => sum + Math.max(0, r.have) * r.costCents, 0)),
    noCost: rows.filter((r) => r.have > 0 && r.costCents <= 0).length,
  };
}

/** The shelf's worth in words, or nothing where no cost is on file to say it with. */
export function stockValueText(rows: readonly Pick<StockRow, "have" | "costCents">[], money: (cents: number) => string): string {
  const v = stockValue(rows);
  if (v.cents <= 0) return "";
  return `${money(v.cents)} on the shelf at cost${v.noCost > 0 ? `, not counting ${v.noCost} with no cost in the price book` : ""}`;
}

/** What can be counted: something sold, in the price book, that is a thing on a shelf. */
export interface StockCandidate {
  active: boolean;
  isTag: boolean;
  negative: boolean;
}
export function stockItemProblem(item: StockCandidate): string | null {
  if (!item.active) return "That item is switched off in the price book.";
  if (item.isTag) return "A tag-along is a charge, not something on a shelf.";
  if (item.negative) return "That is money going out, not something on a shelf.";
  return null;
}

export interface StockEntry {
  kind: "COUNT" | "IN" | "OUT";
  qty: number;
  was: number | null;
  reason: string;
  by: string;
  at: string;
}

/** One past entry, in words. */
export function entryText(e: Pick<StockEntry, "kind" | "qty" | "was" | "reason">): string {
  if (e.kind === "IN") return `${qtyText(e.qty)} came in`;
  if (e.kind === "OUT") return `${qtyText(e.qty)} taken off · ${e.reason || OUT_REASONS[0]}`;
  if (e.was === null) return `Counted ${qtyText(e.qty)} · first count`;
  const gap = countGap(e.qty, e.was);
  return `Counted ${qtyText(e.qty)} · ${gap === 0 ? "as the books said" : gap < 0 ? `${qtyText(-gap)} short of the ${qtyText(e.was)} the books said` : `${qtyText(gap)} more than the ${qtyText(e.was)} the books said`}`;
}
