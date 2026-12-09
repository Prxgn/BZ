import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";

/**
 * The link a television can sit on.
 *
 * A TV has a remote, not a keyboard. The board is the one screen in this
 * app whose whole purpose is being read by strangers across a shop, so what
 * it needs is a long URL it can be left on — not an account somebody has to
 * type a password into with arrow keys once a week.
 *
 * The key is 32 bytes of randomness, which is not guessable, and it is per
 * board and rotatable. The page it opens renders exactly what the board is
 * configured to show and nothing else: no navigation, no other day, no
 * other store, no way in to the rest of the app.
 *
 * Owner only, and `requireOwner` rather than the path policy, because
 * everything under /api/lottery/ is open to a clerk by design. Minting a
 * URL that needs no sign-in is a disclosure, and disclosures are the
 * owner's to make — which also matches who sets a television up.
 *
 * POST mints or returns the key; DELETE revokes it, and the television goes
 * dark on its next refresh.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lottery/displays/[id]/share">) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const board = await prisma.lotteryDisplay.findUnique({ where: { id }, select: { storeId: true, shareKey: true } });
  // Scoped to the signed-in store: an id from another store is not found,
  // rather than mintable.
  if (!board || board.storeId !== session.storeId) {
    return NextResponse.json({ error: "Board not found" }, { status: 404 });
  }

  // Minting twice must not invalidate a television already showing it.
  const shareKey = board.shareKey ?? randomBytes(32).toString("base64url");
  if (!board.shareKey) await prisma.lotteryDisplay.update({ where: { id }, data: { shareKey } });

  return NextResponse.json({ shareKey, path: `/board/${id}?k=${shareKey}` });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/lottery/displays/[id]/share">) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const board = await prisma.lotteryDisplay.findUnique({ where: { id }, select: { storeId: true } });
  if (!board || board.storeId !== session.storeId) {
    return NextResponse.json({ error: "Board not found" }, { status: 404 });
  }

  await prisma.lotteryDisplay.update({ where: { id }, data: { shareKey: null } });
  return NextResponse.json({ ok: true });
}
