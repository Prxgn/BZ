import { gtin } from "@/lib/pricebook/upc";

/**
 * Store inventory: everything that came in on invoices, by department.
 *
 * It is what was RECEIVED, not what is on the shelf. Most stores key their
 * sales by department off the terminal report, so nothing here knows which
 * can left the building; a store that rings items on the register has a
 * count of its own under Stock there. Saying "on hand" here would be a
 * figure nobody could stand behind.
 *
 * Shared by the screen and the server, and reaches no database.
 */

/** One invoice line as stored: in single units. */
export interface InventoryLine {
  itemId: string | null;
  upc: string;
  description: string;
  quantity: number;
  unitCost: number;
  /** The day the goods came in. */
  date: string;
  vendor: string;
  /** The item's department, or "" for none. */
  department: string;
  packSize: number;
  retailPrice: number;
  /** False for what the store keeps for its own use. */
  forSale: boolean;
}

export interface InventoryItem {
  id: string;
  upc: string;
  description: string;
  packSize: number;
  /** Single units, over every delivery in the range. */
  units: number;
  cost: number;
  deliveries: number;
  /** The latest delivery in the range. */
  lastDate: string;
  lastVendor: string;
  lastCost: number;
  /** 0 when it has no shelf price yet. */
  retailPrice: number;
  forSale: boolean;
}

export interface InventoryGroup {
  /** "dept:<name>", "none", "nobook" or "own". */
  key: string;
  name: string;
  items: InventoryItem[];
  units: number;
  cost: number;
  /** What the units would sell for; only what has a price counts. */
  retail: number;
}

export interface Inventory {
  groups: InventoryGroup[];
  items: number;
  units: number;
  cost: number;
  retail: number;
  /** For sale and still without a price. */
  unpriced: number;
}

export const NO_DEPARTMENT = "No department";
export const OWN_USE = "Not for sale";
export const NOT_IN_BOOK = "Not in Price book";

const cents = (n: number) => Math.round((Number(n) || 0) * 100);
const units3 = (n: number) => Math.round(n * 1000) / 1000;

/** Where an item is listed. What the store uses itself is its own group,
    whatever department its cost was booked to: nobody looks for till rolls
    under Grocery. */
const groupOf = (l: Pick<InventoryLine, "forSale" | "department" | "itemId">) =>
  /* What the price book could not take has no item, so no department and
     no switch. It was listed under "No department", whose advice is to
     pick one, which cannot be done for it: the thing to do is give it a
     barcode. So it has a heading of its own that says so. */
  l.itemId === null
    ? { key: "nobook", name: NOT_IN_BOOK }
    : !l.forSale ? { key: "own", name: OWN_USE } : l.department ? { key: `dept:${l.department}`, name: l.department } : { key: "none", name: NO_DEPARTMENT };

/** A group with its totals worked out from the items in it. */
function totalled(g: InventoryGroup): InventoryGroup {
  return {
    ...g,
    units: units3(g.items.reduce((n, i) => n + i.units, 0)),
    cost: g.items.reduce((n, i) => n + cents(i.cost), 0) / 100,
    // An item switched off can still carry the price it last sold at.
    retail: g.items.reduce((n, i) => n + (i.forSale ? cents(i.units * i.retailPrice) : 0), 0) / 100,
  };
}

