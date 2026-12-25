import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { updateItem } from "@/lib/register/server";

/**
 * Give an item a button on the register, or change its shelf price.
 *
 * Owner only. A clerk rings what things cost; what they cost, and what
 * gets a button of its own, is the owner's. Everything else under
 * /api/register is open to a clerk, so this route says so itself.
 */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const itemId = typeof body?.itemId === "string" ? body.itemId : "";
  const item = await updateItem(session.storeId, itemId, {
    ...(typeof body?.quickKey === "boolean" ? { quickKey: body.quickKey } : {}),
    ...(typeof body?.priceCents === "number" ? { priceCents: body.priceCents } : {}),
  });
  if (!item) return NextResponse.json({ error: "That item isn't in this store's price book." }, { status: 404 });
  return NextResponse.json({ item });
}
