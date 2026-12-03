import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";
import { verifyPassword } from "@/lib/auth/password";
import { PIN_RULE_TEXT, checkManagerPin, hashPin, normalizePin, pinIsTooObvious } from "@/lib/auth/managerPin";

/**
 * Setting and clearing the manager PIN.
 *
 * Owner only, and `requireOwner` rather than the path policy: everything
 * under /api/lottery/ is open to a clerk by design — the lottery is their
 * job — so this one route has to say no for itself. A clerk who could set
 * the PIN could set it to a PIN they know, which is the same as there being
 * no PIN at all.
 *
 * Changing an existing PIN needs the old one, or the owner's own password.
 * An owner who set a PIN and walked away from an unlocked screen should not
 * find that anyone sitting at it can quietly change the number without
 * knowing either.
 */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const pin = normalizePin((body as { pin?: unknown }).pin);
  if (!pin) return NextResponse.json({ error: PIN_RULE_TEXT }, { status: 400 });
  if (pinIsTooObvious(pin)) {
    return NextResponse.json(
      { error: "That PIN is one of the first anybody would try. Pick another." },
      { status: 400 }
    );
  }

  const store = await prisma.store.findUnique({ where: { id: session.storeId }, select: { managerPinHash: true } });
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });

  if (store.managerPinHash) {
    const proof = await provePermission(session.userId, session.storeId, body as Record<string, unknown>);
    if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });
  }

  await prisma.store.update({ where: { id: session.storeId }, data: { managerPinHash: hashPin(pin) } });
  return NextResponse.json({ ok: true, hasManagerPin: true });
}

/**
 * Clearing it.
 *
 * Which switches removals off entirely rather than opening them up — with
 * no PIN set, nothing can be taken out of the system at all.
 */
export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const body = await request.json().catch(() => ({}));
  const store = await prisma.store.findUnique({ where: { id: session.storeId }, select: { managerPinHash: true } });
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
  if (!store.managerPinHash) return NextResponse.json({ ok: true, hasManagerPin: false });

  const proof = await provePermission(session.userId, session.storeId, (body ?? {}) as Record<string, unknown>);
  if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });

  await prisma.store.update({ where: { id: session.storeId }, data: { managerPinHash: null } });
  return NextResponse.json({ ok: true, hasManagerPin: false });
}

/** The current PIN, or the owner's own password. Either proves it's them. */
async function provePermission(
  userId: string,
  storeId: string,
  body: Record<string, unknown>
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if ("currentPin" in body) {
    const check = await checkManagerPin(storeId, body.currentPin);
    return check.ok ? { ok: true } : { ok: false, status: check.status, error: check.error };
  }

  if ("password" in body) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (user?.passwordHash && verifyPassword(String(body.password ?? ""), user.passwordHash)) return { ok: true };
    await new Promise((r) => setTimeout(r, 250));
    return { ok: false, status: 403, error: "That password is not right." };
  }

  return { ok: false, status: 400, error: "Enter the current manager PIN, or your own password, to change it." };
}
