import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";
import { hashPassword } from "@/lib/auth/password";
import { lockoutProblem, parseRole, passwordProblem, publicUser } from "@/lib/auth/users";

const SELECT = {
  id: true,
  email: true,
  role: true,
  disabled: true,
  unblurLockedModules: true,
  createdAt: true,
} as const;

/**
 * Find the target inside the caller's own store.
 *
 * Looked up by id AND storeId together, never by id alone. An id is guessable
 * and an owner of one store must not be able to reach a user of another by
 * pasting one in — so a foreign id resolves to nothing and reads as 404.
 */
async function targetIn(storeId: string, id: string) {
  return prisma.user.findFirst({ where: { id, storeId }, select: SELECT });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/users/[id]">) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const target = await targetIn(session.storeId, id);
  if (!target) return NextResponse.json({ error: "No such user in this store" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const data: { role?: "OWNER" | "CLERK"; disabled?: boolean; unblurLockedModules?: boolean; passwordHash?: string } = {};

  if ("role" in body) {
    const role = parseRole(body.role);
    if (!role) return NextResponse.json({ error: "Role must be OWNER or CLERK" }, { status: 400 });
    data.role = role;
  }
  if ("disabled" in body) data.disabled = Boolean(body.disabled);
  if ("unblurLockedModules" in body) data.unblurLockedModules = Boolean(body.unblurLockedModules);

  // An owner resetting someone's password doesn't need to know the old one —
  // the point is that a forgotten password can be recovered without a script.
  // Their own password still goes through /api/account/password, which does
  // require the current one.
  if ("password" in body) {
    const bad = passwordProblem(body.password);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    data.passwordHash = hashPassword(body.password as string);
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }

  const lockout = await lockoutProblem(session.storeId, target, { role: data.role, disabled: data.disabled });
  if (lockout) return NextResponse.json({ error: lockout }, { status: 409 });

  // Disabling or demoting yourself is allowed only because the lockout check
  // above has already confirmed another owner remains. Worth saying plainly,
  // since it takes effect on the very next request this person makes.
  const selfLockingOut =
    target.id === session.userId && (data.disabled === true || data.role === "CLERK");

  const updated = await prisma.user.update({ where: { id: target.id }, data, select: SELECT });
  return NextResponse.json({ ...publicUser(updated), selfDowngraded: selfLockingOut });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/users/[id]">) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const target = await targetIn(session.storeId, id);
  if (!target) return NextResponse.json({ error: "No such user in this store" }, { status: 404 });

  // Deleting the account you're signed in as would end your own session
  // mid-request, which is almost always a mis-tap rather than an intention.
  // Another owner can do it, which is also the safer way for it to happen.
  if (target.id === session.userId) {
    return NextResponse.json(
      { error: "You can't remove the account you're signed in as. Another owner can, or disable it instead." },
      { status: 409 }
    );
  }

  const lockout = await lockoutProblem(session.storeId, target, { deleted: true });
  if (lockout) return NextResponse.json({ error: lockout }, { status: 409 });

  await prisma.user.delete({ where: { id: target.id } });
  return NextResponse.json({ ok: true });
}
