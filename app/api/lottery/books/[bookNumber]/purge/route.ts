import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { checkManagerPin } from "@/lib/auth/managerPin";

/**
 * Deleting a removed book for good.
 *
 * This is the gate, and it is here rather than one step earlier on purpose.
 *
 * Marking a book removed is reversible and loud: it lands in Recently
 * Removed on the day's own report panel, under the stock balance, where a
 * manager looks every evening. Nothing about it needs a manager's
 * permission, and asking for one would only teach clerks not to mark
 * damaged books at all.
 *
 * Purging the row is the step that destroys the evidence — the date, the
 * account, the reason, the value. After this there is nothing left to say
 * a $600 book was ever in the building, which is exactly what somebody
 * covering a missing book would want. So it asks for the manager PIN, and
 * it asks the SERVER, on the request that does the work: a prompt in front
 * of a button stops nobody who can open the network tab.
 *
 * Only a book already marked removed can be purged. A book still on the
 * shelf has to be taken out of the day first, which puts it in front of a
 * manager before anyone can ask for it to disappear.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]/purge">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const book = await prisma.book.findUnique({
    where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } },
  });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (!book.removedAt) {
    return NextResponse.json(
      { error: "Take the book out of the day first. Only a removed book can be deleted for good." },
      { status: 409 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
  const check = await checkManagerPin(session.storeId, body?.pin);
  if (!check.ok) {
    return NextResponse.json({ error: check.error, needsPin: check.needsPin ?? false }, { status: check.status });
  }

  // The readings go with it — they are per-book and cascade on delete.
  await prisma.book.delete({ where: { id: book.id } });
  return NextResponse.json({ ok: true });
}
