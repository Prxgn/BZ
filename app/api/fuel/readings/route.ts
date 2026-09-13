import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

// Book gallons = opening + delivered - sold. Variance is what the tank
// actually holds against that. Computed here, not client-side, for the
// same reason as shift over/short.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  const rows = await prisma.tankReading.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    include: { tank: true },
    orderBy: [{ date: "desc" }],
    take: 120,
  });
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  const tankId = typeof body?.tankId === "string" ? body.tankId : "";
  if (!date || !tankId) return NextResponse.json({ error: "date and tankId are required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const tank = await prisma.fuelTank.findUnique({ where: { id: tankId }, select: { storeId: true } });
  if (!tank || tank.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const n = (k: string) => Number(body?.[k]) || 0;
  const book = n("openGallons") + n("deliveredGallons") - n("soldGallons");
  const variance = n("actualGallons") - book;

  const data = {
    openGallons: n("openGallons"),
    deliveredGallons: n("deliveredGallons"),
    soldGallons: n("soldGallons"),
    actualGallons: n("actualGallons"),
    variance,
    notes: String(body?.notes ?? "").trim(),
  };

  const row = await prisma.tankReading.upsert({
    where: { storeId_tankId_date: { storeId: session.storeId, tankId, date } },
    create: { storeId: session.storeId, tankId, date, ...data },
    update: data,
    include: { tank: true },
  });

  return NextResponse.json({ row });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.tankReading.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.tankReading.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
