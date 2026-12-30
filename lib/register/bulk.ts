/* ---------------------------------------------------------
   Bulk changes: one change made to many items at once.

   A supplier puts everything up 6%; a whole shelf moves department.
   Done an item at a time that is an afternoon, and the items missed are
   the ones that lose money. Here it is said once, shown item by item
   before anything is written, and then written.

   This file is the arithmetic and the rules, and reaches no database:
   the screen draws its preview with it and the server writes with it,
   so what was shown is what is saved.
--------------------------------------------------------- */

/** The most items one change may touch. Past it, narrow the choice. */
export const MAX_BULK = 500;
export const MAX_BULK_CENTS = 99_999_99;
export const MAX_BULK_PERCENT = 500;

/** How a worked-out price is tidied before it goes on a shelf. */
export type Rounding = "none" | "nine" | "ninetynine";
export const ROUNDINGS: { id: Rounding; name: string }[] = [
  { id: "none", name: "To the cent, as worked out" },
  { id: "nine", name: "Up to the next price ending in 9" },
  { id: "ninetynine", name: "Up to the next price ending in .99" },
];

export type BulkChange =
  /** Up (or, negative, down) by a share of the price. */
  | { kind: "percent"; percent: number; rounding: Rounding }
  /** Up or down by an amount. */
  | { kind: "amount"; cents: number; rounding: Rounding }
  /** From what it costs, at a margin: the share of the price that is profit. */
  | { kind: "margin"; percent: number; rounding: Rounding }
  | { kind: "department"; departmentId: string }
  | { kind: "quickKey"; on: boolean }
  | { kind: "forSale"; on: boolean };

export const isPriceChange = (c: BulkChange): c is Extract<BulkChange, { rounding: Rounding }> => c.kind === "percent" || c.kind === "amount" || c.kind === "margin";

export interface BulkItem {
  id: string;
  upc: string;
  description: string;
  departmentId: string | null;
  priceCents: number;
  /** Tenths of a cent would be lost in whole cents, so cost stays in dollars. */
  cost: number;
  quickKey: boolean;
  forSale: boolean;
  /** A charge that rings with other items: kept under Tag-alongs. */
  isTag: boolean;
}

/** Up to the next price with that ending; a price already there stays. */
export function rounded(cents: number, rounding: Rounding): number {
  if (rounding === "nine") return Math.floor(cents / 10) * 10 + 9;
  if (rounding === "ninetynine") return Math.floor(cents / 100) * 100 + 99;
  return cents;
}

/** The change as it arrived from a form, or what is wrong with it. */
export function bulkChangeOf(raw: unknown): BulkChange | string {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rounding: Rounding = r.rounding === "nine" || r.rounding === "ninetynine" ? r.rounding : "none";
  const n = Number(r.percent);
  if (r.kind === "percent") {
    if (!Number.isFinite(n) || n === 0) return "Say how many percent, up or down.";
    if (n <= -100 || n > MAX_BULK_PERCENT) return `A change is between 99% down and ${MAX_BULK_PERCENT}% up.`;
    return { kind: "percent", percent: Math.round(n * 100) / 100, rounding };
  }
  if (r.kind === "amount") {
    const cents = Math.round(Number(r.cents));
    if (!Number.isFinite(cents) || cents === 0) return "Say how much, up or down.";
    if (Math.abs(cents) > MAX_BULK_CENTS) return "That is more than any price.";
    return { kind: "amount", cents, rounding };
  }
  if (r.kind === "margin") {
    if (!Number.isFinite(n) || n <= 0 || n >= 100) return "A margin is between 1% and 99%.";
    return { kind: "margin", percent: Math.round(n * 100) / 100, rounding };
  }
  if (r.kind === "department") return typeof r.departmentId === "string" && r.departmentId ? { kind: "department", departmentId: r.departmentId } : "Pick the department to move them to.";
  if (r.kind === "quickKey" || r.kind === "forSale") return typeof r.on === "boolean" ? { kind: r.kind, on: r.on } : "Say on or off.";
  return "Pick what to change.";
}

export type BulkResult =
  /** Changes, to this price (for a price change) or simply changes. */
  | { does: "change"; cents?: number }
  /** Already as asked: nothing to write. */
  | { does: "same" }
  /** Cannot be changed this way, and why. */
  | { does: "skip"; why: string };

