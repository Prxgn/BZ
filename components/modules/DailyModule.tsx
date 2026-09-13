"use client";

import { useEffect, useMemo, useState } from "react";
import { CrudPanel, Tiles, money, todayStr, useCollection, type Row } from "./common";

export function DailyModule({ onToast }: { onToast: (m: string) => void }) {
  const [tab, setTab] = useState("sale");
  const [date, setDate] = useState(todayStr());

  return (
    <>
      <div className="module-toolbar">
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          {[
            ["sale", "Close out"],
            ["purchase", "Purchases"],
            ["expense", "Expenses"],
            ["fuel", "Fuel"],
          ].map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <label className="date-field">
          <span>Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>

      {tab === "sale" && <CloseOut date={date} onToast={onToast} />}
      {tab === "purchase" && <Purchases date={date} onToast={onToast} />}
      {tab === "expense" && (
        <ExpensePanel date={date} onToast={onToast} />
      )}
      {tab === "fuel" && (
        <CrudPanel
          title="Fuel purchases"
          endpoint={`/api/daily/fuel-purchases?date=${date}`}
          onToast={onToast}
          emptyText="No fuel deliveries recorded for this day."
          defaults={{ date }}
          fields={[
            { key: "invoiceNo", label: "Invoice #" },
            { key: "grossGallons", label: "Gross gallons", type: "number" },
            { key: "netGallons", label: "Net gallons", type: "number" },
            { key: "amount", label: "Amount", type: "money" },
            { key: "taxes", label: "Taxes", type: "money" },
            { key: "freight", label: "Freight", type: "money" },
          ]}
          columns={[
            { key: "invoiceNo", label: "Invoice" },
            { key: "netGallons", label: "Net gal" },
            { key: "amount", label: "Amount", format: (r) => money(Number(r.amount)) },
            { key: "taxes", label: "Taxes", format: (r) => money(Number(r.taxes)) },
          ]}
        />
      )}
    </>
  );
}

/* ---------------- Close out ---------------- */

const SALE_FIELDS: [string, string][] = [
  ["insideSales", "Inside sales"],
  ["fuelSales", "Fuel sales"],
  ["salesTax", "Sales tax"],
  ["otherIncome", "Other income"],
  ["cashCounted", "Cash counted"],
  ["creditCards", "Credit cards"],
  ["bankDeposit", "Bank deposit"],
  ["cashPaidOuts", "Cash paid outs"],
];

function CloseOut({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const [form, setForm] = useState<Record<string, number | string>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/daily/sale?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const row = d.row ?? {};
        const next: Record<string, number | string> = {};
        for (const [k] of SALE_FIELDS) next[k] = row[k] ?? 0;
        next.customerCount = row.customerCount ?? 0;
        next.notes = row.notes ?? "";
        setForm(next);
      })
      .catch(() => onToast("Couldn't load that day"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [date, onToast]);

  const n = (k: string) => Number(form[k]) || 0;
  const totalSales = n("insideSales") + n("fuelSales") + n("otherIncome");
  // What the drawer should hold versus what was counted — the number a
  // manager actually cares about at close.
  const expectedCash = totalSales - n("creditCards") - n("cashPaidOuts");
  const overShort = n("cashCounted") - expectedCash;

  async function save() {
    setBusy(true);
    const res = await fetch("/api/daily/sale", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, date }),
    });
    setBusy(false);
    onToast(res.ok ? "Close out saved" : "Couldn't save the close out");
  }

  if (loading) return <div className="empty-state">Loading…</div>;

  return (
    <>
      <Tiles
        items={[
          { label: "Total sales", value: money(totalSales), hero: true, sub: date },
          { label: "Expected cash", value: money(expectedCash), sub: "Sales less cards and paid outs" },
          {
            label: overShort < 0 ? "Short" : "Over",
            value: money(Math.abs(overShort)),
            sub: Math.abs(overShort) < 0.005 ? "Balanced" : "Counted vs expected",
          },
          { label: "Customers", value: String(Math.round(Number(form.customerCount) || 0)) },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>Close out</h3>
          {Math.abs(overShort) >= 0.005 && (
            <span className={overShort < 0 ? "badge-80" : "badge-settled"}>
              {overShort < 0 ? "Short" : "Over"} {money(Math.abs(overShort))}
            </span>
          )}
        </div>
        <div className="card-body">
          {SALE_FIELDS.map(([k, label]) => (
            <div className="field-row" key={k}>
              <label htmlFor={`f-${k}`}>{label}</label>
              <input
                id={`f-${k}`}
                type="number"
                step="0.01"
                value={String(form[k] ?? 0)}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            </div>
          ))}
          <div className="field-row">
            <label htmlFor="f-cc">Customer count</label>
            <input
              id="f-cc"
              type="number"
              value={String(form.customerCount ?? 0)}
              onChange={(e) => setForm({ ...form, customerCount: e.target.value })}
            />
          </div>
          <div className="form-field" style={{ marginTop: 10 }}>
            <label>Notes</label>
            <textarea
              className="pos-textarea"
              rows={2}
              value={String(form.notes ?? "")}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </div>
        <div className="action-bar">
          <button className="btn btn-primary" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save close out"}
          </button>
        </div>
      </div>
    </>
  );
}

/* ---------------- Expenses (needs the account list) ---------------- */

function ExpensePanel({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows: accounts } = useCollection("/api/setup/accounts", onToast);

  return (
    <CrudPanel
      title="Expenses"
      endpoint={`/api/daily/expenses?date=${date}`}
      onToast={onToast}
      emptyText="No expenses recorded for this day."
      defaults={{ date, tender: "cash" }}
      fields={[
        { key: "payee", label: "Paid to", placeholder: "Who was paid" },
        {
          key: "accountId",
          label: "Account",
          type: "select",
          options: accounts.map((a) => ({ value: a.id, label: String(a.name) })),
          hint: accounts.length ? "" : "— add these in Setup",
        },
        { key: "amount", label: "Amount", type: "money" },
        {
          key: "tender",
          label: "Paid by",
          type: "select",
          options: [
            { value: "cash", label: "Cash" },
            { value: "check", label: "Check" },
            { value: "card", label: "Card" },
            { value: "eft", label: "EFT" },
          ],
        },
        { key: "reference", label: "Reference" },
      ]}
      columns={[
        { key: "payee", label: "Paid to" },
        { key: "account", label: "Account", format: (r) => ((r.account as Row | null)?.name as string) ?? "—" },
        { key: "tender", label: "By" },
        { key: "amount", label: "Amount", format: (r) => money(Number(r.amount)) },
      ]}
    />
  );
}

/* ---------------- Purchases (nested department lines) ---------------- */

interface Line {
  departmentId: string;
  cost: string;
  retail: string;
}

function Purchases({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows, loading, create, remove } = useCollection(`/api/daily/purchases?date=${date}`, onToast);
  const { rows: vendors } = useCollection("/api/setup/vendors", onToast);
  const { rows: departments } = useCollection("/api/setup/departments", onToast);

  const [vendorId, setVendorId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [lines, setLines] = useState<Line[]>([{ departmentId: "", cost: "", retail: "" }]);
  const [busy, setBusy] = useState(false);

  const draftTotal = useMemo(() => lines.reduce((s, l) => s + (Number(l.cost) || 0), 0), [lines]);
  const dayTotal = useMemo(
    () =>
      rows.reduce(
        (s, r) => s + ((r.lines as { cost: number }[]) ?? []).reduce((a, l) => a + l.cost, 0),
        0
      ),
    [rows]
  );

  async function save() {
    if (draftTotal === 0) {
      onToast("Enter at least one line with a cost");
      return;
    }
    setBusy(true);
    const okSaved = await create({ date, vendorId, invoiceNo, lines });
    setBusy(false);
    if (okSaved) {
      setVendorId("");
      setInvoiceNo("");
      setLines([{ departmentId: "", cost: "", retail: "" }]);
      onToast("Purchase saved");
    }
  }

  return (
    <>
      <Tiles items={[{ label: "Purchases today", value: money(dayTotal), hero: true, sub: date }]} />

      <div className="card">
        <div className="card-head">
          <h3>Purchases</h3>
          <span className="count-pill">{rows.length}</span>
        </div>
        <div className="card-body tight">
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="empty-state">No purchases recorded for this day.</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Invoice</th>
                    <th>Lines</th>
                    <th>Cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const rls = (r.lines as { cost: number }[]) ?? [];
                    return (
                      <tr key={r.id}>
                        <td>{((r.vendor as Row | null)?.name as string) ?? "—"}</td>
                        <td>{String(r.invoiceNo || "—")}</td>
                        <td>{rls.length}</td>
                        <td>{money(rls.reduce((a, l) => a + l.cost, 0))}</td>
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
              <label>Vendor</label>
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">—</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {String(v.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Invoice #</label>
              <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
            </div>
          </div>

          <div className="line-head">
            <span>Department</span>
            <span>Cost</span>
            <span>Retail</span>
            <span />
          </div>
          {lines.map((l, i) => (
            <div className="line-row" key={i}>
              <select
                value={l.departmentId}
                onChange={(e) => {
                  const next = [...lines];
                  next[i] = { ...l, departmentId: e.target.value };
                  setLines(next);
                }}
              >
                <option value="">—</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {String(d.name)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                value={l.cost}
                onChange={(e) => {
                  const next = [...lines];
                  next[i] = { ...l, cost: e.target.value };
                  setLines(next);
                }}
              />
              <input
                type="number"
                step="0.01"
                value={l.retail}
                onChange={(e) => {
                  const next = [...lines];
                  next[i] = { ...l, retail: e.target.value };
                  setLines(next);
                }}
              />
              <button
                className="rowbtn"
                onClick={() => setLines(lines.length === 1 ? [{ departmentId: "", cost: "", retail: "" }] : lines.filter((_, j) => j !== i))}
                title="Remove line"
              >
                &times;
              </button>
            </div>
          ))}

          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setLines([...lines, { departmentId: "", cost: "", retail: "" }])}>
              Add line
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
              {busy ? "Saving…" : `Save ${money(draftTotal)}`}
            </button>
          </div>
          {departments.length === 0 && (
            <p className="helper-inline">Add departments in Setup first so purchases can be categorized.</p>
          )}
        </div>
      </div>
    </>
  );
}
