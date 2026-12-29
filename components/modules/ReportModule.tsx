"use client";

import { useEffect, useState } from "react";
import { StoreInventory } from "./StoreInventory";
import { Tiles, money, todayStr } from "./common";
import { downloadCsv, printReport, reportFilename } from "@/lib/modules/export";

interface Summary {
  totals: {
    insideSales: number;
    fuelSales: number;
    salesTax: number;
    totalSales: number;
    purchaseCost: number;
    purchaseRetail: number;
    expenses: number;
    fuelCost: number;
    fuelGallonsIn: number;
    lotteryInstant: number;
    lotteryOnline: number;
    lotteryCommission: number;
    insideCogs: number;
    insideGrossProfit: number;
    fuelCogs: number;
    fuelGrossProfit: number;
    fuelGallonsSold: number;
    grossProfit: number;
    netProfit: number;
    customerCount: number;
    daysCounted: number;
    rowCount: number;
    costToRetail: number | null;
    fuelCostPerGallon: number | null;
    marginPct: number;
    revenueBase: number;
    basis: { cogsEstimated: boolean; hasPurchaseBasis: boolean; hasFuelBasis: boolean };
  };
  daily: {
    date: string;
    insideSales: number;
    fuelSales: number;
    salesTax: number;
    customerCount: number;
    purchaseCost: number;
    expenses: number;
    lotteryInstant: number;
    lotteryOnline: number;
    source: string;
  }[];
  departments: { name: string; cost: number; retail: number; sales: number }[];
  expensesByAccount: { name: string; amount: number }[];
}

