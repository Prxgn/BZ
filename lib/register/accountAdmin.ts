import { prisma } from "@/lib/prisma";
import { recordId } from "@/lib/recordId";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { toCents, toDollars } from "./cart";
import { PAY_KINDS, accountName, limitCentsOf, paymentProblem, statement, type EntryKind, type PayKind } from "./accounts";
import { owedByAccount, owedCentsOf } from "./accountBooks";
import { currentShift, type Who } from "./server";

/* ---------------------------------------------------------
   House accounts: who has one, what they owe, and paying it down.

   A CHARGE is only ever written by saveSale, in the sale's own
   transaction — there is no way here to make somebody owe money. What
   this file writes is the accounts themselves (the owner's) and payments
   (anybody at the till: taking money is a cashier's job).
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

export interface AccountRow {
  id: string;
  name: string;
  phone: string;
  /** 0 is no limit. */
  limitCents: number;
  owedCents: number;
  active: boolean;
}

/**
 * The store's accounts with what each owes. The till gets the open ones;
 * the owner gets them all, because a closed account can still owe money.
 */
export async function accounts(storeId: string, all = false): Promise<AccountRow[]> {
  const [rows, owed] = await Promise.all([
    prisma.houseAccount.findMany({ where: { storeId, ...(all ? {} : { active: true }) }, orderBy: { name: "asc" } }),
    owedByAccount(storeId),
  ]);
  return rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, limitCents: toCents(r.limit), owedCents: owed.get(r.id) ?? 0, active: r.active }));
}

