/**
 * What a day's close-out sheet adds up to.
 *
 * The sheet is the only place a store without a register feed records what it
 * sold, so Monthly, Report and Tax all have to read it — and all have to read
 * it the same way. The arithmetic lives here once rather than being written
 * out in the panel and again in each route, which is how two screens end up
 * quietly disagreeing about the same day.
 */

import { asTaxClass, backOutTax, rateForClass, taxOn, type ResolvedRates, type TaxClass } from "@/lib/tax/rates";

export type DaySheetSection = "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME";

export interface SheetLine {
  id: string;
  section: DaySheetSection;
  /** Whether this line's figure is taxed. Only meaningful under SALES. */
  taxable: boolean;
  /** Its department's tax class. Without one, `taxable` decides. */
  taxClass?: TaxClass;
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
  /**
   * Whether this line's figure is part of the day's reconciliation.
   *
   * False on a department this app already counts from its own screen —
   * fuel off the pump report, lottery off the Lottery screen. The register
   * prints those as departments too, so a store keying its terminal report
   * line for line enters them here as well; counting them again reads the
   * day over by the whole forecourt. Undefined means it counts, so every
   * line written before this existed still does.
   */
  counts?: boolean;
  active: boolean;
}

export interface SheetTotals {
  /** Sales rung, net of any line marked as subtracting. */
  sales: number;
  taxableSales: number;
  nonTaxableSales: number;
  salesByClass: Record<TaxClass, number>;
  /** Null where the store does not count sales tax on this day. */
  tax: SheetTax | null;
  /**
   * What was typed against departments that are counted somewhere else.
   *
   * Recorded and shown, deliberately absent from `sales`, `cameIn` and the
   * tax. It is here so the screen can total the group it draws them in.
   */
  notCounted: number;
  otherIncome: number;
  /** What the lottery took, from the Lottery module. */
  lottery: number;
  /** How much of that is part of what came in: all of it, or none at a
      store that keeps its lottery money in a drawer of its own. */
  lotteryIn: number;
  /** What the pumps took. Part of what came in. */
  fuel: number;
  /** Where the takings ended up: tenders, deposits. */
  accountedFor: number;
  /** Cash that left the drawer. A destination, so it adds. */
  paidOut: number;
  /** Purchases paid in cash on this day, and how much of it this sheet
      counted. Null where the store does not count it on this day. */
  purchaseCash: SheetPurchaseCash | null;
  /** Expenses paid in cash on this day, counted the same way. */
  expenseCash: SheetPurchaseCash | null;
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

export interface FuelSale {
  grade: string;
  gallons: number;
  /** What the pumps took for this grade, in money. */
  amount: number;
}

/**
 * Price per gallon, derived — not keyed.
 *
 * The pump report prints gallons and dollars; the per-gallon figure on it is
 * those two divided and rounded for display. Keying the rounded price and
 * multiplying back gives the wrong money: 1,019.334 gallons at the printed
 * $4.399 comes to $4,484.05, where the report itself says $4,484.26. Twenty
 * one cents, from three decimal places.
 *
 * So the money is the figure that gets typed, and the price is what falls
 * out of it. Null rather than zero with no gallons, because "this gallon
 * cost nothing" and "nobody has said yet" are different statements.
 */
export function fuelPricePerGallon(f: FuelSale): number | null {
  const g = Number(f.gallons) || 0;
  return g > 0 ? (Number(f.amount) || 0) / g : null;
}

export function fuelSaleAmount(f: FuelSale): number {
  return Number(f.amount) || 0;
}

export function fuelSaleTotal(rows: FuelSale[]): number {
  return rows.reduce((t, f) => t + fuelSaleAmount(f), 0);
}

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
  /**
   * This store keeps its lottery money in a drawer of its own.
   *
   * The figure is still carried and shown, but it is no part of what came
   * in: the tenders typed on this sheet were counted out of a drawer that
   * never held it, and adding it put every day out by exactly the lottery.
   */
  lotteryElsewhere?: boolean;
  /** What the pumps took. On the came-in side for the same reason lottery
      is: the money is in the same drawer and the tenders already include
      it, so leaving it out reads as short by the whole forecourt. */
  fuel?: number;
  /** How sales tax is worked out, on a day this store counts it. */
  salesTax?: SheetTaxSetup | null;
  /** Purchases paid out of the drawer, on a day this store counts them. */
  purchaseCash?: SheetPurchaseCashSetup | null;
  /** Expenses paid out of the drawer, on a day this store counts them. */
  expenseCash?: SheetPurchaseCashSetup | null;
}

