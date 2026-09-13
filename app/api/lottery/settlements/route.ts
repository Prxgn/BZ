import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// Add a manual settlement adjustment — mirrors submitSettlementAdd().
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const start = typeof body?.start === "string" ? body.start : "";
  const end = typeof body?.end === "string" ? body.end : "";
  const amount = Number(body?.amount) || 0;
  const note = typeof body?.note === "string" ? body.note : "";
  if (!start || !end) return NextResponse.json({ error: "Pick a start and end date" }, { status: 400 });

  const adj = await prisma.settlementAdjustment.create({
    data: { storeId: session.storeId, start, end, amount, note, settled: false },
  });

  return NextResponse.json({ id: adj.id, start: adj.start, end: adj.end, amount: adj.amount, note: adj.note, settled: adj.settled }, { status: 201 });
}
