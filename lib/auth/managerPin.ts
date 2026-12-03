import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "./password";

/**
 * The manager's PIN.
 *
 * It exists for one job: taking a book out of the system. That is the only
 * action in the lottery module that destroys stock on purpose, and so the
 * only one an employee could use to cover a book that walked out of the
 * building — mark it gone, and the shelf value drops to match the shelf.
 * Everything else a clerk can do leaves a trail that disagrees with itself
 * if it is a lie.
 *
 * Three things make it worth having rather than theatre:
 *
 *  - It is checked HERE, on the server, on the request that does the work.
 *    A prompt in front of a button is a question a person can decline to
 *    answer by not using the button — the network tab is right there.
 *  - It is stored the way a password is stored: scrypt, salted, one way.
 *    Nothing in the database, in a backup, or in an API response can be read
 *    back into the four digits somebody types.
 *  - No PIN set means nothing can be removed. A gate that opens when it has
 *    not been configured is worse than no gate, because everyone believes
 *    there is one.
 *
 * It is not a second login and does not try to be. Anyone who knows it can
 * use it, which is why the row survives the removal with the account that
 * did it written on it: the PIN stops a casual clerk, and the record is what
 * answers the question afterwards.
 */

export const PIN_MIN = 4;
export const PIN_MAX = 12;

/** What the PIN has to look like, in words, for a message to a person. */
export const PIN_RULE_TEXT = `A manager PIN is ${PIN_MIN} to ${PIN_MAX} digits.`;

/** Digits only, trimmed. Anything else is not a PIN. */
export function normalizePin(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  if (s.length < PIN_MIN || s.length > PIN_MAX) return null;
  return s;
}

/**
 * PINs somebody would try first.
 *
 * Refused outright rather than merely discouraged. A four digit PIN has ten
 * thousand possibilities and perhaps a dozen anybody actually guesses; a
 * manager who picks 1234 has set the gate to "open" while believing they
 * locked it, which is the exact failure this whole thing exists to avoid.
 */
const TOO_OBVIOUS = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "1234", "12345", "123456", "4321", "0123", "1212", "6969", "1004", "2000", "1122",
]);

export function pinIsTooObvious(pin: string): boolean {
  return TOO_OBVIOUS.has(pin);
}

export function hashPin(pin: string): string {
  return hashPassword(pin);
}

export type PinCheck =
  | { ok: true }
  | { ok: false; status: number; error: string; needsPin?: boolean };

/**
 * Check a PIN against the store's.
 *
 * The wrong-PIN path waits before answering. Guessing four digits over a
 * network is only practical at speed, and a quarter of a second turns ten
 * thousand tries from minutes into most of a day — long enough that the
 * removal record, which is written whatever happens, is read first.
 */
export async function checkManagerPin(storeId: string, raw: unknown): Promise<PinCheck> {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { managerPinHash: true } });
  if (!store) return { ok: false, status: 404, error: "Store not found" };

  if (!store.managerPinHash) {
    return {
      ok: false,
      status: 409,
      needsPin: true,
      error: "No manager PIN has been set for this store. A manager sets one in Store Settings before any book can be taken out.",
    };
  }

  const pin = normalizePin(raw);
  if (!pin || !verifyPassword(pin, store.managerPinHash)) {
    await new Promise((r) => setTimeout(r, 250));
    return { ok: false, status: 403, error: "That manager PIN is not right." };
  }

  return { ok: true };
}
