import { prisma } from "@/lib/prisma";
import type { Role } from "./policy";

// Staff management, and the rules that keep a store reachable.
//
// Everything here exists because the app had no way to add or remove a person
// — accounts were created by running a script against the database, which is
// fine for one store the author owns and impossible for anyone else. Adding
// the ability to manage staff also adds the ability to lock a store out of
// itself, so the guards below matter as much as the feature.

/**
 * The shortest password the app will accept.
 *
 * Lowered from 8 to 7 on 17 Dec 2026, at the owner's instruction, so that
 * one store login could keep a password it already had. Recorded here
 * rather than just changed, because it is a security decision and not a
 * tuning one: it applies to every account on the app, existing and
 * future, and each character dropped divides the work of guessing by
 * about the size of the alphabet. This app holds a store's takings.
 *
 * Nothing stops it going back up. Existing hashes do not care what the
 * minimum is, so raising it again only affects the next password
 * somebody sets — and the two logins below seven would simply be asked
 * for a new one.
 */
export const MIN_PASSWORD = 7;

export interface PublicUser {
  id: string;
  email: string;
  role: Role;
  disabled: boolean;
  unblurLockedModules: boolean;
  createdAt: string;
}

/** Never serialise a user without going through this — it drops the hash. */
export function publicUser(u: {
  id: string;
  email: string;
  role: Role;
  disabled: boolean;
  unblurLockedModules: boolean;
  createdAt: Date;
}): PublicUser {
  return {
    id: u.id,
    email: u.email,
    role: u.role,
    disabled: u.disabled,
    unblurLockedModules: u.unblurLockedModules,
    createdAt: u.createdAt.toISOString(),
  };
}

/**
 * Sign-in names are compared lowercase, so they must be stored lowercase.
 *
 * This is not a style preference. The first two accounts ever created by
 * script were stored as "Onestop1" and "Employee"; login lowercases what it
 * is given before looking it up, so neither account could be signed into at
 * all until they were rewritten. Any path that writes an email goes through
 * here so that cannot happen twice.
 */
export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function emailProblem(email: string): string | null {
  if (!email) return "Enter a username or email";
  if (email.length > 200) return "That username is too long";
  if (/\s/.test(email)) return "A username can't contain spaces";
  // Deliberately permissive: the existing accounts are bare names like
  // "employee", not addresses, and a store that wants "till2" should get it.
  if (!/^[\w.@+-]+$/.test(email)) return "Use letters, numbers, and . _ - + @ only";
  return null;
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) return "Enter a password";
  if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
  if (password.length > 200) return "That password is too long";
  return null;
}

export function parseRole(raw: unknown): Role | null {
  return raw === "OWNER" || raw === "CLERK" ? raw : null;
}

/**
 * How many people can still administer this store.
 *
 * A store with no enabled owner is unrecoverable from inside the app: nobody
 * can add a user, re-enable one, or see the books, and the only way back is a
 * script run against the database. Every operation that could reduce this
 * count — deleting an owner, demoting one, disabling one — checks it first.
 */
export async function enabledOwnerCount(storeId: string, excludeUserId?: string): Promise<number> {
  return prisma.user.count({
    where: {
      storeId,
      role: "OWNER",
      disabled: false,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
  });
}

/**
 * Returns why this change would leave the store with no way in, or null when
 * it's safe. `next` describes the state the target user would end up in.
 */
export async function lockoutProblem(
  storeId: string,
  target: { id: string; role: Role; disabled: boolean },
  next: { role?: Role; disabled?: boolean; deleted?: boolean }
): Promise<string | null> {
  const wasAdministering = target.role === "OWNER" && !target.disabled;
  if (!wasAdministering) return null;

  const stillAdministering =
    !next.deleted && (next.role ?? target.role) === "OWNER" && !(next.disabled ?? target.disabled);
  if (stillAdministering) return null;

  const others = await enabledOwnerCount(storeId, target.id);
  if (others > 0) return null;

  const verb = next.deleted ? "Removing" : next.disabled ? "Disabling" : "Changing";
  return `${verb} the only owner would lock this store out — nobody could sign in to manage it. Add another owner first.`;
}
