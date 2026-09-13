import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

// The store's own scratch-off catalog: game number -> name, price, book size.
//
// No state lottery publishes a machine-readable game list, and Pennsylvania's
// site refuses automated requests outright, so there is nothing to look this
// up from at runtime. What there IS, is the store's own order paperwork — so
// the catalog is theirs to fill once, after which every scan of that game
// fills itself and the clerk types nothing at all.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const games = await prisma.game.findMany({
    where: { storeId: session.storeId },
    orderBy: { gameNumber: "asc" },
  });
  return NextResponse.json({ games });
}

interface Incoming {
  gameNumber?: unknown;
  gameName?: unknown;
  price?: unknown;
  ticketCount?: unknown;
}

function clean(row: Incoming) {
  const gameNumber = String(row.gameNumber ?? "").replace(/\D/g, "");
  const gameName = String(row.gameName ?? "").trim().slice(0, 80);
  const price = Number(row.price);
  const ticketCount = Math.round(Number(row.ticketCount));
  if (!gameNumber) return null;
  // A price or book size of zero would make every book of this game worth
  // nothing and silently zero out that game's sales for good.
  if (!Number.isFinite(price) || price <= 0 || price > 100) return null;
  if (!Number.isFinite(ticketCount) || ticketCount <= 0 || ticketCount > 1000) return null;
  return { gameNumber, gameName, price, ticketCount };
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const rows: Incoming[] = Array.isArray(body?.games) ? body.games : body ? [body] : [];
  if (rows.length === 0) return NextResponse.json({ error: "No games given" }, { status: 400 });
  if (rows.length > 500) return NextResponse.json({ error: "Too many rows at once (max 500)" }, { status: 400 });

  const valid = rows.map(clean).filter((r): r is NonNullable<ReturnType<typeof clean>> => r !== null);
  const rejected = rows.length - valid.length;

  for (const g of valid) {
    await prisma.game.upsert({
      where: { storeId_gameNumber: { storeId: session.storeId, gameNumber: g.gameNumber } },
      update: { gameName: g.gameName, price: g.price, ticketCount: g.ticketCount },
      create: { storeId: session.storeId, ...g },
    });
  }

  const games = await prisma.game.findMany({
    where: { storeId: session.storeId },
    orderBy: { gameNumber: "asc" },
  });
  return NextResponse.json({ saved: valid.length, rejected, games });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const gameNumber = new URL(request.url).searchParams.get("gameNumber");
  if (!gameNumber) return NextResponse.json({ error: "gameNumber is required" }, { status: 400 });

  await prisma.game.deleteMany({ where: { storeId: session.storeId, gameNumber } });
  return NextResponse.json({ ok: true });
}
