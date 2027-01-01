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
 * The premium share of a blended mid-grade gallon, when nobody has said.
 *
 * Octane blends straight, so the share follows from the three numbers on the
 * island: at 87 / 89 / 93 it is (89 - 87) / (93 - 87) = one third premium to
 * two thirds regular. That is the common island and the right answer for a
 * store that never touches this.
 *
 * It is only the default, though. Which two-thirds a forecourt actually
 * blends depends on the octanes it posts and on the jobber's recipe — one
 * real Florida station runs 65% regular to 35% premium — so the figure
 * lives on the store and this is what it falls back to.
 */
export const MID_PREMIUM_SHARE = (89 - 87) / (93 - 87);

/**
 * Read a store's blend back, whatever is in the column.
 *
 * A share of 0 or 1 is not a blend, it is a grade — and a mid-grade tank
 * drawing nothing from premium would quietly cost the store the entire
 * difference between the two on every gallon. Anything outside the range
 * falls back to the octane figure rather than being used.
 */
export function midPremiumShare(stored: number | null | undefined): number {
  const n = Number(stored);
  return Number.isFinite(n) && n > 0 && n < 1 ? n : MID_PREMIUM_SHARE;
}

/** The two halves as whole percents, for a screen to show and edit. */
export function midBlendPercents(share: number): { regular: number; premium: number } {
  const pre = Math.round(midPremiumShare(share) * 1000) / 10;
  return { regular: Math.round((100 - pre) * 10) / 10, premium: pre };
}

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
export function midDraw(gallons: number, share?: number | null): { REG: number; PRE: number } {
  const g = Number(gallons) || 0;
  const pre = g * midPremiumShare(share ?? MID_PREMIUM_SHARE);
  return { REG: g - pre, PRE: pre };
}

/**
 * What a blended gallon of mid grade cost, from what its two parts cost.
 * Null unless both parts have a cost — half a blend priced is not a price.
 */
export function midCostPerGallon(reg: number | null, pre: number | null, share?: number | null): number | null {
  if (reg === null || pre === null) return null;
  const p = midPremiumShare(share ?? MID_PREMIUM_SHARE);
  return reg * (1 - p) + pre * p;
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
/**
 * ---------------------------------------------------------
 * THE DAY, ONE GRADE AT A TIME
 * ---------------------------------------------------------
 */

/** A tank, and what was read off it on the day being looked at. */
export interface TankDay {
  grade: string;
  capacity: number;
  openGallons: number;
  deliveredGallons: number;
  soldGallons: number;
  /** Stick or ATG. Zero when nobody measured. */
  actualGallons: number;
}

/**
 * The four figures a forecourt runs on, for one grade.
 *
 * Begin, sold, delivered, end — the same walk the scratch-off stock does,
 * because it is the same question: what was here, what moved, what is left.
 * A grade is the unit rather than a tank because that is what the pump
 * sells and what the jobber prices; two tanks of regular are one number to
 * everybody except the person sticking them.
 *
 * End is measured when somebody measured it and computed when nobody did.
 * The distinction is kept rather than hidden: a stick reading and
 * begin-plus-delivered-less-sold are different claims, and a screen that
 * shows the second while implying the first is how a leak goes unnoticed
 * for a month.
 */
export interface GradeDay {
  grade: string;
  label: string;
  capacity: number;
  begin: number;
  delivered: number;
  sold: number;
  /** What is left. Measured if anybody measured, otherwise the book figure. */
  end: number;
  /** Whether `end` came off a stick rather than out of the arithmetic. */
  endMeasured: boolean;
  /** Measured less book. Null when nobody measured, because then there is
      nothing to compare and a zero would read as "all square". */
  variance: number | null;
  /** What a gallon sold for today, from the day's own fuel sales. */
  soldPerGallon: number | null;
  /** What the last gallon in cost, landed. */
  costPerGallon: number | null;
}

export function gradeDay(
  grade: string,
  tanks: TankDay[],
  soldAmount: number | null,
  costPerGallon: number | null
): GradeDay {
  const mine = tanks.filter((t) => t.grade === grade);
  const sum = (pick: (t: TankDay) => number) => mine.reduce((a, t) => a + (Number(pick(t)) || 0), 0);

  const capacity = sum((t) => t.capacity);
  const begin = sum((t) => t.openGallons);
  const delivered = sum((t) => t.deliveredGallons);
  const sold = sum((t) => t.soldGallons);
  const book = begin + delivered - sold;

  // Measured only if somebody actually put a stick in. A tank left at zero
  // is a tank nobody read, not a tank that is empty.
  const measuredTanks = mine.filter((t) => (Number(t.actualGallons) || 0) > 0);
  const endMeasured = measuredTanks.length > 0 && measuredTanks.length === mine.length;
  const end = endMeasured ? sum((t) => t.actualGallons) : book;

  return {
    grade,
    label: gradeName(grade),
    capacity,
    begin,
    delivered,
    sold,
    end,
    endMeasured,
    variance: endMeasured ? round3(end - book) : null,
    soldPerGallon: sold > 0 && soldAmount !== null && soldAmount > 0 ? round3(soldAmount / sold) : null,
    costPerGallon,
  };
}

/**
 * ---------------------------------------------------------
 * WHAT A TANK IS KNOWN TO HOLD BEFORE ANYBODY READS IT
 * ---------------------------------------------------------
 *
 * A reading used to start from nothing every morning: opening gallons were
 * typed again from yesterday's sheet, and a delivery recorded under Daily
 * was typed a second time as "delivered". Left blank, both counted as zero,
 * and a tank that opened at "zero" and sticks at 5,740 reads 5,740 gallons
 * over — a figure that looks like an alarm and means nobody typed a box.
 * Both are already on file, so the screen starts from them.
 */

interface ReadingGallons {
  openGallons: number;
  deliveredGallons: number;
  soldGallons: number;
  actualGallons: number;
}

/**
 * What a tank held when its reading was done.
 *
 * The stick when somebody used one, the book figure when nobody did — the
 * same rule `gradeDay` reads an end by, so the next day opens on the number
 * the day before closed on, whichever kind it was.
 */
export function readingEnd(r: ReadingGallons): number {
  const actual = Number(r.actualGallons) || 0;
  if (actual > 0) return actual;
  return round3((Number(r.openGallons) || 0) + (Number(r.deliveredGallons) || 0) - (Number(r.soldGallons) || 0));
}

/**
 * Gallons a day's deliveries put in the ground, by grade.
 *
 * GROSS where the bill gave one: that is what came off the truck, and a
 * stick measures the fuel as it lies, not corrected to 60 degrees. Net only
 * when gross was never keyed — a delivery files itself on net alone — since
 * a figure a few gallons out is better than a tank that took no fuel.
 */
export function gallonsIn(deliveries: readonly { lines: readonly DeliveryLine[] }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of deliveries) {
    for (const l of d.lines) {
      const g = (Number(l.grossGallons) || 0) > 0 ? Number(l.grossGallons) : Number(l.netGallons) || 0;
      if (g > 0) out[l.grade] = round3((out[l.grade] ?? 0) + g);
    }
  }
  return out;
}

