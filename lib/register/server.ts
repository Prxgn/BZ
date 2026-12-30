import { prisma } from "@/lib/prisma";
import { resolveRates, taxStateOr, asTaxClass } from "@/lib/tax/rates";
import { orderDepartments } from "@/lib/modules/departments";
import { catalogFor, catalogMinAge } from "@/lib/modules/departmentCatalog";
import { gtin, upcVariants } from "@/lib/pricebook/upc";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { approval } from "./approve";
import { signInProblem } from "./personAdmin";
import { BILLS, COINS, countValue } from "@/lib/modules/daySheet";
import {
  cartTotals,
  changeCents,
  expectedDrawerCents,
  grossCents,
  lineCents,
  lineDealCents,
  lineDiscountCents,
  needsManager,
  settle,
  taxWasWaived,
  taxedAs,
  tenderProblem,
  waivesTax,
  toCents,
  toDollars,
  type CartLine,
  type TaxClass,
  type Tender,
  type TenderKind,
} from "./cart";
import { applyDeals } from "./deals";
import { NO_TAGS, withTagAlongs, type TagLinks } from "./tagalong";
import { atLevel, levelTakesManager, onLevel, type PriceLevel } from "./levels";
import { chargeProblem, type PayKind } from "./accounts";
import { owedCentsOf, paymentsTaken } from "./accountBooks";
import { cardCode, cardTail, redeemProblem, type LoadKind } from "./giftcards";
import { giftBalanceOf, giftLoadsTaken } from "./giftBooks";
import { deptEarns, earnedPoints, eligibleCents, phoneOf, phoneTail, pointsFor, spendProblem, type Plan } from "./loyalty";
import { planFor, pointsOf } from "./loyaltyBooks";
import { dealsFor } from "./dealAdmin";

/**
 * The register's server half.
 *
 * One module, so that a sale is priced in one place. The screen shows a
 * running total as lines are rung, and it uses the same arithmetic
 * (lib/register/cart) — but what is STORED is worked out here, from the
 * store's own departments and rates, never taken from the browser. A
 * register that trusts the till's idea of the tax is a register whose tax
 * can be edited with the developer tools.
 *
 * What the browser is trusted for: which things were rung, how many, at
 * what price each, and how much was taken off — because an open-price key
 * and a discount are the cashier's to give. Everything derived from those
 * is recomputed, and the two things a cashier may not do alone (a return,
 * a discount past the limit) need a manager here, not on the screen.
 */

const MAX_UNIT_CENTS = 10_000_00; // $10,000 on one line is a typo or a scanner in a price box
const MAX_QTY = 999;
const MAX_LINES = 200;
const MAX_MOVE_CENTS = 100_000_00;
const KINDS: TenderKind[] = ["cash", "card", "ebt", "check", "account", "gift", "points"];
export const EVENT_KINDS = ["NO_SALE", "DROP", "PAY_OUT", "PAY_IN"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface Who {
  userId: string;
  /** The name a receipt prints: the employee signed in to ring, or the login. */
  cashier: string;
  role: "OWNER" | "CLERK";
  /** The login's own name, whoever is ringing on it. */
  login?: string;
  /** The employee signed in to ring with their PIN, if one is. */
  ringing?: { id: string; name: string; manager?: boolean } | null;
}

/** How old a customer has to be to buy from this department, or 0. */
export function minAgeFor(name: string): number {
  return catalogMinAge(name);
}

async function storeRates(storeId: string) {
  const store = await prisma.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { name: true, lotteryState: true, taxState: true, stateRateOverride: true, localRate: true, localFoodRate: true, taxIncludedInSales: true },
  });
  // A store nobody picked a tax state for is taxed where its lottery is,
  // the same rule the close-out uses — or the two would disagree on a day.
  const rates = resolveRates({ ...store, taxState: taxStateOr(store.taxState, store.lotteryState) });
  return { name: store.name, rates: { standard: rates.standard, food: rates.food }, inclusive: store.taxIncludedInSales };
}

type ItemRow = { id: string; upc: string; description: string; retailPrice: number; departmentId: string | null; taxable: boolean; active: boolean; quickKey: boolean };
type DeptRow = { id: string; name: string; taxClass: string; negative: boolean };
const ITEM = { id: true, upc: true, description: true, retailPrice: true, departmentId: true, taxable: true, active: true, quickKey: true } as const;

/** An item as the register rings it. */
function shapeItem(item: ItemRow, dept: DeptRow | null) {
  return {
    id: item.id,
    upc: item.upc,
    description: item.description,
    unitCents: toCents(item.retailPrice),
    departmentId: dept?.id ?? null,
    taxClass: ((dept ? asTaxClass(dept.taxClass) : null) ?? (item.taxable ? "STANDARD" : "EXEMPT")) as TaxClass,
    negative: Boolean(dept?.negative),
    minAge: dept ? minAgeFor(dept.name) : 0,
    quickKey: item.quickKey,
    /* Which tab its button sits under: the department's place on the
       standard list. No tabs to set up — an item marked for the register
       appears where its department already says it belongs. */
    tab: (dept ? catalogFor(dept.name)?.group : null) ?? "Other",
  };
}

/**
 * The store's tag-alongs: which items carry a charge, and what each
 * charge rings as. For the whole store (the till's copy) or for the
 * items on one sale (saveSale's) — one function, so the two cannot
 * disagree about what a deposit is.
 *
 * The charge is asked for by store as well as by id: `tagAlongId` is a
 * plain foreign key, and a row pointing at another store's item must
 * ring nothing rather than that store's price. A charge that has been
 * switched off rings nothing either.
 */
export async function tagLinksFor(storeId: string, itemIds?: string[]): Promise<TagLinks> {
  if (itemIds && itemIds.length === 0) return NO_TAGS;
  const carriers = await prisma.item.findMany({
    where: { storeId, tagAlongId: { not: null }, ...(itemIds ? { id: { in: itemIds } } : {}) },
    select: { id: true, tagAlongId: true },
  });
  if (carriers.length === 0) return NO_TAGS;
  const tagIds = [...new Set(carriers.flatMap((c) => (c.tagAlongId ? [c.tagAlongId] : [])))];
  const charges = await prisma.item.findMany({ where: { storeId, id: { in: tagIds }, active: true }, select: ITEM });
  const deptIds = [...new Set(charges.flatMap((c) => (c.departmentId ? [c.departmentId] : [])))];
  // Every department, in use or not: a sale prices with the same.
  const depts = deptIds.length ? await prisma.department.findMany({ where: { storeId, id: { in: deptIds } } }) : [];
  const deptById = new Map(depts.map((d) => [d.id, d]));
  const links: TagLinks = { of: {}, items: {} };
  for (const c of charges) {
    const shaped = shapeItem(c, c.departmentId ? deptById.get(c.departmentId) ?? null : null);
    links.items[c.id] = { id: shaped.id, upc: shaped.upc, description: shaped.description || "Charge", unitCents: shaped.unitCents, departmentId: shaped.departmentId, taxClass: shaped.taxClass, negative: shaped.negative };
  }
  for (const c of carriers) if (c.tagAlongId && links.items[c.tagAlongId]) links.of[c.id] = c.tagAlongId;
  return links;
}

/**
 * The store's price levels that are in use, each with what its items
 * cost. For the whole store (the till's copy) or for the items on one
 * sale (saveSale's) — one function, so the two cannot disagree about
 * what "Wholesale" is.
 *
 * Both questions name the store. A price row is tied to its level and to
 * its item by plain foreign keys, so it is asked for by store as well:
 * another store's price for the same item id cannot be read here.
 */
