"use client";

import { useId, useState, type ReactNode } from "react";

/* ---------------------------------------------------------
   A graph you can open and close.

   The table stays the thing on screen. A grid of figures is what gets
   checked against a paper report, read down a column and argued about — a
   chart cannot be audited. So the chart is a drawer underneath it: shut by
   default, one click to look at the shape of the month, one click to put it
   away again. Nothing moves when it opens except what is below it.

   Which one a person left open is remembered per screen, in their own
   browser, because somebody who wants the picture usually wants it every
   time and somebody who doesn't never wants to see it.
--------------------------------------------------------- */
export function GraphPanel({
  title,
  storageKey,
  summary,
  children,
}: {
  title: string;
  /** Remembered per screen. Omit for a panel that should always start shut. */
  storageKey?: string;
  /** A line of context shown on the closed bar, so the panel earns its row
      even when nobody opens it. */
  summary?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => {
    if (!storageKey || typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(`tl.graph.${storageKey}`) === "open";
    } catch {
      // Private browsing, or site data turned off. A graph that will not
      // remember is still a graph that works.
      return false;
    }
  });

  function toggle() {
    const next = !open;
    setOpen(next);
    if (!storageKey) return;
    try {
      window.localStorage.setItem(`tl.graph.${storageKey}`, next ? "open" : "shut");
    } catch {
      /* nothing to do, and nothing worth saying about it */
    }
  }

  return (
    <div className={`gp${open ? " open" : ""}`}>
      <button className="gp-bar" onClick={toggle} aria-expanded={open}>
        <span className="gp-chev" aria-hidden="true" />
        <span className="gp-title">{title}</span>
        {summary && <span className="gp-summary">{summary}</span>}
        <span className="gp-action">{open ? "Hide" : "Show"}</span>
      </button>
      {open && <div className="gp-body">{children}</div>}
    </div>
  );
}

/* ---------------------------------------------------------
   Bars over days.
--------------------------------------------------------- */

export interface Series {
  label: string;
  /** One value per row, in the same order as `labels`. */
  values: number[];
  /** A CSS colour, usually a token. */
  colour: string;
}

/**
 * A stacked day series, drawn as inline SVG.
 *
 * Not a charting library: this is one bar set over at most thirty-one points,
 * and a dependency for it would cost more in bundle size than the whole
 * module. Inline SVG also prints, which most canvas charts do not, and the
 * bars take their colour from the same tokens as everything else so the night
 * theme needs no second implementation.
 */
export function DayBars({
  labels,
  series,
  format,
  height = 150,
}: {
  labels: string[];
  series: Series[];
  format: (n: number) => string;
  height?: number;
}) {
  const uid = useId();
  const rows = labels.length;
  const totals = labels.map((_, i) => series.reduce((t, s) => t + Math.max(0, s.values[i] || 0), 0));
  const peak = Math.max(...totals, 1);
  const average = totals.reduce((a, b) => a + b, 0) / Math.max(rows, 1);

  if (rows === 0) return <p className="footer-note">Nothing to draw yet.</p>;

  const W = 100;
  const H = 36;
  const slot = W / rows;
  const gap = rows > 20 ? 0.16 : 0.28;
  // Capped and centred in its slot. A month with two days in it would
  // otherwise draw two bars half the screen wide each, which reads as a
  // chart of something enormous rather than a sparse month.
  const barW = Math.max(Math.min(slot - gap * 2, W * 0.07), 0.5);
  const offset = (slot - barW) / 2;
  const best = totals.indexOf(Math.max(...totals));

  return (
    <div className="gp-chart">
      <div className="gp-legend">
        {series.map((s) => (
          <span key={s.label}>
            <i className="gp-swatch" style={{ background: s.colour }} />
            {s.label}
          </span>
        ))}
        <span className="gp-peak">
          Best {labels[best]} · {format(totals[best])}
        </span>
        <span className="gp-peak">Average {format(average)}</span>
      </div>

      <svg
        className="gp-svg"
        style={{ height }}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${series.map((s) => s.label).join(" and ")} by day. Best ${labels[best]}, ${format(totals[best])}.`}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1="0" x2={W} y1={H - H * f} y2={H - H * f} className="gp-grid" />
        ))}
        {/* The average, so a reader can see which days beat it without
            measuring anything. */}
        <line
          x1="0"
          x2={W}
          y1={H - (average / peak) * H}
          y2={H - (average / peak) * H}
          className="gp-avg"
        />
        {labels.map((label, i) => {
          let y = H;
          return (
            <g key={`${uid}-${label}-${i}`}>
              <title>{`${label}: ${format(totals[i])}`}</title>
              {series.map((s) => {
                const v = Math.max(0, s.values[i] || 0);
                const h = (v / peak) * H;
                y -= h;
                return h > 0 ? (
                  <rect key={s.label} x={i * slot + offset} y={y} width={barW} height={h} fill={s.colour} />
                ) : null;
              })}
            </g>
          );
        })}
      </svg>

      <div className="gp-axis" style={{ gridTemplateColumns: `repeat(${rows}, 1fr)` }}>
        {labels.map((l, i) => (
          <span key={`${l}-${i}`} title={`${l}: ${format(totals[i])}`}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   How much is left in the tank.
--------------------------------------------------------- */

/**
 * A level, drawn as a level.
 *
 * A percentage in a table is a number to read; a tank you can see is a glance.
 * The colour changes at a quarter full because that is the point at which
 * somebody has to do something about it, not because low numbers should look
 * alarming — above it the gauge stays quiet.
 */
export function TankGauge({
  label,
  sub,
  gallons,
  capacity,
  pct,
}: {
  label: string;
  sub?: string;
  gallons: number | null;
  capacity: number;
  pct: number | null;
}) {
  const known = pct !== null && gallons !== null;
  const raw = known ? pct : 0;
  const level = Math.max(0, Math.min(100, raw));
  // More in the tank than the tank holds. Clamping it to a tidy 100% hides a
  // real fault — a wrong capacity, a stick read against the wrong tank, or a
  // delivery booked to the wrong grade — and a gauge that quietly rounds a
  // problem away is worse than one that shows nothing.
  const state = !known ? "unknown" : raw > 100.5 ? "over" : level < 15 ? "empty" : level < 25 ? "low" : "ok";

  return (
    <div className={`tank tank-${state}`}>
      <div className="tank-head">
        <span className="tank-label">{label}</span>
        <span className="tank-pct">{known ? `${Math.round(raw)}%` : "—"}</span>
      </div>
      <div
        className="tank-tube"
        role="meter"
        aria-valuenow={known ? Math.round(level) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} tank level`}
      >
        <div className="tank-fill" style={{ height: `${level}%` }} />
        {/* A quarter full, marked. Reading a gauge against a line is faster
            than reading it against a number. */}
        <div className="tank-mark" />
      </div>
      <div className="tank-foot">
        {known ? (
          <>
            <strong>{Math.round(gallons).toLocaleString()}</strong> of {Math.round(capacity).toLocaleString()} gal
          </>
        ) : capacity > 0 ? (
          "Not stuck yet"
        ) : (
          "No capacity set"
        )}
      </div>
      {state === "over" && (
        <div className="tank-warn">
          Over capacity — check the tank size, the stick, or which grade a delivery was booked to.
        </div>
      )}
      {sub && <div className="tank-sub">{sub}</div>}
    </div>
  );
}
