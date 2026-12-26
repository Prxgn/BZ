import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { listDeals, removeDeal, saveDeal, switchDeal } from "@/lib/register/dealAdmin";

/* The store's deals: "2 for $5", "buy 2 get 1 free".
 *
 * Everything under /api/register/ is reachable by a clerk, so every verb
 * here asks for the owner itself. A deal is a price. The till gets the
 * deals it prices with from /api/register/boot, which carries only the
 * ones switched on; this is the owner's list, and the only way to change
 * one. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  return NextResponse.json({ deals: await listDeals(session.storeId) });
}

/** Add or change a deal — or, with only `id` and `active`, switch one. */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const onlySwitch = typeof body?.id === "string" && typeof body?.active === "boolean" && body.kind === undefined;
  const r = onlySwitch ? await switchDeal(session.storeId, body.id as string, body.active as boolean) : await saveDeal(session.storeId, body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, deals: await listDeals(session.storeId) });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!(await removeDeal(session.storeId, id))) return NextResponse.json({ error: "That deal isn't this store's." }, { status: 404 });
  return NextResponse.json({ deals: await listDeals(session.storeId) });
}
