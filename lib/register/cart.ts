/**
 * What a sale comes to.
 *
 * Every figure in here is whole cents. The rest of the app keeps dollars as
 * floats, which is survivable when a person types a figure off a printout
 * once a day; a register adds up dozens of lines a minute, and
 * 0.1 + 0.2 = 0.30000000000000004 turns into a penny on a receipt that a
 * customer is holding. So: integers in, integers out, and one conversion
 * to dollars at the door (toDollars).
 *
 * Tax is worked the way the close-out works it: summed per tax class and
 * rounded once per class, not rounded per line. Rounding every line and
 * adding them up drifts from the register's own Z-report by a cent every
 * few dozen sales, and then the day does not balance against itself.
 *
 * Imports nothing that reaches the database, so the register screen and
 * the server price a sale with the same code.
 */

export type TaxClass = "STANDARD" | "FOOD" | "FUEL" | "EXEMPT";

export interface CartLine {
  /** Stable for the life of the line on screen. */
  key: string;
  description: string;
  departmentId: string | null;
  itemId: string | null;
  upc: string;
  qty: number;
  /** Price each, in cents. Always positive; `negative` carries the sign. */
  unitCents: number;
  taxClass: TaxClass;
  /** A paidout or a refund: it comes off the sale. */
  negative: boolean;
  /** Tobacco, alcohol, lottery: the sale needs an ID check. */
  restricted: boolean;
  /** Taken off this line, in cents. Never more than the line came to. */
  discountCents?: number;
  /** A return: money going back to the customer for this line. */
  refund?: boolean;
  /** Rung without its tax, for this sale only: a customer who is exempt.
      The department still says what it would have been taxed as. */
  noTax?: boolean;
  /** Taken off this line by a deal ("2 for $5"), in cents. Worked out
      from the store's deals by applyDeals (lib/register/deals), never
      typed: it is rewritten every time the sale is priced. */
  dealCents?: number;
  /** The deal that took it off, as it prints on the receipt. */
  dealName?: string;
  /** A charge that rides on another line (a bottle deposit): the key of
      the line it belongs to. Built by withTagAlongs (lib/register/tagalong)
      from the store's links, never rung and never sent. */
  tagOf?: string;
  /** Rung on a price level ("Wholesale"): the level's name, and what the
      line would have cost at the shelf price. Set by atLevel
      (lib/register/levels) from the store's own list, never by a till. */
  levelName?: string;
  shelfCents?: number;
}

/** The fields the money on a line is worked from. The optional ones read
    as "none" when left out, so a bare quantity and price is a line. */
type Priced = Pick<CartLine, "qty" | "unitCents"> & Partial<Pick<CartLine, "discountCents" | "dealCents" | "negative" | "refund">>;

export interface Rates {
  /** Percent, e.g. 6 for 6%. */
  standard: number;
  food: number;
}

export interface Totals {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  /** Everything a cashier took off in discounts. Already inside the subtotal. */
  discountCents: number;
  /** Everything the store's deals took off. Also inside the subtotal, and
      kept apart from discounts: a deal is the owner's price, a discount
      is the cashier's decision, and only one of them is audited. */
  dealCents: number;
}

/** "account" is a sale put on a customer's house account: paid for, with no money in the drawer.
    "gift" is a sale paid with a gift card: the money came in the day the card was sold.
    "points" is the part of a sale a customer's loyalty rewards paid: no money at all — it
    is what the store gave back, and it is kept as a payment so that cost can be read. */
export type TenderKind = "cash" | "card" | "ebt" | "check" | "account" | "gift" | "points";

export interface Tender {
  kind: TenderKind;
  /** What was handed over, in cents. */
  cents: number;
}

/** Dollars for the database and the screen. The only place cents leave. */
export function toDollars(cents: number): number {
  return Math.round(cents) / 100;
}

/** Cents from a stored or typed dollar figure. Rounded, never truncated:
    19.99 is 1998.9999999999998 as a float times a hundred. */
