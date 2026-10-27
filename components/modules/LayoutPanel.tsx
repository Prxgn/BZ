"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_LAYOUT,
  PANEL_BLURBS,
  PANEL_LABELS,
  isDefaultLayout,
  moveBlock,
  parseLayout,
  serializeLayout,
  setWide,
  type Block,
} from "@/lib/modules/layout";

/**
 * Arranging the daily panels — a manager's job, done once.
 *
 * Dragging lives here and nowhere else. A clerk who could rearrange the day
 * mid-shift is a support call waiting to happen, and an app that moves under
 * you while you are counting money is not a simple app. So the whole of the
 * drag-and-drop is one panel inside Setup, and what everybody else sees is
 * the result.
 *
 * Keyboard arrows do the same job as the drag. Dragging is the obvious way
 * and the arrows are the reliable one; a manager on a laptop trackpad, or
 * anybody who simply cannot drag, must still be able to set this.
 */
export function LayoutPanel({ onToast }: { onToast: (m: string) => void }) {
  const [blocks, setBlocks] = useState<Block[]>(DEFAULT_LAYOUT);
  const [saved, setSaved] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // The row to put the focus back on after a keyboard move, so arrowing a
  // panel down three places is three presses rather than three presses and
  // three hunts for where it went.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        const r = await fetch("/api/store", { signal: ac.signal });
        if (!r.ok) return;
        const j = await r.json();
        const got = typeof j?.dailyLayout === "string" ? j.dailyLayout : null;
        setSaved(got);
        setBlocks(parseLayout(got));
      } catch {
        /* an aborted load is the next one arriving, not a failure */
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, []);

  useEffect(() => {
    if (!refocus.current) return;
    const el = document.querySelector<HTMLElement>(`[data-arrange="${refocus.current}"]`);
    refocus.current = null;
    el?.focus();
  }, [blocks]);

  const dirty = serializeLayout(blocks) !== serializeLayout(parseLayout(saved));

  const save = useCallback(async () => {
    setBusy(true);
    try {
      const body = isDefaultLayout(blocks) ? null : serializeLayout(blocks);
      const r = await fetch("/api/store", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyLayout: body }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        onToast(j?.error || "Could not save the layout");
        return;
      }
      const j = await r.json();
      const got = typeof j?.dailyLayout === "string" ? j.dailyLayout : null;
      setSaved(got);
      setBlocks(parseLayout(got));
      onToast(got ? "Layout saved" : "Back to the standard layout");
    } finally {
      setBusy(false);
    }
  }, [blocks, onToast]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= blocks.length) return;
    refocus.current = blocks[from].id;
    setBlocks((b) => moveBlock(b, from, to));
  };

  if (loading) return <div className="empty-state">Loading…</div>;

  return (
    <div className="card">
      <div className="card-head">
        <h3>Daily layout</h3>
        <span className="row-value">{saved ? "Arranged" : "Standard"}</span>
      </div>
      <div className="card-body">
        <p className="helper-inline">
          The order the daily panels appear in, for everybody at this store. Drag a row, or put the cursor on one and
          use the up and down arrows. One panel can take the wide column where the screen has room for it — on a phone
          every panel is full width whatever you choose here, so what you are really setting is which comes first.
        </p>

        <div className="arrange">
          {blocks.map((b, i) => (
            <div
              key={b.id}
              data-arrange={b.id}
              tabIndex={0}
              draggable
              className={`arrange-row${dragging === i ? " dragging" : ""}${over === i && dragging !== i ? " over" : ""}`}
              onDragStart={(e) => {
                setDragging(i);
                e.dataTransfer.effectAllowed = "move";
                // Firefox refuses to start a drag without payload.
                e.dataTransfer.setData("text/plain", b.id);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging !== null && dragging !== i) move(dragging, i);
                setDragging(null);
                setOver(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  move(i, i - 1);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  move(i, i + 1);
                }
              }}
            >
              <span className="arrange-grip" aria-hidden>
                ⠿
              </span>
              <span className="arrange-no">{i + 1}</span>
              <span className="arrange-name">
                <strong>{PANEL_LABELS[b.id]}</strong>
                <span>{PANEL_BLURBS[b.id]}</span>
              </span>
              <label className="arrange-wide">
                <input
                  type="checkbox"
                  checked={b.wide}
                  onChange={(e) => setBlocks((x) => setWide(x, b.id, e.target.checked))}
                />
                Wide
              </label>
              <span className="arrange-moves">
                <button type="button" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${PANEL_LABELS[b.id]} up`}>
                  ↑
                </button>
                <button
                  type="button"
                  disabled={i === blocks.length - 1}
                  onClick={() => move(i, i + 1)}
                  aria-label={`Move ${PANEL_LABELS[b.id]} down`}
                >
                  ↓
                </button>
              </span>
            </div>
          ))}
        </div>

        <div className="action-bar">
          <button className="btn btn-primary" disabled={!dirty || busy} onClick={save}>
            {busy ? "Saving…" : dirty ? "Save layout" : "Saved"}
          </button>
          <button
            className="btn btn-ghost"
            disabled={busy || isDefaultLayout(blocks)}
            onClick={() => setBlocks(DEFAULT_LAYOUT)}
          >
            Reset to standard
          </button>
        </div>
        <p className="footer-note">
          Nothing here changes a figure. If an arrangement ever looks wrong, Reset puts the panels back the way the app
          ships and saves that — no panel can be lost by arranging them.
        </p>
      </div>
    </div>
  );
}
