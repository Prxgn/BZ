import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { serializePosDay } from "@/lib/pos/persist";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  const limit = Math.min(Number(url.searchParams.get("limit")) || 30, 120);

  const days = await prisma.posDay.findMany({
    where: { storeId: session.storeId, ...(date ? { businessDate: date } : {}) },
    include: { departments: true, fuel: true, tenders: true },
    orderBy: { businessDate: "desc" },
    take: limit,
  });

  return NextResponse.json({ days: days.map(serializePosDay) });
}

// A misread import poisons every report that reads it — sales, margin, and
// now tax owed. Without a way to remove one, the only fix is re-importing a
// correct file over the top, which doesn't help when the day shouldn't be
// there at all.
export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  // Scope the delete to the store rather than trusting the id — an id from
  // another tenant must not resolve to a deletable row.
  const existing = await prisma.posDay.findFirst({ where: { id, storeId: session.storeId }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Departments, fuel, and tenders cascade from the schema.
  await prisma.posDay.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
}