export function toCents(dollars: unknown): number {
  const n = Number(dollars);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** What a line comes to before any discount, unsigned. Quantity can be
    fractional (a weighed item), so the product is rounded to the cent
    here and nowhere later. */
export function grossCents(l: Pick<CartLine, "qty" | "unitCents">): number {
  return Math.round(l.qty * l.unitCents);
}

/** What a deal took off a line. Only ever off something being sold: a
    return gives back what was paid (its own discount carries that), and a
    paidout is not merchandise. Never more than the line. */
export function lineDealCents(l: Priced): number {
  if (l.negative || l.refund) return 0;
  return Math.min(Math.max(Math.round(l.dealCents ?? 0), 0), grossCents(l));
}

/** What a line comes to at the store's own price for it: the shelf price,
    less any deal. This is what a cashier's discount is a discount ON. */
export function afterDealCents(l: Priced): number {
  return grossCents(l) - lineDealCents(l);
}

/** The discount actually on a line: never negative, never more than the
    line. A discount bigger than the thing discounted would be the store
    paying the customer to take it. Held to what is left after a deal, so
    a deal and a discount together still cannot go past nothing. */
export function lineDiscountCents(l: Priced): number {
  return Math.min(Math.max(Math.round(l.discountCents ?? 0), 0), afterDealCents(l));
}

/** One line, signed and net of its deal and its discount. A paidout
    department comes off the sale; a return comes off it too; a return OF
    a paidout goes back on, which is the same rule applied twice. */
export function lineCents(l: Priced): number {
  const v = afterDealCents(l) - lineDiscountCents(l);
  return Boolean(l.negative) !== Boolean(l.refund) ? -v : v;
}

function rateFor(cls: TaxClass, rates: Rates): number {
  return cls === "STANDARD" ? rates.standard : cls === "FOOD" ? rates.food : 0;
}

/** What a line is actually taxed as on this sale: its department's class,
    unless the tax was taken off it. */
export function taxedAs(l: Pick<CartLine, "taxClass" | "noTax">): TaxClass {
  return l.noTax ? "EXEMPT" : l.taxClass;
}

/**
 * Whether "no tax" on this line gives anything away.
 *
 * Only a line that would have been taxed. Marking lottery or fuel "no tax"
 * changes nothing and must not send a cashier looking for a manager; with
 * the store's rates to hand, neither does grocery food where food is not
 * taxed. Without them the class decides, which errs toward asking.
 */
export function waivesTax(l: Pick<CartLine, "taxClass" | "noTax">, rates?: Rates): boolean {
  if (!l.noTax) return false;
  return rates ? rateFor(l.taxClass, rates) > 0 : l.taxClass === "STANDARD" || l.taxClass === "FOOD";
}

/**
 * Subtotal, tax and total.
 *
 * `inclusive` is a store whose shelf prices already have the tax in them:
 * the tax is then backed out of the total for the report and nothing is
 * added to what the customer pays.
 */
export function cartTotals(lines: readonly CartLine[], rates: Rates, inclusive: boolean): Totals {
  const byClass: Record<TaxClass, number> = { STANDARD: 0, FOOD: 0, FUEL: 0, EXEMPT: 0 };
  let subtotalCents = 0;
  let discountCents = 0;
  let dealCents = 0;
  for (const l of lines) {
    // Net of the discount, so tax is charged on what was actually paid —
    // ten percent off a taxed item is ten percent off its tax as well.
    const c = lineCents(l);
    subtotalCents += c;
    byClass[taxedAs(l)] += c;
    // Given, not given back. A return carries a "discount" only so that
    // what goes back is what was paid; counting that as a discount given
    // would put every returned deal on the cashier's discount total.
    if (!l.refund) discountCents += lineDiscountCents(l);
    dealCents += lineDealCents(l);
  }
  let taxCents = 0;
  for (const cls of Object.keys(byClass) as TaxClass[]) {
    const rate = rateFor(cls, rates);
    if (rate <= 0) continue;
    const gross = byClass[cls];
    taxCents += inclusive ? gross - Math.round(gross / (1 + rate / 100)) : Math.round((gross * rate) / 100);
  }
  return { subtotalCents, taxCents, totalCents: inclusive ? subtotalCents : subtotalCents + taxCents, discountCents, dealCents };
}

/* ---------------------------------------------------------
   Discounts.
--------------------------------------------------------- */

/** A line a discount can be given on: something being sold, not a paidout
    and not a return. */
export function discountable(l: Pick<CartLine, "qty" | "unitCents" | "negative" | "refund">): boolean {
  return !l.negative && !l.refund && grossCents(l) > 0;
}

/**
 * Take an amount off a whole sale, shared out over its lines.
 *
 * Shared in proportion to what each line came to, because the lines are
 * taxed differently: a dollar off a sale of cigarettes and milk has to
 * come off each in its share, or the tax is wrong. The shares are whole
 * cents that add up to exactly the amount asked for — the odd cents go to
 * the lines with the largest remainders — so "$5.00 off" is never $4.99.
 *
 * Replaces any discount already on the eligible lines; a sale has one
 * whole-sale discount, not a stack of them.
 */
export function spreadDiscount<T extends CartLine>(lines: readonly T[], amountCents: number): T[] {
  // Shared over what each line comes to AFTER its deal: ten percent off a
  // sale with a "2 for $5" on it is ten percent of the five dollars.
  const eligible = lines.filter(discountable);
  const base = eligible.reduce((s, l) => s + afterDealCents(l), 0);
  const amount = Math.min(Math.max(Math.round(amountCents), 0), base);
  if (base === 0) return lines.map((l) => ({ ...l }));
  const exact = eligible.map((l) => (afterDealCents(l) * amount) / base);
  const share = exact.map(Math.floor);
  let left = amount - share.reduce((s, x) => s + x, 0);
  // Largest remainder first; ties to the earlier line so it is stable.
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    share[i] += 1;
    left -= 1;
  }
  const byKey = new Map(eligible.map((l, i) => [l.key, share[i]]));
  return lines.map((l) => (byKey.has(l.key) ? { ...l, discountCents: byKey.get(l.key) } : { ...l }));
}

