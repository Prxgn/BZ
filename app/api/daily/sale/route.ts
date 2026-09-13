import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

// One close-out per store per day, so this upserts on date rather than
// creating duplicates when a manager saves the same day twice.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  if (date) {
    const row = await prisma.dailySale.findUnique({
      where: { storeId_date: { storeId: session.storeId, date } },
    });
    return NextResponse.json({ row });
  }
  const rows = await prisma.dailySale.findMany({
    where: { storeId: session.storeId },
    orderBy: { date: "desc" },
    take: 60,
  });
  return NextResponse.json({ rows });
}

const NUM = ["insideSales", "fuelSales", "salesTax", "cashCounted", "bankDeposit", "creditCards", "cashPaidOuts", "otherIncome"] as const;

export async function PUT(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const data: Record<string, unknown> = { notes: String(body?.notes ?? "").trim() };
  for (const f of NUM) data[f] = Number(body?.[f]) || 0;
  data.customerCount = Math.round(Number(body?.customerCount) || 0);

  const row = await prisma.dailySale.upsert({
    where: { storeId_date: { storeId: session.storeId, date } },
    create: { storeId: session.storeId, date, ...data },
    update: data,
  });
  return NextResponse.json({ row });
}

// A close-out entered against the wrong date skews every report that reads it,
// and re-saving can't fix a day that shouldn't exist at all.
export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });

  // Keyed on the store's own compound unique, so a date from another tenant
  // can never resolve here.
  const existing = await prisma.dailySale.findUnique({
    where: { storeId_date: { storeId: session.storeId, date } },
    select: { id: true },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.dailySale.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
}
