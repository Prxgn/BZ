import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const connections = await prisma.posConnection.findMany({
    where: { storeId: session.storeId },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({
    connections: connections.map((c) => ({
      id: c.id,
      name: c.name,
      ingestToken: c.ingestToken,
      lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
      lastAdapter: c.lastAdapter,
      lastStatus: c.lastStatus,
    })),
  });
}

// Creating a connection is what makes unattended transmission possible: the
// token it returns is what the on-site bridge authenticates with.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : "Register";

  const conn = await prisma.posConnection.create({
    data: { storeId: session.storeId, name, ingestToken: randomBytes(24).toString("base64url") },
  });

  return NextResponse.json({
    connection: {
      id: conn.id,
      name: conn.name,
      ingestToken: conn.ingestToken,
      lastSeenAt: null,
      lastAdapter: null,
      lastStatus: null,
    },
  });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const conn = await prisma.posConnection.findUnique({ where: { id } });
  if (!conn || conn.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.posConnection.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
