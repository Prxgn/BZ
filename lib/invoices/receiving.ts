import { marginFromRetail, retailFromCost } from "@/lib/modules/purchase";
import { priceForMargin } from "@/lib/insights/analyze";
import { checkDigitOk, gtin } from "@/lib/pricebook/upc";

/**
 * What an invoice means once its lines are agreed: units in, cost by
 * department, and which costs moved.
 *
 * Shared by the screen and the server, so what somebody approves is what is
 * stored. It must never import anything that reaches the database.
 *
 * Two units are in play and mixing them up is the bug to fear. An invoice
 * bills in CASES. The price book, the register and the stock count are in
 * SINGLES: one can, one bottle, one pack. Everything stored is in singles.
 */

/** A line as the screen sends it. */
export interface ReceivedLine {
  upc: string;
  description: string;
  departmentId: string | null;
  cases: number;
  unitsPerCase: number;
  caseCost: number;
  /** Tax, a deposit, delivery: money on the invoice that is not stock. */
  charge: boolean;
  /** Stock the store uses and does not sell: cups, bags, till rolls. It is
      received and costed like anything else and never offered at the till. */
  notForSale?: boolean;
}

export interface Delivery {
  date: string;
  vendor: string;
  unitCost: number;
}

/** What the store already knows about a barcode. */
export interface KnownItem {
  itemId: string;
  description: string;
  departmentId: string | null;
  /** Null when nobody has said. A pack size of 1 is only the column default. */
  unitsPerCase: number | null;
  unitCost: number;
  retailPrice: number;
  /** False for something the store keeps for its own use. */
  forSale: boolean;
  /** Newest first. */
  deliveries: Delivery[];
}

/**
 * The price a known item is selling at, when an invoice must leave it on
 * sale. Somebody ticking the wrong box on a delivery would otherwise take a
 * selling item off the register, and the first anyone knew would be a
 * customer at the counter.
 */
export const sellingAt = (known: KnownItem | undefined): number | null => (known && known.forSale && known.retailPrice > 0 ? known.retailPrice : null);

/**
 * What recording a line does to whether its item is for sale: true or false
 * to set it, null to leave it alone.
 *
 * Something new is for sale unless the line says otherwise. Something known
 * follows the line, except that an item already selling at a price stays.
 */
export function saleAfter(notForSale: boolean, known: KnownItem | undefined): boolean | null {
  if (!known) return !notForSale;
  if (sellingAt(known) !== null) return null;
  return known.forSale === !notForSale ? null : !notForSale;
}

/**
 * Why a line's goods stay out of the price book, in words for the person
 * keying the invoice, or null when they go in.
 *
 * The price book is kept by barcode. A line with none has nothing to be
 * filed under, and one whose barcode does not add up is a misread or a
 * mistyped digit: filed as it stands it would never scan at the till. Both
 * were left out without a word, so the item never came up to be priced and
 * nobody was told why. The rule is here, once, so the screen says exactly
 * what the server is about to do.
 *
 * A barcode the store already carries is not in doubt, whatever its check
 * digit says. A charge is money and was never going in.
 */
export function outOfBook(l: { upc: string; charge?: boolean }, known: KnownItem | undefined): string | null {
  if (l.charge || known) return null;
  if (!gtin(l.upc)) return NO_BARCODE;
  return checkDigitOk(l.upc) ? null : WRONG_BARCODE;
}
export const NO_BARCODE =
  "No barcode, so this will not go into Price book. It is still received and counted in the purchase. Type the barcode off the pack to have it priced and sold.";
export const WRONG_BARCODE =
  "This barcode does not add up, so a digit is probably wrong. Check it against the pack. Left as it is, the item will not go into Price book.";

/** Whether a line marked as the store's own is taken at its word. */
export const keptForStore = (notForSale: boolean | undefined, known: KnownItem | undefined): boolean => Boolean(notForSale) && sellingAt(known) === null;

const cents = (n: number) => Math.round((Number(n) || 0) * 100);
const round2 = (n: number) => cents(n) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

