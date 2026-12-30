import { NextResponse } from "next/server";
import { requireOwner, requireSession } from "@/lib/auth/require";
import { REGISTER_FILLS_DAILY, REGISTER_FILLS_DAILY_OFF } from "@/lib/register/dailyLink";
import { applyToCloseOut, daySummary } from "@/lib/register/server";

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The day so far, the way a register's own report reads. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const date = new URL(request.url).searchParams.get("date");
  if (!isDay(date)) return NextResponse.json({ error: "Which day?" }, { status: 400 });
  return NextResponse.json({ day: await daySummary(session.storeId, date) });
}

/**
 * Put the register's day onto the close-out.
 *
 * Owner only, and only when asked. A clerk rings sales; what the day's
 * books say is the owner's to decide — and a store running a second
 * register that is not this one still types its day, so this never
 * happens on its own.
 */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  // Switched off for now (lib/register/dailyLink.ts). Refused here as well
  // as hidden on the screen: a page left open from before still has the
  // button, and it must not be the way a sheet gets overwritten.
  if (!REGISTER_FILLS_DAILY) return NextResponse.json({ error: REGISTER_FILLS_DAILY_OFF }, { status: 409 });
  const body = (await request.json().catch(() => null)) as { date?: unknown } | null;
  if (!isDay(body?.date)) return NextResponse.json({ error: "Which day?" }, { status: 400 });
  const done = await applyToCloseOut(session.storeId, body.date);
  return NextResponse.json(done);
}
