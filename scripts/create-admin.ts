import "dotenv/config";
import { prisma } from "../lib/prisma";
import { hashPassword } from "../lib/auth/password";

// Passwords come from the environment, never from this file.
//
// They used to be literals here, which meant the working credentials for a
// real store were sitting in source — fine while the code lived on one laptop,
// and a handed-over key the moment it is pushed anywhere. A private repo is
// not a secret store: collaborators get added, visibility gets flipped, and
// backups get copied.
function required(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `${name} is not set. Run it inline, e.g.\n  ${name}='choose-a-password' npx tsx scripts/create-admin.ts`
    );
  }
  if (v.length < 8) throw new Error(`${name} must be at least 8 characters`);
  return v;
}

async function main() {
  const store = await prisma.store.findFirst();
  if (!store) throw new Error("No store found — run the seed script first.");

  const email = process.env.ADMIN_EMAIL || "admin";
  const password = required("ADMIN_PASSWORD");

  const user = await prisma.user.upsert({
    where: { email },
    update: { passwordHash: hashPassword(password), unblurLockedModules: true },
    create: {
      email,
      passwordHash: hashPassword(password),
      role: "OWNER",
      unblurLockedModules: true,
      storeId: store.id,
    },
  });

  console.log("Admin user ready:", user.email, "/ storeId:", user.storeId);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
