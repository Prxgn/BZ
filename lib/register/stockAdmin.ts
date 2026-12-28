import { prisma } from "@/lib/prisma";
import { toCents } from "./cart";
import { MAX_STOCK_ITEMS, STOCK_HISTORY, lowAtOf, onHand, qtyOf, reasonOf, sortStock, stockItemProblem, type StockEntry, type StockRow } from "./stock";

/* ---------------------------------------------------------
   Stock on hand, the owner's half: saying which items the store keeps
   count of, counting them, putting deliveries away and writing stock
   off.

   Every function here takes the store first and proves that each id it
   was handed is that store's. A count hangs off its item by a plain
   foreign key, and Postgres would happily file one store's count
   against another store's cigarettes.

   Nothing here is written when something sells. What is on the shelf is
   worked out, every time it is asked for, from the last count and what
   has happened since (`lib/register/stock.ts` has the sum) — so the sale
   itself is untouched, and a voided sale's items are back on the shelf
   the moment it is voided.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

/** A charge made under Tag-alongs: the same code tagAdmin gives one. */
const TAG_CODE = "TAG-";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type Sum = { itemId: string; n: number };

/**
 * What has happened to each counted item since its own count.
 *
 * Each item was counted at a different moment, so "since" is a different
 * time for every row: the database joins each item's lines to that
 * item's own count rather than this code fetching every line to compare.
 * Both questions start from this store's counts and name the store on
 * every table they touch.
 */
async function sinceCount(storeId: string): Promise<{ moved: Map<string, number>; sold: Map<string, number> }> {
  const [moves, sales] = await Promise.all([
    prisma.$queryRaw<Sum[]>`
      SELECT m."itemId" AS "itemId", COALESCE(SUM(CASE WHEN m."kind" = 'IN' THEN m."qty" WHEN m."kind" = 'OUT' THEN -m."qty" ELSE 0 END), 0)::float8 AS "n"
      FROM "StockItem" k
      JOIN "StockMove" m ON m."storeId" = k."storeId" AND m."itemId" = k."itemId"
      WHERE k."storeId" = ${storeId} AND m."createdAt" > k."countedAt"
      GROUP BY m."itemId"`,
    /* A sale that was voided never happened; a return puts its item back.
       A tag-along line is a charge riding on an item, not stock. */
    prisma.$queryRaw<Sum[]>`
      SELECT l."itemId" AS "itemId", COALESCE(SUM(CASE WHEN l."refund" THEN -l."qty" ELSE l."qty" END), 0)::float8 AS "n"
      FROM "StockItem" k
      JOIN "RegisterSaleLine" l ON l."storeId" = k."storeId" AND l."itemId" = k."itemId"
      JOIN "RegisterSale" s ON s."id" = l."saleId" AND s."storeId" = k."storeId"
      WHERE k."storeId" = ${storeId} AND s."status" = 'DONE' AND s."createdAt" > k."countedAt" AND l."tagAlong" = false
      GROUP BY l."itemId"`,
  ]);
  return { moved: new Map(moves.map((r) => [r.itemId, Number(r.n)])), sold: new Map(sales.map((r) => [r.itemId, Number(r.n)])) };
}

/** Every item the store keeps count of, with what is on the shelf now. */
export async function stock(storeId: string): Promise<StockRow[]> {
  const [kept, since, week] = await Promise.all([
    prisma.stockItem.findMany({ where: { storeId }, include: { item: { select: { upc: true, description: true, unitCost: true } } } }),
    sinceCount(storeId),
    prisma.registerSaleLine.groupBy({
      by: ["itemId"],
      where: { storeId, itemId: { not: null }, refund: false, tagAlong: false, sale: { storeId, status: "DONE", createdAt: { gte: new Date(Date.now() - WEEK_MS) } } },
      _sum: { qty: true },
    }),
  ]);
  const soldWeek = new Map(week.map((w) => [w.itemId ?? "", w._sum.qty ?? 0]));
  return sortStock(
    kept.map((k) => ({
      itemId: k.itemId,
      upc: k.item.upc,
      description: k.item.description || k.item.upc,
      have: onHand(k.counted, since.moved.get(k.itemId) ?? 0, since.sold.get(k.itemId) ?? 0),
      counted: k.counted,
      countedAt: k.countedAt.toISOString(),
      lowAt: k.lowAt,
      soldWeek: soldWeek.get(k.itemId) ?? 0,
      costCents: toCents(k.item.unitCost),
    })),
  );
}

