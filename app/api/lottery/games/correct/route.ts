import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";
import { serializeBook } from "@/lib/lottery/serialize";
import { planCorrection } from "@/lib/lottery/correctGame";

/**
 * Correct a game's name, price or book size, and the books filed under it.
 *
 * Owner only. A price is what every ticket already sold is multiplied by, so
 * changing one re-figures days that are finished — which is the point, when
 * the price was wrong, and also how a drawer that came up short could be made
 * to balance.
 */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const storeId = session.storeId;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const bookNumber = typeof body?.bookNumber === "string" && body.bookNumber ? body.bookNumber : null;
  const to = {
    gameName: String(body?.gameName ?? "").trim().slice(0, 80),
    price: Number(body?.price),
    ticketCount: Number(body?.ticketCount),
  };

  // The game comes from the book on file, not from the request, so the two
  // cannot disagree about which game is being changed.
  const book = bookNumber
    ? await prisma.book.findUnique({ where: { storeId_bookNumber: { storeId, bookNumber } } })
    : null;
  if (bookNumber && !book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (book?.removedAt) {
    return NextResponse.json({ error: "That book has been taken out of the system." }, { status: 409 });
  }
  const gameNumber = book ? book.gameNumber : String(body?.gameNumber ?? "").trim();
  if (!book && !gameNumber) return NextResponse.json({ error: "Which game?" }, { status: 400 });

  const [game, rows] = await Promise.all([
    gameNumber ? prisma.game.findUnique({ where: { storeId_gameNumber: { storeId, gameNumber } } }) : null,
    prisma.book.findMany({
      where: { storeId, removedAt: null, ...(gameNumber ? { gameNumber } : { bookNumber: bookNumber ?? "" }) },
      include: { readings: true },
    }),
  ]);
  if (!book && !game) return NextResponse.json({ error: "That game isn't on file" }, { status: 404 });

  const plan = planCorrection(rows.map(serializeBook), { gameNumber, bookNumber }, book?.ticketCount ?? game?.ticketCount ?? null, to);
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });

  // All or nothing: a game at one price with half its books at another is
  // the state this exists to get out of.
  await prisma.$transaction([
    ...plan.books.map(({ bookNumber: number, ...data }) =>
      prisma.book.update({ where: { storeId_bookNumber: { storeId, bookNumber: number } }, data })
    ),
    ...(gameNumber
      ? [
          prisma.game.upsert({
            where: { storeId_gameNumber: { storeId, gameNumber } },
            update: to,
            create: { storeId, gameNumber, ...to },
          }),
        ]
      : []),
  ]);

  return NextResponse.json({
    books: plan.books,
    game: gameNumber ? { gameNumber, ...to, imageUrl: game?.imageUrl ?? null } : null,
  });
}