/* ---------------------------------------------------------
   Purchases paid in cash.

   A vendor paid out of the till is cash that left the drawer, and it was
   already written down once, on the purchase. Asking for it again on the
   close-out is asking for the two to disagree — and a day where nobody
   typed it the second time read short by exactly that invoice.

   It stands in the sheet's own "Purchase Payout" line where there is one.
   A figure somebody typed on that line wins, for the reason a typed
   lottery figure does: somebody looked at it. So a store that has always
   keyed its payouts by hand is never counted twice.

   Cash only. A check or a card payment never left this drawer.
--------------------------------------------------------- */

export interface SheetPurchaseCashSetup {
  /** What Purchases says was paid in cash on this day. */
  amount: number;
  /** The sheet's own line for it, if it has one. */
  lineId?: string;
}

export interface SheetPurchaseCash {
  /** What Purchases says was paid in cash. */
  amount: number;
  /** What it added to the paid-out side: all of it, or nothing where the
      store typed its own figure. */
  added: number;
  /** A figure was typed on the sheet's own line, and that is what counts. */
  typed: boolean;
}

/**
 * The line a store keys its cash purchases on, if its sheet has one.
 *
 * Every sheet starts with a "Purchase Payout" line; stores rename it, so
 * anything under Paid out that says purchase is taken to be it.
 */
export function purchasePayoutLine<T extends { id: string; section: DaySheetSection; name: string; active: boolean }>(lines: readonly T[]): T | undefined {
  return lines.find((l) => l.active && l.section === "PAYOUT" && /purchas/i.test(l.name));
}

/**
 * The day cash purchases began to be counted for every store.
 *
 * A fixed day for the reason sales tax has one: a day already closed
 * balanced, or did not, without this, and must not move because the app
 * changed. A store that wants earlier days counted says from which one.
 */
export const PURCHASE_CASH_FOR_ALL_FROM = "2026-12-28";

/** The day a store's cash purchases are counted from, or null if never. */
export function purchaseCashFrom(extras: string[]): string | null {
  const said = extras.find((x) => x.startsWith("buy:"))?.slice(4);
  if (said === "off") return null;
  return said ?? PURCHASE_CASH_FOR_ALL_FROM;
}

/** The list with cash purchases counted from a day, or switched off. Off is
    written down, or the store would be counted again from the fixed day. */
export function withPurchaseCashFrom(extras: string[], from: string | null): string[] {
  return [...extras.filter((x) => !x.startsWith("buy:")), `buy:${from ?? "off"}`];
}

/** How a day's cash purchases are counted, or null if they are not. */
export function purchaseCashFor(
  extras: string[],
  date: string,
  amount: number | null | undefined,
  lineId?: string
): SheetPurchaseCashSetup | null {
  const from = purchaseCashFrom(extras);
  return from && date >= from ? { amount: Number(amount) > 0 ? Number(amount) : 0, ...(lineId ? { lineId } : {}) } : null;
}

/* ---------------------------------------------------------
   Expenses paid in cash.

   The other half of the same thing. An expense written down under Daily ›
   Expenses as paid in cash came out of the till exactly as a vendor's
   invoice did, and it reached the close-out only if somebody typed it a
   second time on the Expense Payout line. It is counted the way a cash
   purchase is, rule for rule: on the sheet's own line where it has one, a
   typed figure wins, cash only, and from a fixed day so that a day already
   closed does not move.

   A day of its own rather than the purchases' day: stores have been
   closing days since that one with their cash expenses typed by hand or
   not at all, and those days stay as they were closed.
--------------------------------------------------------- */

/** The line a store keys its cash expenses on, if its sheet has one. */
export function expensePayoutLine<T extends { id: string; section: DaySheetSection; name: string; active: boolean }>(lines: readonly T[]): T | undefined {
  return lines.find((l) => l.active && l.section === "PAYOUT" && /expens/i.test(l.name));
}

/** The day cash expenses began to be counted for every store. */
export const EXPENSE_CASH_FOR_ALL_FROM = "2026-12-31";

/** The day a store's cash expenses are counted from, or null if never. */
export function expenseCashFrom(extras: string[]): string | null {
  const said = extras.find((x) => x.startsWith("exp:"))?.slice(4);
  if (said === "off") return null;
  return said ?? EXPENSE_CASH_FOR_ALL_FROM;
}

/** The list with cash expenses counted from a day, or switched off. */
export function withExpenseCashFrom(extras: string[], from: string | null): string[] {
  return [...extras.filter((x) => !x.startsWith("exp:")), `exp:${from ?? "off"}`];
}

