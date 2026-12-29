import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { toPrice } from "@/lib/invoices/server";

/** What came in on an invoice and is waiting for a shelf price. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  return NextResponse.json({ rows: await toPrice(session.storeId) });
}
