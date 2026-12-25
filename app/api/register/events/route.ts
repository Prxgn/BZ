import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

/**
 * The drawer opened with no sale.
 *
 * Written down every time, with who and when. On its own a no-sale is
 * making change for a customer; forty of them in a shift is something an
 * owner wants to know about, and the close-out shows the count.
 */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as { date?: unknown } | null;
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return NextResponse.json({ error: "That isn't a day." }, { status: 400 });
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
  await prisma.registerEvent.create({
    data: { storeId: session.storeId, date, kind: "NO_SALE", userId: session.userId, cashier: user?.email ?? "" },
  });
  const count = await prisma.registerEvent.count({ where: { storeId: session.storeId, date, kind: "NO_SALE" } });
  return NextResponse.json({ ok: true, count });
}
