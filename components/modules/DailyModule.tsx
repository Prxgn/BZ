"use client";

import { useCallback, useMemo, useState } from "react";
import { CrudPanel, Tiles, money, todayStr, useCollection, type Row } from "./common";
import { DaySheet } from "./DaySheet";
import { marginFromRetail, owing, paidTotal, purchaseTotals, retailFromCost } from "@/lib/modules/purchase";
import { FuelDeliveryPanel } from "./FuelDelivery";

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

      {tab === "sale" && <DaySheet date={date} onToast={onToast} />}
      {tab === "purchase" && <Purchases date={date} onToast={onToast} />}
      {tab === "expense" && (
        <ExpensePanel date={date} onToast={onToast} />
      )}
      {tab === "fuel" && <FuelDeliveryPanel date={date} onToast={onToast} />}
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

/** What a line actually makes, once cost and shelf price are both known. */
function lineMargin(l: { cost: string; retail: string }): string {
  const m = marginFromRetail(Number(l.cost) || 0, Number(l.retail) || 0);
  return m === null ? "\u2014" : `${(m * 100).toFixed(1)}%`;
}

function Purchases({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows, loading, create, remove } = useCollection(`/api/daily/purchases?date=${date}`, onToast);
  const { rows: vendors } = useCollection("/api/setup/vendors", onToast);
  const { rows: departments } = useCollection("/api/setup/departments", onToast);

  const [vendorId, setVendorId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [lines, setLines] = useState<Line[]>([{ departmentId: "", cost: "", retail: "" }]);
  const [pay, setPay] = useState({ paidCash: "", paidCard: "", paidCheck: "", paidEft: "", checkNo: "", eftDate: "" });
  const [busy, setBusy] = useState(false);

  const marginOf = useCallback(
    (departmentId: string) => Number(departments.find((d) => d.id === departmentId)?.margin) || 0,
    [departments]
  );

  /* -------------------------------------------------------
     Typing a cost fills in the shelf price.

     Margin, not markup: cost is divided by what is left of the selling
     price rather than multiplied by the margin. $299.98 at 30% is $428.54,
     where a markup would say $389.97 — a fifth of the price apart, on
     every line of every invoice.

     Only ever a starting point. Overtype the retail and the line keeps what
     was typed, and reports the margin that actually implies.
  ------------------------------------------------------- */
  const setLine = useCallback(
    (i: number, patch: Partial<Line>, autofillRetail = false) => {
      setLines((ls) => {
        const next = [...ls];
        const merged = { ...next[i], ...patch };
        if (autofillRetail) {
          const m = marginOf(merged.departmentId);
          const c = Number(merged.cost) || 0;
          if (m > 0 && c > 0) merged.retail = String(retailFromCost(c, m));
        }
        next[i] = merged;
        return next;
      });
    },
    [marginOf]
  );

  const totals = useMemo(
    () => purchaseTotals(lines.map((l) => ({ cost: Number(l.cost) || 0, retail: Number(l.retail) || 0 }))),
    [lines]
  );
  const payNums = useMemo(
    () => ({
      paidCash: Number(pay.paidCash) || 0,
      paidCard: Number(pay.paidCard) || 0,
      paidCheck: Number(pay.paidCheck) || 0,
      paidEft: Number(pay.paidEft) || 0,
    }),
    [pay]
  );
  const stillOwed = owing(totals.cost, payNums);

  const draftTotal = totals.cost;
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
    const okSaved = await create({ date, vendorId, invoiceNo, lines, ...pay, ...payNums });
    setBusy(false);
    if (okSaved) {
      setVendorId("");
      setInvoiceNo("");
      setLines([{ departmentId: "", cost: "", retail: "" }]);
      setPay({ paidCash: "", paidCard: "", paidCheck: "", paidEft: "", checkNo: "", eftDate: "" });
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
            <span>Margin</span>
            <span />
          </div>
          {lines.map((l, i) => (
            <div className="line-row" key={i}>
              <select
                value={l.departmentId}
                onChange={(e) => setLine(i, { departmentId: e.target.value }, true)}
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
                onChange={(e) => setLine(i, { cost: e.target.value }, true)}
              />
              <input
                type="number"
                step="0.01"
                value={l.retail}
                placeholder={marginOf(l.departmentId) > 0 ? "fills in" : "0.00"}
                onChange={(e) => setLine(i, { retail: e.target.value })}
              />
              {/* What this line actually makes, which is the margin only
                  until somebody overtypes the shelf price. */}
              <span className="line-margin">{lineMargin(l)}</span>
              <button
                className="rowbtn"
                onClick={() => setLines(lines.length === 1 ? [{ departmentId: "", cost: "", retail: "" }] : lines.filter((_, j) => j !== i))}
                title="Remove line"
              >
                &times;
              </button>
            </div>
          ))}

          {/* How it was settled. The invoice total is one click away in each
              box — an invoice paid in full is the common case and nobody
              should have to re-key a figure the form already knows. */}
          <div className="pay-block">
            <div className="pay-head">
              <span>Settled by</span>
              <span className="pay-total">
                {money(paidTotal(payNums))} of {money(totals.cost)}
                {stillOwed > 0 && <em className="pay-owed">{money(stillOwed)} still owed</em>}
                {stillOwed < 0 && <em className="pay-owed">{money(-stillOwed)} over</em>}
              </span>
            </div>
            {(
              [
                ["paidCash", "Cash"],
                ["paidCard", "Card"],
                ["paidCheck", "Check"],
                ["paidEft", "EFT"],
              ] as const
            ).map(([key, label]) => (
              <div className="pay-row" key={key}>
                <label>{label}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  className="no-spin"
                  value={pay[key]}
                  placeholder="0.00"
                  onChange={(e) => setPay((x) => ({ ...x, [key]: e.target.value }))}
                />
                <button
                  type="button"
                  className="pay-fill"
                  title={`Put the rest of the invoice on ${label.toLowerCase()}`}
                  disabled={totals.cost <= 0}
                  onClick={() =>
                    setPay((x) => ({
                      ...x,
                      // The REST of it, not the whole invoice: on a second
                      // line that is what is actually left to settle.
                      [key]: String(Math.max(0, Math.round((totals.cost - paidTotal(payNums) + (Number(x[key]) || 0)) * 100) / 100)),
                    }))
                  }
                >
                  rest
                </button>
                {key === "paidCheck" && (
                  <input
                    className="pay-ref"
                    value={pay.checkNo}
                    placeholder="Check #"
                    onChange={(e) => setPay((x) => ({ ...x, checkNo: e.target.value }))}
                  />
                )}
                {key === "paidEft" && (
                  <input
                    className="pay-ref"
                    type="date"
                    value={pay.eftDate}
                    onChange={(e) => setPay((x) => ({ ...x, eftDate: e.target.value }))}
                  />
                )}
              </div>
            ))}
            <p className="footer-note">
              Nothing has to be settled today — an invoice left on account just shows what is owed.
            </p>
          </div>

          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setLines([...lines, { departmentId: "", cost: "", retail: "" }])}>
              Add line
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
              {busy ? "Saving\u2026" : `Save ${money(draftTotal)}${totals.margin !== null ? ` \u00b7 ${(totals.margin * 100).toFixed(1)}%` : ""}`}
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
