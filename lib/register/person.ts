/* ---------------------------------------------------------
   Who is ringing.

   One clerk login is often shared by a whole shift, so the login says
   which store and which drawer, and not which person. An employee can
   sign in at the till with the PIN they clock in with; from then on the
   sales, voids, refunds and no-sales made there carry their name, on
   the receipt and in the reports.

   It names a person and grants nothing: what a till may do without a
   manager is still decided by the login. This file is the rules and
   reaches no database and no secret.
--------------------------------------------------------- */

/** The cookie that remembers who signed in. Kept apart from the login's. */
export const RINGING_COOKIE = "tl_ringing";
/** Longer than anybody works, shorter than a day: tomorrow's opener is asked again. */
export const RINGING_HOURS = 16;
/** Sent only to the register's own routes: nothing else has a use for it. */
export const RINGING_PATH = "/api/register";

export interface Ringing {
  storeId: string;
  cashierId: string;
  /** A mark of the PIN they signed in with. A new PIN ends the old sign-in. */
  pin: string;
  /** Unix seconds. */
  exp: number;
}

/** Who is on the till, as far as these rules need to know. */
export interface OnTill {
  role: "OWNER" | "CLERK";
  /** The name a receipt prints. */
  cashier: string;
  ringing?: { name: string; manager?: boolean } | null;
}

/**
 * Whose word is enough here without the manager PIN, or null.
 *
 * The owner's login is a manager's, whoever is ringing on it. On a
 * clerk's login, only an employee marked a manager who has signed in
 * with their own PIN — and then the approval carries their name, which
 * a PIN the whole shift knows never could.
 */
export function approvesAlone(who: OnTill): string | null {
  if (who.role === "OWNER") return who.cashier;
  return who.ringing?.manager === true ? who.ringing.name : null;
}

export const SIGN_IN_WHY = "Sign in with your PIN first: tap Who's ringing? at the top.";

/**
 * Must somebody sign in before this till rings?
 *
 * Only where the owner asked for it, only on a clerk's login — the
 * owner's login already says who — and only while somebody has a PIN to
 * sign in with: a store must never be left unable to ring because the
 * last PIN was taken away.
 */
export function mustSignIn(storeAsks: boolean, who: OnTill, somebodyHasPin: boolean): boolean {
  return storeAsks && somebodyHasPin && who.role !== "OWNER" && !who.ringing;
}

/** What was read from the cookie, if it is the right shape at all. */
export function ringingOf(raw: unknown): Ringing | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100;
  if (!text(r.storeId) || !text(r.cashierId) || !text(r.pin)) return null;
  if (typeof r.exp !== "number" || !Number.isFinite(r.exp)) return null;
  return { storeId: r.storeId as string, cashierId: r.cashierId as string, pin: r.pin as string, exp: r.exp };
}

/** When a sign-in made now runs out. */
export const ringingUntil = (nowSeconds: number): number => nowSeconds + RINGING_HOURS * 3600;

/**
 * Does this sign-in still stand?
 *
 * It was made in this store, it has not run out, and the PIN it was
 * made with is still that employee's: `pinNow` is the mark of the PIN on
 * file, or null when they have none or no longer work here.
 */
export function stillRinging(r: Ringing, storeId: string, pinNow: string | null, nowSeconds: number): boolean {
  return r.storeId === storeId && r.exp > nowSeconds && pinNow !== null && r.pin === pinNow;
}
