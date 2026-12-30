import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { ringingNow, signIn, signOff } from "@/lib/register/personAdmin";
import { board } from "@/lib/register/timeclockAdmin";

/* Who is ringing at this till.
 *
 * Anybody signed in to the till may use it: it is the cashiers who sign
 * in. What proves a name is that employee's own PIN, checked in signIn,
 * never the name the browser asks for. */

/** The employees to pick from, and who is signed in now. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const [people, ringing] = await Promise.all([board(session.storeId), ringingNow(session.storeId)]);
  // Names and whether they have a PIN: nothing else is this screen's business.
  return NextResponse.json({ people: people.map((p) => ({ id: p.id, name: p.name, hasPin: p.hasPin })), ringing });
}

/** Sign in, on a PIN. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await signIn(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ringing: r.person });
}

/** Sign off. */
export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  await signOff();
  return NextResponse.json({ ringing: null });
}
