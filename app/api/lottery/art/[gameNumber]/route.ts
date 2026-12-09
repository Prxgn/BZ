import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { paArtworkSource } from "@/lib/lottery/scan/paArtwork";

/**
 * A scratch-off ticket's own artwork, served from this app.
 *
 * The board is a wall screen standing in for a rack of plastic dispensers,
 * and a rack shows the TICKETS — so the tiles show the ticket faces the
 * state publishes. Pointing an `<img>` straight at the Lottery's CDN would
 * have been one line, and it is the wrong line: the app's CSP says
 * `img-src 'self'`, and widening a real security control so a tile can have
 * a picture on it is a bad trade. Three things come free from fetching it
 * here instead — the CSP stays shut, the board still works on a shop
 * network that cannot reach the Lottery's site, and nothing on a screen
 * above a counter calls a third party while a customer stands in front of
 * it.
 *
 * It cannot be turned into an open proxy. The only thing the caller
 * controls is a game number, which is looked up in a list compiled into the
 * build; a URL that is not in that list is not fetched, so there is no
 * input that reaches `fetch` at all.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/lottery/art/[gameNumber]">) {
  /* Two ways to be allowed in, because two very different things ask.
     The app asks with a session. A television asks with a board's share
     key in the URL, because it has a remote rather than a keyboard — and
     the pictures are the same ticket faces that television is already
     showing the whole shop. A key names exactly one board, which names
     exactly one store, so it is as scoped as a session is. */
  const key = new URL(request.url).searchParams.get("k");
  let storeId: string | null = null;

  if (key) {
    const board = await prisma.lotteryDisplay.findUnique({
      where: { shareKey: key },
      select: { storeId: true },
    });
    storeId = board?.storeId ?? null;
    if (!storeId) return NextResponse.json({ error: "No artwork for that game" }, { status: 404 });
  } else {
    const { session, response } = await requireSession(request);
    if (!session) return response;
    storeId = session.storeId;
  }

  /* Pennsylvania's tickets, to a Pennsylvania store. Game numbers are only
     unique within a state — Georgia has a 1807 too, and it is a different
     ticket — so serving these to anyone who asks would eventually put the
     wrong ticket on somebody's wall. */
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { lotteryState: true },
  });
  if (store?.lotteryState !== "PA") {
    return NextResponse.json({ error: "No artwork for that game" }, { status: 404 });
  }

  const { gameNumber } = await ctx.params;
  // The map is the allow-list. Nothing the caller sends becomes a URL.
  const upstream = paArtworkSource(decodeURIComponent(gameNumber));
  if (!upstream) return NextResponse.json({ error: "No artwork for that game" }, { status: 404 });

  let res: Response;
  try {
    res = await fetch(upstream, {
      // A ticket face does not change. Let Next hold it so the Lottery is
      // asked once a day rather than once per board refresh.
      next: { revalidate: 86_400 },
      headers: { Accept: "image/*" },
    });
  } catch {
    return NextResponse.json({ error: "Couldn't reach the lottery's site" }, { status: 502 });
  }
  if (!res.ok) return NextResponse.json({ error: "No artwork for that game" }, { status: 404 });

  const type = res.headers.get("content-type") ?? "";
  // Whatever comes back is going into an <img> on a customer-facing screen.
  // Anything that is not an image has no business being served from this
  // app's own origin, where the CSP trusts it.
  if (!/^image\//i.test(type)) return NextResponse.json({ error: "Not an image" }, { status: 502 });

  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      // It is a picture, and nothing should ever try to read it as anything
      // else — least of all something served from our own origin.
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
