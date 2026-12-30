import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

// Who can sign in, and to which store.
//
// The owner asks this every so often ("which login is that store's?") and
// the only other way to answer it is to open each store in turn. This reads
// and prints; it changes nothing, which is why with-prod.ts lets it run
// against the live database without I_MEAN_PROD.
//
// It never prints a password or its hash: a password cannot be read back
// from here, only replaced (scripts/set-password.ts).
//
// "Last day keyed" is how to tell a store that is being used from one that
// was set up and left: the newest day with a lottery report or a close-out.
//
// Usage:
//   npx tsx scripts/roster.ts                              (the sandbox)
//   npx tsx scripts/with-prod.ts scripts/roster.ts         (live)

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const [stores, lottery, sheets] = await Promise.all([
    prisma.store.findMany({
      select: {
        id: true,
        name: true,
        users: { select: { email: true, role: true, disabled: true, platformAdmin: true }, orderBy: { email: "asc" } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.dailyReport.groupBy({ by: ["storeId"], _max: { date: true } }),
    prisma.daySheet.groupBy({ by: ["storeId"], _max: { date: true } }),
  ]);

  const last = new Map<string, string>();
  for (const row of [...lottery, ...sheets]) {
    const d = row._max.date;
    if (d && d > (last.get(row.storeId) ?? "")) last.set(row.storeId, d);
  }

  let logins = 0;
  for (const s of stores) {
    console.log(`\n${s.name || "(no name)"}   — last day keyed: ${last.get(s.id) ?? "never"}`);
    if (s.users.length === 0) console.log("    (no logins)");
    for (const u of s.users) {
      logins += 1;
      const notes = [u.role === "OWNER" ? "owner" : "clerk", u.platformAdmin ? "all stores" : "", u.disabled ? "SWITCHED OFF" : ""].filter(Boolean);
      console.log(`    ${u.email.padEnd(28)} ${notes.join(", ")}`);
    }
  }
  console.log(`\n${stores.length} stores, ${logins} logins.\n`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
