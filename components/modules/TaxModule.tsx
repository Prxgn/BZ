"use client";

import { useCallback, useEffect, useState } from "react";
import { Tiles, money, todayStr } from "./common";
import { downloadCsv, printReport, reportFilename } from "@/lib/modules/export";
import { STATE_TAX, TAX_CLASSES } from "@/lib/tax/rates";

interface Summary {
  configured: boolean;
  rates: { stateCode: string; stateName: string | null; standard: number; food: number; note: string | null };
  totals: {
    grossSales: number;
    taxableBase: number;
    standardBase: number;
    foodBase: number;
    exemptSales: number;
    fuelSales: number;
    taxDue: number;
    taxCollected: number;
    variance: number;
    daysCounted: number;
    manualDays: number;
    sheetUnmeasured: number;
  };
  departments: { name: string; taxClass: string; base: number; tax: number; mapped: boolean }[];
  days: { date: string; basis: string; taxableBase: number; taxDue: number; taxCollected: number; variance: number }[];
  unmapped: string[];
  unclassed: string[];
}

interface Settings {
  settings: {
    taxState: string;
    stateRateOverride: number | null;
    localRate: number;
    localFoodRate: number | null;
    taxIncludedInSales: boolean;
  };
  rates: {
    stateName: string | null;
    stateRate: number;
    groceryStateRate: number;
    standard: number;
    food: number;
    note: string | null;
    usingDefaults: boolean;
  };
}

