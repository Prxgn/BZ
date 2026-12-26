import { prisma } from "@/lib/prisma";
import { toCents } from "./cart";
import { PAY_KINDS, type PayKind } from "./accounts";

/* ---------------------------------------------------------
   What the account entries on file add up to.

   Apart from accountAdmin.ts because saving a sale needs the same sums:
   a charge is checked against what is owed inside the sale's own
   transaction, and one sum read two ways is two answers.
--------------------------------------------------------- */

/** The database, or a transaction on it. */
type Db = Pick<typeof prisma, "accountEntry">;

/** What one account owes right now. Voided entries count for nothing. */
export async function owedCentsOf(db: Db, storeId: string, accountId: string): Promise<number> {
  const sums = await db.accountEntry.groupBy({ by: ["kind"], where: { storeId, accountId, voidedAt: null }, _sum: { amount: true } });
  let owed = 0;
  for (const s of sums) owed += s.kind === "CHARGE" ? toCents(s._sum.amount ?? 0) : -toCents(s._sum.amount ?? 0);
  return owed;
}

/** What every account of the store owes, by account. */
export async function owedByAccount(storeId: string): Promise<Map<string, number>> {
  const sums = await prisma.accountEntry.groupBy({ by: ["accountId", "kind"], where: { storeId, voidedAt: null }, _sum: { amount: true } });
  const owed = new Map<string, number>();
  for (const s of sums) owed.set(s.accountId, (owed.get(s.accountId) ?? 0) + (s.kind === "CHARGE" ? 1 : -1) * toCents(s._sum.amount ?? 0));
  return owed;
}

/**
 * What was taken in payments on accounts, by how it was paid — for one
 * day, or for one cashier's shift. The cash part is in a drawer and has
 * to be in what that drawer is expected to hold.
 */
export async function paymentsTaken(storeId: string, of: { date: string } | { shiftId: string }): Promise<Record<PayKind, number>> {
  const sums = await prisma.accountEntry.groupBy({ by: ["tender"], where: { storeId, ...of, kind: "PAYMENT", voidedAt: null }, _sum: { amount: true } });
  const out: Record<PayKind, number> = { cash: 0, card: 0, check: 0 };
  for (const s of sums) if ((PAY_KINDS as readonly string[]).includes(s.tender)) out[s.tender as PayKind] += toCents(s._sum.amount ?? 0);
  return out;
}
