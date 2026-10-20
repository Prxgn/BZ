import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

// Purchases carry per-department cost/retail lines, so they don't fit the
// generic CRUD factory — the lines have to be replaced atomically with the
// parent or a half-edited invoice ends up in the ledger.

interface LineInput {
  departmentId?: string | null;
  cost?: number;
  retail?: number;
}

function cleanLines(raw: unknown): { departmentId: string | null; cost: number; retail: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l: LineInput) => ({
      departmentId: typeof l?.departmentId === "string" && l.departmentId ? l.departmentId : null,
      cost: Number(l?.cost) || 0,
      retail: Number(l?.retail) || 0,
    }))
    .filter((l) => l.departmentId || l.cost || l.retail);
}

const MAX_AMOUNT = 10_000_000;

/** How the invoice was settled. Bounded the same way every money field in
    the app is — a scanner typing into whatever box has focus once put a
    barcode into a store's opening figure. */
function payments(b: Record<string, unknown> | null) {
  const n = (k: string) => {
    const v = Number(b?.[k]) || 0;
    return Math.min(Math.max(v, 0), MAX_AMOUNT);
  };
  return {
    paidCash: n("paidCash"),
    paidCard: n("paidCard"),
    paidCheck: n("paidCheck"),
    paidEft: n("paidEft"),
    checkNo: String(b?.checkNo ?? "").slice(0, 40),
    eftDate: typeof b?.eftDate === "string" && b.eftDate ? b.eftDate : null,
    dueDate: typeof b?.dueDate === "string" && b.dueDate ? b.dueDate : null,
  };
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  const rows = await prisma.purchase.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    include: { vendor: true, lines: { include: { department: true } } },
    orderBy: { date: "desc" },
  });
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const row = await prisma.purchase.create({
    data: {
      storeId: session.storeId,
      date,
      vendorId: typeof body?.vendorId === "string" && body.vendorId ? body.vendorId : null,
      invoiceNo: String(body?.invoiceNo ?? "").trim(),
      paidBy: String(body?.paidBy ?? "account"),
      notes: String(body?.notes ?? "").trim(),
      ...payments(body),
      lines: { create: cleanLines(body?.lines) },
    },
    include: { vendor: true, lines: { include: { department: true } } },
  });
  return NextResponse.json({ row });
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : null;
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.purchase.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const lines = cleanLines(body?.lines);
  const [, row] = await prisma.$transaction([
    prisma.purchaseLine.deleteMany({ where: { purchaseId: id } }),
    prisma.purchase.update({
      where: { id },
      data: {
        ...(typeof body?.date === "string" ? { date: body.date } : {}),
        vendorId: typeof body?.vendorId === "string" && body.vendorId ? body.vendorId : null,
        invoiceNo: String(body?.invoiceNo ?? "").trim(),
        paidBy: String(body?.paidBy ?? "account"),
        notes: String(body?.notes ?? "").trim(),
        ...payments(body),
        lines: { create: lines },
      },
      include: { vendor: true, lines: { include: { department: true } } },
    }),
  ]);

  return NextResponse.json({ row });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.purchase.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.purchase.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
