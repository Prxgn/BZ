/**
 * The fuel book: a month of fuel, a day a row and a grade a block.
 *
 * What was bought, what was sold, what is in the ground and what a gallon
 * made, side by side. Nothing here is stored. Every figure is one the store
 * already wrote down somewhere else — the delivery under Daily, the fuel
 * lines of the close-out, the tank reading — and this is the arithmetic
 * that lays them on one page. Pure, so it can be checked without a database.
 */

import {
  FUEL_GRADES,
  costPerGallonDelivered,
  deliveryTotals,
  gallonsIn,
  gradeName,
  midCostPerGallon,
  midDraw,
  readingEnd,
  type DeliveryLine,
} from "./fuel";

export interface BookInput {
  /** Every day of the window, oldest first. */
  days: readonly string[];
  /** The store's mid-grade blend: the premium share of a gallon. */
  share: number | null;
  tanks: readonly { id: string; grade: string }[];
  /** What each tank held going into the window. Null is unknown, not empty. */
  carried: Readonly<Record<string, number | null | undefined>>;
  /** What the last gallon of each grade cost before the window opened. */
  costBefore: Readonly<Record<string, number | null | undefined>>;
  readings: readonly {
    tankId: string;
    date: string;
    openGallons: number;
    deliveredGallons: number;
    soldGallons: number;
    actualGallons: number;
  }[];
  /** The close-out's fuel lines. */
  sales: readonly { date: string; grade: string; gallons: number; amount: number }[];
  deliveries: readonly { date: string; lines: readonly DeliveryLine[] }[];
}

export interface BookMoney {
  gallons: number;
  /** Per gallon. Null where there is no money to divide. */
  price: number | null;
  amount: number;
}

export interface BookCell {
  bought: BookMoney | null;
  sold: BookMoney | null;
  /** Sold gallons came off the tank readings: gallons, and no money. */
  soldFromReadings: boolean;
  /** What the grade's tanks hold at the end of the day. Null is unknown. */
  end: number | null;
  /** Whether `end` is a stick rather than arithmetic. */
  endMeasured: boolean;
  /** What a gallon cost, landed: the last delivery's price. */
  cost: number | null;
  /** Sold price less cost, a gallon. */
  margin: number | null;
  /** The margin over the day's gallons. */
  profit: number | null;
}

export interface BookTotal {
  bought: BookMoney;
  sold: BookMoney;
  profit: number;
  /** Profit over the gallons it could be worked out for. */
  margin: number | null;
  /** Gallons sold with no cost or no price against them: in no profit. */
  uncosted: number;
}

export interface BookGrade {
  grade: string;
  label: string;
  /** Has a tank. Mid grade is blended at the pump and has none. */
  inGround: boolean;
  cells: BookCell[];
  total: BookTotal;
}

export interface FuelBook {
  days: string[];
  grades: BookGrade[];
  total: BookTotal;
}

const num = (v: unknown) => Number(v) || 0;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Sold price less cost, a gallon, or null when either is missing.
 *
 * Null, never zero: a day with no cost against it has not made nothing, it
 * has a margin nobody can state, and a zero in the column reads as a bad day.
 */
export function marginOf(price: number | null, cost: number | null): number | null {
  return price === null || cost === null ? null : round3(price - cost);
}

function emptyTotal(): BookTotal {
  return {
    bought: { gallons: 0, price: null, amount: 0 },
    sold: { gallons: 0, price: null, amount: 0 },
    profit: 0,
    margin: null,
    uncosted: 0,
  };
}

/** Finish a total: the prices are the money over the gallons, not a mean of means. */
function closeTotal(t: BookTotal, costed: number, pricedGallons: number): BookTotal {
  return {
    // Over the gallons that came with a cost. A load keyed before its bill
    // arrived has gallons and no dollars, and dividing by it too makes
    // every other gallon look cheap.
    bought: { gallons: round3(t.bought.gallons), amount: cents(t.bought.amount), price: costPerGallonDelivered(t.bought.amount, pricedGallons) },
    sold: { gallons: round3(t.sold.gallons), amount: cents(t.sold.amount), price: costPerGallonDelivered(t.sold.amount, t.sold.gallons) },
    profit: cents(t.profit),
    margin: costed > 0 ? round3(t.profit / costed) : null,
    uncosted: round3(t.uncosted),
  };
}

