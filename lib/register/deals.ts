import { fmt, grossCents, type CartLine } from "./cart";

/**
 * Deals: a price the store sets for buying more than one.
 *
 * Two kinds cover what a convenience store runs. "2 for $5" — any so many
 * of the things on the deal, for one price. And "buy 2 get 1 free" — pay
 * for some, get the next ones free or at so much off.
 *
 * Worked out from what is on the sale, by the same code on the screen and
 * on the server, and never typed by a cashier: a deal is the owner's price
 * and a discount is the cashier's decision, and the two are kept apart all
 * the way to the shift report so that one cannot hide in the other.
 *
 * Like the cart, this imports nothing that reaches the database.
 */

export type DealKind = "PRICE" | "FREE";

export interface Deal {
  id: string;
  /** What the owner called it. May be empty: dealLabel says it then. */
  name: string;
  kind: DealKind;
  /** PRICE: how many for the price. FREE: how many are paid for. */
  buyQty: number;
  /** PRICE: what that many cost together, in cents. */
  priceCents: number;
  /** FREE: how many come at the reduced price. */
  getQty: number;
  /** FREE: how much off those, in percent. 100 is free. */
  percentOff: number;
  /** First and last day it runs, YYYY-MM-DD. Empty is "no limit". */
  startDate: string;
  endDate: string;
  itemIds: readonly string[];
}

export const MAX_DEAL_QTY = 24;
export const MAX_DEAL_ITEMS = 400;

/** The deal in the words on a shelf tag. */
export function dealLabel(d: Pick<Deal, "kind" | "buyQty" | "priceCents" | "getQty" | "percentOff">): string {
  if (d.kind === "PRICE") return `${d.buyQty} for ${fmt(d.priceCents)}`;
  return `Buy ${d.buyQty} get ${d.getQty} ${d.percentOff >= 100 ? "free" : `${d.percentOff}% off`}`;
}

/** What prints on the receipt: the owner's name for it, or the tag. */
export function dealTitle(d: Deal): string {
  return d.name.trim() || dealLabel(d);
}

/** Why a deal cannot be saved as it stands, or null if it can. One set of
    rules for the form and the server, so the form never offers what the
    server will refuse. */
export function dealProblem(d: Pick<Deal, "kind" | "buyQty" | "priceCents" | "getQty" | "percentOff" | "startDate" | "endDate" | "itemIds">): string | null {
  const whole = (n: number) => Number.isInteger(n);
  if (d.kind !== "PRICE" && d.kind !== "FREE") return "Pick what kind of deal it is.";
  if (!whole(d.buyQty) || d.buyQty < 1 || d.buyQty > MAX_DEAL_QTY) return `How many has to be between 1 and ${MAX_DEAL_QTY}.`;
  if (d.kind === "PRICE") {
    // Nothing for free through this door: a price of zero is a giveaway
    // of the whole shelf, and that is a typo far more often than a plan.
    if (!whole(d.priceCents) || d.priceCents < 1 || d.priceCents > 10_000_00) return "Give the deal a price.";
  } else {
    if (!whole(d.getQty) || d.getQty < 1 || d.getQty > MAX_DEAL_QTY) return `How many they get has to be between 1 and ${MAX_DEAL_QTY}.`;
    if (!whole(d.percentOff) || d.percentOff < 1 || d.percentOff > 100) return "How much off has to be between 1% and 100%.";
  }
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (d.startDate && !day.test(d.startDate)) return "That start day isn't a date.";
  if (d.endDate && !day.test(d.endDate)) return "That end day isn't a date.";
  if (d.startDate && d.endDate && d.endDate < d.startDate) return "It ends before it starts.";
  if (d.itemIds.length === 0) return "Add at least one item to the deal.";
  if (d.itemIds.length > MAX_DEAL_ITEMS) return `A deal takes up to ${MAX_DEAL_ITEMS} items.`;
  return null;
}

/** Whether a deal is running on a day. Days compare as text: they are
    YYYY-MM-DD in the store's own time, the same day the sale is filed on. */
