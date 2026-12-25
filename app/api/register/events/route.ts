import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { logEvent } from "@/lib/register/server";
import { whoIs } from "@/lib/register/who";

/**
 * The drawer, when it is not a sale: no sale, drop, pay out, pay in.
 *
 * Written down every time, with who and when. On its own a no-sale is
 * making change for a customer; forty of them in a shift is something an
 * owner wants to know about, and the close-out shows the count.
 */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const done = await logEvent(session.storeId, await whoIs(session), body);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json(done);
}
