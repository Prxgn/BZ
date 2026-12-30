import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { bulkChangeOf, bulkFilterOf, bulkIdsOf } from "@/lib/register/bulk";
import { applyBulk, bulkItems } from "@/lib/register/bulkAdmin";

/* Bulk changes: one change to many items in the price book.
   Everything under /api/register/ is reachable by clerks, so both verbs
   ask for the owner themselves: this rewrites prices by the hundred. */

/** The items to choose from, by department and by name. */
export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const q = new URL(request.url).searchParams;
  return NextResponse.json(await bulkItems(session.storeId, bulkFilterOf({ departmentId: q.get("department") ?? "", q: q.get("q") ?? "" })));
}

/** Make the change to the items named. */
export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as { ids?: unknown; change?: unknown } | null;
  const ids = bulkIdsOf(body?.ids);
  if (typeof ids === "string") return NextResponse.json({ error: ids }, { status: 400 });
  const change = bulkChangeOf(body?.change);
  if (typeof change === "string") return NextResponse.json({ error: change }, { status: 400 });
  const done = await applyBulk(session.storeId, ids, change);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json(done);
}