/** How a day's cash expenses are counted, or null if they are not. */
export function expenseCashFor(
  extras: string[],
  date: string,
  amount: number | null | undefined,
  lineId?: string
): SheetPurchaseCashSetup | null {
  const from = expenseCashFrom(extras);
  return from && date >= from ? { amount: Number(amount) > 0 ? Number(amount) : 0, ...(lineId ? { lineId } : {}) } : null;
}

/**
 * What a day's expenses took out of the till.
 *
 * Cash only, for the reason `cashPaid` is: a check, a card or an EFT is the
 * bank's business and never left this drawer.
 */
export function cashExpenses(expenses: readonly { [field: string]: unknown }[]): number {
  const total = expenses.reduce<number>((t, e) => t + (e.tender === "cash" && Number(e.amount) > 0 ? Number(e.amount) : 0), 0);
  return Math.round(total * 100) / 100;
}

/* ---------------------------------------------------------
   Sales tax on the close-out.

   Department sales are read off the register before tax, and the cash and
   cards on the other side include it. With no tax on the came-in side, every
   day read Over by exactly the tax.
--------------------------------------------------------- */

export interface SheetTaxSetup {
  rates: Pick<ResolvedRates, "standard" | "food">;
  /** The register's department totals already have the tax in them. */
  inclusive: boolean;
  /** The register's own figure, when somebody typed it. */
  typed: number | null;
}

export interface SheetTax {
  worked: number;
  used: number;
  /** What it adds to the day. Nothing, where the sales already include it. */
  added: number;
  typed: boolean;
}

/** What one class of sales comes to before tax, and the tax on it. */
export function classTax(
  amount: number,
  cls: TaxClass,
  rates: SheetTaxSetup["rates"],
  inclusive: boolean
): { base: number; tax: number } {
  const rate = rateForClass(cls, rates);
  return inclusive ? backOutTax(amount, rate) : { base: amount, tax: taxOn(amount, rate) };
}

function sheetTax(sales: Record<TaxClass, number>, setup: SheetTaxSetup): SheetTax {
  const cents = (Object.keys(sales) as TaxClass[]).reduce(
    (t, c) => t + Math.round(classTax(sales[c], c, setup.rates, setup.inclusive).tax * 100),
    0
  );
  const worked = cents / 100;
  const typed = setup.typed !== null;
  const used = setup.typed ?? worked;
  return { worked, used, added: setup.inclusive ? 0 : used, typed };
}

/**
 * The optional parts of the sheet a store has turned on.
 *
 * Sales tax carries the day it is counted from ("tax:2026-12-23"). Days
 * closed before that balanced without it, some because the tax was typed on
 * a line of its own, and counting it on those would put every one of them out.
 */
export function parseSheetExtras(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter(isSheetExtra) : [];
  } catch {
    return [];
  }
}

export function isSheetExtra(x: unknown): x is string {
  return (
    x === "safe" || x === "change" || x === LOTTERY_ELSEWHERE ||
    (typeof x === "string" && /^(tax|buy|exp):(\d{4}-\d{2}-\d{2}|off)$/.test(x))
  );
}

/* ---------------------------------------------------------
   Lottery in a drawer of its own.

   Written down only when it is off. Most stores ring lottery on the one
   till, and a store that has never touched the switch must go on being
   counted the way it always was.

   No day attached, unlike sales tax. Which drawer the lottery money lives
   in is how the shop is laid out, and it was laid out that way on the days
   already closed too: those days were wrong by the lottery, and switching
   this off is what puts them right.
--------------------------------------------------------- */
export const LOTTERY_ELSEWHERE = "lottery:off";

/** Whether the lottery's takings are in the drawer this sheet reconciles. */
export function lotteryCountedHere(extras: string[]): boolean {
  return !extras.includes(LOTTERY_ELSEWHERE);
}

export function withLotteryCounted(extras: string[], here: boolean): string[] {
  const rest = extras.filter((x) => x !== LOTTERY_ELSEWHERE);
  return here ? rest : [...rest, LOTTERY_ELSEWHERE];
}

/**
 * The day sales tax began to be counted for every store that had not chosen.
 *
 * It used to be something a store switched on. Department sales are keyed off
 * the register's report, which prints them before tax, so every store that
 * had not found the switch read Over by the tax, every day. A fixed day
 * rather than "always": a day already closed is not moved by this, and a
 * store that wants earlier days counted too says from which one.
 */
export const TAX_FOR_ALL_FROM = "2026-12-25";