export async function levelsFor(storeId: string, itemIds?: string[]): Promise<PriceLevel[]> {
  const levels = await prisma.priceLevel.findMany({ where: { storeId, active: true }, orderBy: { createdAt: "asc" } });
  if (levels.length === 0) return [];
  const rows =
    itemIds && itemIds.length === 0
      ? []
      : await prisma.itemLevelPrice.findMany({
          where: { storeId, levelId: { in: levels.map((l) => l.id) }, ...(itemIds ? { itemId: { in: itemIds } } : {}) },
          select: { levelId: true, itemId: true, price: true },
        });
  const byLevel = new Map<string, Record<string, number>>(levels.map((l) => [l.id, {}]));
  for (const r of rows) {
    const prices = byLevel.get(r.levelId);
    if (prices) prices[r.itemId] = toCents(r.price);
  }
  return levels.map((l) => ({ id: l.id, name: l.name, clerkOk: l.clerkOk, prices: byLevel.get(l.id) ?? {} }));
}

/** The shift this person has open on this store's till, if any. */
export async function currentShift(storeId: string, userId: string) {
  return prisma.registerShift.findFirst({ where: { storeId, userId, closedAt: null }, orderBy: { openedAt: "desc" } });
}

/**
 * Whether what is rung under a department earns points and may be paid
 * for with them. One function for the till's copy (bootFor) and for the
 * sale as it is stored (saveSale), or a till is refused its own total.
 */
export function earnsPoints(d: { name: string; negative: boolean }): boolean {
  return deptEarns({ restricted: minAgeFor(d.name) > 0, negative: d.negative, group: catalogFor(d.name)?.group ?? null });
}

/** Everything the register screen needs to start ringing. */
export async function bootFor(storeId: string, userId: string) {
  const [store, departments, quick, shift, deals, houseAccounts, giftCards, tagAlongs, levels, loyalty] = await Promise.all([
    storeRates(storeId),
    prisma.department.findMany({ where: { storeId, active: true } }),
    prisma.item.findMany({ where: { storeId, active: true, quickKey: true }, select: ITEM, orderBy: { description: "asc" }, take: 240 }),
    currentShift(storeId, userId),
    dealsFor(storeId),
    prisma.houseAccount.count({ where: { storeId, active: true } }),
    prisma.giftCard.count({ where: { storeId } }),
    tagLinksFor(storeId),
    levelsFor(storeId),
    planFor(storeId),
  ]);
  const deptById = new Map(departments.map((d) => [d.id, d]));
  return {
    storeName: store.name,
    rates: store.rates,
    inclusive: store.inclusive,
    departments: orderDepartments(departments).map((d) => ({
      id: d.id,
      name: d.name,
      code: d.code,
      taxClass: (asTaxClass(d.taxClass) ?? "STANDARD") as TaxClass,
      negative: d.negative,
      minAge: minAgeFor(d.name),
      points: earnsPoints(d),
    })),
    quick: quick.map((i) => shapeItem(i, i.departmentId ? deptById.get(i.departmentId) ?? null : null)),
    shift: shift ? { id: shift.id, openingCents: toCents(shift.openingCash), openedAt: shift.openedAt.toISOString() } : null,
    /* So the total moves as things are rung. The till prices with these
       and the server prices again with its own (saveSale); a till holding
       stale ones is told so, not believed. */
    deals,
    /* How many customers have an open account. A store with none never
       sees "On account" among the ways to pay. */
    houseAccounts,
    /* How many gift cards the store has sold. A store that has sold none
       never sees "Gift card" among the ways to pay. */
    giftCards,
    /* Which items carry a charge of their own (a bottle deposit), so the
       total is right as things are rung. Like the deals: the till's copy,
       and the server builds the sale again from its own. */
    tagAlongs,
    /* The store's other price lists, with what each item costs on them.
       The till's copy, again: the server prices a sale on a level from
       its own. A store with none never sees the button. */
    levels,
    /* The store's points plan, where it is switched on. A store without
       one never sees "Customer" on the till. The till's copy, again: a
       sale earns and spends by the plan the server reads then. */
    loyalty: loyalty && loyalty.active ? loyalty : null,
  };
}

/** A barcode, as the price book has it. Null if it does not. */
export async function lookupItem(storeId: string, raw: string) {
  const key = gtin(raw);
  if (!key) return null;
  let item = await prisma.item.findFirst({ where: { storeId, upc: { in: upcVariants(raw) } }, select: ITEM });
  if (!item) {
    // The same barcode written another way: a spreadsheet that ate a
    // leading zero, a UPC-E on a small pack.
    const all = await prisma.item.findMany({ where: { storeId }, select: ITEM });
    item = all.find((i) => gtin(i.upc) === key) ?? null;
  }
  if (!item || !item.active) return null;
  const dept = item.departmentId ? await prisma.department.findFirst({ where: { id: item.departmentId, storeId } }) : null;
  return shapeItem(item, dept);
}

/** Items by part of their name, for the till's search box. */
export async function searchItems(storeId: string, q: string) {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const [items, departments] = await Promise.all([
    prisma.item.findMany({
      where: { storeId, active: true, OR: [{ description: { contains: term, mode: "insensitive" } }, { upc: { startsWith: term } }] },
      select: ITEM,
      orderBy: { description: "asc" },
      take: 24,
    }),
    prisma.department.findMany({ where: { storeId } }),
  ]);
  const deptById = new Map(departments.map((d) => [d.id, d]));
  return items.map((i) => shapeItem(i, i.departmentId ? deptById.get(i.departmentId) ?? null : null));
}

/**
 * Give an item a button on the register, or a new shelf price.
 *
 * Owner only, at the route. A price changed here is the same change the
 * price book makes — the item is updated and a dated row is left behind —
 * because "the till said $3.99" has to be answerable later.
 */
export async function updateItem(storeId: string, itemId: string, change: { quickKey?: boolean; priceCents?: number }) {
  // Scoped to this store: somebody else's item id finds nothing.
  const item = await prisma.item.findFirst({ where: { id: itemId, storeId }, select: ITEM });
  if (!item) return null;
  if (change.priceCents !== undefined) {
    const cents = Math.round(change.priceCents);
    if (!Number.isFinite(cents) || cents < 0 || cents > MAX_UNIT_CENTS) return null;
    const newPrice = toDollars(cents);
    if (Math.abs(newPrice - item.retailPrice) > 0.001) {
      await prisma.$transaction([
        prisma.item.update({ where: { id: item.id }, data: { retailPrice: newPrice } }),
        prisma.priceChange.create({
          data: { storeId, itemId: item.id, oldPrice: item.retailPrice, newPrice, reason: "register", effectiveOn: new Date().toISOString().slice(0, 10) },
        }),
      ]);
    }
  }
  if (typeof change.quickKey === "boolean") {
    await prisma.item.update({ where: { id: item.id }, data: { quickKey: change.quickKey } });
  }
  const fresh = await prisma.item.findFirstOrThrow({ where: { id: item.id, storeId }, select: ITEM });
  const dept = fresh.departmentId ? await prisma.department.findFirst({ where: { id: fresh.departmentId, storeId } }) : null;
  return shapeItem(fresh, dept);
}

