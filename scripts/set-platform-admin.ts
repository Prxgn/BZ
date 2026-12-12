import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { normalizeEmail } from "../lib/auth/users";

/**
 * Turn owner's mode on, or off, for one login.
 *
 * This is the bootstrap and it has to stay a script. Owner's mode is the
 * power to create stores and to see every store on the app, so if it could
 * be granted from inside the app, the first person to get it could grant it
 * to anyone — and there would be no first person anyway, because nobody
 * would have it to grant. The flag is turned on by whoever holds the
 * database credentials, which is the honest answer to "who runs this".
 *
 * Run:
 *   USER_EMAIL=onestop1 npx tsx scripts/set-platform-admin.ts
 *   USER_EMAIL=onestop1 ON=false npx tsx scripts/set-platform-admin.ts
 */

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const email = normalizeEmail(process.env.USER_EMAIL);
  if (!email) throw new Error("USER_EMAIL is required");
  const on = (process.env.ON ?? "true").toLowerCase() !== "false";

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, platformAdmin: true, store: { select: { name: true } } },
  });
  if (!user) throw new Error(`No login called "${email}".`);

  if (user.platformAdmin === on) {
    console.log(`${user.email} already has owner's mode ${on ? "on" : "off"} — nothing to do.`);
    return;
  }

  await prisma.user.update({ where: { id: user.id }, data: { platformAdmin: on } });
  console.log(`${user.email} (${user.role}, ${user.store.name}) — owner's mode ${on ? "ON" : "off"}`);

  if (!on) {
    const left = await prisma.user.count({ where: { platformAdmin: true } });
    if (left === 0) {
      console.warn("\n! That was the last one. Nobody can create a store from the app until this is run again.\n");
    }
  }
}

main()
  .catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
