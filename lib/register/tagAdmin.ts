import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { asTaxClass } from "@/lib/tax/rates";
import { toCents, toDollars } from "./cart";
import { feeProblem, linkProblem, tagCentsOf, tagName, type TagCandidate } from "./tagalong";
import { minAgeFor } from "./server";

/* ---------------------------------------------------------
   Tag-alongs, the owner's half: making a charge (a bottle deposit, a
   bag fee) and saying which items carry it.

   A charge is an ordinary item in the price book, so it has a price, a
   department and a tax class like anything else and shows up in the
   reports under its own name. What is new is only the link from an item
   to its charge. Every function here takes the store first and proves
   that each id it was handed is that store's: the link is a plain
   foreign key, and Postgres would happily point one store's cola at
   another store's deposit.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

/** How a charge made here is told from a product: it has no barcode, so it is given a code no scanner reads. */
export const TAG_CODE = "TAG-";
/** The most items one request may be asked to tag. A whole department goes by its department instead. */
export const MAX_LINK_ITEMS = 500;
/** How many of a charge's items are sent to the screen at once. */
const SHOWN = 300;

export interface ChargeRow {
  id: string;
  description: string;
  unitCents: number;
  departmentId: string | null;
  department: string;
  taxClass: string;
  active: boolean;
  /** How many items ring it. */
  carriers: number;
}

/** Every charge the store has: made here, or carried by something. */
export async function charges(storeId: string): Promise<ChargeRow[]> {
  const counts = await prisma.item.groupBy({ by: ["tagAlongId"], where: { storeId, tagAlongId: { not: null } }, _count: { _all: true } });
  const carried = new Map(counts.flatMap((c) => (c.tagAlongId ? [[c.tagAlongId, c._count._all] as const] : [])));
  const rows = await prisma.item.findMany({
    where: { storeId, OR: [{ upc: { startsWith: TAG_CODE } }, { id: { in: [...carried.keys()] } }] },
    include: { department: true },
    orderBy: { description: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    description: r.description || r.upc,
    unitCents: toCents(r.retailPrice),
    departmentId: r.departmentId,
    department: r.department?.name ?? "",
    taxClass: (r.department ? asTaxClass(r.department.taxClass) : null) ?? (r.taxable ? "STANDARD" : "EXEMPT"),
    active: r.active,
    carriers: carried.get(r.id) ?? 0,
  }));
}

/** An item as the rules in tagalong.ts ask about it. Null if it is not this store's. */
async function candidate(storeId: string, id: string): Promise<(TagCandidate & { description: string }) | null> {
  const item = id ? await prisma.item.findFirst({ where: { id, storeId }, include: { department: true } }) : null;
  if (!item) return null;
  const carriers = await prisma.item.count({ where: { storeId, tagAlongId: item.id } });
  return {
    id: item.id,
    description: item.description || item.upc,
    active: item.active,
    unitCents: toCents(item.retailPrice),
    hasTag: item.tagAlongId !== null,
    isTag: carriers > 0,
    negative: Boolean(item.department?.negative),
    minAge: item.department ? minAgeFor(item.department.name) : 0,
  };
}

/**
 * Make a charge, or change one's name or price.
 *
 * A new one is an item with a code of its own and the first row of its
 * price history, like anything else added to the price book. Its
 * department has to be this store's, in use, and an ordinary one: a
 * deposit filed under Lottery Paidout would come OFF every sale.
 */