/** Open an account, or change one. The owner's: a limit is the store's money. */
export async function saveAccount(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" && body.id ? body.id : null;
  const name = accountName(body?.name);
  if (!name) return bad("Whose account is it?");
  const limitCents = limitCentsOf(body?.limit);
  if (limitCents === null) return bad("That limit isn't an amount.");
  const phone = typeof body?.phone === "string" ? body.phone.trim().slice(0, 30) : "";
  const active = body?.active !== false;

  if (id) {
    const mine = await prisma.houseAccount.findFirst({ where: { id, storeId }, select: { id: true } });
    if (!mine) return bad("That account isn't this store's.", 404);
  }
  // "Dave" and "dave" are one customer, and two accounts for one customer
  // is how half of what they owe goes missing.
  const same = await prisma.houseAccount.findFirst({ where: { storeId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
  if (same) return bad(`There is already an account for ${same.name}.`, 409);

  const data = { name, phone, limit: toDollars(limitCents), active };
  if (id) {
    await prisma.houseAccount.updateMany({ where: { id, storeId }, data });
    return { ok: true, id };
  }
  const made = await prisma.houseAccount.create({ data: { storeId, ...data } });
  return { ok: true, id: made.id };
}

export type PaymentResult = { ok: true; repeat: boolean; name: string; paidCents: number; owedCents: number } | Bad;

/**
 * A customer pays down what they owe.
 *
 * The payment carries an id chosen by the till, like a sale, so a press
 * sent twice over a bad connection is one payment. How much is owed is
 * read behind the store's lock, in the same transaction that writes the
 * payment: two tills taking the same last $20 would otherwise both be
 * told it was owed. Cash is filed against the cashier's own open shift —
 * looked up, never sent — because that is whose drawer it went into.
 */
export async function takePayment(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<PaymentResult> {
  const id = recordId(body?.id);
  if (!id) return bad("That payment has no id.");
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return bad("That isn't a day.");
  const accountId = typeof body?.accountId === "string" ? body.accountId : "";
  // A closed account can still be paid off; it only cannot be charged.
  const account = accountId ? await prisma.houseAccount.findFirst({ where: { id: accountId, storeId }, select: { id: true, name: true } }) : null;
  if (!account) return bad("That account isn't this store's.", 404);
  const tender = PAY_KINDS.find((k) => k === body?.tender);
  if (!tender) return bad("Cash, card or check?");
  const cents = Math.round(Number(body?.cents));

  const existing = await prisma.accountEntry.findUnique({ where: { id } });
  if (existing) {
    // Somebody else's id is not found, not "already taken".
    if (existing.storeId !== storeId || existing.accountId !== account.id) return bad("Not found", 404);
    return { ok: true, repeat: true, name: account.name, paidCents: toCents(existing.amount), owedCents: await owedCentsOf(prisma, storeId, account.id) };
  }

  const shift = await currentShift(storeId, who.userId);
  // Cash with no shift open is cash in no drawer anybody will count.
  if (tender === "cash" && !shift) return bad("Start your shift first. Cash has to go into a drawer that gets counted.", 409);
  try {
    const owedAfter = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const owed = await owedCentsOf(tx, storeId, account.id);
      const why = paymentProblem(owed, cents);
      if (why) throw new Refused(why);
      await tx.accountEntry.create({
        data: { id, storeId, accountId: account.id, date, kind: "PAYMENT", amount: toDollars(cents), tender, userId: who.userId, cashier: who.cashier, shiftId: shift?.id ?? null },
      });
      return owed - cents;
    });
    return { ok: true, repeat: false, name: account.name, paidCents: cents, owedCents: owedAfter };
  } catch (e) {
    if (e instanceof Refused) return bad(e.message, 409);
    // The same id arriving twice at the same instant: it is the same payment.
    const again = await prisma.accountEntry.findUnique({ where: { id } });
    if (again && again.storeId === storeId && again.accountId === account.id) {
      return { ok: true, repeat: true, name: account.name, paidCents: toCents(again.amount), owedCents: await owedCentsOf(prisma, storeId, account.id) };
    }
    throw e;
  }
}

class Refused extends Error {}

export interface StatementLine {
  id: string;
  kind: EntryKind;
  cents: number;
  voided: boolean;
  at: string;
  date: string;
  tender: PayKind | "";
  cashier: string;
  /** The receipt a charge came from. */
  receipt: number | null;
  owedCents: number;
}

/** How far back a statement shows. What is owed still counts everything. */
export const STATEMENT_ROWS = 300;

/** One account's statement, newest first, each line with what was owed after it. */
export async function statementFor(storeId: string, accountId: string): Promise<{ ok: true; account: AccountRow; lines: StatementLine[]; more: boolean } | Bad> {
  const account = await prisma.houseAccount.findFirst({ where: { id: accountId, storeId } });
  if (!account) return bad("That account isn't this store's.", 404);
  const [rows, owed] = await Promise.all([
    prisma.accountEntry.findMany({ where: { storeId, accountId: account.id }, orderBy: { createdAt: "desc" }, take: STATEMENT_ROWS + 1 }),
    owedCentsOf(prisma, storeId, account.id),
  ]);
  const more = rows.length > STATEMENT_ROWS;
  const shown = rows.slice(0, STATEMENT_ROWS);
  const saleIds = shown.flatMap((r) => (r.saleId ? [r.saleId] : []));
  const sales = saleIds.length ? await prisma.registerSale.findMany({ where: { storeId, id: { in: saleIds } }, select: { id: true, number: true } }) : [];
  const numberOf = new Map(sales.map((s) => [s.id, s.number]));
  const entries = shown.map((r) => ({
    id: r.id,
    kind: (r.kind === "PAYMENT" ? "PAYMENT" : "CHARGE") as EntryKind,
    cents: toCents(r.amount),
    voided: r.voidedAt !== null,
    at: r.createdAt.toISOString(),
    date: r.date,
    tender: ((PAY_KINDS as readonly string[]).includes(r.tender) ? r.tender : "") as PayKind | "",
    cashier: r.cashier,
    receipt: r.saleId ? (numberOf.get(r.saleId) ?? null) : null,
  }));
  /* The running figure is counted forward from the oldest line shown, so
     it has to start from what was owed before that line — which is what
     is owed now, less everything shown. */
  const ran = statement(entries);
  const shift = owed - (ran.length ? ran[ran.length - 1].owedCents : 0);
  return {
    ok: true,
    account: { id: account.id, name: account.name, phone: account.phone, limitCents: toCents(account.limit), owedCents: owed, active: account.active },
    lines: ran.map((r) => ({ ...r.entry, owedCents: r.owedCents + shift })).reverse(),
    more,
  };
}

/**
 * Take a payment back: keyed against the wrong customer, or for the
 * wrong amount. Kept and stamped, never deleted. Payments only — a
 * charge is undone by voiding its sale, which is where the goods are.
 */
export async function voidPayment(storeId: string, who: Who, id: string): Promise<{ ok: true; accountId: string } | Bad> {
  const entry = await prisma.accountEntry.findFirst({ where: { id, storeId } });
  if (!entry) return bad("That payment isn't this store's.", 404);
  if (entry.kind !== "PAYMENT") return bad("A charge is taken back by voiding its sale.", 409);
  const done = await prisma.accountEntry.updateMany({ where: { id, storeId, kind: "PAYMENT", voidedAt: null }, data: { voidedAt: new Date(), voidedBy: who.cashier.slice(0, 80) } });
  if (done.count === 0) return bad("That payment was already taken back.", 409);
  return { ok: true, accountId: entry.accountId };
}
