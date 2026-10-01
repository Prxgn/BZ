"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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

export function MonthlyModule({ onToast }: { onToast: (m: string) => void }) {
  const [view, setView] = useState<View>("summary");
  const [month, setMonth] = useState(() => todayStr().slice(0, 7));
  const months = useMemo(() => recentMonths(), []);
  const { start, end } = useMemo(() => monthRange(month), [month]);

  // Money, Dept and Accounting are three questions over one set of figures,
  // so they share a fetch. Pulling it three times would be three chances for
  // the same month to answer differently.
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const needsSummary = view === "money" || view === "dept" || view === "accounting";

  const load = useCallback(() => {
    const key = `${start}:${end}`;
    fetch(`/api/reports/summary?start=${start}&end=${end}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't build that month");
        setSummary(body);
        setLoadedRange(key);
      })
      .catch(() => onToast("Couldn't build that month"));
  }, [start, end, onToast]);

  useEffect(() => {
    if (!needsSummary) return;
    load();
  }, [needsSummary, load]);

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
              className={m === month ? "on" : ""}
              onClick={() => setMonth(m)}
              title={monthLabel(m)}
            >
              <span className="y">{y}</span>
              <span className="m">{MONTH_NAMES[Number(mm) - 1].slice(0, 3).toUpperCase()}</span>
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
