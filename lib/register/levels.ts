import type { CartLine } from "./cart";

/**
 * Price levels: a second price for some customers.
 *
 * A store that sells a carton to the shop down the road for less than it
 * sells it over the counter, or lets its staff buy at a staff price, has
 * the same item at two prices. A level is that second price list: the
 * owner names it ("Wholesale") and says what each item costs on it. A
 * sale is put on a level; the items that have a price there ring at it,
 * and everything else rings at the shelf price.
 *
 * Pure, like the cart: the till uses it to show the sale and the server
 * uses it to price the sale, and it must reach no database. The price a
 * level gives is always looked up from the store's own list, here — it is
 * never a number a till sends.
 */

/** One price list. `prices` is item id → whole cents. */
export interface PriceLevel {
  id: string;
  name: string;
  /** A cashier may put a sale on it alone. Otherwise it takes a manager. */
  clerkOk: boolean;
  prices: Record<string, number>;
}

/** A handful of lists, not a pricing engine: past this, nobody at a till can say which one they are on. */
export const MAX_LEVELS = 4;
/** How many items one level prices. The whole list rides to the till, so it is bounded. */
export const MAX_LEVEL_ITEMS = 600;
/** The same ceiling a rung price has. */
export const MAX_LEVEL_CENTS = 9_999_99;

type Leveled = Pick<CartLine, "itemId" | "refund" | "negative" | "tagOf">;

/**
 * What one line costs on a level, or null when the level says nothing
 * about it.
 *
 * Not a return: what comes back is what was paid, and the receipt says
 * what that was — re-pricing a return at today's level would hand back a
 * different sum. Not a paidout. Not a tag-along: a deposit is the same
 * deposit whoever the customer is.
 */
export function levelCents(level: PriceLevel | null | undefined, line: Leveled): number | null {
  if (!level || !line.itemId || line.refund || line.negative || line.tagOf) return null;
  // Anything that is not a whole number of cents is no price — which also
  // covers an "item id" that is only a name on the object's prototype.
  const cents: unknown = level.prices[line.itemId];
  return typeof cents === "number" && Number.isInteger(cents) && cents > 0 && cents <= MAX_LEVEL_CENTS ? cents : null;
}

/**
 * Price a sale's lines on a level.
 *
 * Every line comes back at its shelf price first — whatever it arrived
 * saying about a level is discarded — and then the level is applied
 * afresh, so running this twice is running it once, switching the level
 * off puts every price back, and a line that claims to be on a level it
 * is not on is simply at its shelf price.
 *
 * A line the level priced says so (`levelName`) and remembers what it
 * would have been (`shelfCents`). A discount already on it is held to
 * what the line now comes to.
 */
export function atLevel<T extends CartLine>(lines: readonly T[], level: PriceLevel | null | undefined): T[] {
  return lines.map((l) => {
    const { levelName: _was, shelfCents, ...rest } = l;
    void _was;
    const shelf = typeof shelfCents === "number" ? shelfCents : l.unitCents;
    const base = { ...rest, unitCents: shelf } as T;
    const cents = levelCents(level, base);
    if (cents === null || !level) return base;
    const most = Math.round(base.qty * cents);
    return {
      ...base,
      unitCents: cents,
      shelfCents: shelf,
      levelName: level.name,
      ...(base.discountCents ? { discountCents: Math.min(base.discountCents, most) } : {}),
    };
  });
}

/** Whether the level priced anything on the sale. A level that touched nothing gave nothing, and is not recorded. */
export function onLevel(lines: readonly CartLine[]): boolean {
  return lines.some((l) => Boolean(l.levelName));
}

/** What the level took off the shelf prices, in cents. Negative when a level is dearer. */
export function levelSavingCents(lines: readonly CartLine[]): number {
  return lines.reduce((s, l) => (l.levelName && typeof l.shelfCents === "number" ? s + Math.round(l.qty * (l.shelfCents - l.unitCents)) : s), 0);
}

/**
 * Whether putting this sale on its level takes a manager.
 *
 * A second price is money off for whoever the cashier says is entitled
 * to it. Unless the owner has said cashiers may use this list alone, it
 * is signed for like a discount — but only when it actually priced
 * something.
 */
export function levelTakesManager(level: PriceLevel | null | undefined, lines: readonly CartLine[]): boolean {
  return Boolean(level) && !level?.clerkOk && onLevel(lines);
}

/** What can be given a level price: something sold, in the price book, that is not itself a tag-along. */
export interface LevelCandidate {
  active: boolean;
  isTag: boolean;
  negative: boolean;
}
export function levelItemProblem(item: LevelCandidate): string | null {
  if (!item.active) return "That item is switched off in the price book.";
  if (item.isTag) return "A tag-along is the same charge for everybody, so it has one price.";
  if (item.negative) return "That is money going out, not something sold.";
  return null;
}

/** A level's name, tidied to one short line. */
export function levelNameOf(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 24) : "";
}

/** A price as it is typed ("21.50", "$21.50"), in cents, or null. */
export function levelCentsOf(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replace(/[$,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  const cents = Math.round(n * 100);
  return cents > MAX_LEVEL_CENTS ? null : cents;
}
