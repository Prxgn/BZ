/**
 * Which addresses are the public front door.
 *
 * The app is one deployment answering on more than one address. On the
 * company's own domain a stranger gets a public page; on every other
 * address (the one the stores have bookmarked) a stranger gets the sign-in
 * form, exactly as before. Which is which is decided here and nowhere else,
 * because two lists would drift and a store would open its bookmark to a
 * "coming soon" page.
 *
 * Pure: no database, no cookies, no `node:` builtin. proxy.ts imports it
 * and may run at the CDN edge.
 *
 * NOT authorization. A Host header is whatever the caller typed. All this
 * chooses is which screen somebody who is signed OUT is shown; who may see
 * a store's books is still lib/auth/require.ts, against the database.
 */
export const PUBLIC_HOSTS = ["dawnpos.com", "www.dawnpos.com"] as const;

/** Only resolves on the machine itself, so the page can be looked at before
    the domain points anywhere. Never honoured in production. */
const DEV_PUBLIC_HOST = "dawnpos.localhost";

export function isPublicHost(
  host: string | null | undefined,
  production: boolean = process.env.NODE_ENV === "production",
): boolean {
  if (!host) return false;
  // "DawnPOS.com:443." is the same place as "dawnpos.com".
  const name = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if ((PUBLIC_HOSTS as readonly string[]).includes(name)) return true;
  return !production && name === DEV_PUBLIC_HOST;
}

/** The one page a search engine may list: the public front page itself.
    Everything else on every address stays out of the index. */
export function isPublicFrontPage(host: string | null | undefined, pathname: string, production?: boolean): boolean {
  return pathname === "/" && isPublicHost(host, production);
}
