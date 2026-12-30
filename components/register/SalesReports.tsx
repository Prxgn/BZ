"use client";

import { useEffect, useState } from "react";
import { todayStr } from "@/lib/lottery/logic";
import { fmt } from "@/lib/register/cart";
import { MAX_REPORT_DAYS, addDay, acrossYears, compareReports, daysIn, previousRange, rangeProblem, yearBefore, type SalesReport } from "@/lib/register/reportShape";
import { DayBars } from "../modules/charts";

// What the register sold, for an owner.
//
// A range of days, and then the questions an owner asks of a till: how
// much, compared with before; which days and which hours; what sold; who
// rang it, and who voided, returned and gave away the most. Read from the
// sales already on file — nothing here is typed and nothing here changes
// anything.
//
// It takes over the whole register screen rather than sitting in a dialog,
// because a table of fifty items and a row of twenty-four hours do not fit
// in one; and it is reachable before a shift is started, because an owner
// reading last week's sales at home has no drawer to count.

type Preset = "today" | "yesterday" | "week" | "month" | "lastmonth" | "custom";

const PRESETS: [Preset, string][] = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["week", "Last 7 days"],
  ["month", "This month"],
  ["lastmonth", "Last month"],
];

/** The days a preset means, counted from today. */
function rangeOf(p: Preset, today: string): { from: string; to: string } {
  const first = `${today.slice(0, 8)}01`;
  if (p === "yesterday") return { from: addDay(today, -1), to: addDay(today, -1) };
  if (p === "week") return { from: addDay(today, -6), to: today };
  if (p === "month") return { from: first, to: today };
  if (p === "lastmonth") {
    const end = addDay(first, -1);
    return { from: `${end.slice(0, 8)}01`, to: end };
  }
  return { from: today, to: today };
}

const shortDay = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const hourLabel = (h: number) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);
const dollars = (n: number) => fmt(Math.round(n));

/** What a report can be put beside. "other" is the same number of days
    starting on a day the owner picks. */
type Against = "off" | "before" | "year" | "other";
const AGAINST: [Against, string][] = [
  ["off", "Nothing"],
  ["before", "The days before"],
  ["year", "A year ago"],
  ["other", "Other days"],
];

/** One report for a range of days, or why not. */
async function fetchReport(from: string, to: string): Promise<{ report: SalesReport | null; error: string | null }> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const res = await fetch(`/api/register/report?from=${from}&to=${to}&tz=${encodeURIComponent(tz)}`).catch(() => null);
  const body = res ? ((await res.json().catch(() => null)) as { report?: SalesReport; error?: string } | null) : null;
  if (!res || !res.ok || !body?.report) return { report: null, error: body?.error ?? (res ? "That report didn't open." : "No connection.") };
  return { report: body.report, error: null };
}