/** A percentage off the whole sale. */
export function percentOff<T extends CartLine>(lines: readonly T[], pct: number): T[] {
  const base = lines.filter(discountable).reduce((s, l) => s + afterDealCents(l), 0);
  return spreadDiscount(lines, Math.round((base * Math.min(Math.max(pct, 0), 100)) / 100));
}

/** What a clerk may take off a sale without a manager, as a share of it. */
export const CLERK_DISCOUNT_PCT = 20;

/**
 * Whether a sale needs a manager to sign it off.
 *
 * Three things do. A return, because a refund rung to nobody is cash out of
 * the drawer with a receipt to cover it. A discount past what a clerk may
 * give, because a hundred percent off is the same theft with a different
 * button. And tax taken off a sale: the store still owes the state that
 * tax unless the customer really is exempt, and "is this certificate good"
 * is not a question for whoever happens to be on the till. Everything else
 * a cashier rings alone.
 */
export function needsManager(lines: readonly CartLine[], rates?: Rates): "return" | "discount" | "notax" | null {
  if (lines.some((l) => l.refund)) return "return";
  // A deal is the owner's price, not the cashier's gift: it is not counted
  // against what a clerk may give, and the limit is a share of what the
  // sale comes to after it.
  const base = lines.filter(discountable).reduce((s, l) => s + afterDealCents(l), 0);
  const off = lines.reduce((s, l) => s + lineDiscountCents(l), 0);
  // Compared in whole cents on both sides, so 20% of an odd total does not
  // fall the wrong side of a rounding.
  if (off * 100 > base * CLERK_DISCOUNT_PCT) return "discount";
  if (lines.some((l) => waivesTax(l, rates))) return "notax";
  return null;
}

