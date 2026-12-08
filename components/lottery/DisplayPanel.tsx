"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLottery } from "./context";
import { displayPriceTiers, displayTiles, type DisplayTile } from "@/lib/lottery/logic";

// The customer-facing board — the screen above the counter that replaces the
// plastic ticket dispensers.
//
// Everything on it is read from the books already on the counter: the bin is
// the book's own slot, "End #" is its latest reading, the price is the game's
// price. Nothing is stored twice, so the screen cannot tell a customer to ask
// for a ticket the counter knows is gone. What IS stored is only how the
// board looks, which is what this panel edits.

export interface DisplayConfig {
  id: string;
  name: string;
  headerText: string;
  background: string;
  headerColor: string;
  tileTextColor: string;
  columns: number;
  orientation: string;
  includeVending: boolean;
  includeSafe: boolean;
  /** JSON array of book numbers, or null for "everything the sources allow". */
  pickedBooks: string | null;
  hideSoldOut: boolean;
  showPriceFilter: boolean;
  showEndNumbers: boolean;
  showBinNumbers: boolean;
  active: boolean;
}

const DEFAULTS: Omit<DisplayConfig, "id"> = {
  name: "Lottery Board",
  headerText: "Lucky Lottery!",
  background: "#16243A",
  headerColor: "#ffffff",
  tileTextColor: "#ffffff",
  columns: 7,
  orientation: "landscape",
  includeVending: false,
  includeSafe: false,
  pickedBooks: null,
  hideSoldOut: true,
  showPriceFilter: true,
  showEndNumbers: true,
  showBinNumbers: true,
  active: true,
};

