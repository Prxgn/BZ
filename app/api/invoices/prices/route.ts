import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { openPriceUpdates } from "@/lib/invoices/receiving";
import { todayStr } from "@/lib/lottery/logic";

/** Costs that moved on an invoice and have had no answer yet. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const changes = await prisma.priceChange.findMany({
    where: { storeId: session.storeId, createdAt: { gt: new Date(Date.now() - 180 * 86_400_000) } },
    select: {
      itemId: true, oldCost: true, newCost: true, newPrice: true, reason: true, effectiveOn: true,
      item: { select: { upc: true, description: true, unitCost: true, retailPrice: true, packSize: true, active: true, department: { select: { name: true, margin: true } } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 5000,
  });
  return NextResponse.json({ rows: openPriceUpdates(changes) });
}

/** The answer: a new shelf price, or the old one kept on purpose. Either way
    a dated row is left, and that row is what closes the question. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as { itemId?: unknown; price?: unknown; keep?: unknown } | null;
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const item = await prisma.item.findFirst({ where: { id: itemId, storeId: session.storeId }, select: { id: true, retailPrice: true, unitCost: true } });
  if (!item) return NextResponse.json({ error: "That item isn't in this store's price book." }, { status: 404 });

  const keep = body?.keep === true;
  const price = keep ? item.retailPrice : Math.round(Number(body?.price) * 100) / 100;
  if (!keep && !(price > 0 && price < 100_000)) return NextResponse.json({ error: "Give a price above zero." }, { status: 400 });
  await prisma.$transaction([
    prisma.item.updateMany({ where: { id: item.id, storeId: session.storeId }, data: { retailPrice: price } }),
    prisma.priceChange.create({
      data: {
        storeId: session.storeId, itemId: item.id, oldPrice: item.retailPrice, newPrice: price,
        oldCost: item.unitCost, newCost: item.unitCost, reason: keep ? "price_kept" : "manual", effectiveOn: todayStr(),
      },
    }),
  ]);
  return NextResponse.json({ ok: true, price });
}
