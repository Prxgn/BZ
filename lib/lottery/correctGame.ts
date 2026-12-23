import { currentPosition } from "./logic";
import type { LotteryBook } from "./types";

/**
 * Putting right what a ticket was filed as.
 *
 * Game 1763 is a $20 ticket and a store had it on file at $30. Nothing in the
 * app could mend that: a book's price could not be changed at all, and the
 * catalog's could only be changed by pasting the game again, which left every
 * book already filed at the wrong price and then refused the next one for
 * disagreeing with it.
 *
 * A price belongs to the GAME, so correcting one book corrects its game and
 * the game's other books still in the store. Books already sold out or sent
 * back are left alone unless they are the one being edited: their weeks have
 * been settled with the lottery, and those figures should only move because
 * somebody asked for that book.
 */
export interface GameCorrection {
  gameName: string;
  price: number;
  ticketCount: number;
}

export type BookFix = Pick<LotteryBook, "bookNumber" | "gameName" | "price" | "ticketCount" | "totalValue" | "returnValue">;

export type CorrectionPlan = { ok: true; books: BookFix[] } | { ok: false; error: string };

const inStore = (b: LotteryBook) => b.status !== "sold" && b.status !== "returned";

/** The furthest any count has got, which the book must be big enough to hold. */
function furthest(b: LotteryBook): number {
  return Math.max(b.activationStart || 0, ...Object.values(b.readings));
}

export function correctionProblem(to: GameCorrection): string | null {
  if (!Number.isInteger(to.price) || to.price < 1 || to.price > 100) {
    return "Ticket price has to be a whole dollar amount from $1 to $100.";
  }
  if (!Number.isInteger(to.ticketCount) || to.ticketCount < 1 || to.ticketCount > 1000) {
    return "Tickets in a book has to be a whole number from 1 to 1000.";
  }
  return null;
}

export function planCorrection(
  books: LotteryBook[],
  target: { gameNumber: string; bookNumber?: string | null },
  /** Book size on file for the game, or the edited book's own. */
  sizeWas: number | null,
  to: GameCorrection
): CorrectionPlan {
  const problem = correctionProblem(to);
  if (problem) return { ok: false, error: problem };

  const fixes: BookFix[] = [];
  for (const b of books) {
    const edited = !!target.bookNumber && b.bookNumber === target.bookNumber;
    const sibling = !!target.gameNumber && b.gameNumber === target.gameNumber && inStore(b);
    if (!edited && !sibling) continue;

    // A sibling with a size of its own was given it on purpose. Only one
    // carrying the size being corrected shares the mistake.
    const ticketCount = edited || b.ticketCount === sizeWas ? to.ticketCount : b.ticketCount;
    if (furthest(b) > ticketCount) {
      return {
        ok: false,
        error: `Book ${b.bookNumber} has already been counted to ${furthest(b)}, so it can't hold only ${ticketCount} tickets.`,
      };
    }

    // Credit is frozen when a book goes back. If it was worked out from the
    // old price it is worked out again; one that says anything else is what
    // the lottery really paid, and stays.
    const credit = (price: number, count: number) => Math.max(0, count - currentPosition(b)) * price;
    const returnValue =
      b.returnValue !== null && b.returnValue === credit(b.price, b.ticketCount)
        ? credit(to.price, ticketCount)
        : b.returnValue;

    fixes.push({
      bookNumber: b.bookNumber,
      gameName: to.gameName,
      price: to.price,
      ticketCount,
      totalValue: to.price * ticketCount,
      returnValue,
    });
  }
  return { ok: true, books: fixes };
}