/** One counted item's past: its counts, deliveries and write-offs, newest first. */
export async function stockHistory(storeId: string, itemId: string): Promise<{ ok: true; entries: StockEntry[] } | Bad> {
  const kept = itemId ? await prisma.stockItem.findFirst({ where: { storeId, itemId }, select: { id: true } }) : null;
  if (!kept) return bad("That item isn't one this store keeps count of.", 404);
  const rows = await prisma.stockMove.findMany({ where: { storeId, itemId }, orderBy: { createdAt: "desc" }, take: STOCK_HISTORY });
  return {
    ok: true,
    entries: rows.map((r) => ({ kind: r.kind === "IN" || r.kind === "OUT" ? r.kind : "COUNT", qty: r.qty, was: r.was, reason: r.reason, by: r.by, at: r.createdAt.toISOString() })),
  };
}

/**
 * Count an item: say how many are on the shelf right now.
 *
 * The first count is what starts the store keeping count of it. A later
 * one replaces it, and leaves behind what the books said just before —
 * the difference is the shortage, and it is the only place one shows.
 * The item is looked up in this store before anything is written, and
 * the row is written under the store's own compound key.
 */
export async function countStock(storeId: string, by: string, body: Record<string, unknown> | null): Promise<{ ok: true; itemId: string; was: number | null } | Bad> {
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const item = itemId ? await prisma.item.findFirst({ where: { id: itemId, storeId }, include: { department: true } }) : null;
  if (!item) return bad("That item isn't in this store's price book.", 404);
  const qty = qtyOf(body?.qty);
  if (qty === null) return bad("How many are on the shelf? A number, nothing or more.");
  const low = body && "lowAt" in body ? lowAtOf(body.lowAt) : null;
  if (low && !low.ok) return bad("Low at how many? A number, or leave it blank.");

  const have = await prisma.stockItem.findFirst({ where: { storeId, itemId: item.id }, select: { id: true } });
  let was: number | null = null;
  if (have) {
    was = (await stock(storeId)).find((r) => r.itemId === item.id)?.have ?? null;
  } else {
    const carried = await prisma.item.count({ where: { storeId, tagAlongId: item.id } });
    const why = stockItemProblem({ active: item.active, isTag: carried > 0 || item.upc.startsWith(TAG_CODE), negative: Boolean(item.department?.negative) });
    if (why) return bad(why, 409);
    const count = await prisma.stockItem.count({ where: { storeId } });
    if (count >= MAX_STOCK_ITEMS) return bad(`A store keeps count of up to ${MAX_STOCK_ITEMS} items.`, 409);
  }

  const now = new Date();
  const who = by.slice(0, 80);
  await prisma.$transaction([
    prisma.stockItem.upsert({
      where: { storeId_itemId: { storeId, itemId: item.id } },
      create: { storeId, itemId: item.id, counted: qty, countedAt: now, countedBy: who, lowAt: low?.ok ? low.lowAt : null },
      update: { counted: qty, countedAt: now, countedBy: who, ...(low?.ok ? { lowAt: low.lowAt } : {}) },
    }),
    prisma.stockMove.create({ data: { storeId, itemId: item.id, kind: "COUNT", qty, was, by: who, createdAt: now } }),
  ]);
  return { ok: true, itemId: item.id, was };
}

/**
 * Put a delivery away (`in`), or write stock off (`out`).
 *
 * Only for an item the store already keeps count of: without a count
 * there is nothing to add to.
 */
export async function moveStock(storeId: string, by: string, body: Record<string, unknown> | null): Promise<{ ok: true; itemId: string } | Bad> {
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const kind = body?.move === "in" ? "IN" : body?.move === "out" ? "OUT" : null;
  if (!kind) return bad("Coming in, or going out?");
  const kept = itemId ? await prisma.stockItem.findFirst({ where: { storeId, itemId }, select: { itemId: true } }) : null;
  if (!kept) return bad("Count that item first: there is nothing to add to yet.", 404);
  const qty = qtyOf(body?.qty, true);
  if (qty === null) return bad("How many? A number above nothing.");
  await prisma.stockMove.create({ data: { storeId, itemId: kept.itemId, kind, qty, reason: kind === "OUT" ? reasonOf(body?.reason) : "", by: by.slice(0, 80) } });
  return { ok: true, itemId: kept.itemId };
}

/** Say when an item is running low, or (blank) never. */
export async function setStockLow(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; itemId: string } | Bad> {
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const low = lowAtOf(body?.lowAt);
  if (!low.ok) return bad("Low at how many? A number, or leave it blank.");
  const done = await prisma.stockItem.updateMany({ where: { storeId, itemId }, data: { lowAt: low.lowAt } });
  if (done.count === 0) return bad("That item isn't one this store keeps count of.", 404);
  return { ok: true, itemId };
}

/**
 * Stop keeping count of an item. Its past entries are kept: counted
 * again later, it starts from that new count and they are still there to
 * read.
 */
export async function stopStock(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; removed: number } | Bad> {
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  if (!itemId) return bad("Which item?");
  const done = await prisma.stockItem.deleteMany({ where: { storeId, itemId } });
  if (done.count === 0) return bad("That item isn't one this store keeps count of.", 404);
  return { ok: true, removed: done.count };
}
