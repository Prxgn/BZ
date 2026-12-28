// Sales tax for a convenience store.
//
// Two things make this harder than "multiply by a rate", and both of them are
// why a plain `taxable` boolean was never going to be enough:
//
//   1. The rate depends on WHAT sold, not just where. Most states exempt
//      grocery food but tax the hot dog off the roller grill at the full rate.
//      A c-store straddles that line all day long.
//   2. Motor fuel is almost never in the sales tax base — it carries its own
//      per-gallon excise instead. Rolling fuel into taxable sales overstates
//      what's owed by thousands a month.
//
// So departments carry a tax CLASS, not a yes/no, and the class picks the rate.
//
// On the numbers below: the state rate is a published fact and is safe to
// default to. The LOCAL rate is not — it varies by county, city, and special
// district, and there is no honest way to guess it from a state code alone.
// The store owner sets that once in Setup. The app says where its numbers come
// from and never pretends to be the Department of Revenue.

export type TaxClass = "STANDARD" | "FOOD" | "FUEL" | "EXEMPT";

/** A stored class, or null if it is not one of ours. */
export function asTaxClass(raw: unknown): TaxClass | null {
  return raw === "STANDARD" || raw === "FOOD" || raw === "FUEL" || raw === "EXEMPT" ? raw : null;
}

export const TAX_CLASSES: { value: TaxClass; label: string; hint: string }[] = [
  { value: "STANDARD", label: "Standard", hint: "General merchandise, prepared food, candy, soda, tobacco" },
  { value: "FOOD", label: "Grocery food", hint: "Unprepared food — many states exempt or reduce this" },
  { value: "FUEL", label: "Motor fuel", hint: "Excluded from sales tax; carries per-gallon excise instead" },
  { value: "EXEMPT", label: "Exempt", hint: "Lottery, money orders, EBT, gift cards, services" },
];

export interface StateTax {
  name: string;
  /** General state sales tax rate, percent. */
  stateRate: number;
  /**
   * State rate applied to unprepared grocery food, percent. 0 means the state
   * exempts groceries outright. Local tax may still apply on top — that's the
   * store's local rate, which they set.
   */
  groceryRate: number;
  /** Anything a store owner in this state should know before trusting the default. */
  note?: string;
}

