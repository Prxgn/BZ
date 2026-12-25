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
  d("cigarettes", "Cigarettes", "Tobacco", true, 0.1, { aka: ["Cigarette", "Cigs"] }),
  d("cartons", "Cigarette Cartons", "Tobacco", true, 0.08, { aka: ["Cigarette Carton", "Cartons"] }),
  d("cigars", "Cigars", "Tobacco", true, 0.3, { aka: ["Cigar", "Cigar Carton"] }),
  d("otp", "Chew and Other Tobacco", "Tobacco", true, 0.25, { aka: ["OTP", "Chew", "Other Tobacco"] }),
  d("vape", "Vape", "Tobacco", true, 0.35, { aka: ["Vapes", "E-Cig"] }),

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
  d("icecream", "Ice Cream", "Food", true, 0.4),
  d("dairy", "Dairy and Eggs", "Food", false, 0.25, { aka: ["Dairy"] }),
  d("bakery", "Bread and Bakery", "Food", false, 0.3, { aka: ["Bread", "Bakery"] }),
  d("foodnontax", "Food (non-taxable)", "Food", false, 0.3, { aka: ["Non-Taxable Food", "Food Non Tax"] }),
  d("grocery", "Grocery", "Grocery and general", false, 0.3, { aka: ["Groceries"] }),

  d("hba", "Health and Beauty", "Grocery and general", true, 0.4, { aka: ["HBA", "Health & Beauty"] }),
  d("household", "Household", "Grocery and general", true, 0.35),
  d("automotive", "Automotive", "Grocery and general", true, 0.35, { aka: ["Auto"] }),
  d("genmerch", "General Merchandise", "Grocery and general", true, 0.4, { aka: ["Other Merchandise", "Merchandise", "Gen Merch"] }),
  d("nonmerch", "Other Non-Merchandise", "Grocery and general", false, 0.2, { aka: ["Non Merchandise", "Other"] }),
  d("novelties", "Novelties", "Grocery and general", true, 0.5),
  d("news", "Newspapers and Magazines", "Grocery and general", false, 0.2, { aka: ["Newspapers", "Magazines"] }),
  d("ice", "Ice", "Grocery and general", true, 0.5),
  d("propane", "Propane", "Grocery and general", true, 0.3),
  d("incense", "Incense", "Grocery and general", true, 0.5),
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