export const lineCost = (l: Pick<ReceivedLine, "cases" | "caseCost">) => cents(l.cases * l.caseCost) / 100;
export const unitsIn = (l: Pick<ReceivedLine, "cases" | "unitsPerCase">) => Math.round(l.cases * l.unitsPerCase * 1000) / 1000;
/**
 * The case size to remember from a line, or null to leave it as it was.
 *
 * One is never learned over a real size. A vendor's CSV counts in singles, so
 * every line of it is "a case of one", and taking that at its word turned a
 * case of 12 into a case of 1 — and the next scanned case into a single can.
 */
export const learnedCase = (was: number | null, now: number) => (Number.isInteger(now) && now > 1 && now !== was ? now : null);
/** Four places: a cent a case is a fraction of a cent a can, and rounding
    it away here would hide a price rise or invent one. */
export const costEach = (l: Pick<ReceivedLine, "caseCost" | "unitsPerCase">) => (l.unitsPerCase > 0 ? round4(l.caseCost / l.unitsPerCase) : 0);
export const invoiceTotal = (lines: Pick<ReceivedLine, "cases" | "caseCost">[]) =>
  lines.reduce((t, l) => t + cents(lineCost(l)), 0) / 100;

/** Cost by department, and what it should sell for at each one's margin. */
export function departmentCosts(
  lines: Pick<ReceivedLine, "departmentId" | "cases" | "caseCost" | "notForSale">[],
  marginOf: (departmentId: string) => number
): { departmentId: string | null; cost: number; retail: number }[] {
  const by = new Map<string | null, { cost: number; selling: number }>();
  for (const l of lines) {
    const have = by.get(l.departmentId) ?? { cost: 0, selling: 0 };
    const c = cents(lineCost(l));
    by.set(l.departmentId, { cost: have.cost + c, selling: have.selling + (l.notForSale ? 0 : c) });
  }
  return [...by].filter(([, c]) => c.cost !== 0).map(([departmentId, c]) => {
    const margin = departmentId ? marginOf(departmentId) : 0;
    // No margin set is no shelf price, the same as the Purchases grid: a
    // department of bags and till rolls is not for sale at cost. Nor is a
    // line marked as the store's own: it is paid for and sells for nothing.
    return { departmentId, cost: c.cost / 100, retail: margin > 0 && c.selling !== 0 ? retailFromCost(c.selling / 100, margin) : 0 };
  });
}

/**
 * The cost to compare a new one with, or null when there is nothing fair.
 *
 * An invoice found under the counter and entered late is compared with what
 * came before it, never with what came after: otherwise last month's price
 * reads as today's price cut, and overwrites it.
 */
export function lastPaid(known: KnownItem, receivedOn: string): { unitCost: number; date: string; vendor: string; rounded: boolean } | null {
  const before = known.deliveries.find((d) => d.date <= receivedOn);
  if (known.deliveries.some((d) => d.date > receivedOn)) return null;
  /* The delivery is exact and the price book may have been typed to the
     cent. If they agree to the cent the delivery is the better figure; if
     not, somebody has corrected the book since, and the book stands. */
  if (before && round2(before.unitCost) === round2(known.unitCost)) return { ...before, rounded: false };
  if (known.unitCost > 0) return { unitCost: known.unitCost, date: before?.date ?? "", vendor: before?.vendor ?? "", rounded: known.unitCost === round2(known.unitCost) };
  return before ? { ...before, rounded: false } : null;
}

export interface CostMove {
  oldEach: number;
  newEach: number;
  oldCase: number;
  newCase: number;
  percent: number;
  date: string;
  vendor: string;
}

