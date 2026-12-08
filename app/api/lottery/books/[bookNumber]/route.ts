import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { checkManagerPin } from "@/lib/auth/managerPin";
import { serializeBook, serializeRemovedBook, toUpperReturnType, toUpperStatus } from "@/lib/lottery/serialize";
import type { BookStatus, ReturnType } from "@/lib/lottery/types";

const STRING_FIELDS = ["dateActivated", "dateSoldOut", "dateReturned", "dateSettled", "lastReconciledDate", "gameNumber", "packNumber", "gameName"] as const;
const NUMBER_FIELDS = ["activationStart", "returnValue", "price", "ticketCount", "totalValue"] as const;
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
 * Two things guard it, and they do different jobs.
 *
 * The manager PIN, checked here on the request that does the work rather
 * than in the screen that collected it — a prompt in front of a button
 * stops nobody who can open the network tab. Removing a book is what makes
 * six hundred dollars of stock stop counting, which is exactly the move
 * somebody would reach for to cover a book that left in a pocket.
 *
 * And the row survives it. This used to be a real DELETE; a book leaving
 * with nothing behind to say it ever arrived is the shape of a loss nobody
 * can investigate. The row stays, marked, with the date, the account that
 * did it and whatever reason they gave, and it prints itself on the day's
 * own report under the stock balance. `getLotteryData` filters it out of
 * everything else, so every count, total and settlement behaves exactly as
 * it did when the row was really deleted.
 *
 * Putting one back is free, because the gate is on stock leaving, not on
 * somebody undoing their own mis-tap. Erasing the row for good is a
 * separate endpoint behind the same PIN.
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
  const check = await checkManagerPin(session.storeId, body?.pin);
  if (!check.ok) {
    return NextResponse.json({ error: check.error, needsPin: check.needsPin ?? false }, { status: check.status });
  }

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
