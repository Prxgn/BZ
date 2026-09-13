import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ user: null });

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, role: true, storeId: true, disabled: true, store: { select: { name: true } } },
  });
  // Same rule as the guard: a stale cookie for a removed or switched-off
  // account reports nobody, so the client shows the sign-in screen.
  if (!user || user.disabled || user.storeId !== session.storeId) return NextResponse.json({ user: null });

  return NextResponse.json({ user });
}
