/**
 * What a day's close-out sheet adds up to.
 *
 * The sheet is the only place a store without a register feed records what it
 * sold, so Monthly, Report and Tax all have to read it — and all have to read
 * it the same way. The arithmetic lives here once rather than being written
 * out in the panel and again in each route, which is how two screens end up
 * quietly disagreeing about the same day.
 */

export type DaySheetSection = "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME";

export interface SheetLine {
  id: string;
  section: DaySheetSection;
  /** Whether this line's figure is taxed. Only meaningful under SALES. */
  taxable: boolean;
  /**
   * A line that subtracts from its own group rather than adding to it: a
   * refunds line under sales, a cash-short line under what was accounted for.
   *
   * NOT a payout. A payout is somewhere the day's money WENT, so it adds to
   * the right-hand column like every other destination — the sheet reconciles
   * what came in against where it ended up, and cash handed to a bread vendor
   * ended up with the bread vendor. Subtracting it would put a balanced day
   * out by twice the payout.
   */
  negative: boolean;
  active: boolean;
}

export interface SheetTotals {
  /** Sales rung, net of any line marked as subtracting. */
  sales: number;
  taxableSales: number;
  nonTaxableSales: number;
  otherIncome: number;
  /** What the lottery took, from the Lottery module. Part of what came in. */
  lottery: number;
  /** Where the takings ended up: tenders, deposits. */
  accountedFor: number;
  /** Cash that left the drawer. A destination, so it adds. */
  paidOut: number;
  cameIn: number;
  wentOut: number;
  /** Positive when more is accounted for than the day took. */
  gap: number;
  balanced: boolean;
  bySection: Record<DaySheetSection, number>;
  /** Lines with a figure against them, and how many there are to fill. */
  filled: number;
  lineCount: number;
  /** True when nothing at all has been entered, so callers can tell an
      untouched sheet from a genuine zero day. */
  empty: boolean;
}

/** Half a cent. Below this the two columns are the same number. */
const EPSILON = 0.005;

export interface SheetExtras {
  /**
   * What the lottery took today, from the Lottery module rather than typed.
   *
   * It belongs on the came-in side: the tickets are rung on the same till and
   * the cash is in the same drawer, so the tenders counted under "accounted
   * for" already include it. Leaving it out made every day with lottery on it
   * read as over by exactly the lottery total.
   */
  lottery?: number;
}

export function daySheetTotals(
  lines: SheetLine[],
  amounts: Record<string, number>,
  extras: SheetExtras = {}
): SheetTotals {
  const shown = lines.filter((l) => l.active);
  const signed = (l: SheetLine) => {
    const v = amounts[l.id] || 0;
    return l.negative ? -v : v;
  };

  const bySection: Record<DaySheetSection, number> = { SALES: 0, MONEY_IN: 0, PAYOUT: 0, OTHER_INCOME: 0 };
  let taxableSales = 0;
  let nonTaxableSales = 0;
  let filled = 0;

  for (const l of shown) {
    const v = signed(l);
    bySection[l.section] += v;
    if (l.section === "SALES") {
      if (l.taxable) taxableSales += v;
      else nonTaxableSales += v;
    }
    if ((amounts[l.id] || 0) !== 0) filled++;
  }

  const sales = bySection.SALES;
  const otherIncome = bySection.OTHER_INCOME;
  const accountedFor = bySection.MONEY_IN;
  const paidOut = bySection.PAYOUT;
  const lottery = extras.lottery ?? 0;
  const cameIn = sales + otherIncome + lottery;
  const wentOut = accountedFor + paidOut;
  const gap = wentOut - cameIn;

  return {
    sales,
    taxableSales,
    nonTaxableSales,
    otherIncome,
    lottery,
    accountedFor,
    paidOut,
    cameIn,
    wentOut,
    gap,
    balanced: Math.abs(gap) < EPSILON,
    bySection,
    filled,
    lineCount: shown.length,
    empty: filled === 0 && lottery === 0,
  };
}

