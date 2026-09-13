// Creates the Onestop test store with a manager and a clerk sharing it.
// Idempotent: re-running updates rather than duplicating, and it never touches
// any other store's users.
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const store = await prisma.store.upsert({
    where: { id: "onestop-test-store" },
    update: {
      name: "Onestop",
      lotteryState: "PA",
      taxState: "PA",
      // Allegheny adds 1% and Philadelphia 2%; 0 is the honest default for the
      // rest of the state until they set their own.
      localRate: 0,
    },
    create: {
      id: "onestop-test-store",
      name: "Onestop",
      legalEntity: "",
      lotteryState: "PA",
      commissionRate: 0.05,
      taxState: "PA",
      localRate: 0,
    },
  });

  // Login normalises to lowercase, so stored emails must be lowercase too or
  // the lookup silently misses and every attempt reads as a wrong password.
  // Typing "Onestop1" still works — it's normalised on the way in.
  // Passwords come from the environment, never from this file. These are real
  // credentials for a real store's books; a literal here is a handed-over key
  // to anyone who ever reads the repository.
  const need = (name: string): string => {
    const v = process.env[name];
    if (!v) {
      throw new Error(
        `${name} is not set. Run it inline, e.g.\n` +
          `  MANAGER_PASSWORD='...' CLERK_PASSWORD='...' npx tsx scripts/seed-onestop.ts`
      );
    }
    if (v.length < 8) throw new Error(`${name} must be at least 8 characters`);
    return v;
  };

  const users: [string, string, "OWNER" | "CLERK"][] = [
    ["onestop1", need("MANAGER_PASSWORD"), "OWNER"],
    ["employee", need("CLERK_PASSWORD"), "CLERK"],
  ];

  // Clear any capitalised duplicates from an earlier run that could never
  // have been logged into.
  await prisma.user.deleteMany({ where: { email: { in: ["Onestop1", "Employee"] } } });

  for (const [email, password, role] of users) {
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash: hashPassword(password), role, storeId: store.id },
      create: { email, passwordHash: hashPassword(password), role, storeId: store.id },
    });
  }

  const counts = {
    books: await prisma.book.count({ where: { storeId: store.id } }),
    reports: await prisma.dailyReport.count({ where: { storeId: store.id } }),
    games: await prisma.game.count({ where: { storeId: store.id } }),
    posDays: await prisma.posDay.count({ where: { storeId: store.id } }),
  };

  console.log(`Store: ${store.name} (${store.id})`);
  console.log(`  lottery state: ${store.lotteryState}   tax state: ${store.taxState}`);
  console.log(`  users: ${users.map(([e, , r]) => `${e}=${r}`).join(", ")}`);
  console.log(`  existing data: ${JSON.stringify(counts)}`);

  const others = await prisma.user.findMany({
    where: { storeId: { not: store.id } },
    select: { email: true, role: true },
  });
  console.log(`  untouched users elsewhere: ${others.map((u) => u.email).join(", ") || "none"}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
