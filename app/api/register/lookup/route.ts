import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { lookupItem } from "@/lib/register/server";

/** A scanned barcode, as this store's price book has it. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const item = await lookupItem(session.storeId, code);
  // Not found is an answer, not an error: the register offers to ring it
  // under a department instead.
  return NextResponse.json({ item });
}
