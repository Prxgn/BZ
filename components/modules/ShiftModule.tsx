"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CrudPanel, Tiles, money, todayStr, useCollection, type Row } from "./common";
import { TANK_GRADES } from "@/lib/modules/fuel";
import { DraftNote, useDraft } from "../useDraft";
import { ScanPrice } from "./ScanPrice";
import { PriceSearch } from "./PriceSearch";

/* ---------------------------------------------------------
   Shifts — cash reconciliation per cashier, per shift.
--------------------------------------------------------- */
export function ShiftModule({ onToast }: { onToast: (m: string) => void }) {
  const [date, setDate] = useState(todayStr());
  const [tab, setTab] = useState<"shifts" | "cashiers">("shifts");

  return (
    <>
      <div className="module-toolbar">
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          <button className={tab === "shifts" ? "active" : ""} onClick={() => setTab("shifts")}>
            Shifts
          </button>
          <button className={tab === "cashiers" ? "active" : ""} onClick={() => setTab("cashiers")}>
            Cashiers
          </button>
        </div>
        {tab === "shifts" && (
          <label className="date-field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        )}
      </div>

      {tab === "shifts" ? (
        <ShiftDay date={date} onToast={onToast} />
      ) : (
        <CrudPanel
          title="Cashiers"
          endpoint="/api/setup/cashiers"
          onToast={onToast}
          emptyText="No cashiers yet. Add them so a shift's over/short can be attributed to a person."
          defaults={{ active: true }}
          fields={[
            { key: "name", label: "Name" },
            { key: "posClerkId", label: "Register clerk ID", hint: "as the register reports it" },
          ]}
          columns={[
            { key: "name", label: "Name" },
            { key: "posClerkId", label: "Clerk ID" },
          ]}
        />
      )}
    </>
  );
}

const SHIFT_FIELDS: [string, string][] = [
  ["openingFloat", "Opening float"],
  ["posCashSales", "Register cash sales"],
  ["safeDrops", "Safe drops"],
  ["payouts", "Payouts"],
  ["lotteryPaid", "Lottery paid out"],
  ["cashCounted", "Cash counted"],
];

function ShiftDay({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const { rows: cashiers } = useCollection("/api/setup/cashiers", onToast);

  const [form, setForm] = useState<Record<string, string>>({ shiftNumber: "1" });
  const [busy, setBusy] = useState(false);

  // The shift number is filled in for them, so on its own it is not a start.
  const untouched = Object.entries(form).every(([k, v]) => k === "shiftNumber" || !v);
  useDraft({ form: "shift", date, value: form, blank: untouched, onRestore: setForm });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch(`/api/shifts?date=${date}`).then((r) => r.json());
      setRows(d.rows || []);
    } catch {
      onToast("Couldn't load shifts");
    } finally {
      setLoading(false);
    }
  }, [date, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const n = (k: string) => Number(form[k]) || 0;
  const expected = n("openingFloat") + n("posCashSales") - n("safeDrops") - n("payouts") - n("lotteryPaid");
  const overShort = n("cashCounted") - expected;

  const dayOverShort = useMemo(() => rows.reduce((s, r) => s + Number(r.overShort), 0), [rows]);
  const worst = useMemo(
    () => rows.slice().sort((a, b) => Math.abs(Number(b.overShort)) - Math.abs(Number(a.overShort)))[0],
    [rows]
  );

  async function save() {
    setBusy(true);
    const res = await fetch("/api/shifts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, date }),
    });
    setBusy(false);
    if (!res.ok) {
      onToast("Couldn't save that shift");
      return;
    }
    setForm({ shiftNumber: String(Number(form.shiftNumber || 1) + 1) });
    onToast("Shift saved");
    load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/shifts?id=${id}`, { method: "DELETE" });
    if (res.ok) load();
    else onToast("Couldn't delete that shift");
  }

  return (
    <>
      <Tiles
        items={[
          {
            label: dayOverShort < 0 ? "Short today" : "Over today",
            value: money(Math.abs(dayOverShort)),
            hero: true,
            sub: Math.abs(dayOverShort) < 0.005 ? "Balanced" : `across ${rows.length} shifts`,
          },
          { label: "Shifts closed", value: String(rows.length) },
          {
            label: "Largest gap",
            value: worst ? money(Math.abs(Number(worst.overShort))) : "—",
            sub: worst ? (((worst.cashier as Row | null)?.name as string) ?? `Shift ${worst.shiftNumber}`) : "none yet",
          },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>Shifts</h3>
          <span className="count-pill">{rows.length}</span>
        </div>
        <div className="card-body tight">
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="empty-state">No shifts closed for this day yet.</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Cashier</th>
                    <th>Expected</th>
                    <th>Counted</th>
                    <th>Over/short</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const os = Number(r.overShort);
                    return (
                      <tr key={r.id}>
                        <td>{String(r.shiftNumber)}</td>
                        <td>{((r.cashier as Row | null)?.name as string) ?? "—"}</td>
                        <td>{money(Number(r.expectedCash))}</td>
                        <td>{money(Number(r.cashCounted))}</td>
                        <td>
                          {money(os)}
                          {Math.abs(os) >= 5 && <span className="badge-80">check</span>}
                        </td>
                        <td>
                          <button className="rowbtn" onClick={() => remove(r.id)} title="Delete">
                            &times;
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
          <div className="field-grid">
            <div className="form-field">
              <label>Shift #</label>
              <input
                type="number"
                value={form.shiftNumber ?? "1"}
                onChange={(e) => setForm({ ...form, shiftNumber: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Cashier</label>
              <select value={form.cashierId ?? ""} onChange={(e) => setForm({ ...form, cashierId: e.target.value })}>
                <option value="">—</option>
                {cashiers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {String(c.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {SHIFT_FIELDS.map(([k, label]) => (
            <div className="field-row" key={k}>
              <label htmlFor={`s-${k}`}>{label}</label>
              <input
                id={`s-${k}`}
                type="number"
                step="0.01"
                value={form[k] ?? ""}
                placeholder="0"
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            </div>
          ))}

          <div className="subtotal-row">
            <span>Expected in drawer</span>
            <span className="val">{money(expected)}</span>
          </div>
          <div className="subtotal-row">
            <span>{overShort < 0 ? "Short" : "Over"}</span>
            <span className="val">{money(Math.abs(overShort))}</span>
          </div>

          <DraftNote show={!untouched} what="shift" onDiscard={() => setForm({ shiftNumber: form.shiftNumber ?? "1" })} />
          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Close shift"}
            </button>
          </div>
          {cashiers.length === 0 && (
            <p className="helper-inline">Add cashiers on the tab above to attribute a gap to a person.</p>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Fuel reconciliation — book gallons vs what's in the tank.
--------------------------------------------------------- */
export function FuelModule({ onToast }: { onToast: (m: string) => void }) {
  const [date, setDate] = useState(todayStr());
  const [tab, setTab] = useState<"readings" | "tanks">("readings");
  const { rows: tanks } = useCollection("/api/setup/tanks", onToast);
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  /* This form keeps its figures after saving, so what was filed is
     remembered: only something different from it is unsaved. */
  const [filed, setFiled] = useState("");
  const untouched = Object.values(form).every((v) => !v) || JSON.stringify(form) === filed;
  useDraft({ form: "tank-reading", date, value: form, blank: untouched, onRestore: setForm });

  const load = useCallback(async () => {
    try {
      const d = await fetch(`/api/fuel/readings?date=${date}`).then((r) => r.json());
      setRows(d.rows || []);
    } catch {
      onToast("Couldn't load tank readings");
    }
  }, [date, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const n = (k: string) => Number(form[k]) || 0;
  const book = n("openGallons") + n("deliveredGallons") - n("soldGallons");
  const variance = n("actualGallons") - book;
  const totalVariance = useMemo(() => rows.reduce((s, r) => s + Number(r.variance), 0), [rows]);

  async function save() {
    if (!form.tankId) {
      onToast("Pick a tank first");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/fuel/readings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, date }),
    });
    setBusy(false);
    if (!res.ok) {
      onToast("Couldn't save that reading");
      return;
    }
    setFiled(JSON.stringify(form));
    onToast("Reading saved");
    load();
  }

  return (
    <>
      <div className="module-toolbar">
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          <button className={tab === "readings" ? "active" : ""} onClick={() => setTab("readings")}>
            Readings
          </button>
          <button className={tab === "tanks" ? "active" : ""} onClick={() => setTab("tanks")}>
            Tanks
          </button>
        </div>
        {tab === "readings" && (
          <label className="date-field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        )}
      </div>

      {tab === "tanks" ? (
        <CrudPanel
          title="Tanks"
          endpoint="/api/setup/tanks"
          onToast={onToast}
          emptyText="No tanks yet. Add each underground tank so gallons can be reconciled."
          defaults={{ active: true }}
          fields={[
            { key: "tankNumber", label: "Tank #", type: "number" },
            {
              key: "grade",
              label: "Grade",
              type: "select",
              // No mid grade: it is blended at the dispenser from the
              // regular and premium tanks, so there is no mid tank to stick.
              options: TANK_GRADES.map(([value, label]) => ({ value, label })),
            },
            { key: "capacity", label: "Capacity (gal)", type: "number" },
          ]}
          columns={[
            { key: "tankNumber", label: "Tank" },
            { key: "grade", label: "Grade" },
            { key: "capacity", label: "Capacity" },
          ]}
        />
      ) : (
        <>
          <Tiles
            items={[
              {
                label: totalVariance < 0 ? "Gallons short" : "Gallons over",
                value: Math.abs(totalVariance).toLocaleString(undefined, { maximumFractionDigits: 1 }),
                hero: true,
                sub: Math.abs(totalVariance) < 0.05 ? "Balanced" : `${rows.length} tanks read`,
              },
              { label: "Tanks configured", value: String(tanks.length) },
            ]}
          />

          <div className="card">
            <div className="card-head">
              <h3>Tank readings</h3>
              <span className="count-pill">{rows.length}</span>
            </div>
            <div className="card-body tight">
              {rows.length === 0 ? (
                <div className="empty-state">No readings for this day.</div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tank</th>
                        <th>Open</th>
                        <th>In</th>
                        <th>Sold</th>
                        <th>Book</th>
                        <th>Actual</th>
                        <th>Variance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const t = r.tank as Row | null;
                        const bookG =
                          Number(r.openGallons) + Number(r.deliveredGallons) - Number(r.soldGallons);
                        const v = Number(r.variance);
                        return (
                          <tr key={r.id}>
                            <td>
                              {t ? `${t.tankNumber} ${t.grade}` : "—"}
                            </td>
                            <td>{Number(r.openGallons).toLocaleString()}</td>
                            <td>{Number(r.deliveredGallons).toLocaleString()}</td>
                            <td>{Number(r.soldGallons).toLocaleString()}</td>
                            <td>{bookG.toLocaleString()}</td>
                            <td>{Number(r.actualGallons).toLocaleString()}</td>
                            <td>
                              {v.toFixed(1)}
                              {Math.abs(v) >= 50 && <span className="badge-80">check</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
              <div className="form-field">
                <label>Tank</label>
                <select value={form.tankId ?? ""} onChange={(e) => setForm({ ...form, tankId: e.target.value })}>
                  <option value="">—</option>
                  {tanks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {`${t.tankNumber} · ${t.grade}`}
                    </option>
                  ))}
                </select>
              </div>

              {[
                ["openGallons", "Opening gallons"],
                ["deliveredGallons", "Delivered"],
                ["soldGallons", "Sold (metered)"],
                ["actualGallons", "Actual (stick or ATG)"],
              ].map(([k, label]) => (
                <div className="field-row" key={k}>
                  <label htmlFor={`f-${k}`}>{label}</label>
                  <input
                    id={`f-${k}`}
                    type="number"
                    step="0.001"
                    value={form[k] ?? ""}
                    placeholder="0"
                    onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  />
                </div>
              ))}

              <div className="subtotal-row">
                <span>Book gallons</span>
                <span className="val">{book.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span>
              </div>
              <div className="subtotal-row">
                <span>{variance < 0 ? "Short" : "Over"}</span>
                <span className="val">{Math.abs(variance).toFixed(1)}</span>
              </div>

              <DraftNote show={!untouched} what="reading" onDiscard={() => setForm({})} />
              <div className="action-bar" style={{ padding: "10px 0 0" }}>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
                  {busy ? "Saving…" : "Save reading"}
                </button>
              </div>
              {tanks.length === 0 && <p className="helper-inline">Add tanks on the tab above first.</p>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Price book
--------------------------------------------------------- */
export function PriceBookModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows: departments } = useCollection("/api/setup/departments", onToast);
  const { rows: items, reload } = useCollection("/api/pricebook/items", onToast);
  /* The table below keeps its own copy of these rows, so a price saved
     through the scan box has to tell it to look again. */
  const [saved, setSaved] = useState(0);
  /* Three jobs, one screen, and only one of them wanted at a time:
     pricing what is in your hand, finding one line among thousands, and
     keeping the list itself. Stacked, they made a page nobody could see
     the top and bottom of at once. */
  const [tab, setTab] = useState<"scan" | "search" | "list">("scan");
  const depts = departments.map((d) => ({ id: String(d.id), name: String(d.name) }));

  const margins = items.map((i) => {
    const cost = Number(i.unitCost);
    const price = Number(i.retailPrice);
    return price > 0 ? ((price - cost) / price) * 100 : 0;
  });
  const avgMargin = margins.length > 0 ? margins.reduce((s, m) => s + m, 0) / margins.length : 0;
  const belowCost = items.filter((i) => Number(i.retailPrice) < Number(i.unitCost)).length;

  return (
    <>
      <Tiles
        items={[
          { label: "Items", value: String(items.length), hero: true },
          { label: "Average margin", value: `${avgMargin.toFixed(1)}%` },
          { label: "Priced below cost", value: String(belowCost), sub: belowCost ? "needs attention" : "none" },
        ]}
      />
      <div className="pb-tabs">
        {([
          ["scan", "Scan & price", "Something in your hand"],
          ["search", "Search", "Find a line among thousands"],
          ["list", "All items", "Keep the list itself"],
        ] as const).map(([id, label, why]) => (
          <button
            key={id}
            className={`pb-tab${tab === id ? " on" : ""}`}
            onClick={() => setTab(id)}
            title={why}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scanning first, because on a shop floor the item is in your hand
          and the table is the thing you would rather not open. */}
      {tab === "scan" && (
        <ScanPrice
          departments={depts}
          onToast={onToast}
          onChanged={() => {
            void reload();
            setSaved((n) => n + 1);
          }}
        />
      )}

      {tab === "search" && <PriceSearch departments={depts} onToast={onToast} />}

      {tab === "list" && (
      <CrudPanel
        title="Items"
        endpoint="/api/pricebook/items"
        refreshKey={saved}
        onToast={onToast}
        emptyText="No items yet. Add what you sell so margins and reorder points can be tracked."
        defaults={{ taxable: true, active: true, packSize: 1 }}
        fields={[
          { key: "upc", label: "UPC" },
          { key: "description", label: "Description" },
          {
            key: "departmentId",
            label: "Department",
            type: "select",
            options: departments.map((d) => ({ value: d.id, label: String(d.name) })),
          },
          { key: "unitCost", label: "Unit cost", type: "money" },
          { key: "retailPrice", label: "Retail", type: "money" },
        ]}
        columns={[
          { key: "description", label: "Item" },
          { key: "upc", label: "UPC" },
          { key: "unitCost", label: "Cost", format: (r) => money(Number(r.unitCost)) },
          { key: "retailPrice", label: "Retail", format: (r) => money(Number(r.retailPrice)) },
          {
            key: "margin",
            label: "Margin",
            format: (r) => {
              const c = Number(r.unitCost);
              const p = Number(r.retailPrice);
              return p > 0 ? `${(((p - c) / p) * 100).toFixed(1)}%` : "—";
            },
          },
        ]}
      />
      )}
    </>
  );
}
