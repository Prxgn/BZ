import type { PrismaClient } from "@/generated/prisma/client";
import { hashPassword } from "@/lib/auth/password";
import { emailProblem, normalizeEmail, passwordProblem } from "@/lib/auth/users";
import { hashPin, normalizePin, PIN_RULE_TEXT } from "@/lib/auth/managerPin";
import { LOTTERY_STATES, type LotteryStateCode } from "@/lib/lottery/types";

/**
 * Standing up a store, in one place.
 *
 * There are two callers — the Stores screen in owner's mode, and the
 * command-line script that predates it — and they must agree, because the
 * ways a store can be created wrong are not obvious and are not recoverable
 * from inside the app:
 *
 *  - A store with no owner cannot be signed into and appears nowhere. It is
 *    unreachable from the app and invisible from outside it, so the whole
 *    thing is one statement: both rows or neither.
 *  - A username stored with a capital letter can never be signed into. Login
 *    lowercases what it is given before looking it up, so the row is simply
 *    never found and every attempt reads as a wrong password. The first two
 *    accounts this app ever had were created that way.
 *  - A username is unique across the whole app, not per store, so a clash
 *    may be with an account in a store the caller cannot see.
 *
 * Nothing is shared with an existing store. A store is the tenancy boundary:
 * books, reports, staff, tasks and messages all hang off its id and every
 * query scopes to the caller's own.
 */

/* Deliberately NOT re-exported from here. This module reaches Prisma and
   node:crypto, so a client component importing the state list from it
   drags both into the browser bundle — which is not a warning, it is
   Turbopack refusing to build the page. The list lives in
   lib/lottery/types.ts, which imports nothing. */
export type LotteryState = LotteryStateCode;

export interface NewStore {
  storeName: string;
  legalEntity?: string;
  lotteryState: string;
  ownerEmail: string;
  ownerPassword: string;
  /** Optional, but nothing can be removed from the lottery until one is set. */
  managerPin?: string | null;
}

export type NewStoreResult =
  | { ok: true; storeId: string; storeName: string; email: string; sameNameAs: string[] }
  | { ok: false; error: string };

/**
 * Create a store and its first owner, or explain why not.
 *
 * Returns the refusal rather than throwing it: every reason to refuse here
 * is something a person typed, so each one has to come back as a sentence
 * that person can act on.
 */
export async function createStoreWithOwner(db: PrismaClient, input: NewStore): Promise<NewStoreResult> {
  const storeName = (input.storeName ?? "").trim();
  const legalEntity = (input.legalEntity ?? "").trim();
  const state = (input.lotteryState ?? "OTHER").trim().toUpperCase();
  const email = normalizeEmail(input.ownerEmail);
  const password = input.ownerPassword ?? "";

  if (!storeName) return { ok: false, error: "Give the store a name" };
  if (storeName.length > 120) return { ok: false, error: "That store name is too long" };
  if (!(LOTTERY_STATES as readonly string[]).includes(state)) {
    return { ok: false, error: `Pick a state: ${LOTTERY_STATES.join(", ")}` };
  }

  const bad = emailProblem(email) ?? passwordProblem(password);
  if (bad) return { ok: false, error: bad };

  let pinHash: string | null = null;
  if (input.managerPin) {
    const pin = normalizePin(input.managerPin);
    if (!pin) return { ok: false, error: PIN_RULE_TEXT };
    pinHash = hashPin(pin);
  }

  const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (taken) return { ok: false, error: `"${email}" is already a login on this app. Pick another.` };

  /* A duplicate name is reported, not refused. A chain really does run two
     stores called "Onestop", and the id is what separates them. */
  const sameName = await db.store.findMany({ where: { name: storeName }, select: { id: true } });

  const store = await db.store.create({
    data: {
      name: storeName,
      legalEntity,
      lotteryState: state as LotteryState,
      taxState: state === "OTHER" ? "" : state,
      ...(pinHash ? { managerPinHash: pinHash } : {}),
      // Nested, so the store and its owner are one statement. A store that
      // got created while its owner did not would be unreachable.
      users: { create: [{ email, passwordHash: hashPassword(password), role: "OWNER" }] },
    },
    select: { id: true, name: true },
  });

  return { ok: true, storeId: store.id, storeName: store.name, email, sameNameAs: sameName.map((s) => s.id) };
}