export interface TankFacts {
  /** What it held at its last reading before this day. Null when it has
      never been read: nothing is known, which is not the same as empty. */
  carried: number | null;
  /** What came in on this day, when that can be said of this tank. */
  delivered: number | null;
}

/**
 * The two figures, tank by tank.
 *
 * A bill of lading prices a grade and never says which tank the hose went
 * into. So a delivery is handed to a tank only when it is the one tank of
 * its grade; with two tanks of regular the split is the driver's, and
 * giving the whole load to each would count it twice.
 */
export function tankFacts(
  tanks: readonly { id: string; grade: string }[],
  carried: Record<string, number | null | undefined>,
  inByGrade: Record<string, number>
): Record<string, TankFacts> {
  const out: Record<string, TankFacts> = {};
  for (const t of tanks) {
    const alone = tanks.filter((x) => x.grade === t.grade).length === 1;
    const came = inByGrade[t.grade] ?? 0;
    out[t.id] = { carried: carried[t.id] ?? null, delivered: alone && came > 0 ? came : null };
  }
  return out;
}

/** A tank on a day nobody has read it yet: it still holds what it held,
    plus whatever the tanker left. Read tanks are returned as they were —
    a reading is somebody's count and is never rewritten from the books. */
export function standingTank<T extends TankDay & { read: boolean }>(t: T, facts: TankFacts | undefined): T {
  if (t.read || !facts) return t;
  return { ...t, openGallons: facts.carried ?? 0, deliveredGallons: facts.delivered ?? 0, soldGallons: 0, actualGallons: 0 };
}

/**
 * What a box on a reading counts as.
 *
 * Left empty it says what the books say; anything typed in it, a zero
 * included, is the person's and is never replaced. The figure is NOT copied
 * into the form: a copy outlives the tank and the day it was looked up for
 * — pick the other tank, or fix the date, and yesterday's opening would
 * follow along and be filed. Worked out from the empty box each time, it is
 * always the one for the tank and the day on the screen.
 */
export function boxOr(typed: string | null | undefined, known: number | null | undefined): number {
  if (typed !== null && typed !== undefined && String(typed).trim() !== "") return Number(typed) || 0;
  return Number(known) || 0;
}

/**
 * Gallons that came in on a reading's day and are not in it.
 *
 * A reading taken before the tanker came, or before the bill was keyed, has
 * nothing under delivered, and reads that many gallons over. It is said
 * beside the reading rather than written into it: only the person who stuck
 * the tank knows whether the stick went in before the hose or after.
 */
export function uncounted(r: { deliveredGallons: number }, facts: TankFacts | undefined): number {
  const came = facts?.delivered ?? 0;
  return came > 0 && (Number(r.deliveredGallons) || 0) === 0 ? came : 0;
}

/** The four boxes of a tank reading, as they were typed. */
export type ReadingBoxes = Partial<Record<"openGallons" | "deliveredGallons" | "soldGallons" | "actualGallons", string>>;

const typedIn = (v: string | null | undefined) => (v ?? "").trim() !== "";

