import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";
import { emailProblem, normalizeEmail, passwordProblem } from "../lib/auth/users";

// Add a person to a store that already exists.
//
// create-store.ts makes a store and its first owner; this is the other half.
// Until now the only way to add a second person to an existing store was
// through the app's own staff screen, which needs somebody already signed in
// as an owner of that store — no help at all when the point is to hand a
// tester their own login.
//
// The store is named, not guessed. Passing an id would be less typo-prone but
// nobody knows the ids, and silently picking the first store when the name is
// ambiguous is exactly how a tester ends up inside a real store's books.
//
// Usage:
//   STORE_NAME='Georgia Test Store' \
//   USER_EMAIL=Brayan599 \
//   USER_PASSWORD='...' \
//   [ROLE=OWNER|CLERK] \
//   npx tsx scripts/add-user.ts

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required. See the usage comment at the top of this file.`);
  return v;
}

async function main() {
  const storeName = need("STORE_NAME").trim();
  const role = (process.env.ROLE || "OWNER").toUpperCase();
  if (role !== "OWNER" && role !== "CLERK") throw new Error("ROLE must be OWNER or CLERK");

  // Same validation the staff API uses, so an account made here behaves
  // exactly like one made in the app. The email is lowercased because login
  // normalises before it looks up — a capitalised row is unreachable, and
  // every attempt reads as a wrong password rather than a missing user.
  const email = normalizeEmail(need("USER_EMAIL"));
  const password = need("USER_PASSWORD");
  const bad = emailProblem(email) ?? passwordProblem(password);
  if (bad) throw new Error(bad);

  const matches = await prisma.store.findMany({ where: { name: storeName }, select: { id: true, name: true, lotteryState: true } });
  if (matches.length === 0) {
    const all = await prisma.store.findMany({ select: { name: true }, orderBy: { name: "asc" } });
    throw new Error(`No store named "${storeName}". Stores on this deployment:\n  ${all.map((s) => s.name).join("\n  ")}`);
  }
  if (matches.length > 1) throw new Error(`"${storeName}" matches ${matches.length} stores. Rename one first — guessing which you meant could put this person in the wrong books.`);
  const store = matches[0];

  // Email is unique across the whole app, so a clash may be with an account
  // in a store this caller can't see. Checked before the insert so the error
  // says what actually happened.
  const taken = await prisma.user.findUnique({ where: { email }, select: { id: true, storeId: true } });
  if (taken) {
    throw new Error(
      taken.storeId === store.id
        ? `"${email}" is already a user of ${store.name}.`
        : `"${email}" is already taken by an account in a different store.`
    );
  }

  const user = await prisma.user.create({
    data: { email, passwordHash: hashPassword(password), role, storeId: store.id },
    select: { email: true, role: true },
  });

  const people = await prisma.user.findMany({
    where: { storeId: store.id },
    select: { email: true, role: true, disabled: true },
    orderBy: { email: "asc" },
  });

  console.log(`\nAdded ${user.email} (${user.role}) to ${store.name} [${store.lotteryState}].\n`);
  console.log(`  everyone in this store now:`);
  for (const u of people) console.log(`    ${u.email.padEnd(20)} ${u.role}${u.disabled ? " (disabled)" : ""}`);
  console.log(`  books visible to them: ${await prisma.book.count({ where: { storeId: store.id } })}\n`);
}

main()
  .catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
