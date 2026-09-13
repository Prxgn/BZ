import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// Store identity, reachable from anywhere. This used to live only in a modal
// inside the Lottery module, which meant a store that doesn't sell lottery had
// no way to set its own name.
const LOTTERY_STATES = ["FL", "GA", "NJ", "PA", "OTHER"] as const;

const SELECT = { name: true, legalEntity: true, lotteryState: true, commissionRate: true, vendingMachines: true } as const;

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const store = await prisma.store.findUniqueOrThrow({ where: { id: session.storeId }, select: SELECT });
  return NextResponse.json(store);
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const data: Record<string, string | number> = {};

  if (typeof body?.name === "string") data.name = body.name.trim().slice(0, 60);
  if (typeof body?.legalEntity === "string") data.legalEntity = body.legalEntity.trim().slice(0, 80);
  if (typeof body?.lotteryState === "string") {
    if (!(LOTTERY_STATES as readonly string[]).includes(body.lotteryState)) {
      return NextResponse.json({ error: "Unknown lottery state" }, { status: 400 });
    }
    data.lotteryState = body.lotteryState;
  }
  if (typeof body?.commissionRate === "number") {
    // Stored as a fraction (0.05 = 5%). A value above 1 is someone typing a
    // percent into a fraction field, which would 100x every commission figure.
    if (body.commissionRate < 0 || body.commissionRate > 1) {
      return NextResponse.json({ error: "Commission must be between 0 and 1 (0.05 = 5%)" }, { status: 400 });
    }
    data.commissionRate = body.commissionRate;
  }

  if (typeof body?.vendingMachines === "number") {
    const n = Math.round(body.vendingMachines);
    if (n < 1 || n > 20) {
      return NextResponse.json({ error: "Vending machines must be between 1 and 20" }, { status: 400 });
    }
    data.vendingMachines = n;
  }

  const store = await prisma.store.update({ where: { id: session.storeId }, data, select: SELECT });
  return NextResponse.json(store);
}
