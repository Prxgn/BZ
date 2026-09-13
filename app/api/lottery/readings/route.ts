import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

// Upserts (or clears) a single day's ticket-count reading for a book —
// mirrors the .end-input listener in ticketledger_1.html's renderCounter().
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const bookNumber = typeof body?.bookNumber === "string" ? body.bookNumber : "";
  const date = typeof body?.date === "string" ? body.date : "";
  if (!bookNumber || !date) return NextResponse.json({ error: "bookNumber and date are required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const book = await prisma.book.findUnique({ where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } } });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });

  const endCount = body?.endCount === null || body?.endCount === "" || body?.endCount === undefined ? null : Number(body.endCount);

  if (endCount !== null) {
    if (!Number.isInteger(endCount) || endCount < 0) {
      return NextResponse.json({ error: "A ticket reading has to be a whole number." }, { status: 400 });
    }
    // A book can't hold more tickets than it came with.
    if (book.ticketCount && endCount > book.ticketCount) {
      return NextResponse.json(
        { error: `${bookNumber} only has ${book.ticketCount} tickets — ${endCount} can't be right.` },
        { status: 400 }
      );
    }
    // Tickets don't un-sell. The start for a date is the last reading before
    // it, so an end below that would post negative sales, and the UI clamps
    // negatives to zero — meaning a wrong number would look like a quiet day
    // instead of an error. Refuse it outright, on the server, so no client
    // path can write one.
    const prior = await prisma.reading.findFirst({
      where: { bookId: book.id, date: { lt: date } },
      orderBy: { date: "desc" },
      select: { endCount: true, date: true },
    });
    const start = prior?.endCount ?? book.activationStart ?? 0;
    if (endCount < start) {
      return NextResponse.json(
        {
          error: `${bookNumber} was already at ${start}${prior ? ` on ${prior.date}` : ""} — an end number of ${endCount} would go backwards. Not saved.`,
        },
        { status: 400 }
      );
    }
  }

  if (endCount === null) {
    await prisma.reading.deleteMany({ where: { bookId: book.id, date } });
  } else {
    await prisma.reading.upsert({
      where: { bookId_date: { bookId: book.id, date } },
      create: { bookId: book.id, date, endCount },
      update: { endCount },
    });
  }

  return NextResponse.json({ ok: true });
}