export function storeInventory(lines: InventoryLine[]): Inventory {
  const items = new Map<string, InventoryItem & { group: { key: string; name: string } }>();
  // Oldest first, so the last one seen is the latest delivery.
  for (const l of [...lines].sort((a, b) => a.date.localeCompare(b.date))) {
    // A charge is money and no stock.
    if (!(l.quantity > 0)) continue;
    /* A line the price book could not take (no barcode, or a misread one)
       is still on the shelf, so it is listed under what it was called. */
    const id = l.itemId ?? `line:${gtin(l.upc) || l.description.trim().toLowerCase()}`;
    const have = items.get(id);
    const row = have ?? { id, upc: l.upc, description: l.description, packSize: l.packSize, units: 0, cost: 0, deliveries: 0, lastDate: "", lastVendor: "", lastCost: 0, retailPrice: l.retailPrice, forSale: l.forSale, group: groupOf(l) };
    row.units = units3(row.units + l.quantity);
    row.cost = (cents(row.cost) + cents(l.quantity * l.unitCost)) / 100;
    row.deliveries += 1;
    row.lastDate = l.date;
    row.lastVendor = l.vendor;
    row.lastCost = l.unitCost;
    items.set(id, row);
  }

  const groups = new Map<string, InventoryGroup>();
  for (const { group, ...item } of items.values()) {
    const g = groups.get(group.key) ?? { key: group.key, name: group.name, items: [], units: 0, cost: 0, retail: 0 };
    g.items.push(item);
    groups.set(group.key, g);
  }
  for (const [key, g] of groups) groups.set(key, totalled(g));
  // Departments by name, then what has none, what is not in the book, and
  // the store's own.
  const rank = (g: InventoryGroup) => (g.key === "own" ? 3 : g.key === "nobook" ? 2 : g.key === "none" ? 1 : 0);
  const sorted = [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  for (const g of sorted) g.items.sort((a, b) => a.description.localeCompare(b.description) || a.id.localeCompare(b.id));

  const all = sorted.flatMap((g) => g.items);
  return {
    groups: sorted,
    items: all.length,
    units: units3(all.reduce((n, i) => n + i.units, 0)),
    cost: sorted.reduce((n, g) => n + cents(g.cost), 0) / 100,
    retail: sorted.reduce((n, g) => n + cents(g.retail), 0) / 100,
    unpriced: all.filter((i) => i.forSale && !(i.retailPrice > 0) && !i.id.startsWith("line:")).length,
  };
}

/** The groups with only the items that match what was typed, each totalled
    over what is shown: a total for rows that are not on screen reads as a
    mistake in the ones that are. */
export function findInInventory(groups: InventoryGroup[], typed: string): InventoryGroup[] {
  const q = typed.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => totalled({ ...g, items: g.name.toLowerCase().includes(q) ? g.items : g.items.filter((i) => [i.description, i.upc, i.lastVendor].join(" ").toLowerCase().includes(q)) }))
    .filter((g) => g.items.length > 0);
}

/** "3 cases + 4": how a count of singles reads in cases, or "" when the
    item is not bought by the case. */
export function inCases(units: number, packSize: number): string {
  if (!(packSize > 1) || !(units > 0) || !Number.isInteger(units)) return "";
  const cases = Math.floor(units / packSize);
  const loose = units - cases * packSize;
  if (cases === 0) return "";
  return `${cases} ${cases === 1 ? "case" : "cases"}${loose ? ` + ${loose}` : ""}`;
}

/* ---------------- The price book's own figures ---------------- */

export interface BookFigures {
  forSale: number;
  /** Kept for the store's own use. */
  ownUse: number;
  /** For sale with no price: the register asks each time. */
  unpriced: number;
  /** For sale at a price under what it costs. */
  belowCost: number;
  /** Over what is for sale, priced, and has a cost on file, in percent. */
  avgMargin: number;
  /** For sale at a price with no cost on file: no margin can be said. */
  noCost: number;
}

/**
 * The tiles above the price book.
 *
 * Only what is for sale at a price has a margin. Counting the rest made a
 * box of till rolls, or a new item nobody had priced yet, read as something
 * sold at a loss, and pulled the average down to match.
 *
 * And only what has a cost. An item with none on file worked out at a
 * hundred percent, so a few cartons nobody had costed put the whole book's
 * average in the sixties; they are counted apart and said.
 *
 * A charge that rings with another item (a bottle deposit) is not
 * something the store sells, and is in none of these.
 */
export function bookFigures(items: { unitCost: number; retailPrice: number; forSale: boolean; charge?: boolean }[]): BookFigures {
  const goods = items.filter((i) => !i.charge);
  const selling = goods.filter((i) => i.forSale);
  const priced = selling.filter((i) => i.retailPrice > 0);
  const costed = priced.filter((i) => i.unitCost > 0);
  const margins = costed.map((i) => ((i.retailPrice - i.unitCost) / i.retailPrice) * 100);
  return {
    forSale: selling.length,
    ownUse: goods.length - selling.length,
    unpriced: selling.length - priced.length,
    belowCost: costed.filter((i) => i.retailPrice < i.unitCost).length,
    avgMargin: margins.length ? margins.reduce((s, m) => s + m, 0) / margins.length : 0,
    noCost: priced.length - costed.length,
  };
}
