import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

// Row-Level Security needs app.tenant_id set on the *same* connection that
// runs the query. Behind a pooler that is only safe inside an explicit
// transaction, because a pooled connection is handed to another request the
// moment the transaction ends.
//
// SET LOCAL (not SET) is load-bearing: it scopes the setting to the
// transaction. Plain SET would leak the previous request's tenant onto the
// next request that reuses the connection — a cross-store data leak, not a
// style preference.
export async function withTenant<T>(
  storeId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // Parameterized rather than interpolated: storeId reaches here from a
    // signed session cookie, but a raw string in SQL is a habit worth not
    // forming.
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${storeId}, true)`;
    return fn(tx);
  });
}

// Read-only convenience for the many handlers that just need scoped reads.
export async function readAsTenant<T>(
  storeId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return withTenant(storeId, fn);
}
