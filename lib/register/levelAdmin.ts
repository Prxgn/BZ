import { prisma } from "@/lib/prisma";
import { toCents, toDollars } from "./cart";
import { MAX_LEVELS, MAX_LEVEL_ITEMS, levelCentsOf, levelItemProblem, levelNameOf } from "./levels";

/* ---------------------------------------------------------
   Price levels, the owner's half: making a second price list
   ("Wholesale", "Staff") and saying what each item costs on it.

   Every function here takes the store first and proves that each id it
   was handed is that store's. A price row hangs off its level and its
   item by plain foreign keys, and Postgres would happily file one
   store's wholesale price against another store's cigarettes.

   A level price leaves no row in PriceChange, on purpose. That table is
   the SHELF price's history, and an invoice's cost change is "waiting"
   for exactly as long as it is its item's newest row there — a level
   price written into it would answer a question nobody answered.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

/** A charge made under Tag-alongs: the same code tagAdmin gives one. */
const TAG_CODE = "TAG-";
/** How many of a level's prices are sent to the screen at once. */
const SHOWN = MAX_LEVEL_ITEMS;

export interface LevelRow {
  id: string;
  name: string;
  clerkOk: boolean;
  active: boolean;
  /** How many items have a price on it. */
  items: number;
}

export interface LevelPriceRow {
  itemId: string;
  upc: string;
  description: string;
  /** The shelf price, to read the level's against. */
  unitCents: number;
  levelCents: number;
}

/** Every level the store has made, in use or not. */
export async function levels(storeId: string): Promise<LevelRow[]> {
  const [rows, counts] = await Promise.all([
    prisma.priceLevel.findMany({ where: { storeId }, orderBy: { createdAt: "asc" } }),
    prisma.itemLevelPrice.groupBy({ by: ["levelId"], where: { storeId }, _count: { _all: true } }),
  ]);
  const n = new Map(counts.map((c) => [c.levelId, c._count._all]));
  return rows.map((r) => ({ id: r.id, name: r.name, clerkOk: r.clerkOk, active: r.active, items: n.get(r.id) ?? 0 }));
}

/**
 * Make a level, or change one's name or who may use it.
 *
 * `clerkOk` is the whole of the permission: off, a sale on this level
 * takes an owner's login or the manager PIN (saveSale decides); on, a
 * cashier rings it alone. It starts off.
 */
export async function saveLevel(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const name = levelNameOf(body?.name);
  if (!name) return bad("Give it a name — Wholesale, Staff.");
  const id = typeof body?.id === "string" ? body.id : "";
  const twin = await prisma.priceLevel.findFirst({ where: { storeId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (twin) return bad(`There is already a level called ${name}.`, 409);

  if (id) {
    const done = await prisma.priceLevel.updateMany({ where: { id, storeId }, data: { name, ...(typeof body?.clerkOk === "boolean" ? { clerkOk: body.clerkOk } : {}) } });
    if (done.count === 0) return bad("That level isn't this store's.", 404);
    return { ok: true, id };
  }

  const have = await prisma.priceLevel.count({ where: { storeId } });
  if (have >= MAX_LEVELS) return bad(`A store has up to ${MAX_LEVELS} price levels. Rename one, or reuse one that is switched off.`, 409);
  const made = await prisma.priceLevel.create({ data: { storeId, name, clerkOk: body?.clerkOk === true } });
  return { ok: true, id: made.id };
}

/** Switch a level off (no till can ring on it; its prices are kept) or back on. */
export async function setLevelActive(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" ? body.id : "";
  if (typeof body?.active !== "boolean") return bad("On or off?");
  const done = await prisma.priceLevel.updateMany({ where: { id, storeId }, data: { active: body.active } });
  if (done.count === 0) return bad("That level isn't this store's.", 404);
  return { ok: true, id };
}

/** What a level prices, with each item's shelf price beside it. */
export async function pricesOf(storeId: string, levelId: string): Promise<{ ok: true; level: LevelRow; prices: LevelPriceRow[] } | Bad> {
  const level = (await levels(storeId)).find((l) => l.id === levelId);
  if (!level) return bad("That level isn't this store's.", 404);
  const rows = await prisma.itemLevelPrice.findMany({
    where: { storeId, levelId },
    select: { itemId: true, price: true, item: { select: { upc: true, description: true, retailPrice: true } } },
    take: SHOWN,
  });
  const prices = rows
    .map((r) => ({ itemId: r.itemId, upc: r.item.upc, description: r.item.description || r.item.upc, unitCents: toCents(r.item.retailPrice), levelCents: toCents(r.price) }))
    .sort((a, b) => a.description.localeCompare(b.description));
  return { ok: true, level, prices };
}

/**
 * Say what an item costs on a level.
 *
 * The level and the item are each looked up in this store before
 * anything is written, and the row is written under the store's own
 * compound key, so the same request against another store's ids finds
 * nothing and writes nothing.
 */
export async function setLevelPrice(storeId: string, by: string, body: Record<string, unknown> | null): Promise<{ ok: true; levelId: string } | Bad> {
  const levelId = typeof body?.levelId === "string" ? body.levelId : "";
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const level = levelId ? await prisma.priceLevel.findFirst({ where: { id: levelId, storeId }, select: { id: true } }) : null;
  if (!level) return bad("That level isn't this store's.", 404);
  const item = itemId ? await prisma.item.findFirst({ where: { id: itemId, storeId }, include: { department: true } }) : null;
  if (!item) return bad("That item isn't in this store's price book.", 404);

  const carried = await prisma.item.count({ where: { storeId, tagAlongId: item.id } });
  const why = levelItemProblem({ active: item.active, isTag: carried > 0 || item.upc.startsWith(TAG_CODE), negative: Boolean(item.department?.negative) });
  if (why) return bad(why, 409);

  const cents = levelCentsOf(body?.price);
  if (cents === null) return bad("A price above nothing, in dollars and cents.");

  const have = await prisma.itemLevelPrice.findFirst({ where: { storeId, levelId: level.id, itemId: item.id }, select: { id: true } });
  if (!have) {
    const count = await prisma.itemLevelPrice.count({ where: { storeId, levelId: level.id } });
    if (count >= MAX_LEVEL_ITEMS) return bad(`A level prices up to ${MAX_LEVEL_ITEMS} items.`, 409);
  }
  await prisma.itemLevelPrice.upsert({
    where: { storeId_levelId_itemId: { storeId, levelId: level.id, itemId: item.id } },
    create: { storeId, levelId: level.id, itemId: item.id, price: toDollars(cents), updatedBy: by.slice(0, 80) },
    update: { price: toDollars(cents), updatedBy: by.slice(0, 80), updatedAt: new Date() },
  });
  return { ok: true, levelId: level.id };
}

/** Take an item off a level: it rings at its shelf price there again. */
export async function removeLevelPrice(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; levelId: string; removed: number } | Bad> {
  const levelId = typeof body?.levelId === "string" ? body.levelId : "";
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  if (!levelId || !itemId) return bad("Which item, on which level?");
  const done = await prisma.itemLevelPrice.deleteMany({ where: { storeId, levelId, itemId } });
  if (done.count === 0) return bad("That price isn't on file.", 404);
  return { ok: true, levelId, removed: done.count };
}
