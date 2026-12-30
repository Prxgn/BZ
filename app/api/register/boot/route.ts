import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { bootFor } from "@/lib/register/server";
import { canSignIn, signInProblem } from "@/lib/register/personAdmin";
import { whoIs } from "@/lib/register/who";

/** What the register needs to start ringing: the store's departments and
    shortcut buttons, its tax rates, who is on the till, and the shift
    they have open, if they have one. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const [boot, who, staffPins] = await Promise.all([bootFor(session.storeId, session.userId), whoIs(session), canSignIn(session.storeId)]);
  // Said at the start, so the till asks for the sign-in before a customer is waiting.
  const mustSignIn = (await signInProblem(session.storeId, who)) !== null;
  return NextResponse.json({ ...boot, cashier: who.cashier, role: who.role, login: who.login ?? "", ringing: who.ringing ?? null, staffPins, mustSignIn });
}