// State general rates, last checked against published rates in December
// 2026: no state changed its general rate during 2026. See `note` where a
// state is mid-change or unusual.
//
// The grocery rates move more often than the general ones, and are the ones
// to re-check first: Mississippi's and Arkansas's both changed after this
// table was first written and sat here wrong.
export const STATE_TAX: Record<string, StateTax> = {
  AL: { name: "Alabama", stateRate: 4.0, groceryRate: 2.0, note: "Grocery rate stepped down to 2% in Sept 2025." },
  AK: { name: "Alaska", stateRate: 0.0, groceryRate: 0.0, note: "No state sales tax, but many boroughs levy their own — set your local rate." },
  AZ: { name: "Arizona", stateRate: 5.6, groceryRate: 0.0 },
  AR: { name: "Arkansas", stateRate: 6.5, groceryRate: 0.0, note: "The 0.125% state grocery tax ended Jan 1, 2026; county and city tax on groceries still applies." },
  CA: { name: "California", stateRate: 7.25, groceryRate: 0.0, note: "Hot prepared food is taxable even though groceries are exempt." },
  CO: { name: "Colorado", stateRate: 2.9, groceryRate: 0.0, note: "Home-rule cities administer their own tax — local rate matters a lot here." },
  CT: { name: "Connecticut", stateRate: 6.35, groceryRate: 0.0, note: "Prepared meals carry an extra 1% surcharge (7.35% total)." },
  DE: { name: "Delaware", stateRate: 0.0, groceryRate: 0.0, note: "No sales tax. Gross receipts tax applies to the business instead." },
  DC: { name: "District of Columbia", stateRate: 6.0, groceryRate: 0.0, note: "Prepared food is taxed at a higher rate. The general rate is scheduled to rise to 7% on Oct 1, 2027 — confirm with OTR." },
  FL: { name: "Florida", stateRate: 6.0, groceryRate: 0.0, note: "The state rate is 6%. Most counties add a surtax of 0.5% to 1.5% on top, so many stores collect 7% in all — enter your county's surtax as the local rate. Grocery food is exempt from the surtax too, so set the local rate on grocery food to 0." },
  GA: { name: "Georgia", stateRate: 4.0, groceryRate: 0.0, note: "Groceries are exempt from the state rate but local tax still applies." },
  HI: { name: "Hawaii", stateRate: 4.0, groceryRate: 4.0, note: "General excise tax, not a sales tax — it applies to groceries too." },
  ID: { name: "Idaho", stateRate: 6.0, groceryRate: 6.0, note: "Groceries are taxed; residents claim a credit on their return instead." },
  IL: { name: "Illinois", stateRate: 6.25, groceryRate: 0.0, note: "The 1% state grocery tax was repealed effective Jan 1, 2026; municipalities may re-impose it locally." },
  IN: { name: "Indiana", stateRate: 7.0, groceryRate: 0.0 },
  IA: { name: "Iowa", stateRate: 6.0, groceryRate: 0.0 },
  KS: { name: "Kansas", stateRate: 6.5, groceryRate: 0.0, note: "State grocery tax reached 0% in Jan 2025; local tax still applies." },
  KY: { name: "Kentucky", stateRate: 6.0, groceryRate: 0.0 },
  LA: { name: "Louisiana", stateRate: 5.0, groceryRate: 0.0, note: "State rate rose to 5% in Jan 2025. Local rates here are among the highest in the country." },
  ME: { name: "Maine", stateRate: 5.5, groceryRate: 0.0, note: "Prepared food is taxed at 8%." },
  MD: { name: "Maryland", stateRate: 6.0, groceryRate: 0.0 },
  MA: { name: "Massachusetts", stateRate: 6.25, groceryRate: 0.0 },
  MI: { name: "Michigan", stateRate: 6.0, groceryRate: 0.0 },
  MN: { name: "Minnesota", stateRate: 6.875, groceryRate: 0.0, note: "Candy and soft drinks are taxable despite the grocery exemption." },
  MS: { name: "Mississippi", stateRate: 7.0, groceryRate: 5.0, note: "Groceries dropped from 7% to 5% on July 1, 2025. Hot deli food and alcohol stay at 7%." },
  MO: { name: "Missouri", stateRate: 4.225, groceryRate: 1.225, note: "Groceries carry a reduced 1.225% state rate." },
  MT: { name: "Montana", stateRate: 0.0, groceryRate: 0.0, note: "No general sales tax." },
  NE: { name: "Nebraska", stateRate: 5.5, groceryRate: 0.0 },
  NV: { name: "Nevada", stateRate: 6.85, groceryRate: 0.0 },
  NH: { name: "New Hampshire", stateRate: 0.0, groceryRate: 0.0, note: "No general sales tax. Prepared meals carry a separate 8.5% tax." },
  NJ: { name: "New Jersey", stateRate: 6.625, groceryRate: 0.0 },
  NM: { name: "New Mexico", stateRate: 4.875, groceryRate: 0.0, note: "Gross receipts tax. Rate varies by reporting location." },
  NY: { name: "New York", stateRate: 4.0, groceryRate: 0.0, note: "Local rates commonly add 4–5%." },
  NC: { name: "North Carolina", stateRate: 4.75, groceryRate: 0.0, note: "Groceries are exempt from state tax but carry a 2% local food tax." },
  ND: { name: "North Dakota", stateRate: 5.0, groceryRate: 0.0 },
  OH: { name: "Ohio", stateRate: 5.75, groceryRate: 0.0, note: "Food consumed off-premises is exempt; eat-in is taxable." },
  OK: { name: "Oklahoma", stateRate: 4.5, groceryRate: 0.0, note: "State grocery tax was removed in Aug 2024; local tax still applies." },
  OR: { name: "Oregon", stateRate: 0.0, groceryRate: 0.0, note: "No sales tax." },
  PA: { name: "Pennsylvania", stateRate: 6.0, groceryRate: 0.0, note: "Allegheny County adds 1%, Philadelphia 2%. Grocery food is exempt from both, so there set the local rate on grocery food to 0." },
  RI: { name: "Rhode Island", stateRate: 7.0, groceryRate: 0.0 },
  SC: { name: "South Carolina", stateRate: 6.0, groceryRate: 0.0, note: "Groceries exempt from state tax; local option taxes may apply." },
  SD: { name: "South Dakota", stateRate: 4.2, groceryRate: 4.2, note: "Rate is 4.2% through mid-2027, then reverts to 4.5%. Groceries are taxed." },
  TN: { name: "Tennessee", stateRate: 7.0, groceryRate: 4.0, note: "Groceries carry a reduced 4% state rate." },
  TX: { name: "Texas", stateRate: 6.25, groceryRate: 0.0, note: "Local rate is capped so the combined rate never exceeds 8.25%." },
  UT: { name: "Utah", stateRate: 6.1, groceryRate: 3.0, note: "State rate includes mandatory statewide local tax. Grocery combined rate is 3%." },
  VT: { name: "Vermont", stateRate: 6.0, groceryRate: 0.0, note: "Soft drinks are taxable. Some towns add a 1% local option tax." },
  VA: { name: "Virginia", stateRate: 5.3, groceryRate: 1.0, note: "Groceries carry a 1% local rate only; the state portion was removed in 2023." },
  WA: { name: "Washington", stateRate: 6.5, groceryRate: 0.0, note: "Prepared food, candy, and soft drinks are taxable." },
  WV: { name: "West Virginia", stateRate: 6.0, groceryRate: 0.0 },
  WI: { name: "Wisconsin", stateRate: 5.0, groceryRate: 0.0 },
  WY: { name: "Wyoming", stateRate: 4.0, groceryRate: 0.0 },
};

