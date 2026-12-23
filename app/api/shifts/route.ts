import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { ownedElsewhere, refusal } from "@/lib/modules/refusal";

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

  const cashierId = typeof body?.cashierId === "string" && body.cashierId ? body.cashierId : null;
  if (cashierId && !(await prisma.cashier.findFirst({ where: { id: cashierId, storeId: session.storeId }, select: { id: true } }))) {
    return NextResponse.json({ error: ownedElsewhere.error }, { status: ownedElsewhere.status });
  }

  const values = {
    cashierId,
    ...(typeof body?.notes === "string" ? { notes: body.notes.trim() } : {}),
    expectedCash,
    overShort,
    ...data,
  };
  const spot = { storeId: session.storeId, date, shiftNumber };

  /* Which shift is meant is said by its id, never by its number. The form
     saves itself, and going by number alone the second till to type "1"
     would write over the first one's count without either being told. */
  const id = typeof body?.id === "string" ? body.id : null;
  try {
    if (id) {
      const mine = await prisma.shift.findUnique({ where: { id }, select: { storeId: true } });
      if (mine && mine.storeId !== session.storeId) return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (!mine && (request.method === "PATCH" || !recordId(id))) {
        return NextResponse.json({ error: "This was deleted on another device." }, { status: 404 });
      }
      const holder = await prisma.shift.findUnique({ where: { storeId_date_shiftNumber: spot }, select: { id: true } });
      if (holder && holder.id !== id) {
        return NextResponse.json(
          { error: `Shift ${shiftNumber} is already on this day. Use Edit in the list to change it, or another number here.` },
          { status: 409 }
        );
      }
      const row = mine
        ? await prisma.shift.update({ where: { id }, data: { date, shiftNumber, ...values }, include: { cashier: true } })
        : await prisma.shift.create({ data: { id, ...spot, ...values }, include: { cashier: true } });
      return NextResponse.json({ row });
    }

    // A page opened before shifts had ids. It asked first, with a button.
    const row = await prisma.shift.upsert({
      where: { storeId_date_shiftNumber: spot },
      create: { ...spot, ...values },
      update: values,
      include: { cashier: true },
    });
    return NextResponse.json({ row });
  } catch (e) {
    const no = refusal(e);
    if (!no) throw e;
    return NextResponse.json({ error: no.error }, { status: no.status });
  }
}

/** Changing one already on file: the same write, found by its id. */
export const PATCH = POST;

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
