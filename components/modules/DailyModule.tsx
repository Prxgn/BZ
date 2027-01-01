"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isRouteDate, routeParam, writeRoute } from "@/lib/hashRoute";
import { DayPicker } from "./DayPicker";
import { CrudPanel, RowActs, money, todayStr, useCollection, type Row } from "./common";
import { RecordBar, useRecordForm } from "../useRecordForm";
import { DaySheet } from "./DaySheet";
import { cashPaid, marginFromRetail, owing, paidTotal, purchaseTotals, retailFromCost, tenderOffer, tenderTyped, type TenderOffer } from "@/lib/modules/purchase";
import { cashExpenses } from "@/lib/modules/daySheet";
import { compareDepartments, departmentCode } from "@/lib/modules/departments";
import { FuelDeliveryPanel } from "./FuelDelivery";
import { REGISTER_FILLS_DAILY } from "@/lib/register/dailyLink";
import { RegisterFigures } from "./RegisterFigures";
import { VendorPicker } from "./VendorPicker";
import { NO_DAYS, readDaysWith, type DayKind, type DaysWith } from "@/lib/modules/daysWith";
import { addDays } from "@/lib/lottery/logic";

const TABS = ["sale", "purchase", "expense", "fuel"] as const;

export function DailyModule({ onToast, onSetup }: { onToast: (m: string) => void; onSetup?: () => void }) {
  /* Picked up from the address bar, so a reload — or a phone that dropped
     the tab — comes back to the same tab and the same day. This component
     is never rendered on the server (the shell picks it after mount), so
     reading the hash in the initialiser cannot mismatch anything. */
  const [tab, setTab] = useState<string>(() => {
    const t = routeParam("tab");
    return t && (TABS as readonly string[]).includes(t) ? t : "sale";
  });
  const [date, setDate] = useState(() => {
    const d = routeParam("date");
    return isRouteDate(d) ? d : todayStr();
  });
  useEffect(() => {
    writeRoute("daily", { tab, date });
  }, [tab, date]);
  /** Bumped when the register's figures are brought onto the close-out. */
  const [filled, setFilled] = useState(0);

  /* Which days on the strip have something on them, for the tab in view.
     The window is the strip's own: a week back and two days on. */
  const [daysWith, setDaysWith] = useState<DaysWith>(NO_DAYS);
  const from = addDays(date, -7);
  const to = addDays(date, 2);
  /* Asked again whenever `look` is bumped. */
  const [look, setLook] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/daily/days?from=${from}&to=${to}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        // A slower answer for a day already left must not repaint the strip.
        if (live && body) setDaysWith(readDaysWith(body));
      })
      .catch(() => {
        /* The shading is a hint. A strip that cannot fetch it is the strip
           as it always was, and that is not worth a message. */
      });
    return () => {
      live = false;
    };
  }, [from, to, look]);
  /* Everything on Daily saves itself a moment after it is typed, and each
     panel does that its own way. Rather than thread a callback through all
     of them, the strip looks again once the typing has stopped and the
     save has had time to land. */
  const again = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useCallback(() => {
    if (again.current) clearTimeout(again.current);
    again.current = setTimeout(() => setLook((n) => n + 1), 2500);
  }, []);
  useEffect(() => () => void (again.current && clearTimeout(again.current)), []);
  const shaded = useMemo(() => new Set(daysWith[tab as DayKind] ?? []), [daysWith, tab]);

  return (
    <div className="daily-watch" onChangeCapture={touched} onClickCapture={touched} onBlurCapture={touched}>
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
        <DayPicker date={date} onChange={setDate} filled={shaded} />
      </div>

      {tab === "sale" && (
        <>
          {/* The register's figures for this day, if it rang any. The sheet
              is re-read after they are brought over, by giving it a new key:
              it holds its own copy of the day and would otherwise go on
              showing what it had. */}
          {/* Not shown while the register is kept apart from Daily
              (lib/register/dailyLink.ts): nothing is even asked of the
              register for this day. */}
          {REGISTER_FILLS_DAILY && <RegisterFigures date={date} onToast={onToast} onApplied={() => setFilled((n) => n + 1)} />}
          <DaySheet key={`${date}-${filled}`} date={date} onToast={onToast} onSetup={onSetup} />
        </>
      )}
      {tab === "purchase" && <Purchases date={date} onToast={onToast} />}
      {tab === "expense" && (
        <ExpensePanel date={date} onToast={onToast} />
      )}
      {tab === "fuel" && <FuelDeliveryPanel date={date} onToast={onToast} />}
    </div>
  );
}

