import { prisma } from "@/lib/prisma";
import { recordId } from "@/lib/recordId";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { toCents, toDollars } from "./cart";
import { LOAD_KINDS, cardCode, cardTail, giftHistory, loadProblem, unloadProblem, type GiftKind, type LoadKind } from "./giftcards";
import { giftBalanceOf, giftBalances } from "./giftBooks";
import { currentShift, type Who } from "./server";

/* ---------------------------------------------------------
   Gift cards: putting money on one, what each holds, and its history.

   A REDEEM is only ever written by saveSale, in the sale's own
   transaction — there is no way here to spend a card. What this file
   writes is money going ON a card (anybody at the till: taking money is
   a cashier's job), and the owner's two corrections: taking a wrongly
   keyed load back, and turning a lost card off.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

export interface CardRow {
  id: string;
  code: string;
  balanceCents: number;
  active: boolean;
  createdAt: string;
}

/** Every card of the store with what it holds. The owner's: it is a list of the store's debts. */
export async function cards(storeId: string): Promise<CardRow[]> {
  const [rows, held] = await Promise.all([prisma.giftCard.findMany({ where: { storeId }, orderBy: { createdAt: "desc" } }), giftBalances(storeId)]);
  return rows.map((r) => ({ id: r.id, code: r.code, balanceCents: held.get(r.id) ?? 0, active: r.active, createdAt: r.createdAt.toISOString() }));
}

export type Looked = { ok: true; found: boolean; code: string; tail: string; balanceCents: number; active: boolean } | Bad;

/**
 * What one card holds, by the number on it. A number nobody has put
 * money on is not an error here — it is a new card — so the answer says
 * `found: false` and the till decides what that means.
 */
export async function lookUp(storeId: string, raw: unknown): Promise<Looked> {
  const code = cardCode(raw);
  if (!code) return bad("That isn't a card number. Scan the card, or type the number on it.");
  const card = await prisma.giftCard.findUnique({ where: { storeId_code: { storeId, code } }, select: { id: true, active: true } });
  if (!card) return { ok: true, found: false, code, tail: cardTail(code), balanceCents: 0, active: true };
  return { ok: true, found: true, code, tail: cardTail(code), balanceCents: await giftBalanceOf(prisma, storeId, card.id), active: card.active };
}

export type LoadResult = { ok: true; repeat: boolean; tail: string; loadedCents: number; balanceCents: number } | Bad;

/**
 * Money goes on a card: a new card is sold, or more is added to one.
 *
 * The load carries an id chosen by the till, like a sale, so a press
 * sent twice over a bad connection is one load. The card is found — or,
 * the first time, made — and what it holds is read behind the store's
 * lock, in the same transaction that writes the load: two tills selling
 * the same new card would otherwise each make one. Cash is filed against
 * the cashier's own open shift — looked up, never sent — because that is
 * whose drawer it went into.
 */
export async function loadCard(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<LoadResult> {
  const id = recordId(body?.id);
  if (!id) return bad("That load has no id.");
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return bad("That isn't a day.");
  const code = cardCode(body?.code);
  if (!code) return bad("That isn't a card number. Scan the card, or type the number on it.");
  const tender = LOAD_KINDS.find((k) => k === body?.tender);
  if (!tender) return bad("Cash, card or check?");
  const cents = Math.round(Number(body?.cents));
  const tail = cardTail(code);

  const sameLoad = async (): Promise<LoadResult | null> => {
    const existing = await prisma.giftCardEntry.findUnique({ where: { id }, include: { card: { select: { code: true } } } });
    if (!existing) return null;
    // Somebody else's id, or this id against another card, is not found, not "already taken".
    if (existing.storeId !== storeId || existing.card.code !== code || existing.kind !== "LOAD") return bad("Not found", 404);
    return { ok: true, repeat: true, tail, loadedCents: toCents(existing.amount), balanceCents: await giftBalanceOf(prisma, storeId, existing.cardId) };
  };
  const before = await sameLoad();
  if (before) return before;

  const shift = await currentShift(storeId, who.userId);
  // Cash with no shift open is cash in no drawer anybody will count.
  if (tender === "cash" && !shift) return bad("Start your shift first. Cash has to go into a drawer that gets counted.", 409);
  try {
    const after = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const card = (await tx.giftCard.findUnique({ where: { storeId_code: { storeId, code } } })) ?? (await tx.giftCard.create({ data: { storeId, code } }));
      const held = await giftBalanceOf(tx, storeId, card.id);
      const why = loadProblem({ active: card.active, balanceCents: held }, cents);
      // Thrown, so a card made a moment ago for a load that is refused is not kept either.
      if (why) throw new Refused(why);
      await tx.giftCardEntry.create({
        data: { id, storeId, cardId: card.id, date, kind: "LOAD", amount: toDollars(cents), tender, userId: who.userId, cashier: who.cashier, shiftId: shift?.id ?? null },
      });
      return held + cents;
    });
    return { ok: true, repeat: false, tail, loadedCents: cents, balanceCents: after };
  } catch (e) {
    if (e instanceof Refused) return bad(e.message, 409);
    // The same id arriving twice at the same instant: it is the same load.
    const again = await sameLoad();
    if (again) return again;
    throw e;
  }
}

