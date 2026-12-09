import { notFound } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getLotteryData } from "@/lib/lottery/getData";
import { displayPriceTiers, displayTiles, todayStr } from "@/lib/lottery/logic";
import { Board } from "@/components/lottery/Board";
import { BoardRefresh } from "./BoardRefresh";

/**
 * The board, on a television.
 *
 * No navigation, no sign-in, no app around it — a URL a TV can be left on.
 * Everything it renders is already on the shop wall: ticket faces, bin
 * numbers and prices, which is what the rack of plastic dispensers it
 * replaces shows to every customer who walks in.
 *
 * It is the same `Board` the Display panel previews, deliberately. A board
 * that looks different on the wall from the one somebody set up is worse
 * than having no preview at all.
 *
 * What it is NOT is a way into anything. The key names one board; the board
 * names one store; the page reads that store's books for today and renders
 * them. There is no parameter for a date, a store or a panel, so there is
 * nothing to point somewhere else.
 */
export const dynamic = "force-dynamic";

export default async function BoardPage({
  params,
  searchParams,
}: PageProps<"/board/[id]">) {
  const { id } = await params;
  const { k } = (await searchParams) as { k?: string };

  const board = await prisma.lotteryDisplay.findUnique({ where: { id } });
  // A board with no key has not been shared, and a request with no key is
  // not a reader. Both are simply not found — the page gives away nothing
  // about which of the two it was.
  if (!board?.shareKey || !k || !sameKey(k, board.shareKey)) notFound();

  const data = await getLotteryData(board.storeId);
  if (!data) notFound();

  const date = todayStr();
  const rawTiles = displayTiles(
    data,
    {
      includeVending: board.includeVending,
      includeSafe: board.includeSafe,
      hideSoldOut: board.hideSoldOut,
      picked: parsePicks(board.pickedBooks),
    },
    date
  );

  /* The pictures need the same key the page was opened with. They come from
     this app rather than the Lottery's CDN — the board's CSP is img-src
     'self' — and this page has no session for them to ride on. */
  const tiles = rawTiles.map((t) =>
    t.imageUrl ? { ...t, imageUrl: `${t.imageUrl}?k=${encodeURIComponent(k)}` } : t
  );

  return (
    <>
      <BoardRefresh />
      <Board
        board={{
          headerText: board.headerText,
          background: board.background,
          headerColor: board.headerColor,
          columns: board.columns,
          // A television has no pointer, so a row of filter buttons on it is
          // decoration that steals height from the tickets.
          showPriceFilter: false,
          showEndNumbers: board.showEndNumbers,
          showBinNumbers: board.showBinNumbers,
        }}
        tiles={tiles}
        tiers={displayPriceTiers(tiles)}
        priceFilter={null}
        fullScreen
      />
    </>
  );
}

/** Compared without leaking its length or where it first differs. */
function sameKey(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** The same repair the panel does: unreadable means "show everything". */
function parsePicks(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
