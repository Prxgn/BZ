import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createStoreWithOwner } from "../lib/platform/stores";
import { sqlStatements } from "../lib/db/statements";

/**
 * Build, or rebuild, the sandbox database.
 *
 * The app's local development used to point at the live database. Everything
 * run here — by a person, or by a coding agent asked to "clean up the test
 * data" — reached a real store's books, and Onestop has 365 of them. This
 * script is the other half of fixing that: somewhere to work that looks
 * exactly like production and contains none of it.
 *
 * Safe to run repeatedly. It creates what is missing and leaves alone what
 * is already there, so it is also how a second machine, or an agent on a
 * fresh checkout, gets a working database.
 *
 * Run:  npx tsx scripts/dev-db.ts
 */

const DEV_DB = "ticketledger_dev";

function devise(url: string): string {
  return url.includes(`/${DEV_DB}?`) ? url : url.replace("/neondb?", `/${DEV_DB}?`);
}

async function main() {
  const prodDirect = process.env.PROD_DIRECT_DATABASE_URL || process.env.DIRECT_DATABASE_URL;
  if (!prodDirect) throw new Error("No DIRECT_DATABASE_URL to work from");

  // 1. The database itself. CREATE DATABASE has to be issued from another
  //    one on the same server, so this uses whatever we are pointed at.
  const admin = neon(prodDirect);
  const exists = (await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [DEV_DB])) as unknown[];
  if (exists.length === 0) {
    await admin.query(`CREATE DATABASE ${DEV_DB}`);
    console.log(`created ${DEV_DB}`);
  }

  // 2. The schema, by the project's own migration files, in order.
  const direct = devise(prodDirect);
  if (!direct.includes(DEV_DB)) throw new Error(`refusing to migrate anything but ${DEV_DB}`);
  const sql = neon(direct);
  await sql.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
    finished_at timestamptz, migration_name varchar(255) NOT NULL,
    logs text, rolled_back_at timestamptz,
    started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0)`);

  const dir = join(process.cwd(), "prisma/migrations");
  const names = readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort();
  const done = new Set(
    ((await sql.query(`SELECT migration_name FROM "_prisma_migrations"`)) as { migration_name: string }[])
      .map((r) => r.migration_name)
  );
  let ran = 0;
  for (const name of names) {
    if (done.has(name)) continue;
    const raw = readFileSync(join(dir, name, "migration.sql"), "utf8");
    for (const st of sqlStatements(raw)) await sql.query(st);
    await sql.query(
      `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
       VALUES ($1,$2,now(),$3,NULL,NULL,now(),1)`,
      [randomUUID(), createHash("sha256").update(raw).digest("hex"), name]
    );
    ran++;
  }
  if (ran) console.log(`${ran} migration(s) applied`);

  // 3. Somewhere to sign in. Through the same function the app uses, so a
  //    sandbox store is built exactly like a real one.
  const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: devise(process.env.PROD_DATABASE_URL || process.env.DATABASE_URL!) }) });
  try {
    const made = await createStoreWithOwner(prisma, {
      storeName: "Sandbox",
      lotteryState: "PA",
      ownerEmail: "dev",
      ownerPassword: "devdevdev",
      managerPin: "1111",
    });
    if (made.ok) console.log(`store "Sandbox" created — sign in as dev / devdevdev, manager PIN 1111`);
    else console.log(`store: ${made.error}`);

    const counts = {
      stores: await prisma.store.count(),
      users: await prisma.user.count(),
      books: await prisma.book.count(),
    };
    console.log(`\n${DEV_DB}: ${counts.stores} store(s), ${counts.users} login(s), ${counts.books} book(s).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(`\n${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
