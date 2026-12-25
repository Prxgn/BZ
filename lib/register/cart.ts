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
}

export interface Rates {
  /** Percent, e.g. 6 for 6%. */
  standard: number;
  food: number;
}

export interface Totals {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

export type TenderKind = "cash" | "card" | "ebt" | "check";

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

/** One line, signed. Quantity can be fractional (a weighed item), so the
    product is rounded to the cent here and nowhere later. */
export function lineCents(l: Pick<CartLine, "qty" | "unitCents" | "negative">): number {
  const v = Math.round(l.qty * l.unitCents);
  return l.negative ? -v : v;
}

function rateFor(cls: TaxClass, rates: Rates): number {
  return cls === "STANDARD" ? rates.standard : cls === "FOOD" ? rates.food : 0;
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
  for (const l of lines) {
    const c = lineCents(l);
    subtotalCents += c;
    byClass[l.taxClass] += c;
  }
  let taxCents = 0;
  for (const cls of Object.keys(byClass) as TaxClass[]) {
    const rate = rateFor(cls, rates);
    if (rate <= 0) continue;
    const gross = byClass[cls];
    taxCents += inclusive ? gross - Math.round(gross / (1 + rate / 100)) : Math.round((gross * rate) / 100);
  }
  return { subtotalCents, taxCents, totalCents: inclusive ? subtotalCents : subtotalCents + taxCents };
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
  if (notCash > totalCents) return "A card, EBT or check can't be for more than the sale. Only cash makes change.";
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