export function fuelBook(input: BookInput): FuelBook {
  const days = [...input.days];
  const tankGrade = new Map(input.tanks.map((t) => [t.id, t.grade]));

  // Which grades the page has at all: one with a tank, a sale or a delivery.
  const seen = new Set<string>(input.tanks.map((t) => t.grade));
  for (const s of input.sales) if (num(s.gallons) > 0 || num(s.amount) > 0) seen.add(s.grade);
  for (const d of input.deliveries) for (const l of d.lines) seen.add(l.grade);
  const grades = FUEL_GRADES.map(([g]) => g as string).filter((g) => seen.has(g));

  const salesOn = new Map<string, { gallons: number; amount: number }>();
  for (const s of input.sales) {
    const k = `${s.date}|${s.grade}`;
    const cur = salesOn.get(k) ?? { gallons: 0, amount: 0 };
    salesOn.set(k, { gallons: cur.gallons + num(s.gallons), amount: cur.amount + num(s.amount) });
  }
  const linesOn = new Map<string, DeliveryLine[]>();
  for (const d of input.deliveries) linesOn.set(d.date, [...(linesOn.get(d.date) ?? []), ...d.lines]);
  const readOn = new Map<string, BookInput["readings"][number][]>();
  for (const r of input.readings) readOn.set(r.date, [...(readOn.get(r.date) ?? []), r]);

  /* What each grade's tanks hold, walked a day at a time. It starts from the
     last reading before the window and is null, not zero, where a tank has
     never been read: a book that opens an unknown tank at nothing runs
     thousands of gallons below zero by the end of the month, and every
     figure in the column is then a fiction. */
  const level: Record<string, number | null> = {};
  for (const g of grades) {
    const mine = input.tanks.filter((t) => t.grade === g);
    const known = mine.map((t) => input.carried[t.id]);
    level[g] = mine.length > 0 && known.every((v) => v !== null && v !== undefined) ? round3(known.reduce<number>((a, v) => a + num(v), 0)) : null;
  }

  // The last gallon's cost, carried forward a day at a time.
  const cost: Record<string, number | null> = {};
  for (const g of grades) cost[g] = input.costBefore[g] ?? null;
  for (const g of ["REG", "PRE"]) if (!(g in cost)) cost[g] = input.costBefore[g] ?? null;

  const out: BookGrade[] = grades.map((g) => ({
    grade: g,
    label: gradeName(g),
    inGround: input.tanks.some((t) => t.grade === g),
    cells: [],
    total: emptyTotal(),
  }));
  const costed: Record<string, number> = {};
  const priced: Record<string, number> = {};

  for (const date of days) {
    const lines = linesOn.get(date) ?? [];
    const dropped = gallonsIn([{ lines }]);
    const read = readOn.get(date) ?? [];

    // A delivery re-prices its grade from the day it lands. One with no
    // dollars on it yet changes nothing: the last known cost still stands.
    for (const g of new Set(lines.map((l) => l.grade))) {
      const t = deliveryTotals(lines.filter((l) => l.grade === g));
      const per = costPerGallonDelivered(t.total, t.netGallons);
      if (per !== null) cost[g] = per;
    }

    // What left each tank grade today: its own gallons, and its share of
    // every blended gallon of mid.
    const mid = midDraw(salesOn.get(`${date}|MID`)?.gallons ?? 0, input.share);
    const drawn = (g: string) => (salesOn.get(`${date}|${g}`)?.gallons ?? 0) + (g === "REG" ? mid.REG : g === "PRE" ? mid.PRE : 0);

    for (const block of out) {
      const g = block.grade;
      const mine = input.tanks.filter((t) => t.grade === g);
      const mineRead = read.filter((r) => tankGrade.get(r.tankId) === g);

      // Bought: the gallons billed, and the whole of what they cost.
      const bt = deliveryTotals(lines.filter((l) => l.grade === g));
      const boughtGallons = bt.netGallons > 0 ? bt.netGallons : bt.grossGallons;
      const bought: BookMoney | null =
        boughtGallons > 0 || bt.total > 0
          ? { gallons: round3(boughtGallons), amount: cents(bt.total), price: costPerGallonDelivered(bt.total, bt.netGallons) }
          : null;

      // Sold: the close-out's figures. Where nobody keyed fuel on the
      // close-out the tank readings still know the gallons, though not the
      // money, and gallons are better than an empty row.
      const keyed = salesOn.get(`${date}|${g}`);
      let sold: BookMoney | null = null;
      let soldFromReadings = false;
      if (keyed && (keyed.gallons > 0 || keyed.amount > 0)) {
        sold = { gallons: round3(keyed.gallons), amount: cents(keyed.amount), price: costPerGallonDelivered(keyed.amount, keyed.gallons) };
      } else {
        const metered = mineRead.reduce((a, r) => a + num(r.soldGallons), 0);
        if (metered > 0) {
          sold = { gallons: round3(metered), amount: 0, price: null };
          soldFromReadings = true;
        }
      }

      // In the ground. Every tank of the grade read today: that is the
      // figure, and a stick if each was stuck. Otherwise the book walks on
      // from yesterday, where yesterday is known.
      let endMeasured = false;
      if (mine.length > 0 && mineRead.length === mine.length) {
        level[g] = round3(mineRead.reduce((a, r) => a + readingEnd(r), 0));
        endMeasured = mineRead.every((r) => num(r.actualGallons) > 0);
      } else if (level[g] !== null && level[g] !== undefined) {
        level[g] = round3((level[g] as number) + (dropped[g] ?? 0) - drawn(g));
      }

      const c = g === "MID" && (cost.MID === null || cost.MID === undefined) ? midCostPerGallon(cost.REG ?? null, cost.PRE ?? null, input.share) : cost[g] ?? null;
      const margin = sold ? marginOf(sold.price, c) : null;
      const profit = sold && margin !== null ? cents(sold.gallons * margin) : null;

      block.cells.push({
        bought,
        sold,
        soldFromReadings,
        end: level[g] ?? null,
        endMeasured,
        cost: c === null ? null : round3(c),
        margin,
        profit,
      });

      if (bought) {
        block.total.bought.gallons += bought.gallons;
        block.total.bought.amount += bought.amount;
        if (bought.price !== null) priced[g] = (priced[g] ?? 0) + bt.netGallons;
      }
      if (sold) {
        block.total.sold.gallons += sold.gallons;
        block.total.sold.amount += sold.amount;
        if (profit !== null) {
          block.total.profit += profit;
          costed[g] = (costed[g] ?? 0) + sold.gallons;
        } else block.total.uncosted += sold.gallons;
      }
    }
  }

  const total = emptyTotal();
  let allCosted = 0;
  let allPriced = 0;
  for (const block of out) {
    total.bought.gallons += block.total.bought.gallons;
    total.bought.amount += block.total.bought.amount;
    total.sold.gallons += block.total.sold.gallons;
    total.sold.amount += block.total.sold.amount;
    total.profit += block.total.profit;
    total.uncosted += block.total.uncosted;
    allCosted += costed[block.grade] ?? 0;
    allPriced += priced[block.grade] ?? 0;
    block.total = closeTotal(block.total, costed[block.grade] ?? 0, priced[block.grade] ?? 0);
  }

  return { days, grades: out, total: closeTotal(total, allCosted, allPriced) };
}

