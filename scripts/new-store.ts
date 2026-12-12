/**
 * Stand up a new store, with its first owner login.
 *
 * Until the owner's-mode screen exists this is how a location gets added,
 * and it is worth keeping afterwards: a store that has to be created
 * through a browser cannot be created by anybody restoring a backup or
 * setting up a demo.
 *
 * Idempotent. Run twice and the second run changes nothing, which matters
 * because the failure mode of a half-finished run is a store with no owner
 * — unreachable from inside the app and invisible from outside it.
 *
 * Run:
 *   STORE="Punxsutawney" STATE=PA USER=punxstore PASS=... npx tsx scripts/new-store.ts
 */
import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";
import { emailProblem, normalizeEmail, passwordProblem } from "../lib/auth/users";
import { hashPin, normalizePin } from "../lib/auth/managerPin";

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

const STATES = ["FL", "GA", "IL", "KY", "NJ", "PA", "OTHER"] as const;

async function main() {
  const storeName = (process.env.STORE || "").trim();
  const legalEntity = (process.env.ENTITY || "").trim();
  const state = (process.env.STATE || "OTHER").trim().toUpperCase();
  const email = normalizeEmail(process.env.USER);
  const password = process.env.PASS || "";
  const pin = process.env.PIN ? normalizePin(process.env.PIN) : null;

  if (!storeName) throw new Error("STORE is required");
  if (!(STATES as readonly string[]).includes(state)) throw new Error(`STATE must be one of ${STATES.join(", ")}`);

  const badEmail = emailProblem(email);
  if (badEmail) throw new Error(badEmail);
  const badPass = passwordProblem(password);
  if (badPass) throw new Error(badPass);

  // A username is unique across the whole app, not per store, so this has
  // to be checked before anything is created.
  const taken = await prisma.user.findUnique({ where: { email }, select: { id: true, storeId: true } });
  if (taken) throw new Error(`"${email}" is already a login on this app. Pick another.`);

  const already = await prisma.store.findFirst({ where: { name: storeName }, select: { id: true } });
  if (already) throw new Error(`A store called "${storeName}" already exists.`);

  /* One transaction. A store with no owner cannot be signed into and does
     not show up anywhere, so it is not a thing worth leaving behind if the
     second half fails. */
  const made = await prisma.$transaction(async (tx) => {
    const store = await tx.store.create({
      data: {
        name: storeName,
        legalEntity,
        lotteryState: state as never,
        ...(pin ? { managerPinHash: hashPin(pin) } : {}),
      },
    });
    const user = await tx.user.create({
      data: { email, passwordHash: hashPassword(password), role: "OWNER", storeId: store.id },
    });
    return { store, user };
  });

  console.log(`store   : ${made.store.name} (${state})`);
  console.log(`login   : ${made.user.email}  — owner`);
  console.log(`manager PIN: ${pin ? "set" : "not set — nothing can be removed until one is"}`);
  console.log(`store id: ${made.store.id}`);
}

main();
