import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";
import { serializeBook } from "@/lib/lottery/serialize";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { packNumberOf, planPaste, type SkippedRow } from "@/lib/lottery/importBooks";
import { lookupPaGame } from "@/lib/lottery/scan/paGames";
import { paArtwork } from "@/lib/lottery/scan/paArtwork";

/**
 * Bringing a safe over from another app, by pasting its list.
 *
 * A store that switches does not start with an empty safe. It has a hundred
 * books in it, and until this existed they went in one at a time through
 * Add a Book — an evening's typing — or through a script on one particular
 * computer, which is no use to an owner standing in the store.
 *
 * Two passes over the same request, and the difference is one word. Without
 * `commit` nothing is written: the answer is what WOULD be added and what
 * would be left out, with the reason for each. The screen shows that, the
 * owner reads the count and the dollar total against the old app's, and
 * only then is the same text sent again to be carried out. A hundred books
 * is not something to add blind, and a total that is wrong by one book is
 * much easier to see before than after.
 *
 * Owner only, said here because everything under /api/lottery/ is open to
 * clerks. Adding one book is a clerk's job. Adding a safe's worth of stock
 * in one press is how an opening inventory gets set, and that is not.
 *
 * Only into the safe. A book on the rack has an end number and a history
 * that decide what it has already sold; a list of the safe has neither, and
 * placing a book on the counter from one would count its whole value as
 * unsold stock that is not there.
 */

/** A safe is a hundred-odd books. This is room for the biggest, not for a mistake. */
const MAX_BOOKS = 600;
const MAX_TEXT = 400_000;

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as { text?: unknown; date?: unknown; commit?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  const date = typeof body?.date === "string" ? body.date : "";
  const commit = body?.commit === true;

  if (!text.trim()) return NextResponse.json({ error: "Paste the list first." }, { status: 400 });
  if (text.length > MAX_TEXT) {
    return NextResponse.json({ error: "That is too much text to be one safe. Paste the list on its own." }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Pick the day these books were in the safe." }, { status: 400 });
  }
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const storeId = session.storeId;
  const [store, onFile, games] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { lotteryState: true } }),
    // Removed books too: their rows still hold their numbers, so a book
    // with one of those numbers cannot be created and must not be planned.
    prisma.book.findMany({ where: { storeId }, select: { bookNumber: true, gameNumber: true } }),
    prisma.game.findMany({ where: { storeId } }),
  ]);
  const state = store?.lotteryState ?? "OTHER";
  const gameByNumber = new Map(games.map((g) => [g.gameNumber, g]));
  const priceOf = Object.fromEntries(games.map((g) => [g.gameNumber, g.price]));

  const plan = planPaste(text, onFile, priceOf, date);
  if (plan.ready.length === 0 && plan.skipped.length === 0) {
    return NextResponse.json(
      {
        error:
          plan.missing.length > 0 && plan.headers.length > 1
            ? `That file has no column for ${plan.missing.join(", ")}.`
            : "No books could be read from that. Each book should show its number, its ticket price and its value, e.g. 1539-0849643 $20 $600.",
      },
      { status: 400 }
    );
  }

  const skipped: SkippedRow[] = [...plan.skipped];
  const drafts = plan.ready.filter((b, i) => {
    if (b.status === "safe" && b.endReading === null) return true;
    skipped.push({ line: i + 1, bookNumber: b.bookNumber, reason: "not in the safe in this file — only safe books are brought in here" });
    return false;
  });
  if (drafts.length > MAX_BOOKS) {
    return NextResponse.json(
      { error: `That is ${drafts.length} books. Bring them in ${MAX_BOOKS} at a time.` },
      { status: 400 }
    );
  }

  const books = drafts.map((b) => {
    const known = b.gameNumber ? gameByNumber.get(b.gameNumber) : undefined;
    const gameName = known?.gameName || b.gameName || lookupPaGame(state, b.gameNumber)?.gameName || "";
    return {
      bookNumber: b.bookNumber,
      gameNumber: b.gameNumber,
      packNumber: packNumberOf(b),
      gameName,
      price: b.price,
      ticketCount: b.ticketCount,
      totalValue: b.price * b.ticketCount,
      dateReceived: b.dateReceived,
    };
  });
  const total = books.reduce((s, b) => s + b.totalValue, 0);

  if (!commit) {
    return NextResponse.json({ ready: books, skipped, total, date });
  }
  if (books.length === 0) {
    return NextResponse.json({ error: "There is nothing in that list to add.", skipped }, { status: 400 });
  }

  // Games the store has not seen get a catalog entry, as they do when a
  // single book is received. A game already on file is left exactly as it
  // is: its price was checked against the list above, and nothing else
  // about it is this import's to change.
  const newGames = new Map<string, { gameNumber: string; gameName: string; price: number; ticketCount: number; imageUrl: string | null }>();
  for (const b of books) {
    if (!b.gameNumber || gameByNumber.has(b.gameNumber) || newGames.has(b.gameNumber)) continue;
    newGames.set(b.gameNumber, {
      gameNumber: b.gameNumber,
      gameName: b.gameName,
      price: b.price,
      ticketCount: b.ticketCount,
      imageUrl: state === "PA" ? paArtwork(b.gameNumber) : null,
    });
  }

  // All of them or none. Half a safe is worse than no safe: the total is
  // wrong and nothing on the screen says which half is missing.
  await prisma.$transaction([
    prisma.book.createMany({
      data: books.map((b) => ({ ...b, storeId, status: "SAFE" as const, activationStart: 0 })),
    }),
    prisma.game.createMany({
      data: [...newGames.values()].map((g) => ({ ...g, storeId })),
      skipDuplicates: true,
    }),
  ]);

  const [created, catalog] = await Promise.all([
    prisma.book.findMany({
      where: { storeId, bookNumber: { in: books.map((b) => b.bookNumber) } },
      include: { readings: true },
    }),
    prisma.game.findMany({ where: { storeId } }),
  ]);

  return NextResponse.json(
    {
      books: created.map(serializeBook),
      games: catalog.map((g) => ({
        gameNumber: g.gameNumber,
        gameName: g.gameName,
        price: g.price,
        ticketCount: g.ticketCount,
        imageUrl: g.imageUrl,
      })),
      skipped,
      total,
      date,
    },
    { status: 201 }
  );
}
