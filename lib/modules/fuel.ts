/**
 * What a fuel delivery costs, grade by grade.
 *
 * A tanker drops more than one product and the bill of lading prices each
 * separately. Until now a delivery carried one set of totals with no grade
 * on it, which can say what the load cost but never what a gallon of regular
 * cost — the figure every fuel margin in the app was missing.
 */

export const FUEL_GRADES = [
  ["REG", "Regular"],
  ["MID", "Mid grade"],
  ["PRE", "Premium"],
  ["DSL", "Diesel"],
] as const;

export type FuelGrade = (typeof FUEL_GRADES)[number][0];

/**
 * The grades that live in the ground.
 *
 * Mid grade is not one of them. It is blended at the dispenser out of the
 * regular and premium tanks, so a forecourt selling three gasolines still
 * holds two: a mid-grade tank and a mid-grade line on a bill of lading are
 * both figures that cannot be true. The pump still SELLS mid, which is why
 * the sale side keeps all four and only the buy side is cut back.
 */
export const TANK_GRADES = FUEL_GRADES.filter(([g]) => g !== "MID");

/**
 * The premium share of a blended mid-grade gallon.
 *
 * Octane blends straight, so the share follows from the three numbers on the
 * island: at 87 / 89 / 93 it is (89 - 87) / (93 - 87) = one third premium to
 * two thirds regular. A store posting 91 premium instead blends half and
 * half, which is the one thing to change here if the island says 91.
 */
export const MID_PREMIUM_SHARE = (89 - 87) / (93 - 87);

/**
 * Cost per gallon delivered, or null when nobody has said what it cost.
 *
 * Gallons are not a cost. A drop keyed as 8,500 gallons with no dollars on
 * it — which is how a delivery gets entered while the bill of lading is
 * still in the truck — divides out to $0.00 a gallon, and $0.00 a gallon
 * turns every dollar of fuel on the forecourt into profit. The question is
 * never whether fuel arrived; it is whether anybody has said what it cost.
 */
export function costPerGallonDelivered(cost: number, gallons: number): number | null {
  const c = Number(cost) || 0;
  const g = Number(gallons) || 0;
  if (g <= 0 || c <= 0) return null;
  return c / g;
}

/** Which tanks a mid-grade gallon actually came out of. */
export function midDraw(gallons: number): { REG: number; PRE: number } {
  const g = Number(gallons) || 0;
  const pre = g * MID_PREMIUM_SHARE;
  return { REG: g - pre, PRE: pre };
}

/**
 * What a blended gallon of mid grade cost, from what its two parts cost.
 * Null unless both parts have a cost — half a blend priced is not a price.
 */
export function midCostPerGallon(reg: number | null, pre: number | null): number | null {
  if (reg === null || pre === null) return null;
  return reg * (1 - MID_PREMIUM_SHARE) + pre * MID_PREMIUM_SHARE;
}

export function gradeName(grade: string): string {
  return FUEL_GRADES.find(([g]) => g === grade)?.[1] ?? grade;
}

export interface DeliveryLine {
  grade: string;
  /** What came off the truck. */
  grossGallons: number;
  /** The same fuel corrected to 60 degrees. The bill prices this one. */
  netGallons: number;
  /** The fuel itself, before anything is added to it. */
  amount: number;
  /** Taxes, freight and whatever else the jobber put on this line. */
  taxFreight: number;
}

export interface LineFigures extends DeliveryLine {
  /** Gross less net. Warm fuel measures bigger than it is; this is the gap. */
  shrink: number;
  /** The fuel alone, per net gallon. */
  perGallon: number | null;
  /** What the taxes and freight add, per net gallon. */
  taxPerGallon: number | null;
  /** What the gallon actually cost, landed. */
  totalPerGallon: number | null;
  /** Fuel plus everything on it. */
  total: number;
}

/**
 * Per-gallon figures for one line.
 *
 * Divided by NET, not gross. The jobber prices temperature-corrected gallons
 * and the store is billed for those; dividing by gross would quietly
 * understate the cost of every gallon it actually paid for. Null rather than
 * zero where there is nothing to divide by, because "this gallon cost
 * nothing" and "nobody has said yet" are not the same statement.
 */
export function lineFigures(l: DeliveryLine): LineFigures {
  const net = Number(l.netGallons) || 0;
  const amount = Number(l.amount) || 0;
  const taxFreight = Number(l.taxFreight) || 0;
  const per = (n: number) => (net > 0 ? n / net : null);
  return {
    ...l,
    grossGallons: Number(l.grossGallons) || 0,
    netGallons: net,
    amount,
    taxFreight,
    shrink: (Number(l.grossGallons) || 0) - net,
    perGallon: per(amount),
    taxPerGallon: per(taxFreight),
    totalPerGallon: per(amount + taxFreight),
    total: amount + taxFreight,
  };
}

export interface DeliveryTotals {
  grossGallons: number;
  netGallons: number;
  shrink: number;
  amount: number;
  taxFreight: number;
  total: number;
  /** Landed cost across the whole load. */
  perGallon: number | null;
  lines: LineFigures[];
}

export function deliveryTotals(lines: DeliveryLine[]): DeliveryTotals {
  const figures = lines.map(lineFigures);
  const sum = (pick: (f: LineFigures) => number) => figures.reduce((t, f) => t + pick(f), 0);
  const netGallons = sum((f) => f.netGallons);
  const amount = sum((f) => f.amount);
  const taxFreight = sum((f) => f.taxFreight);
  return {
    grossGallons: sum((f) => f.grossGallons),
    netGallons,
    shrink: sum((f) => f.shrink),
    amount,
    taxFreight,
    total: amount + taxFreight,
    perGallon: netGallons > 0 ? (amount + taxFreight) / netGallons : null,
    lines: figures,
  };
}

/**
 * Does the payment cover the load?
 *
 * A delivery settled for the wrong figure is the kind of thing that is only
 * ever found months later against a jobber statement, so the screen says so
 * on the day. Half a cent of slack, because a bill of lading rounds.
 */
export function paymentGap(total: number, paid: number): number {
  const gap = (Number(paid) || 0) - (Number(total) || 0);
  return Math.abs(gap) < 0.005 ? 0 : gap;
}

/**
 * What the last gallon into this grade cost, landed.
 *
 * Deliberately the latest delivery rather than a running average of what is
 * in the tank: an average needs an opening cost, and this app has never had
 * one. Claiming a weighted average it cannot compute would be inventing the
 * most important figure on the screen. "Last in at" is true, and it is what
 * a manager pricing the pump this morning actually wants.
 */
export function lastCostPerGallon(
  deliveries: { date: string; lines: DeliveryLine[] }[],
  grade: string
): { perGallon: number; date: string } | null {
  const withGrade = deliveries
    .filter((d) => d.lines.some((l) => l.grade === grade && (Number(l.netGallons) || 0) > 0))
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = withGrade[withGrade.length - 1];
  if (!latest) return null;
  // One drop can carry two lines of the same grade off two compartments.
  const lines = latest.lines.filter((l) => l.grade === grade);
  const t = deliveryTotals(lines);
  return t.perGallon === null ? null : { perGallon: t.perGallon, date: latest.date };
}