/**
 * Whether a stored line had its tax taken off.
 *
 * Nothing extra is kept to say so. A line is stored with the class it was
 * actually taxed as, and its department still says what it would have
 * been — so "stored exempt, department taxed" is a waived line. The one
 * thing this cannot see is a department whose class was changed since;
 * that reads as waived or not by today's setting, which is the same
 * blind spot every figure keyed on a department already has.
 */
export function taxWasWaived(storedClass: string, departmentClass: string | null | undefined): boolean {
  return storedClass === "EXEMPT" && (departmentClass === "STANDARD" || departmentClass === "FOOD");
}

/* ---------------------------------------------------------
   The drawer.
--------------------------------------------------------- */

export interface DrawerMoves {
  openingCents: number;
  /** What cash paid toward sales, net of change and of cash paid out on
      sales that came to less than nothing. */
  cashSalesCents: number;
  payInCents: number;
  payOutCents: number;
  dropCents: number;
  /** Cash customers handed over to pay down what they owe on an account.
      Not a sale and not a pay-in, but it is in the drawer all the same. */
  onAccountCashCents?: number;
  /** Cash handed over to put money on a gift card. Like a payment on an
      account: not a sale, not a pay-in, and in the drawer all the same. */
  giftCashCents?: number;
}

/**
 * What the drawer should hold.
 *
 * Opening cash, plus the cash sales took, plus anything paid in; less
 * what was paid out of it and less what was dropped to the safe. A drop
 * is still the store's money — it has moved, not gone — but it is no
 * longer in THIS drawer, which is the only thing a count can check.
 */
export function expectedDrawerCents(m: DrawerMoves): number {
  return m.openingCents + m.cashSalesCents + m.payInCents + (m.onAccountCashCents ?? 0) + (m.giftCashCents ?? 0) - m.payOutCents - m.dropCents;
}

/* ---------------------------------------------------------
   Age.
--------------------------------------------------------- */

/**
 * A date of birth, from whatever the cashier has to hand.
 *
 * Typed off the licence as eight digits (MMDDYYYY) or with slashes — or
 * scanned: a 2D scanner reads the barcode on the back of a US licence and
 * types the whole of it, and the birth date is the field marked DBB, in
 * MMDDYYYY (a Canadian one is YYYYMMDD, told apart by the year coming
 * first). Null for anything that is not a real date, including a day that
 * does not exist: the 31st of February is a typo, not a birthday.
 */
export function parseBirthDate(input: string): Date | null {
  const raw = input.trim();
  let digits = "";
  const aamva = /DBB(\d{8})/.exec(raw);
  if (aamva) digits = aamva[1];
  else if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(raw)) {
    const [m, d, y] = raw.split(/[/.-]/);
    digits = m.padStart(2, "0") + d.padStart(2, "0") + y;
  } else if (/^\d{8}$/.test(raw)) digits = raw;
  else return null;

  // A year first (19xx or 20xx in the first four) is YYYYMMDD.
  const yearFirst = /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(digits) && !/^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(19|20)\d{2}$/.test(digits);
  const y = Number(yearFirst ? digits.slice(0, 4) : digits.slice(4));
  const m = Number(yearFirst ? digits.slice(4, 6) : digits.slice(0, 2));
  const d = Number(yearFirst ? digits.slice(6) : digits.slice(2, 4));
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  if (y < 1900) return null;
  return date;
}

/** Whole years lived on a given day. A birthday today counts. */
export function ageOn(born: Date, today: Date): number {
  let age = today.getFullYear() - born.getFullYear();
  const before = today.getMonth() < born.getMonth() || (today.getMonth() === born.getMonth() && today.getDate() < born.getDate());
  if (before) age -= 1;
  return age;
}

