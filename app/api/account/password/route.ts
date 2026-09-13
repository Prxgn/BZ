import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

// Changing your own password required a database script until now, which is a
// real problem for an app holding a store's money: a credential shared with a
// clerk who leaves could never be rotated.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const current = typeof body?.currentPassword === "string" ? body.currentPassword : "";
  const next = typeof body?.newPassword === "string" ? body.newPassword : "";

  if (!current || !next) {
    return NextResponse.json({ error: "Enter your current and new password" }, { status: 400 });
  }
  if (next.length < 8) {
    return NextResponse.json({ error: "New password must be at least 8 characters" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user || !verifyPassword(current, user.passwordHash)) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 401 });
  }

  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(next) } });
  return NextResponse.json({ ok: true });
}
