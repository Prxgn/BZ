"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { todayStr } from "../common";
import { ReportModule } from "../ReportModule";
import { MonthlyFuelPanel } from "./FuelPanel";
import { MonthlyLotteryPanel } from "./LotteryPanel";
import { AccountingPanel, DeptPanel, MoneyPanel, type Summary } from "./panels";

type View = "summary" | "money" | "dept" | "fuel" | "lottery" | "accounting";

// Six questions over one month. They are tabs rather than six entries in the
// sidebar because they share a month: pick it once, then look at it from
// whichever side the question comes from.
const VIEWS: { id: View; label: string; blurb: string }[] = [
  { id: "summary", label: "Summary", blurb: "The month in one screen" },
  { id: "money", label: "Money", blurb: "What came in and where it ended up" },
  { id: "dept", label: "Dept", blurb: "What sold, split the way this store splits it" },
  { id: "fuel", label: "Fuel", blurb: "Gallons by grade, and what is in the ground" },
  { id: "lottery", label: "Lottery", blurb: "Sales, pay-outs and the scratch-off count" },
  { id: "accounting", label: "Accounting", blurb: "Bought, spent, and what is left" },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * Every month from a year back up to this one, oldest first.
 *
 * Left to right, like a calendar and like time. The current month sits at the
 * right-hand end, which is where a timeline puts "now" — and where the eye
 * goes last, after the months it is being compared against.
 */
function recentMonths(): string[] {
  const now = new Date();
  const out: string[] = [];
  for (let i = 12; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

function monthLabel(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return `${MONTH_NAMES[(mm || 1) - 1]} ${y || ""}`;
}

/** First and last day of a month, as YYYY-MM-DD. */
function monthRange(m: string): { start: string; end: string } {
  const [y, mm] = m.split("-").map(Number);
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  return { start: `${m}-01`, end: `${m}-${String(last).padStart(2, "0")}` };
}

type HasData = Partial<Record<View | "all", string[]>>;

export function MonthlyModule({ onToast }: { onToast: (m: string) => void }) {
  const [view, setView] = useState<View>("summary");
  const [month, setMonth] = useState(() => todayStr().slice(0, 7));
  const months = useMemo(() => recentMonths(), []);
  const { start, end } = useMemo(() => monthRange(month), [month]);

  /* -------------------------------------------------------
     Which months actually hold anything.

     Thirteen tabs with no indication which of them have figures behind them
     is thirteen guesses. Worse, the strip opened on the current month — so a
     store whose lottery runs to September opened this in October, saw an
     empty grid and reasonably concluded the screen was not reading its data.
  ------------------------------------------------------- */
  const [has, setHas] = useState<HasData | null>(null);
  // Whether the person has chosen a month themselves. A ref rather than
  // state: it is read inside the fetch's callback to decide whether to move
  // them, and reading it must not be a reason to render.
  const picked = useRef(false);

  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/reports/months", { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return;
        setHas(body);
        // Land on the most recent month that has something — but never pull
        // the screen out from under somebody who has already picked one.
        const latest = (body.all as string[] | undefined)?.at(-1);
        if (latest && !picked.current) setMonth(latest);
      })
      .catch(() => {
        /* offline, or aborted — the strip still works, it just cannot mark */
      });
    return () => ac.abort();
  }, []);

  const marked = new Set(has?.[view] ?? has?.all ?? []);
  // The nearest month with figures for this tab, for an empty state to offer.
  const nearest = [...marked].sort().at(-1) ?? null;

  const choose = useCallback((m: string) => {
    setMonth(m);
    picked.current = true;
  }, []);

  // Money, Dept and Accounting are three questions over one set of figures,
  // so they share a fetch. Pulling it three times would be three chances for
  // the same month to answer differently.
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const needsSummary = view === "money" || view === "dept" || view === "accounting";

  // Same guard as every other windowed fetch on this screen: aborted on a
  // change, and the answer applied only if it is still the window being
  // asked about. Monthly moves the month itself on first load, so there is
  // always a moment with two requests in flight.
  useEffect(() => {
    if (!needsSummary) return;
    const ac = new AbortController();
    const asked = `${start}:${end}`;
    fetch(`/api/reports/summary?start=${start}&end=${end}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't build that month");
        setSummary(body);
        setLoadedRange(asked);
      })
      .catch(() => {
        /* aborted, or offline — the screen keeps what it had */
      });
    return () => ac.abort();
  }, [needsSummary, start, end, onToast]);

  const ready = summary && loadedRange === `${start}:${end}`;
  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[0];

  return (
    <>
      {/* The month runs along the top the way a calendar does, because
          picking a month is what a person does first and they should not have
          to open anything to do it. */}
      <div className="month-strip" role="tablist" aria-label="Month">
        {months.map((m) => {
          const [y, mm] = m.split("-");
          return (
            <button
              key={m}
              role="tab"
              aria-selected={m === month}
              className={`${m === month ? "on" : ""}${marked.has(m) ? " has" : ""}`}
              onClick={() => choose(m)}
              title={marked.has(m) ? monthLabel(m) : `${monthLabel(m)} — nothing recorded`}
            >
              <span className="y">{y}</span>
              <span className="m">{MONTH_NAMES[Number(mm) - 1].slice(0, 3).toUpperCase()}</span>
              <span className="dot" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div className="module-toolbar">
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "active" : ""} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <span className="month-blurb">{current.blurb}</span>
      </div>

      {/* A month with nothing in it for this tab says so, and says where to
          look instead — rather than leaving somebody to click along the
          strip until something appears. */}
      {has && !marked.has(month) && nearest && (
        <div className="findings">
          <div className="finding finding-info">
            <div className="finding-title">
              Nothing recorded for {monthLabel(month)} under {current.label}
            </div>
            <div className="finding-detail">
              The months with a dot on them have figures behind them. The most recent is {monthLabel(nearest)}.
            </div>
            <div className="finding-action">
              <button className="btn btn-sm btn-gold" onClick={() => choose(nearest)}>
                Go to {monthLabel(nearest)}
              </button>
            </div>
          </div>
        </div>
      )}

      {view === "summary" && <ReportModule mode="monthly" onToast={onToast} start={start} end={end} />}
      {view === "fuel" && <MonthlyFuelPanel start={start} end={end} onToast={onToast} />}
      {view === "lottery" && <MonthlyLotteryPanel month={month} onToast={onToast} />}
      {needsSummary &&
        (!ready ? (
          <div className="empty-state">Building the month…</div>
        ) : view === "money" ? (
          <MoneyPanel d={summary} />
        ) : view === "dept" ? (
          <DeptPanel d={summary} />
        ) : (
          <AccountingPanel d={summary} />
        ))}
    </>
  );
}