/** What has been paid toward the sale so far. */
export function paidCents(tenders: readonly Tender[]): number {
  return tenders.reduce((t, x) => t + x.cents, 0);
}

/** What is still owed. Never negative: overpaying is change, not a debt. */
export function dueCents(totalCents: number, tenders: readonly Tender[]): number {
  return Math.max(0, totalCents - paidCents(tenders));
}

/**
 * Change to hand back.
 *
 * Only cash makes change. A card is charged what is owed, and a check or
 * an EBT card for more than the sale is a mistake to be caught, not money
 * to hand over the counter — tenderProblem refuses those.
 */
export function changeCents(totalCents: number, tenders: readonly Tender[]): number {
  return Math.max(0, paidCents(tenders) - totalCents);
}

/** Why a set of tenders cannot settle this sale, or null if it can. */
export function tenderProblem(totalCents: number, tenders: readonly Tender[]): string | null {
  if (tenders.some((t) => !Number.isFinite(t.cents) || t.cents <= 0)) return "A tender has to be more than nothing.";
  const notCash = tenders.filter((t) => t.kind !== "cash").reduce((s, t) => s + t.cents, 0);
  // More on cards than the sale came to would be change out of a card.
  if (notCash > totalCents) return "A card, EBT, check, account, gift card or points can't be for more than the sale. Only cash makes change.";
  if (paidCents(tenders) < totalCents) return "That doesn't cover the sale yet.";
  return null;
}

/**
 * What each tender paid TOWARD the sale, as opposed to what was handed
 * over. Non-cash pays its face; cash pays whatever is left, and the rest
 * of the cash is change. This is the figure the drawer and the close-out
 * count, so twenty dollars handed over for a $12.40 sale is $12.40 of cash.
 */
export function settle(totalCents: number, tenders: readonly Tender[]): { kind: TenderKind; amountCents: number; tenderedCents: number }[] {
  let left = totalCents;
  const out: { kind: TenderKind; amountCents: number; tenderedCents: number }[] = [];
  // Non-cash first, whatever order they were keyed in: the cash is what
  // absorbs the rounding to what is left.
  for (const t of [...tenders.filter((x) => x.kind !== "cash"), ...tenders.filter((x) => x.kind === "cash")]) {
    const amountCents = Math.min(t.cents, Math.max(left, 0));
    left -= amountCents;
    out.push({ kind: t.kind, amountCents, tenderedCents: t.cents });
  }
  return out;
}

/**
 * The cash amounts worth a button: exact, then the next note up.
 * $12.40 offers $12.40, $13, $15, $20, $50 — what a customer actually
 * hands over. Never more than five, never a repeat, never less than owed.
 */
export function quickCash(dueCents: number): number[] {
  if (dueCents <= 0) return [];
  const up = (to: number) => Math.ceil(dueCents / to) * to;
  const out: number[] = [];
  for (const c of [dueCents, up(100), up(500), up(1000), up(2000), up(5000), up(10000)]) {
    if (!out.includes(c)) out.push(c);
  }
  return out.slice(0, 5);
}

/**
 * Keys pressed on the number pad, as an amount.
 *
 * The way a register does it: digits fill in from the right, so 1 2 5 is
 * $1.25 and nobody hunts for a decimal point with a customer waiting.
 */
export function padCents(digits: string): number {
  const d = digits.replace(/\D/g, "").slice(0, 7);
  return d ? parseInt(d, 10) : 0;
}

/** Cents, as money. */
export function fmt(cents: number): string {
  const neg = cents < 0;
  const v = Math.abs(Math.round(cents));
  return `${neg ? "-" : ""}$${Math.floor(v / 100).toLocaleString("en-US")}.${String(v % 100).padStart(2, "0")}`;
}

/** The latest date of birth that is old enough today. */
export function bornOnOrBefore(today: Date, years: number): string {
  const d = new Date(today.getFullYear() - years, today.getMonth(), today.getDate());
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
