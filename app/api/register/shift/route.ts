import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { closeShift, openShift, shiftReport } from "@/lib/register/server";
import { whoIs } from "@/lib/register/who";

/**
 * This cashier's shift so far: what was rung, what moved, and what the
 * drawer should hold. Null when they have none open.
 *
 * A clerk is not told. A cashier who can read "should be in the drawer:
 * $412.50" before counting does not count — they type $412.50, and what
 * was over goes in a pocket. So a clerk gets only that a shift is open,
 * counts blind, and sees the whole report once the count is in and can no
 * longer be changed. An owner on the till sees it all, any time.
 */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const report = await shiftReport(session.storeId, session.userId);
  if (report && session.role !== "OWNER") return NextResponse.json({ report: null, blind: true, shift: report.shift });
  return NextResponse.json({ report, blind: false });
}

/** Open a shift with the cash in the drawer, or end it with a count. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const who = await whoIs(session);
  if (body?.action === "close") {
    const done = await closeShift(session.storeId, who, body);
    if (!done) return NextResponse.json({ error: "There is no shift open to end." }, { status: 409 });
    return NextResponse.json({ closed: done });
  }
  const shift = await openShift(session.storeId, who, body);
  if (!shift) return NextResponse.json({ error: "How much is in the drawer?" }, { status: 400 });
  return NextResponse.json({ shift: { id: shift.id, openingCents: Math.round(shift.openingCash * 100), openedAt: shift.openedAt.toISOString() } });
}
