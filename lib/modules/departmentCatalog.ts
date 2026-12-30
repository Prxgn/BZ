import { departmentKey } from "./daySheet";

/**
 * The departments a convenience store has.
 *
 * Typed in by hand, every store's chart was its own spelling of the same
 * forty things: Tobacco, Tobaco, TOBACCO, Cigs. Reports across stores then
 * had nothing to line up on, and a new store started from a blank list
 * with no idea what belonged on it. So the list is here, once, and a store
 * picks from it. Names are not typed and not renamed — the point of a
 * shared chart is that it is shared.
 *
 * Defaults are what the department usually is, not what it must be: a
 * store can still turn off "counted here" or flip taxed on its own row.
 * Lottery and fuel default to counted elsewhere because this app already
 * counts them from their own screens; the paidouts subtract.
 *
 * Drawn from what c-store back-office systems and the NAXML department
 * list agree on, plus the register chart of a real Pennsylvania store.
 */
export interface CatalogDepartment {
  /** Stable, never shown. Matching is by name, so this is for the API. */
  key: string;
  name: string;
  group: string;
  taxed: boolean;
  countsToDay: boolean;
  negative: boolean;
  /** Typical margin on retail, as a starting point for the price book. */
  margin: number;
  /** Other names stores already call it. A store that typed "Snacks and
      Chips" before the list existed has this department, not a custom one. */
  aka?: readonly string[];
}

const d = (
  key: string,
  name: string,
  group: string,
  taxed: boolean,
  margin: number,
  flags: Partial<Pick<CatalogDepartment, "countsToDay" | "negative" | "aka">> = {}
): CatalogDepartment => ({ key, name, group, taxed, margin, countsToDay: true, negative: false, ...flags });

export const CATALOG_GROUPS = [
  "Register totals",
  "Tobacco",
  "Beverages",
  "Beer, wine and liquor",
  "Food",
  "Grocery and general",
  "Services",
  "Counted elsewhere",
  "Paidouts",
] as const;