/* ---------------- Expenses (needs the account list) ---------------- */

function ExpensePanel({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows: accounts } = useCollection("/api/setup/accounts", onToast);

  return (
    <CrudPanel
      title="Expenses"
      endpoint={`/api/daily/expenses?date=${date}`}
      date={date}
      onToast={onToast}
      emptyText="No expenses recorded for this day."
      /* The cash beside the total, as Purchases says it: it is the part the
         close-out counts as paid out. */
      headTotal={(rows) => (
        <>
          {cashExpenses(rows) > 0 && <span className="head-cash">Cash: {money(cashExpenses(rows))}</span>}
          {money(rows.reduce((t, r) => t + (Number(r.amount) || 0), 0))}
        </>
      )}
      defaults={{ date, tender: "cash" }}
      required={["amount"]}
      fields={[
        { key: "date", label: "Date", type: "date" },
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
        {
          key: "reference",
          label: "Check # / reference",
          hint: "Required when paid by check — it is what matches the bank statement",
        },
        { key: "eftDate", label: "EFT date", type: "date", hint: "Required when paid by EFT — the day it clears" },
      ]}
      /* A check without its number and an EFT without its date are the
         two things the bank screen cannot reconcile. The server refuses
         them too; this says so before the save is tried. */
      also={(v) =>
        v.tender === "check" && !String(v.reference ?? "").trim()
          ? "the check number"
          : v.tender === "eft" && !v.eftDate
            ? "the EFT date"
            : null
      }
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

interface Dept {
  cost: string;
  retail: string;
  pct: string;
}

interface PurchaseForm {
  date: string;
  vendorId: string;
  invoiceNo: string;
  dueDate: string;
  /* Keyed by department rather than a list of added lines.
     A delivery hits the departments it hits, and which ones is not a
     decision anybody should have to make twice — once by picking the
     department and again by remembering to add a row for it. The grid is
     the whole chart of departments; typing a cost against one is the whole
     interaction. */
  byDept: Record<string, Dept>;
  /** Lines the grid has no row for. Carried, so an edit cannot drop them. */
  others: { departmentId: string | null; cost: number; retail: number }[];
  pay: { paidCash: string; paidCard: string; paidCheck: string; paidEft: string; checkNo: string; eftDate: string };
  /** The balance the form put into a payment box by itself, while it is
      still untouched. Never sent: it is about the screen, not the invoice. */
  offer?: TenderOffer | null;
}

/* Only the departments somebody actually typed into. A chart of thirteen
   departments must not save thirteen zero-value lines against an invoice
   that touched two. */
function purchaseLines(f: PurchaseForm) {
  return [
    ...Object.entries(f.byDept)
      .map(([departmentId, v]) => ({ departmentId: departmentId as string | null, cost: Number(v.cost) || 0, retail: Number(v.retail) || 0 }))
      .filter((l) => l.cost !== 0 || l.retail !== 0),
    ...f.others,
  ];
}

const typed = (n: unknown) => (Number(n) ? String(n) : "");

/** A purchase on file, back in the boxes it was typed into. */
function purchaseForm(r: Row): PurchaseForm {
  const byDept: Record<string, Dept> = {};
  const others: PurchaseForm["others"] = [];
  for (const l of (r.lines as PurchaseForm["others"]) ?? []) {
    if (!l.departmentId || byDept[l.departmentId]) {
      others.push({ departmentId: l.departmentId, cost: l.cost, retail: l.retail });
      continue;
    }
    const m = marginFromRetail(l.cost, l.retail);
    byDept[l.departmentId] = { cost: typed(l.cost), retail: typed(l.retail), pct: m === null ? "" : (m * 100).toFixed(1) };
  }
  return {
    date: String(r.date),
    vendorId: String(r.vendorId ?? ""),
    invoiceNo: String(r.invoiceNo ?? ""),
    dueDate: String(r.dueDate ?? ""),
    byDept,
    others,
    pay: {
      paidCash: typed(r.paidCash),
      paidCard: typed(r.paidCard),
      paidCheck: typed(r.paidCheck),
      paidEft: typed(r.paidEft),
      checkNo: String(r.checkNo ?? ""),
      eftDate: String(r.eftDate ?? ""),
    },
  };
}

function Purchases({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows, loading, remove, reload } = useCollection(`/api/daily/purchases?date=${date}`, onToast);
  const { rows: vendors, reload: reloadVendors } = useCollection("/api/setup/vendors", onToast);
  const { rows: allDepartments } = useCollection("/api/setup/departments", onToast);
  /* The same order as the close-out and Setup, which is the register's own.
     An invoice is coded against the chart the terminal report prints, and
     two screens listing that chart differently means hunting for every
     line twice a day. */
  const departments = useMemo(
    () =>
      [...allDepartments].sort((a, b) =>
        compareDepartments(
          { name: String(a.name), code: String(a.code ?? ""), sortOrder: Number(a.sortOrder) || 0 },
          { name: String(b.name), code: String(b.code ?? ""), sortOrder: Number(b.sortOrder) || 0 }
        )
      ),
    [allDepartments]
  );

  /* It files itself once there is a cost on it. An invoice with no cost is
     somebody still finding their place on the paper. */
  const rec = useRecordForm<PurchaseForm>({
    form: "purchase",
    endpoint: "/api/daily/purchases",
    date,
    empty: () => ({
      date,
      vendorId: "",
      invoiceNo: "",
      dueDate: "",
      byDept: {},
      others: [],
      pay: { paidCash: "", paidCard: "", paidCheck: "", paidEft: "", checkNo: "", eftDate: "" },
    }),
    isBlank: (f) =>
      !f.vendorId && !f.invoiceNo && !f.dueDate && f.others.length === 0 &&
      Object.values(f.byDept).every((d) => !d.cost && !d.retail && !d.pct) &&
      Object.values(f.pay).every((v) => !v),
    missing: (f) => {
      if (!purchaseLines(f).some((l) => l.cost !== 0)) return "a cost against a department";
      if (!f.date) return "a date";
      // The same rule the server applies, said before the save is tried.
      if (Number(f.pay.paidCheck) > 0 && !f.pay.checkNo.trim()) return "the check number";
      if (Number(f.pay.paidEft) > 0 && !f.pay.eftDate) return "the EFT date";
      return null;
    },
    toBody: (f) => ({
      date: f.date,
      vendorId: f.vendorId,
      invoiceNo: f.invoiceNo,
      dueDate: f.dueDate || null,
      lines: purchaseLines(f),
      ...f.pay,
    }),
    onFiled: () => void reload(),
    onToast,
  });
  const { vendorId, invoiceNo, dueDate, byDept, pay } = rec.value;
  const set = (patch: Partial<PurchaseForm>) => rec.setValue((f) => ({ ...f, ...patch }));
  const setPay = (patch: Partial<PurchaseForm["pay"]>) => rec.setValue((f) => ({ ...f, pay: { ...f.pay, ...patch } }));
  /* With the payment boxes, and in the same write: the offer belongs to the
     invoice on screen, so opening another one, or a blank one, starts with
     none. Kept beside the form it would outlive the invoice it was made
     for and take a figure out of the next one. */
  const offer = rec.value.offer ?? null;
  const setPayOffer = (patch: Partial<PurchaseForm["pay"]>, next: TenderOffer | null) =>
    rec.setValue((f) => ({ ...f, pay: { ...f.pay, ...patch }, offer: next }));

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
  const setDept = (departmentId: string, patch: Partial<Dept>, from: keyof Dept) =>
    rec.setValue((f) => {
      const merged = { ...{ cost: "", retail: "", pct: "" }, ...f.byDept[departmentId], ...patch };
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
      return { ...f, byDept: { ...f.byDept, [departmentId]: merged } };
    });

  const totals = purchaseTotals(purchaseLines(rec.value));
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

  const dayTotal = useMemo(
    () =>
      rows.reduce(
        (s, r) => s + ((r.lines as { cost: number }[]) ?? []).reduce((a, l) => a + l.cost, 0),
        0
      ),
    [rows]
  );
  const dayCash = useMemo(() => cashPaid(rows), [rows]);

  /* What this day's invoices have come to in each department, the one on
     screen included.

     The grid was a form and nothing else: you could key six invoices and
     still have no idea what the day had bought in tobacco without adding
     them up on paper. It is the same chart of departments the close-out
     sells against, so having the two figures on the same names is most of
     what anybody wants from either screen. */
  const boughtToday = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of rows) {
      // The invoice open in the form is counted from the boxes, not from
      // what is filed, so the column moves as it is typed rather than
      // jumping when it saves.
      if (r.id === rec.id) continue;
      for (const l of ((r.lines as { departmentId: string | null; cost: number }[]) ?? [])) {
        if (l.departmentId) out[l.departmentId] = (out[l.departmentId] ?? 0) + l.cost;
      }
    }
    for (const l of purchaseLines(rec.value)) {
      if (l.departmentId) out[l.departmentId] = (out[l.departmentId] ?? 0) + l.cost;
    }
    return out;
  }, [rows, rec.id, rec.value]);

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
          {/* What left the till, beside what was bought: the cash is the
              part the close-out counts as paid out, and the person closing
              looks for it here before they look there. */}
          <span className="head-total">
            {dayCash > 0 && <span className="head-cash">Cash: {money(dayCash)}</span>}
            {money(dayTotal)}
          </span>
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
                      <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
                        <td>{((r.vendor as Row | null)?.name as string) ?? "—"}</td>
                        <td>{String(r.invoiceNo || "—")}</td>
                        <td>{rls.length}</td>
                        <td>{money(rls.reduce((a, l) => a + l.cost, 0))}</td>
                        <RowActs
                          onEdit={() => rec.open(r.id, purchaseForm(r))}
                          onDelete={() => void remove(r.id).then((ok) => ok && rec.removed(r.id))}
                        />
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
              <VendorPicker vendors={vendors} value={vendorId} onChange={(id) => set({ vendorId: id })} reload={reloadVendors} onToast={onToast} />
            </div>
            <div className="form-field">
              <label>Invoice #</label>
              <input value={invoiceNo} onChange={(e) => set({ invoiceNo: e.target.value })} />
            </div>
            {/* It saves under this day by itself, so the day has to be
                something that can be put right without typing it again. */}
            <div className="form-field">
              <label>Date</label>
              <input type="date" value={rec.value.date} onChange={(e) => set({ date: e.target.value })} />
            </div>
            <div className="form-field">
              <label>
                Due date<span className="hint">Blank for paid on delivery</span>
              </label>
              <input type="date" value={dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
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
              <span className="dept-today">Day</span>
            </div>
            {departments.map((d) => {
              const id = String(d.id);
              const v = byDept[id] ?? { cost: "", retail: "", pct: "" };
              const on = v.cost !== "" || v.retail !== "";
              const standing = marginOf(id);
              return (
                <div className={`dept-row${on ? " on" : ""}`} key={id}>
                  <span className="dept-name">
                    {departmentCode(d.code as string) && (
                      <em className="cs-deptno">{departmentCode(d.code as string)}</em>
                    )}
                    {String(d.name)}
                  </span>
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
                  {/* Everything bought into this department today, this
                      invoice included. Blank rather than $0.00 where
                      nothing was: a column of zeroes is a wall, and the
                      figures that are there are the point of it. */}
                  <span className="dept-today">
                    {boughtToday[id] ? money(boughtToday[id]) : ""}
                  </span>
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
                    const made = tenderOffer(totals.cost, pay, key);
                    if (!made) return;
                    setPayOffer({ [key]: made.value }, made);
                    const el = e.currentTarget;
                    // After React has put the value in, or there is nothing
                    // to select yet.
                    requestAnimationFrame(() => el.select());
                  }}
                  /* An offer that was only passed over on the way to
                     another box is taken back when that box is typed in. */
                  onChange={(e) => {
                    const next = tenderTyped(pay, key, e.target.value, offer);
                    setPayOffer(next.patch, next.offer);
                  }}
                />
                {key === "paidCheck" && (
                  <input
                    className="pay-ref"
                    value={pay.checkNo}
                    placeholder="Check #"
                    onChange={(e) => setPay({ checkNo: e.target.value })}
                  />
                )}
                {key === "paidEft" && (
                  <input
                    className="pay-ref"
                    type="date"
                    value={pay.eftDate}
                    onChange={(e) => setPay({ eftDate: e.target.value })}
                  />
                )}
              </div>
            ))}
            <p className="footer-note">
              Nothing has to be settled today — an invoice left on account just shows what is owed.
            </p>
          </div>

          <RecordBar rec={rec} what="purchase" />
          {departments.length === 0 && (
            <p className="helper-inline">Add departments in Setup first so purchases can be categorized.</p>
          )}
        </div>
      </div>
    </>
  );
}
