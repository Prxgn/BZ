/**
 * The rules of keeping the price book, apart from the screens and the
 * database so that the list, the search and the scan box cannot each have
 * their own.
 *
 * Pure: nothing here reaches the database.
 */

/** The code a tag-along charge (a bottle deposit, a bag fee) is filed under.
    The same letters as TAG_CODE in lib/register/tagAdmin.ts, which cannot be
    imported here because it reaches the database; a check holds them equal. */
export const CHARGE_CODE = "TAG-";

/** A charge that rings with another item, not something on a shelf. */
export function isCharge(upc: string): boolean {
  return upc.startsWith(CHARGE_CODE);
}

type Figures = { retailPrice: number; unitCost: number };

/**
 * Why a row cannot be kept as it is, or null.
 *
 * The list's form already asks for a barcode and a name; this is the same
 * rule where it cannot be skipped. A blank row was a line on the register
 * nobody could find, and a price below zero rang as money handed back.
 */
export function itemProblem(row: { upc?: unknown; description?: unknown; retailPrice?: unknown; unitCost?: unknown }): string | null {
  if (typeof row.upc !== "string" || row.upc.trim() === "") return "An item needs a barcode, or a code of your own.";
  if (typeof row.description !== "string" || row.description.trim() === "") return "An item needs a name.";
  if (Number(row.retailPrice) < 0) return "A price can't be below zero.";
  if (Number(row.unitCost) < 0) return "A cost can't be below zero.";
  return null;
}

const moved = (a: number, b: number) => Math.abs(a - b) > 0.001;

/**
 * The row of price history a save leaves behind, or null when neither the
 * price nor the cost moved.
 *
 * Every way of changing a price has to leave one. An invoice's cost change
 * is waiting for an answer for as long as it is the item's NEWEST row, and
 * Shelf labels reads the same table for what to reprint: a price edited in
 * the list left none, so the invoice went on asking and the label was
 * never offered.
 *
 * A new item with no price and no cost has no history to start.
 */
export function priceMove(before: Figures | null, after: Figures): { oldPrice: number | null; newPrice: number; oldCost: number | null; newCost: number } | null {
  if (!before) {
    if (!(after.retailPrice > 0) && !(after.unitCost > 0)) return null;
    return { oldPrice: null, newPrice: after.retailPrice, oldCost: null, newCost: after.unitCost };
  }
  if (!moved(before.retailPrice, after.retailPrice) && !moved(before.unitCost, after.unitCost)) return null;
  return { oldPrice: before.retailPrice, newPrice: after.retailPrice, oldCost: before.unitCost, newCost: after.unitCost };
}

/** Everything an item can be tied to, as counts. */
export type ItemUses = { invoices: number; sales: number; deals: number; carriers: number; stock: number; levels: number };

/**
 * Why an item cannot be deleted, or null.
 *
 * One click on the × took an item out of the book with everything that
 * hung from it: its price history, its place on deals and price lists, its
 * stock count, and the link from every invoice line that brought it in.
 * An item with a past is switched off instead (For sale unticked), which
 * is what the register reads anyway. Only one that was never used — a
 * typing mistake — can go.
 */
export function deleteProblem(name: string, uses: ItemUses): string | null {
  const why =
    uses.invoices > 0 ? "has come in on an invoice" :
    uses.sales > 0 ? "has been sold at the register" :
    uses.carriers > 0 ? "is a charge that rings with other items" :
    uses.deals > 0 ? "is on a deal" :
    uses.levels > 0 ? "is on a price list" :
    uses.stock > 0 ? "has a stock count" :
    null;
  if (!why) return null;
  return `${name || "This item"} ${why}, so it can't be deleted. Untick For sale instead: the register stops ringing it and its history stays.`;
}

/** What the list shows for a margin: nothing without a cost to take it of. */
export function marginText(unitCost: number, retailPrice: number, forSale: boolean): string {
  if (!forSale || !(retailPrice > 0)) return "—";
  if (!(unitCost > 0)) return "No cost";
  return `${(((retailPrice - unitCost) / retailPrice) * 100).toFixed(1)}%`;
}

/** The questions the tiles above the book ask, each a search. */
export type BookQuestion = "unpriced" | "belowCost" | "noCost";

/**
 * What each tile's figure is a count of, as the filters Search takes.
 *
 * They have to be the tile's own sum (`bookFigures`): for sale, goods
 * only, and the same line between priced and not. A list one row longer
 * than the figure that opened it is a figure nobody trusts again.
 */
export const QUESTIONS: Record<BookQuestion, { title: string; filters: Record<string, string> }> = {
  unpriced: { title: "For sale with no price yet", filters: { active: "yes", charges: "no", priceOp: "lt", price: "0.005" } },
  belowCost: { title: "Priced below what they cost", filters: { active: "yes", charges: "no", priceOp: "gt", price: "0", marginOp: "lt", margin: "0" } },
  noCost: { title: "Priced, with no cost on file", filters: { active: "yes", charges: "no", priceOp: "gt", price: "0", costOp: "lt", cost: "0.005" } },
};
