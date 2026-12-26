import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { addItem } from "@/lib/register/server";
import { whoIs } from "@/lib/register/who";

/**
 * Add a barcode the price book did not have, from the till.
 *
 * Open to whoever is signed in at the register, because that is who is
 * holding the product — but an owner's login or the manager PIN is checked
 * inside addItem before anything is written. It only ever ADDS: a barcode
 * already on file is refused, so this is not a second way to change a
 * price (that is ../route.ts, and it is the owner's).
 */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const result = await addItem(session.storeId, await whoIs(session), body);
  if (!result.ok) return NextResponse.json({ error: result.error, needsPin: result.needsPin ?? false }, { status: result.status });
  return NextResponse.json({ item: result.item }, { status: 201 });
}
