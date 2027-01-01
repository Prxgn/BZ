"use client";

import { useMemo, useState } from "react";
import type { PriceUpdate, ReceivedItem } from "@/lib/invoices/receiving";
import { money, todayStr, useCollection, type Row } from "../common";
import { DayPicker } from "../DayPicker";
import { PriceUpdates } from "./PriceUpdates";
import { ScanInvoices } from "./ScanInvoices";

type Tab = "scan" | "prices" | "received" | "filed";

/**
 * Invoices: photograph the paper, agree the lines, record it.
 *
 * What comes out is the purchase under Daily, the stock that came in, and a
 * question for every cost that moved.
 */
export function InvoiceModule({ onToast, onCountsChanged }: { onToast: (m: string) => void; onCountsChanged?: () => void }) {
  const [tab, setTab] = useState<Tab>("scan");
  const prices = useCollection("/api/invoices/prices", onToast);
  const received = useCollection("/api/invoices/received", onToast);
  /* The day Recorded invoices is open on. Null is the latest sixty, whatever
     their dates; a day asks the server for that day's, all of them. */
  const [filedDay, setFiledDay] = useState<string | null>(null);
  const filed = useCollection(filedDay ? `/api/invoices?date=${filedDay}` : "/api/invoices", onToast);
  const filedDays = useCollection("/api/invoices?days=1", onToast);
  const updates = prices.rows as unknown as PriceUpdate[];

  const changed = () => {
    void prices.reload();
    void received.reload();
    void filed.reload();
    void filedDays.reload();
    onCountsChanged?.();
  };

  return (
    <>
      <div className="pill-tabs">
        {(
          [
            ["scan", "Scan", 0],
            ["prices", "Price updates", updates.length],
            ["received", "Received", 0],
            ["filed", "Recorded invoices", 0],
          ] as const
        ).map(([id, label, n]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
            {n > 0 && <span className="count-pill inv-tabcount">{n}</span>}
          </button>
        ))}
      </div>

      {/* Hidden rather than unmounted: a page takes a minute to read, and
          looking something up in Received must not throw the reading away. */}
      <div hidden={tab !== "scan"}>
        <ScanInvoices onToast={onToast} onRecorded={changed} onSeePrices={() => setTab("prices")} />
      </div>
      {tab === "prices" && <PriceUpdates rows={updates} loading={prices.loading} onToast={onToast} onAnswered={changed} />}
      {tab === "received" && <Received rows={received.rows as unknown as ReceivedItem[]} loading={received.loading} />}
      {tab === "filed" && (
        <Filed rows={filed.rows} loading={filed.loading} day={filedDay} onDay={setFiledDay} days={filedDays.rows} onToast={onToast} onChanged={changed} />
      )}
    </>
  );
}

const day = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}/${d.slice(2, 4)}` : "—");
const count = (n: number) => n.toLocaleString("en-US");

/* ---------------- What came in, and when ---------------- */

function Received({ rows, loading }: { rows: ReceivedItem[]; loading: boolean }) {
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = find.trim().toLowerCase();
  const hits = rows.filter(
    (r) => !q || [r.description, r.upc, r.department, ...r.got.flatMap((g) => [g.vendor, g.invoiceNo])].join(" ").toLowerCase().includes(q)
  );
  return (
    <div className="card">
      <div className="card-head">
        <h3>Received stock</h3>
        <span className="count-pill">{rows.length}</span>
      </div>
      <div className="card-body">
        <div className="form-field" style={{ marginBottom: 0 }}>
          <label htmlFor="inv-find">
            Find an item<span className="hint">By name, UPC, department, vendor or invoice number. Counts are single units.</span>
          </label>
          <input id="inv-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
      </div>
      <div className="card-body tight">
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">Nothing received yet. Items appear here once an invoice is recorded.</div>
        ) : hits.length === 0 ? (
          <div className="empty-state">Nothing matches that.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table inv-received">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Last came in</th>
                  <th>Last count</th>
                  <th className="inv-x">Deliveries</th>
                  <th>Units in all</th>
                </tr>
              </thead>
              <tbody>
                {hits.slice(0, 300).map((r) => (
                  <ReceivedRow key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hits.length > 300 && <div className="empty-state">Showing 300 of {hits.length}. Search to narrow it down.</div>}
      </div>
    </div>
  );
}

function ReceivedRow({ r, open, onToggle }: { r: ReceivedItem; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr>
        <td className="inv-wrap">
          <button className="inv-open" aria-expanded={open} onClick={onToggle}>
            {r.description || r.upc}
          </button>
          <span className="hint">{[r.department, r.upc].filter(Boolean).join(" · ")}</span>
        </td>
        <td>{day(r.got[0].date)}</td>
        <td>{count(r.got[0].units)}</td>
        <td className="inv-x">{r.got.length}</td>
        <td>
          <strong>{count(r.units)}</strong>
        </td>
      </tr>
      {open &&
        r.got.map((g, i) => (
          <tr key={i} className="inv-sub">
            <td className="inv-wrap">
              {g.vendor || "—"} {g.invoiceNo && `#${g.invoiceNo}`}
              <span className="hint">
                {money(g.unitCost)} each{r.packSize > 1 ? `, ${money(g.unitCost * r.packSize)} a case of ${r.packSize}` : ""}
              </span>
            </td>
            <td>{day(g.date)}</td>
            <td>{count(g.units)}</td>
            <td className="inv-x" />
            <td />
          </tr>
        ))}
    </>
  );
}

