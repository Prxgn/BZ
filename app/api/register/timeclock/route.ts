import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { board, punch } from "@/lib/register/timeclockAdmin";

/* The time clock at the till.
 *
 * Anybody signed in may see who is on the clock and press it — that is
 * what a clock on the wall is. What proves a punch is the employee's own
 * PIN, checked in `punch`, not who happens to be signed in to the till:
 * one clerk login is often shared by the whole shift.
 *
 * Hours, PINs and the list of employees are next door, and ask for the
 * owner. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  return NextResponse.json({ people: await board(session.storeId) });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await punch(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ punch: r, people: await board(session.storeId) });
}
