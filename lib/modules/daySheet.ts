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

export function daySheetTotals(lines: SheetLine[], amounts: Record<string, number>): SheetTotals {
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
  const cameIn = sales + otherIncome;
  const wentOut = accountedFor + paidOut;
  const gap = wentOut - cameIn;

  return {
    sales,
    taxableSales,
    nonTaxableSales,
    otherIncome,
    accountedFor,
    paidOut,
    cameIn,
    wentOut,
    gap,
    balanced: Math.abs(gap) < EPSILON,
    bySection,
    filled,
    lineCount: shown.length,
    empty: filled === 0,
  };
}
