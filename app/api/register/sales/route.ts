import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { saveSale } from "@/lib/register/server";

/** The day's receipts, newest first, for the journal on the register. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  const rows = await prisma.registerSale.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    orderBy: [{ date: "desc" }, { number: "desc" }],
    take: 50,
    include: { lines: true, tenders: true },
  });
  return NextResponse.json({ rows });
}

/** Ring a sale. Priced on the server; see lib/register/server. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
  const result = await saveSale(session.storeId, { userId: session.userId, cashier: user?.email ?? "" }, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ sale: result.sale, repeat: result.repeat });
}
