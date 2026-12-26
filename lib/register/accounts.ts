/* ---------------------------------------------------------
   House accounts: what a customer owes, and what may be put on it.

   Pure, like the cart — the till and the server both ask the same
   questions here, and it reaches no database. Everything is whole cents.

   An account is the store lending money. So the two things that matter
   are that what somebody owes is always the same sum wherever it is
   read, and that a limit the owner set is a limit: checked by the
   server, at the moment the sale is stored, against what is owed then.
--------------------------------------------------------- */

export type EntryKind = "CHARGE" | "PAYMENT";

export interface Entry {
  kind: EntryKind;
  cents: number;
  /** Taken back. Kept on the statement, counted in nothing. */
  voided: boolean;
}

/** How a payment on an account can be made. Not EBT: benefits buy food, not debt. */
export const PAY_KINDS = ["cash", "card", "check"] as const;
export type PayKind = (typeof PAY_KINDS)[number];

/** The most an account's limit, or one payment, can be. A slipped digit is not a credit line. */
export const MAX_ACCOUNT_CENTS = 5_000_000;

/** What is owed: everything charged, less everything paid. */
export function balanceCents(entries: readonly Entry[]): number {
  let owed = 0;
  for (const e of entries) {
    if (e.voided) continue;
    owed += e.kind === "CHARGE" ? e.cents : -e.cents;
  }
  return owed;
}

/** What may still be charged, or null where the owner set no limit. */
export function availableCents(limitCents: number, owedCents: number): number | null {
  return limitCents > 0 ? Math.max(0, limitCents - owedCents) : null;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Why this much cannot go on this account, or null if it can. */
export function chargeProblem(account: { name: string; active: boolean; limitCents: number; owedCents: number }, cents: number): string | null {
  if (!Number.isFinite(cents) || cents <= 0) return "Nothing to put on the account.";
  if (!account.active) return `${account.name}'s account is closed.`;
  const room = availableCents(account.limitCents, account.owedCents);
  if (room !== null && cents > room) {
    return room > 0
      ? `${account.name} has ${money(room)} left on their account. Take the rest another way.`
      : `${account.name} is at their limit of ${money(account.limitCents)}.`;
  }
  return null;
}

/**
 * Why this payment cannot be taken, or null if it can.
 *
 * Never more than is owed: an account that goes below nothing is the
 * store holding a customer's money with no record of why, and the usual
 * cause is a payment keyed twice.
 */
export function paymentProblem(owedCents: number, cents: number): string | null {
  if (!Number.isFinite(cents) || cents <= 0) return "How much are they paying?";
  if (cents > MAX_ACCOUNT_CENTS) return "That is too much for one payment.";
  if (owedCents <= 0) return "They don't owe anything.";
  if (cents > owedCents) return `They only owe ${money(owedCents)}.`;
  return null;
}

/** An account's name as it is kept: trimmed, one space between words. */
export function accountName(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, 60) : "";
}

/** A limit typed as dollars, in cents. Blank or zero is no limit; null is not a limit at all. */
export function limitCentsOf(raw: unknown): number | null {
  if (raw === "" || raw === null || raw === undefined) return 0;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  const cents = Math.round(n * 100);
  return cents > MAX_ACCOUNT_CENTS ? null : cents;
}

export interface StatementRow<T> {
  entry: T;
  /** What was owed once this entry had happened. */
  owedCents: number;
}

/**
 * A statement: every entry, oldest first, with what was owed after it.
 * A voided entry is listed where it happened and moves nothing.
 */
export function statement<T extends Entry & { at: string }>(entries: readonly T[]): StatementRow<T>[] {
  let owed = 0;
  return [...entries]
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((entry) => {
      if (!entry.voided) owed += entry.kind === "CHARGE" ? entry.cents : -entry.cents;
      return { entry, owedCents: owed };
    });
}
