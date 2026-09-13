import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { ingest } from "@/lib/pos/detect";
import { upsertPosDay, serializePosDay } from "@/lib/pos/persist";

// The endpoint a register (or the on-site bridge talking to it) posts to.
//
// Two ways in:
//   1. An operator signed into the app, uploading/pasting a report by hand.
//   2. An unattended bridge using a connection token, which is how automatic
//      nightly transmission works. Token auth rather than a session because
//      the bridge is a machine with no browser and no login.
//
// The body is the register's raw output — XML, CSV, or JSON. The format is
// detected rather than declared, so a site doesn't have to be configured with
// its own brand before it can send anything.
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  const url = new URL(request.url);
  const forceAdapterId = url.searchParams.get("adapter") || undefined;
  const dryRun = url.searchParams.get("dryRun") === "1";

  // --- resolve which store this belongs to ---
  let storeId: string | null = null;
  let connectionId: string | null = null;

  const token = request.headers.get("x-ingest-token") || url.searchParams.get("token");
  if (token) {
    const conn = await prisma.posConnection.findUnique({ where: { ingestToken: token } });
    if (!conn) return NextResponse.json({ error: "Unrecognized ingest token" }, { status: 401 });
    storeId = conn.storeId;
    connectionId = conn.id;
  } else {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    storeId = session.storeId;
  }

  // Cap before reading into memory. A day report is kilobytes; anything at
  // this size is a mistake or an attempt to exhaust the function's memory.
  const MAX_BYTES = 8 * 1024 * 1024;
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    return NextResponse.json({ error: "Report is too large (8 MB limit)" }, { status: 413 });
  }

  const payload = await request.text();
  if (payload.length > MAX_BYTES) {
    return NextResponse.json({ error: "Report is too large (8 MB limit)" }, { status: 413 });
  }
  if (!payload.trim()) return NextResponse.json({ error: "Empty payload" }, { status: 400 });

  const outcome = ingest(payload, { contentType, forceAdapterId });

  if (connectionId) {
    await prisma.posConnection.update({
      where: { id: connectionId },
      data: {
        lastSeenAt: new Date(),
        lastAdapter: outcome.adapterId ?? null,
        lastStatus: outcome.ok ? "ok" : (outcome.error ?? "failed").slice(0, 200),
      },
    });
  }

  if (!outcome.ok || !outcome.report) {
    return NextResponse.json(
      { error: outcome.error || "Could not read the report", candidates: outcome.candidates },
      { status: 422 }
    );
  }

  // dryRun lets the setup screen show what *would* be imported before anyone
  // commits a register's numbers to the ledger.
  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      adapter: outcome.adapterId,
      adapterLabel: outcome.adapterLabel,
      confidence: outcome.confidence,
      candidates: outcome.candidates,
      report: outcome.report,
    });
  }

  const saved = await upsertPosDay(storeId, outcome.report, {
    sourceAdapter: outcome.adapterId!,
    confidence: outcome.confidence ?? 0,
    rawPayload: payload,
  });

  return NextResponse.json({
    ok: true,
    adapter: outcome.adapterId,
    adapterLabel: outcome.adapterLabel,
    confidence: outcome.confidence,
    candidates: outcome.candidates,
    day: serializePosDay(saved),
  });
}