export type AddItemResult =
  | { ok: true; item: ReturnType<typeof shapeItem> }
  | { ok: false; status: number; error: string; needsPin?: boolean };

/**
 * Put something the scanner did not know into the price book, from the
 * till, so the next one scans.
 *
 * Without this a new product is rung by hand under its department for
 * weeks, because the person who could add it is never at the counter when
 * it is scanned. But a barcode and a price together are the shelf price
 * from then on — a clerk who could add a carton at a dollar would have
 * made every later scan of it ring a dollar. So it takes an owner's login
 * or the manager PIN, checked here, and it never touches a barcode the
 * price book already has: changing a price is updateItem's, and an
 * owner's.
 */
export async function addItem(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<AddItemResult> {
  const bad = (error: string, status = 400): AddItemResult => ({ ok: false, status, error });
  const code = String(body?.code ?? "").replace(/\s/g, "");
  if (!gtin(code)) return bad("That isn't a barcode.");
  const description = typeof body?.description === "string" ? body.description.trim().slice(0, 80) : "";
  if (!description) return bad("Give it a name, the way it should print on a receipt.");
  const cents = Math.round(Number(body?.priceCents));
  if (!Number.isFinite(cents) || cents <= 0 || cents > MAX_UNIT_CENTS) return bad("Give it a price.");

  // The department has to be this store's own, and one still in use.
  const departmentId = typeof body?.departmentId === "string" ? body.departmentId : "";
  const dept = departmentId ? await prisma.department.findFirst({ where: { id: departmentId, storeId, active: true } }) : null;
  if (!dept) return bad("Pick the department it belongs to.", 404);

  // Already there under any spelling of the barcode, switched off or not.
  const key = gtin(code);
  const mine = await prisma.item.findMany({ where: { storeId }, select: { upc: true, active: true } });
  const there = mine.find((i) => gtin(i.upc) === key);
  if (there) return bad(there.active ? "That barcode is already in the price book." : "That barcode is in the price book but switched off. Switch it back on in the back office.", 409);

  const ok = await approval(storeId, who, body?.pin);
  if (!ok.ok) return { ok: false, status: ok.status, error: `Adding to the price book takes a manager. ${ok.error}`, needsPin: true };

  try {
    const item = await prisma.$transaction(async (tx) => {
      const made = await tx.item.create({
        // Stored as scanned: what somebody reads back should be what the
        // packet says. The canonical form is for matching only.
        data: { storeId, upc: code, description, departmentId: dept.id, retailPrice: toDollars(cents) },
        select: ITEM,
      });
      // The first price is a price change too: "since when has this been
      // $3.99, and who said so" starts here.
      await tx.priceChange.create({
        data: { storeId, itemId: made.id, oldPrice: null, newPrice: toDollars(cents), reason: "register", effectiveOn: new Date().toISOString().slice(0, 10) },
      });
      return made;
    });
    return { ok: true, item: shapeItem(item, dept) };
  } catch {
    // Two tills adding the same barcode at once: the second loses on the
    // store's own unique. It is in the price book now, which is the point.
    return bad("That barcode was just added on another till. Scan it again.", 409);
  }
}

/** Which receipts the journal is asking for. */
export const JOURNAL_KINDS = ["all", "returns", "discounts", "voids"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

/**
 * Receipts, newest first: a day's, or one found by its number.
 *
 * Any day, not only today — "I bought this on Tuesday" is the usual way a
 * return arrives. Always this store's, and never more than a screenful at
 * a time; the filters are how a long day is searched, not scrolling.
 */
export async function journal(storeId: string, q: { date?: string | null; kind?: string | null; number?: string | null }) {
  const date = typeof q.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : "";
  const kind = JOURNAL_KINDS.find((k) => k === q.kind) ?? "all";
  const n = Number.parseInt(String(q.number ?? ""), 10);
  return prisma.registerSale.findMany({
    where: {
      storeId,
      ...(date ? { date } : {}),
      ...(Number.isInteger(n) && n > 0 ? { number: n } : {}),
      ...(kind === "returns" ? { lines: { some: { refund: true } } } : {}),
      ...(kind === "discounts" ? { discount: { gt: 0 } } : {}),
      ...(kind === "voids" ? { status: "VOID" } : {}),
    },
    orderBy: [{ date: "desc" }, { number: "desc" }],
    take: 200,
    include: { lines: true, tenders: true },
  });
}

export type SaleResult =
  | { ok: true; sale: { id: string; number: number; date: string; subtotalCents: number; taxCents: number; totalCents: number; discountCents: number; dealCents: number; changeCents: number; account?: { name: string; chargedCents: number; owedCents: number }; gift?: { tail: string; usedCents: number; leftCents: number }; loyalty?: { tail: string; name: string; earned: number; spent: number; usedCents: number; points: number } }; repeat: boolean }
  | { ok: false; status: number; error: string; needsPin?: "return" | "discount" | "notax" | "level"; repriced?: true; accountRefused?: true; giftRefused?: true; loyaltyRefused?: true; needsSignIn?: true };

/** A charge the account would not take, thrown out of the sale's transaction so nothing of the sale is kept. */
class AccountRefusal extends Error {}
/** The same for a gift card that does not hold what the till took from it. */
class GiftRefusal extends Error {}
/** The same for points a customer does not hold, or that this sale cannot be paid with. */
class LoyaltyRefusal extends Error {}

const refuse = (error: string, status = 400): SaleResult => ({ ok: false, status, error });

/** Why a sale stopped for a manager, said to the cashier. */
const MANAGER_WHY = {
  return: "A return takes a manager.",
  discount: "That much off takes a manager.",
  notax: "Taking the tax off takes a manager.",
  level: "That price level takes a manager.",
} as const;

/**
 * Ring a sale.
 *
 * Named by the register before it is sent (the id), so the same sale
 * arriving twice — the first answer lost on a bad connection — is one
 * sale and not two. Numbered under the store's lock, so two registers in
 * one store cannot both be receipt 14.
 */
export async function saveSale(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<SaleResult> {
  const id = recordId(body?.id);
  if (!id) return refuse("That sale has no id.");

  const existing = await prisma.registerSale.findUnique({ where: { id }, include: { tenders: true } });
  if (existing) {
    // Somebody else's sale id is not found, not "already saved".
    if (existing.storeId !== storeId) return refuse("Not found", 404);
    const tendered = existing.tenders.reduce((s, t) => s + toCents(t.tendered), 0);
    return {
      ok: true,
      repeat: true,
      sale: {
        id,
        number: existing.number,
        date: existing.date,
        subtotalCents: toCents(existing.subtotal),
        taxCents: toCents(existing.tax),
        totalCents: toCents(existing.total),
        discountCents: toCents(existing.discount),
        dealCents: toCents(existing.dealDiscount),
        changeCents: Math.max(0, tendered - toCents(existing.total)),
      },
    };
  }

  /* Where the owner asks everybody to sign in, a sale has a person's name
     or it is not rung. After the repeat above: a sale already saved is
     still answered, whoever asks. */
  const unsigned = await signInProblem(storeId, who);
  if (unsigned) return { ok: false, status: 409, error: unsigned, needsSignIn: true };

  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date) return refuse("That sale has no day.");
  if (isTooFarAhead(date)) return refuse(`${date} hasn't happened yet.`);

  const rawLines = Array.isArray(body?.lines) ? (body.lines as Record<string, unknown>[]) : [];
  if (rawLines.length === 0) return refuse("Nothing has been rung.");
  if (rawLines.length > MAX_LINES) return refuse("That is more lines than one sale takes.");

  const [store, departments, deals] = await Promise.all([storeRates(storeId), prisma.department.findMany({ where: { storeId } }), dealsFor(storeId)]);
  const deptById = new Map(departments.map((d) => [d.id, d]));

  // Every item named has to be this store's own.
  const itemIds = [...new Set(rawLines.flatMap((l) => (typeof l.itemId === "string" && l.itemId ? [l.itemId] : [])))];
  const items = itemIds.length ? await prisma.item.findMany({ where: { storeId, id: { in: itemIds } } }) : [];
  const itemById = new Map(items.map((i) => [i.id, i]));
  if (items.length !== itemIds.length) return refuse("Something on that sale isn't in this store's price book.", 404);

  /* The charges that ride on those items, from the store's own links.
     Asked for after the items are known to be this store's. */
  const tagLinks = await tagLinksFor(storeId, itemIds);

  /* The price level the sale is on, if it is on one: looked up among
     this store's own, in use, with its prices for these items. The till
     sends which level and nothing about what it costs. One that is not
     there any more — switched off while the sale was on the screen — is
     not quietly rung at shelf prices: the customer was told a total. */
  const levelId = typeof body?.priceLevelId === "string" ? body.priceLevelId : "";
  const level = levelId ? (await levelsFor(storeId, itemIds)).find((l) => l.id === levelId) ?? null : null;
  if (levelId && !level) {
    return { ok: false, status: 409, error: "That price level isn't in use any more. Check the new total and take payment again.", repriced: true };
  }

  const rung: (CartLine & { minAge: number })[] = [];
  for (const [i, l] of rawLines.entries()) {
    // A tag line is never read: it is built below, from the links. One
    // that was sent would otherwise be charged a second time.
    if (l.tagOf) continue;
    const item = typeof l.itemId === "string" ? itemById.get(l.itemId) ?? null : null;
    const departmentId = typeof l.departmentId === "string" && l.departmentId ? l.departmentId : item?.departmentId ?? null;
    const dept = departmentId ? deptById.get(departmentId) ?? null : null;
    // A department id from another store is simply not in the map.
    if (departmentId && !dept) return refuse("A department on that sale isn't this store's.", 404);
    if (!dept && !item) return refuse("Ring it under a department.");

    const qty = Number(l.qty);
    const unitCents = Math.round(Number(l.unitCents));
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY) return refuse("A quantity has to be between 1 and 999.");
    if (!Number.isFinite(unitCents) || unitCents < 0 || unitCents > MAX_UNIT_CENTS) return refuse("That price is too large to be real.");

    // A discount is the cashier's to give, so it is read — and then held
    // to the line: never negative, never more than the line came to.
    const asked = Math.round(Number(l.discountCents ?? 0));
    const discountCents = Number.isFinite(asked) ? Math.min(Math.max(asked, 0), grossCents({ qty, unitCents })) : 0;

    // From the department, not from the browser: what it is taxed as and
    // which way it goes are the store's settings, not the till's opinion.
    const lineClass = ((dept ? asTaxClass(dept.taxClass) : null) ?? (item?.taxable === false ? "EXEMPT" : "STANDARD")) as TaxClass;

    rung.push({
      key: String(i),
      description: String(l.description ?? item?.description ?? dept?.name ?? "").slice(0, 80) || dept?.name || "Item",
      departmentId: dept?.id ?? null,
      itemId: item?.id ?? null,
      upc: item?.upc ?? "",
      qty,
      unitCents,
      taxClass: lineClass,
      negative: Boolean(dept?.negative),
      restricted: dept ? minAgeFor(dept.name) > 0 : false,
      discountCents,
      refund: l.refund === true,
      /* The one thing about tax the till may say: "not on this sale". It
         is a flag beside the department's class, not instead of it, and it
         costs a manager below — so tobacco still cannot be rung as exempt
         by editing the request. Kept only where it takes something off:
         milk on a no-tax sale in a state that does not tax milk was not
         waived, and must not be counted as if it had been. */
      noTax: waivesTax({ taxClass: lineClass, noTax: l.noTax === true }, store.rates),
      minAge: dept ? minAgeFor(dept.name) : 0,
    });
  }

  // Nothing but tag lines was sent: there is no sale under them.
  if (rung.length === 0) return refuse("Nothing has been rung.");

  /* Deals, from the store's own list and the sale's own day. Whatever
     the browser said a deal took off is not read at all — applyDeals
     writes the figure on every line afresh — so a deal can be neither
     invented nor enlarged from the till. Done before the manager lock,
     because what a clerk may give is a share of the price after it. */
  /* And the tag-alongs first, the same way: every line that carries a
     charge gets it, at its own quantity, whatever the till sent. Leaving
     the deposit off is not something a request can do. */
  /* And before either, the price level: every line the level prices is
     set to the store's own price for it, whatever price the till sent. */
  const lines = applyDeals(withTagAlongs(atLevel(rung, level), tagLinks), deals, date);

  /* Where the shelf price already has the tax in it, taking the tax off
     would mean working a different price for one customer, and the line
     would no longer be what the department sold. Not offered; refused. */
  if (store.inclusive && lines.some((l) => l.noTax)) {
    return refuse("This store's prices already include the tax, so it can't be taken off a sale here.");
  }

  // Taking tobacco BACK needs no ID. Selling it does.
  if (lines.some((l) => l.restricted && !l.refund) && body?.ageChecked !== true) {
    return refuse("That sale has tobacco, alcohol or lottery on it. Check ID first.", 409);
  }

  /* A return, or a discount past what a clerk may give, takes a manager.
     Decided here from the lines as the server built them — the screen
     asking for a PIN is a courtesy; this is the lock. An owner's own login
     is a manager; anybody else brings the PIN. */
  /* A sale on a price level is the fourth, unless the owner has said
     cashiers may use that list alone: a second price is money off for
     whoever the cashier says is entitled to it. */
  const gate = needsManager(lines, store.rates) ?? (levelTakesManager(level, lines) ? ("level" as const) : null);
  let approvedBy = "";
  if (gate) {
    const ok = await approval(storeId, who, body?.pin);
    if (!ok.ok) return { ok: false, status: ok.status, error: `${MANAGER_WHY[gate]} ${ok.error}`, needsPin: gate };
    approvedBy = ok.by;
  }

  const totals = cartTotals(lines, store.rates, store.inclusive);

  /* The till says what it charged. If that is not what this sale comes to
     — a deal was switched off, or ended at midnight, or the tax was
     changed, while the sale was on the screen — nothing is stored: the
     cashier has just taken the wrong money, and the time to say so is
     while the customer is still at the counter. An older till that does
     not send it is priced as before. */
  if (typeof body?.expectCents === "number" && Math.round(body.expectCents) !== totals.totalCents) {
    return { ok: false, status: 409, error: "A price on this sale changed while it was being rung. Check the new total and take payment again.", repriced: true };
  }

  let settled: { kind: TenderKind; amountCents: number; tenderedCents: number }[] = [];
  let change = 0;
  if (totals.totalCents > 0) {
    const tenders: Tender[] = (Array.isArray(body?.tenders) ? (body.tenders as Record<string, unknown>[]) : [])
      .filter((t) => KINDS.includes(t.kind as TenderKind))
      .map((t) => ({ kind: t.kind as TenderKind, cents: Math.round(Number(t.cents)) }));
    const why = tenderProblem(totals.totalCents, tenders);
    if (why) return refuse(why);
    settled = settle(totals.totalCents, tenders);
    change = changeCents(totals.totalCents, tenders);
  } else if (totals.totalCents < 0) {
    // A sale that comes to less than nothing is money going out: a return,
    // or a lottery paidout rung on its own. It leaves the drawer as cash.
    settled = [{ kind: "cash", amountCents: totals.totalCents, tenderedCents: totals.totalCents }];
  }

  /* Part of this sale is going on a customer's account. The till says
     whose; that it is this store's is proved here, and whether it is open
     and has the room is decided inside the transaction below, behind the
     store's lock — two tills charging one account at once would otherwise
     each be told there was room. */
  const onAccountCents = settled.filter((t) => t.kind === "account").reduce((s, t) => s + t.amountCents, 0);
  let account: { id: string; name: string; active: boolean; limit: number } | null = null;
  if (onAccountCents > 0) {
    const accountId = typeof body?.accountId === "string" ? body.accountId : "";
    account = accountId ? await prisma.houseAccount.findFirst({ where: { id: accountId, storeId }, select: { id: true, name: true, active: true, limit: true } }) : null;
    if (!account) return { ok: false, status: 400, error: "Pick whose account this goes on.", accountRefused: true };
  }
  let owedAfter = 0;

  /* Part of this sale is being paid with a gift card. The till says which
     card, by the number on it; that it is this store's is proved here, and
     whether it holds enough is decided inside the transaction below,
     behind the store's lock — two tills spending one card at once would
     otherwise each be told the money was there. */
  const giftCents = settled.filter((t) => t.kind === "gift").reduce((s, t) => s + t.amountCents, 0);
  let gift: { id: string; code: string; active: boolean } | null = null;
  if (giftCents > 0) {
    const code = cardCode(body?.giftCode);
    gift = code ? await prisma.giftCard.findUnique({ where: { storeId_code: { storeId, code } }, select: { id: true, code: true, active: true } }) : null;
    if (!gift) return { ok: false, status: 400, error: "Scan the gift card again: that number isn't one of this store's.", giftRefused: true };
  }
  let giftLeft = 0;

  /* The customer on the sale, by the phone number the till looked up.
     Nothing about points is taken from the till but that number and how
     much of the sale they are paying: what the plan is, what the goods
     that earn come to and what the customer holds are all read here —
     and what they hold is read inside the transaction below, behind the
     store's lock, or two tills would each be told the points were there.
     A sale rung with a number while the plan is off is still a sale: it
     earns nothing. Paying with points while it is off is refused. */
  const pointsCents = settled.filter((t) => t.kind === "points").reduce((s, t) => s + t.amountCents, 0);
  const memberPhone = phoneOf(body?.memberPhone);
  let plan: Plan | null = null;
  let member: { id: string; phone: string; name: string; active: boolean } | null = null;
  if (memberPhone || pointsCents > 0) {
    plan = await planFor(storeId);
    member = memberPhone ? await prisma.loyaltyMember.findUnique({ where: { storeId_phone: { storeId, phone: memberPhone } }, select: { id: true, phone: true, name: true, active: true } }) : null;
    if (pointsCents > 0 && (!plan || !member)) {
      return { ok: false, status: 400, error: spendProblem(plan, null, pointsCents, 0) ?? "Look the customer up again.", loyaltyRefused: true };
    }
  }
  const pointsOn = member !== null && plan !== null && plan.active;
  const earning = eligibleCents(lines.map((l) => ({ cents: lineCents(l), tag: Boolean(l.tagOf), dept: l.departmentId ? earnsPoints(deptById.get(l.departmentId)!) : true })));
  let pointsSpent = 0;
  let pointsEarned = 0;
  let pointsAfter = 0;

  // The shift is whichever one this cashier has open — looked up, never
  // taken from the browser, so a sale cannot be filed against somebody
  // else's drawer.
  const shift = await currentShift(storeId, who.userId);

  try {
    const sale = await prisma.$transaction(async (tx) => {
      // One receipt number at a time per store.
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const last = await tx.registerSale.aggregate({ where: { storeId, date }, _max: { number: true } });
      if (account) {
        const owed = await owedCentsOf(tx, storeId, account.id);
        const why = chargeProblem({ name: account.name, active: account.active, limitCents: toCents(account.limit), owedCents: owed }, onAccountCents);
        if (why) throw new AccountRefusal(why);
        owedAfter = owed + onAccountCents;
      }
      if (gift) {
        const held = await giftBalanceOf(tx, storeId, gift.id);
        const why = redeemProblem({ active: gift.active, balanceCents: held }, giftCents);
        if (why) throw new GiftRefusal(why);
        giftLeft = held - giftCents;
      }
      if (member && plan && (pointsOn || pointsCents > 0)) {
        const held = await pointsOf(tx, storeId, member.id);
        if (pointsCents > 0) {
          const why = spendProblem(plan, { active: member.active, points: held }, pointsCents, earning);
          if (why) throw new LoyaltyRefusal(why);
          pointsSpent = pointsFor(plan, pointsCents);
        }
        // Points do not earn points: what they paid for comes off first.
        pointsEarned = member.active ? earnedPoints(plan, earning - pointsCents, held - pointsSpent) : 0;
        pointsAfter = held - pointsSpent + pointsEarned;
      }
      const made = await tx.registerSale.create({
        data: {
          id,
          storeId,
          date,
          number: (last._max.number ?? 0) + 1,
          userId: who.userId,
          cashier: who.cashier,
          subtotal: toDollars(totals.subtotalCents),
          tax: toDollars(totals.taxCents),
          total: toDollars(totals.totalCents),
          discount: toDollars(totals.discountCents),
          dealDiscount: toDollars(totals.dealCents),
          // Named as it was called today; only when it priced something.
          priceLevel: level && onLevel(lines) ? level.name : "",
          shiftId: shift?.id ?? null,
          approvedBy,
          ageChecked: body?.ageChecked === true,
          lines: {
            create: lines.map((l) => ({
              storeId,
              departmentId: l.departmentId,
              itemId: l.itemId,
              description: l.description,
              upc: l.upc,
              qty: l.qty,
              unitPrice: toDollars(l.unitCents),
              amount: toDollars(lineCents(l)),
              // What it WAS taxed as. A line rung without tax is stored
              // exempt; its department still says what it would have been.
              taxClass: taxedAs(l),
              discount: toDollars(lineDiscountCents(l)),
              dealDiscount: toDollars(lineDealCents(l)),
              dealName: lineDealCents(l) > 0 ? (l.dealName ?? "").slice(0, 60) : "",
              refund: Boolean(l.refund),
              tagAlong: Boolean(l.tagOf),
              /* What the level saved is measured against the price book's
                 own shelf price where it has one, not against whatever
                 price the till happened to send for the line. */
              shelfPrice: l.levelName ? toDollars(toCents(itemById.get(l.itemId ?? "")?.retailPrice ?? 0) || (l.shelfCents ?? l.unitCents)) : null,
            })),
          },
          tenders: {
            create: settled.map((t) => ({ storeId, kind: t.kind, amount: toDollars(t.amountCents), tendered: toDollars(t.tenderedCents) })),
          },
        },
      });
      // What they now owe is written with the sale or not at all: a sale
      // on file that nobody owes for is the store giving the goods away.
      if (account) {
        await tx.accountEntry.create({
          data: { storeId, accountId: account.id, date, kind: "CHARGE", amount: toDollars(onAccountCents), saleId: id, userId: who.userId, cashier: who.cashier, shiftId: shift?.id ?? null },
        });
      }
      // What came off the card is written with the sale or not at all: a
      // sale on file that no card paid for is the goods given away.
      if (gift) {
        await tx.giftCardEntry.create({
          data: { storeId, cardId: gift.id, date, kind: "REDEEM", amount: toDollars(giftCents), saleId: id, userId: who.userId, cashier: who.cashier, shiftId: shift?.id ?? null },
        });
      }
      /* Points spent and points earned are written with the sale or not
         at all: a sale on file that no points paid for is the goods given
         away, and one that earned nothing is a customer short-changed. */
      if (member && pointsSpent > 0) {
        await tx.loyaltyEntry.create({ data: { storeId, memberId: member.id, date, kind: "REDEEM", points: -pointsSpent, saleId: id, userId: who.userId, cashier: who.cashier } });
      }
      if (member && pointsEarned !== 0) {
        await tx.loyaltyEntry.create({ data: { storeId, memberId: member.id, date, kind: "EARN", points: pointsEarned, saleId: id, userId: who.userId, cashier: who.cashier } });
      }
      return made;
    });
    return {
      ok: true,
      repeat: false,
      sale: {
        id,
        number: sale.number,
        date,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        discountCents: totals.discountCents,
        dealCents: totals.dealCents,
        changeCents: change,
        ...(account ? { account: { name: account.name, chargedCents: onAccountCents, owedCents: owedAfter } } : {}),
        ...(gift ? { gift: { tail: cardTail(gift.code), usedCents: giftCents, leftCents: giftLeft } } : {}),
        ...(member && pointsOn ? { loyalty: { tail: phoneTail(member.phone), name: member.name, earned: pointsEarned, spent: pointsSpent, usedCents: pointsCents, points: pointsAfter } } : {}),
      },
    };
  } catch (e) {
    if (e instanceof AccountRefusal) return { ok: false, status: 409, error: e.message, accountRefused: true };
    if (e instanceof GiftRefusal) return { ok: false, status: 409, error: e.message, giftRefused: true };
    if (e instanceof LoyaltyRefusal) return { ok: false, status: 409, error: e.message, loyaltyRefused: true };
    // The same id arriving twice at the same instant: the second insert
    // loses the race on the primary key. It is the same sale.
    const again = await prisma.registerSale.findUnique({ where: { id } });
    if (again && again.storeId === storeId) {
      return { ok: true, repeat: true, sale: { id, number: again.number, date: again.date, subtotalCents: toCents(again.subtotal), taxCents: toCents(again.tax), totalCents: toCents(again.total), discountCents: toCents(again.discount), dealCents: toCents(again.dealDiscount), changeCents: change } };
    }
    throw e;
  }
}

/**
 * Something the drawer did that was not a sale.
 *
 * A no-sale is the drawer opening for nothing. A drop is cash moved to the
 * safe; a pay out is cash handed to a vendor or an employee; a pay in is
 * cash added. Each is written down with who and when, and the three that
 * move money carry how much and what for — a drawer that is $200 light
 * with "drop $200, 2:15pm, maria" beside it is a counted drawer.
 */
export async function logEvent(storeId: string, who: Who, body: Record<string, unknown> | null) {
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return { ok: false as const, status: 400, error: "That isn't a day." };
  const kind = EVENT_KINDS.find((k) => k === body?.kind) ?? "NO_SALE";
  const cents = Math.round(Number(body?.amountCents ?? 0));
  if (kind !== "NO_SALE" && (!Number.isFinite(cents) || cents <= 0 || cents > MAX_MOVE_CENTS)) {
    return { ok: false as const, status: 400, error: "How much?" };
  }
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 120) : "";
  // Money out of the drawer to somebody says who it went to.
  if (kind === "PAY_OUT" && !note) return { ok: false as const, status: 400, error: "Say who it was paid to." };
  // A drawer opened with no sale is the first thing an owner asks "who?" of.
  const unsigned = await signInProblem(storeId, who);
  if (unsigned) return { ok: false as const, status: 409, error: unsigned, needsSignIn: true as const };
  const shift = await currentShift(storeId, who.userId);
  await prisma.registerEvent.create({
    data: { storeId, date, kind, userId: who.userId, cashier: who.cashier, amount: kind === "NO_SALE" ? 0 : toDollars(cents), note, shiftId: shift?.id ?? null },
  });
  const count = await prisma.registerEvent.count({ where: { storeId, date, kind } });
  return { ok: true as const, kind, count };
}

