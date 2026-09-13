import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

export async function PATCH(request: Request, ctx: RouteContext<"/api/lottery/settlements/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const { id } = await ctx.params;

  const existing = await prisma.settlementAdjustment.findFirst({ where: { id, storeId: session.storeId } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const settled = typeof body?.settled === "boolean" ? body.settled : !existing.settled;

  const updated = await prisma.settlementAdjustment.update({ where: { id }, data: { settled } });
  return NextResponse.json({ id: updated.id, start: updated.start, end: updated.end, amount: updated.amount, note: updated.note, settled: updated.settled });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/lottery/settlements/[id]">) {
  const { session, response } = await requireSession(_request);
  if (!session) return response;
  const { id } = await ctx.params;

  const existing = await prisma.settlementAdjustment.findFirst({ where: { id, storeId: session.storeId } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.settlementAdjustment.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
