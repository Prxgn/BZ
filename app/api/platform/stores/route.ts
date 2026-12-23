import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/auth/require";
import { createStoreWithOwner } from "@/lib/platform/stores";

/**
 * Owner's mode — every store on the app, and the way to add one.
 *
 * This is the only route in the app that reads across the tenancy boundary,
 * so it is the only one that must not be scoped to session.storeId. That is
 * also what makes it the one worth being careful about: the guard is not
 * "are you an owner" — every store has one of those — but "do you run this
 * app", a flag read from the live row on every request.
 */

export async function GET(request: Request) {
  const { session, response } = await requirePlatformAdmin(request);
  if (!session) return response;

  const stores = await prisma.store.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      legalEntity: true,
      lotteryState: true,
      managerPinHash: true,
      users: {
        where: { disabled: false },
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true, role: true, platformAdmin: true },
      },
      _count: { select: { books: true } },
    },
  });

  return NextResponse.json({
    stores: stores.map((s) => ({
      id: s.id,
      name: s.name,
      legalEntity: s.legalEntity,
      state: s.lotteryState,
      // Whether a PIN exists, never the PIN or its hash.
      hasManagerPin: Boolean(s.managerPinHash),
      books: s._count.books,
      // Usernames and roles, never a hash. Owner's mode is here because the
      // screen that can grant it has to be able to say who already has it.
      people: s.users.map((u) => ({ id: u.id, email: u.email, role: u.role, platformAdmin: u.platformAdmin })),
      // Which of these the caller is actually signed into right now.
      current: s.id === session.storeId,
    })),
  });
}

export async function POST(request: Request) {
  const { session, response } = await requirePlatformAdmin(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Expected a store to create" }, { status: 400 });

  const result = await createStoreWithOwner(prisma, {
    storeName: String(body.name ?? ""),
    legalEntity: typeof body.legalEntity === "string" ? body.legalEntity : "",
    lotteryState: String(body.state ?? "OTHER"),
    ownerEmail: String(body.username ?? ""),
    ownerPassword: String(body.password ?? ""),
    managerPin: typeof body.managerPin === "string" && body.managerPin ? body.managerPin : null,
  });

  // Every refusal is about something that was typed, so it goes back as a
  // sentence rather than a status code on its own.
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  return NextResponse.json({
    store: { id: result.storeId, name: result.storeName },
    login: result.email,
    // A chain legitimately runs two stores of the same name; worth saying
    // once, not worth refusing over.
    duplicateName: result.sameNameAs.length > 0,
  });
}
