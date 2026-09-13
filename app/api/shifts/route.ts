import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

// Expected cash is derived server-side rather than trusted from the
// client: it's the number the whole over/short calculation rests on, and
// a browser shouldn't be able to assert a shift balanced when it didn't.
function reconcile(b: Record<string, unknown>) {
  const n = (k: string) => Number(b?.[k]) || 0;
  const expected = n("openingFloat") + n("posCashSales") - n("safeDrops") - n("payouts") - n("lotteryPaid");
  return { expectedCash: expected, overShort: n("cashCounted") - expected };
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const date = p.get("date");
  const rows = await prisma.shift.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    include: { cashier: true },
    orderBy: [{ date: "desc" }, { shiftNumber: "asc" }],
    take: 120,
  });
  return NextResponse.json({ rows });
}

const FIELDS = ["openingFloat", "posCashSales", "cashCounted", "safeDrops", "payouts", "lotteryPaid"] as const;

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  for (const f of FIELDS) data[f] = Number(body?.[f]) || 0;

  const shiftNumber = Math.max(1, Math.round(Number(body?.shiftNumber) || 1));
  const { expectedCash, overShort } = reconcile(body ?? {});

  const row = await prisma.shift.upsert({
    where: { storeId_date_shiftNumber: { storeId: session.storeId, date, shiftNumber } },
    create: {
      storeId: session.storeId,
      date,
      shiftNumber,
      cashierId: typeof body?.cashierId === "string" && body.cashierId ? body.cashierId : null,
      notes: String(body?.notes ?? "").trim(),
      expectedCash,
      overShort,
      ...data,
    },
    update: {
      cashierId: typeof body?.cashierId === "string" && body.cashierId ? body.cashierId : null,
      notes: String(body?.notes ?? "").trim(),
      expectedCash,
      overShort,
      ...data,
    },
    include: { cashier: true },
  });

  return NextResponse.json({ row });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.shift.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.shift.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
