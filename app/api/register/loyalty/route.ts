import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { join, lookUpMember } from "@/lib/register/loyaltyAdmin";

/* The till's half of loyalty: what one customer holds, by their phone
   number, and signing a customer up. Anybody signed in — a cashier has
   to be able to do both with the customer at the counter. The plan, the
   list of everybody who has joined and adding points by hand are the
   owner's, under /manage.

   A customer is only ever answered for by their whole number: there is
   no way here to list customers or search for one, so a till cannot be
   used to collect phone numbers or to find points to spend. */

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const r = await lookUpMember(session.storeId, new URL(request.url).searchParams.get("phone") ?? "");
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await join(session.storeId, await whoIs(session), body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
