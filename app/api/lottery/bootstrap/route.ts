import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { getLotteryData } from "@/lib/lottery/getData";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const data = await getLotteryData(session.storeId);
  if (!data) return NextResponse.json({ error: "Store not found" }, { status: 404 });

  return NextResponse.json(data);
}
