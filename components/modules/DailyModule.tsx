"use client";

import { useCallback, useMemo, useState } from "react";
import { DayPicker } from "./DayPicker";
import { CrudPanel, money, todayStr, useCollection, type Row } from "./common";
import { DraftNote, useDraft } from "../useDraft";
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
        <DayPicker date={date} onChange={setDate} />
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

function Purchases({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows, loading, create, remove } = useCollection(`/api/daily/purchases?date=${date}`, onToast);
  const { rows: vendors } = useCollection("/api/setup/vendors", onToast);
  const { rows: departments } = useCollection("/api/setup/departments", onToast);

  const [vendorId, setVendorId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [dueDate, setDueDate] = useState("");
  /* Keyed by department rather than a list of added lines.
     A delivery hits the departments it hits, and which ones is not a
     decision anybody should have to make twice — once by picking the
     department and again by remembering to add a row for it. The grid is
     the whole chart of departments; typing a cost against one is the whole
     interaction. */
  const [byDept, setByDept] = useState<Record<string, { cost: string; retail: string; pct: string }>>({});
  const [pay, setPay] = useState({ paidCash: "", paidCard: "", paidCheck: "", paidEft: "", checkNo: "", eftDate: "" });
  const [busy, setBusy] = useState(false);

  const untouched =
    !vendorId && !invoiceNo && !dueDate &&
    Object.values(byDept).every((d) => !d.cost && !d.retail && !d.pct) &&
    Object.values(pay).every((v) => !v);
  useDraft({
    form: "purchase",
    date,
    value: { vendorId, invoiceNo, dueDate, byDept, pay },
    blank: untouched,
    onRestore: (d) => {
      setVendorId(d.vendorId);
      setInvoiceNo(d.invoiceNo);
      setDueDate(d.dueDate);
      setByDept(d.byDept);
      setPay(d.pay);
    },
  });
  function startOver() {
    setVendorId("");
    setInvoiceNo("");
    setDueDate("");
    setByDept({});
    setPay({ paidCash: "", paidCard: "", paidCheck: "", paidEft: "", checkNo: "", eftDate: "" });
  }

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
  /* Cost, shelf price and margin are three views of two numbers, and a
     buyer thinks in whichever two they happen to know. Type a cost and the
     margin fills the shelf price; overtype the shelf price and the margin
     follows it; type the margin you want and the shelf price moves to
     suit. Whichever one was touched last is the one that stands.

     The margin is a box rather than a readout because "what do I have to
     charge to make thirty on this?" is the question actually being asked
     at the counter, and it was the one view you could not drive from. */
  const setDept = useCallback(
    (departmentId: string, patch: Partial<{ cost: string; retail: string; pct: string }>, from: "cost" | "retail" | "pct") => {
      setByDept((prev) => {
        const merged = { ...{ cost: "", retail: "", pct: "" }, ...prev[departmentId], ...patch };
        const cost = Number(merged.cost) || 0;

        // A margin of 100 would divide by zero on the way to a shelf price,
        // and a blank box is somebody mid-edit rather than a margin of none.
        const asked = merged.pct.trim() === "" ? null : Number(merged.pct);
        const usable = (n: number | null): n is number => n !== null && Number.isFinite(n) && n > 0 && n < 100;

        if (from === "retail") {
          // The shelf price is the claim; the margin reports what it means.
          const m = marginFromRetail(cost, Number(merged.retail) || 0);
          merged.pct = m === null ? "" : (m * 100).toFixed(1);
        } else if (from === "pct") {
          // Only ever drives the shelf price. Clearing the box must leave it
          // cleared — filling it back in from the department's default makes
          // a field nobody can empty.
          if (usable(asked) && cost > 0) merged.retail = String(retailFromCost(cost, asked / 100));
        } else {
          // A cost was typed. Use the margin on the row if there is one, and
          // the department's standing margin if there is not.
          const standing = marginOf(departmentId) * 100;
          const pct = usable(asked) ? asked : standing;
          if (cost > 0 && usable(pct)) {
            merged.retail = String(retailFromCost(cost, pct / 100));
            if (merged.pct.trim() === "") merged.pct = pct.toFixed(1);
          }
        }
        return { ...prev, [departmentId]: merged };
      });
    },
    [marginOf]
  );

  /* Only the departments somebody actually typed into. A chart of thirteen
     departments must not save thirteen zero-value lines against an invoice
     that touched two. */
  const lines: Line[] = useMemo(
    () =>
      Object.entries(byDept)
        .filter(([, v]) => (Number(v.cost) || 0) !== 0 || (Number(v.retail) || 0) !== 0)
        .map(([departmentId, v]) => ({ departmentId, cost: v.cost, retail: v.retail })),
    [byDept]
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
    const okSaved = await create({ date, vendorId, invoiceNo, dueDate: dueDate || null, lines, ...pay, ...payNums });
    setBusy(false);
    if (okSaved) {
      startOver();
      onToast("Purchase saved");
    }
  }

  return (
    <>
      {/* The day's total used to be a hero tile the height of six rows,
          saying one number that belongs on the heading of the thing it is
          the total of. */}
      {/* A form, not a dashboard. Stretched across a wide monitor the
          department grid put its three number columns a foot from their
          own labels, and the eye had to travel the desk to read a row. */}
      <div className="card buy-card">
        <div className="card-head">
          <h3>Purchases</h3>
          <span className="count-pill">{rows.length}</span>
          <span className="head-total">{money(dayTotal)}</span>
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
            <div className="form-field">
              <label>
                Due date<span className="hint">Blank for paid on delivery</span>
              </label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          {/* Every department, quiet until you reach for it.

              A chart of thirteen departments drawn as thirteen pairs of
              input boxes is a wall, and most invoices touch two of them.
              So the grid is the chart — nothing to add, nothing to pick —
              and the boxes only draw themselves under the cursor or under
              a cursor's worth of attention. What is typed stays visible
              either way: it is the chrome that hides, not the numbers. */}
          <div className="dept-grid">
            <div className="dept-head">
              <span>Department</span>
              <span>Cost</span>
              <span>Retail</span>
              <span>%</span>
            </div>
            {departments.map((d) => {
              const id = String(d.id);
              const v = byDept[id] ?? { cost: "", retail: "" };
              const typed = v.cost !== "" || v.retail !== "";
              const standing = marginOf(id);
              return (
                <div className={`dept-row${typed ? " on" : ""}`} key={id}>
                  <span className="dept-name">{String(d.name)}</span>
                  <input
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    className="no-spin"
                    aria-label={`Cost for ${String(d.name)}`}
                    value={v.cost}
                    onChange={(e) => setDept(id, { cost: e.target.value }, "cost")}
                  />
                  <input
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    className="no-spin"
                    aria-label={`Retail for ${String(d.name)}`}
                    value={v.retail}
                    onChange={(e) => setDept(id, { retail: e.target.value }, "retail")}
                  />
                  {/* Typed, not reported. "What do I charge to make thirty
                      on this?" is the question asked at the counter, and
                      the margin was the one view you could not drive from. */}
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    className="no-spin dept-pctbox"
                    aria-label={`Margin for ${String(d.name)}`}
                    placeholder={standing > 0 ? (standing * 100).toFixed(0) : "\u2014"}
                    value={v.pct}
                    onChange={(e) => setDept(id, { pct: e.target.value }, "pct")}
                  />
                </div>
              );
            })}
          </div>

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
                  /* Reaching for a tender box means "this is where the rest
                     of it went", so the rest of it is what lands in the
                     box. Pay half in cash and click Check and Check holds
                     the balance — which is the whole of what anybody ever
                     typed into the second box by hand.

                     Only into an empty one, and the text is selected, so
                     this never overwrites a figure and never costs more
                     than one keystroke to ignore. */
                  onFocus={(e) => {
                    const already = Number(pay[key]) || 0;
                    if (already !== 0) return;
                    const rest = Math.round((totals.cost - paidTotal(payNums)) * 100) / 100;
                    if (rest <= 0) return;
                    setPay((x) => ({ ...x, [key]: String(rest) }));
                    const el = e.currentTarget;
                    // After React has put the value in, or there is nothing
                    // to select yet.
                    requestAnimationFrame(() => el.select());
                  }}
                  onChange={(e) => setPay((x) => ({ ...x, [key]: e.target.value }))}
                />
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

          <DraftNote show={!untouched} what="purchase" onDiscard={startOver} />
          <div className="action-bar" style={{ padding: "10px 0 0" }}>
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
