import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { lookupItem, searchItems } from "@/lib/register/server";

/** A scanned barcode, or part of a name, as this store's price book has it. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const params = new URL(request.url).searchParams;
  const q = params.get("q");
  if (q !== null) return NextResponse.json({ items: await searchItems(session.storeId, q) });
  const item = await lookupItem(session.storeId, params.get("code") ?? "");
  // Not found is an answer, not an error: the register offers to ring it
  // under a department instead.
  return NextResponse.json({ item });
}