export const DEPARTMENT_CATALOG: readonly CatalogDepartment[] = [
  // What the register rolls everything into when a store does not break
  // it out. Most charts have both, and some have only these two.
  d("taxable", "Taxable Sales", "Register totals", true, 0.3),
  d("nontax", "Non-Tax Sales", "Register totals", false, 0.3, { aka: ["Non Taxable Sales", "Nontax"] }),

  d("tobacco", "Tobacco", "Tobacco", true, 0.15),
  // "Cigerettes" is how one store's register prints it, on every report.
  d("cigarettes", "Cigarettes", "Tobacco", true, 0.1, { aka: ["Cigarette", "Cigs", "Cigerettes"] }),
  d("cartons", "Cigarette Cartons", "Tobacco", true, 0.08, { aka: ["Cigarette Carton", "Cartons"] }),
  d("cigars", "Cigars", "Tobacco", true, 0.3, { aka: ["Cigar", "Cigar Carton"] }),
  d("otp", "Chew and Other Tobacco", "Tobacco", true, 0.25, { aka: ["OTP", "Chew", "Other Tobacco", "Snuff"] }),
  d("vape", "Vape", "Tobacco", true, 0.35, { aka: ["Vapes", "E-Cig"] }),
  // Smoked, and sold from behind the counter: in this group so it asks
  // for ID at 21 whatever is rolled in it.
  d("prerolls", "Pre-Rolls", "Tobacco", true, 0.4, { aka: ["Pre Roll"] }),

  d("beverages", "Beverages", "Beverages", true, 0.35, { aka: ["Beverage", "Drinks"] }),
  d("soda", "Soda", "Beverages", true, 0.35, { aka: ["Pop", "Soft Drinks"] }),
  d("energy", "Energy Drinks", "Beverages", true, 0.35),
  d("water", "Water", "Beverages", true, 0.4),
  d("juice", "Juice and Milk", "Beverages", false, 0.3, { aka: ["Milk", "Juice"] }),
  d("fountain", "Fountain/Coffee", "Beverages", true, 0.7, { aka: ["Fountain", "Coffee", "Fountain Coffee", "Fountain and Coffee"] }),

  d("beer", "Beer", "Beer, wine and liquor", true, 0.22),
  d("wine", "Wine", "Beer, wine and liquor", true, 0.3),
  d("beerwine", "Beer & Wine", "Beer, wine and liquor", true, 0.25, { aka: ["Beer and Wine"] }),
  d("liquor", "Liquor", "Beer, wine and liquor", true, 0.25, { aka: ["Alcohol", "Spirits"] }),

  d("candy", "Candy", "Food", true, 0.4),
  d("snacks", "Snacks", "Food", true, 0.35, { aka: ["Snacks and Chips", "Chips"] }),
  d("deli", "Deli", "Food", true, 0.45),
  d("sandwich", "Sandwich", "Food", true, 0.45, { aka: ["Sandwiches"] }),
  d("hotfood", "Hot Food", "Food", true, 0.5),
  d("pizza", "Pizza", "Food", true, 0.5),
  d("icecream", "Ice Cream", "Food", true, 0.4),
  d("dairy", "Dairy and Eggs", "Food", false, 0.25, { aka: ["Dairy"] }),
  d("bakery", "Bread and Bakery", "Food", false, 0.3, { aka: ["Bread", "Bakery"] }),
  d("foodnontax", "Food (non-taxable)", "Food", false, 0.3, { aka: ["Non-Taxable Food", "Food Non Tax"] }),
  d("grocery", "Grocery", "Grocery and general", false, 0.3, { aka: ["Groceries"] }),

  d("hba", "Health and Beauty", "Grocery and general", true, 0.4, { aka: ["HBA", "Health & Beauty"] }),
  d("household", "Household", "Grocery and general", true, 0.35),
  d("pet", "Pet", "Grocery and general", true, 0.35, { aka: ["Dog Food", "Pet Food", "Pet Supplies"] }),
  d("automotive", "Automotive", "Grocery and general", true, 0.35, { aka: ["Auto"] }),
  d("genmerch", "General Merchandise", "Grocery and general", true, 0.4, { aka: ["Other Merchandise", "Merchandise", "Gen Merch"] }),
  d("nonmerch", "Other Non-Merchandise", "Grocery and general", false, 0.2, { aka: ["Non Merchandise", "Other"] }),
  d("novelties", "Novelties", "Grocery and general", true, 0.5),
  d("news", "Newspapers and Magazines", "Grocery and general", false, 0.2, { aka: ["Newspapers", "Magazines"] }),
  d("ice", "Ice", "Grocery and general", true, 0.5),
  d("propane", "Propane", "Grocery and general", true, 0.3),
  d("incense", "Incense", "Grocery and general", true, 0.5),
  // Sold from behind the counter beside the vapes, but it is not tobacco,
  // so it is filed with the general goods and asks for ID by its own rule
  // (catalogMinAge) rather than by sitting in the Tobacco group.
  d("kratom", "Kratom", "Grocery and general", true, 0.45),
  d("wireless", "Wireless", "Grocery and general", false, 0.1, { aka: ["Phone Cards and Wireless", "Phone Cards", "Prepaid"] }),

  d("moneyorder", "Money Orders", "Services", false, 0, { aka: ["Money Order"] }),
  d("checkcash", "Check Cashing Fees", "Services", false, 1, { aka: ["Check Cashing"] }),
  d("atm", "ATM Fees", "Services", false, 1, { aka: ["ATM"] }),
  d("carwash", "Car Wash", "Services", true, 0.8),
  d("billpay", "Bill Pay Fees", "Services", false, 1, { aka: ["Bill Pay"] }),

  // The register prints these as departments; this app counts them from
  // the pump report and the Lottery screen. Kept so the printout can be
  // keyed down the page, and kept out of Total in.
  d("fuel", "Fuel", "Counted elsewhere", false, 0.08, { countsToDay: false, aka: ["Gas", "Gasoline"] }),
  d("lottery", "Lottery", "Counted elsewhere", false, 0.05, { countsToDay: false, aka: ["Lotto", "Online Lottery"] }),
  d("scratch", "Scratch Off", "Counted elsewhere", false, 0.05, { countsToDay: false, aka: ["Scratchoff", "Instant Lottery", "Scratch Offs"] }),

  d("lottopaid", "Lottery Paidout", "Paidouts", false, 0, { countsToDay: false, negative: true, aka: ["Lotto Paidout", "Lottery Payout", "Lotto PO"] }),
  d("scratchpaid", "Scratch Paidout", "Paidouts", false, 0, { countsToDay: false, negative: true, aka: ["Scratchoff Paidout", "Scratch Payout", "Scratchoff PO"] }),
  d("otherpaid", "Other Paidout", "Paidouts", false, 0, { negative: true, aka: ["Paidout", "Paid Out"] }),
  d("refunds", "Refunds", "Paidouts", true, 0, { negative: true, aka: ["Refund", "Returns"] }),
];

