import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { cards, historyFor, setCardActive, voidLoad } from "@/lib/register/giftAdmin";

/* The owner's half of gift cards. Everything under /api/register/ is
   reachable by clerks, so each verb here asks for the owner itself: the
   list of cards is a list of numbers that spend like cash, and taking a
   load back or turning a card off is the store's money, not the till's. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ cards: await cards(session.storeId) });
  const r = await historyFor(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await setCardActive(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, cards: await cards(session.storeId) });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const r = await voidLoad(session.storeId, await whoIs(session), id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, cardId: r.cardId, cards: await cards(session.storeId) });
}
