import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { toCents, toDollars } from "./cart";
import { MAX_BULK, bulkOn, bulkWords, isPriceChange, type BulkChange, type BulkFilter, type BulkItem } from "./bulk";

/* ---------------------------------------------------------
   Bulk changes, the owner's half: finding the items to choose from and
   writing one change to many of them.

   Every query names the store, and the write is given a list of ids it
   then asks the store for again: an id is only this store's once the
   store has said so. What each item becomes is decided by the same pure
   rule the screen previewed with, on what the item is NOW, so a price
   that moved between the preview and the press is changed from where it
   stands and not from where it was seen.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

/** A charge made under Tag-alongs: the same code tagAdmin gives one. */
const TAG_CODE = "TAG-";
const SELECT = { id: true, upc: true, description: true, departmentId: true, retailPrice: true, unitCost: true, quickKey: true, active: true, _count: { select: { carriedBy: true } } } as const;
type Row = Prisma.ItemGetPayload<{ select: typeof SELECT }>;

const shape = (i: Row): BulkItem => ({
  id: i.id, upc: i.upc, description: i.description, departmentId: i.departmentId, priceCents: toCents(i.retailPrice), cost: i.unitCost,
  quickKey: i.quickKey, forSale: i.active, isTag: i.upc.startsWith(TAG_CODE) || i._count.carriedBy > 0,
});

/** The items a change could be made to, and the departments to pick from. */
export async function bulkItems(storeId: string, filter: BulkFilter) {
  const where: Prisma.ItemWhereInput = {
    storeId,
    ...(filter.departmentId === "none" ? { departmentId: null } : filter.departmentId ? { departmentId: filter.departmentId } : {}),
    ...(filter.q ? { OR: [{ description: { contains: filter.q, mode: "insensitive" } }, { upc: { startsWith: filter.q } }] } : {}),
  };
  const [rows, departments] = await Promise.all([
    // One past the most, so "there are more" can be said and not guessed.
    prisma.item.findMany({ where, select: SELECT, orderBy: [{ description: "asc" }, { id: "asc" }], take: MAX_BULK + 1 }),
    prisma.department.findMany({ where: { storeId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { items: rows.slice(0, MAX_BULK).map(shape), more: rows.length > MAX_BULK, departments };
}

export type BulkDone = { ok: true; changed: number; same: number; skipped: number; words: string } | Bad;

/** Make one change to the items named. All of it is written, or none. */
export async function applyBulk(storeId: string, ids: string[], change: BulkChange): Promise<BulkDone> {
  let departmentName = "";
  if (change.kind === "department") {
    // The department has to be this store's own, and one still in use.
    const dept = await prisma.department.findFirst({ where: { id: change.departmentId, storeId, active: true }, select: { name: true } });
    if (!dept) return bad("That department isn't in this store.", 404);
    departmentName = dept.name;
  }
  const rows = await prisma.item.findMany({ where: { storeId, id: { in: ids } }, select: SELECT });
  // An id that is not this store's is not "skipped": the request is wrong.
  if (rows.length !== ids.length) return bad("Some of those items aren't in this store's price book. Look again.", 404);

  const plan = rows.map((r) => ({ item: shape(r), result: bulkOn(shape(r), change) }));
  const doing = plan.filter((p) => p.result.does === "change");
  const counts = { changed: doing.length, same: plan.filter((p) => p.result.does === "same").length, skipped: plan.filter((p) => p.result.does === "skip").length, words: bulkWords(change, departmentName) };
  if (doing.length === 0) return { ok: true, ...counts };
  const changing = doing.map((p) => p.item.id);

  if (isPriceChange(change)) {
    const prices = doing.map((p) => toDollars(p.result.does === "change" ? p.result.cents! : 0));
    const today = new Date().toISOString().slice(0, 10);
    await prisma.$transaction([
      /* One statement for every price, each item given its own: five
         hundred updates one after another is a request that times out
         half way, and the transaction with it. */
      prisma.$executeRaw`
        UPDATE "Item" AS i SET "retailPrice" = v.price, "updatedAt" = now()
        FROM unnest(${changing}::text[], ${prices}::float8[]) AS v(id, price)
        WHERE i.id = v.id AND i."storeId" = ${storeId}`,
      // A dated row an item: "since when has this been $3.99" has an
      // answer, and the shelf labels know which prices moved.
      prisma.priceChange.createMany({
        data: doing.map((p, n) => ({ storeId, itemId: p.item.id, oldPrice: toDollars(p.item.priceCents), newPrice: prices[n], reason: "bulk", effectiveOn: today })),
      }),
    ]);
    return { ok: true, ...counts };
  }

  const data = change.kind === "department" ? { departmentId: change.departmentId } : change.kind === "quickKey" ? { quickKey: change.on } : { active: change.on };
  await prisma.item.updateMany({ where: { storeId, id: { in: changing } }, data });
  return { ok: true, ...counts };
}