/** Nothing typed in any of the four: nobody has started on this tank. */
export function blankReading(b: ReadingBoxes): boolean {
  return !typedIn(b.openGallons) && !typedIn(b.deliveredGallons) && !typedIn(b.soldGallons) && !typedIn(b.actualGallons);
}

export interface ReadingNow {
  /** Opening plus delivered less sold, an empty box counting as the books'. */
  book: number;
  /** The stick less the book. Null until the tank has been stuck: with the
      opening filled in from the books, a blank stick read as the whole
      tank short. */
  variance: number | null;
  /** What the tank holds, for its gauge: the stick, or the book figure
      when nobody has stuck it. Null when nothing at all is known of it. */
  holds: number | null;
}

/**
 * A tank's card as it stands: the boxes as typed, over what the books know.
 *
 * One function for every card, so the figure under the boxes, the gauge
 * beside them and what is filed are the same sum. The page used to work the
 * book figure out in the component, for the one tank picked from a list.
 */
export function readingNow(b: ReadingBoxes, facts: TankFacts | undefined): ReadingNow {
  const open = boxOr(b.openGallons, facts?.carried);
  const delivered = boxOr(b.deliveredGallons, facts?.delivered);
  const sold = Number(b.soldGallons) || 0;
  const book = open + delivered - sold;
  const stuck = typedIn(b.actualGallons);
  const actual = Number(b.actualGallons) || 0;
  const known = !blankReading(b) || (facts?.carried ?? null) !== null;
  return {
    book,
    variance: stuck ? actual - book : null,
    // The same rule a tank is carried to the next day by.
    holds: known ? readingEnd({ openGallons: open, deliveredGallons: delivered, soldGallons: sold, actualGallons: actual }) : null,
  };
}

/** What the greyed figures in a card's empty boxes are, in words: a figure
    the screen supplied has to be seen to be one, or nobody checks it. */
export function readingSaid(b: ReadingBoxes, facts: TankFacts | undefined): string[] {
  return [
    facts?.carried != null && !typedIn(b.openGallons) ? `Opening starts at ${facts.carried.toLocaleString()}, where the last reading left this tank.` : "",
    facts?.delivered != null && !typedIn(b.deliveredGallons) ? `Delivered starts at ${facts.delivered.toLocaleString()}, from the delivery recorded this day.` : "",
  ].filter(Boolean);
}

/** A reading on file, as the boxes of its card. */
export function boxesOf(r: Record<string, unknown>): ReadingBoxes {
  const box = (v: unknown) => String(v ?? 0);
  return { openGallons: box(r.openGallons), deliveredGallons: box(r.deliveredGallons), soldGallons: box(r.soldGallons), actualGallons: box(r.actualGallons) };
}

export interface GradeOnHand {
  grade: string;
  label: string;
  /** Null when no tank of the grade has ever been read. */
  gallons: number | null;
  capacity: number;
}

/**
 * Gallons in the ground by grade, for the tiles over the cards.
 *
 * From what is on file: a tank read today counts what its reading ended
 * on, one not read yet what it was carried at plus what the tanker left.
 * A tank nothing is known of adds nothing, and a grade with only such
 * tanks says so (null) and is not shown as empty.
 */
export function gradesOnHand(
  tanks: readonly { id: string; grade: string; capacity: number }[],
  readings: Record<string, ReadingGallons | undefined>,
  facts: Record<string, TankFacts | undefined>
): GradeOnHand[] {
  return TANK_GRADES.filter(([grade]) => tanks.some((t) => t.grade === grade)).map(([grade, label]) => {
    const mine = tanks.filter((t) => t.grade === grade);
    const held = mine.map((t) => {
      const r = readings[t.id];
      if (r) return readingEnd(r);
      const f = facts[t.id];
      return f && f.carried !== null ? round3(f.carried + (f.delivered ?? 0)) : null;
    });
    const known = held.filter((g): g is number => g !== null);
    return {
      grade,
      label,
      gallons: known.length ? round3(known.reduce((a, b) => a + b, 0)) : null,
      capacity: mine.reduce((a, t) => a + (Number(t.capacity) || 0), 0),
    };
  });
}

export interface DayVariance {
  label: string;
  value: string;
  sub: string;
}

/**
 * The day's over or short across the tanks that were read, for the tile.
 *
 * With no tank read there is nothing to be over or short against. The tile
 * used to say "0, Balanced" on a day nobody had stuck a tank, which reads
 * as a day that was checked and came out square.
 */
export function dayVariance(variances: readonly number[], tanks: number): DayVariance {
  if (variances.length === 0) return { label: "Over / short", value: "\u2014", sub: tanks ? "No tank read yet" : "No tanks set up" };
  const total = variances.reduce((a, v) => a + (Number(v) || 0), 0);
  return {
    label: total < 0 ? "Gallons short" : "Gallons over",
    value: Math.abs(total).toLocaleString(undefined, { maximumFractionDigits: 1 }),
    sub: `${Math.abs(total) < 0.05 ? "Balanced \u00b7 " : ""}${variances.length} of ${Math.max(tanks, variances.length)} tanks read`,
  };
}

/** Gallons are read to three places; two would lose a tenth of a cent. */
function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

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
