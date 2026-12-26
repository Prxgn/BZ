import { prisma } from "@/lib/prisma";
import { toCents, toDollars } from "./cart";
import { dealProblem, dealTitle, type Deal, type DealKind } from "./deals";

/**
 * The store's deals, kept.
 *
 * Reading them for a till is for anybody on the register. Changing them is
 * the owner's alone, checked at the route (`requireOwner`): a deal is a
 * price, and a clerk who can make "24 for $0.01" has the whole shelf.
 */

type Row = {
  id: string;
  name: string;
  kind: string;
  buyQty: number;
  price: number;
  getQty: number;
  percentOff: number;
  startDate: string;
  endDate: string;
  active: boolean;
  items: { itemId: string }[];
};

function shape(d: Row): Deal & { active: boolean } {
  return {
    id: d.id,
    name: d.name,
    kind: (d.kind === "FREE" ? "FREE" : "PRICE") as DealKind,
    buyQty: d.buyQty,
    priceCents: toCents(d.price),
    getQty: d.getQty,
    percentOff: d.percentOff,
    startDate: d.startDate,
    endDate: d.endDate,
    active: d.active,
    itemIds: d.items.map((i) => i.itemId),
  };
}

/** The deals a till prices with: the ones switched on. Which of them run
    on a given day is decided where the sale is priced (applyDeals), by
    the sale's own day. Oldest first, so the order never shifts. */
export async function dealsFor(storeId: string): Promise<Deal[]> {
  const rows = await prisma.deal.findMany({
    where: { storeId, active: true },
    include: { items: { select: { itemId: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(shape);
}

/** Every deal, on or off, with what it is on, for the owner's list. */
export async function listDeals(storeId: string) {
  const rows = await prisma.deal.findMany({
    where: { storeId },
    include: { items: { select: { itemId: true, item: { select: { description: true, upc: true, retailPrice: true } } } } },
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
  });
  return rows.map((d) => ({
    ...shape(d),
    items: d.items
      .map((i) => ({ id: i.itemId, description: i.item.description, upc: i.item.upc, unitCents: toCents(i.item.retailPrice) }))
      .sort((a, b) => a.description.localeCompare(b.description)),
  }));
}

export type DealResult = { ok: true; id: string } | { ok: false; status: number; error: string };
const bad = (error: string, status = 400): DealResult => ({ ok: false, status, error });

/** Whether two deals can ever run on the same day. */
function overlap(a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }): boolean {
  if (a.endDate && b.startDate && a.endDate < b.startDate) return false;
  if (b.endDate && a.startDate && b.endDate < a.startDate) return false;
  return true;
}

/**
 * An item already on another deal that would run at the same time.
 *
 * One thing, one deal. Two running deals on the same can of soda would
 * make its price depend on which was created first, and no shelf tag says
 * that. Refused when the deal is saved or switched on, naming the other
 * deal, rather than settled quietly at the till.
 */
async function clash(storeId: string, selfId: string | null, itemIds: string[], dates: { startDate: string; endDate: string }): Promise<string | null> {
  if (itemIds.length === 0) return null;
  const others = await prisma.deal.findMany({
    where: { storeId, active: true, ...(selfId ? { id: { not: selfId } } : {}), items: { some: { itemId: { in: itemIds } } } },
    include: { items: { where: { itemId: { in: itemIds } }, select: { itemId: true, item: { select: { description: true } } }, take: 1 } },
  });
  for (const o of others) {
    if (!overlap(o, dates)) continue;
    const what = o.items[0]?.item.description || "An item";
    return `${what} is already on "${dealTitle(shape({ ...o, items: [] }))}". Take it off that deal, or switch that deal off, first.`;
  }
  return null;
}

/** Add a deal, or change one. */
export async function saveDeal(storeId: string, body: Record<string, unknown> | null): Promise<DealResult> {
  const id = typeof body?.id === "string" && body.id ? body.id : null;
  // An id from the request names one of this store's deals or nothing.
  const existing = id ? await prisma.deal.findFirst({ where: { id, storeId } }) : null;
  if (id && !existing) return bad("That deal isn't this store's.", 404);

  const itemIds = [...new Set(Array.isArray(body?.itemIds) ? (body.itemIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0) : [])];
  const draft = {
    kind: (body?.kind === "FREE" ? "FREE" : "PRICE") as DealKind,
    buyQty: Number(body?.buyQty),
    priceCents: Math.round(Number(body?.priceCents ?? 0)),
    getQty: Number(body?.getQty ?? 1),
    percentOff: Number(body?.percentOff ?? 100),
    startDate: typeof body?.startDate === "string" ? body.startDate : "",
    endDate: typeof body?.endDate === "string" ? body.endDate : "",
    itemIds,
  };
  const why = dealProblem(draft);
  if (why) return bad(why);

  // Every item named has to be in this store's own price book.
  const mine = await prisma.item.count({ where: { storeId, id: { in: itemIds } } });
  if (mine !== itemIds.length) return bad("Something on that deal isn't in this store's price book.", 404);

  const active = typeof body?.active === "boolean" ? body.active : existing?.active ?? true;
  if (active) {
    const taken = await clash(storeId, id, itemIds, draft);
    if (taken) return bad(taken, 409);
  }

  const data = {
    name: typeof body?.name === "string" ? body.name.trim().slice(0, 40) : "",
    kind: draft.kind,
    buyQty: draft.buyQty,
    // Each kind keeps only its own figures, so a deal changed from one
    // kind to the other does not carry the old one's numbers along.
    price: draft.kind === "PRICE" ? toDollars(draft.priceCents) : 0,
    getQty: draft.kind === "FREE" ? draft.getQty : 1,
    percentOff: draft.kind === "FREE" ? draft.percentOff : 100,
    startDate: draft.startDate,
    endDate: draft.endDate,
    active,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const deal = existing ? await tx.deal.update({ where: { id: existing.id }, data }) : await tx.deal.create({ data: { ...data, storeId } });
    await tx.dealItem.deleteMany({ where: { storeId, dealId: deal.id } });
    await tx.dealItem.createMany({ data: itemIds.map((itemId) => ({ storeId, dealId: deal.id, itemId })) });
    return deal;
  });
  return { ok: true, id: saved.id };
}

/** Switch a deal on or off. Off is how a deal ends: it is kept, so it can
    run again, and so a receipt that names it still means something. */
export async function switchDeal(storeId: string, id: string, active: boolean): Promise<DealResult> {
  const deal = await prisma.deal.findFirst({ where: { id, storeId }, include: { items: { select: { itemId: true } } } });
  if (!deal) return bad("That deal isn't this store's.", 404);
  if (active) {
    const taken = await clash(storeId, deal.id, deal.items.map((i) => i.itemId), deal);
    if (taken) return bad(taken, 409);
  }
  await prisma.deal.updateMany({ where: { id: deal.id, storeId }, data: { active } });
  return { ok: true, id: deal.id };
}

/** Remove a deal for good. Sales already rung keep what it took off and
    its name; only the deal itself goes. */
export async function removeDeal(storeId: string, id: string): Promise<boolean> {
  const gone = await prisma.deal.deleteMany({ where: { id, storeId } });
  return gone.count > 0;
}

