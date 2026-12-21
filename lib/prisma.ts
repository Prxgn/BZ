import { PrismaClient } from "@/generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { assertSafeDatabase } from "./db/guard";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  // Before anything else: a preview deployment, or a laptop, must not be
  // holding the live database open. See lib/db/guard.ts.
  assertSafeDatabase(process.env.DATABASE_URL);
  const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
