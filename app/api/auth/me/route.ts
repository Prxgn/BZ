import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { actingStore } from "@/lib/auth/acting";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ user: null });

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      role: true,
      storeId: true,
      disabled: true,
      platformAdmin: true,
      store: { select: { name: true } },
    },
  });
  // Same rule as the guard: a stale cookie for a removed or switched-off
  // account reports nobody, so the client shows the sign-in screen.
  if (!user || user.disabled) return NextResponse.json({ user: null });
  const acting = actingStore(user, session.storeId);
  if (!acting) return NextResponse.json({ user: null });

  /* The store being worked in, which is the account's own unless owner's
     mode has opened another. Looked up only in that case, so the ordinary
     request still costs one query. */
  const visited = acting.visiting
    ? await prisma.store.findUnique({ where: { id: acting.storeId }, select: { name: true } })
    : null;

  return NextResponse.json({
    user: { ...user, storeId: acting.storeId },
    acting: {
      storeId: acting.storeId,
      storeName: visited?.name ?? user.store.name,
      visiting: acting.visiting,
      // Where "go back" leads, named, so the button can say it.
      homeStoreId: user.storeId,
      homeStoreName: user.store.name,
    },
  });
}
