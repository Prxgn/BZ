import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { countStock, moveStock, setStockLow, stock, stockHistory, stopStock } from "@/lib/register/stockAdmin";

/* Stock on hand: which items the store keeps count of, and how many of
   each it has. Everything under /api/register/ is reachable by clerks,
   so each verb here asks for the owner itself: a count is what a
   shortage is measured against, and whoever can write one can make a
   missing carton disappear from the books. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ stock: await stock(session.storeId) });
  const r = await stockHistory(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

/** Count an item — the first count starts the store keeping count of it. */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await countStock(session.storeId, (await whoIs(session)).cashier, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, was: r.was, stock: await stock(session.storeId) });
}

/** Put a delivery away, write stock off, or say when an item is low. */
export async function PUT(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = body && "move" in body ? await moveStock(session.storeId, (await whoIs(session)).cashier, body) : await setStockLow(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, stock: await stock(session.storeId) });
}

/** Stop keeping count of an item. */
export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await stopStock(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, stock: await stock(session.storeId) });
}
