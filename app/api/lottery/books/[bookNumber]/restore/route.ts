import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { checkManagerPin } from "@/lib/auth/managerPin";
import { serializeBook } from "@/lib/lottery/serialize";

/**
 * Putting a removed book back.
 *
 * Behind the same PIN as taking one out, for the same reason in reverse:
 * restoring a book puts its value back onto the shelf, so a clerk who could
 * do it freely could move stock in and out of the count at will and leave a
 * trail that reads as somebody fixing a mistake.
 *
 * The removal record is cleared rather than kept alongside — a book that is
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

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
  const check = await checkManagerPin(session.storeId, body?.pin);
  if (!check.ok) {
    return NextResponse.json({ error: check.error, needsPin: check.needsPin ?? false }, { status: check.status });
  }

  const updated = await prisma.book.update({
    where: { id: book.id },
    data: { removedAt: null, removedOn: null, removedBy: null, removedReason: null },
    include: { readings: true },
  });
  return NextResponse.json(serializeBook(updated));
}
