import { NextRequest, NextResponse } from "next/server";
import { isPublicFrontPage } from "@/lib/site/hosts";

// Response hardening for every request.
//
// The app served no security headers at all beyond the HSTS that Vercel adds,
// which meant a site holding a store's books could be framed for clickjacking,
// could leak its URLs to third parties through the Referer header, and had
// nothing standing between a single injected script and the whole session.
//
// Deliberately NOT authorization. Vercel's own documentation warns that this
// file may run at the CDN edge, so it is the wrong place to decide who may see
// what — that stays in lib/auth/require.ts, on the server, against the
// database. Everything here is defence-in-depth applied uniformly.

export function proxy(request: NextRequest) {
  // A fresh nonce per request. This is what lets the policy refuse inline
  // scripts wholesale while still allowing the ones Next itself injects for
  // hydration — the alternative, 'unsafe-inline', would permit any injected
  // script and make the policy close to decorative.
  //
  // Note the asymmetry with style-src below, which keeps 'unsafe-inline' and
  // takes no nonce. That is deliberate: a nonce in a source list causes
  // browsers to IGNORE 'unsafe-inline' entirely, which blocks every
  // style={{...}} in the app — and this app positions its reading-history
  // card and its panels with computed inline styles. Inline script is the
  // vector that steals a session; inline style is not, and connect-src and
  // img-src are pinned to 'self' so CSS cannot be used to exfiltrate either.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  // The invoice reader is compiled code, which a policy like this refuses to
  // start. The permission goes on the reader's own files, because a worker
  // follows the policy its script was served with. The pages holding the
  // session stay exactly as strict as they were.
  const isReader = request.nextUrl.pathname.startsWith("/invoice-reader/");

  const csp = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}${isReader ? " 'wasm-unsafe-eval'" : ""};
    style-src 'self' 'unsafe-inline';
    img-src 'self' blob: data:;
    font-src 'self' data:;
    connect-src 'self';
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    upgrade-insecure-requests;
  `
    .replace(/\s{2,}/g, " ")
    .trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // The policy goes on the REQUEST as well as the response. Next reads the
  // nonce for its own script tags from the request's policy header, and
  // nowhere else. A local server happens to copy this file's response headers
  // onto the request, so leaving this line out works on a laptop and fails on
  // the host: there the page arrives with scripts that carry no nonce, the
  // policy below refuses every one of them, and the app is a picture of
  // itself, no button on it doing anything. That took live down on
  // 30 Dec 2026.
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  response.headers.set("Content-Security-Policy", csp);
  // frame-ancestors covers modern browsers; this covers the rest. An app that
  // can be framed can be clickjacked, and one wrong click here activates a
  // book or settles a week.
  response.headers.set("X-Frame-Options", "DENY");
  // Attachments are served with a stored Content-Type that was checked against
  // the file's own signature on upload. Refusing to sniff means the browser
  // honours that check rather than second-guessing it.
  response.headers.set("X-Content-Type-Options", "nosniff");
  // URLs in this app carry record ids. Same-origin keeps them out of the
  // Referer header sent to anywhere else.
  response.headers.set("Referrer-Policy", "same-origin");
  /* The app asks for none of these except the camera, and saying so means
     an injected script cannot either.

     The camera belongs on the list of things this page MAY use, not on the
     list it forbids. It read `camera=()` — forbidden outright — from before
     the scanner existed, and nobody updated it when the scanner was built.
     That is a header telling the browser to refuse the one device feature
     this app has, which Chromium honours strictly on the top-level
     document; Safari's looser enforcement is the only reason it ever
     appeared to work at all. `self` grants it to this origin and to nobody
     embedded in it, which is the whole requirement: the scanner runs on
     the page itself and the page may not be framed anyway. */
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
  );
  // A store's back office has no business in a search index. The one
  // exception is the public front page on the company's own domain, which
  // exists to be found; the sign-in form and everything behind it stay out.
  if (!isPublicFrontPage(request.headers.get("host"), request.nextUrl.pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  return response;
}

export const config = {
  // Everything except Next's own static output, which is immutable and
  // fetched by the browser rather than rendered — there is nothing to protect
  // on those responses and a nonce would defeat their caching.
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
