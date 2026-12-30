import { prisma } from "@/lib/prisma";
import type { Plan } from "./loyalty";

/* ---------------------------------------------------------
   What the points on file add up to, and the store's plan.

   Apart from loyaltyAdmin.ts because saving a sale needs the same sums:
   points are spent against what a member holds inside the sale's own
   transaction, and one sum read two ways is two answers.
--------------------------------------------------------- */

/** The database, or a transaction on it. */
type Db = Pick<typeof prisma, "loyaltyEntry">;

/** What one member holds right now. Voided entries count for nothing. */
export async function pointsOf(db: Db, storeId: string, memberId: string): Promise<number> {
  const sum = await db.loyaltyEntry.aggregate({ where: { storeId, memberId, voidedAt: null }, _sum: { points: true } });
  return sum._sum.points ?? 0;
}

/** What each of these members holds. */
export async function pointsByMember(storeId: string, memberIds: string[]): Promise<Map<string, number>> {
  if (memberIds.length === 0) return new Map();
  const sums = await prisma.loyaltyEntry.groupBy({ by: ["memberId"], where: { storeId, memberId: { in: memberIds }, voidedAt: null }, _sum: { points: true } });
  return new Map(sums.map((s) => [s.memberId, s._sum.points ?? 0]));
}

/** The store's plan as it is on file, or null where the owner has never set one. */
export async function planFor(storeId: string): Promise<Plan | null> {
  const row = await prisma.loyaltyPlan.findUnique({ where: { storeId } });
  return row ? { active: row.active, pointsPerDollar: row.pointsPerDollar, rewardPoints: row.rewardPoints, rewardCents: row.rewardCents } : null;
}