/* ---------------------------------------------------------
   Held sales.
--------------------------------------------------------- */

export async function listHolds(storeId: string) {
  const rows = await prisma.registerHold.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((h) => ({ id: h.id, name: h.name, cashier: h.cashier, totalCents: toCents(h.total), count: Array.isArray(h.lines) ? h.lines.length : 0, createdAt: h.createdAt.toISOString() }));
}

/** Park a sale. What is kept is a note of what was on it; when it is
    finally rung it is priced by the server like any other sale. */
export async function saveHold(storeId: string, who: Who, body: Record<string, unknown> | null) {
  const id = recordId(body?.id);
  const lines = Array.isArray(body?.lines) ? (body.lines as unknown[]) : [];
  if (!id || lines.length === 0 || lines.length > MAX_LINES) return null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  // Only plain line fields are kept, so a held sale cannot carry anything
  // the cart does not know how to read back.
  const kept = lines.flatMap((raw) => {
    const l = raw as Record<string, unknown>;
    if (typeof l !== "object" || l === null) return [];
    return [{
      description: String(l.description ?? "").slice(0, 80),
      departmentId: typeof l.departmentId === "string" ? l.departmentId : null,
      itemId: typeof l.itemId === "string" ? l.itemId : null,
      upc: String(l.upc ?? "").slice(0, 32),
      qty: Number(l.qty) || 1,
      /* A line that was on a price level is parked at its SHELF price,
         with the level's name beside it. Kept at the level's price, it
         would come back cheap with nothing to say why — and be rung that
         way by whoever resumed it, with no manager asked. Resumed, the
         till puts the sale back on the level by name and prices it
         afresh, and saveSale asks for the manager as it would have. */
      unitCents: Math.round(Number(typeof l.levelName === "string" && l.levelName && Number.isFinite(Number(l.shelfCents)) ? l.shelfCents : l.unitCents)) || 0,
      ...(typeof l.levelName === "string" && l.levelName ? { levelName: l.levelName.slice(0, 24) } : {}),
      taxClass: asTaxClass(l.taxClass) ?? "STANDARD",
      negative: l.negative === true,
      restricted: l.restricted === true,
      minAge: Number(l.minAge) || 0,
      discountCents: Math.max(0, Math.round(Number(l.discountCents ?? 0)) || 0),
      refund: l.refund === true,
      noTax: l.noTax === true,
    }];
  });
  const existing = await prisma.registerHold.findUnique({ where: { id } });
  if (existing) return existing.storeId === storeId ? { id } : null;
  await prisma.registerHold.create({
    data: { id, storeId, name, cashier: who.cashier, total: toDollars(Math.round(Number(body?.totalCents)) || 0), lines: kept },
  });
  return { id };
}