/**
 * The line a store types its sales tax on, if its sheet has one.
 *
 * Some stores key the register's tax figure as a line of its own. Working it
 * out for them as well would count it twice, so those are left alone until
 * the store says which of the two it wants.
 */
export function ownTaxLine(lines: { section: DaySheetSection; name: string; active: boolean }[]): string | undefined {
  return lines.find(
    (l) =>
      l.active &&
      (l.section === "SALES" || l.section === "OTHER_INCOME") &&
      /\btax(es)?\b/i.test(l.name) &&
      !/\bnon\b/i.test(l.name)
  )?.name;
}

/**
 * The day a store's sales tax is counted from, or null if it isn't.
 *
 * What the store said wins, on or off. A store that has said nothing is
 * counted from the day every store was, unless its sheet has a tax line of
 * its own.
 */
export function taxCountedFrom(extras: string[], ownLine = false): string | null {
  const said = extras.find((x) => x.startsWith("tax:"))?.slice(4);
  if (said === "off") return null;
  return said ?? (ownLine ? null : TAX_FOR_ALL_FROM);
}

/** The list with sales tax counted from a day, or switched off. Off is
    written down rather than left out, or the store would be counted again
    the next time the sheet opened. */
export function withTaxFrom(extras: string[], from: string | null): string[] {
  return [...extras.filter((x) => !x.startsWith("tax:")), `tax:${from ?? "off"}`];
}

/** How a store's tax is worked out on one day, or null if it isn't. */
export function taxSetupFor(
  extras: string[],
  date: string,
  rates: SheetTaxSetup["rates"],
  inclusive: boolean,
  typed: number | null | undefined,
  ownLine = false
): SheetTaxSetup | null {
  const from = taxCountedFrom(extras, ownLine);
  return from && date >= from ? { rates, inclusive, typed: typed ?? null } : null;
}

/** Registers and people spell the same department differently. */
export function departmentKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "") || name.trim().toLowerCase();
}

interface StoredLine {
  name: string;
  taxable: boolean;
  negative?: boolean;
  sortOrder?: number;
  department?: {
    name: string;
    taxClass: string;
    code?: string | null;
    countsToDay?: boolean | null;
    negative?: boolean | null;
    sortOrder?: number | null;
  } | null;
}

/**
 * A line as it should be read: its department's name and class, where it has
 * one. Read through rather than copied, so a change in Setup needs no second
 * write that could be missed.
 */
