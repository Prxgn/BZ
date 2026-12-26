import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { loadCard, lookUp } from "@/lib/register/giftAdmin";

/* The till's half of gift cards: what one card holds, by the number on
   it, and putting money on a card. Anybody signed in — a cashier has to
   be able to sell a card and tell a customer what is left on theirs. The
   list of every card, a card's history, taking a load back and turning a
   card off are the owner's, under /manage.

   A card is only ever answered for by its whole number: there is no way
   here to list cards, so a till cannot be used to find one to spend. */

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const r = await lookUp(session.storeId, new URL(request.url).searchParams.get("code") ?? "");
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await loadCard(session.storeId, await whoIs(session), body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
