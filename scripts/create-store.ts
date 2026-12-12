import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";
import { emailProblem, normalizeEmail, passwordProblem } from "../lib/auth/users";
import { createStoreWithOwner } from "../lib/platform/stores";

// Create a store and its first owner.
//
// This is the signup the app doesn't have. Every store so far was created by a
// bespoke script, which is fine for one and impossible for a business — and it
// is also why there is no way to try the product from zero. Until there is a
// real signup screen, this is the supported way to add a tenant.
//
// Nothing here is shared with an existing store. A store is the tenancy
// boundary: books, reports, staff, tasks and messages all hang off its id, and
// every query in the app scopes to the caller's own. Creating one gives you a
// genuinely separate account, which is the only honest way to test that.
//
// Usage:
//   STORE_NAME='Riverside Market' \
//   LOTTERY_STATE=FL \
//   OWNER_EMAIL=riverside \
//   OWNER_PASSWORD='...' \
//   [CLERK_EMAIL=riverside-clerk CLERK_PASSWORD='...'] \
//   [LEGAL_ENTITY='Riverside Market LLC'] [TAX_STATE=FL] [COMMISSION_RATE=0.05] \
//   [MANAGER_PIN=2141] \
//   npx tsx scripts/create-store.ts
//
// The store and its owner are made by lib/platform/stores.ts, which is the
// same code the Stores screen runs in owner's mode. Two ways to create a
// store that validate differently is two ways to create a broken one.

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

const STATES = ["FL", "GA", "IL", "KY", "NJ", "PA", "OTHER"] as const;
type State = (typeof STATES)[number];

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required. See the usage comment at the top of this file.`);
  return v;
}

async function main() {
  const name = need("STORE_NAME").trim();
  const state = (process.env.LOTTERY_STATE || "OTHER").toUpperCase() as State;
  if (!STATES.includes(state)) throw new Error(`LOTTERY_STATE must be one of ${STATES.join(", ")}`);

  // Credentials are validated with the same rules the staff API uses, so an
  // account made here behaves identically to one made in the app. In
  // particular the email is lowercased: login normalises before it looks up,
  // so a capitalised row is unreachable and every attempt reads as a wrong
  // password.
  const ownerEmail = normalizeEmail(need("OWNER_EMAIL"));
  const ownerPassword = need("OWNER_PASSWORD");
  const bad = emailProblem(ownerEmail) ?? passwordProblem(ownerPassword);
  if (bad) throw new Error(`OWNER: ${bad}`);

  const clerkEmail = process.env.CLERK_EMAIL ? normalizeEmail(process.env.CLERK_EMAIL) : null;
  const clerkPassword = process.env.CLERK_PASSWORD || null;
  if (clerkEmail || clerkPassword) {
    if (!clerkEmail || !clerkPassword) throw new Error("Set both CLERK_EMAIL and CLERK_PASSWORD, or neither");
    const badClerk = emailProblem(clerkEmail) ?? passwordProblem(clerkPassword);
    if (badClerk) throw new Error(`CLERK: ${badClerk}`);
  }

  // Email is unique across the whole app, so a clash may be with an account in
  // a store this caller can't see. Checked up front rather than letting the
  // store be created and the user insert fail halfway.
  for (const email of [ownerEmail, clerkEmail].filter(Boolean) as string[]) {
    const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) throw new Error(`"${email}" is already taken by an existing account.`);
  }

  const made = await createStoreWithOwner(prisma, {
    storeName: name,
    legalEntity: process.env.LEGAL_ENTITY || "",
    lotteryState: state,
    ownerEmail: ownerEmail,
    ownerPassword: ownerPassword,
    managerPin: process.env.MANAGER_PIN || null,
  });
  if (!made.ok) throw new Error(made.error);
  if (made.sameNameAs.length > 0) {
    console.warn(`! A store named "${name}" already existed. This is a second, separate one.`);
  }

  // Settings the screen does not ask for but the script always could.
  await prisma.store.update({
    where: { id: made.storeId },
    data: {
      commissionRate: Number(process.env.COMMISSION_RATE ?? 0.05),
      taxState: process.env.TAX_STATE || (state === "OTHER" ? "" : state),
    },
  });

  if (clerkEmail && clerkPassword) {
    await prisma.user.create({
      data: {
        email: clerkEmail,
        passwordHash: hashPassword(clerkPassword),
        role: "CLERK",
        storeId: made.storeId,
      },
    });
  }

  const store = await prisma.store.findUniqueOrThrow({
    where: { id: made.storeId },
    select: {
      id: true,
      name: true,
      lotteryState: true,
      taxState: true,
      managerPinHash: true,
      users: { select: { email: true, role: true } },
    },
  });

  console.log(`\nStore created — nothing is shared with any other store.\n`);
  console.log(`  name:     ${store.name}`);
  console.log(`  id:       ${store.id}`);
  console.log(`  lottery:  ${store.lotteryState}`);
  console.log(`  tax:      ${store.taxState}`);
  console.log(`  logins:`);
  for (const u of store.users) console.log(`    ${u.email}  (${u.role})`);
  console.log(`  manager PIN: ${store.managerPinHash ? "set" : "not set — nothing can be removed until one is"}`);

  const counts = {
    stores: await prisma.store.count(),
    booksHere: await prisma.book.count({ where: { storeId: store.id } }),
    usersHere: await prisma.user.count({ where: { storeId: store.id } }),
  };
  console.log(`\n  stores on this deployment: ${counts.stores}`);
  console.log(`  books in the new store:    ${counts.booksHere} (a clean slate)`);
  console.log(`  people in the new store:   ${counts.usersHere}\n`);
}

main()
  .catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