/** Take a held sale back. It leaves the list as it is handed over, so two
    tills cannot both resume it. */
export async function takeHold(storeId: string, id: string) {
  const hold = await prisma.registerHold.findFirst({ where: { id, storeId } });
  if (!hold) return null;
  const gone = await prisma.registerHold.deleteMany({ where: { id, storeId } });
  if (gone.count === 0) return null; // another till got there first
  return { name: hold.name, lines: hold.lines };
}

/* ---------------------------------------------------------
   The day, and a shift.
--------------------------------------------------------- */

export interface Summary {
  sales: number;
  voids: number;
  voidCents: number;
  noSales: number;
  refunds: number;
  refundCents: number;
  discountCents: number;
  /** What the store's deals took off. Not part of discounts. */
  dealCents: number;
  /** Sales rung with the tax taken off, and what they came to. */
  noTaxSales: number;
  noTaxCents: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  dropCents: number;
  payOutCents: number;
  payInCents: number;
  departments: { departmentId: string | null; name: string; code: string; cents: number }[];
  tenders: Record<TenderKind, number>;
  /** Payments customers made on their accounts, by how they paid. Not
      sales — the sale was counted the day it was charged. */
  onAccount: Record<PayKind, number>;
  /** Money put on gift cards, by how it was paid. Not sales either — the
      sale is counted the day the card is spent. */
  giftLoads: Record<LoadKind, number>;
  moves: { kind: string; cents: number; note: string; cashier: string; at: string }[];
}
export type DaySummary = Summary & { date: string };

