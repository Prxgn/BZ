import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

interface LineIn { description?: string; amount?: number }

function cleanLines(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l: LineIn) => ({
      description: String(l?.description ?? "").trim(),
      amount: Number(l?.amount) || 0,
    }))
    .filter((l) => l.description || l.amount);
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const rows = await prisma.jobberEft.findMany({
    where: { storeId: session.storeId },
    include: { jobber: true, lines: true },
    orderBy: { draftDate: "desc" },
    take: 60,
  });
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const draftDate = typeof body?.draftDate === "string" ? body.draftDate : "";
  if (!draftDate) return NextResponse.json({ error: "draftDate is required" }, { status: 400 });

  const row = await prisma.jobberEft.create({
    data: {
      storeId: session.storeId,
      jobberId: typeof body?.jobberId === "string" && body.jobberId ? body.jobberId : null,
      draftDate,
      refNumber: String(body?.refNumber ?? "").trim(),
      amount: Number(body?.amount) || 0,
      creditsApplied: Number(body?.creditsApplied) || 0,
      notes: String(body?.notes ?? "").trim(),
      lines: { create: cleanLines(body?.lines) },
    },
    include: { jobber: true, lines: true },
  });
  return NextResponse.json({ row });
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : null;
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.jobberEft.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const row = await prisma.jobberEft.update({
    where: { id },
    data: { reconciled: Boolean(body?.reconciled) },
    include: { jobber: true, lines: true },
  });
  return NextResponse.json({ row });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const existing = await prisma.jobberEft.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.jobberEft.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