/* ---------------------------------------------------------
   Counting the money that is simply there.

   The safe and the change drawer are not part of the day's reconciliation.
   What came in and where it went is a flow; a float is a level. Adding a
   $2,000 safe to either column would put every single day out by $2,000, and
   a sheet that never balances is a sheet nobody reads.
--------------------------------------------------------- */

/** US bills, largest first — the order a person counts them in. */
export const BILLS = [
  ["bill100", 100],
  ["bill50", 50],
  ["bill20", 20],
  ["bill10", 10],
  ["bill5", 5],
  ["bill2", 2],
  ["bill1", 1],
] as const;

/** US coins, largest first. Values in dollars, so one sum covers both. */
export const COINS = [
  ["coin100", 1],
  ["coin50", 0.5],
  ["coin25", 0.25],
  ["coin10", 0.1],
  ["coin5", 0.05],
  ["coin1", 0.01],
] as const;

export type CountKey = (typeof BILLS)[number][0] | (typeof COINS)[number][0];

/**
 * Face value of a set of denomination counts.
 *
 * Summed in whole cents and divided once at the end, rather than adding up
 * dollars. Seven quarters, three dimes, five nickels and eleven pennies is
 * $2.41; added as dollars in binary floating point it comes to
 * 2.4099999999999997, and a change drawer three ten-thousandths of a cent
 * short is a discrepancy somebody goes looking for and never finds.
 */
export function countValue(
  kinds: readonly (readonly [string, number])[],
  counts: Partial<Record<string, number>>
): number {
  let cents = 0;
  for (const [key, value] of kinds) cents += (counts[key] || 0) * Math.round(value * 100);
  return cents / 100;
}

export function billTotal(counts: Partial<Record<string, number>>): number {
  return countValue(BILLS, counts);
}

export function coinTotal(counts: Partial<Record<string, number>>): number {
  return countValue(COINS, counts);
}

/* ---------------------------------------------------------
   The check drawer.

   A balance rather than a daily figure: what was in it yesterday is what it
   opens with today, and what is left tonight is what it opens with tomorrow.
   Only the first day needs a number typed in — or a day somebody recounts it
   and says what is really there.
--------------------------------------------------------- */

export interface CheckDay {
  date: string;
  /** What the drawer really held at the start of this day, when somebody
      counted it. Null on an ordinary day, which carries yesterday forward. */
  checkOpeningOverride: number | null;
  /** Face value of the checks that left the drawer today. */
  checksToday: number;
  /** What the store earned on them. Income, not a movement of the drawer. */
  checkCommission: number;
}

export interface CheckDrawer {
  opening: number;
  checksToday: number;
  commission: number;
  remaining: number;
  /** True when the opening was carried from an earlier day rather than typed
      on this one, so the screen can say where the figure came from. */
  carried: boolean;
}

/**
 * Where the check drawer stands on `date`, given every day up to it.
 *
 * The commission does not move the balance. A store cashing $10,000 of
 * checks for a $500 fee is down $10,000 in the drawer and up $500 in
 * earnings — netting the fee against the balance would lose the earnings and
 * misstate what is left.
 */
export function checkDrawer(days: CheckDay[], date: string): CheckDrawer {
  const ordered = days.filter((d) => d.date <= date).sort((a, b) => a.date.localeCompare(b.date));

  let closing = 0;
  let opening = 0;
  let carried = false;
  let today: CheckDay | null = null;

  for (const d of ordered) {
    const isToday = d.date === date;
    const startedFrom = d.checkOpeningOverride ?? closing;
    if (isToday) {
      opening = startedFrom;
      carried = d.checkOpeningOverride === null || d.checkOpeningOverride === undefined;
      today = d;
    }
    closing = startedFrom - (d.checksToday || 0);
  }

  // No sheet for this date yet: it opens on whatever the last day left.
  if (!today) {
    opening = closing;
    carried = ordered.length > 0;
  }

  return {
    opening,
    checksToday: today?.checksToday ?? 0,
    commission: today?.checkCommission ?? 0,
    remaining: opening - (today?.checksToday ?? 0),
    carried,
  };
}
