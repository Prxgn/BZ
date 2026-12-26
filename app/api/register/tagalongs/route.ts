import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { carriersOf, charges, linkItems, saveCharge, setChargeActive, unlinkItems } from "@/lib/register/tagAdmin";

/* Tag-alongs: charges that ring with an item (a bottle deposit, a bag
   fee). Everything under /api/register/ is reachable by clerks, so each
   verb here asks for the owner itself: a charge is a price, and which
   items carry it is the price book. A clerk never needs this route — the
   till is handed the links with everything else it starts with. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ charges: await charges(session.storeId) });
  const r = await carriersOf(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

/** Make a charge, rename or reprice one, or switch one off and on. */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = typeof body?.active === "boolean" ? await setChargeActive(session.storeId, body) : await saveCharge(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, charges: await charges(session.storeId) });
}

/** Put a charge on items. */
export async function PUT(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await linkItems(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ...r, charges: await charges(session.storeId) });
}

/** Take a charge off items. */
export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await unlinkItems(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ...r, charges: await charges(session.storeId) });
}
