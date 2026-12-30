import { toCents } from "./cart";

/**
 * The register's sales report, shaped.
 *
 * The database does the adding up (lib/register/report) and hands over a
 * few short lists — so many sales on this day, so much in this department.
 * This turns them into the report an owner reads: every day of the range
 * present even if nothing sold, every hour of the clock, returns netted
 * out of what sold, and a comparison with the same stretch before.
 *
 * Kept apart from the queries, and importing nothing that reaches the
 * database, so that what the report says can be checked without one.
 *
 * "Sales" throughout is what was rung before tax, after deals, discounts
 * and returns — the figure the departments add up to. What was collected,
 * tax and all, is under the tenders.
 */

/** A quarter. Long enough to compare months; short enough that one owner
    asking for "everything" cannot hold the database for a minute. */
export const MAX_REPORT_DAYS = 92;

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** A day, so many days on. Worked in UTC so that it is arithmetic on the
    calendar and a clock change cannot make a day 23 hours long. */
export function addDay(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** How many days a range covers, both ends counted. */
export function daysIn(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** Why a range cannot be reported on, or null if it can. */
export function rangeProblem(from: unknown, to: unknown): string | null {
  if (!isDay(from) || !isDay(to)) return "Pick the days to report on.";
  if (to < from) return "That range ends before it starts.";
  if (daysIn(from, to) > MAX_REPORT_DAYS) return `A report covers up to ${MAX_REPORT_DAYS} days at a time.`;
  return null;
}

/** The same number of days, immediately before. Last week against the
    week before it; this month so far against the same count of days
    leading up to it. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const n = daysIn(from, to);
  return { from: addDay(from, -n), to: addDay(from, -1) };
}

/** The same days a year earlier: this December against last December.
    29 February has no day a year back, so it becomes the 28th — a day
    short on one side rather than a range that runs into March. */
export function yearBefore(from: string, to: string): { from: string; to: string } {
  const back = (d: string) => {
    const day = `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
    return isDay(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day ? day : addDay(`${day.slice(0, 8)}01`, 27);
  };
  return { from: back(from), to: back(to) };
}

/** Whether two stretches of days are not all in one year. "Dec 26 against
    Dec 26" is what a year-ago comparison read as without it: the same
    words for two different days, a year apart. */
export function acrossYears(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  return new Set([a.from, a.to, b.from, b.to].map((d) => d.slice(0, 4))).size > 1;
}

/** How far one figure is from another, in percent to one decimal. Against
    nothing there is no percentage: "up 100%" from zero is a number that
    means nothing and reads like good news. */
export function pctChange(now: number, then: number): number | null {
  return then > 0 ? Math.round(((now - then) / then) * 1000) / 10 : null;
}

/** The viewer's time zone, if it is one. Sales are stamped in UTC and
    filed under the till's own day; "busiest hour" needs the hour on the
    wall, and the app keeps no zone for a store — so the browser says where
    it is. Anything that is not a real zone falls back to Eastern, where
    these stores are, rather than reaching the query as text. */
export function safeZone(tz: unknown): string {
  if (typeof tz !== "string" || !/^[A-Za-z_+\-/0-9]{1,64}$/.test(tz)) return "America/New_York";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "America/New_York";
  }
}

interface SaleGroup {
  status: string;
  count: number;
  subtotal: number;
  tax: number;
  total: number;
  discount: number;
  dealDiscount: number;
}

export interface ReportInput {
  from: string;
  to: string;
  /** Shelf prices already include the tax, so "sales" does too. */
  inclusive: boolean;
  days: (SaleGroup & { date: string })[];
  cashiers: (SaleGroup & { cashier: string })[];
  hours: { hour: number; count: number; subtotal: number }[];
  departments: { departmentId: string | null; amount: number }[];
  deptNames: { id: string; name: string; code: string }[];
  /** Lines grouped by what was sold and whether it was a return. A
      return's amount is already negative; its quantity is not. */
  items: { itemId: string | null; description: string; refund: boolean; qty: number; amount: number }[];
  refundsByCashier: { cashier: string; sales: number; amount: number }[];
  tenders: { kind: string; amount: number }[];
  events: { cashier: string; kind: string; count: number; amount: number }[];
  previous: { count: number; subtotal: number };
  /** Lines rung on a price level, grouped by level and by who rang them.
      `under` is how far below the shelf prices they came to, in dollars. */
  levels?: { level: string; cashier: string; sales: number; amount: number; under: number }[];
}

export interface SalesReport {
  from: string;
  to: string;
  days: number;
  inclusive: boolean;
  totals: {
    sales: number;
    salesCents: number;
    taxCents: number;
    rangCents: number;
    averageCents: number;
    units: number;
    discountCents: number;
    dealCents: number;
    refunds: number;
    refundCents: number;
    voids: number;
    voidCents: number;
    noSales: number;
    dropCents: number;
    payOutCents: number;
    payInCents: number;
  };
  previous: { from: string; to: string; sales: number; salesCents: number; /** null when there is nothing to compare with */ changePct: number | null };
  byDay: { date: string; sales: number; cents: number }[];
  byHour: { hour: number; sales: number; cents: number }[];
  departments: { name: string; code: string; cents: number }[];
  items: { key: string; description: string; byDepartment: boolean; qty: number; cents: number }[];
  cashiers: { cashier: string; sales: number; salesCents: number; discountCents: number; refunds: number; refundCents: number; voids: number; voidCents: number; noSales: number }[];
  tenders: { cash: number; card: number; ebt: number; check: number; account: number; gift: number; points: number };
  /** What went out on each price level: how many sales, what the lines it
      priced came to, how far under the shelf prices that was, and who
      rang them. Empty in a store that has none. */
  levels: { name: string; sales: number; cents: number; underCents: number; cashiers: { cashier: string; sales: number; underCents: number }[] }[];
}

/** How many of the best sellers the report carries, by each measure. */
export const TOP_ITEMS = 50;

const done = (g: { status: string }) => g.status === "DONE";

export function shapeReport(input: ReportInput): SalesReport {
  const sold = input.days.filter(done);
  const voided = input.days.filter((g) => !done(g));
  const sales = sold.reduce((n, g) => n + g.count, 0);
  const salesCents = sold.reduce((t, g) => t + toCents(g.subtotal), 0);

  // Every day asked for, in order, whether or not anything was rung: a
  // closed Sunday is a fact about the week, not a gap in the chart.
  const dayOf = new Map(sold.map((g) => [g.date, g]));
  const byDay = Array.from({ length: daysIn(input.from, input.to) }, (_, i) => {
    const date = addDay(input.from, i);
    const g = dayOf.get(date);
    return { date, sales: g?.count ?? 0, cents: g ? toCents(g.subtotal) : 0 };
  });

  const hourOf = new Map(input.hours.map((h) => [h.hour, h]));
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, sales: hourOf.get(hour)?.count ?? 0, cents: toCents(hourOf.get(hour)?.subtotal ?? 0) }));

  const named = new Map(input.deptNames.map((d) => [d.id, d]));
  const departments = input.departments
    .map((d) => ({ name: named.get(d.departmentId ?? "")?.name ?? "No department", code: named.get(d.departmentId ?? "")?.code ?? "", cents: toCents(d.amount) }))
    .filter((d) => d.cents !== 0)
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  /* What sold, with returns taken back out: three sold and one returned is
     two. A thing from the price book is itself; something rung under a
     department key is that department's open ring, and says so. */
  const things = new Map<string, { key: string; description: string; byDepartment: boolean; qty: number; cents: number }>();
  for (const g of input.items) {
    // Money handed OUT under a paid-out department (a lottery prize) is
    // not something that sold. It is in the departments, where it nets
    // against what the department took; counted here it would put
    // "Lottery Paidout" among the best sellers by how many.
    if (g.refund ? g.amount > 0 : g.amount < 0) continue;
    const key = g.itemId ?? `dept:${g.description}`;
    const t = things.get(key) ?? { key, description: g.description || "Item", byDepartment: !g.itemId, qty: 0, cents: 0 };
    t.qty += g.refund ? -g.qty : g.qty;
    t.cents += toCents(g.amount);
    things.set(key, t);
  }
  const all = [...things.values()];
  const units = all.reduce((n, t) => n + t.qty, 0);
  const byCents = [...all].sort((a, b) => b.cents - a.cents || a.description.localeCompare(b.description)).slice(0, TOP_ITEMS);
  const byQty = [...all].sort((a, b) => b.qty - a.qty || a.description.localeCompare(b.description)).slice(0, TOP_ITEMS);
  const items = [...new Map([...byCents, ...byQty].map((t) => [t.key, t])).values()];

  const people = new Map<string, SalesReport["cashiers"][number]>();
  const person = (cashier: string) => {
    const name = cashier || "(nobody)";
    let p = people.get(name);
    if (!p) people.set(name, (p = { cashier: name, sales: 0, salesCents: 0, discountCents: 0, refunds: 0, refundCents: 0, voids: 0, voidCents: 0, noSales: 0 }));
    return p;
  };
  for (const g of input.cashiers) {
    const p = person(g.cashier);
    if (done(g)) {
      p.sales += g.count;
      p.salesCents += toCents(g.subtotal);
      p.discountCents += toCents(g.discount);
    } else {
      p.voids += g.count;
      p.voidCents += toCents(g.total);
    }
  }
  for (const r of input.refundsByCashier) {
    const p = person(r.cashier);
    p.refunds += r.sales;
    p.refundCents += toCents(r.amount);
  }
  const moved = (kind: string) => input.events.filter((e) => e.kind === kind).reduce((t, e) => t + toCents(e.amount), 0);
  for (const e of input.events) if (e.kind === "NO_SALE") person(e.cashier).noSales += e.count;
  const cashiers = [...people.values()].sort((a, b) => b.salesCents - a.salesCents || a.cashier.localeCompare(b.cashier));

  const tenders = { cash: 0, card: 0, ebt: 0, check: 0, account: 0, gift: 0, points: 0 };
  for (const t of input.tenders) if (t.kind in tenders) tenders[t.kind as keyof typeof tenders] += toCents(t.amount);

  /* One row per level, the dearest first: the level that took the most
     off is the one to look at. Under each, who rang it. */
  const byLevel = new Map<string, SalesReport["levels"][number]>();
  for (const g of input.levels ?? []) {
    if (!g.level) continue;
    let l = byLevel.get(g.level);
    if (!l) byLevel.set(g.level, (l = { name: g.level, sales: 0, cents: 0, underCents: 0, cashiers: [] }));
    l.sales += g.sales;
    l.cents += toCents(g.amount);
    l.underCents += toCents(g.under);
    l.cashiers.push({ cashier: g.cashier || "(nobody)", sales: g.sales, underCents: toCents(g.under) });
  }
  const levels = [...byLevel.values()].sort((a, b) => b.underCents - a.underCents || a.name.localeCompare(b.name));
  for (const l of levels) l.cashiers.sort((a, b) => b.underCents - a.underCents || a.cashier.localeCompare(b.cashier));

  const before = previousRange(input.from, input.to);
  const beforeCents = toCents(input.previous.subtotal);
  return {
    from: input.from,
    to: input.to,
    days: byDay.length,
    inclusive: input.inclusive,
    totals: {
      sales,
      salesCents,
      taxCents: sold.reduce((t, g) => t + toCents(g.tax), 0),
      rangCents: sold.reduce((t, g) => t + toCents(g.total), 0),
      averageCents: sales > 0 ? Math.round(salesCents / sales) : 0,
      units,
      discountCents: sold.reduce((t, g) => t + toCents(g.discount), 0),
      dealCents: sold.reduce((t, g) => t + toCents(g.dealDiscount), 0),
      refunds: cashiers.reduce((n, p) => n + p.refunds, 0),
      refundCents: cashiers.reduce((n, p) => n + p.refundCents, 0),
      voids: voided.reduce((n, g) => n + g.count, 0),
      voidCents: voided.reduce((t, g) => t + toCents(g.total), 0),
      noSales: cashiers.reduce((n, p) => n + p.noSales, 0),
      dropCents: moved("DROP"),
      payOutCents: moved("PAY_OUT"),
      payInCents: moved("PAY_IN"),
    },
    previous: {
      ...before,
      sales: input.previous.count,
      salesCents: beforeCents,
      // Against nothing there is no percentage; "up 100%" from zero is
      // a number that means nothing and reads like good news.
      changePct: pctChange(salesCents, beforeCents),
    },
    byDay,
    byHour,
    departments,
    items,
    cashiers,
    tenders,
    levels,
  };
}

/** One figure in two stretches of days. `money` says whether it is cents
    or a count; `changePct` is null when there is nothing to measure from. */
export interface ComparedRow {
  label: string;
  now: number;
  then: number;
  money: boolean;
  changePct: number | null;
}

/**
 * Two reports side by side: this month against last, this December
 * against the one before.
 *
 * Only what both reports carry **whole** is compared — the totals and the
 * departments. The items are each report's own best sellers, so one that
 * sold in both but made only one list would read as having sold nothing in
 * the other; a wrong nought is worse than no column.
 *
 * A department is the same department by its code and name. One that sold
 * in only one of the two is still a row, with nothing on the other side.
 */
export function compareReports(now: SalesReport, then: SalesReport): { totals: ComparedRow[]; departments: ComparedRow[] } {
  const row = (label: string, a: number, b: number, money: boolean): ComparedRow => ({ label, now: a, then: b, money, changePct: pctChange(a, b) });
  const totals = [
    row(now.inclusive ? "Sales" : "Sales before tax", now.totals.salesCents, then.totals.salesCents, true),
    row("Customers", now.totals.sales, then.totals.sales, false),
    row("Average sale", now.totals.averageCents, then.totals.averageCents, true),
    row("Items sold", now.totals.units, then.totals.units, false),
    row("Deals and discounts", now.totals.dealCents + now.totals.discountCents, then.totals.dealCents + then.totals.discountCents, true),
    row("Returns", now.totals.refundCents, then.totals.refundCents, true),
  ];
  const key = (d: { name: string; code: string }) => `${d.code}\u0000${d.name}`;
  const depts = new Map<string, { label: string; now: number; then: number }>();
  for (const d of now.departments) depts.set(key(d), { label: d.name, now: d.cents, then: 0 });
  for (const d of then.departments) {
    const have = depts.get(key(d));
    if (have) have.then += d.cents;
    else depts.set(key(d), { label: d.name, now: 0, then: d.cents });
  }
  const departments = [...depts.values()]
    .sort((a, b) => b.now - a.now || b.then - a.then || a.label.localeCompare(b.label))
    .map((d) => row(d.label, d.now, d.then, true));
  return { totals, departments };
}
