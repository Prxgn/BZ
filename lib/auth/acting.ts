/**
 * Which store a session is allowed to be acting for.
 *
 * Every other query in the app scopes to `session.storeId`, so this one
 * function decides what that value is permitted to be. It used to be a line
 * repeated in three places — the API guard, /api/auth/me and the page — and
 * three copies of a tenancy rule is two chances to fix a bug in only two of
 * them.
 *
 * The rule: a cookie may name the store its account belongs to. It may name
 * a different one ONLY while the account has owner's mode, and `admin` here
 * must be read from the live row rather than from the cookie — the cookie is
 * a signed 30-day bearer token that nothing can withdraw, so a flag that
 * crosses the tenancy boundary has to be confirmed on every request. Turning
 * owner's mode off then strands that session back in its own store on its
 * very next request, which is the point.
 */

export interface ActingAccount {
  /** The store this login belongs to. */
  storeId: string;
  /** Owner's mode, as the database has it right now. */
  platformAdmin: boolean;
}

export interface Acting {
  /** The store this request acts on. */
  storeId: string;
  /** True when that is not the login's own store. */
  visiting: boolean;
}

/**
 * Null means the cookie is making a claim it is not entitled to, and the
 * caller should treat the session as revoked rather than quietly falling
 * back to the account's own store. Falling back would be worse than
 * refusing: somebody who had been demoted would carry on working, in a
 * store that looked right, writing to the wrong books.
 */
export function actingStore(user: ActingAccount, claimed: string): Acting | null {
  if (user.storeId === claimed) return { storeId: claimed, visiting: false };
  if (user.platformAdmin) return { storeId: claimed, visiting: true };
  return null;
}
