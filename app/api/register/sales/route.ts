import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { journal, saveSale } from "@/lib/register/server";
import { whoIs } from "@/lib/register/who";

/** Receipts for the journal on the register: a day's, filtered, or one by
    its number. Scoped to the signed-in store inside journal(). */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const params = new URL(request.url).searchParams;
  const rows = await journal(session.storeId, { date: params.get("date"), kind: params.get("kind"), number: params.get("number") });
  return NextResponse.json({ rows });
}

/** Ring a sale. Priced on the server; see lib/register/server. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const result = await saveSale(session.storeId, await whoIs(session), body);
  // `repriced` tells the till its deals are stale, so it fetches them
  // again instead of offering "Try again" on a total that is wrong.
  if (!result.ok) return NextResponse.json({ error: result.error, needsPin: result.needsPin ?? null, repriced: result.repriced ?? false }, { status: result.status });
  return NextResponse.json({ sale: result.sale, repeat: result.repeat });
}