type SaleRow = { status: string; subtotal: number; tax: number; total: number; discount: number; dealDiscount: number; lines: { departmentId: string | null; amount: number; refund: boolean; taxClass: string }[]; tenders: { kind: string; amount: number }[] };
type EventRow = { kind: string; amount: number; note: string; cashier: string; createdAt: Date };
type DeptNamed = { id: string; name: string; code: string; sortOrder: number; taxClass: string };

/** The figures a register's own report prints. Voids are counted and kept
    out of every money figure. Used for a day and for a shift alike, so the
    two cannot add the same sales up differently. */
function summarize(sales: SaleRow[], events: EventRow[], departments: DeptNamed[], onAccount: Record<PayKind, number>, giftLoads: Record<LoadKind, number>): Summary {
  const done = sales.filter((s) => s.status === "DONE");
  const voided = sales.filter((s) => s.status !== "DONE");
  const byDept = new Map<string, number>();
  const tenders: Record<TenderKind, number> = { cash: 0, card: 0, ebt: 0, check: 0, account: 0, gift: 0, points: 0 };
  const named = new Map(departments.map((d) => [d.id, d]));
  let refunds = 0;
  let refundCents = 0;
  let noTaxSales = 0;
  let noTaxCents = 0;
  for (const s of done) {
    let hadRefund = false;
    let hadNoTax = false;
    for (const l of s.lines) {
      byDept.set(l.departmentId ?? "", (byDept.get(l.departmentId ?? "") ?? 0) + toCents(l.amount));
      if (l.refund) {
        hadRefund = true;
        refundCents += Math.abs(toCents(l.amount));
      }
      // Counted where an owner reads it: tax taken off is tax the store
      // answers for, and a till that waives it quietly is one to ask about.
      if (taxWasWaived(l.taxClass, named.get(l.departmentId ?? "")?.taxClass)) {
        hadNoTax = true;
        noTaxCents += toCents(l.amount);
      }
    }
    if (hadRefund) refunds++;
    if (hadNoTax) noTaxSales++;
    for (const t of s.tenders) if (KINDS.includes(t.kind as TenderKind)) tenders[t.kind as TenderKind] += toCents(t.amount);
  }
  const sum = (kind: string) => events.filter((e) => e.kind === kind).reduce((t, e) => t + toCents(e.amount), 0);
  return {
    sales: done.length,
    voids: voided.length,
    voidCents: voided.reduce((t, s) => t + toCents(s.total), 0),
    noSales: events.filter((e) => e.kind === "NO_SALE").length,
    refunds,
    refundCents,
    discountCents: done.reduce((t, s) => t + toCents(s.discount), 0),
    dealCents: done.reduce((t, s) => t + toCents(s.dealDiscount), 0),
    noTaxSales,
    noTaxCents,
    subtotalCents: done.reduce((t, s) => t + toCents(s.subtotal), 0),
    taxCents: done.reduce((t, s) => t + toCents(s.tax), 0),
    totalCents: done.reduce((t, s) => t + toCents(s.total), 0),
    dropCents: sum("DROP"),
    payOutCents: sum("PAY_OUT"),
    payInCents: sum("PAY_IN"),
    departments: orderDepartments(
      [...byDept.entries()].map(([id, cents]) => ({
        departmentId: id || null,
        name: named.get(id)?.name ?? "No department",
        code: named.get(id)?.code ?? "",
        sortOrder: named.get(id)?.sortOrder ?? 9999,
        cents,
      }))
    ).map(({ departmentId, name, code, cents }) => ({ departmentId, name, code, cents })),
    tenders,
    onAccount,
    giftLoads,
    moves: events
      .filter((e) => e.kind !== "NO_SALE")
      .map((e) => ({ kind: e.kind, cents: toCents(e.amount), note: e.note, cashier: e.cashier, at: e.createdAt.toISOString() })),
  };
}

