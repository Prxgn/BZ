/**
 * Refuse to serve the live database from anywhere that is not production.
 *
 * The sandbox fixed local work. It does not fix a preview deployment: a
 * branch pushed to GitHub builds on Vercel automatically, and an
 * environment variable set for "all environments" — which is the usual way
 * they get set — means that preview opens the live database. Somebody then
 * has a link that looks like a safe place to experiment and is not, and an
 * agent asked to try something has one too.
 *
 * Getting that setting right once is not the same as it being right. This
 * is the part that cannot be got wrong: outside production, a connection to
 * the production database throws before the first query.
 *
 * It is deliberately not clever. It compares the database NAME, because
 * that is the thing that differs — host, user and password are shared with
 * the sandbox, which lives on the same Neon project.
 */

/** The live database's name. Overridable, so this still holds if it moves. */
export const PRODUCTION_DATABASE = process.env.PRODUCTION_DATABASE_NAME || "neondb";

/** The database a connection string names, or "" if it names none. */
export function databaseOf(url: string | undefined): string {
  return /\/\/[^/]+\/([^?#]+)/.exec(url ?? "")?.[1] ?? "";
}

/**
 * Throw unless this process is allowed to talk to the database it is about
 * to talk to.
 *
 * Allowed: production deployments, and anything that has said out loud that
 * it means it — which is what scripts/with-prod.ts sets, so the roster and
 * the tenancy audit keep working.
 */
export function assertSafeDatabase(url: string | undefined): void {
  // Vercel sets this to "production" | "preview" | "development".
  if (process.env.VERCEL_ENV === "production") return;
  if (process.env.ALLOW_PROD_DB_OUTSIDE_PRODUCTION === "yes") return;

  const name = databaseOf(url);
  if (name && name === PRODUCTION_DATABASE) {
    throw new Error(
      `Refusing to open "${name}" from ${process.env.VERCEL_ENV ?? "a local process"}. ` +
        `That is the live database and this is not production. ` +
        `Use the sandbox (npx tsx scripts/dev-db.ts), or scripts/with-prod.ts if you mean it.`
    );
  }
}
