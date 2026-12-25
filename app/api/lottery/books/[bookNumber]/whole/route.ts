import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { serializeBook } from "@/lib/lottery/serialize";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { isWholeBook, wholeBookProblem } from "@/lib/lottery/logic";

/**
 * WB — a whole book sold in one go.
 *
 * Somebody buys the entire pack. It never goes in a box on the rack, so
 * there is no row to type an end number into, and until this existed the
 * only way to record it was "Soldout" on the book while it sat in the safe.
 * That closed a pack without it ever appearing on the counter: no
 * activation, no line in the day's list, the same record a stolen book
 * would be given.
 *
 * So the sale is one step, done here and not pieced together by the client:
 * the book is activated on the day, read at its full count, and closed —
 * or none of it. Three separate saves could leave a book activated with no
 * sale against it, or a sale against a book still in the safe, depending on
 * which one the connection dropped.
 *
 * No box number is kept. A whole book was never in a box, and one held
 * against it would be offered to nobody and shown on the board as a gap.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]/whole">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const body = (await request.json().catch(() => null)) as { date?: unknown } | null;
  const date = typeof body?.date === "string" ? body.date : "";

  const book = await prisma.book.findUnique({
    where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } },
    include: { readings: true },
  });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (book.removedAt) {
    return NextResponse.json({ error: "That book has been taken out of the system." }, { status: 409 });
  }
  const problem = wholeBookProblem(serializeBook(book), date);
  if (problem) return NextResponse.json({ error: problem }, { status: 409 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const [, updated] = await prisma.$transaction([
    prisma.reading.upsert({
      where: { bookId_date: { bookId: book.id, date } },
      create: { bookId: book.id, date, endCount: book.ticketCount },
      update: { endCount: book.ticketCount },
    }),
    prisma.book.update({
      where: { id: book.id },
      data: {
        status: "SOLD",
        dateActivated: date,
        dateSoldOut: date,
        activationStart: 0,
        slot: null,
        vendingMachine: null,
      },
      include: { readings: true },
    }),
  ]);
  return NextResponse.json(serializeBook(updated));
}

/**
 * Taking a whole-book sale back: the wrong book was picked.
 *
 * Only a sale this route made, recognised by what it left behind. The book
 * returns to the safe exactly as it was — not activated, nothing sold — so
 * the safe count rises by one and the day's sales fall by the book's value,
 * both where a manager will see them.
 */
export async function DELETE(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]/whole">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const book = await prisma.book.findUnique({
    where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } },
    include: { readings: true },
  });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (book.removedAt) {
    return NextResponse.json({ error: "That book has been taken out of the system." }, { status: 409 });
  }
  if (!isWholeBook(serializeBook(book))) {
    return NextResponse.json({ error: "That book was not sold as a whole book." }, { status: 409 });
  }

  const [, updated] = await prisma.$transaction([
    prisma.reading.deleteMany({ where: { bookId: book.id } }),
    prisma.book.update({
      where: { id: book.id },
      data: { status: "SAFE", dateActivated: null, dateSoldOut: null, activationStart: 0 },
      include: { readings: true },
    }),
  ]);
  return NextResponse.json(serializeBook(updated));
}