export async function saveCharge(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" ? body.id : "";
  const name = tagName(body?.name);
  const cents = tagCentsOf(body?.price);
  if (!name) return bad("Give it a name, the way it should print on a receipt.");
  if (cents === null) return bad("How much is it? Up to $100.00.");
  const today = new Date().toISOString().slice(0, 10);

  if (id) {
    const item = await prisma.item.findFirst({ where: { id, storeId } });
    if (!item) return bad("That charge isn't this store's.", 404);
    const newPrice = toDollars(cents);
    const moved = Math.abs(newPrice - item.retailPrice) > 0.001;
    await prisma.$transaction([
      prisma.item.updateMany({ where: { id, storeId }, data: { description: name, retailPrice: newPrice } }),
      // The same dated row any price change leaves: "since when is the deposit 10¢".
      ...(moved ? [prisma.priceChange.create({ data: { storeId, itemId: id, oldPrice: item.retailPrice, newPrice, reason: "register", effectiveOn: today } })] : []),
    ]);
    return { ok: true, id };
  }

  const departmentId = typeof body?.departmentId === "string" ? body.departmentId : "";
  const dept = departmentId ? await prisma.department.findFirst({ where: { id: departmentId, storeId, active: true } }) : null;
  if (!dept) return bad("Pick the department it is filed under.", 404);
  if (dept.negative) return bad("A tag-along has to be a charge, not money going out. Pick another department.");
  if (minAgeFor(dept.name) > 0) return bad("A tag-along can't be filed under something that needs ID.");
  const twin = await prisma.item.findFirst({ where: { storeId, upc: { startsWith: TAG_CODE }, description: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (twin) return bad("There is already a charge by that name.", 409);

  const made = await prisma.$transaction(async (tx) => {
    const item = await tx.item.create({
      data: { storeId, upc: `${TAG_CODE}${randomBytes(5).toString("hex").toUpperCase()}`, description: name, departmentId: dept.id, retailPrice: toDollars(cents) },
      select: { id: true },
    });
    await tx.priceChange.create({ data: { storeId, itemId: item.id, oldPrice: null, newPrice: toDollars(cents), reason: "register", effectiveOn: today } });
    return item;
  });
  return { ok: true, id: made.id };
}

export interface CarrierRow {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
}

/** The items that ring this charge. */
export async function carriersOf(storeId: string, chargeId: string): Promise<{ ok: true; charge: ChargeRow; items: CarrierRow[]; more: number } | Bad> {
  const charge = (await charges(storeId)).find((c) => c.id === chargeId);
  if (!charge) return bad("That charge isn't this store's.", 404);
  const rows = await prisma.item.findMany({
    where: { storeId, tagAlongId: chargeId },
    select: { id: true, upc: true, description: true, retailPrice: true },
    orderBy: { description: "asc" },
    take: SHOWN,
  });
  return { ok: true, charge, items: rows.map((r) => ({ id: r.id, upc: r.upc, description: r.description || r.upc, unitCents: toCents(r.retailPrice) })), more: Math.max(0, charge.carriers - rows.length) };
}

/**
 * Put a charge on items: the ones named, or everything in a department.
 *
 * Returns how many now carry it and how many were left alone, with why,
 * rather than refusing the lot because one of two hundred could not.
 * Left alone: an item that is a charge itself (no chains), and the
 * charge. An item that carried a different charge now carries this one —
 * it can only ring one, and the owner just said which.
 */
export async function linkItems(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; linked: number; skipped: number } | Bad> {
  const chargeId = typeof body?.chargeId === "string" ? body.chargeId : "";
  const charge = await candidate(storeId, chargeId);
  if (!charge) return bad("That charge isn't this store's.", 404);
  const why = feeProblem(charge);
  if (why) return bad(why, 409);

  const departmentId = typeof body?.departmentId === "string" ? body.departmentId : "";
  const ids = Array.isArray(body?.itemIds) ? [...new Set((body.itemIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0))] : [];
  if (!departmentId && ids.length === 0) return bad("Pick what it goes on.");
  if (ids.length > MAX_LINK_ITEMS) return bad(`That is more than ${MAX_LINK_ITEMS} items at once. Add them by department instead.`);
  if (departmentId) {
    const dept = await prisma.department.findFirst({ where: { id: departmentId, storeId }, select: { id: true } });
    if (!dept) return bad("That department isn't this store's.", 404);
  }

  // Which of the store's items are charges themselves: they carry nothing.
  const taken = await prisma.item.findMany({ where: { storeId, tagAlongId: { not: null } }, select: { tagAlongId: true }, distinct: ["tagAlongId"] });
  const chargeIds = new Set(taken.flatMap((t) => (t.tagAlongId ? [t.tagAlongId] : [])));
  chargeIds.add(charge.id);

  const wanted = await prisma.item.findMany({
    where: { storeId, active: true, ...(departmentId ? { departmentId } : { id: { in: ids } }) },
    select: { id: true, upc: true },
  });
  const can = wanted.filter((i) => linkProblem({ id: i.id, isTag: chargeIds.has(i.id) || i.upc.startsWith(TAG_CODE) }, charge) === null).map((i) => i.id);
  const asked = departmentId ? wanted.length : ids.length;
  if (can.length === 0) return { ok: true, linked: 0, skipped: asked };
  // Named by store again on the write: the ids came from the request.
  const done = await prisma.item.updateMany({ where: { storeId, id: { in: can } }, data: { tagAlongId: charge.id } });
  return { ok: true, linked: done.count, skipped: Math.max(0, asked - done.count) };
}

/** Take a charge off items: the ones named, or everything that carries it. */
export async function unlinkItems(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; unlinked: number } | Bad> {
  const chargeId = typeof body?.chargeId === "string" ? body.chargeId : "";
  if (!chargeId) return bad("Which charge?");
  const ids = Array.isArray(body?.itemIds) ? [...new Set((body.itemIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0))] : [];
  if (body?.all !== true && ids.length === 0) return bad("Pick what it comes off.");
  if (ids.length > MAX_LINK_ITEMS) return bad(`That is more than ${MAX_LINK_ITEMS} items at once.`);
  // Only where it is this charge, in this store: an id from another
  // store, or an item carrying a different charge, matches nothing.
  const done = await prisma.item.updateMany({
    where: { storeId, tagAlongId: chargeId, ...(body?.all === true ? {} : { id: { in: ids } }) },
    data: { tagAlongId: null },
  });
  return { ok: true, unlinked: done.count };
}

/**
 * Switch a charge off or back on. Off, it rings with nothing (the links
 * stay, so switching it back on is one tap, not two hundred).
 */
export async function setChargeActive(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" ? body.id : "";
  if (typeof body?.active !== "boolean") return bad("On or off?");
  const done = await prisma.item.updateMany({ where: { id, storeId }, data: { active: body.active } });
  if (done.count === 0) return bad("That charge isn't this store's.", 404);
  return { ok: true, id };
}
