import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { sqlStatements } from "../lib/db/statements";

/**
 * Apply the migrations this database has not had yet.
 *
 * `prisma migrate deploy` cannot be used here: it needs advisory locks over
 * the non-pooled endpoint, which has never been reachable from this
 * machine. So migrations have always been applied by hand, through a
 * throwaway script written fresh each time — which is fine until the
 * throwaway has a bug in it, and the only copy of the process lives in
 * somebody's head.
 *
 * This is that process, kept. It runs what is pending, in order, and
 * records each one with its checksum exactly as Prisma would, so
 * `migrate status` and any future tooling still agree with reality.
 *
 * Against the sandbox:   npx tsx scripts/apply-migration.ts
 * Against production:    I_MEAN_PROD=yes npx tsx scripts/with-prod.ts scripts/apply-migration.ts
 */

async function main() {
  const direct = process.env.DIRECT_DATABASE_URL;
  if (!direct) throw new Error("DIRECT_DATABASE_URL is not set");
  const named = direct.replace(/.*@([^/]+)\/([^?]+).*/, "$2");
  const sql = neon(direct);

  await sql.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
    finished_at timestamptz, migration_name varchar(255) NOT NULL,
    logs text, rolled_back_at timestamptz,
    started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0)`);

  const dir = join(process.cwd(), "prisma/migrations");
  const names = readdirSync(dir)
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .sort();
  const done = new Set(
    ((await sql.query(`SELECT migration_name FROM "_prisma_migrations"`)) as { migration_name: string }[])
      .map((r) => r.migration_name)
  );

  const pending = names.filter((n) => !done.has(n));
  if (pending.length === 0) {
    console.log(`"${named}" is up to date (${done.size} migrations).`);
    return;
  }

  console.log(`"${named}": ${pending.length} pending`);
  for (const name of pending) {
    const raw = readFileSync(join(dir, name, "migration.sql"), "utf8");
    for (const st of sqlStatements(raw)) await sql.query(st);
    await sql.query(
      `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
       VALUES ($1,$2,now(),$3,NULL,NULL,now(),1)`,
      [randomUUID(), createHash("sha256").update(raw).digest("hex"), name]
    );
    console.log(`  applied ${name}`);
  }
}

main().catch((e) => {
  console.error(`\n${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
