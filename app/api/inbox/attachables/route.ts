import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { attachables, isRecordKind, RECORD_KINDS } from "@/lib/inbox/records";

// What can be attached, and the recent rows of one kind.
//
// The client stays dumb: it asks for a kind and gets a list of ids with
// labels. Every lookup inside is scoped to the session's store.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const kind = new URL(request.url).searchParams.get("kind");
  if (!kind) return NextResponse.json({ kinds: RECORD_KINDS });
  if (!isRecordKind(kind)) return NextResponse.json({ error: "Unknown record type" }, { status: 400 });

  return NextResponse.json({ kind, items: await attachables(session.storeId, kind) });
}
