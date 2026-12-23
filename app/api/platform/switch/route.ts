import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/auth/require";
import { setSessionCookie } from "@/lib/auth/session";

/**
 * Open another store, from owner's mode.
 *
 * Every module in the app already points at `session.storeId`, so working
 * in another store is a matter of the cookie naming it — there is nothing
 * per-screen to change. What matters is who may re-mint that cookie, and
 * the answer is the one guard that crosses tenancy, checked against the
 * live row.
 *
 * The store is proved to exist before the cookie is written. A cookie
 * naming a store that is not there would not leak anything — every query
 * scopes to it and would find nothing — but it would leave somebody in an
 * app where every screen was empty and nothing said why.
 *
 * Going home is the same call with the account's own store, so there is one
 * route and one guard rather than a second one that has to stay in step.
 */
export async function POST(request: Request) {
  const { session, response } = await requirePlatformAdmin(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as { storeId?: unknown } | null;
  const storeId = typeof body?.storeId === "string" ? body.storeId : "";
  if (!storeId) return NextResponse.json({ error: "Which store?" }, { status: 400 });

  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { id: true, name: true } });
  if (!store) return NextResponse.json({ error: "That store isn't there any more." }, { status: 404 });

  // The role is the account's own and is re-read on every request anyway;
  // what changes here is only which books it is pointed at.
  await setSessionCookie({ userId: session.userId, storeId: store.id, role: session.role });
  return NextResponse.json({ store: { id: store.id, name: store.name } });
}
