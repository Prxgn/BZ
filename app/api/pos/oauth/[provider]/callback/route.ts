import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, encryptToken, providerCredentials, verifyState } from "@/lib/pos/oauth";

// No session check here by design: the browser returning from the provider
// may not carry the app cookie. The signed state parameter is what proves
// which store this belongs to, and it cannot be forged or replayed.
export async function GET(request: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: providerId } = await ctx.params;
  const provider = PROVIDERS[providerId];
  if (!provider) return NextResponse.json({ error: "Unknown provider" }, { status: 404 });

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const denied = url.searchParams.get("error");

  if (denied) return NextResponse.redirect(`${url.origin}/?pos_oauth=denied`);
  if (!code || !state) return NextResponse.json({ error: "Missing code or state" }, { status: 400 });

  const verified = verifyState(state);
  if (!verified || verified.provider !== providerId) {
    return NextResponse.json({ error: "Invalid or expired state" }, { status: 400 });
  }

  const creds = providerCredentials(provider);
  if (!creds) return NextResponse.json({ error: "Provider not configured" }, { status: 503 });

  const redirectUri = `${url.origin}/api/pos/oauth/${providerId}/callback`;
  const tokenRes = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(`${url.origin}/?pos_oauth=token_failed`);
  }

  const token = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    merchant_id?: string;
  };
  if (!token.access_token) return NextResponse.redirect(`${url.origin}/?pos_oauth=no_token`);

  const merchantRef = token.merchant_id || url.searchParams.get("merchant_id") || "";

  await prisma.posOauthGrant.upsert({
    where: {
      storeId_provider_merchantRef: { storeId: verified.storeId, provider: providerId, merchantRef },
    },
    create: {
      storeId: verified.storeId,
      provider: providerId,
      merchantRef,
      accessTokenEnc: encryptToken(token.access_token),
      refreshTokenEnc: token.refresh_token ? encryptToken(token.refresh_token) : null,
      expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
      scopes: provider.scopes,
    },
    update: {
      accessTokenEnc: encryptToken(token.access_token),
      refreshTokenEnc: token.refresh_token ? encryptToken(token.refresh_token) : null,
      expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
      revoked: false,
    },
  });

  return NextResponse.redirect(`${url.origin}/?pos_oauth=connected`);
}
