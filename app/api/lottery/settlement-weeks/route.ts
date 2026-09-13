import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// Toggles the settled/pending status of an auto-computed weekly settlement
// period — mirrors the data-toggle-week handler in renderSettlement().
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const weekStart = typeof body?.weekStart === "string" ? body.weekStart : "";
  if (!weekStart) return NextResponse.json({ error: "weekStart is required" }, { status: 400 });

  const current = await prisma.settlementWeek.findUnique({
    where: { storeId_weekStart: { storeId: session.storeId, weekStart } },
  });
  const settled = typeof body?.settled === "boolean" ? body.settled : !(current?.settled ?? false);
  // The client sends its own local-timezone date (same pattern as
  // dateReceived/dateActivated/etc.) — server time has no idea what
  // timezone the store is actually in, so it's only a last-resort fallback.
  const dateSettled = settled ? (typeof body?.dateSettled === "string" && body.dateSettled ? body.dateSettled : new Date().toISOString().slice(0, 10)) : null;

  const week = await prisma.settlementWeek.upsert({
    where: { storeId_weekStart: { storeId: session.storeId, weekStart } },
    create: { storeId: session.storeId, weekStart, settled, dateSettled },
    update: { settled, dateSettled },
  });

  return NextResponse.json({ weekStart: week.weekStart, settled: week.settled, dateSettled: week.dateSettled });
}
