"use client";

import { useEffect, useRef, useState } from "react";
import { fitColumns, rackSlots, type DisplayTile } from "@/lib/lottery/logic";

/**
 * The board itself, apart from the screen that configures it.
 *
 * It lives in its own file because two very different pages render it: the
 * Display panel, where somebody is setting it up and can see their changes
 * land, and the television page, which has no app around it at all. Those
 * two must not drift — a board that previews differently from the thing on
 * the wall is worse than no preview.
 */
export interface BoardConfig {
  headerText: string;
  background: string;
  headerColor: string;
  columns: number;
  showPriceFilter: boolean;
  showEndNumbers: boolean;
  showBinNumbers: boolean;
}

/** A ticket is square; the name under it adds about a fifth again. */
const TILE_ASPECT = 1.18;

export function Board({
  board,
  tiles,
  tiers,
  priceFilter,
  onPriceFilter,
  fullScreen,
  onExit,
}: {
  board: BoardConfig;
  tiles: DisplayTile[];
  tiers: number[];
  priceFilter: number | null;
  /* Optional, because the television page is a server component and a
     server component cannot hand a function to a client one. Left out,
     the board is simply not interactive — which is what a screen bolted
     above a counter is. */
  onPriceFilter?: (p: number | null) => void;
  fullScreen: boolean;
  onExit?: () => void;
}) {
  /* One grid, the shape of the rack it replaces.
     Price lanes were the wrong idea twice over. A store with one $50 game
     and three $20s gave each of them a full-width row, so most of a
     television was empty rail and background while the $10 lane — thirteen
     games — ran off the bottom of the screen. And a wall of lanes is not
     what a customer is looking at: the thing being mirrored is a dispenser
     rack, which is one grid of ticket faces with a number on each. The
     price moved onto the ticket, where it is on the ticket anyway. */

  /* The grid is measured, not configured.
     A stored column count cannot be right for both eight games and fifty,
     and the board is on a television nobody walks up to and scrolls — so
     the arrangement is solved against the space actually available, and
     re-solved when the screen or the rack changes. Measured through an
     observer rather than set in the effect body, so the first paint is the
     one the server rendered and nothing cascades. */
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setArea({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* Boxes, not books. The grid is the rack, so an empty box takes its own
     place in it and every number after it stays where the clerk says it
     is. The fit is solved against the slots for the same reason. */
  const slots = rackSlots(tiles);
  const cols = fitColumns(slots.length, area.w, area.h, TILE_ASPECT);

  return (
    <div className={`lotto-board${fullScreen ? " full" : ""}`} style={{ background: board.background }}>
      <div className="lotto-board-bar">
        {board.headerText && (
          <span className="lotto-board-title" style={{ color: board.headerColor }}>
            {board.headerText}
          </span>
        )}
        {board.showPriceFilter && onPriceFilter && tiers.length > 0 && (
          <span className="lotto-board-tiers">
            {tiers.map((p) => (
              <button
                key={p}
                className={`lotto-tier band-${bandFor(p)}${priceFilter === p ? " on" : ""}`}
                onClick={() => onPriceFilter(priceFilter === p ? null : p)}
              >
                ${p}
              </button>
            ))}
          </span>
        )}
        {fullScreen && onExit && (
          <button className="lotto-board-exit" onClick={onExit} aria-label="Leave full screen">
            &#10005;
          </button>
        )}
      </div>

      {tiles.length === 0 ? (
        <p className="lotto-board-empty" style={{ color: board.headerColor }}>
          No books on the counter for this day yet — activate a book and it appears here.
        </p>
      ) : (
        <div
          ref={areaRef}
          className="lotto-grid"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {slots.map(({ bin, tile: t }, i) =>
            t === null ? (
              /* An empty box. It is on the wall as an empty box, and
                 leaving it out would slide every number after it up one. */
              <div key={`empty-${bin ?? i}`} className="lotto-tile">
                <span className="lotto-shot empty">
                  {board.showBinNumbers && bin !== null && <span className="lotto-bin dim">{bin}</span>}
                  {/* "Ticket out" is what the counter calls an empty bin, so
                      it is what the board should call one. A grey square
                      says something is missing; it does not say the game
                      that was in it has run out and nobody should be sent
                      to look for it. */}
                  <span className="lotto-out">Ticket out</span>
                </span>
                <span className="lotto-tile-name" />
              </div>
            ) : (
              /* The ticket, not a label for it. A rack of plastic
                 dispensers shows the artwork, and the artwork is what a
                 customer is already scanning for — the name is how they
                 ask for it once they have found it. A game with no picture
                 keeps a coloured tile rather than leaving a hole. */
              <div key={t.bookNumber} className={`lotto-tile${t.imageUrl ? " art" : ""}`}>
                <span className={`lotto-shot${t.imageUrl ? "" : ` plain band-${bandFor(t.price)}`}`}>
                  {t.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="lotto-art" src={t.imageUrl} alt="" loading="lazy" />
                  )}
                  {/* The price, where it is on the ticket anyway. It used
                      to be a rail down the side of a whole row, which gave
                      one $50 game a full-width lane on a television. */}
                  <span className={`lotto-price band-${bandFor(t.price)}`}>${t.price}</span>
                  {board.showBinNumbers && bin !== null && <span className="lotto-bin">{bin}</span>}
                  {t.where === "safe" && <span className="lotto-where">in the safe</span>}
                  <span className="lotto-tile-foot">
                    {board.showEndNumbers && <span className="lotto-end">at #{t.endNumber}</span>}
                    {t.remaining > 0 && t.remaining <= 5 && <span className="lotto-low">{t.remaining} left</span>}
                  </span>
                </span>
                <span className="lotto-tile-name">{t.gameName}</span>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Which colour band a price belongs to.
 *
 * Its own scale rather than the app's tierClass: those are tiny inline badges
 * tuned to be quiet next to body text, and a wall screen needs the opposite —
 * separation you can read across a shop. Each band below is a saturated rail
 * colour paired with white, checked for contrast; the tiles themselves stay
 * near-white with dark text, which is the highest-contrast pairing there is
 * and the reason the game names are legible at a distance.
 */
export function bandFor(price: number): string {
  if (price >= 50) return "50";
  if (price >= 30) return "30";
  if (price >= 20) return "20";
  if (price >= 10) return "10";
  if (price >= 5) return "5";
  if (price >= 2) return "2";
  return "1";
}