/** The cost move on a line, or null when it did not move. */
export function costMove(line: Pick<ReceivedLine, "caseCost" | "unitsPerCase">, known: KnownItem | undefined, receivedOn: string): CostMove | null {
  if (!known || !(line.caseCost > 0) || !(line.unitsPerCase > 0)) return null;
  const last = lastPaid(known, receivedOn);
  if (!last || !(last.unitCost > 0)) return null;
  const was = last.unitCost * line.unitsPerCase;
  const diff = line.caseCost - was;
  // Under a cent a case is rounding: a book cost typed to the cent can be
  // half a cent out on every single unit in the case, a stored delivery a
  // two-hundredth of that.
  const slack = 0.0099 + (last.rounded ? 0.005 : 0.00005) * line.unitsPerCase;
  if (Math.abs(diff) < slack) return null;
  return {
    oldEach: last.unitCost,
    newEach: costEach(line),
    oldCase: round2(was),
    newCase: line.caseCost,
    percent: Math.round((diff / was) * 1000) / 10,
    date: last.date,
    vendor: last.vendor,
  };
}

/* ---------------- Price updates waiting for an answer ---------------- */

/** Written on the PriceChange an invoice makes, with the invoice's id after
    it, so that deleting the invoice can take its price changes with it. */
export const INVOICE_REASON = "vendor_invoice";

export interface ChangeRow {
  itemId: string;
  oldCost: number | null;
  newCost: number | null;
  newPrice: number;
  reason: string;
  effectiveOn: string;
  item: {
    upc: string;
    description: string;
    unitCost: number;
    retailPrice: number;
    packSize: number;
    /** False when the store keeps it for its own use. Absent means for sale. */
    active?: boolean;
    department: { name: string; margin: number } | null;
  };
}

export interface PriceUpdate {
  id: string;
  upc: string;
  description: string;
  department: string;
  packSize: number;
  /** Null for something the store has not sold before. */
  oldCost: number | null;
  newCost: number;
  percent: number | null;
  retailPrice: number;
  suggested: number | null;
  since: string;
}

/**
 * What a shelf price keeps, as a percent of that price, to one place.
 *
 * Margin, not markup: the share of the SELLING price, the way the trade
 * quotes it and the way the department's own figure is kept. Null where
 * there is nothing to take a share of — no price yet, or no cost on file,
 * where "100%" would be a number that means nothing. Below cost it is
 * negative, and said as it is.
 */
export function marginPercent(cost: number, price: number): number | null {
  if (!(Number(cost) > 0)) return null;
  const m = marginFromRetail(cost, price);
  return m === null ? null : Math.round(m * 1000) / 10;
}

/**
 * The shelf price that keeps this margin on this cost, to the cent, or
 * null where no price does: no cost to work from, or a margin that is not
 * one. Nothing at or past 100% — the whole price cannot be profit — and
 * nothing below zero: a price under cost is typed as a price, on purpose,
 * not arrived at by a slipped minus sign.
 */
export function priceAtMargin(cost: number, percent: number): number | null {
  if (!(Number(cost) > 0) || !Number.isFinite(percent) || percent < 0 || percent > 99) return null;
  return retailFromCost(cost, percent / 100);
}

/** A shelf price that keeps what the item was making. */
export function suggestedPrice(oldCost: number | null, newCost: number, retail: number, departmentMargin: number): number | null {
  const own = oldCost && retail > oldCost ? (retail - oldCost) / retail : null;
  const margin = own ?? departmentMargin;
  if (!(margin > 0) || margin >= 1 || !(newCost > 0)) return null;
  return round2(priceForMargin(newCost, margin * 100));
}

/**
 * Cost changes nobody has answered yet, given every change newest first.
 *
 * There is no "done" flag. An answer IS a price change — a new price, or the
 * old one kept on purpose — so a later row from anywhere but an invoice
 * closes it, whether it was made here, at the shelf or on the register.
 */
