import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { PROVIDERS, providerCredentials, signState } from "@/lib/pos/oauth";

export async function GET(request: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { provider: providerId } = await ctx.params;
  const provider = PROVIDERS[providerId];
  if (!provider) return NextResponse.json({ error: "Unknown provider" }, { status: 404 });

  const creds = providerCredentials(provider);
  if (!creds) {
    return NextResponse.json(
      {
        error: `${provider.label} isn't configured yet`,
        detail: `Set ${provider.clientIdEnv} and ${provider.clientSecretEnv} to the credentials from your ${provider.label} developer account.`,
      },
      { status: 503 }
    );
  }

  const redirectUri = `${new URL(request.url).origin}/api/pos/oauth/${providerId}/callback`;
  const url = new URL(provider.authorizeUrl);
  url.searchParams.set("client_id", creds.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", provider.scopes);
  url.searchParams.set("state", signState(session.storeId, providerId));

  return NextResponse.redirect(url.toString());
}
