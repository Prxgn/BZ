import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// OAuth tokens are bearer credentials to a store's live sales data. Stored
// plaintext, a database dump hands an attacker every connected register.
// AES-256-GCM with a per-record IV, keyed off AUTH_SECRET so there's no
// second secret to manage and rotate out of sync.

function key(): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  // AUTH_SECRET is arbitrary length; hash it to the 32 bytes AES-256 needs.
  return createHash("sha256").update(`pos-oauth:${s}`).digest();
}

export function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptToken(stored: string): string | null {
  try {
    const [ivB, tagB, dataB] = stored.split(".");
    if (!ivB || !tagB || !dataB) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(dataB, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // Tampering or a rotated secret — treat as unusable rather than throwing
    // into a request handler.
    return null;
  }
}

/* ---------------------------------------------------------
   Provider registry
--------------------------------------------------------- */

export interface OauthProvider {
  id: string;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  // Where the provider's daily report lives, and how to turn it into the
  // normalized shape the rest of the app already understands.
  reportUrl: (merchantRef: string, date: string) => string;
}

export const PROVIDERS: Record<string, OauthProvider> = {
  clover: {
    id: "clover",
    label: "Clover",
    authorizeUrl: "https://www.clover.com/oauth/v2/authorize",
    tokenUrl: "https://api.clover.com/oauth/v2/token",
    scopes: "read:orders read:payments read:merchant",
    clientIdEnv: "CLOVER_CLIENT_ID",
    clientSecretEnv: "CLOVER_CLIENT_SECRET",
    reportUrl: (m, date) =>
      `https://api.clover.com/v3/merchants/${m}/orders?filter=createdTime>=${new Date(date).getTime()}`,
  },
  toast: {
    id: "toast",
    label: "Toast",
    authorizeUrl: "https://ws-api.toasttab.com/authentication/v1/authentication/login",
    tokenUrl: "https://ws-api.toasttab.com/authentication/v1/authentication/login",
    scopes: "cashmgmt:read orders:read config:read",
    clientIdEnv: "TOAST_CLIENT_ID",
    clientSecretEnv: "TOAST_CLIENT_SECRET",
    reportUrl: (m, date) => `https://ws-api.toasttab.com/reporting/v1/reports/sales?restaurantGuid=${m}&businessDate=${date.replace(/-/g, "")}`,
  },
  square: {
    id: "square",
    label: "Square",
    authorizeUrl: "https://connect.squareup.com/oauth2/authorize",
    tokenUrl: "https://connect.squareup.com/oauth2/token",
    scopes: "ORDERS_READ PAYMENTS_READ MERCHANT_PROFILE_READ",
    clientIdEnv: "SQUARE_CLIENT_ID",
    clientSecretEnv: "SQUARE_CLIENT_SECRET",
    reportUrl: (m, date) => `https://connect.squareup.com/v2/orders/search?location_id=${m}&date=${date}`,
  },
};

export function providerCredentials(p: OauthProvider): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[p.clientIdEnv];
  const clientSecret = process.env[p.clientSecretEnv];
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isConfigured(providerId: string): boolean {
  const p = PROVIDERS[providerId];
  return !!p && providerCredentials(p) !== null;
}

// CSRF protection for the OAuth round trip: the state parameter is signed
// with the store id inside it, so a callback can't be replayed against a
// different store.
export function signState(storeId: string, provider: string): string {
  const nonce = randomBytes(8).toString("base64url");
  const payload = `${storeId}:${provider}:${Date.now()}:${nonce}`;
  const sig = createHash("sha256").update(`${payload}:${process.env.AUTH_SECRET}`).digest("base64url");
  return `${Buffer.from(payload).toString("base64url")}.${sig}`;
}

export function verifyState(state: string): { storeId: string; provider: string } | null {
  const [payloadB, sig] = state.split(".");
  if (!payloadB || !sig) return null;
  const payload = Buffer.from(payloadB, "base64url").toString("utf8");
  const expected = createHash("sha256").update(`${payload}:${process.env.AUTH_SECRET}`).digest("base64url");
  if (sig !== expected) return null;

  const [storeId, provider, ts] = payload.split(":");
  // A stale state is a replay; ten minutes is generous for a redirect.
  if (Date.now() - Number(ts) > 10 * 60 * 1000) return null;
  return { storeId, provider };
}
