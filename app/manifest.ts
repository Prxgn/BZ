import type { MetadataRoute } from "next";

/* What lets a computer or a phone install the site as an app of its own:
   Chrome and Edge offer "Install Dawn POS", and it then opens in its own
   window, with its own icon on the taskbar, and no address bar.

   This is the whole of the PC app, on purpose. An installed site is still
   the site: it prints through the browser's own dialog, saves its exports,
   is the newest version every time it opens and needs no installer file
   that Windows would warn about. A wrapped copy would have to be given each
   of those back by hand.

   Nothing here is read at request time and nothing names a store: the same
   few lines are served to everybody, signed in or not, because the browser
   asks for them before anybody has signed in. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // The id is what a browser knows an installed copy by. Left to default
    // it follows start_url, so changing where the app opens would make
    // every installed copy a stranger to its own update.
    id: "/",
    name: "Dawn POS",
    short_name: "Dawn POS",
    description: "The register and the back office for convenience stores and gas stations.",
    // Relative, so a copy installed from either address opens on that address.
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The navy of the sign-in page: what shows while the app is opening,
    // and the colour of the window's title bar.
    background_color: "#16243A",
    theme_color: "#16243A",
    icons: [
      { src: "/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android cuts its own shape out of an icon; this one is drawn to
      // survive that. Marked "any" as well it would be shown cut on a PC.
      { src: "/app-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // A right-click on the taskbar icon: straight to the till.
    shortcuts: [{ name: "Register", url: "/register" }],
  };
}
