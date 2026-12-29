import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { setForSale } from "@/lib/invoices/server";

/** Put an item on sale, or mark it as the store's own. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as { itemId?: unknown; forSale?: unknown } | null;
  if (typeof body?.itemId !== "string" || typeof body.forSale !== "boolean") return NextResponse.json({ error: "Say which item, and whether it is for sale." }, { status: 400 });
  const done = await setForSale(session.storeId, body.itemId, body.forSale);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json(done);
}