class Refused extends Error {}

export interface HistoryLine {
  id: string;
  kind: GiftKind;
  cents: number;
  voided: boolean;
  at: string;
  date: string;
  tender: LoadKind | "";
  cashier: string;
  /** The receipt a card was spent on. */
  receipt: number | null;
  balanceCents: number;
}

/** How far back a card's history shows. What it holds still counts everything. */
export const HISTORY_ROWS = 300;

/** One card's history, newest first, each line with what the card held after it. */
export async function historyFor(storeId: string, cardId: string): Promise<{ ok: true; card: CardRow; lines: HistoryLine[]; more: boolean } | Bad> {
  const card = await prisma.giftCard.findFirst({ where: { id: cardId, storeId } });
  if (!card) return bad("That card isn't this store's.", 404);
  const [rows, held] = await Promise.all([
    prisma.giftCardEntry.findMany({ where: { storeId, cardId: card.id }, orderBy: { createdAt: "desc" }, take: HISTORY_ROWS + 1 }),
    giftBalanceOf(prisma, storeId, card.id),
  ]);
  const more = rows.length > HISTORY_ROWS;
  const shown = rows.slice(0, HISTORY_ROWS);
  const saleIds = shown.flatMap((r) => (r.saleId ? [r.saleId] : []));
  const sales = saleIds.length ? await prisma.registerSale.findMany({ where: { storeId, id: { in: saleIds } }, select: { id: true, number: true } }) : [];
  const numberOf = new Map(sales.map((s) => [s.id, s.number]));
  const entries = shown.map((r) => ({
    id: r.id,
    kind: (r.kind === "LOAD" ? "LOAD" : "REDEEM") as GiftKind,
    cents: toCents(r.amount),
    voided: r.voidedAt !== null,
    at: r.createdAt.toISOString(),
    date: r.date,
    tender: ((LOAD_KINDS as readonly string[]).includes(r.tender) ? r.tender : "") as LoadKind | "",
    cashier: r.cashier,
    receipt: r.saleId ? (numberOf.get(r.saleId) ?? null) : null,
  }));
  /* The running figure is counted forward from the oldest line shown, so
     it has to start from what the card held before that line — which is
     what it holds now, less everything shown. */
  const ran = giftHistory(entries);
  const shift = held - (ran.length ? ran[ran.length - 1].balanceCents : 0);
  return {
    ok: true,
    card: { id: card.id, code: card.code, balanceCents: held, active: card.active, createdAt: card.createdAt.toISOString() },
    lines: ran.map((r) => ({ ...r.entry, balanceCents: r.balanceCents + shift })).reverse(),
    more,
  };
}

/**
 * Take a load back: keyed for the wrong amount, or onto the wrong card.
 * Kept and stamped, never deleted. Loads only — a card that was spent
 * gets its money back when the sale is voided, which is where the goods
 * are. And only while the money is still on the card, which is read
 * behind the store's lock: the card could be at a till this second.
 */
export async function voidLoad(storeId: string, who: Who, id: string): Promise<{ ok: true; cardId: string } | Bad> {
  const entry = await prisma.giftCardEntry.findFirst({ where: { id, storeId } });
  if (!entry) return bad("That isn't this store's.", 404);
  if (entry.kind !== "LOAD") return bad("Money spent from a card comes back when its sale is voided.", 409);
  // Said first, and plainly: after a load is taken back the card holds
  // less than it, and "already spent" would be the wrong story.
  if (entry.voidedAt) return bad("That was already taken back.", 409);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const why = unloadProblem(await giftBalanceOf(tx, storeId, entry.cardId), toCents(entry.amount));
      if (why) throw new Refused(why);
      const done = await tx.giftCardEntry.updateMany({ where: { id, storeId, kind: "LOAD", voidedAt: null }, data: { voidedAt: new Date(), voidedBy: who.cashier.slice(0, 80) } });
      if (done.count === 0) throw new Refused("That was already taken back.");
    });
  } catch (e) {
    if (e instanceof Refused) return bad(e.message, 409);
    throw e;
  }
  return { ok: true, cardId: entry.cardId };
}

/** Turn a card off — lost, or stolen — or back on. What it holds stays on it either way. */
export async function setCardActive(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" ? body.id : "";
  if (typeof body?.active !== "boolean") return bad("On or off?");
  const done = await prisma.giftCard.updateMany({ where: { id, storeId }, data: { active: body.active } });
  if (done.count === 0) return bad("That card isn't this store's.", 404);
  return { ok: true, id };
}