function monthStart(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

const pct = (n: number) => `${n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;

export function TaxModule({ onToast }: { onToast: (m: string) => void }) {
  const [tab, setTab] = useState<"liability" | "settings">("liability");

  return (
    <>
      <div className="pill-tabs">
        <button className={tab === "liability" ? "active" : ""} onClick={() => setTab("liability")}>
          Liability
        </button>
        <button className={tab === "settings" ? "active" : ""} onClick={() => setTab("settings")}>
          Rates &amp; setup
        </button>
      </div>
      {tab === "liability" ? <Liability onToast={onToast} /> : <RateSettings onToast={onToast} />}
    </>
  );
}

/* ---------------------------------------------------------
   What's owed, and how it compares to what was collected.
--------------------------------------------------------- */
function Liability({ onToast }: { onToast: (m: string) => void }) {
  const [start, setStart] = useState(monthStart());
  const [end, setEnd] = useState(todayStr());
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tax/summary?start=${start}&end=${end}`);
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      onToast("Couldn't build the tax report");
    } finally {
      setLoading(false);
    }
  }, [start, end, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const t = data?.totals;
  // Rounding to the cent on every department of every day leaves a few cents
  // of drift over a month. That's expected; a dollar is not.
  const materialGap = t ? Math.abs(t.variance) >= 1 : false;

  return (
    <>
      <div className="module-toolbar">
        <label className="date-field">
          <span>From</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="date-field">
          <span>To</span>
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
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
                reportFilename("sales-tax", start, end),
                [
                  { key: "date", label: "Date" },
                  { key: "basis", label: "Basis" },
                  { key: "taxableBase", label: "Taxable Sales" },
                  { key: "taxDue", label: "Tax Due" },
                  { key: "taxCollected", label: "Tax Collected" },
                  { key: "variance", label: "Variance" },
                ],
                data.days as unknown as Record<string, unknown>[]
              );
            }}
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="print-only print-head">
        <h1>Sales Tax Summary</h1>
        <p>
          {start} to {end}
          {data?.rates.stateName ? ` · ${data.rates.stateName} · ${pct(data.rates.standard)} standard` : ""}
        </p>
      </div>

      {loading || !t ? (
        <div className="empty-state">Building tax report…</div>
      ) : !data?.configured ? (
        <div className="empty-state">
          <p style={{ fontWeight: 700, marginBottom: 6 }}>No tax state set</p>
          <p>Pick your state under Rates &amp; setup so tax can be calculated.</p>
        </div>
      ) : t.daysCounted === 0 ? (
        <div className="empty-state">Nothing recorded in this range.</div>
      ) : (
        <>
          <Tiles
            items={[
              {
                label: "Tax due",
                value: money(t.taxDue),
                hero: true,
                sub: `on ${money(t.taxableBase)} taxable · ${pct(data.rates.standard)}`,
              },
              { label: "Tax collected", value: money(t.taxCollected) },
              {
                label: t.variance < 0 ? "Under-collected" : "Over-collected",
                value: money(Math.abs(t.variance)),
                sub: materialGap ? "worth checking" : "rounding only",
              },
              { label: "Gross sales", value: money(t.grossSales) },
              { label: "Non-taxable", value: money(t.grossSales - t.taxableBase), sub: "untaxed food, exempt and fuel" },
            ]}
          />

          {materialGap && (
            <div className="findings">
              <div className={`finding finding-${t.variance < 0 ? "critical" : "warning"}`}>
                <div className="finding-title">
                  {t.variance < 0
                    ? `Collected ${money(Math.abs(t.variance))} less than what's owed`
                    : `Collected ${money(t.variance)} more than what's owed`}
                </div>
                <div className="finding-detail">
                  At {pct(data.rates.standard)}, {money(t.taxableBase)} of taxable sales owes {money(t.taxDue)}, but the
                  registers reported {money(t.taxCollected)}.
                  {t.variance < 0 ? " The difference comes out of your margin at filing time." : ""}
                </div>
                <div className="finding-action">
                  Check that the register&apos;s tax rate matches {pct(data.rates.standard)} and that every department
                  below is on the right tax class.
                </div>
              </div>
            </div>
          )}

          {data.unmapped.length > 0 && (
            <div className="findings">
              <div className="finding finding-warning">
                <div className="finding-title">
                  {data.unmapped.length} register department{data.unmapped.length === 1 ? "" : "s"} not set up
                </div>
                <div className="finding-detail">
                  {data.unmapped.join(", ")}. These are being taxed on the register&apos;s own taxable flag rather than a
                  tax class you chose.
                </div>
                <div className="finding-action">Add them under Setup › Departments and mark each one taxed or not.</div>
              </div>
            </div>
          )}

          {data.unclassed.length > 0 && (
            <div className="findings">
              <div className="finding finding-warning">
                <div className="finding-title">
                  {data.unclassed.length} close-out department{data.unclassed.length === 1 ? " has" : "s have"} no tax class
                </div>
                <div className="finding-detail">
                  {data.unclassed.join(", ")}. Until one is picked, each is either taxed at the full rate or not at all.
                </div>
                <div className="finding-action">Pick a class for each under Daily › Edit departments.</div>
              </div>
            </div>
          )}

          {t.sheetUnmeasured > 0 && (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">
                  {t.sheetUnmeasured} day{t.sheetUnmeasured === 1 ? "" : "s"} with no register tax figure
                </div>
                <div className="finding-detail">
                  Those days come from the close-out, so what they <em>owe</em> is real. What the register actually
                  collected was not typed in, so they show no difference because none could be measured. Type it under
                  Sales tax on the close-out to compare the two.
                </div>
              </div>
            </div>
          )}

          {t.manualDays > 0 && (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">
                  {t.manualDays} day{t.manualDays === 1 ? "" : "s"} estimated
                </div>
                <div className="finding-detail">
                  Those days were closed out by hand with no department breakdown, so all inside sales were treated as
                  standard-rated.
                </div>
              </div>
            </div>
          )}

          <div className="pos-grid wide">
            <div className="card">
              <div className="card-head">
                <h3>By tax class</h3>
              </div>
              <div className="card-body tight">
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th>Rate</th>
                        <th>Sales</th>
                        <th>Tax</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Standard</td>
                        <td>{pct(data.rates.standard)}</td>
                        <td>{money(t.standardBase)}</td>
                        <td>{money(Math.round(t.standardBase * data.rates.standard) / 100)}</td>
                      </tr>
                      <tr>
                        <td>Grocery food</td>
                        <td>{pct(data.rates.food)}</td>
                        <td>{money(t.foodBase)}</td>
                        <td>{money(Math.round(t.foodBase * data.rates.food) / 100)}</td>
                      </tr>
                      <tr>
                        <td>Motor fuel</td>
                        <td>—</td>
                        <td>{money(t.fuelSales)}</td>
                        <td>—</td>
                      </tr>
                      <tr>
                        <td>Exempt</td>
                        <td>—</td>
                        <td>{money(t.exemptSales)}</td>
                        <td>—</td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td />
                        <td>{money(t.grossSales)}</td>
                        <td>{money(t.taxDue)}</td>
                      </tr>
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
                          <th>Class</th>
                          <th>Sales</th>
                          <th>Tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.departments.map((d) => (
                          <tr key={`${d.name}|${d.taxClass}`}>
                            <td>
                              {d.name}
                              {!d.mapped && <span className="badge-80">guessed</span>}
                            </td>
                            <td>{TAX_CLASSES.find((c) => c.value === d.taxClass)?.label ?? d.taxClass}</td>
                            <td>{money(d.base)}</td>
                            <td>{d.tax > 0 ? money(d.tax) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            <div className="card">
              <div className="card-head">
                <h3>By day</h3>
                <span className="row-value">{money(t.taxDue)}</span>
              </div>
              <div className="card-body tight">
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Taxable</th>
                        <th>Due</th>
                        <th>Collected</th>
                        <th>Diff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.days.map((d) => (
                        <tr key={d.date}>
                          <td>
                            {d.date.slice(5)}
                            {d.basis === "manual" && <span className="status-tag"> est</span>}
                            {d.basis === "sheet" && <span className="status-tag"> sheet</span>}
                          </td>
                          <td>{money(d.taxableBase)}</td>
                          <td>{money(d.taxDue)}</td>
                          <td>{money(d.taxCollected)}</td>
                          <td>
                            {money(d.variance)}
                            {Math.abs(d.variance) >= 1 && <span className="badge-80">check</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td>{money(t.taxableBase)}</td>
                        <td>{money(t.taxDue)}</td>
                        <td>{money(t.taxCollected)}</td>
                        <td>{money(t.variance)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Rates. The state part is looked up; the local part isn't.
--------------------------------------------------------- */
function RateSettings({ onToast }: { onToast: (m: string) => void }) {
  const [data, setData] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState("");
  const [foodLocal, setFoodLocal] = useState("");
  const [override, setOverride] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await fetch("/api/tax/settings").then((r) => r.json());
      setData(d);
      setLocal(String(d.settings.localRate ?? 0));
      setFoodLocal(d.settings.localFoodRate === null ? "" : String(d.settings.localFoodRate));
      setOverride(d.settings.stateRateOverride === null ? "" : String(d.settings.stateRateOverride));
    } catch {
      onToast("Couldn't load tax settings");
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch("/api/tax/settings", {
      method: "PATCH",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(d.error || "Couldn't save that");
      return;
    }
    setData(d);
    onToast("Tax settings saved");
  }

  if (!data) return <div className="empty-state">Loading…</div>;
  const r = data.rates;

  return (
    <>
      <Tiles
        items={[
          { label: "Standard rate", value: pct(r.standard), hero: true, sub: r.stateName ?? "no state set" },
          { label: "Grocery food rate", value: pct(r.food) },
          { label: "State portion", value: pct(data.settings.stateRateOverride ?? r.stateRate) },
          { label: "Local portion", value: pct(data.settings.localRate) },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>Rates</h3>
        </div>
        <div className="card-body">
          <div className="form-field">
            <label>State</label>
            <select
              value={data.settings.taxState}
              disabled={busy}
              onChange={(e) => save({ taxState: e.target.value })}
            >
              <option value="">— select —</option>
              {Object.entries(STATE_TAX)
                .sort((a, b) => a[1].name.localeCompare(b[1].name))
                .map(([code, s]) => (
                  <option key={code} value={code}>
                    {s.name} ({pct(s.stateRate)})
                  </option>
                ))}
            </select>
            <p className="helper-inline">Sets the state portion. The published general rate for 2025–2026.</p>
          </div>

          <div className="field-grid">
            <div className="form-field">
              <label>Local rate %</label>
              <input
                type="number"
                step="0.001"
                value={local}
                disabled={busy}
                onChange={(e) => setLocal(e.target.value)}
                onBlur={() => save({ localRate: Number(local) || 0 })}
              />
            </div>
            <div className="form-field">
              <label>Local rate on food %</label>
              <input
                type="number"
                step="0.001"
                placeholder="same as local"
                value={foodLocal}
                disabled={busy}
                onChange={(e) => setFoodLocal(e.target.value)}
                onBlur={() => save({ localFoodRate: foodLocal === "" ? null : Number(foodLocal) })}
              />
            </div>
            <div className="form-field">
              <label>Override state rate %</label>
              <input
                type="number"
                step="0.001"
                placeholder={`default ${pct(r.stateRate)}`}
                value={override}
                disabled={busy}
                onChange={(e) => setOverride(e.target.value)}
                onBlur={() => save({ stateRateOverride: override === "" ? null : Number(override) })}
              />
            </div>
          </div>

          <p className="helper-inline">
            Your county, city, and any special district rates, added together. Nothing can look this up from a state code
            alone — it&apos;s on your return or your state&apos;s rate lookup.
          </p>

          <div className="field-row" style={{ marginTop: 12 }}>
            <label>Register totals already include tax</label>
            <input
              type="checkbox"
              checked={data.settings.taxIncludedInSales}
              disabled={busy}
              onChange={(e) => save({ taxIncludedInSales: e.target.checked })}
            />
          </div>
          <p className="helper-inline">
            Turn this on only if your register reports department totals as what the customer paid. Most report them net
            of tax.
          </p>

          {r.note && (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">{r.stateName}</div>
                <div className="finding-detail">{r.note}</div>
              </div>
            </div>
          )}

          <div className="findings">
            <div className="finding finding-warning">
              <div className="finding-title">Confirm these against your return</div>
              <div className="finding-detail">
                State rates change, sometimes mid-year, and local rates vary by jurisdiction. These figures are a
                starting point for reconciling what your registers collected — not tax advice, and not a substitute for
                your state&apos;s published rate.
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Tax classes</h3>
        </div>
        <div className="card-body tight">
          <ul className="row-list">
            {TAX_CLASSES.map((c) => (
              <li key={c.value} className="row-item">
                <div className="row-top">
                  <span className="row-game">
                    <span className="gname">{c.label}</span>
                  </span>
                  <span className="row-value">
                    {c.value === "STANDARD" ? pct(r.standard) : c.value === "FOOD" ? pct(r.food) : "—"}
                  </span>
                </div>
                <div className="helper-inline">{c.hint}</div>
              </li>
            ))}
          </ul>
          <p className="helper-inline">Assign these to each department under Setup › Departments.</p>
        </div>
      </div>
    </>
  );
}
