import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { isRouteDate } from "@/lib/hashRoute";
import { receivedBetween } from "@/lib/invoices/server";
import { storeInventory } from "@/lib/invoices/inventory";

/** Store inventory: what came in on invoices between two days, by department. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const q = new URL(request.url).searchParams;
  const start = q.get("start") ?? "";
  const end = q.get("end") ?? "";
  if (!isRouteDate(start) || !isRouteDate(end) || start > end) return NextResponse.json({ error: "Check the dates." }, { status: 400 });
  return NextResponse.json(storeInventory(await receivedBetween(session.storeId, start, end)));
}
