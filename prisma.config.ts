import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Migrations use the direct (non-pooled) connection — Neon's pooler runs
    // in transaction mode, which doesn't reliably support the advisory locks
    // Migrate uses. The app itself (lib/prisma.ts) uses the pooled URL.
    url: env("DIRECT_DATABASE_URL"),
  },
});
