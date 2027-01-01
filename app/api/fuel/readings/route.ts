import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { refusal } from "@/lib/modules/refusal";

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
    ...(typeof body?.notes === "string" ? { notes: body.notes.trim() } : {}),
  };

  const spot = { storeId: session.storeId, tankId, date };

  /* By id, for the same reason as a shift: a form that saves itself must
     never land on a reading somebody else took of the same tank. */
  const id = typeof body?.id === "string" ? body.id : null;
  try {
    if (id) {
      const mine = await prisma.tankReading.findUnique({ where: { id }, select: { storeId: true } });
      if (mine && mine.storeId !== session.storeId) return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (!mine && (request.method === "PATCH" || !recordId(id))) {
        return NextResponse.json({ error: "This was deleted on another device." }, { status: 404 });
      }
      const holder = await prisma.tankReading.findUnique({ where: { storeId_tankId_date: spot }, select: { id: true } });
      if (holder && holder.id !== id) {
        return NextResponse.json(
          { error: "That tank already has a reading for this day. Reload the page and it will be on the tank's card." },
          { status: 409 }
        );
      }
      const row = mine
        ? await prisma.tankReading.update({ where: { id }, data: { tankId, date, ...data }, include: { tank: true } })
        : await prisma.tankReading.create({ data: { id, ...spot, ...data }, include: { tank: true } });
      return NextResponse.json({ row });
    }

    // A page opened before readings had ids. It asked first, with a button.
    const row = await prisma.tankReading.upsert({
      where: { storeId_tankId_date: spot },
      create: { ...spot, ...data },
      update: data,
      include: { tank: true },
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

  const existing = await prisma.tankReading.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.tankReading.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
