/**
 * How long a password has to be, in a file that imports nothing.
 *
 * It lived in lib/auth/users.ts, which reaches Prisma — so a screen that
 * wanted to tell somebody the rule could not say the number without
 * dragging the database client into the browser bundle, which Turbopack
 * does not warn about, it panics. The sign-up forms hardcoded "8"
 * instead, and went stale the day the minimum changed to 7.
 */
export const MIN_PASSWORD = 7;
