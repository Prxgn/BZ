import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { serializeBook, serializeRemovedBook, toUpperReturnType, toUpperStatus } from "@/lib/lottery/serialize";
import { soldOutProblem } from "@/lib/lottery/logic";
import type { BookStatus, ReturnType } from "@/lib/lottery/types";

const STRING_FIELDS = ["dateActivated", "dateSoldOut", "dateReturned", "dateSettled", "lastReconciledDate", "gameNumber", "packNumber"] as const;
// Not the price, the book size or the value. Those re-figure money already
// counted, so they go through games/correct, which is the owner's.
const NUMBER_FIELDS = ["activationStart", "returnValue"] as const;
const BOOL_FIELDS = ["settled", "flagged"] as const;

// A single generic PATCH backing every book action in the original app
// (activateBook, returnToLotto, moveToSafe, markSoldOut, toggleBookSettled,
// reconcile flag/ok) — the client computes the resulting field values using
// the same lib/lottery/logic.ts helpers the original inline functions used,
// and this endpoint just persists them.
export async function PATCH(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const book = await prisma.book.findUnique({ where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } } });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });

  // A book that has been taken out is a record, not stock. Editing one
  // would quietly bring it back into play through a route that never asks
  // for the PIN; putting it back is its own endpoint, which does.
  if (book.removedAt) {
    return NextResponse.json({ error: "That book has been taken out of the system." }, { status: 409 });
  }

  const patch = await request.json().catch(() => null);
  if (!patch || typeof patch !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const data: Record<string, string | number | boolean | null> = {};
  if (typeof patch.status === "string") data.status = toUpperStatus(patch.status as BookStatus);
  // Refused here and not only by leaving the button off the menu: this
  // route takes whatever status it is sent, and "sold out, straight from
  // the safe" is the one move that makes a missing book look accounted for.
  if (data.status === "SOLD") {
    const refused = soldOutProblem(book.status.toLowerCase() as BookStatus);
    if (refused) return NextResponse.json({ error: refused }, { status: 409 });
  }
  if ("returnType" in patch) data.returnType = toUpperReturnType(patch.returnType as ReturnType | null);
  for (const key of STRING_FIELDS) {
    if (key in patch) data[key] = patch[key] === null ? null : String(patch[key]);
  }
  for (const key of NUMBER_FIELDS) {
    if (key in patch) data[key] = patch[key] === null ? null : Number(patch[key]);
  }
  for (const key of BOOL_FIELDS) {
    if (key in patch) data[key] = Boolean(patch[key]);
  }
  if ("vendingMachine" in patch) {
    const m = patch.vendingMachine;
    // Null means "not in vending". Anything else has to be a real machine
    // number, or a book lands in a tab that doesn't exist and vanishes.
    if (m === null) data.vendingMachine = null;
    else {
      const n = Math.round(Number(m));
      if (!Number.isFinite(n) || n < 1 || n > 20) {
        return NextResponse.json({ error: "vendingMachine must be between 1 and 20" }, { status: 400 });
      }
      data.vendingMachine = n;
    }
  }
  if ("slot" in patch) {
    // Blank clears it. Otherwise it's a bin on a real rack, so it has to be a
    // whole positive number — a "0" or a stray decimal would sort the row
    // somewhere nobody expects and there's no rack position it could mean.
    const s = patch.slot;
    if (s === null || s === "") data.slot = null;
    else {
      const n = Number(s);
      if (!Number.isInteger(n) || n < 1 || n > 999) {
        return NextResponse.json({ error: "Box number must be a whole number between 1 and 999" }, { status: 400 });
      }
      data.slot = n;
    }
  }

  const updated = await prisma.book.update({
    where: { id: book.id },
    data,
    include: { readings: true },
  });

  return NextResponse.json(serializeBook(updated));
}

/**
 * Taking a book out of the day.
 *
 * This no longer deletes anything. A $600 book leaving with nothing behind
 * to say it ever arrived is the shape of a loss nobody can investigate, so
 * the row stays — marked, with the date, the account that did it and
 * whatever reason they gave. `getLotteryData` filters it out of everything
 * else, so every count, total and settlement behaves exactly as it did when
 * the row was really deleted.
 *
 * No PIN here, deliberately. This step is reversible and, more to the
 * point, LOUD: the book appears in Recently Removed on the day's own report
 * panel, under the stock balance, where a manager looks every evening. A
 * clerk who has to fetch somebody to mark a damaged book is a clerk who
 * stops marking damaged books, and a removal nobody records is worse than
 * one recorded in the open.
 *
 * The gate is on the step after this one — purging the row for good, which
 * is the step that destroys the evidence.
 */
export async function DELETE(request: Request, ctx: RouteContext<"/api/lottery/books/[bookNumber]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { bookNumber: bookNumberParam } = await ctx.params;
  const bookNumber = decodeURIComponent(bookNumberParam);
  const book = await prisma.book.findUnique({ where: { storeId_bookNumber: { storeId: session.storeId, bookNumber } } });
  if (!book) return NextResponse.json({ error: "Book not found" }, { status: 404 });
  if (book.removedAt) return NextResponse.json({ error: "That book has already been taken out." }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;

  const who = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
  const reason = String(body?.reason ?? "").trim().slice(0, 200);
  const on = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date ?? "")) ? String(body?.date) : null;

  const removed = await prisma.book.update({
    where: { id: book.id },
    data: {
      removedAt: new Date(),
      removedOn: on,
      removedBy: who?.email ?? null,
      removedReason: reason || null,
    },
    include: { readings: true },
  });
  // The removed row comes back so the Recently Removed list can name the
  // account straight away, rather than showing "unknown account" until the
  // next page load tells it something it already knew.
  return NextResponse.json(serializeRemovedBook(removed));
}
