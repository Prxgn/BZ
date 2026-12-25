/**
 * Where you are in the app, kept in the address bar.
 *
 * Reloading used to put everybody back on the lottery screen. Module, tab
 * and day were React state and nothing else, so a refresh — or a phone
 * that dropped the tab to save memory, which is every phone — threw the
 * place away. Keying a close-out, glance at a text, come back, and you are
 * on a different screen looking at today.
 *
 * It lives in the hash, not the path or the query, on purpose: the hash
 * never reaches the server, so changing it re-renders nothing and sends
 * nothing, and the one route this app has stays one route. Written with
 * replaceState rather than pushState so the back button still leaves the
 * app rather than walking back through every tab somebody clicked.
 *
 *   #daily?tab=purchase&date=2026-12-25
 */

export interface Route {
  module: string;
  params: Record<string, string>;
}

/** What the address bar says, or nothing if it says nothing usable. */
export function readRoute(): Route | null {
  if (typeof window === "undefined") return null;
  return parseRoute(window.location.hash);
}

/** A hash, read. Pure, so it can be checked without a browser. */
export function parseRoute(hash: string): Route | null {
  const raw = hash.replace(/^#/, "");
  if (!raw) return null;
  const [module, query = ""] = raw.split("?");
  if (!/^[a-z][a-z0-9-]*$/i.test(module)) return null;
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(query)) {
    // Only the shapes this app writes. A hash is typeable, so it is input.
    if (/^[a-z][a-zA-Z0-9]*$/.test(k) && /^[a-zA-Z0-9_.:-]{0,64}$/.test(v)) params[k] = v;
  }
  return { module, params };
}

/** Say where we are. Replaces, never pushes. */
export function writeRoute(module: string, params: Record<string, string | undefined> = {}): void {
  if (typeof window === "undefined") return;
  const next = formatRoute(module, params);
  if (window.location.hash === next) return;
  window.history.replaceState(window.history.state, "", next);
}

/** The hash for a place. Pure. */
export function formatRoute(module: string, params: Record<string, string | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const query = q.toString();
  return `#${module}${query ? `?${query}` : ""}`;
}

/** One parameter of the current route, if it is there. */
export function routeParam(name: string): string | undefined {
  return readRoute()?.params[name];
}

/** A date the hash may carry: ISO, and not a decade out. */
export function isRouteDate(v: string | undefined): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}
