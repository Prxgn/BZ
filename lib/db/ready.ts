import { prisma } from "@/lib/prisma";
import { EXPECTED_MIGRATIONS } from "./expectedMigrations";

/**
 * Refuse to serve a version of the app the database has not caught up with.
 *
 * On 23 Dec 2026 Daily was down for every store, for hours, because code
 * that needed a new column had been deployed and the migration adding it
 * had not been run. Nothing failed loudly: the API threw on a column name,
 * and the screen sat on "Loading…". Deploys here do not run migrations and
 * never will — the direct endpoint is unreachable from the build — so the
 * gap between "code shipped" and "database updated" is a human remembering,
 * and this is what happens when they do not.
 *
 * So the app checks, once per process, that every migration it was built
 * with is recorded as applied. If one is not, every request that would
 * touch the database gets a 503 that NAMES the missing migration and the
 * command that applies it, instead of a 500 about a column and a spinner.
 * Failing closed with a sentence beats failing open with a stack trace: a
 * store that cannot open Daily phones; a store that quietly reads wrong
 * figures does not.
 *
 * What it does not do: run the migration. Applying schema changes from a
 * request handler, on whichever instance happened to wake first, with no
 * one watching, is how a half-applied migration ends up in production.
 */

export type Readiness =
  | { ok: true }
  | { ok: false; kind: "unmigrated"; missing: string[] }
  | { ok: false; kind: "unreachable"; detail: string };

/* One answer per process. Success is final: a migration applied cannot
   become unapplied while the process lives. Failure is held only briefly,
   so the moment somebody runs the migration the next request sees it,
   without a redeploy to clear a cached "no". */
let verdict: { at: number; value: Readiness } | null = null;
const RETRY_AFTER_MS = 15_000;

export const APPLY_COMMAND = "I_MEAN_PROD=yes npx tsx scripts/with-prod.ts scripts/apply-migration.ts";

export function readinessMessage(r: Readiness): string {
  if (r.ok) return "";
  if (r.kind === "unreachable") return "The database can't be reached right now. Try again in a moment.";
  const list = r.missing.join(", ");
  return (
    `This version of the app needs ${r.missing.length === 1 ? "a database update" : `${r.missing.length} database updates`} ` +
    `that ${r.missing.length === 1 ? "hasn't" : "haven't"} been run yet (${list}). ` +
    `Whoever deploys runs: ${APPLY_COMMAND}`
  );
}

/** Which of the expected migrations the database has not recorded. Pure, so
    it can be tested without a database. */
export function missingMigrations(expected: readonly string[], applied: readonly string[]): string[] {
  const have = new Set(applied);
  return expected.filter((m) => !have.has(m));
}

async function look(): Promise<Readiness> {
  let rows: { migration_name: string }[];
  try {
    // Only migrations that finished and were not rolled back count. A row
    // started and never finished is a migration that failed halfway, which
    // is the worst case this exists to catch, not one to wave through.
    rows = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    // No table at all is a database that has never been migrated. Anything
    // else — DNS, a paused branch, a bad password — is unreachable, which
    // is a different sentence and a different fix.
    if (/_prisma_migrations/.test(detail) && /does not exist|42P01/.test(detail)) {
      return { ok: false, kind: "unmigrated", missing: [...EXPECTED_MIGRATIONS] };
    }
    return { ok: false, kind: "unreachable", detail };
  }
  const missing = missingMigrations(EXPECTED_MIGRATIONS, rows.map((r) => r.migration_name));
  return missing.length === 0 ? { ok: true } : { ok: false, kind: "unmigrated", missing };
}

/**
 * Is the database the one this code was written for? Cheap after the first
 * call. Never consulted during the build, where there is no database and
 * nothing is served anyway.
 */
export async function databaseReady(): Promise<Readiness> {
  if (process.env.NEXT_PHASE === "phase-production-build") return { ok: true };
  const now = Date.now();
  if (verdict && (verdict.value.ok || now - verdict.at < RETRY_AFTER_MS)) return verdict.value;
  const value = await look();
  verdict = { at: now, value };
  return value;
}

/** For tests: forget the cached answer. */
export function resetReadiness(): void {
  verdict = null;
}