/** What a change does to one item. */
export function bulkOn(item: BulkItem, change: BulkChange): BulkResult {
  /* A deposit or a fee is priced by law or by the supplier, not by the
     shelf's margin, and Tag-alongs switches it on and off itself. */
  if (item.isTag) return { does: "skip", why: "A charge that rings with other items: change it under Tag-alongs." };

  if (isPriceChange(change)) {
    if (!item.forSale) return { does: "skip", why: "Not for sale." };
    let cents: number;
    if (change.kind === "margin") {
      if (!(item.cost > 0)) return { does: "skip", why: "No cost on file to price from." };
      cents = Math.round((item.cost * 100) / (1 - change.percent / 100));
    } else {
      /* No price means the register asks for one each time. A share of
         nothing is nothing, and an amount added to it would invent a
         price nobody chose. */
      if (!(item.priceCents > 0)) return { does: "skip", why: "No price yet." };
      cents = change.kind === "percent" ? Math.round(item.priceCents * (1 + change.percent / 100)) : item.priceCents + change.cents;
    }
    cents = rounded(cents, change.rounding);
    if (cents < 1) return { does: "skip", why: "That would take the price to nothing." };
    if (cents > MAX_BULK_CENTS) return { does: "skip", why: "That is more than any price." };
    return cents === item.priceCents ? { does: "same" } : { does: "change", cents };
  }
  if (change.kind === "department") return item.departmentId === change.departmentId ? { does: "same" } : { does: "change" };
  if (change.kind === "quickKey") {
    if (change.on && !item.forSale) return { does: "skip", why: "Not for sale." };
    return item.quickKey === change.on ? { does: "same" } : { does: "change" };
  }
  return item.forSale === change.on ? { does: "same" } : { does: "change" };
}

export interface BulkPlan {
  rows: { item: BulkItem; result: BulkResult }[];
  changing: number;
  same: number;
  skipped: number;
  /** Prices that would end up under what the item costs. */
  belowCost: number;
}

/** Would this price lose money on every one sold? With no cost on file
    the cost is nothing, and no price is under nothing. */
export const underCost = (item: BulkItem, cents: number): boolean => cents < Math.round(item.cost * 100);

/** What a change does to each item chosen, and the counts of it. */
export function bulkPlan(items: BulkItem[], change: BulkChange): BulkPlan {
  const rows = items.map((item) => ({ item, result: bulkOn(item, change) }));
  return {
    rows,
    changing: rows.filter((r) => r.result.does === "change").length,
    same: rows.filter((r) => r.result.does === "same").length,
    skipped: rows.filter((r) => r.result.does === "skip").length,
    belowCost: rows.filter((r) => r.result.does === "change" && r.result.cents !== undefined && underCost(r.item, r.result.cents)).length,
  };
}

/** The change in a few words, for the button and the record. */
export function bulkWords(change: BulkChange, departmentName = ""): string {
  const tidy = isPriceChange(change) && change.rounding !== "none" ? (change.rounding === "nine" ? ", ending in 9" : ", ending in .99") : "";
  if (change.kind === "percent") return `${change.percent > 0 ? "up" : "down"} ${Math.abs(change.percent)}%${tidy}`;
  if (change.kind === "amount") return `${change.cents > 0 ? "up" : "down"} $${(Math.abs(change.cents) / 100).toFixed(2)}${tidy}`;
  if (change.kind === "margin") return `priced from cost at a ${change.percent}% margin${tidy}`;
  if (change.kind === "department") return `moved to ${departmentName || "another department"}`;
  if (change.kind === "quickKey") return change.on ? "given a button on the register" : "taken off the register's buttons";
  return change.on ? "put on sale" : "marked not for sale";
}

/** Which items to choose from. */
export interface BulkFilter {
  /** A department's id, "none" for items with no department, "" for all. */
  departmentId: string;
  /** Part of a name, or the start of a barcode. */
  q: string;
}

export function bulkFilterOf(raw: { departmentId?: unknown; q?: unknown }): BulkFilter {
  return { departmentId: typeof raw.departmentId === "string" ? raw.departmentId.slice(0, 60) : "", q: typeof raw.q === "string" ? raw.q.trim().slice(0, 60) : "" };
}

/** The ids as they arrived, each once, or what is wrong with them. */
export function bulkIdsOf(raw: unknown): string[] | string {
  if (!Array.isArray(raw)) return "Pick the items to change.";
  const ids = [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60))];
  if (ids.length === 0) return "Pick the items to change.";
  if (ids.length > MAX_BULK) return `That is more than ${MAX_BULK} items at once. Narrow it to a department and do it in parts.`;
  return ids;
}
