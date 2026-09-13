import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { PROVIDERS, isConfigured } from "@/lib/pos/oauth";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const grants = await prisma.posOauthGrant.findMany({
    where: { storeId: session.storeId, revoked: false },
  });

  return NextResponse.json({
    providers: Object.values(PROVIDERS).map((p) => {
      const grant = grants.find((g) => g.provider === p.id);
      return {
        id: p.id,
        label: p.label,
        // Whether the server has API credentials at all — without them the
        // connect button can't do anything, and saying so beats a dead link.
        configured: isConfigured(p.id),
        credentialEnvVars: [p.clientIdEnv, p.clientSecretEnv],
        connected: !!grant,
        merchantRef: grant?.merchantRef ?? null,
        lastSyncAt: grant?.lastSyncAt?.toISOString() ?? null,
        lastSyncStatus: grant?.lastSyncStatus ?? null,
      };
    }),
  });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const provider = new URL(request.url).searchParams.get("provider");
  if (!provider) return NextResponse.json({ error: "provider is required" }, { status: 400 });

  await prisma.posOauthGrant.updateMany({
    where: { storeId: session.storeId, provider },
    data: { revoked: true },
  });
  return NextResponse.json({ ok: true });
}
