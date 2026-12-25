import { prisma } from "@/lib/prisma";
import { resolveRates, taxStateOr, asTaxClass } from "@/lib/tax/rates";
import { orderDepartments } from "@/lib/modules/departments";
import { catalogFor } from "@/lib/modules/departmentCatalog";
import { gtin, upcVariants } from "@/lib/pricebook/upc";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import {
  cartTotals,
  changeCents,
  lineCents,
  settle,
  tenderProblem,
  toCents,
  toDollars,
  type CartLine,
  type TaxClass,
  type Tender,
  type TenderKind,
} from "./cart";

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
 * What the browser is trusted for: which things were rung, how many, and
 * at what price each — because an open-price department key is the whole
 * point of a department key. Everything derived from those is recomputed.
 */

const MAX_UNIT_CENTS = 10_000_00; // $10,000 on one line is a typo or a scanner in a price box
const MAX_QTY = 999;
const MAX_LINES = 200;
const KINDS: TenderKind[] = ["cash", "card", "ebt", "check"];

/** How old a customer has to be to buy from this department, or 0. */
export function minAgeFor(name: string): number {
  const c = catalogFor(name);
  if (!c) return 0;
  if (c.group === "Tobacco" || c.group === "Beer, wine and liquor") return 21;
  // Lottery is 18 in every state this app has a catalog for.
  if (c.key === "lottery" || c.key === "scratch") return 18;
  return 0;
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

/** Everything the register screen needs to start ringing. */
export async function bootFor(storeId: string) {
  const [store, departments] = await Promise.all([
    storeRates(storeId),
    prisma.department.findMany({ where: { storeId, active: true } }),
  ]);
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
    })),
  };
}

/** A barcode, as the price book has it. Null if it does not. */
export async function lookupItem(storeId: string, raw: string) {
  const key = gtin(raw);
  if (!key) return null;
  const select = { id: true, upc: true, description: true, retailPrice: true, departmentId: true, taxable: true, active: true } as const;
  let item = await prisma.item.findFirst({ where: { storeId, upc: { in: upcVariants(raw) } }, select });
  if (!item) {
    // The same barcode written another way: a spreadsheet that ate a
    // leading zero, a UPC-E on a small pack.
    const all = await prisma.item.findMany({ where: { storeId }, select });
    item = all.find((i) => gtin(i.upc) === key) ?? null;
  }
  if (!item || !item.active) return null;
  const dept = item.departmentId ? await prisma.department.findFirst({ where: { id: item.departmentId, storeId } }) : null;
  return {
    id: item.id,
    upc: item.upc,
    description: item.description,
    unitCents: toCents(item.retailPrice),
    departmentId: dept?.id ?? null,
    taxClass: ((dept ? asTaxClass(dept.taxClass) : null) ?? (item.taxable ? "STANDARD" : "EXEMPT")) as TaxClass,
    minAge: dept ? minAgeFor(dept.name) : 0,
  };
}

export type SaleResult =
  | { ok: true; sale: { id: string; number: number; date: string; subtotalCents: number; taxCents: number; totalCents: number; changeCents: number }; repeat: boolean }
  | { ok: false; status: number; error: string };

const refuse = (error: string, status = 400): SaleResult => ({ ok: false, status, error });

/**
 * Ring a sale.
 *
 * Named by the register before it is sent (the id), so the same sale
 * arriving twice — the first answer lost on a bad connection — is one
 * sale and not two. Numbered under the store's lock, so two registers in
 * one store cannot both be receipt 14.
 */