/** The day so far, the way a register's own report reads. */
export async function daySummary(storeId: string, date: string): Promise<DaySummary> {
  const [sales, events, departments, onAccount, giftLoads] = await Promise.all([
    prisma.registerSale.findMany({ where: { storeId, date }, include: { lines: true, tenders: true } }),
    prisma.registerEvent.findMany({ where: { storeId, date } }),
    prisma.department.findMany({ where: { storeId } }),
    paymentsTaken(storeId, { date }),
    giftLoadsTaken(storeId, { date }),
  ]);
  return { date, ...summarize(sales, events, departments, onAccount, giftLoads) };
}

/** One shift: its sales, its drawer moves, and what the drawer should hold. */
export async function shiftReport(storeId: string, userId: string) {
  const shift = await currentShift(storeId, userId);
  if (!shift) return null;
  const [sales, events, departments, onAccount, giftLoads] = await Promise.all([
    prisma.registerSale.findMany({ where: { storeId, shiftId: shift.id }, include: { lines: true, tenders: true } }),
    prisma.registerEvent.findMany({ where: { storeId, shiftId: shift.id } }),
    prisma.department.findMany({ where: { storeId } }),
    paymentsTaken(storeId, { shiftId: shift.id }),
    giftLoadsTaken(storeId, { shiftId: shift.id }),
  ]);
  const s = summarize(sales, events, departments, onAccount, giftLoads);
  const expectedCents = expectedDrawerCents({
    openingCents: toCents(shift.openingCash),
    cashSalesCents: s.tenders.cash,
    payInCents: s.payInCents,
    payOutCents: s.payOutCents,
    dropCents: s.dropCents,
    // Cash paid on an account went into this drawer. Left out, an honest
    // drawer counts over by exactly what the customer paid.
    onAccountCashCents: s.onAccount.cash,
    // The same for cash that bought a gift card.
    giftCashCents: s.giftLoads.cash,
  });
  return { shift: { id: shift.id, date: shift.date, cashier: shift.cashier, openingCents: toCents(shift.openingCash), openedAt: shift.openedAt.toISOString() }, ...s, expectedCents };
}

/** Start a shift with what is in the drawer. One open shift per cashier:
    asking again hands back the one already open. */
