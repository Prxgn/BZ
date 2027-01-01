import type { LotteryBook, LotteryData } from "./types";
import {
  activatedTodayCount,
  booksMissingReading,
  fullReturnTodayCount,
  getReport,
  partialReturnTodayCount,
  receivedTodayCount,
  vendingBooks,
} from "./logic";

/**
 * Closing a day, as a sequence.
 *
 * Every piece of this already existed — the report, the counter, the safe,
 * the returns — as panels you could wander between in any order, with
 * nothing to say what was next or when you were done. A close-out is not a
 * dashboard. It is a procedure with a beginning, one job at a time, and a
 * finish line, and this is that procedure.
 */

export type StepId = "report" | "receive" | "vending" | "counter" | "close";

export interface Step {
  id: StepId;
  /** What the tab says. */
  label: string;
  /** What to do here, in the imperative — the one line at the top of the
      step. A step that does not say what it wants is a step somebody has to
      work out, and working it out is the thing the sequence exists to stop. */
  instruction: string;
}

export const CLOSE_STEPS: Step[] = [
  { id: "report", label: "Report", instruction: "Key the figures off the terminal report" },
  { id: "receive", label: "Receive", instruction: "Scan the books that came in today" },
  { id: "vending", label: "Vending", instruction: "Count what is left in each machine" },
  { id: "counter", label: "Counter", instruction: "Count what is left on the counter" },
  { id: "close", label: "Close", instruction: "Check the day over and close it" },
];

/**
 * The steps this store actually has.
 *
 * A shop with no vending machine should not be walked through a vending
 * step every night to confirm it still has no vending machine. Dropped only
 * when there is genuinely nothing there — a machine configured but empty
 * still gets its step, because an empty machine is a thing worth seeing.
 */
export function stepsFor(data: LotteryData): Step[] {
  const hasVending = (data.vendingMachines ?? 1) > 1 || vendingBooks(data).length > 0;
  return CLOSE_STEPS.filter((s) => s.id !== "vending" || hasVending);
}

export function stepIndex(steps: Step[], id: StepId): number {
  const i = steps.findIndex((s) => s.id === id);
  return i < 0 ? 0 : i;
}

/**
 * Has anything at all happened on this day?
 *
 * "Start End of Day" means a day with nothing on it. The flag alone was
 * never enough to tell: a day can carry readings, typed report figures or
 * books received without anybody having pressed the button, and offering to
 * START a day that already has an afternoon's work in it reads as an app
 * that has not been paying attention.
 *
 * Deliberately generous about what counts. The cost of treating a day with
 * one stray figure as "in progress" is one extra click on Back; the cost of
 * treating a day with real work on it as new is a screen that offers to
 * begin something already half done.
 */
export function dayHasWork(data: LotteryData, date: string): boolean {
  const rep = data.reportsByDate?.[date];
  if (rep) {
    if (rep.dayStarted) return true;
    // A day somebody closed is the most finished a day gets. Offering to
    // start it is the one thing the screen must never do.
    if (rep.closedAt) return true;
    // Any figure typed off the terminal report.
    const money = [rep.grossSales, rep.cancels, rep.debits, rep.paysOnline, rep.couponCash, rep.discounts, rep.paysInstant];
    if (money.some((v) => (Number(v) || 0) !== 0)) return true;
    // A begin that somebody counted, including a counted zero.
    if (rep.beginOverride !== null && rep.beginOverride !== undefined) return true;
    // Book counts off the paper, including a typed zero — typing 0 is still
    // somebody saying "none", which is work.
    const counts = [rep.receivedReported, rep.activatedReported, rep.partialReturnReported, rep.fullReturnReported];
    if (counts.some((v) => v !== null && v !== undefined)) return true;
  }

  return data.books.some(
    (b) =>
      b.readings?.[date] !== undefined ||
      b.dateReceived === date ||
      b.dateActivated === date ||
      b.dateReturned === date ||
      b.dateSoldOut === date
  );
}

/** One figure off the paper report against what the app counted. */
export interface CountMismatch {
  what: string;
  reported: number;
  counted: number;
}

export interface DayCheck {
  /** Books out selling that nobody filed a reading for. These are the whole
      reason a close-out check exists: a book nobody counted is
      indistinguishable from a book that sold nothing, and the difference is
      real money. */
  missingReadings: LotteryBook[];
  /** Figures typed off the paper report that disagree with what was scanned. */
  mismatches: CountMismatch[];
  /** Nothing outstanding. Not a gate — a day can always be closed — but the
      difference between finishing and giving up should be on the screen. */
  clean: boolean;
}

export function closeDayCheck(data: LotteryData, date: string): DayCheck {
  const rep = getReport(data, date);
  const reported = (key: keyof typeof rep): number | null => {
    const v = rep[key] as number | null | undefined;
    return v === null || v === undefined ? null : Number(v);
  };

  const pairs: [string, number | null, number][] = [
    ["Books received", reported("receivedReported"), receivedTodayCount(data, date)],
    ["Books activated", reported("activatedReported"), activatedTodayCount(data, date)],
    ["Returned in part", reported("partialReturnReported"), partialReturnTodayCount(data, date)],
    ["Returned in full", reported("fullReturnReported"), fullReturnTodayCount(data, date)],
  ];

  // Only where a figure was actually typed. A blank box is somebody who has
  // not got to it yet, which is a different thing from a disagreement and
  // should not be dressed up as one.
  const mismatches = pairs
    .filter(([, r, c]) => r !== null && r !== c)
    .map(([what, r, counted]) => ({ what, reported: r as number, counted }));

  const missingReadings = booksMissingReading(data, date);
  return { missingReadings, mismatches, clean: missingReadings.length === 0 && mismatches.length === 0 };
}

/**
 * Which way a day is drawn: walked a step at a time, or all on one page.
 *
 * The steps are the act of closing a day. Once it is closed there is
 * nothing left to walk, and it is the whole page that somebody wants: what
 * was sold, what was counted, what is in the safe. A closed day used to
 * drop back into the steps from its starting screen ("Carry on with the
 * day"), and offered to be finished a second time. It is read on one page
 * until somebody re-opens it.
 */
export function dayView(asked: "steps" | "all", closedAt: string | null | undefined): "steps" | "all" {
  return closedAt ? "all" : asked;
}
