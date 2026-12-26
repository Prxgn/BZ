import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { accounts, takePayment } from "@/lib/register/accountAdmin";

/* The till's half of house accounts: who can be charged and what they
   owe, and taking a payment. Anybody signed in — a cashier has to be able
   to tell a customer what they owe and take their money. Opening an
   account, its limit and its statement are the owner's, under /manage. */

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  return NextResponse.json({ accounts: await accounts(session.storeId) });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await takePayment(session.storeId, await whoIs(session), body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ...r, accounts: await accounts(session.storeId) });
}