const byKey = new Map(DEPARTMENT_CATALOG.map((c) => [c.key, c]));
/* Every name a department goes by, its own and the ones stores already
   use for it. The list's own name wins where two entries could claim one. */
const byName = new Map<string, CatalogDepartment>();
for (const c of DEPARTMENT_CATALOG) for (const n of c.aka ?? []) byName.set(departmentKey(n), c);
for (const c of DEPARTMENT_CATALOG) byName.set(departmentKey(c.name), c);

/** Every name the list answers to, for checking none is claimed twice. */
export function catalogNames(): { name: string; key: string }[] {
  return DEPARTMENT_CATALOG.flatMap((c) => [c.name, ...(c.aka ?? [])].map((name) => ({ name, key: c.key })));
}

export function catalogByKey(key: unknown): CatalogDepartment | null {
  return typeof key === "string" ? byKey.get(key) ?? null : null;
}

/**
 * How old a customer has to be to buy from this department, or 0.
 *
 * Here rather than beside the till because it is a fact about the list,
 * and so it can be checked without a database.
 *
 * Kratom is 21 by name: Georgia made it 21 on 1 Jan 2025 (HB 181) and
 * Florida is 21 as well. Where a state asks for less, or nothing, a till
 * that checks anyway costs a glance at a licence; one that does not, in
 * Georgia, is a misdemeanor for the store.
 */
export function catalogMinAge(name: string): number {
  const c = catalogFor(name);
  if (!c) return 0;
  if (c.group === "Tobacco" || c.group === "Beer, wine and liquor") return 21;
  if (c.key === "kratom") return 21;
  // Lottery is 18 in every state this app has a catalog for.
  if (c.key === "lottery" || c.key === "scratch") return 18;
  return 0;
}

/** The catalog entry a store's existing department is, spelled however
    that store spelled it. Null for one the catalog does not have. */
export function catalogFor(name: string): CatalogDepartment | null {
  return byName.get(departmentKey(name)) ?? null;
}

/**
 * Taxed or not, which is the only thing a store is asked.
 *
 * The four classes stay in the column, because the tax engine reads them
 * and a state with a grocery rate still needs FOOD. But nobody picks one:
 * the screen asks "taxed?" and this turns the answer into a class without
 * throwing away a finer one that already agrees with it — a FOOD department
 * ticked taxed stays FOOD; one unticked becomes EXEMPT.
 *
 * The one finer question, "at the grocery rate?", is groceryRateChoice
 * below, and it is only ever asked of a store that charges two rates.
 */
export function classFromTaxed(fields: Record<string, unknown>): Record<string, unknown> {
  if (typeof fields.taxable !== "boolean") return fields;
  const cls = typeof fields.taxClass === "string" ? fields.taxClass : "";
  const taxedClasses = ["STANDARD", "FOOD"];
  const taxClass = fields.taxable
    ? taxedClasses.includes(cls) ? cls : "STANDARD"
    : cls === "FUEL" ? "FUEL" : "EXEMPT";
  return { ...fields, taxClass };
}

/**
 * "At the grocery rate?" — the second tick, for a store with two rates.
 *
 * A Georgia store's terminal report has two tax lines: 8% on most of the
 * shop and 4% on candy, chips and grocery, because food is let off the
 * state's share and still pays the county's. Taxed-or-not cannot say that,
 * and the close-out's own tax figure came out wrong by the difference.
 *
 * It is offered only where the store's grocery rate is a rate of its own:
 * above nothing and not the full rate. Everywhere else it would be a tick
 * that does nothing, on a screen whose complaint was too many choices. A
 * department already at the grocery rate always shows it, so it can be
 * taken off after the store's rates change.
 */
export function hasGroceryRate(rates: { standard: number; food: number } | null): boolean {
  return rates !== null && rates.food > 0 && rates.food !== rates.standard;
}

export function groceryRateChoice(
  d: { taxable: boolean; taxClass?: string | null },
  rates: { standard: number; food: number } | null
): { offered: boolean; on: boolean } {
  const on = d.taxable && d.taxClass === "FOOD";
  return { offered: d.taxable && (hasGroceryRate(rates) || on), on };
}

/** What the tick sends. Taxed either way: it is which rate, not whether. */
export function withGroceryRate(on: boolean): { taxable: true; taxClass: "FOOD" | "STANDARD" } {
  return { taxable: true, taxClass: on ? "FOOD" : "STANDARD" };
}
