import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

const LOTTERY_STATES = ["FL", "GA", "NJ", "PA", "OTHER"] as const;

// Updates store name/legal entity/lottery-state/commission — the header
// inputs (#storeName/#legalEntity) plus the Setup subset from Phase 2.
export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const data: Record<string, string | number> = {};
  if (typeof body?.name === "string") data.name = body.name;
  if (typeof body?.legalEntity === "string") data.legalEntity = body.legalEntity;
  if (typeof body?.lotteryState === "string" && (LOTTERY_STATES as readonly string[]).includes(body.lotteryState)) {
    data.lotteryState = body.lotteryState;
  }
  if (typeof body?.commissionRate === "number") data.commissionRate = body.commissionRate;

  const store = await prisma.store.update({ where: { id: session.storeId }, data });
  return NextResponse.json({ name: store.name, legalEntity: store.legalEntity, lotteryState: store.lotteryState, commissionRate: store.commissionRate });
}
