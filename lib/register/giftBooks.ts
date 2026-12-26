import { prisma } from "@/lib/prisma";
import { toCents } from "./cart";
import { LOAD_KINDS, type LoadKind } from "./giftcards";

/* ---------------------------------------------------------
   What the gift card entries on file add up to.

   Apart from giftAdmin.ts because saving a sale needs the same sums: a
   card is spent against what it holds inside the sale's own transaction,
   and one sum read two ways is two answers.
--------------------------------------------------------- */

/** The database, or a transaction on it. */
type Db = Pick<typeof prisma, "giftCardEntry">;

/** What one card holds right now. Voided entries count for nothing. */
export async function giftBalanceOf(db: Db, storeId: string, cardId: string): Promise<number> {
  const sums = await db.giftCardEntry.groupBy({ by: ["kind"], where: { storeId, cardId, voidedAt: null }, _sum: { amount: true } });
  let held = 0;
  for (const s of sums) held += s.kind === "LOAD" ? toCents(s._sum.amount ?? 0) : -toCents(s._sum.amount ?? 0);
  return held;
}

/** What every card of the store holds, by card. */
export async function giftBalances(storeId: string): Promise<Map<string, number>> {
  const sums = await prisma.giftCardEntry.groupBy({ by: ["cardId", "kind"], where: { storeId, voidedAt: null }, _sum: { amount: true } });
  const held = new Map<string, number>();
  for (const s of sums) held.set(s.cardId, (held.get(s.cardId) ?? 0) + (s.kind === "LOAD" ? 1 : -1) * toCents(s._sum.amount ?? 0));
  return held;
}

/**
 * What was put on gift cards, by how it was paid — for one day, or for
 * one cashier's shift. The cash part is in a drawer and has to be in
 * what that drawer is expected to hold.
 */
export async function giftLoadsTaken(storeId: string, of: { date: string } | { shiftId: string }): Promise<Record<LoadKind, number>> {
  const sums = await prisma.giftCardEntry.groupBy({ by: ["tender"], where: { storeId, ...of, kind: "LOAD", voidedAt: null }, _sum: { amount: true } });
  const out: Record<LoadKind, number> = { cash: 0, card: 0, check: 0 };
  for (const s of sums) if ((LOAD_KINDS as readonly string[]).includes(s.tender)) out[s.tender as LoadKind] += toCents(s._sum.amount ?? 0);
  return out;
}
