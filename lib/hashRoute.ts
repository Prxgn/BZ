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

/* Where this device last was, kept as well as the address bar.

   The hash survives a reload, but "reload" on a phone is very often not
   one: it is tapping the bookmark or the home-screen icon again, which
   opens the bare address with nothing after it. That is the case a store
   owner means by "it took me back to Lottery", and no hash can cover it.
   So the last place is also written down on the device, and read when the
   address bar has nothing to say.

   The address bar wins when it says something: a link somebody was sent,
   or a place they went back to on purpose, beats a memory. */
const PLACE_KEY = "tl:place";

function remembered(): string {
  try {
    return window.localStorage.getItem(PLACE_KEY) ?? "";
  } catch {
    // Private browsing, or storage switched off. Then only the bar is used.
    return "";
  }
}

/** What the address bar says; failing that, where this device last was;
    failing that, nothing. */
export function readRoute(): Route | null {
  if (typeof window === "undefined") return null;
  return parseRoute(window.location.hash) ?? parseRoute(remembered());
}

/** Forget the place: the bar and the device both. For signing out — the
    next person on a shared machine starts at the front door, not in the
    middle of whatever the last one was doing. */
export function clearRoute(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLACE_KEY);
  } catch {
    /* nothing was stored */
  }
  if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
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
  try {
    window.localStorage.setItem(PLACE_KEY, next);
  } catch {
    /* storage is off; the address bar still carries it */
  }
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
