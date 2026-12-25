import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { listHolds, saveHold, takeHold } from "@/lib/register/server";
import { whoIs } from "@/lib/register/who";

/** Sales parked while a customer fetches their wallet. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  return NextResponse.json({ holds: await listHolds(session.storeId) });
}

/** Park this sale. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const held = await saveHold(session.storeId, await whoIs(session), body);
  if (!held) return NextResponse.json({ error: "There is nothing on that sale to hold." }, { status: 400 });
  return NextResponse.json(held);
}

/** Take one back. It leaves the list as it is handed over, so two tills
    cannot both resume the same sale. */
export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const hold = await takeHold(session.storeId, id);
  if (!hold) return NextResponse.json({ error: "That sale has already been resumed." }, { status: 404 });
  return NextResponse.json(hold);
}
