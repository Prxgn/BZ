import { prisma } from "@/lib/prisma";
import { previousRange, shapeReport, type SalesReport } from "./reportShape";

/**
 * The register's sales report: the questions asked of the database.
 *
 * Every one is a GROUP BY, so what comes back is a handful of rows however
 * busy the store was — a quarter of a busy till is tens of thousands of
 * sales, and fetching them to add up here would be megabytes over the wire
 * for a page of totals. Every one names the store. The answers are shaped
 * by lib/register/reportShape, which touches no database.
 *
 * Owner only, at the route.
 */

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

export async function salesReport(storeId: string, from: string, to: string, tz: string): Promise<SalesReport> {
  const days = { gte: from, lte: to };
  /** A line or a tender of a finished sale in the range. The sale is
      named by store as well as the row itself. */
  const ofSale = { storeId, sale: { storeId, date: days, status: "DONE" } };
  const before = previousRange(from, to);
  const sums = { subtotal: true, tax: true, total: true, discount: true, dealDiscount: true } as const;

  const [store, byDay, byCashier, hours, departments, deptNames, items, refundsByCashier, tenders, events, previous] = await Promise.all([
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { taxIncludedInSales: true } }),
    prisma.registerSale.groupBy({ by: ["date", "status"], where: { storeId, date: days }, _count: { _all: true }, _sum: sums }),
    prisma.registerSale.groupBy({ by: ["cashier", "status"], where: { storeId, date: days }, _count: { _all: true }, _sum: sums }),
    prisma.$queryRaw<{ hour: number; count: number; subtotal: number }[]>`
      SELECT EXTRACT(HOUR FROM (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}))::int AS hour,
             COUNT(*)::int AS count,
             COALESCE(SUM("subtotal"), 0)::float8 AS subtotal
      FROM "RegisterSale"
      WHERE "storeId" = ${storeId} AND "date" >= ${from} AND "date" <= ${to} AND "status" = 'DONE'
      GROUP BY 1`,
    prisma.registerSaleLine.groupBy({ by: ["departmentId"], where: ofSale, _sum: { amount: true } }),
    prisma.department.findMany({ where: { storeId }, select: { id: true, name: true, code: true } }),
    prisma.registerSaleLine.groupBy({
      by: ["itemId", "description", "refund"],
      where: ofSale,
      _sum: { qty: true, amount: true },
      orderBy: { _sum: { amount: "desc" } },
      // A ceiling, not a page: more distinct things than this in one
      // report is a price book, and the top fifty are in the first few.
      take: 5000,
    }),
    prisma.$queryRaw<{ cashier: string; sales: number; amount: number }[]>`
      SELECT s."cashier" AS cashier,
             COUNT(DISTINCT s."id")::int AS sales,
             COALESCE(SUM(ABS(l."amount")), 0)::float8 AS amount
      FROM "RegisterSaleLine" l
      JOIN "RegisterSale" s ON s."id" = l."saleId"
      WHERE s."storeId" = ${storeId} AND l."storeId" = ${storeId}
        AND s."date" >= ${from} AND s."date" <= ${to} AND s."status" = 'DONE' AND l."refund" = true
      GROUP BY s."cashier"`,
    prisma.registerTender.groupBy({ by: ["kind"], where: ofSale, _sum: { amount: true } }),
    prisma.registerEvent.groupBy({ by: ["cashier", "kind"], where: { storeId, date: days }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.registerSale.aggregate({ where: { storeId, date: { gte: before.from, lte: before.to }, status: "DONE" }, _count: { _all: true }, _sum: { subtotal: true } }),
  ]);

  const group = (g: { status: string; _count: { _all: number }; _sum: { subtotal: number | null; tax: number | null; total: number | null; discount: number | null; dealDiscount: number | null } }) => ({
    status: g.status,
    count: g._count._all,
    subtotal: g._sum.subtotal ?? 0,
    tax: g._sum.tax ?? 0,
    total: g._sum.total ?? 0,
    discount: g._sum.discount ?? 0,
    dealDiscount: g._sum.dealDiscount ?? 0,
  });

  return shapeReport({
    from,
    to,
    inclusive: store.taxIncludedInSales,
    days: byDay.map((g) => ({ date: g.date, ...group(g) })),
    cashiers: byCashier.map((g) => ({ cashier: g.cashier, ...group(g) })),
    hours,
    departments: departments.map((d) => ({ departmentId: d.departmentId, amount: d._sum.amount ?? 0 })),
    deptNames,
    items: items.map((i) => ({ itemId: i.itemId, description: i.description, refund: i.refund, qty: i._sum.qty ?? 0, amount: i._sum.amount ?? 0 })),
    refundsByCashier,
    tenders: tenders.map((t) => ({ kind: t.kind, amount: t._sum.amount ?? 0 })),
    events: events.map((e) => ({ cashier: e.cashier, kind: e.kind, count: e._count._all, amount: e._sum.amount ?? 0 })),
    previous: { count: previous._count._all, subtotal: previous._sum.subtotal ?? 0 },
  });
}
