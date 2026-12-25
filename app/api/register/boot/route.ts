import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { bootFor } from "@/lib/register/server";

/** What the register needs to start ringing: the store's departments, its
    tax rates, and who is on the till. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const [boot, user] = await Promise.all([
    bootFor(session.storeId),
    prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } }),
  ]);
  return NextResponse.json({ ...boot, cashier: user?.email ?? "", role: session.role });
}
