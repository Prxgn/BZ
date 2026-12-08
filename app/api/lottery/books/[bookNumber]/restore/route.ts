import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { serializeBook } from "@/lib/lottery/serialize";

/**
 * Putting a removed book back.
 *
 * As free as taking it out was. Undoing a mis-tap is not the moment to make
 * somebody go and find a manager — and both directions are visible on the
 * day's own report, so neither one is quiet.
 *
 * The removal record is cleared rather than kept alongside: a book that is
 * back on the shelf is not a book that went. What it was before the removal
 * is untouched throughout, so it comes back exactly where it was standing.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]/restore">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const book = await prisma.book.findUnique({
    where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } },
    include: { readings: true },
  });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (!book.removedAt) return NextResponse.json({ error: "That book is already in the system." }, { status: 409 });

  const updated = await prisma.book.update({
    where: { id: book.id },
    data: { removedAt: null, removedOn: null, removedBy: null, removedReason: null },
    include: { readings: true },
  });
  return NextResponse.json(serializeBook(updated));
}
