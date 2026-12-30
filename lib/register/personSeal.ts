import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { ringingOf, type Ringing } from "./person";

/* ---------------------------------------------------------
   Who is ringing: the seal on the sign-in.

   The sign-in is kept in a cookie, and a cookie is whatever the browser
   sends back. It is signed with the app's secret so that the only
   sign-ins that are believed are ones this server wrote after seeing a
   PIN. Apart from the database on purpose: this is all arithmetic.
--------------------------------------------------------- */

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return s;
}

/* Signed under its own label: a login cookie's signature is over other
   words, so neither can be passed off as the other. */
const sign = (json: string): string => createHmac("sha256", secret()).update(`ringing.${json}`).digest("base64url");

/** A mark of a PIN that says nothing about the PIN: a digest of its hash. */
export const pinMark = (pinHash: string): string => createHash("sha256").update(pinHash).digest("base64url").slice(0, 16);

export function seal(r: Ringing): string {
  const json = Buffer.from(JSON.stringify(r)).toString("base64url");
  return `${json}.${sign(json)}`;
}

export function unseal(value: string): Ringing | null {
  const [json, sig] = value.split(".");
  if (!json || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(json));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return ringingOf(JSON.parse(Buffer.from(json, "base64url").toString("utf8")));
  } catch {
    return null;
  }
}
