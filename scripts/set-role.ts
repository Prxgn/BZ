import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { normalizeEmail } from "../lib/auth/users";

// Change what a person can see.
//
// An OWNER sees every module. A CLERK sees Inbox, Lottery and Account, and
// everything else shows locked — the "soft lock". That is the whole
// difference, so this is the switch between a manager's view of the app and
// an employee's.
//
// The one thing it will not do quietly is leave a store with nobody who can
// administer it. A login is bound to a single store and there is no
// cross-store access, so a store whose last owner becomes a clerk cannot be
// changed from inside the app by anyone at all — not even by an owner of a
// different store. That is recoverable only by running this script again, so
// it has to be asked for explicitly rather than stumbled into.
//
// Usage:
//   USER_EMAIL=someone ROLE=CLERK npx tsx scripts/set-role.ts
//   USER_EMAIL=someone ROLE=OWNER npx tsx scripts/set-role.ts
//   ALLOW_STORE_WITHOUT_OWNER=yes ...   (only when that is the intent)

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required. See the usage comment at the top of this file.`);
  return v;
}

async function main() {
  const email = normalizeEmail(need("USER_EMAIL"));
  const role = need("ROLE").toUpperCase();
  if (role !== "OWNER" && role !== "CLERK") throw new Error("ROLE must be OWNER or CLERK");

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, disabled: true, store: { select: { id: true, name: true } } },
  });
  if (!user) throw new Error(`No account called "${email}".`);

  if (user.role === role) {
    console.log(`  ${user.email} is already ${role} in ${user.store.name} — nothing to do.`);
    return;
  }

  if (role === "CLERK") {
    const othersLeft = await prisma.user.count({
      where: { storeId: user.store.id, role: "OWNER", disabled: false, id: { not: user.id } },
    });
    if (othersLeft === 0) {
      const ok = (process.env.ALLOW_STORE_WITHOUT_OWNER || "").toLowerCase();
      if (ok !== "yes") {
        throw new Error(
          `${user.email} is the last owner of ${user.store.name}. Demoting them leaves that store with nobody ` +
            `who can administer it from inside the app.\n` +
            `If that is what you want, set ALLOW_STORE_WITHOUT_OWNER=yes.\n` +
            `To undo it later: USER_EMAIL=${user.email} ROLE=OWNER npx tsx scripts/set-role.ts`
        );
      }
      console.warn(`  ! ${user.store.name} will have no owner after this.`);
    }
  }

  await prisma.user.update({ where: { id: user.id }, data: { role } });
  console.log(`  ${user.email.padEnd(24)} ${user.role} -> ${role}   (${user.store.name})`);
}

main()
  .catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