function monthStart(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// Monthly, Report, and Inventory are three questions over one dataset. The
// mode only changes which window is preselected and which cards are shown —
// the numbers all come from the same place so they can't disagree.
export function ReportModule({
  mode,
  onToast,
  start: fixedStart,
  end: fixedEnd,
}: {
  mode: "monthly" | "report" | "inventory";
  onToast: (m: string) => void;
  /** When Monthly drives the window from its own month strip, the dates come
      from there and this screen stops offering its own pair — two date
      pickers on one page is two things that can disagree. */
  start?: string;
  end?: string;
}) {
  const driven = fixedStart !== undefined && fixedEnd !== undefined;
  const [ownStart, setStart] = useState(mode === "report" ? todayStr().slice(0, 8) + "01" : monthStart());
  const [ownEnd, setEnd] = useState(todayStr());
  const start = fixedStart ?? ownStart;
  const end = fixedEnd ?? ownEnd;
  const [data, setData] = useState<Summary | null>(null);
  // Which window the figures on screen belong to. Loading is derived from it
  // rather than held separately, so there is no second piece of state to get
  // out of step with the first.
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const range = `${start}:${end}`;
  const loading = loadedRange !== range;

  /* -------------------------------------------------------
     Two windows in flight at once used to be a coin toss.

     Monthly lands on the newest month that has figures, which means this
     screen mounts asking for one month and is told to show another a moment
     later. Both requests were left running, and whichever answered last won
     — so a month with a full close-out in it displayed "nothing recorded"
     whenever the empty month's answer happened to come back second.

     Aborted on change, and the answer is only applied if it is still the
     window being asked about.
  ------------------------------------------------------- */
  useEffect(() => {
    const ac = new AbortController();
    const asked = `${start}:${end}`;
    fetch(`/api/reports/summary?start=${start}&end=${end}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't build that report");
        setData(body);
        setLoadedRange(asked);
      })
      .catch(() => {
        /* aborted, or offline — the screen keeps what it had */
      });
    return () => ac.abort();
  }, [start, end, onToast]);

  const t = data?.totals;
  // Margin is against total sales, the same base the gross profit is built
  // from. Dividing by inside sales alone while the profit includes fuel and
  // lottery inflates the percentage.
  const marginPct = t && t.revenueBase > 0 ? t.marginPct.toFixed(1) + "%" : "—";
  // Whether this store ran any lottery in the window. Several stores run the
  // lottery and nothing else, and for them this is the entire month.
  const hasLottery = !!t && (t.lotteryInstant !== 0 || t.lotteryOnline !== 0);
  // Whether a profit figure can honestly be shown. Sales with no cost behind
  // them are not profit, they are sales with the cost missing — and a dash
  // says that where a number cannot.
  const insideBasis = !t || t.insideSales === 0 || t.basis.hasPurchaseBasis;
  const fuelBasis = !t || t.fuelSales === 0 || t.basis.hasFuelBasis;
  const profitKnown = insideBasis && fuelBasis;
  const dash = "—";
  const profit = (v: number) => (profitKnown ? money(v) : dash);

  return (
    <>
      <div className="module-toolbar">
        {!driven && (
          <>
            <label className="date-field">
              <span>From</span>
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="date-field">
              <span>To</span>
              <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </>
        )}
        <div className="toolbar-actions no-print">
          <button className="btn btn-ghost btn-sm" onClick={printReport} disabled={!data}>
            Print / PDF
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!data}
            onClick={() => {
              if (!data) return;
              downloadCsv(
                reportFilename(mode === "inventory" ? "inventory" : mode === "monthly" ? "monthly" : "report", start, end),
                [
                  { key: "date", label: "Date" },
                  { key: "insideSales", label: "Inside Sales" },
                  { key: "fuelSales", label: "Fuel Sales" },
                  { key: "salesTax", label: "Sales Tax" },
                  { key: "customerCount", label: "Customers" },
                  { key: "lotteryInstant", label: "Lottery Instant" },
                  { key: "lotteryOnline", label: "Lottery Online" },
                  { key: "purchaseCost", label: "Purchase Cost" },
                  { key: "expenses", label: "Expenses" },
                  { key: "source", label: "Source" },
                ],
                data.daily as unknown as Record<string, unknown>[]
              );
            }}
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="print-only print-head">
        <h1>{mode === "inventory" ? "Inventory" : mode === "monthly" ? "Monthly Summary" : "Report"}</h1>
        <p>
          {start} to {end}
        </p>
      </div>

      {/* Above the figures and outside them: a store that has recorded
          invoices and no close-out yet still has an inventory to look at. */}
      {mode === "inventory" && <StoreInventory start={start} end={end} onToast={onToast} />}

      {loading || !t ? (
        <div className="empty-state">Building report…</div>
      ) : t.rowCount === 0 ? (
        <div className="empty-state">
          <p style={{ fontWeight: 700, marginBottom: 6 }}>Nothing recorded in this range</p>
          <p>Enter a close out under Daily, import a register report under POS, or start a day under Lottery.</p>
        </div>
      ) : (
        <>
          <Tiles
            items={
              mode === "inventory"
                ? [
                    { label: "Purchases at cost", value: money(t.purchaseCost), hero: true, sub: `${t.daysCounted} days` },
                    { label: "Purchases at retail", value: money(t.purchaseRetail) },
                    { label: "Inside sales", value: money(t.insideSales) },
                    { label: "Fuel gallons in", value: t.fuelGallonsIn.toLocaleString() },
                    { label: "Fuel cost", value: money(t.fuelCost) },
                  ]
                : [
                    { label: "Total sales", value: money(t.totalSales), hero: t.totalSales > 0, sub: `${t.daysCounted} days` },
                    {
                      label: "Gross profit",
                      value: profit(t.grossProfit),
                      sub: profitKnown ? `${marginPct} margin` : "no cost basis yet",
                    },
                    { label: "Expenses", value: money(t.expenses) },
                    { label: "Net profit", value: profit(t.netProfit), hero: t.totalSales === 0 && profitKnown },
                    // Face value, kept out of total sales on purpose: the
                    // store never owned that money. Shown because leaving it
                    // out entirely made a lottery-only month look like an
                    // empty one.
                    ...(hasLottery
                      ? [
                          {
                            label: "Lottery sold",
                            value: money(t.lotteryInstant + t.lotteryOnline),
                            sub: `${money(t.lotteryCommission)} commission`,
                          },
                        ]
                      : []),
                    ...(t.customerCount > 0 ? [{ label: "Customers", value: t.customerCount.toLocaleString() }] : []),
                  ]
            }
          />

          {mode !== "inventory" && (
            <>
              {((t.insideSales > 0 && !t.basis.hasPurchaseBasis) || (t.fuelSales > 0 && !t.basis.hasFuelBasis)) && (
                <div className="findings">
                  <div className="finding finding-warning">
                    <div className="finding-title">Profit can&apos;t be worked out for this range</div>
                    <div className="finding-detail">
                      {t.insideSales > 0 && !t.basis.hasPurchaseBasis && "No purchases with a retail value were recorded, so there's no cost basis for inside sales. "}
                      {t.fuelSales > 0 && !t.basis.hasFuelBasis && "No fuel deliveries were recorded, so fuel cost can't be applied to the gallons pumped."}
                    </div>
                    <div className="finding-action">
                      Profit and margin are shown as &mdash; rather than as a figure: sales with no cost behind them are
                      not profit. Enter purchases under Daily, or import vendor invoices, and they fill in.
                    </div>
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-head">
                  <h3>Profit</h3>
                  <span className="row-value">{profit(t.netProfit)}</span>
                </div>
                <div className="card-body tight">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Line</th>
                          <th>Sales</th>
                          <th>Cost of goods</th>
                          <th>Gross profit</th>
                          <th>Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Inside</td>
                          <td>{money(t.insideSales)}</td>
                          <td>{insideBasis ? money(t.insideCogs) : dash}</td>
                          <td>{insideBasis ? money(t.insideGrossProfit) : dash}</td>
                          <td>
                            {insideBasis && t.insideSales > 0
                              ? ((t.insideGrossProfit / t.insideSales) * 100).toFixed(1) + "%"
                              : dash}
                          </td>
                        </tr>
                        <tr>
                          <td>Fuel</td>
                          <td>{money(t.fuelSales)}</td>
                          <td>{fuelBasis ? money(t.fuelCogs) : dash}</td>
                          <td>{fuelBasis ? money(t.fuelGrossProfit) : dash}</td>
                          <td>
                            {fuelBasis && t.fuelSales > 0
                              ? ((t.fuelGrossProfit / t.fuelSales) * 100).toFixed(1) + "%"
                              : dash}
                          </td>
                        </tr>
                        <tr>
                          {/* Ticket sales are not the store's revenue, so they
                              stay out of a column that foots to total sales —
                              with them in it, the column did not add up to its
                              own total. The volume is named in the label. */}
                          <td>
                            Lottery commission
                            {hasLottery && (
                              <span className="hint">on {money(t.lotteryInstant + t.lotteryOnline)} sold</span>
                            )}
                          </td>
                          <td>—</td>
                          <td>—</td>
                          <td>{money(t.lotteryCommission)}</td>
                          <td>—</td>
                        </tr>
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>
                            Gross profit
                            {hasLottery && <span className="hint">margin is on sales plus commission</span>}
                          </td>
                          <td>{money(t.totalSales)}</td>
                          <td>{profitKnown ? money(t.insideCogs + t.fuelCogs) : dash}</td>
                          <td>{profit(t.grossProfit)}</td>
                          <td>{profitKnown ? marginPct : dash}</td>
                        </tr>
                        <tr>
                          <td>Less expenses</td>
                          <td />
                          <td />
                          <td>({money(t.expenses)})</td>
                          <td />
                        </tr>
                        <tr>
                          <td>Net profit</td>
                          <td />
                          <td />
                          <td>{profit(t.netProfit)}</td>
                          {/* Against the same base as the gross margin above,
                              or the two percentages in one table would be
                              computed off different denominators. */}
                          <td>
                            {profitKnown && t.revenueBase > 0
                              ? ((t.netProfit / t.revenueBase) * 100).toFixed(1) + "%"
                              : dash}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {t.totalSales > 0 && profitKnown && (
                  <p className="helper-inline">
                    Cost of goods is estimated, not counted. Inside cost uses the cost-to-retail ratio of what you
                    bought
                    {t.costToRetail !== null ? ` (${(t.costToRetail * 100).toFixed(1)}%)` : ""}; fuel cost uses
                    {t.fuelCostPerGallon !== null ? ` $${t.fuelCostPerGallon.toFixed(3)}/gal delivered` : " delivered cost"} applied
                    to {t.fuelGallonsSold.toLocaleString()} gallons pumped. Purchases in the period were{" "}
                    {money(t.purchaseCost)} — that is what you bought, not what you sold.
                  </p>
                  )}
                </div>
              </div>
            </>
          )}

          {/* The chart plots inside and fuel. A lottery-only store has neither,
              and an empty frame captioned "best day $0.00" reads like a fault
              in the report rather than a store that sells no groceries. */}
          {mode !== "inventory" && data.daily.length > 1 && t.totalSales > 0 && <SalesChart daily={data.daily} />}

          <div className="pos-grid">
            <div className="card">
              <div className="card-head">
                <h3>By day</h3>
                <span className="row-value">{money(t.totalSales)}</span>
              </div>
              <div className="card-body tight">
                <div className="table-scroll">
                  <table className="data-table grid-table">
                    <thead>
                      {/* Read across, the day splits in two: what the store
                          sold and what it laid out. Banding the columns says
                          so without a word of explanation. */}
                      <tr className="group-row">
                        <th />
                        <th colSpan={hasLottery ? 3 : 2}>Sold</th>
                        <th colSpan={2}>Laid out</th>
                      </tr>
                      <tr>
                        <th>Date</th>
                        <th>Inside</th>
                        <th>Fuel</th>
                        {hasLottery && <th>Lottery</th>}
                        <th>Purchases</th>
                        <th>Expenses</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.daily.map((d) => (
                        <tr key={d.date}>
                          <td>
                            {d.date.slice(5)}
                            {d.source === "register" && <span className="status-tag"> reg</span>}
                          </td>
                          <td>{money(d.insideSales)}</td>
                          <td>{money(d.fuelSales)}</td>
                          {hasLottery && <td>{money(d.lotteryInstant + d.lotteryOnline)}</td>}
                          <td>{money(d.purchaseCost)}</td>
                          <td>{money(d.expenses)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td>{money(t.insideSales)}</td>
                        <td>{money(t.fuelSales)}</td>
                        {hasLottery && <td>{money(t.lotteryInstant + t.lotteryOnline)}</td>}
                        <td>{money(t.purchaseCost)}</td>
                        <td>{money(t.expenses)}</td>
                      </tr>
                      {/* Divided by the days the report actually has, not by
                          the length of the window: a range that runs past
                          today would quietly scale every average down. */}
                      {data.daily.length > 1 && (
                        <tr className="avg">
                          <td>Average</td>
                          <td>{money(t.insideSales / data.daily.length)}</td>
                          <td>{money(t.fuelSales / data.daily.length)}</td>
                          {hasLottery && (
                            <td>{money((t.lotteryInstant + t.lotteryOnline) / data.daily.length)}</td>
                          )}
                          <td>{money(t.purchaseCost / data.daily.length)}</td>
                          <td>{money(t.expenses / data.daily.length)}</td>
                        </tr>
                      )}
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>

            {data.departments.length > 0 && (
              <div className="card">
                <div className="card-head">
                  <h3>By department</h3>
                </div>
                <div className="card-body tight">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Department</th>
                          <th>Cost</th>
                          <th>Retail</th>
                          <th>Sales</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.departments.map((d) => (
                          <tr key={d.name}>
                            <td>{d.name}</td>
                            <td>{money(d.cost)}</td>
                            <td>{money(d.retail)}</td>
                            <td>{d.sales ? money(d.sales) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {data.expensesByAccount.length > 0 && mode !== "inventory" && (
              <div className="card">
                <div className="card-head">
                  <h3>Expenses by account</h3>
                  <span className="row-value">{money(t.expenses)}</span>
                </div>
                <div className="card-body tight">
                  <ul className="row-list">
                    {data.expensesByAccount.map((e) => (
                      <li key={e.name} className="row-item">
                        <div className="row-top">
                          <span className="row-game">
                            <span className="gname">{e.name}</span>
                          </span>
                          <span className="row-value">{money(e.amount)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {hasLottery && (
              <div className="card">
                <div className="card-head">
                  <h3>Lottery</h3>
                  <span className="row-value">{money(t.lotteryCommission)}</span>
                </div>
                <div className="card-body">
                  <div className="field-row readonly">
                    <label>Instant, net of prizes paid</label>
                    <input readOnly value={money(t.lotteryInstant)} />
                  </div>
                  <div className="field-row readonly">
                    <label>Online, net of prizes paid</label>
                    <input readOnly value={money(t.lotteryOnline)} />
                  </div>
                  <div className="field-row readonly">
                    <label>Commission earned</label>
                    <input readOnly value={money(t.lotteryCommission)} />
                  </div>
                  <p className="helper-inline">
                    Instant comes from the same book readings the Lottery module uses and nets off the same prize
                    payouts the weekly settlement does, so the two always agree. Only the commission is the store&apos;s
                    — ticket sales pass through, which is why they aren&apos;t in total sales above.
                  </p>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   The shape of the month, as a chart.
--------------------------------------------------------- */
// Drawn as inline SVG rather than pulled from a chart library: it's one bar
// series over at most ~31 points, and a charting dependency would cost more
// in bundle size than the whole module. It also prints properly, which most
// canvas-based charts don't.
function SalesChart({ daily }: { daily: Summary["daily"] }) {
  const rows = daily.map((d) => ({
    date: d.date,
    inside: d.insideSales,
    fuel: d.fuelSales,
    total: d.insideSales + d.fuelSales,
  }));

  const peak = Math.max(...rows.map((r) => r.total), 1);
  const hasFuel = rows.some((r) => r.fuel > 0);

  const W = 100;
  const H = 34;
  const gap = rows.length > 20 ? 0.18 : 0.3;
  const slot = W / rows.length;
  const barW = Math.max(slot - gap * 2, 0.6);

  const best = rows.reduce((a, b) => (b.total > a.total ? b : a), rows[0]);
  const average = rows.reduce((s, r) => s + r.total, 0) / rows.length;

  return (
    <div className="card chart-card">
      <div className="card-head">
        <h3>Sales by day</h3>
        <span className="row-value">{money(average)} avg</span>
      </div>
      <div className="card-body">
        <div className="chart-legend">
          <span>
            <i className="swatch swatch-inside" /> Inside
          </span>
          {hasFuel && (
            <span>
              <i className="swatch swatch-fuel" /> Fuel
            </span>
          )}
          <span className="chart-peak">
            Best day {best.date.slice(5)} · {money(best.total)}
          </span>
        </div>

        <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
             aria-label={`Sales by day. Best day ${best.date}, ${money(best.total)}.`}>
          {/* Quarter gridlines give the eye something to measure against. */}
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={H - H * f} y2={H - H * f} className="chart-grid" />
          ))}
          {rows.map((r, i) => {
            const x = i * slot + gap;
            const insideH = (r.inside / peak) * H;
            const fuelH = (r.fuel / peak) * H;
            return (
              <g key={r.date}>
                {/* Fuel stacks on inside so the bar height is the day's total. */}
                <rect className="bar-inside" x={x} y={H - insideH} width={barW} height={insideH} />
                {fuelH > 0 && (
                  <rect className="bar-fuel" x={x} y={H - insideH - fuelH} width={barW} height={fuelH} />
                )}
              </g>
            );
          })}
        </svg>

        <div className="chart-axis" style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}>
          {rows.map((r) => (
            <span key={r.date} title={`${r.date}: ${money(r.total)}`}>
              {r.date.slice(8)}
            </span>
          ))}
        </div>
        <p className="helper-inline">
          Bars are the day&apos;s total sales{hasFuel ? ", inside and fuel stacked" : ""}. Tallest is {money(peak)}.
        </p>
      </div>
    </div>
  );
}
