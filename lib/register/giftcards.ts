/* ---------------------------------------------------------
   Gift cards: what a card holds, and what may be put on or taken off it.

   Pure, like the cart — the till and the server both ask the same
   questions here, and it reaches no database. Everything is whole cents.

   A gift card is the opposite of a house account: the store is holding a
   customer's money until they spend it. So what a card holds is always
   the same sum wherever it is read, a card can never be spent below
   nothing, and money is never put on one without saying how it was paid.
--------------------------------------------------------- */

export type GiftKind = "LOAD" | "REDEEM";

export interface GiftEntry {
  kind: GiftKind;
  cents: number;
  /** Taken back. Kept on the card's history, counted in nothing. */
  voided: boolean;
}

/** How money can be put on a card. Not EBT, and not another gift card or a tab: those are not money in. */
export const LOAD_KINDS = ["cash", "card", "check"] as const;
export type LoadKind = (typeof LOAD_KINDS)[number];

/** The least and the most one load can be, and the most a card may hold. A slipped digit is not a gift. */
export const MIN_LOAD_CENTS = 100;
export const MAX_LOAD_CENTS = 50_000;
export const MAX_CARD_CENTS = 200_000;

/** What is on the card: everything put on, less everything spent. */
export function giftBalanceCents(entries: readonly GiftEntry[]): number {
  let held = 0;
  for (const e of entries) {
    if (e.voided) continue;
    held += e.kind === "LOAD" ? e.cents : -e.cents;
  }
  return held;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * A card's number as it is kept: letters and digits only, capitals, so
 * the same card typed with spaces, dashes or in lower case is one card.
 * Four to twenty-four characters, or it is not a card number at all —
 * three digits would let a guess land on somebody's card.
 */
export function cardCode(raw: unknown): string {
  if (typeof raw !== "string" && typeof raw !== "number") return "";
  const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length >= 4 && code.length <= 24 ? code : "";
}

/** How a card is named on a receipt or a report: its last four, never the whole number. */
export function cardTail(code: string): string {
  return `••${code.slice(-4)}`;
}

/** Why this much cannot be put on this card, or null if it can. */
export function loadProblem(card: { active: boolean; balanceCents: number }, cents: number): string | null {
  if (!Number.isFinite(cents) || cents <= 0) return "How much is going on the card?";
  if (cents < MIN_LOAD_CENTS) return `The least that can go on a card is ${money(MIN_LOAD_CENTS)}.`;
  if (cents > MAX_LOAD_CENTS) return `The most that can go on at once is ${money(MAX_LOAD_CENTS)}.`;
  if (!card.active) return "That gift card has been turned off.";
  if (card.balanceCents + cents > MAX_CARD_CENTS) return `A card can hold ${money(MAX_CARD_CENTS)} at most. This one has ${money(card.balanceCents)}.`;
  return null;
}

/**
 * Why this much cannot be spent from this card, or null if it can.
 *
 * Never more than is on it: a card below nothing is goods given away,
 * and the usual cause is two tills spending the same card at once.
 */
export function redeemProblem(card: { active: boolean; balanceCents: number }, cents: number): string | null {
  if (!Number.isFinite(cents) || cents <= 0) return "Nothing to take from the card.";
  if (!card.active) return "That gift card has been turned off.";
  if (card.balanceCents <= 0) return "That gift card has nothing on it.";
  if (cents > card.balanceCents) return `That card has ${money(card.balanceCents)} on it. Take the rest another way.`;
  return null;
}

/**
 * Why a load cannot be taken back, or null if it can. Only while the
 * money is still on the card: once any of it has been spent, taking the
 * load back would leave the card below nothing.
 */
export function unloadProblem(balanceCents: number, loadCents: number): string | null {
  if (loadCents > balanceCents) return "Some of that has already been spent, so it can't be taken back.";
  return null;
}

/** An amount typed as dollars, in cents, or null if it is not an amount. */
export function giftCentsOf(raw: unknown): number | null {
  if (raw === "" || raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export interface GiftHistoryRow<T> {
  entry: T;
  /** What the card held once this entry had happened. */
  balanceCents: number;
}

/**
 * A card's history: every entry, oldest first, with what it held after.
 * A voided entry is listed where it happened and moves nothing.
 */
export function giftHistory<T extends GiftEntry & { at: string }>(entries: readonly T[]): GiftHistoryRow<T>[] {
  let held = 0;
  return [...entries]
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((entry) => {
      if (!entry.voided) held += entry.kind === "LOAD" ? entry.cents : -entry.cents;
      return { entry, balanceCents: held };
    });
}