/* ---------------- Recorded invoices ---------------- */

function Filed({
  rows,
  loading,
  day: picked,
  onDay,
  days,
  onToast,
  onChanged,
}: {
  rows: Row[];
  loading: boolean;
  /** The day being looked at, or null for the latest whatever their dates. */
  day: string | null;
  onDay: (d: string | null) => void;
  /** The days that have an invoice, to shade on the strip. */
  days: Row[];
  onToast: (m: string) => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const filled = useMemo(() => new Set(days.map((d) => String(d.date))), [days]);
  const total = rows.reduce((a, r) => a + (Number(r.total) || 0), 0);

  async function remove(id: string) {
    // It takes the purchase under Daily with it, payments and all, so it is
    // asked twice.
    if (sure !== id) return setSure(id);
    setSure(null);
    const res = await fetch(`/api/invoices?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return onToast("That invoice was not deleted. Try again.");
    onToast("Invoice deleted, with its purchase under Daily");
    onChanged();
  }

  return (
    <>
    {/* By the date printed on the invoice, on the same strip of days as
        Daily. Days that have one are shaded, so the strip is also a map. */}
    <div className="module-toolbar">
      <div className="pill-tabs" style={{ marginBottom: 0 }}>
        <button className={picked === null ? "active" : ""} onClick={() => onDay(null)}>
          Latest
        </button>
        <button className={picked !== null ? "active" : ""} onClick={() => onDay(picked ?? todayStr())}>
          By day
        </button>
      </div>
      {picked !== null && <DayPicker date={picked} onChange={onDay} label="Invoice date" filled={filled} />}
    </div>
    <div className="card">
      <div className="card-head">
        <h3>{picked === null ? "Recorded invoices" : `Invoices dated ${day(picked)}`}</h3>
        <span className="row-value">
          {picked !== null && rows.length > 0 ? `${money(total)} · ` : ""}
          <span className="count-pill">{rows.length}</span>
        </span>
      </div>
      <div className="card-body tight">
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">{picked === null ? "No invoices recorded yet." : "No invoice is dated this day. Shaded days on the strip have one."}</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Invoice #</th>
                  <th>Date</th>
                  <th>Lines</th>
                  <th>Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const lines = (r.lines as { id: string; description: string; upc: string; quantity: number; unitCost: number; extended: number }[]) ?? [];
                  return [
                    <tr key={r.id}>
                      <td className="inv-wrap">
                        <button className="inv-open" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {((r.vendor as Row | null)?.name as string) ?? "No vendor"}
                        </button>
                      </td>
                      <td>{String(r.invoiceNo || "—")}</td>
                      <td>{day(String(r.invoiceDate))}</td>
                      <td>{lines.length}</td>
                      <td>{money(Number(r.total))}</td>
                      <td className="row-edit">
                        <button className={`btn btn-sm ${sure === r.id ? "btn-danger" : "btn-ghost"}`} onClick={() => void remove(r.id)}>
                          {sure === r.id ? "Delete it and its purchase?" : "Delete"}
                        </button>
                      </td>
                    </tr>,
                    ...(open === r.id
                      ? lines.map((l) => (
                          <tr key={l.id} className="inv-sub">
                            <td className="inv-wrap">{l.description || l.upc}</td>
                            <td>{l.upc}</td>
                            <td colSpan={2}>{l.quantity > 0 ? `${count(l.quantity)} units at ${money(l.unitCost)}` : "charge"}</td>
                            <td>{money(l.extended)}</td>
                            <td />
                          </tr>
                        ))
                      : []),
                  ];
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