export function resolveSheetLine<T extends StoredLine>(
  l: T
): Omit<T, "department"> & { taxClass: TaxClass; code: string; counts: boolean; negative: boolean; order: number } {
  const { department, ...line } = l;
  const flagged: TaxClass = l.taxable ? "STANDARD" : "EXEMPT";
  const taxClass = department ? asTaxClass(department.taxClass) ?? flagged : flagged;
  return {
    ...line,
    name: department?.name ?? l.name,
    taxClass,
    taxable: taxClass === "STANDARD" || taxClass === "FOOD",
    code: (department?.code ?? "").trim(),
    // Only a department can be counted elsewhere. A line the store typed in
    // by hand is on this sheet because this sheet is where it is counted.
    counts: department ? department.countsToDay !== false : true,
    // The department owns it where there is one, so Setup and the close-out
    // cannot disagree about which way a paidout line goes.
    negative: department ? Boolean(department.negative) : Boolean(l.negative),
    /* Where it sits in the list, and the department owns that too — one
       order across the close-out, Setup and Purchases. Two sort orders for
       one thing is two lists that drift apart, which is the complaint this
       whole department merge set out to fix. A line with no department has
       only its own. */
    order: department?.sortOrder ?? l.sortOrder ?? 0,
  };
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
  const salesByClass: Record<TaxClass, number> = { STANDARD: 0, FOOD: 0, FUEL: 0, EXEMPT: 0 };
  let filled = 0;

  let notCounted = 0;

  for (const l of shown) {
    const v = signed(l);
    if ((amounts[l.id] || 0) !== 0) filled++;

    // Counted somewhere else: kept out of the section total, and so out of
    // Total in, and out of the tax — the pumps and the lottery terminal are
    // not sales-taxed, and backing a rate out of them would invent tax the
    // store never charged.
    if (l.counts === false) {
      notCounted += v;
      continue;
    }

    bySection[l.section] += v;
    if (l.section === "SALES") {
      salesByClass[l.taxClass ?? (l.taxable ? "STANDARD" : "EXEMPT")] += v;
    }
  }

  const sales = bySection.SALES;
  const otherIncome = bySection.OTHER_INCOME;
  const accountedFor = bySection.MONEY_IN;
  const lottery = extras.lottery ?? 0;
  const fuel = extras.fuel ?? 0;
  const tax = extras.salesTax ? sheetTax(salesByClass, extras.salesTax) : null;
  const lotteryIn = extras.lotteryElsewhere ? 0 : lottery;
  const cameIn = sales + otherIncome + lotteryIn + fuel + (tax?.added ?? 0);

  // A typed figure on the store's own line is the one that counts; the
  // purchases stand in only where that line was left alone.
  // Purchases and expenses alike. Where a store keeps both on one line, a
  // figure typed there stands for both.
  const standIn = (setup: SheetPurchaseCashSetup | null | undefined): SheetPurchaseCash | null => {
    if (!setup) return null;
    const { amount, lineId } = setup;
    const own = lineId ? shown.find((l) => l.id === lineId) : undefined;
    const typed = Boolean(own) && (amounts[own!.id] || 0) !== 0;
    const added = typed ? 0 : amount;
    bySection.PAYOUT += added;
    return { amount, added, typed };
  };
  const purchaseCash = standIn(extras.purchaseCash);
  const expenseCash = standIn(extras.expenseCash);
  const paidOut = bySection.PAYOUT;
  const wentOut = accountedFor + paidOut;
  const gap = wentOut - cameIn;

  return {
    sales,
    taxableSales: salesByClass.STANDARD + salesByClass.FOOD,
    nonTaxableSales: salesByClass.FUEL + salesByClass.EXEMPT,
    salesByClass,
    tax,
    notCounted,
    otherIncome,
    lottery,
    lotteryIn,
    fuel,
    accountedFor,
    paidOut,
    purchaseCash,
    expenseCash,
    cameIn,
    wentOut,
    gap,
    balanced: Math.abs(gap) < EPSILON,
    bySection,
    filled,
    lineCount: shown.length,
    empty: filled === 0 && lottery === 0 && fuel === 0,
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
  /** Face value of checks cashed for customers today. Goes in. */
  checksIn: number;
  /** Face value of checks taken to the bank today. Comes out. */
  checksBanked: number;
  /** The fee earned on the checks cashed. Income, not a movement. */
  checkCommission: number;
}

export interface CheckDrawer {
  opening: number;
  checksIn: number;
  checksBanked: number;
  commission: number;
  remaining: number;
  /** True when the opening was carried from an earlier day rather than typed
      on this one, so the screen can say where the figure came from. */
  carried: boolean;
  /**
   * A drawer cannot hold less than no checks.
   *
   * The first cut of this subtracted the checks CASHED, which is backwards —
   * cashing a check puts paper in the drawer. On a real store it read minus
   * six thousand dollars after two days, which is the only reason anybody
   * noticed. Whatever the figures say, a negative balance means something
   * was entered the wrong way round, and the screen says so rather than
   * printing an impossible number.
   */
  impossible: boolean;
}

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
    // Checks cashed go in, checks banked come out. The fee is not in here:
    // what sits in the drawer is the paper, at its face value.
    closing = startedFrom + (d.checksIn || 0) - (d.checksBanked || 0);
  }

  // No sheet for this date yet: it opens on whatever the last day left.
  if (!today) {
    opening = closing;
    carried = ordered.length > 0;
  }

  const checksIn = today?.checksIn ?? 0;
  const checksBanked = today?.checksBanked ?? 0;
  const remaining = opening + checksIn - checksBanked;

  return {
    opening,
    checksIn,
    checksBanked,
    commission: today?.checkCommission ?? 0,
    remaining,
    carried,
    impossible: remaining < -0.005,
  };
}

/** The check-drawer boxes on the close-out: what was cashed in, what went to
    the bank, and a typed opening. Changing one changes what the drawer
    holds, which the server works out from the days before. */
const CHECK_DRAWER_FIELDS = ["checksIn", "checksBanked", "checkOpeningOverride"];
export const isCheckDrawerField = (field: string): boolean => CHECK_DRAWER_FIELDS.includes(field);

/**
 * The check drawer to show for the day on screen.
 *
 * After a check box changes, the drawer alone is read again and laid over
 * what the day was opened with. It is only ever laid over the day it was
 * read for: an answer that comes back after another day has been picked
 * would otherwise put one day's checks on another day's sheet.
 */
export function checkDrawerNow<T>(date: string, loaded: T, reread: { date: string; checks: T } | null): T {
  return reread && reread.date === date ? reread.checks : loaded;
}

