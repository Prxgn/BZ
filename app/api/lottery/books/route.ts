import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { serializeBook } from "@/lib/lottery/serialize";
import { paArtwork } from "@/lib/lottery/scan/paArtwork";

// Receive a new book into the Safe — mirrors submitReceive() from
// ticketledger_1.html, including "learn this game" behavior.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const bookNumber = typeof body?.bookNumber === "string" ? body.bookNumber.trim() : "";
  const gameNumber = typeof body?.gameNumber === "string" ? body.gameNumber.trim() : "";
  const gameName = typeof body?.gameName === "string" ? body.gameName.trim() : "";
  const price = Number(body?.price) || 0;
  const ticketCount = Number(body?.ticketCount) || 0;
  const totalValue = Number(body?.totalValue) || price * ticketCount;
  const dateReceived = typeof body?.dateReceived === "string" ? body.dateReceived : null;
  const packNumber = typeof body?.packNumber === "string" ? body.packNumber.trim() : "";
  // Receiving a book and putting it out to sell used to be two round trips.
  // On a store's connection that's twice the wait for something the clerk
  // experiences as one action, so the destination comes in with the book.
  const activateTo =
    body?.activateTo === "counter" || body?.activateTo === "vending" || body?.activateTo === "free"
      ? (body.activateTo as "counter" | "vending" | "free")
      : null;
  const vendingMachine = activateTo === "vending" ? Math.max(1, Math.round(Number(body?.vendingMachine) || 1)) : null;

  if (!bookNumber) return NextResponse.json({ error: "Enter a book number" }, { status: 400 });
  if (!dateReceived) return NextResponse.json({ error: "dateReceived is required" }, { status: 400 });

  // Lottery tickets are whole dollars. A price like 5.5 is a typo, and it
  // would round oddly through every total that touches it.
  //
  // Zero and negative are refused outright rather than stored. A book priced
  // at nothing contributes nothing to inventory however many tickets come out
  // of it, and a negative price makes its value, its sales and the store's
  // whole End figure run backwards. Neither can be a real ticket, so neither
  // is worth accepting and reconciling later.
  if (!Number.isInteger(price) || price < 1) {
    return NextResponse.json({ error: "Ticket price has to be a whole dollar amount of at least $1." }, { status: 400 });
  }
  if (!Number.isInteger(ticketCount) || ticketCount < 1) {
    return NextResponse.json({ error: "A book has to have at least one ticket in it." }, { status: 400 });
  }
  if (!Number.isFinite(totalValue) || totalValue < 0) {
    return NextResponse.json({ error: "A book's value can't be negative." }, { status: 400 });
  }

  // The price a book is filed at must match the price already on record for
  // its game — a hard error, not a warning.
  //
  // This is the bug that let game 1782 sit at $10 when its tickets are $5:
  // the catalog used to be overwritten by whatever the newest book said, so a
  // single mistyped price silently redefined the game and doubled the money
  // on every ticket sold from it. Changing a game's price is a deliberate act
  // and belongs in Lottery Office > Game catalog, not a side effect of
  // receiving a book.
  const known = gameNumber
    ? await prisma.game.findUnique({ where: { storeId_gameNumber: { storeId: session.storeId, gameNumber } } })
    : null;
  if (known && known.price > 0 && price > 0 && known.price !== price) {
    return NextResponse.json(
      {
        error: `Game ${gameNumber} (${known.gameName || "on file"}) is $${known.price} a ticket, but this book says $${price}. Check the ticket — if $${price} is right, the owner can fix it with Edit in Lottery Office > Manage Books.`,
      },
      { status: 409 }
    );
  }

  const existing = await prisma.book.findUnique({
    where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } },
  });
  /* A removed book keeps its row, and so its number, but is on no list the
     person can see. "Already exists" about a book they cannot find is a dead
     end, so this one says where it went and how to get it back. */
  if (existing?.removedAt) {
    return NextResponse.json(
      { error: `Book ${bookNumber} was removed earlier. Put it back from Lottery Office > Recently Removed.` },
      { status: 409 }
    );
  }
  if (existing) return NextResponse.json({ error: "That book number already exists" }, { status: 409 });

  const book = await prisma.book.create({
    data: {
      storeId: session.storeId,
      bookNumber,
      gameNumber,
      packNumber,
      gameName,
      price,
      ticketCount,
      totalValue,
      status:
        activateTo === "counter" ? "COUNTER" : activateTo === "vending" ? "VENDING" : activateTo === "free" ? "FREE" : "SAFE",
      vendingMachine,
      dateReceived,
      dateActivated: activateTo ? dateReceived : null,
      activationStart: 0,
    },
    include: { readings: true },
  });

  if (gameNumber) {
    /* The ticket's own picture, for the board above the counter.
 
       Nothing used to set this except a one-off backfill script somebody
       had to remember to run, so the only store with artwork was the one
       it had been run against — and even there, every game learned
       afterwards came up blank. A picture that depends on a script being
       re-run is a picture that is wrong by default.
 
       Only Pennsylvania has a published artwork list here, and the route
       that serves it refuses anything else, so filing a URL for another
       state would put a broken image on a customer-facing screen. */
    const store = await prisma.store.findUnique({
      where: { id: session.storeId },
      select: { lotteryState: true },
    });
    const art = store?.lotteryState === "PA" ? paArtwork(gameNumber) : null;

    // Create the catalog entry the first time a game is seen; after that only
    // fill in blanks. Never overwrite a price or size that is already on
    // record — see the check above for why.
    await prisma.game.upsert({
      where: { storeId_gameNumber: { storeId: session.storeId, gameNumber } },
      create: { storeId: session.storeId, gameNumber, gameName, price, ticketCount, ...(art ? { imageUrl: art } : {}) },
      update: {
        ...(known?.gameName ? {} : { gameName }),
        ...(known && known.price > 0 ? {} : { price }),
        ...(known && known.ticketCount > 0 ? {} : { ticketCount }),
        // Filled in if it is missing, never replaced: a store that has
        // set its own picture keeps it.
        ...(known?.imageUrl || !art ? {} : { imageUrl: art }),
      },
    });
  }

  return NextResponse.json(serializeBook(book), { status: 201 });
}
