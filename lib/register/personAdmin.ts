import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { RINGING_COOKIE, RINGING_HOURS, RINGING_PATH, ringingUntil, stillRinging } from "./person";
import { pinMark, seal, unseal } from "./personSeal";
import { provePin } from "./timeclockAdmin";

/* ---------------------------------------------------------
   Who is ringing, the server's half: proving the PIN, remembering the
   sign-in, and reading it back.

   It is remembered in a cookie the page cannot read or write, signed
   with the app's secret, so the name on a sale is one the server put
   there after seeing a PIN, and never one the browser sent.
--------------------------------------------------------- */

type Fail = { ok: false; status: number; error: string };
export interface Person {
  id: string;
  name: string;
}

const cookie = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: RINGING_PATH };

/** Who is signed in to ring at this till, if anybody still is. */
export async function ringingNow(storeId: string): Promise<Person | null> {
  const raw = (await cookies()).get(RINGING_COOKIE)?.value;
  const r = raw ? unseal(raw) : null;
  if (!r) return null;
  // Asked of this store, and only of somebody who still works here.
  const person = await prisma.cashier.findFirst({ where: { id: r.cashierId, storeId, active: true }, select: { id: true, name: true, pinHash: true } });
  const pinNow = person?.pinHash ? pinMark(person.pinHash) : null;
  if (!person || !stillRinging(r, storeId, pinNow, Math.floor(Date.now() / 1000))) return null;
  return { id: person.id, name: person.name };
}

/** Sign an employee in to ring, on their own PIN. */
export async function signIn(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; person: Person } | Fail> {
  const proved = await provePin(storeId, body?.cashierId, body?.pin, new Date());
  if (!proved.ok) return proved;
  const { id, name } = proved.person;
  // The PIN just proved, as it is on file: the sign-in is tied to it.
  const row = await prisma.cashier.findFirst({ where: { id, storeId, active: true }, select: { pinHash: true } });
  if (!row?.pinHash) return { ok: false, status: 409, error: `${name} has no PIN now. Ask the owner.` };
  const sealed = seal({ storeId, cashierId: id, pin: pinMark(row.pinHash), exp: ringingUntil(Math.floor(Date.now() / 1000)) });
  (await cookies()).set(RINGING_COOKIE, sealed, { ...cookie, maxAge: RINGING_HOURS * 3600 });
  return { ok: true, person: { id, name } };
}

/** Sign off: the till is the login's again. */
export async function signOff(): Promise<void> {
  // Set to nothing on the same path; a delete without the path would miss it.
  (await cookies()).set(RINGING_COOKIE, "", { ...cookie, maxAge: 0 });
}

/** Whether anybody here could sign in at all: somebody has a PIN. */
export async function canSignIn(storeId: string): Promise<boolean> {
  return (await prisma.cashier.count({ where: { storeId, active: true, pinHash: { not: null } } })) > 0;
}