export async function openShift(storeId: string, who: Who, body: Record<string, unknown> | null) {
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return null;
  const opening = Math.round(Number(body?.openingCents ?? 0));
  if (!Number.isFinite(opening) || opening < 0 || opening > MAX_MOVE_CENTS) return null;
  const open = await currentShift(storeId, who.userId);
  if (open) return open;
  return prisma.registerShift.create({ data: { storeId, date, userId: who.userId, cashier: who.cashier, openingCash: toDollars(opening) } });
}

/**
 * End a shift: count the drawer against what it should hold.
 *
 * The expected figure is worked out here and kept on the shift, so a
 * closed shift keeps the number it was closed with. The count is by
 * denomination — a cashier who types a total has not counted — and the
 * shift also lands in the back office's Shifts list, which is where an
 * owner already looks for who was over and who was short.
 */
export async function closeShift(storeId: string, who: Who, body: Record<string, unknown> | null) {
  const report = await shiftReport(storeId, who.userId);
  if (!report) return null;
  const raw = (body?.counts ?? {}) as Record<string, unknown>;
  const counts: Record<string, number> = {};
  for (const [key] of [...BILLS, ...COINS]) {
    const n = Math.round(Number(raw[key] ?? 0));
    counts[key] = Number.isFinite(n) && n > 0 && n < 100_000 ? n : 0;
  }
  const countedCents = toCents(countValue(BILLS, counts) + countValue(COINS, counts));
  const overShortCents = countedCents - report.expectedCents;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
    // Only if still open: two presses of End shift close it once.
    const closed = await tx.registerShift.updateMany({
      where: { id: report.shift.id, storeId, closedAt: null },
      data: { closedAt: new Date(), expectedCash: toDollars(report.expectedCents), countedCash: toDollars(countedCents), counts },
    });
    if (closed.count === 0) return;
    const last = await tx.shift.aggregate({ where: { storeId, date: report.shift.date }, _max: { shiftNumber: true } });
    await tx.shift.create({
      data: {
        storeId,
        date: report.shift.date,
        shiftNumber: (last._max.shiftNumber ?? 0) + 1,
        openingFloat: toDollars(report.shift.openingCents),
        posCashSales: toDollars(report.tenders.cash),
        cashCounted: toDollars(countedCents),
        safeDrops: toDollars(report.dropCents),
        payouts: toDollars(report.payOutCents),
        expectedCash: toDollars(report.expectedCents),
        overShort: toDollars(overShortCents),
        notes: `From the register — ${report.shift.cashier}`,
      },
    });
  });
  return { ...report, countedCents, overShortCents, counts };
}

/**
 * Put the register's day onto the close-out.
 *
 * This is why the register and the back office are one app: the figures a
 * store used to read off a terminal report and type in, one by one, are
 * already here. It writes what the register knows and nothing else —
 * department sales it actually rang, how it was paid, and the audit
 * counters. Fuel, lottery and anything typed against a department the
 * register did not ring today are left exactly as they are.
 *
 * Asked for by a person pressing a button, never done behind their back:
 * a store running a second register that is not this one still types its
 * day, and silently overwriting that would be worse than not helping.
 */
export async function applyToCloseOut(storeId: string, date: string) {
  const day = await daySummary(storeId, date);
  const lines = await prisma.daySheetLine.findMany({ where: { storeId, active: true }, include: { department: true } });

  const written: { name: string; amount: number }[] = [];
  const set = async (lineId: string, name: string, cents: number) => {
    const amount = toDollars(cents);
    await prisma.daySheetEntry.upsert({
      where: { lineId_date: { lineId, date } },
      create: { storeId, lineId, date, amount },
      update: { amount },
    });
    written.push({ name, amount });
  };

  for (const d of day.departments) {
    const line = lines.find((l) => l.section === "SALES" && l.departmentId && l.departmentId === d.departmentId);
    if (!line) continue;
    // The sheet keeps a paidout as a positive figure on a line that
    // subtracts; the register keeps it signed. Same money, two notations.
    await set(line.id, line.department?.name ?? line.name, line.department?.negative ? -d.cents : d.cents);
  }

  /* How it was paid, onto the store's own tender lines. Found by name
     because those lines are the store's words: every store calls cash
     "Cash", and most call cards "Credit Cards". One the store has not got
     is skipped, and said so, rather than invented.

     Cash is what the sales took LESS what was paid out of the drawer: the
     pay outs are where that part of the takings ended up, and they go on
     their own line under Paid out, so the two together are still the cash
     the sales brought in. */
  const moneyLine = (section: string, re: RegExp, not?: RegExp) =>
    lines.find((l) => l.section === section && re.test(l.name) && !(not && not.test(l.name)));
  const skipped: string[] = [];
  const cashCents = day.tenders.cash - day.payOutCents;
  for (const [cents, re, not, label] of [
    [cashCents, /\bcash\b/i, undefined, "Cash"],
    [day.tenders.card, /credit|card/i, /ebt|gift/i, "Credit Cards"],
    [day.tenders.ebt, /ebt|food stamp/i, undefined, "EBT"],
    [day.tenders.check, /\bchecks?\b/i, undefined, "Check"],
    // Sold, and not paid for yet: it belongs with how the day was paid,
    // or the sheet reads short by every sale that went on a tab.
    [day.tenders.account, /house|on account|receivable|\btabs?\b/i, undefined, "House accounts"],
    // Paid for on the day the card was sold, and spent today.
    [day.tenders.gift, /gift/i, undefined, "Gift cards"],
    // Not money: what the store gave back in rewards. Sold all the same,
    // so it belongs with how the day was paid or the sheet reads short.
    [day.tenders.points, /loyal|reward|points/i, undefined, "Loyalty rewards"],
  ] as const) {
    if (cents === 0) continue;
    const line = moneyLine("MONEY_IN", re, not);
    if (line) await set(line.id, line.name, cents);
    else skipped.push(label);
  }
  /* Money that came in for sales rung on another day. The sheet has no
     line that means that, and putting it on Cash would make today look
     like it sold more than it did — so it is said, not written. */
  if (day.onAccount.cash + day.onAccount.card + day.onAccount.check > 0) skipped.push("Payments on account");
  // The same for money put on gift cards: it is owed to whoever holds
  // the card until it is spent, and is not today's sales.
  if (day.giftLoads.cash + day.giftLoads.card + day.giftLoads.check > 0) skipped.push("Gift cards sold");
  if (day.payOutCents > 0) {
    const line = moneyLine("PAYOUT", /expense/i) ?? moneyLine("PAYOUT", /pay ?out|paid/i);
    if (line) await set(line.id, line.name, day.payOutCents);
    else skipped.push("Pay outs");
  }

  await prisma.daySheet.upsert({
    where: { storeId_date: { storeId, date } },
    create: { storeId, date, customerCount: day.sales, voidCount: day.voids, voids: toDollars(day.voidCents), noSaleCount: day.noSales, safeDropCount: day.moves.filter((m) => m.kind === "DROP").length, safeDropAmount: toDollars(day.dropCents), salesTaxOverride: toDollars(day.taxCents) },
    update: { customerCount: day.sales, voidCount: day.voids, voids: toDollars(day.voidCents), noSaleCount: day.noSales, safeDropCount: day.moves.filter((m) => m.kind === "DROP").length, safeDropAmount: toDollars(day.dropCents), salesTaxOverride: toDollars(day.taxCents) },
  });

  return { day, written, skipped };
}
