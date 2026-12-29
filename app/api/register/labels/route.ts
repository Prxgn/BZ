import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { recentlyRepriced } from "@/lib/register/labelAdmin";

/* Shelf labels: which items' shelf prices changed lately. Everything
   under /api/register/ is reachable by clerks, so this asks for the
   owner itself: it is the price book's history, which a cashier has no
   screen for. It only reads. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  return NextResponse.json(await recentlyRepriced(session.storeId, new URL(request.url).searchParams.get("days")));
}