export async function saveSale(
  storeId: string,
  who: { userId: string; cashier: string },
  body: Record<string, unknown> | null
): Promise<SaleResult> {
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
        changeCents: Math.max(0, tendered - toCents(existing.total)),
      },
    };
  }

  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date) return refuse("That sale has no day.");
  if (isTooFarAhead(date)) return refuse(`${date} hasn't happened yet.`);

  const rawLines = Array.isArray(body?.lines) ? (body.lines as Record<string, unknown>[]) : [];
  if (rawLines.length === 0) return refuse("Nothing has been rung.");
  if (rawLines.length > MAX_LINES) return refuse("That is more lines than one sale takes.");

  const [store, departments] = await Promise.all([storeRates(storeId), prisma.department.findMany({ where: { storeId } })]);
  const deptById = new Map(departments.map((d) => [d.id, d]));

  // Every item named has to be this store's own.
  const itemIds = [...new Set(rawLines.flatMap((l) => (typeof l.itemId === "string" && l.itemId ? [l.itemId] : [])))];
  const items = itemIds.length ? await prisma.item.findMany({ where: { storeId, id: { in: itemIds } } }) : [];
  const itemById = new Map(items.map((i) => [i.id, i]));
  if (items.length !== itemIds.length) return refuse("Something on that sale isn't in this store's price book.", 404);

  const lines: (CartLine & { minAge: number })[] = [];
  for (const [i, l] of rawLines.entries()) {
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

    lines.push({
      key: String(i),
      description: String(l.description ?? item?.description ?? dept?.name ?? "").slice(0, 80) || dept?.name || "Item",
      departmentId: dept?.id ?? null,
      itemId: item?.id ?? null,
      upc: item?.upc ?? "",
      qty,
      unitCents,
      // From the department, not from the browser: what it is taxed as and
      // which way it goes are the store's settings, not the till's opinion.
      taxClass: ((dept ? asTaxClass(dept.taxClass) : null) ?? (item?.taxable === false ? "EXEMPT" : "STANDARD")) as TaxClass,
      negative: Boolean(dept?.negative),
      restricted: dept ? minAgeFor(dept.name) > 0 : false,
      minAge: dept ? minAgeFor(dept.name) : 0,
    });
  }

  if (lines.some((l) => l.restricted) && body?.ageChecked !== true) {
    return refuse("That sale has tobacco, alcohol or lottery on it. Check ID first.", 409);
  }

  const totals = cartTotals(lines, store.rates, store.inclusive);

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
    // A sale that comes to less than nothing is money going out: a lottery
    // paidout rung on its own. It leaves the drawer as cash.
    settled = [{ kind: "cash", amountCents: totals.totalCents, tenderedCents: totals.totalCents }];
  }

  try {
    const sale = await prisma.$transaction(async (tx) => {
      // One receipt number at a time per store.
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const last = await tx.registerSale.aggregate({ where: { storeId, date }, _max: { number: true } });
      return tx.registerSale.create({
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
              taxClass: l.taxClass,
            })),
          },
          tenders: {
            create: settled.map((t) => ({ storeId, kind: t.kind, amount: toDollars(t.amountCents), tendered: toDollars(t.tenderedCents) })),
          },
        },
      });
    });
    return {
      ok: true,
      repeat: false,
      sale: { id, number: sale.number, date, subtotalCents: totals.subtotalCents, taxCents: totals.taxCents, totalCents: totals.totalCents, changeCents: change },
    };
  } catch (e) {
    // The same id arriving twice at the same instant: the second insert
    // loses the race on the primary key. It is the same sale.
    const again = await prisma.registerSale.findUnique({ where: { id } });
    if (again && again.storeId === storeId) {
      return { ok: true, repeat: true, sale: { id, number: again.number, date: again.date, subtotalCents: toCents(again.subtotal), taxCents: toCents(again.tax), totalCents: toCents(again.total), changeCents: change } };
    }
    throw e;
  }
}

export interface DaySummary {
  date: string;
  sales: number;
  voids: number;
  voidCents: number;
  noSales: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  departments: { departmentId: string | null; name: string; code: string; cents: number }[];
  tenders: Record<TenderKind, number>;
}

/** The day so far, the way a register's own report reads. Voids are
    counted and kept out of every money figure. */
export async function daySummary(storeId: string, date: string): Promise<DaySummary> {
  const [sales, events, departments] = await Promise.all([
    prisma.registerSale.findMany({ where: { storeId, date }, include: { lines: true, tenders: true } }),
    prisma.registerEvent.count({ where: { storeId, date, kind: "NO_SALE" } }),
    prisma.department.findMany({ where: { storeId } }),
  ]);
  const done = sales.filter((s) => s.status === "DONE");
  const voided = sales.filter((s) => s.status !== "DONE");
  const byDept = new Map<string, number>();
  const tenders: Record<TenderKind, number> = { cash: 0, card: 0, ebt: 0, check: 0 };
  for (const s of done) {
    for (const l of s.lines) byDept.set(l.departmentId ?? "", (byDept.get(l.departmentId ?? "") ?? 0) + toCents(l.amount));
    for (const t of s.tenders) if (KINDS.includes(t.kind as TenderKind)) tenders[t.kind as TenderKind] += toCents(t.amount);
  }
  const named = new Map(departments.map((d) => [d.id, d]));
  return {
    date,
    sales: done.length,
    voids: voided.length,
    voidCents: voided.reduce((t, s) => t + toCents(s.total), 0),
    noSales: events,
    subtotalCents: done.reduce((t, s) => t + toCents(s.subtotal), 0),
    taxCents: done.reduce((t, s) => t + toCents(s.tax), 0),
    totalCents: done.reduce((t, s) => t + toCents(s.total), 0),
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
  };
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
     is skipped, and said so, rather than invented. */
  const tenderLine = (re: RegExp, not?: RegExp) =>
    lines.find((l) => l.section === "MONEY_IN" && re.test(l.name) && !(not && not.test(l.name)));
  const skipped: string[] = [];
  for (const [kind, re, not, label] of [
    ["cash", /\bcash\b/i, undefined, "Cash"],
    ["card", /credit|card/i, /ebt|gift/i, "Credit Cards"],
    ["ebt", /ebt|food stamp/i, undefined, "EBT"],
    ["check", /\bchecks?\b/i, undefined, "Check"],
  ] as const) {
    const cents = day.tenders[kind];
    if (cents === 0) continue;
    const line = tenderLine(re, not);
    if (line) await set(line.id, line.name, cents);
    else skipped.push(label);
  }

  await prisma.daySheet.upsert({
    where: { storeId_date: { storeId, date } },
    create: { storeId, date, customerCount: day.sales, voidCount: day.voids, voids: toDollars(day.voidCents), noSaleCount: day.noSales, salesTaxOverride: toDollars(day.taxCents) },
    update: { customerCount: day.sales, voidCount: day.voids, voids: toDollars(day.voidCents), noSaleCount: day.noSales, salesTaxOverride: toDollars(day.taxCents) },
  });

  return { day, written, skipped };
}
