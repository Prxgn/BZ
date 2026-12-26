import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { accounts, saveAccount, statementFor, voidPayment } from "@/lib/register/accountAdmin";

/* The owner's half of house accounts. Everything under /api/register/ is
   reachable by clerks, so each verb here asks for the owner itself: who
   may run a tab, how far, and taking a payment back are the store's
   money, not the till's. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ accounts: await accounts(session.storeId, true) });
  const r = await statementFor(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await saveAccount(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, accounts: await accounts(session.storeId, true) });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const r = await voidPayment(session.storeId, await whoIs(session), id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, accounts: await accounts(session.storeId, true) });
}
