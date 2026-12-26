import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { knownItems } from "@/lib/invoices/server";

/** What the store already knows about the barcodes on a page: name,
    department, case size, price, and what it paid each time. A POST only
    because sixty barcodes do not belong in an address. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as { upcs?: unknown } | null;
  const upcs = Array.isArray(body?.upcs) ? body.upcs.filter((u): u is string => typeof u === "string").slice(0, 1000) : [];
  return NextResponse.json({ known: await knownItems(session.storeId, upcs) });
}
