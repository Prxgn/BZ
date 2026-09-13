import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession, type SessionPayload } from "./session";
import { canAccess } from "./policy";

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
  const claim = await getSession();
  if (!claim) {
    return { session: null, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const user = await prisma.user.findUnique({
    where: { id: claim.userId },
    select: { id: true, role: true, storeId: true, disabled: true },
  });
  // Deleted, switched off, or moved: the cookie is stale and access ends now.
  if (!user || user.disabled || user.storeId !== claim.storeId) {
    return { session: null, response: REVOKED };
  }

  // Live role, not the one minted into the cookie — demoting an owner has to
  // take effect on their next request, not on their next sign-in.
  const session: SessionPayload = { ...claim, role: user.role };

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