export function SalesReports({ storeName, onClose }: { storeName: string; onClose: () => void }) {
  const today = todayStr();
  const [preset, setPreset] = useState<Preset>("today");
  const [range, setRange] = useState(() => rangeOf("today", today));
  const [report, setReport] = useState<SalesReport | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [rank, setRank] = useState<"cents" | "qty">("cents");
  const problem = rangeProblem(range.from, range.to);
  const [against, setAgainst] = useState<Against>("off");
  const [otherFrom, setOtherFrom] = useState("");
  const [other, setOther] = useState<SalesReport | null>(null);
  const [otherWhy, setOtherWhy] = useState<string | null>(null);
  /* The days being compared with: always as many as the report's own, so
     a percentage is days against the same count of days. */
  const span = problem ? 0 : daysIn(range.from, range.to);
  const versus =
    problem || against === "off"
      ? null
      : against === "before"
        ? previousRange(range.from, range.to)
        : against === "year"
          ? yearBefore(range.from, range.to)
          : rangeProblem(otherFrom, otherFrom)
            ? null
            : { from: otherFrom, to: addDay(otherFrom, span - 1) };

  /* One request per range. An answer to a range that has since been
     changed is dropped — on a slow line "Last month" can arrive after
     "Today" was tapped, and would be shown under the wrong heading. */
  useEffect(() => {
    if (problem) return;
    let stale = false;
    void (async () => {
      const got = await fetchReport(range.from, range.to);
      if (stale) return;
      setWhy(got.error);
      setReport(got.report);
    })();
    return () => {
      stale = true;
    };
  }, [range.from, range.to, problem]);

  /* The second report, only when one is asked for: it is the same
     questions over again, and most looks at today's sales want no
     comparison. Dropped the same way if the days change under it. */
  const vFrom = versus?.from ?? "";
  const vTo = versus?.to ?? "";
  useEffect(() => {
    if (!vFrom || !vTo) return;
    let stale = false;
    void (async () => {
      const got = await fetchReport(vFrom, vTo);
      if (stale) return;
      setOtherWhy(got.error);
      setOther(got.report);
    })();
    return () => {
      stale = true;
    };
  }, [vFrom, vTo]);

  const pick = (p: Preset) => {
    setPreset(p);
    setRange(rangeOf(p, today));
  };
  // The report on screen belongs to the range asked for, or it is not shown.
  const r = report && report.from === range.from && report.to === range.to && !problem ? report : null;
  const t = r?.totals;
  // And the one beside it belongs to the days it is said to be for.
  const o = other && versus && other.from === versus.from && other.to === versus.to ? other : null;
  const compared = r && o ? compareReports(r, o) : null;
  // The year is said only when the two sides are not in the same one.
  const span2 = (from: string, to: string, year = false) => {
    const day = (d: string) => (year ? `${longDay(d)}, ${d.slice(0, 4)}` : longDay(d));
    return from === to ? day(from) : `${day(from)} – ${day(to)}`;
  };
  const figure = (n: number, money: boolean) => (money ? fmt(n) : String(Math.round(n * 100) / 100));
  const change = (p: number | null) => (p === null ? "—" : `${p >= 0 ? "+" : "−"}${Math.abs(p)}%`);
  const items = r ? [...r.items].sort((a, b) => (rank === "cents" ? b.cents - a.cents : b.qty - a.qty) || a.description.localeCompare(b.description)).slice(0, 25) : [];
  const busiest = r ? r.byHour.reduce((best, h) => (h.cents > best.cents ? h : best), r.byHour[0]) : null;
  // Only the hours the store was actually ringing, with one either side.
  const open = r ? r.byHour.filter((h) => h.sales > 0).map((h) => h.hour) : [];
  const hours = r && open.length ? r.byHour.slice(Math.max(0, Math.min(...open) - 1), Math.min(24, Math.max(...open) + 2)) : [];
  const taken = r ? r.tenders.cash + r.tenders.card + r.tenders.ebt + r.tenders.check + r.tenders.account + r.tenders.gift + (r.tenders.points ?? 0) : 0;

  return (
    <div className="reg reg-rep" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Sales</span>
        <button className="reg-link" onClick={() => window.print()} disabled={!r}>
          Print
        </button>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>

      <div className="reg-repbody">
        <div className="reg-tabs reg-repranges">
          {PRESETS.map(([p, label]) => (
            <button key={p} className={`reg-tab${preset === p ? " on" : ""}`} onClick={() => pick(p)}>
              {label}
            </button>
          ))}
        </div>
        <div className="reg-jfind">
          <label>
            <span>From</span>
            <input className="reg-text" type="date" aria-label="From" value={range.from} max={today} onChange={(e) => (setPreset("custom"), setRange({ ...range, from: e.target.value }))} />
          </label>
          <label>
            <span>To</span>
            <input className="reg-text" type="date" aria-label="To" value={range.to} max={today} onChange={(e) => (setPreset("custom"), setRange({ ...range, to: e.target.value }))} />
          </label>
        </div>

        {problem ? (
          <p className="reg-bad">{problem}</p>
        ) : why ? (
          <p className="reg-bad">{why}</p>
        ) : !r || !t ? (
          <p className="reg-fine">Adding it up…</p>
        ) : t.sales === 0 && t.voids === 0 && t.noSales === 0 ? (
          <p className="reg-empty">Nothing was rung on the register {r.days === 1 ? `on ${longDay(r.from)}` : `from ${longDay(r.from)} to ${longDay(r.to)}`}.</p>
        ) : (
          <>
            <h3 className="reg-rephead">
              {r.days === 1 ? longDay(r.from) : `${longDay(r.from)} – ${longDay(r.to)} · ${r.days} days`}
            </h3>
            <div className="reg-daybar reg-reptiles">
              <span className="big">
                <em>{r.inclusive ? "Sales" : "Sales before tax"}</em>
                <b>{fmt(t.salesCents)}</b>
                <i className={r.previous.changePct === null ? "" : r.previous.changePct >= 0 ? "up" : "down"}>
                  {r.previous.changePct === null
                    ? `Nothing rung in the ${r.days === 1 ? "day" : `${r.days} days`} before to compare with`
                    : `${r.previous.changePct >= 0 ? "Up" : "Down"} ${Math.abs(r.previous.changePct)}% on the ${r.days === 1 ? "day" : `${r.days} days`} before (${fmt(r.previous.salesCents)})`}
                </i>
              </span>
              {(
                [
                  ["Customers", String(t.sales)],
                  ["Average sale", fmt(t.averageCents)],
                  ["Items sold", String(Math.round(t.units * 100) / 100)],
                  [r.inclusive ? "Tax (in the prices)" : "Tax", fmt(t.taxCents)],
                  ["Deals", fmt(t.dealCents)],
                  ["Discounts", fmt(t.discountCents)],
                  ["Returns", `${t.refunds} · ${fmt(t.refundCents)}`],
                  ["Voids", `${t.voids} · ${fmt(t.voidCents)}`],
                  ["No sales", String(t.noSales)],
                ] as const
              ).map(([k, v]) => (
                <span key={k}>
                  <em>{k}</em>
                  <b>{v}</b>
                </span>
              ))}
            </div>

            <section className={`reg-repcard reg-repvs${compared ? "" : " off"}`}>
              <h3>Compare with</h3>
              <div className="reg-tabs reg-repranges">
                {AGAINST.map(([a, label]) => (
                  <button key={a} className={`reg-tab${against === a ? " on" : ""}`} onClick={() => setAgainst(a)}>
                    {label}
                  </button>
                ))}
              </div>
              {against === "other" && (
                <label className="reg-repvsday">
                  <span>{r.days === 1 ? "Which day" : `${r.days} days starting`}</span>
                  <input className="reg-text" type="date" aria-label="Compare with the days starting" value={otherFrom} max={today} onChange={(e) => setOtherFrom(e.target.value)} />
                </label>
              )}
              {against !== "off" &&
                (!versus ? (
                  <p className="reg-fine">Pick the day to compare with.</p>
                ) : otherWhy && !o ? (
                  <p className="reg-bad">{otherWhy}</p>
                ) : !compared ? (
                  <p className="reg-fine">Adding it up…</p>
                ) : (
                  <>
                    <p className="reg-fine">
                      {span2(r.from, r.to, acrossYears(r, versus))} against {span2(versus.from, versus.to, acrossYears(r, versus))}.
                    </p>
                    <div className="reg-repscroll">
                      <table className="reg-table reg-reptable reg-repwho">
                        <thead>
                          <tr>
                            <th />
                            <th>These days</th>
                            <th>Those days</th>
                            <th>Change</th>
                          </tr>
                        </thead>
                        <tbody>
                          {compared.totals.map((c) => (
                            <tr key={c.label}>
                              <td>{c.label}</td>
                              <td>{figure(c.now, c.money)}</td>
                              <td>{figure(c.then, c.money)}</td>
                              <td>{change(c.changePct)}</td>
                            </tr>
                          ))}
                          {compared.departments.length > 0 && (
                            <tr className="sum">
                              <td>By department</td>
                              <td />
                              <td />
                              <td />
                            </tr>
                          )}
                          {compared.departments.map((c) => (
                            <tr key={`d:${c.label}`}>
                              <td>{c.label}</td>
                              <td>{figure(c.now, c.money)}</td>
                              <td>{figure(c.then, c.money)}</td>
                              <td>{change(c.changePct)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ))}
            </section>

            {r.days > 1 && (
              <section className="reg-repcard">
                <h3>By day</h3>
                <DayBars labels={r.byDay.map((d) => shortDay(d.date))} series={[{ label: "Sales", values: r.byDay.map((d) => d.cents), colour: "var(--r-bar)" }]} format={dollars} />
              </section>
            )}

            {hours.length > 0 && busiest && (
              <section className="reg-repcard">
                <h3>By hour</h3>
                <DayBars labels={hours.map((h) => hourLabel(h.hour))} series={[{ label: "Sales", values: hours.map((h) => h.cents), colour: "var(--r-bar)" }]} format={dollars} />
                <p className="reg-fine">
                  Busiest hour: {hourLabel(busiest.hour)}–{hourLabel((busiest.hour + 1) % 24)}, {fmt(busiest.cents)} over {busiest.sales} sale{busiest.sales === 1 ? "" : "s"}.
                </p>
              </section>
            )}

            <div className="reg-repcols">
              <section className="reg-repcard">
                <h3>
                  Top sellers
                  <span className="reg-reprank">
                    <button className={`reg-tab${rank === "cents" ? " on" : ""}`} onClick={() => setRank("cents")}>
                      By money
                    </button>
                    <button className={`reg-tab${rank === "qty" ? " on" : ""}`} onClick={() => setRank("qty")}>
                      By how many
                    </button>
                  </span>
                </h3>
                <table className="reg-table reg-reptable">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Item</th>
                      <th>Sold</th>
                      <th>Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i, n) => (
                      <tr key={i.key}>
                        <td>{n + 1}</td>
                        <td>
                          {i.description}
                          {i.byDepartment && <em> · rung by department</em>}
                        </td>
                        <td>{Math.round(i.qty * 100) / 100}</td>
                        <td>{fmt(i.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <div className="reg-repstack">
                <section className="reg-repcard">
                  <h3>Departments</h3>
                  <table className="reg-table reg-reptable">
                    <tbody>
                      {r.departments.map((d) => (
                        <tr key={`${d.code}-${d.name}`}>
                          <td>
                            {d.code ? `${d.code} · ` : ""}
                            {d.name}
                          </td>
                          <td>{t.salesCents > 0 && d.cents > 0 ? `${Math.round((d.cents / t.salesCents) * 100)}%` : ""}</td>
                          <td>{fmt(d.cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                <section className="reg-repcard">
                  <h3>How it was paid</h3>
                  <table className="reg-table reg-reptable">
                    <tbody>
                      {(
                        [
                          ["Cash", r.tenders.cash],
                          ["Card", r.tenders.card],
                          ["EBT", r.tenders.ebt],
                          ["Check", r.tenders.check],
                          ["On account", r.tenders.account],
                          ["Gift card", r.tenders.gift],
                          ["Loyalty points", r.tenders.points ?? 0],
                        ] as const
                      ).map(([k, v]) => (
                        <tr key={k}>
                          <td>{k}</td>
                          <td>{taken > 0 && v > 0 ? `${Math.round((v / taken) * 100)}%` : ""}</td>
                          <td>{fmt(v)}</td>
                        </tr>
                      ))}
                      <tr className="sum">
                        <td>Taken in, tax and all</td>
                        <td />
                        <td>{fmt(taken)}</td>
                      </tr>
                    </tbody>
                  </table>
                  {(t.dropCents > 0 || t.payOutCents > 0 || t.payInCents > 0) && (
                    <p className="reg-fine">
                      Drawer: {fmt(t.dropCents)} dropped to the safe, {fmt(t.payOutCents)} paid out, {fmt(t.payInCents)} paid in.
                    </p>
                  )}
                </section>
              </div>
            </div>

            {/* Only in a store that rang something on a level in these days. */}
            {r.levels.length > 0 && (
              <section className="reg-repcard reg-replevels">
                <h3>Price levels</h3>
                <p className="reg-fine">Sales rung at a second price. “Under shelf” is what the level took off the regular prices.</p>
                <div className="reg-repscroll">
                  <table className="reg-table reg-reptable reg-repwho">
                    <thead>
                      <tr>
                        <th>Level</th>
                        <th>Sales</th>
                        <th>Came to</th>
                        <th>Under shelf</th>
                        <th>Rung by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.levels.map((l) => (
                        <tr key={l.name}>
                          <td>{l.name}</td>
                          <td>{l.sales}</td>
                          <td>{fmt(l.cents)}</td>
                          <td>{fmt(l.underCents)}</td>
                          <td>{l.cashiers.map((c) => `${c.cashier} ${c.sales}× (${fmt(c.underCents)})`).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="reg-repcard">
              <h3>By cashier</h3>
              <div className="reg-repscroll">
                <table className="reg-table reg-reptable reg-repwho">
                  <thead>
                    <tr>
                      <th>Cashier</th>
                      <th>Sales</th>
                      <th>Rang</th>
                      <th>Discounts</th>
                      <th>Returns</th>
                      <th>Voids</th>
                      <th>No sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.cashiers.map((c) => (
                      <tr key={c.cashier}>
                        <td>{c.cashier}</td>
                        <td>{c.sales}</td>
                        <td>{fmt(c.salesCents)}</td>
                        <td>{fmt(c.discountCents)}</td>
                        <td>{c.refunds ? `${c.refunds} · ${fmt(c.refundCents)}` : "—"}</td>
                        <td>{c.voids ? `${c.voids} · ${fmt(c.voidCents)}` : "—"}</td>
                        <td>{c.noSales || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="reg-fine">Returns, voids and no-sales are where a drawer goes missing. A cashier well above the others on any of them is worth a look at their receipts.</p>
            </section>

            <p className="reg-fine">
              Sales are what was rung{r.inclusive ? "" : " before tax"}, after deals, discounts and returns. Voided sales are counted and left out of every money figure. A report covers up to {MAX_REPORT_DAYS} days
              {daysIn(r.from, r.to) > 31 ? "; the chart is easier to read a month at a time" : ""}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
