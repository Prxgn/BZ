// Who may reach what.
//
// The role field has existed since the first schema and was never once checked,
// which meant a clerk login could read the P&L, margins, vendor costs, and
// settlement. This is the single place that decides otherwise — one list rather
// than forty hand-written guards, because a guard someone forgets to add is
// indistinguishable from no guard at all.

export type Role = "OWNER" | "CLERK";

/**
 * API paths a CLERK may use. Everything else is owner-only.
 *
 * A clerk runs the lottery: counting books, taking readings, scanning tickets,
 * and seeing the lottery day's own numbers. They do not see what the store
 * paid for anything, what it earns, or what it owes.
 */
const CLERK_ALLOWED: RegExp[] = [
  // Their own session and password.
  /^\/api\/auth\/(login|logout|me)$/,
  /^\/api\/account\/password$/,

  // The lottery, end to end — including its reports, which is the whole point
  // of a clerk having a login.
  /^\/api\/lottery\//,

  // Store identity is needed to read a scan (lottery state drives the barcode
  // layout). Writes are refused separately below.
  /^\/api\/store$/,

  // Tasks and messages — the whole point of which is that a clerk can be told
  // something and can raise something. Every route under here scopes its own
  // reads to what this person may see (lib/inbox/access.ts), and the few
  // management-only actions inside it — creating a task, closing a
  // conversation, editing anything about a task other than its status —
  // check the role themselves rather than relying on the path.
  /^\/api\/inbox(\/|$)/,

  // The register. Ringing sales is what a clerk is on shift to do. What a
  // clerk may NOT do alone inside it is checked there, not here: a void
  // needs the manager PIN, and putting the day onto the close-out is
  // owner-only (requireOwner), because a path rule cannot tell a sale
  // from a void.
  /^\/api\/register\//,
];

/** Paths a clerk may READ but never WRITE. */
const CLERK_READ_ONLY: RegExp[] = [/^\/api\/store$/];

/**
 * Lottery sub-paths that change store-wide configuration rather than today's
 * count — a clerk shouldn't be editing the store's commission rate mid-shift.
 *
 * The scan profile is deliberately NOT here. It's derived from a barcode the
 * clerk just scanned and is rejected server-side unless the numbers they type
 * reconstruct that barcode exactly, so it can't be set to anything arbitrary —
 * and the person holding the ticket is the only one who can teach it.
 */
const CLERK_DENIED: RegExp[] = [/^\/api\/lottery\/store$/];

export function canAccess(role: Role, pathname: string, method: string): boolean {
  if (role === "OWNER") return true;

  const isWrite = method !== "GET" && method !== "HEAD";

  if (CLERK_DENIED.some((re) => re.test(pathname))) return false;
  if (isWrite && CLERK_READ_ONLY.some((re) => re.test(pathname))) return false;

  return CLERK_ALLOWED.some((re) => re.test(pathname));
}

/**
 * Modules a CLERK sees unlocked in the sidebar. Everything else renders as a
 * blurred preview — visible enough to know it exists, unreadable.
 */
export const CLERK_MODULES = new Set(["inbox", "register", "lottery", "account"]);

export function canSeeModule(role: Role, moduleId: string): boolean {
  return role === "OWNER" || CLERK_MODULES.has(moduleId);
}
