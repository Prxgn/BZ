/**
 * An invoice, as it gets keyed.
 *
 * The point of this file is that almost nothing on a purchase form should
 * have to be typed twice. Cost and the department's margin give the shelf
 * price; the lines give the invoice total; the invoice total gives the
 * payment. Every one of those is arithmetic somebody is otherwise doing in
 * their head against a paper invoice at the end of a shift.
 */

/** Below this a margin is treated as none; at 1 the division is undefined. */
const MAX_MARGIN = 0.99;

/**
 * Shelf price from cost, at a department's margin.
 *
 * MARGIN, not markup. The trade quotes the share of the SELLING price it
 * keeps, so cost is divided by what is left over rather than multiplied by
 * the margin: $299.98 at 30% is $428.54, where a 30% markup would say
 * $389.97. A fifth of the price apart, on every shelf in the store.
 */
export function retailFromCost(cost: number, margin: number): number {
  const c = Number(cost) || 0;
  const m = Number(margin) || 0;
  if (c <= 0) return 0;
  if (m <= 0) return round2(c);
  return round2(c / (1 - Math.min(m, MAX_MARGIN)));
}

/** And back the other way, for a line priced by hand. */
export function marginFromRetail(cost: number, retail: number): number | null {
  const c = Number(cost) || 0;
  const r = Number(retail) || 0;
  // Nothing to take a share of, and a shelf price under cost is a loss
  // rather than a margin — reported as what it is rather than clamped.
  if (r <= 0) return null;
  return (r - c) / r;
}

export interface PurchaseLine {
  departmentId?: string | null;
  cost: number;
  retail: number;
}

export interface PurchaseTotals {
  cost: number;
  retail: number;
  /** What the whole invoice makes, as a share of its retail. */
  margin: number | null;
}

export function purchaseTotals(lines: PurchaseLine[]): PurchaseTotals {
  const cost = round2(lines.reduce((t, l) => t + (Number(l.cost) || 0), 0));
  const retail = round2(lines.reduce((t, l) => t + (Number(l.retail) || 0), 0));
  return { cost, retail, margin: marginFromRetail(cost, retail) };
}

export interface Payments {
  paidCash: number;
  paidCard: number;
  paidCheck: number;
  paidEft: number;
}

export function paidTotal(p: Payments): number {
  return round2((Number(p.paidCash) || 0) + (Number(p.paidCard) || 0) + (Number(p.paidCheck) || 0) + (Number(p.paidEft) || 0));
}

/**
 * What is still owed on the invoice.
 *
 * Zero when it is settled, positive when part of it is still outstanding,
 * negative when more has been paid than the invoice came to. Nothing is
 * refused on the strength of it — an invoice genuinely can be left on
 * account — but the figure is shown, because an invoice quietly settled for
 * the wrong amount only ever surfaces against a vendor statement months
 * later.
 */
export function owing(cost: number, p: Payments): number {
  const gap = round2((Number(cost) || 0) - paidTotal(p));
  return Math.abs(gap) < 0.005 ? 0 : gap;
}

export type TenderKey = keyof Payments;

/** A balance the form put into a payment box by itself, and has not been
    touched since: which box, and exactly what was put there. */
export interface TenderOffer {
  key: TenderKey;
  value: string;
}

/**
 * What an empty payment box is offered when it is reached: the rest of the
 * invoice, or nothing when the box already holds a figure or nothing is
 * left to pay.
 */
export function tenderOffer(cost: number, boxes: Record<TenderKey, string>, key: TenderKey): TenderOffer | null {
  if ((Number(boxes[key]) || 0) !== 0) return null;
  const rest = round2((Number(cost) || 0) - paidTotal(asPayments(boxes)));
  return rest > 0 ? { key, value: String(rest) } : null;
}

/**
 * What typing a figure into one payment box does to the boxes.
 *
 * The offer is a convenience for the box somebody chose. Reached by Tab on
 * the way to another box it is nobody's choice, and it used to stay: cash,
 * Tab, Tab, then the check typed in left the same balance in Card as well,
 * and a $384.95 invoice was saved as settled by $584.95. So an offer that
 * was never touched gives way the moment a figure is typed anywhere else.
 * One that was typed over, or changed at all, is the person's own and stays.
 */
export function tenderTyped(
  boxes: Record<TenderKey, string>,
  key: TenderKey,
  value: string,
  offer: TenderOffer | null
): { patch: Partial<Record<TenderKey, string>>; offer: TenderOffer | null } {
  if (!offer || offer.key === key) return { patch: { [key]: value }, offer: null };
  // Changed since it was offered, so it is not an offer any more.
  if (boxes[offer.key] !== offer.value) return { patch: { [key]: value }, offer: null };
  if (!((Number(value) || 0) > 0)) return { patch: { [key]: value }, offer };
  return { patch: { [key]: value, [offer.key]: "" }, offer: null };
}

const asPayments = (boxes: Record<TenderKey, string>): Payments => ({
  paidCash: Number(boxes.paidCash) || 0,
  paidCard: Number(boxes.paidCard) || 0,
  paidCheck: Number(boxes.paidCheck) || 0,
  paidEft: Number(boxes.paidEft) || 0,
});

/**
 * What a day's purchases took out of the till.
 *
 * Cash only. This is the figure the close-out counts as paid out, so it is
 * worked out here once: a check or a card payment never left the drawer,
 * and adding one in would put the day short by an invoice nobody paid in
 * cash.
 */
export function cashPaid(purchases: readonly { [field: string]: unknown }[]): number {
  return round2(purchases.reduce((t, p) => t + (Number(p.paidCash) > 0 ? Number(p.paidCash) : 0), 0));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
