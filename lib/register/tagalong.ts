/* ---------------------------------------------------------
   Tag-alongs: a charge that rings with an item, every time.

   A bottle deposit, a bag fee, a core charge. The owner says once that
   an item carries one; from then on it is on every sale of that item, at
   the same quantity, going the same way (sold or returned).

   Pure, like the cart. The till and the server both build the tag lines
   here, each from its own copy of the store's links — so what the till
   shows is what the server stores, and a tag line a browser sends, edits
   or leaves out counts for nothing.
--------------------------------------------------------- */

import type { CartLine, TaxClass } from "./cart";

/** The charge itself: an item in the price book, as it rings. */
export interface TagItem {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
  departmentId: string | null;
  taxClass: TaxClass;
  negative: boolean;
}

/** A store's tag-alongs: which item carries which charge. */
export interface TagLinks {
  /** item id → the id of the charge that rings with it. */
  of: Record<string, string>;
  /** The charges, by id. */
  items: Record<string, TagItem>;
}

export const NO_TAGS: TagLinks = { of: {}, items: {} };

/** The most one tag-along may be. A deposit keyed as $500 is a slipped digit. */
export const MAX_TAG_CENTS = 10_000;

export type TagLine = CartLine & { minAge: number; tagOf: string };

/**
 * The sale with its tag-alongs on it: after each line that carries one,
 * a line for the charge.
 *
 * Whatever tag lines came in are thrown away first and built again, so
 * running this twice is the same as running it once, and a tag line that
 * was held, edited or made up is replaced by what the store's links say.
 *
 * The charge follows its item: the same quantity, returned when the item
 * is returned, without tax when the item is rung without it. It is never
 * discounted — money off a sale is off the goods, not off a deposit —
 * and never asks for ID: the item it rides on already did.
 */
export function withTagAlongs<T extends CartLine>(lines: readonly T[], links: TagLinks | null | undefined): (T | TagLine)[] {
  const out: (T | TagLine)[] = [];
  for (const l of lines) {
    if (l.tagOf) continue;
    out.push(l);
    const tagId = l.itemId ? links?.of[l.itemId] : undefined;
    const tag = tagId ? links?.items[tagId] : undefined;
    // A charge with no price would ring $0.00 on every sale; one that
    // points at itself would be a deposit on a deposit.
    if (!tag || tag.unitCents <= 0 || tag.id === l.itemId) continue;
    out.push({
      key: `${l.key}+tag`,
      description: tag.description,
      departmentId: tag.departmentId,
      itemId: tag.id,
      upc: tag.upc,
      qty: l.qty,
      unitCents: tag.unitCents,
      taxClass: tag.taxClass,
      negative: tag.negative,
      restricted: false,
      minAge: 0,
      ...(l.refund ? { refund: true } : {}),
      ...(l.noTax ? { noTax: true } : {}),
      tagOf: l.key,
    });
  }
  return out;
}

/** What the tag-alongs on a sale come to, in cents: charged less handed back. */
export function tagAlongCents(lines: readonly CartLine[]): number {
  return lines.reduce((s, l) => (l.tagOf ? s + (l.refund || l.negative ? -1 : 1) * l.qty * l.unitCents : s), 0);
}

export interface TagCandidate {
  id: string;
  active: boolean;
  unitCents: number;
  /** Already rings with a charge of its own. */
  hasTag: boolean;
  /** Is itself the charge on other items. */
  isTag: boolean;
  negative: boolean;
  minAge: number;
}

/** Why this item cannot be the charge that rings with others, or null if it can. */
export function feeProblem(charge: TagCandidate): string | null {
  if (!charge.active) return "That charge is switched off in the price book.";
  if (charge.unitCents <= 0) return "Give the charge a price first.";
  if (charge.unitCents > MAX_TAG_CENTS) return `A tag-along can be $${(MAX_TAG_CENTS / 100).toFixed(2)} at most.`;
  // A chain would have to stop somewhere, and nobody could say where.
  if (charge.hasTag) return "That item has a tag-along of its own, so it can't be one.";
  if (charge.negative) return "A tag-along has to be a charge, not money going out.";
  if (charge.minAge > 0) return "A tag-along can't be something that needs ID.";
  return null;
}

/** Why this item cannot carry that charge, or null if it can. */
export function linkProblem(item: Pick<TagCandidate, "id" | "isTag">, charge: TagCandidate): string | null {
  if (item.id === charge.id) return "An item can't tag along with itself.";
  if (item.isTag) return "That item is a tag-along itself, so it can't carry one.";
  return feeProblem(charge);
}

/** A name for a charge, tidied: one line, sixty characters. */
export function tagName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
}

/** An amount typed as dollars, in cents, or null if it is not one a tag-along can be. */
export function tagCentsOf(raw: unknown): number | null {
  if (raw === "" || raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const cents = Math.round(n * 100);
  return cents > MAX_TAG_CENTS ? null : cents;
}