export interface BookDay {
  date: string;
  /** Every grade's gallons and money through the pump. */
  sold: { gallons: number; amount: number };
  /** What the day made, over the gallons that could be costed. Null when none could. */
  profit: number | null;
  /** What the tanker left, every grade together. Null on a day with no truck. */
  bought: { gallons: number; amount: number } | null;
}

/**
 * The book with the grades added together: one line a day.
 *
 * The first thing asked of a month of fuel is "how did the day do", and a
 * block of ten columns a grade answers it only after some adding up.
 */
export function bookDays(book: FuelBook): BookDay[] {
  return book.days.map((date, i) => {
    const cells = book.grades.map((g) => g.cells[i]);
    const made = cells.filter((c) => c.profit !== null);
    const drops = cells.filter((c) => c.bought);
    return {
      date,
      sold: {
        gallons: round3(cells.reduce((a, c) => a + (c.sold?.gallons ?? 0), 0)),
        amount: cents(cells.reduce((a, c) => a + (c.sold?.amount ?? 0), 0)),
      },
      profit: made.length ? cents(made.reduce((a, c) => a + (c.profit ?? 0), 0)) : null,
      bought: drops.length
        ? {
            gallons: round3(drops.reduce((a, c) => a + (c.bought?.gallons ?? 0), 0)),
            amount: cents(drops.reduce((a, c) => a + (c.bought?.amount ?? 0), 0)),
          }
        : null,
    };
  });
}

