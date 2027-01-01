import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { crudHandlers } from "@/lib/modules/crud";
import { todayStr } from "@/lib/lottery/logic";
import { deleteProblem, itemProblem, priceMove } from "@/lib/pricebook/book";

const h = crudHandlers({
  model: "item",
  fields: ["upc", "description", "departmentId", "unitCost", "retailPrice", "packSize", "taxable", "active"],
  numericFields: ["unitCost", "retailPrice"],
  intFields: ["packSize"],
  refs: { departmentId: "department" },
  booleanFields: ["taxable", "active"],
  orderBy: { description: "asc" },
  include: { department: true },
  refuse: itemProblem,
});

export const GET = h.GET;

const FIGURES = { retailPrice: true, unitCost: true } as const;

/** The history row a save leaves, written the way the scan box writes it. */
async function record(storeId: string, itemId: string, move: NonNullable<ReturnType<typeof priceMove>>) {
  await prisma.priceChange.create({
    data: { storeId, itemId, ...move, reason: "manual", effectiveOn: todayStr() },
  });
}

/* The list's own add and edit go through the shared handlers, which know
   nothing about price history. So each is wrapped: look before, let the
   handler write, look after, and leave the row a change owes. */

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const res = await h.POST(request);
  if (!res.ok) return res;
  const { row } = (await res.clone().json()) as { row?: { id?: string } };
  if (typeof row?.id !== "string") return res;
  const item = await prisma.item.findFirst({ where: { id: row.id, storeId: session.storeId }, select: FIGURES });
  /* Only for an item with no history yet: the shared handler answers a
     repeated add with the row it already made, and that must not start
     the item's history twice. */
  const has = await prisma.priceChange.count({ where: { storeId: session.storeId, itemId: row.id } });
  const move = item && has === 0 ? priceMove(null, item) : null;
  if (move) await record(session.storeId, row.id, move);
  return res;
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  // A copy to read the id from: the handler reads the body itself, once.
  const body = (await request.clone().json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : null;
  const before = id ? await prisma.item.findFirst({ where: { id, storeId: session.storeId }, select: FIGURES }) : null;
  const res = await h.PATCH(request);
  if (!res.ok || !id || !before) return res;
  const after = await prisma.item.findFirst({ where: { id, storeId: session.storeId }, select: FIGURES });
  const move = after ? priceMove(before, after) : null;
  if (move) await record(session.storeId, id, move);
  return res;
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const item = await prisma.item.findFirst({
      where: { id, storeId: session.storeId },
      select: { description: true, _count: { select: { invoiceLines: true, dealItems: true, carriedBy: true, levelPrices: true, stock: true, stockMoves: true } } },
    });
    if (item) {
      const sales = await prisma.registerSaleLine.count({ where: { storeId: session.storeId, itemId: id } });
      const why = deleteProblem(item.description, {
        invoices: item._count.invoiceLines,
        sales,
        deals: item._count.dealItems,
        carriers: item._count.carriedBy,
        levels: item._count.levelPrices,
        stock: item._count.stock + item._count.stockMoves,
      });
      if (why) return NextResponse.json({ error: why }, { status: 409 });
    }
  }
  return h.DELETE(request);
}