export function dealRunsOn(d: Pick<Deal, "startDate" | "endDate">, date: string): boolean {
  if (d.startDate && date < d.startDate) return false;
  if (d.endDate && date > d.endDate) return false;
  return true;
}

/** Share an amount over some unit prices, in whole cents that add up to
    exactly the amount — the odd cents to the largest remainders. */
function share(amount: number, units: readonly number[]): number[] {
  const base = units.reduce((s, u) => s + u, 0);
  if (base <= 0 || amount <= 0) return units.map(() => 0);
  const exact = units.map((u) => (u * amount) / base);
  const out = exact.map(Math.floor);
  let left = amount - out.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Price a sale's lines against the store's deals.
 *
 * Returns the lines with `dealCents` and `dealName` set afresh on every
 * one — anything a line arrived carrying is discarded, so a figure sent by
 * a browser, or left over from before a quantity changed, counts for
 * nothing.
 *
 * Each deal looks at the things on it that are being sold (not returned,
 * not a paidout, a whole number of them), dearest first. A "2 for $5"
 * takes them two at a time and charges five dollars for each pair — and
 * leaves a pair alone if it already costs less than that. A "buy 2 get 1"
 * makes up threes and takes the money off the cheapest ones in them, the
 * way the tag is read at any counter: the lesser one is the free one.
 * Whatever is left over is at its shelf price.
 *
 * What comes off a group is shared over the things in it by price, so two
 * items taxed differently each lose their own share of the tax.
 *
 * A line is priced by one deal only, the first that gives it something;
 * the server does not let one item sit in two running deals, so in
 * practice "first" is never a choice.
 */
export function applyDeals<T extends CartLine>(lines: readonly T[], deals: readonly Deal[], date: string): T[] {
  const off = lines.map(() => 0);
  const name = lines.map(() => "");
  const taken = lines.map(() => false);

  for (const deal of deals) {
    if (!dealRunsOn(deal, date) || dealProblem(deal)) continue;
    const on = new Set(deal.itemIds);
    // One entry per single thing: [which line, its price].
    const units: (readonly [number, number])[] = [];
    lines.forEach((l, i) => {
      if (taken[i] || !l.itemId || !on.has(l.itemId)) return;
      if (l.negative || l.refund || !Number.isInteger(l.qty) || l.qty <= 0 || l.unitCents <= 0) return;
      // Already at a special price: a level's price is the whole of what
      // that customer was promised, and a deal stacked on top of it is a
      // price nobody set.
      if (l.levelName) return;
      for (let n = 0; n < l.qty; n++) units.push([i, l.unitCents]);
    });
    units.sort((a, b) => b[1] - a[1] || a[0] - b[0]);

    const gained = lines.map(() => 0);
    if (deal.kind === "PRICE") {
      for (let g = 0; g + deal.buyQty <= units.length; g += deal.buyQty) {
        const group = units.slice(g, g + deal.buyQty);
        const saving = group.reduce((s, u) => s + u[1], 0) - deal.priceCents;
        if (saving <= 0) continue; // already cheaper than the deal: leave it be
        share(saving, group.map((u) => u[1])).forEach((c, k) => (gained[group[k][0]] += c));
      }
    } else {
      const size = deal.buyQty + deal.getQty;
      const groups = Math.floor(units.length / size);
      // The dearest make up the groups; the cheapest of those are the
      // ones that come off.
      for (const [i, cents] of units.slice(groups * size - groups * deal.getQty, groups * size)) {
        gained[i] += Math.round((cents * deal.percentOff) / 100);
      }
    }

    gained.forEach((c, i) => {
      if (c <= 0) return;
      off[i] = Math.min(c, grossCents(lines[i]));
      name[i] = dealTitle(deal);
      taken[i] = true;
    });
  }

  return lines.map((l, i) => ({ ...l, dealCents: off[i] > 0 ? off[i] : undefined, dealName: off[i] > 0 ? name[i] : undefined }));
}