export interface GradeNow {
  /** What a gallon costs as of the last day looked at. */
  cost: number | null;
  /** What the tanks hold as of then, and whether that is a stick. */
  end: number | null;
  endMeasured: boolean;
  /** The day that figure was last a stick, if it ever was. */
  stuckOn: string | null;
}

/** Where a grade stands on the last of the days given: its card's figures. */
export function gradeNow(book: FuelBook, grade: BookGrade, upTo: string): GradeNow {
  let at = -1;
  let stuckOn: string | null = null;
  book.days.forEach((d, i) => {
    if (d > upTo) return;
    at = i;
    if (grade.cells[i].endMeasured) stuckOn = d;
  });
  const c = at >= 0 ? grade.cells[at] : null;
  return { cost: c?.cost ?? null, end: c?.end ?? null, endMeasured: c?.endMeasured ?? false, stuckOn };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** First and last day of a month written YYYY-MM. */
export function monthDays(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

/** The month so many months on, or back. */
export function monthStep(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
}

/** Every day from `start` to `end`, both included. Dates are YYYY-MM-DD. */
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const at = new Date(`${start}T12:00:00Z`);
  const last = new Date(`${end}T12:00:00Z`);
  if (Number.isNaN(at.getTime()) || Number.isNaN(last.getTime())) return out;
  // A window is a month or a quarter. A year and a bit is a typo or a probe.
  for (let i = 0; at <= last && i < 400; i++) {
    out.push(at.toISOString().slice(0, 10));
    at.setUTCDate(at.getUTCDate() + 1);
  }
  return out;
}

/**
 * The book as rows for a spreadsheet: a day a row, every grade's columns.
 * Blank where the page shows a dash, so a sum in Excel adds what is there.
 */
export function bookRows(book: FuelBook): { columns: { key: string; label: string }[]; rows: Record<string, unknown>[] } {
  const columns: { key: string; label: string }[] = [{ key: "date", label: "Date" }];
  for (const g of book.grades) {
    const add = (k: string, label: string) => columns.push({ key: `${g.grade}_${k}`, label: `${g.label} ${label}` });
    if (g.inGround) {
      add("bg", "bought gal");
      add("bp", "bought price");
      add("ba", "bought $");
    }
    add("sg", "sold gal");
    add("sp", "sold price");
    add("sa", "sold $");
    if (g.inGround) add("end", "in ground");
    add("cost", "cost");
    add("margin", "margin");
    add("profit", "profit $");
  }
  const blank = (v: number | null | undefined) => (v === null || v === undefined ? "" : v);
  const rows = book.days.map((date, i) => {
    const row: Record<string, unknown> = { date };
    for (const g of book.grades) {
      const c = g.cells[i];
      row[`${g.grade}_bg`] = blank(c.bought?.gallons);
      row[`${g.grade}_bp`] = blank(c.bought?.price === null || c.bought?.price === undefined ? null : round3(c.bought.price));
      row[`${g.grade}_ba`] = blank(c.bought?.amount);
      row[`${g.grade}_sg`] = blank(c.sold?.gallons);
      row[`${g.grade}_sp`] = blank(c.sold?.price === null || c.sold?.price === undefined ? null : round3(c.sold.price));
      row[`${g.grade}_sa`] = c.sold && !c.soldFromReadings ? c.sold.amount : "";
      row[`${g.grade}_end`] = blank(c.end);
      row[`${g.grade}_cost`] = blank(c.cost);
      row[`${g.grade}_margin`] = blank(c.margin);
      row[`${g.grade}_profit`] = blank(c.profit);
    }
    return row;
  });
  return { columns, rows };
}
