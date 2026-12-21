import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * `prisma generate` reads the schema and never opens a connection, but the
 * config is resolved strictly — so an unset DIRECT_DATABASE_URL failed
 * `npm install` through postinstall, on any machine that had not been given
 * credentials yet. That is every fresh clone, every cloud agent, and CI,
 * which worked around it by inventing a placeholder of its own.
 *
 * The placeholder lives here instead. It is deliberately a dead address: if
 * anything ever does try to connect through this config it fails at once
 * and says so, rather than quietly reaching a real database.
 *
 * Migrations are unaffected. They do not run through Prisma here — see
 * scripts/apply-migration.ts, which reads DIRECT_DATABASE_URL itself and
 * refuses without it.
 */
const GENERATE_ONLY = "postgresql://unset@127.0.0.1:1/prisma-generate-only";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Migrations use the direct (non-pooled) connection — Neon's pooler runs
    // in transaction mode, which doesn't reliably support the advisory locks
    // Migrate uses. The app itself (lib/prisma.ts) uses the pooled URL.
    url: process.env.DIRECT_DATABASE_URL || GENERATE_ONLY,
  },
});
