import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";
import { normalizeEmail, passwordProblem, MIN_PASSWORD } from "../lib/auth/users";

// Set an existing account's password.
//
// Sign-in compares a hash and nothing else, so a password set here works
// whatever its length. Creating or changing one through the app applies
// passwordProblem, which requires MIN_PASSWORD characters — so a shorter one
// set from here is a password the app's own staff screen would refuse to
// re-enter. That is a real inconsistency rather than a hypothetical one, so
// it has to be asked for rather than slipped through.
//
// Usage:
//   USER_EMAIL=someone USER_PASSWORD='...' npx tsx scripts/set-password.ts
//   ALLOW_SHORT_PASSWORD=yes ...    (test logins the app would otherwise refuse)

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required. See the usage comment at the top of this file.`);
  return v;
}

async function main() {
  const email = normalizeEmail(need("USER_EMAIL"));
  const password = need("USER_PASSWORD");

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, disabled: true, store: { select: { name: true } } },
  });
  if (!user) throw new Error(`No account called "${email}". Use scripts/add-user.ts to create one.`);

  const problem = passwordProblem(password);
  if (problem) {
    const short = password.length < MIN_PASSWORD && password.length > 0;
    const allowed = (process.env.ALLOW_SHORT_PASSWORD || "").toLowerCase() === "yes";
    if (!short || !allowed) {
      throw new Error(
        `${problem}.\n` +
          (short
            ? `Sign-in would accept it, but the app's own staff screen would refuse to set it again.\n` +
              `If that is fine for a test login, set ALLOW_SHORT_PASSWORD=yes.`
            : "")
      );
    }
    console.warn(`  ! ${password.length} characters — below the app's own ${MIN_PASSWORD}-character minimum.`);
  }

  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(password) } });
  console.log(`  ${user.email.padEnd(12)} password set   ${user.role}  ${user.store.name}${user.disabled ? "  (DISABLED)" : ""}`);
}

main()
  .catch((e) => {
    console.error(`\n${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