export function openPriceUpdates(rows: ChangeRow[]): PriceUpdate[] {
  const byItem = new Map<string, ChangeRow[]>();
  for (const r of rows) byItem.set(r.itemId, [...(byItem.get(r.itemId) ?? []), r]);
  const out: PriceUpdate[] = [];
  for (const [id, changes] of byItem) {
    const top = changes[0];
    const { item } = top;
    if (!top.reason.startsWith(INVOICE_REASON) || top.newCost === null) continue;
    // Nothing the store uses itself has a shelf price to reconsider.
    if (item.active === false) continue;
    // The items list edits an item without leaving a row, so look at the
    // item too: a price or cost that has moved since has been dealt with.
    if (Math.abs(item.retailPrice - top.newPrice) > 0.004 || Math.abs(item.unitCost - top.newCost) > 0.00005) continue;
    // Two rises in a row are one rise from where the price was last agreed.
    const answered = changes.findIndex((c) => !c.reason.startsWith(INVOICE_REASON));
    const first = changes[(answered === -1 ? changes.length : answered) - 1];
    const oldCost = first.oldCost;
    if (oldCost === null ? item.retailPrice > 0 : Math.abs(oldCost - top.newCost) < 0.00005) continue;
    out.push({
      id,
      upc: item.upc,
      description: item.description,
      department: item.department?.name ?? "",
      packSize: item.packSize,
      oldCost,
      newCost: top.newCost,
      percent: oldCost ? Math.round(((top.newCost - oldCost) / oldCost) * 1000) / 10 : null,
      retailPrice: item.retailPrice,
      suggested: suggestedPrice(oldCost, top.newCost, item.retailPrice, item.department?.margin ?? 0),
      since: top.effectiveOn,
    });
  }
  // Rises first, biggest first: those are the ones losing money today.
  return out.sort((a, b) => (b.percent ?? -1000) - (a.percent ?? -1000) || a.description.localeCompare(b.description));
}

/* ---------------- New from invoices, waiting for a price ---------------- */

/** The most the price book lists at once; past it, it says so. */
export const MAX_TO_PRICE = 500;

/** Something that came in on an invoice, is for sale, and has no price. */
export interface ToPrice {
  id: string;
  upc: string;
  description: string;
  department: string;
  /** The department's margin, as a fraction, for a suggested price. */
  margin: number;
  unitCost: number;
  packSize: number;
  /** The latest delivery, when one can be found. */
  lastDate: string;
  lastVendor: string;
}

/** Newest delivery first: that is the box still on the floor. */
export const sortToPrice = (rows: ToPrice[]): ToPrice[] =>
  [...rows].sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.description.localeCompare(b.description) || a.id.localeCompare(b.id));

/** A first price for something new: its cost at the department's margin, or
    null when the department has none and the owner must say. */
export const firstPrice = (r: Pick<ToPrice, "unitCost" | "margin">): number | null => suggestedPrice(null, r.unitCost, 0, r.margin);

/* ---------------- What came in, and when ---------------- */

export interface StoredLine {
  itemId: string | null;
  upc: string;
  description: string;
  quantity: number;
  unitCost: number;
  date: string;
  vendor: string;
  invoiceNo: string;
  department: string;
  packSize: number;
}

export interface ReceivedItem {
  id: string;
  upc: string;
  description: string;
  department: string;
  units: number;
  packSize: number;
  got: { date: string; vendor: string; invoiceNo: string; units: number; unitCost: number }[];
}

/** Every item with its deliveries, latest first. */
export function receivedItems(lines: StoredLine[]): ReceivedItem[] {
  const by = new Map<string, ReceivedItem>();
  for (const l of lines) {
    if (!(l.quantity > 0)) continue;
    const id = l.itemId ?? (gtin(l.upc) || l.description.trim().toLowerCase());
    const row = by.get(id) ?? { id, upc: l.upc, description: l.description, department: l.department, units: 0, packSize: l.packSize, got: [] };
    row.units = Math.round((row.units + l.quantity) * 1000) / 1000;
    row.got.push({ date: l.date, vendor: l.vendor, invoiceNo: l.invoiceNo, units: l.quantity, unitCost: l.unitCost });
    by.set(id, row);
  }
  for (const r of by.values()) r.got.sort((a, b) => b.date.localeCompare(a.date));
  return [...by.values()].sort((a, b) => b.got[0].date.localeCompare(a.got[0].date) || a.description.localeCompare(b.description));
}
