import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { levels, pricesOf, removeLevelPrice, saveLevel, setLevelActive, setLevelPrice } from "@/lib/register/levelAdmin";

/* Price levels: the store's other price lists (wholesale, staff).
   Everything under /api/register/ is reachable by clerks, so each verb
   here asks for the owner itself: this is the price book, and a clerk
   who could write a level could sell anything at any price. A clerk
   never needs this route — the till is handed the levels with everything
   else it starts with. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ levels: await levels(session.storeId) });
  const r = await pricesOf(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

/** Make a level, rename one or say who may use it, or switch one off and on. */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = typeof body?.active === "boolean" ? await setLevelActive(session.storeId, body) : await saveLevel(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, levels: await levels(session.storeId) });
}

/** Say what an item costs on a level. */
export async function PUT(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await setLevelPrice(session.storeId, (await whoIs(session)).cashier, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, levels: await levels(session.storeId) });
}

/** Take an item off a level. */
export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await removeLevelPrice(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, levels: await levels(session.storeId) });
}