export const STATE_CODES = Object.keys(STATE_TAX).sort();

export interface TaxSettings {
  /** Two-letter state code. Empty means the store hasn't set one yet. */
  taxState: string;
  /** Percent. Overrides the table's state rate when > 0 — for mid-year changes. */
  stateRateOverride: number | null;
  /** Percent. County + city + district, combined. The owner's number, not ours. */
  localRate: number;
  /** Percent. Local rate that applies to grocery food, when it differs. */
  localFoodRate: number | null;
}

export interface ResolvedRates {
  state: StateTax | null;
  stateCode: string;
  standard: number;
  food: number;
  /** True when the state rate came from the table rather than an override. */
  usingDefaults: boolean;
  note: string | null;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * The state a store's sales tax is worked out for.
 *
 * The one it picked; failing that, the one its lottery is in, which is the
 * state the store stands in. A store nobody had picked a state for was taxed
 * at nothing, so its close-out showed a tax line of $0 and read Over.
 */
export function taxStateOr(taxState: string, lotteryState: string | null | undefined): string {
  if (taxState) return taxState;
  return lotteryState && STATE_TAX[lotteryState] ? lotteryState : "";
}

export function resolveRates(s: TaxSettings): ResolvedRates {
  const state = STATE_TAX[s.taxState] ?? null;
  const stateRate = s.stateRateOverride !== null && s.stateRateOverride >= 0 ? s.stateRateOverride : (state?.stateRate ?? 0);
  const groceryStateRate = state?.groceryRate ?? 0;
  // When the state rate is overridden, scale the grocery rate by the same
  // relationship so an override doesn't silently un-exempt food.
  const foodStateRate =
    s.stateRateOverride !== null && state && state.stateRate > 0
      ? round4((groceryStateRate / state.stateRate) * stateRate)
      : groceryStateRate;

  const localFood = s.localFoodRate !== null && s.localFoodRate >= 0 ? s.localFoodRate : s.localRate;

  return {
    state,
    stateCode: s.taxState,
    standard: round4(stateRate + s.localRate),
    food: round4(foodStateRate + localFood),
    usingDefaults: s.stateRateOverride === null,
    note: state?.note ?? null,
  };
}

export function rateForClass(cls: TaxClass, r: Pick<ResolvedRates, "standard" | "food">): number {
  switch (cls) {
    case "STANDARD":
      return r.standard;
    case "FOOD":
      return r.food;
    // Motor fuel is outside the sales tax base and exempt items are, well,
    // exempt. Both contribute 0 to tax owed but stay in gross sales.
    case "FUEL":
    case "EXEMPT":
      return 0;
  }
}

/** Tax owed on a tax-exclusive base. Rounded to the cent, half up. */
export function taxOn(base: number, ratePct: number): number {
  return Math.round(base * (ratePct / 100) * 100) / 100;
}

/**
 * Split a tax-INCLUSIVE gross figure into base and tax.
 *
 * Registers differ on this: some report department totals net of tax, others
 * report what the customer actually paid. Backing tax out of the second kind
 * is the only way to get a base that ties to the return.
 */
export function backOutTax(gross: number, ratePct: number): { base: number; tax: number } {
  if (ratePct <= 0) return { base: gross, tax: 0 };
  const base = Math.round((gross / (1 + ratePct / 100)) * 100) / 100;
  return { base, tax: Math.round((gross - base) * 100) / 100 };
}