export function DisplayPanel() {
  const { data, selectedDate, showToast } = useLottery();
  const [boards, setBoards] = useState<DisplayConfig[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [priceFilter, setPriceFilter] = useState<number | null>(null);
  const [fullScreen, setFullScreen] = useState(false);

  // The shared CRUD factory wraps its payloads as { rows } and { row } — the
  // same envelope every other module's list endpoint uses.
  const load = useCallback(async () => {
    const res = await fetch("/api/lottery/displays");
    if (!res.ok) return;
    const { rows } = (await res.json()) as { rows: DisplayConfig[] };
    setBoards(rows ?? []);
    setActiveId((cur) => cur ?? rows?.[0]?.id ?? null);
  }, []);

  // Fetched in the effect and applied in the promise's callback rather than
  // in the effect body — the state is set when the server answers, not while
  // React is still rendering. Aborted on unmount so switching tabs mid-flight
  // doesn't write into a panel that has gone away.
  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/lottery/displays", { signal: ac.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ rows: DisplayConfig[] }>) : null))
      .then((body) => {
        if (!body) return;
        const rows = body.rows ?? [];
        setBoards(rows);
        setActiveId((cur) => cur ?? rows[0]?.id ?? null);
      })
      .catch(() => {
        /* aborted, or offline — the panel stays on its loading state */
      });
    return () => ac.abort();
  }, []);

  const board = boards?.find((b) => b.id === activeId) ?? null;

  async function createBoard() {
    setSaving(true);
    try {
      const res = await fetch("/api/lottery/displays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(DEFAULTS),
      });
      if (!res.ok) {
        showToast("Couldn't create the board");
        return;
      }
      const { row } = (await res.json()) as { row: DisplayConfig };
      setActiveId(row.id);
      await load();
      showToast("Board created");
    } finally {
      setSaving(false);
    }
  }

  // Edits apply to the preview immediately and are written straight through.
  // There is no Save button because there is nothing to get wrong: this is
  // appearance, not money, and the board on the wall should change while
  // you're looking at it.
  async function patch(next: Partial<DisplayConfig>) {
    if (!board) return;
    setBoards((bs) => (bs ?? []).map((b) => (b.id === board.id ? { ...b, ...next } : b)));
    const res = await fetch("/api/lottery/displays", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: board.id, ...next }),
    });
    if (!res.ok) {
      showToast("That change didn't save");
      void load();
    }
  }

  /* A stored pick list is text in a column, so it can be half-written, a
     string, or an array of nothing useful. Anything unreadable falls back
     to "show everything", which is the behaviour a board had before picks
     existed — a board that goes blank because its settings got garbled is
     a dark screen over a counter. */
  const picked = parsePicks(board?.pickedBooks);

  const tiles = board
    ? displayTiles(
        data,
        {
          includeVending: board.includeVending,
          includeSafe: board.includeSafe,
          hideSoldOut: board.hideSoldOut,
          picked,
        },
        selectedDate
      )
    : [];
  const tiers = displayPriceTiers(tiles);
  const shown = priceFilter === null ? tiles : tiles.filter((t) => t.price === priceFilter);

  if (boards === null) {
    return (
      <section className="panel active">
        <h2 className="col-title">Display</h2>
        <p className="footer-note">Loading…</p>
      </section>
    );
  }

  if (!board) {
    return (
      <section className="panel active">
        <h2 className="col-title">Display</h2>
        <div className="card">
          <div className="card-body">
            <p style={{ fontSize: 13, color: "var(--ink)", lineHeight: 1.6 }}>
              A digital board shows your scratch-offs on a screen instead of a plastic rack — each game with its bin
              number, the ticket it&apos;s up to, and its price. It reads straight from the books on your counter, so it
              can never show a game you&apos;ve run out of.
            </p>
            <button className="btn btn-primary btn-block" disabled={saving} onClick={createBoard} style={{ marginTop: 12 }}>
              {saving ? "Creating…" : "Create a board"}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={`panel active${fullScreen ? " board-fullscreen" : ""}`}>
      {!fullScreen && (
        <div className="board-head">
          <h2 className="col-title">Display</h2>
          <div className="board-head-actions">
            {boards.length > 1 && (
              <select value={board.id} onChange={(e) => setActiveId(e.target.value)}>
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            <button className="btn btn-sm btn-ghost" onClick={createBoard} disabled={saving}>
              + Board
            </button>
            <button className="btn btn-sm btn-gold" onClick={() => setFullScreen(true)}>
              Show on screen
            </button>
          </div>
        </div>
      )}

      <Board
        board={board}
        tiles={shown}
        tiers={tiers}
        priceFilter={priceFilter}
        onPriceFilter={setPriceFilter}
        fullScreen={fullScreen}
        onExit={() => setFullScreen(false)}
      />

      {!fullScreen && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-head">
            <h3>Board settings</h3>
            <span className="row-value">
              {tiles.length} tile{tiles.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="card-body">
            <div className="field-row">
              <label>Name<span className="hint">What staff call this board</span></label>
              <input value={board.name} onChange={(e) => patch({ name: e.target.value })} />
            </div>
            <div className="field-row">
              <label>Header<span className="hint">Blank hides the banner</span></label>
              <input value={board.headerText} onChange={(e) => patch({ headerText: e.target.value })} />
            </div>
            <div className="field-row">
              <label>Background</label>
              <input type="color" value={board.background} onChange={(e) => patch({ background: e.target.value })} />
            </div>
            <div className="field-row">
              <label>Header colour</label>
              <input type="color" value={board.headerColor} onChange={(e) => patch({ headerColor: e.target.value })} />
            </div>
            <div className="field-row">
              <label>Columns<span className="hint">Tiles across the screen</span></label>
              <input
                type="number"
                min="2"
                max="12"
                step="1"
                inputMode="numeric"
                className="no-spin"
                value={board.columns}
                onChange={(e) => patch({ columns: Math.min(12, Math.max(2, Math.round(Number(e.target.value) || 7))) })}
              />
            </div>

            <div className="ticket-divider" />

            <Toggle label="Show bin numbers" hint="The number the clerk asks for" on={board.showBinNumbers} onChange={(v) => patch({ showBinNumbers: v })} />
            <Toggle label="Show End # on each tile" hint="Useful for staff, noise for customers" on={board.showEndNumbers} onChange={(v) => patch({ showEndNumbers: v })} />
            <Toggle label="Price buttons along the top" on={board.showPriceFilter} onChange={(v) => patch({ showPriceFilter: v })} />
            <Toggle label="Include vending books" hint="Off by default — a customer can't take those off the rack" on={board.includeVending} onChange={(v) => patch({ includeVending: v })} />
            <Toggle label="Include books still in the safe" hint="Advertises what the store has, not only what is out" on={board.includeSafe} onChange={(v) => patch({ includeSafe: v })} />
            <Toggle label="Hide sold-out games" hint="Leaving them up tells customers to ask for what isn't there" on={board.hideSoldOut} onChange={(v) => patch({ hideSoldOut: v })} />
          </div>
        </div>
      )}

      {!fullScreen && (
        <TicketPicker
          data={data}
          board={board}
          picked={picked}
          selectedDate={selectedDate}
          onChange={(list) => patch({ pickedBooks: list.length ? JSON.stringify(list) : null })}
        />
      )}

      {!fullScreen && (
        <p className="footer-note">
          Every figure comes from the books on your counter for {selectedDate} — bin number, ticket count and price are
          never typed twice, so the board can&apos;t disagree with the Counter tab.
        </p>
      )}
    </section>
  );
}

/**
 * Choosing which tickets go on the board.
 *
 * A board that shows everything is the right default and the wrong answer
 * for a lot of stores: a counter with sixty books on it and a screen seven
 * tiles wide is nine rows of scrolling nobody reads, and half of what is on
 * the rack is a game the owner is not trying to sell. So the list is here,
 * with the artwork, and picking nothing means everything — which is what
 * the board did before this existed and what a store that never opens this
 * card keeps doing.
 *
 * It lists the books the SOURCES allow, not every book in the store. A
 * picker offering a vending book on a board with vending switched off is
 * offering something that cannot appear, and the first thing anybody does
 * with it is tick one and wonder where it went.
 */
function TicketPicker({
  data,
  board,
  picked,
  selectedDate,
  onChange,
}: {
  data: ReturnType<typeof useLottery>["data"];
  board: DisplayConfig;
  picked: string[];
  selectedDate: string;
  onChange: (list: string[]) => void;
}) {
  const [open, setOpen] = useState(false);

  // Everything the sources allow, whether or not it is picked — that is the
  // menu. hideSoldOut is deliberately off here: a book that sold out today
  // should still be tickable, because tomorrow it will be replaced and the
  // pick should survive the swap.
  const available = useMemo(
    () =>
      displayTiles(
        data,
        { includeVending: board.includeVending, includeSafe: board.includeSafe, hideSoldOut: false },
        selectedDate
      ),
    [data, board.includeVending, board.includeSafe, selectedDate]
  );

  const chosen = new Set(picked);
  const all = picked.length === 0;

  const toggle = (bookNumber: string) => {
    // The first tick out of "everything" has to mean "only this one", not
    // "everything except the others" — a list of one is what somebody who
    // clicks one ticket is asking for.
    if (all) return onChange([bookNumber]);
    const next = chosen.has(bookNumber) ? picked.filter((b) => b !== bookNumber) : [...picked, bookNumber];
    onChange(next);
  };

  const lanes = [...new Set(available.map((t) => t.price))]
    .sort((a, b) => b - a)
    .map((price) => ({ price, tiles: available.filter((t) => t.price === price) }));

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-head">
        <h3>Tickets on this board</h3>
        <span className="row-value">{all ? `all ${available.length}` : `${picked.length} of ${available.length}`}</span>
      </div>
      <div className="card-body">
        <div className="pick-bar">
          <button className="btn btn-sm btn-ghost" onClick={() => setOpen((o) => !o)}>
            {open ? "Hide the list" : "Choose tickets"}
          </button>
          {!all && (
            <button className="btn btn-sm btn-ghost" onClick={() => onChange([])}>
              Show them all again
            </button>
          )}
          <span className="pick-note">
            {all
              ? "Every ticket the settings above allow is on the board."
              : "Only the ticked ones are on the board."}
          </span>
        </div>

        {open &&
          (available.length === 0 ? (
            <p className="footer-note">Nothing to choose from — activate a book, or switch on the safe above.</p>
          ) : (
            lanes.map((lane) => (
              <div className="pick-lane" key={lane.price}>
                <div className="pick-lane-head">
                  <span className={`lotto-tier band-${bandFor(lane.price)} on`}>${lane.price}</span>
                  <span className="pick-lane-count">{lane.tiles.length}</span>
                </div>
                <div className="pick-grid">
                  {lane.tiles.map((t) => {
                    const on = all || chosen.has(t.bookNumber);
                    return (
                      <button
                        key={t.bookNumber}
                        className={`pick-card${on ? " on" : ""}`}
                        onClick={() => toggle(t.bookNumber)}
                        title={`${t.gameName} — book ${t.bookNumber}`}
                      >
                        <span className="pick-art">
                          {t.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={t.imageUrl} alt="" loading="lazy" />
                          ) : (
                            <span className={`pick-art-fallback band-${bandFor(t.price)}`}>${t.price}</span>
                          )}
                          <span className="pick-check">{on ? "\u2713" : ""}</span>
                        </span>
                        <span className="pick-name">{t.gameName}</span>
                        <span className="pick-sub">
                          {t.where === "safe" ? "in the safe" : t.bin !== null ? `bin ${t.bin}` : t.where}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          ))}
      </div>
    </div>
  );
}

/**
 * Read a saved pick list back.
 *
 * Not memoised: it is one short string, parsed once a render, and the
 * alternative is a dependency the React compiler cannot prove stable. The
 * repair matters more than the speed — a stored list is text in a column,
 * so it can be half-written by a failed save or hold anything at all, and
 * a board that goes blank because its settings got garbled is a dark screen
 * over a counter. Anything unreadable falls through to "show everything",
 * which is what a board did before picking existed.
 */
function parsePicks(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="field-row">
      <label>
        {label}
        {hint && <span className="hint">{hint}</span>}
      </label>
      <button className={`btn btn-sm ${on ? "btn-gold" : "btn-ghost"}`} onClick={() => onChange(!on)}>
        {on ? "On" : "Off"}
      </button>
    </div>
  );
}

function Board({
  board,
  tiles,
  tiers,
  priceFilter,
  onPriceFilter,
  fullScreen,
  onExit,
}: {
  board: DisplayConfig;
  tiles: DisplayTile[];
  tiers: number[];
  priceFilter: number | null;
  onPriceFilter: (p: number | null) => void;
  fullScreen: boolean;
  onExit: () => void;
}) {
  // Grouped into price lanes rather than one uniform grid.
  //
  // Nobody walks up to a lottery counter and reads every ticket in order.
  // They ask for a price — "what fives have you got?" — and a board laid out
  // as one undifferentiated wall of artwork makes them do the sorting
  // themselves. A lane per price answers the question they actually asked,
  // and it gives the clerk somewhere definite to point.
  const lanes = [...new Set(tiles.map((t) => t.price))]
    .sort((a, b) => b - a)
    .map((price) => ({ price, tiles: tiles.filter((t) => t.price === price) }));

  return (
    <div className={`lotto-board${fullScreen ? " full" : ""}`} style={{ background: board.background }}>
      <div className="lotto-board-bar">
        {board.headerText && (
          <span className="lotto-board-title" style={{ color: board.headerColor }}>
            {board.headerText}
          </span>
        )}
        {board.showPriceFilter && tiers.length > 0 && (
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
        {fullScreen && (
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
        <div className="lotto-lanes">
          {lanes.map((lane) => (
            <div className={`lotto-lane band-${bandFor(lane.price)}`} key={lane.price}>
              <div className="lotto-lane-rail">
                <span className="lotto-lane-price">${lane.price}</span>
                <span className="lotto-lane-count">
                  {lane.tiles.length} game{lane.tiles.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="lotto-lane-tiles" style={{ gridTemplateColumns: `repeat(${board.columns}, minmax(0, 1fr))` }}>
                {lane.tiles.map((t) => (
                  /* The ticket, not a label for it. A rack of plastic
                     dispensers shows the artwork, and the artwork is what a
                     customer is already scanning for — the name is how they
                     ask for it once they have found it. A game with no
                     picture keeps the old coloured tile rather than leaving
                     a hole in the grid. */
                  <div key={t.bookNumber} className={`lotto-tile${t.imageUrl ? " art" : ""}`}>
                    {t.imageUrl ? (
                      /* The picture, with everything else ON it, and the
                         name underneath. The bin, the End # and the
                         low-stock warning are a glance each; giving any of
                         them a row of its own makes every square in the
                         grid taller for the one tile in twenty that has
                         something to say. */
                      <span className="lotto-shot">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img className="lotto-art" src={t.imageUrl} alt="" loading="lazy" />
                        {board.showBinNumbers && <span className="lotto-bin">{t.bin ?? "\u2013"}</span>}
                        {t.where === "safe" && <span className="lotto-where">in the safe</span>}
                        <span className="lotto-tile-foot">
                          {board.showEndNumbers && <span className="lotto-end">at #{t.endNumber}</span>}
                          {t.remaining > 0 && t.remaining <= 5 && <span className="lotto-low">{t.remaining} left</span>}
                        </span>
                      </span>
                    ) : (
                      <>
                        {board.showBinNumbers && <span className="lotto-bin">{t.bin ?? "\u2013"}</span>}
                        {t.where === "safe" && <span className="lotto-where">in the safe</span>}
                      </>
                    )}
                    <span className="lotto-tile-name">{t.gameName}</span>
                    {!t.imageUrl && (
                      <span className="lotto-tile-foot">
                        {board.showEndNumbers && <span className="lotto-end">at #{t.endNumber}</span>}
                        {t.remaining > 0 && t.remaining <= 5 && <span className="lotto-low">{t.remaining} left</span>}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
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
function bandFor(price: number): string {
  if (price >= 50) return "50";
  if (price >= 30) return "30";
  if (price >= 20) return "20";
  if (price >= 10) return "10";
  if (price >= 5) return "5";
  if (price >= 2) return "2";
  return "1";
}
