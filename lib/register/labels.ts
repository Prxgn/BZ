/* ---------------------------------------------------------
   Shelf labels, the arithmetic.

   Nothing here reaches the network or anything a server keeps: the
   screen and the route's helper both read these rules.

   A label is an item's name, its shelf price, and its barcode where the
   code on file is one a scanner would read. A code that is not a whole
   UPC or EAN is printed as digits and left at that — a barcode that
   scans as some other number is worse than none.
--------------------------------------------------------- */

/** How many labels one printing holds: a few sheets, not a ream by mistake. */
export const MAX_LABELS = 300;
/** How many of one label. */
export const MAX_COPIES = 20;
/** How far back "prices that changed" can look, in days. */
export const MAX_LABEL_DAYS = 31;

export const LABEL_SIZES = [
  { id: "small", name: "Small", across: 3, hint: "3 across" },
  { id: "large", name: "Large", across: 2, hint: "2 across" },
] as const;
export type LabelSize = (typeof LABEL_SIZES)[number]["id"];

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const flip = (bits: string) => bits.replace(/[01]/g, (b) => (b === "0" ? "1" : "0"));
const R = L.map(flip);
/* The second left-hand set is the right-hand set read backwards. */
const G = R.map((bits) => [...bits].reverse().join(""));
/** Which left-hand set each of the six left digits uses, by the first digit. */
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Whether the last digit is the check digit the rest call for. */
export function checkDigitOk(code: string): boolean {
  if (!/^\d{12,13}$/.test(code)) return false;
  const d = [...code.padStart(13, "0")].map(Number);
  const sum = d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

/**
 * A 12-digit UPC or 13-digit EAN as the 95 bars and spaces a scanner
 * reads ("1" is a bar), or null where the code is not one of those or
 * its check digit is wrong.
 *
 * A UPC is an EAN with a zero in front, which is why one function draws
 * both.
 */
export function barcodeBits(code: string): string | null {
  const clean = code.trim();
  if (!checkDigitOk(clean)) return null;
  const d = [...clean.padStart(13, "0")].map(Number);
  const sets = PARITY[d[0]];
  const left = d.slice(1, 7).map((n, i) => (sets[i] === "L" ? L[n] : G[n])).join("");
  const right = d.slice(7).map((n) => R[n]).join("");
  return `101${left}01010${right}101`;
}

/** The bars as runs: where each starts, and how many modules wide. */
export function barRuns(bits: string): { x: number; w: number }[] {
  const runs: { x: number; w: number }[] = [];
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== "1") continue;
    const last = runs[runs.length - 1];
    if (last && last.x + last.w === i) last.w++;
    else runs.push({ x: i, w: 1 });
  }
  return runs;
}

/** A price in two parts, so the dollars can be printed large: 1299 is "12" and "99". */
export function priceParts(cents: number): { dollars: string; cents: string } {
  const c = Math.max(0, Math.round(cents));
  return { dollars: String(Math.floor(c / 100)), cents: String(c % 100).padStart(2, "0") };
}

/** How many copies, as typed: a whole number from one up to the most. */
export function copiesOf(raw: unknown): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.min(MAX_COPIES, Math.max(1, n)) : 1;
}

/** How many days back, as asked: a whole number from one up to the most. */
export function labelDaysOf(raw: unknown): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_LABEL_DAYS, n) : 7;
}

export interface LabelItem {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
}
export interface LabelLine extends LabelItem {
  copies: number;
}

/** What can have a label: something with a price. A price of nothing means "ask", and a label cannot ask. */
export function labelProblem(item: Pick<LabelItem, "unitCents">): string | null {
  return item.unitCents > 0 ? null : "That item has no shelf price yet. Price it first.";
}

/** How many labels a list prints. */
export function labelCount(lines: readonly Pick<LabelLine, "copies">[]): number {
  return lines.reduce((n, l) => n + l.copies, 0);
}

/**
 * Add items to the list being printed.
 *
 * One already on it is left as it is — its copies are the owner's
 * choice — and one with no price is skipped. The list stops at the most
 * one printing holds; `skipped` says how many did not go on, for either
 * reason, so the screen can say so rather than quietly print fewer.
 */
export function addLabels(lines: readonly LabelLine[], items: readonly LabelItem[]): { lines: LabelLine[]; added: number; skipped: number } {
  const out = [...lines];
  const have = new Set(out.map((l) => l.id));
  let room = MAX_LABELS - labelCount(out);
  let added = 0;
  let skipped = 0;
  for (const item of items) {
    if (have.has(item.id)) continue;
    if (labelProblem(item) || room < 1) {
      skipped++;
      continue;
    }
    out.push({ ...item, copies: 1 });
    have.add(item.id);
    room--;
    added++;
  }
  return { lines: out, added, skipped };
}

/** Change how many of one label, never past what one printing holds. */
export function setCopies(lines: readonly LabelLine[], id: string, raw: unknown): LabelLine[] {
  const others = labelCount(lines.filter((l) => l.id !== id));
  return lines.map((l) => (l.id === id ? { ...l, copies: Math.max(1, Math.min(copiesOf(raw), MAX_LABELS - others)) } : l));
}

/** The list as it is printed: each label once per copy, in the order chosen. */
export function printed(lines: readonly LabelLine[]): LabelItem[] {
  return lines.flatMap((l) => Array.from({ length: l.copies }, () => ({ id: l.id, upc: l.upc, description: l.description, unitCents: l.unitCents })));
}

export interface PriceChangeRow {
  itemId: string;
  oldPrice: number | null;
  newPrice: number;
}

/**
 * Which items' shelf prices changed, from the price history newest
 * first: each item once, and only where the price itself moved — a row
 * that records a new cost at the same price needs no new label.
 */
export function changedItems(rows: readonly PriceChangeRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    if (seen.has(r.itemId)) continue;
    if (r.oldPrice !== null && Math.round(r.oldPrice * 100) === Math.round(r.newPrice * 100)) continue;
    seen.add(r.itemId);
    out.push(r.itemId);
  }
  return out;
}
