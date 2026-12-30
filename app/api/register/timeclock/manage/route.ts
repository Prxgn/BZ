import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { askSignIn, employees, rangeProblem, removeEntry, saveEmployee, saveEntry, sheet, signInAsked } from "@/lib/register/timeclockAdmin";

/* The owner's half of the time clock: who works here, their PINs, and
 * the timesheet.
 *
 * Everything under /api/register/ is reachable by a clerk, so every verb
 * here asks for the owner itself. A clerk who could write a shift could
 * write their own pay. */
export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const params = new URL(request.url).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const why = rangeProblem(from, to);
  if (why) return NextResponse.json({ error: why }, { status: 400 });
  return NextResponse.json({ employees: await employees(session.storeId), sheet: await sheet(session.storeId, from as string, to as string), signInToRing: await signInAsked(session.storeId) });
}

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r = body?.what === "entry" ? await saveEntry(session.storeId, (await whoIs(session)).cashier, body) : body?.what === "employee" ? await saveEmployee(session.storeId, body) : body?.what === "signin" ? await askSignIn(session.storeId, body) : null;
  if (!r) return NextResponse.json({ error: "An employee or a shift?" }, { status: 400 });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, employees: await employees(session.storeId), signInToRing: await signInAsked(session.storeId) });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!(await removeEntry(session.storeId, id))) return NextResponse.json({ error: "That shift isn't this store's." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
