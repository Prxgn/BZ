import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession, type SessionPayload } from "./session";
import { canAccess } from "./policy";
import { actingStore } from "./acting";
import { databaseReady, readinessMessage } from "@/lib/db/ready";

type Guarded =
  | { session: SessionPayload; response: null }
  | { session: null; response: NextResponse };

const REVOKED = NextResponse.json({ error: "Your session is no longer valid. Sign in again." }, { status: 401 });

/**
 * Authenticate, and — when given the request — authorize.
 *
 * The request argument is what lets one call do both: the policy needs the
 * path and method to decide, and every route already has the request in hand.
 * Routes that don't pass it are caught by the build check, because a guard
 * that silently degrades to "authenticated only" is the failure mode this is
 * meant to prevent.
 *
 * The session cookie is signed and self-contained, which makes it fast but
 * also makes it a 30-day bearer token that nothing can take back. That was
 * survivable while accounts were created by hand; it isn't once an owner can
 * remove staff, because "Remove" would have ended nothing — the person's
 * cookie kept working for up to a month, with whatever role it was minted
 * with. So the cookie is treated as a claim to be checked, not as the
 * authority: one lookup by primary key confirms the account still exists, is
 * still enabled, and still holds the role and store the cookie asserts. The
 * role that reaches the policy is the one in the database.
 */
export async function requireSession(request?: Request): Promise<Guarded> {
  /* Before the cookie, before anything: is this the database the code was
     written for? Every API route comes through here, so this one line is
     what turns "500 about a column, and a spinner" into "503 naming the
     migration". Cached per process after the first answer. */
  const ready = await databaseReady();
  if (!ready.ok) {
    return {
      session: null,
      response: NextResponse.json({ error: readinessMessage(ready) }, { status: 503, headers: { "Retry-After": "15" } }),
    };
  }

  const claim = await getSession();
  if (!claim) {
    return { session: null, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const user = await prisma.user.findUnique({
    where: { id: claim.userId },
    select: { id: true, role: true, storeId: true, disabled: true, platformAdmin: true },
  });
  // Deleted or switched off: the cookie is stale and access ends now.
  if (!user || user.disabled) return { session: null, response: REVOKED };

  /* Which store this request acts on. Normally the account's own; another
     one only while owner's mode is on, which is read here out of the live
     row. Revoking it strands the session back in its own store on the very
     next request rather than in thirty days. */
  const acting = actingStore(user, claim.storeId);
  if (!acting) return { session: null, response: REVOKED };

  // Live role, not the one minted into the cookie — demoting an owner has to
  // take effect on their next request, not on their next sign-in.
  const session: SessionPayload = { ...claim, storeId: acting.storeId, role: user.role };

  if (request) {
    const { pathname } = new URL(request.url);
    if (!canAccess(session.role, pathname, request.method)) {
      // 403, not 404: the caller is a real user who simply isn't allowed. A
      // clerk hitting this has usually just followed a stale link.
      return {
        session: null,
        response: NextResponse.json(
          { error: "Your account doesn't have access to this", role: session.role },
          { status: 403 }
        ),
      };
    }
  }

  return { session, response: null };
}

/**
 * Owner's mode: the person who runs the app, not the person who runs a store.
 *
 * This is the one guard in the app that deliberately does NOT scope to a
 * store, which is exactly why it is its own function and why it reads the
 * flag out of the database on every request rather than trusting the
 * cookie. The session is a signed 30-day bearer token; nothing about it can
 * be withdrawn. A flag that crosses tenancy must therefore be confirmed
 * against the live row, so that taking it away takes effect on the next
 * request instead of in a month.
 *
 * Being an OWNER is not enough. Every store has an owner, and the whole
 * point of the boundary is that one store's owner cannot see another's.
 */
export async function requirePlatformAdmin(request?: Request): Promise<Guarded> {
  const result = await requireSession(request);
  if (!result.session) return result;

  const user = await prisma.user.findUnique({
    where: { id: result.session.userId },
    select: { platformAdmin: true },
  });
  if (!user?.platformAdmin) {
    // Deliberately the same words a store owner gets anywhere else. There
    // is no reason to tell someone that an owner's mode exists.
    return {
      session: null,
      response: NextResponse.json({ error: "Your account doesn't have access to this" }, { status: 403 }),
    };
  }
  return result;
}

/** For the handful of places that need an explicit owner-only gate. */
export async function requireOwner(request?: Request): Promise<Guarded> {
  const result = await requireSession(request);
  if (!result.session) return result;
  if (result.session.role !== "OWNER") {
    return {
      session: null,
      response: NextResponse.json({ error: "Owner access required" }, { status: 403 }),
    };
  }
  return result;
}
