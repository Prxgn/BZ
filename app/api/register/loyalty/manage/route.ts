import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { whoIs } from "@/lib/register/who";
import { adjust, memberHistory, program, saveMember, savePlan } from "@/lib/register/loyaltyAdmin";

/* The owner's half of loyalty. Everything under /api/register/ is
   reachable by clerks, so each verb here asks for the owner itself: the
   plan is what the store gives away, the list is its customers' phone
   numbers, and points added by hand spend like money. */

export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json(await program(session.storeId, url.searchParams.get("q")));
  const r = await memberHistory(session.storeId, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const r =
    body?.what === "plan"
      ? await savePlan(session.storeId, body)
      : body?.what === "member"
        ? await saveMember(session.storeId, body)
        : body?.what === "adjust"
          ? await adjust(session.storeId, await whoIs(session), body)
          : ({ ok: false, status: 400, error: "Nothing to do." } as const);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ...r, ...(await program(session.storeId, typeof body?.q === "string" ? body.q : "")) });
}
