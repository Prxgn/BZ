import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { gtin } from "@/lib/pricebook/upc";
import { CHARGE_CODE } from "@/lib/pricebook/book";

/**
 * Finding one line in a price book of several thousand.
 *
 * The table could already be scrolled, which is fine for twenty items and
 * useless for three thousand. The questions an owner actually has are
 * narrow and specific — what is selling under cost, what has not been
 * repriced since the summer, what is in the cigarette department over ten
 * pounds — and each of those is one query away if the screen will take it.
 *
 * Margin is worked out rather than stored, so it is filtered after the
 * database has done the rest. A price book is thousands of rows, not
 * millions, and the alternative is a computed column that can disagree
 * with the two numbers it comes from.
 */

const MAX_ROWS = 1000;

function num(v: string | null): number | null {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const q = new URL(request.url).searchParams;
  const name = (q.get("name") ?? "").trim();
  const upc = (q.get("upc") ?? "").trim();
  const departmentId = (q.get("departmentId") ?? "").trim();
  // Taxed or not — the only distinction a store is asked to make.
  const taxed = (q.get("taxed") ?? "").trim();
  const active = q.get("active");

  const where: Record<string, unknown> = { storeId: session.storeId };
  if (name) where.description = { contains: name, mode: "insensitive" };
  if (departmentId) where.departmentId = departmentId;
  if (active === "yes") where.active = true;
  if (active === "no") where.active = false;
  /* The tiles above the book count goods, not the charges that ring with
     them, so the list a tile opens has to leave those out or it shows one
     more row than the tile said. */
  if (q.get("charges") === "no") where.NOT = { upc: { startsWith: CHARGE_CODE } };

  /* "UPC starts with" is how somebody searches from a printed label, but
     the same product is stored in several renderings — so a search for
     the twelve-digit form has to find the thirteen-digit row too. A
     complete barcode is matched on its canonical form; a partial one is
     still a prefix, because half a barcode has no canonical form. */
  const whole = upc && gtin(upc) && upc.replace(/\D/g, "").length >= 11;
  if (upc && !whole) where.upc = { startsWith: upc.replace(/\D/g, "") };

  /* A tax rate is a property of the department, not the item, so that
     filter reaches through the relation rather than duplicating it. */
  if (taxed === "yes" || taxed === "no") where.department = { is: { taxable: taxed === "yes" } };

  let rows = await prisma.item.findMany({
    where,
    select: {
      id: true,
      upc: true,
      description: true,
      unitCost: true,
      retailPrice: true,
      packSize: true,
      taxable: true,
      active: true,
      updatedAt: true,
      departmentId: true,
      department: { select: { name: true, taxClass: true } },
    },
    take: MAX_ROWS,
  });

  if (whole) {
    const key = gtin(upc);
    rows = rows.filter((r) => gtin(r.upc) === key);
  }

  const cmp = (op: string | null, value: number | null, actual: number) => {
    if (value === null) return true;
    return op === "lt" ? actual < value : actual > value;
  };

  const priceV = num(q.get("price"));
  const costV = num(q.get("cost"));
  const marginV = num(q.get("margin"));
  const staleDays = num(q.get("staleDays"));
  const staleBefore = staleDays === null ? null : Date.now() - staleDays * 86_400_000;

  const withMargin = rows
    .map((r) => ({
      ...r,
      updatedAt: r.updatedAt.toISOString(),
      // The figure the screen shows, worked out the one way, so the
      // filter and the column can never disagree.
      margin: r.retailPrice > 0 ? ((r.retailPrice - r.unitCost) / r.retailPrice) * 100 : 0,
      belowCost: r.retailPrice > 0 && r.retailPrice < r.unitCost,
    }))
    .filter((r) => cmp(q.get("priceOp"), priceV, r.retailPrice))
    .filter((r) => cmp(q.get("costOp"), costV, r.unitCost))
    .filter((r) => cmp(q.get("marginOp"), marginV, r.margin))
    /* "Not touched in N days" is the question behind this one — the ones
       nobody has looked at — so it is older than, not newer than. */
    .filter((r) => (staleBefore === null ? true : Date.parse(r.updatedAt) < staleBefore));

  const KEYS = {
    description: (r: (typeof withMargin)[number]) => r.description.toLowerCase(),
    upc: (r: (typeof withMargin)[number]) => r.upc,
    retailPrice: (r: (typeof withMargin)[number]) => r.retailPrice,
    unitCost: (r: (typeof withMargin)[number]) => r.unitCost,
    margin: (r: (typeof withMargin)[number]) => r.margin,
    updatedAt: (r: (typeof withMargin)[number]) => r.updatedAt,
  } as const;
  type SortKey = keyof typeof KEYS;
  const sortKey = (q.get("sort") ?? "description") as SortKey;
  const thenKey = (q.get("then") ?? "") as SortKey | "";
  const pick = (k: SortKey) => KEYS[k] ?? KEYS.description;

  withMargin.sort((a, b) => {
    const f = pick(sortKey);
    const av = f(a);
    const bv = f(b);
    if (av !== bv) return av < bv ? -1 : 1;
    if (!thenKey || !KEYS[thenKey]) return 0;
    const g = pick(thenKey);
    const a2 = g(a);
    const b2 = g(b);
    return a2 === b2 ? 0 : a2 < b2 ? -1 : 1;
  });

  const limit = Math.min(Math.max(1, Math.round(num(q.get("limit")) ?? 300)), MAX_ROWS);
  return NextResponse.json({
    rows: withMargin.slice(0, limit),
    found: withMargin.length,
    capped: rows.length >= MAX_ROWS,
  });
}
