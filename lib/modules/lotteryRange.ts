/**
 * Lottery money, day by day, over an arbitrary date range.
 *
 * The Lottery module works from one store's whole history loaded into the
 * browser; the report endpoints work from rows pulled for a window. Both have
 * to reach the same answer for the same days, so the arithmetic that decides
 * what a day sold lives here once rather than being written out a second time
 * inside a route handler where nothing could test it.
 */

export interface RangeBook {
  price: number;
  activationStart: number | null;
  /** Every reading up to and including the end of the window, oldest first.
      Readings BEFORE the window must be included — see the walk below. */
  readings: { date: string; endCount: number }[];
}

export interface RangeReport {
  date: string;
  grossSales: number;
  cancels: number;
  debits: number;
  paysOnline: number;
  couponCash: number;
  discounts: number;
  paysInstant: number;
}

export interface LotteryDay {
  /** Face value of the tickets that came off the shelf that day. */
  instantSales: number;
  /** Instant prizes paid out of the drawer. */
  paysInstant: number;
  /** Sales less the prizes paid on them, which is what settles. */
  instant: number;
  /** Online gross less everything rung on it that is not the store's. */
  online: number;
}

/**
 * Walk each book forward and attribute its sales to the days they happened.
 *
 * The baseline is the subtlety. A book activated in August and read through
 * September has no reading inside a September window to measure its first
 * September sale against. Measuring that first reading against the book's
 * activation start instead would book August's tickets into September — so
 * readings from before the window are walked through to set `prev`, and only
 * then discarded.
 */
export function lotteryByDate(
  books: RangeBook[],
  reports: RangeReport[],
  start: string,
  end: string
): Map<string, LotteryDay> {
  const days = new Map<string, LotteryDay>();
  const at = (date: string): LotteryDay => {
    let d = days.get(date);
    if (!d) {
      d = { instantSales: 0, paysInstant: 0, instant: 0, online: 0 };
      days.set(date, d);
    }
    return d;
  };

  for (const b of books) {
    let prev = b.activationStart ?? 0;
    for (const r of b.readings) {
      if (r.date > end) continue;
      const sold = Math.max(0, r.endCount - prev);
      prev = r.endCount;
      // Before the window this reading is a baseline and nothing else. Its
      // tickets were sold in an earlier period and counted there.
      if (r.date < start) continue;
      at(r.date).instantSales += sold * b.price;
    }
  }

  for (const rep of reports) {
    if (rep.date < start || rep.date > end) continue;
    const d = at(rep.date);
    // Debits are card payments already inside grossSales: the register rang
    // them, but that money is not in the drawer. Subtracted once, here.
    d.online +=
      rep.grossSales - rep.cancels - rep.debits - rep.paysOnline - rep.couponCash - rep.discounts;
    d.paysInstant += rep.paysInstant;
  }

  for (const d of days.values()) d.instant = d.instantSales - d.paysInstant;
  return days;
}
