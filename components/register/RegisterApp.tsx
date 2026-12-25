"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { newRecordId } from "@/lib/recordId";
import { todayStr } from "@/lib/lottery/logic";
import {
  bornOnOrBefore,
  cartTotals,
  changeCents,
  dueCents,
  fmt,
  lineCents,
  padCents,
  paidCents,
  quickCash,
  type CartLine,
  type Rates,
  type TaxClass,
  type Tender,
  type TenderKind,
} from "@/lib/register/cart";

const CameraScanner = dynamic(() => import("../lottery/CameraScanner").then((m) => m.CameraScanner), { ssr: false });

// The register.
//
// One screen, used standing up with a customer waiting. What is being sold
// on the left, how to ring it on the right, how it is paid along the
// bottom. Nothing scrolls except a long sale, nothing needs a keyboard,
// and nothing is more than one tap from where the hand already is.
//
// The price is typed the way a till takes it — 1 2 5 is $1.25 — and then
// the department is tapped. A scanner needs nothing: it types the barcode
// and presses Enter into a box that always has the focus.
//
// The total on screen is worked out here so it moves as lines are rung,
// with the same arithmetic the server uses (lib/register/cart). What is
// stored is the server's figure, never this one.

interface Dept {
  id: string;
  name: string;
  code: string;
  taxClass: TaxClass;
  negative: boolean;
  minAge: number;
}

interface Boot {
  storeName: string;
  rates: Rates;
  inclusive: boolean;
  departments: Dept[];
  cashier: string;
  role: "OWNER" | "CLERK";
}

type Line = CartLine & { minAge: number };

interface Done {
  number: number;
  totalCents: number;
  subtotalCents: number;
  taxCents: number;
  changeCents: number;
  lines: Line[];
  tenders: Tender[];
  at: string;
}

interface JournalRow {
  id: string;
  number: number;
  total: number;
  status: string;
  cashier: string;
  createdAt: string;
  lines: { description: string; qty: number; amount: number }[];
  tenders: { kind: string; amount: number }[];
}

interface DayTotals {
  sales: number;
  voids: number;
  noSales: number;
  totalCents: number;
  taxCents: number;
  tenders: Record<TenderKind, number>;
}

const TENDER_LABEL: Record<TenderKind, string> = { cash: "Cash", card: "Card", ebt: "EBT", check: "Check" };

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string; status: number }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection.", status: 0 };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work.", status: res.status };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function RegisterApp({ visitingFrom }: { visitingFrom: string | null }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootWhy, setBootWhy] = useState<string | null>(null);

  const [lines, setLines] = useState<Line[]>([]);
  const [tenders, setTenders] = useState<Tender[]>([]);
  /** Digits on the pad, as typed: "125" is $1.25. */
  const [entry, setEntry] = useState("");
  const [qty, setQty] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  /** The id this sale will be saved under. Chosen before it is sent, so a
      retry after a dropped connection is the same sale, not a second one. */
  const [saleId, setSaleId] = useState(() => newRecordId());

  const [ageOk, setAgeOk] = useState(false);
  const [agePrompt, setAgePrompt] = useState<Line | null>(null);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<{ text: string; bad: boolean } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [unsaved, setUnsaved] = useState<Tender[] | null>(null);

  const [journal, setJournal] = useState<{ rows: JournalRow[]; day: DayTotals | null } | null>(null);
  const [pinFor, setPinFor] = useState<JournalRow | null>(null);
  const [pin, setPin] = useState("");
  const [camera, setCamera] = useState(false);

  const [code, setCode] = useState("");
  const date = todayStr();

  /* The scan box keeps the focus, so a scanner — which is a keyboard that
     types a barcode and presses Enter — always lands in it. inputMode none
     keeps a tablet from throwing its on-screen keyboard up over the till
     every time that happens. */
  const refocus = useCallback(() => {
    // Found by id rather than held in a ref: this is called from every key
    // on the till, and a ref read from that many handlers is one the
    // compiler cannot prove is never read during a render.
    requestAnimationFrame(() => document.getElementById("reg-scan")?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    void (async () => {
      const r = await api<Boot>("/api/register/boot");
      if (r.ok) setBoot(r.body);
      else setBootWhy(r.why);
      refocus();
    })();
  }, [refocus]);

  const note = useCallback((text: string, bad = false) => setSay({ text, bad }), []);

  const totals = useMemo(
    () => cartTotals(lines, boot?.rates ?? { standard: 0, food: 0 }, boot?.inclusive ?? false),
    [lines, boot]
  );
  const due = dueCents(totals.totalCents, tenders);
  const entryCents = padCents(entry);

  /* ---------------- ringing ---------------- */

  const push = useCallback((l: Line) => {
    setDone(null);
    setLines((ls) => {
      // The same thing scanned again is one more of it, not a second line.
      const same = ls.find((x) => x.itemId && x.itemId === l.itemId && x.unitCents === l.unitCents);
      if (same) return ls.map((x) => (x === same ? { ...x, qty: x.qty + l.qty } : x));
      return [...ls, l];
    });
    setEntry("");
    setQty(1);
    setSay(null);
  }, []);

  const add = useCallback(
    (l: Line) => {
      // Tobacco, alcohol, lottery: asked once per sale, before the first
      // such line goes on, so the question is never a surprise at the end.
      if (l.minAge > 0 && !ageOk) return setAgePrompt(l);
      push(l);
    },
    [ageOk, push]
  );

  function ringDepartment(d: Dept) {
    if (entryCents <= 0) return note(`Type the price, then tap ${d.name}.`, true);
    add({
      key: newRecordId(),
      description: d.name,
      departmentId: d.id,
      itemId: null,
      upc: "",
      qty,
      unitCents: entryCents,
      taxClass: d.taxClass,
      negative: d.negative,
      restricted: d.minAge > 0,
      minAge: d.minAge,
    });
    refocus();
  }

  async function scan(raw: string) {
    const c = raw.trim();
    setCode("");
    if (!c) return;
    const r = await api<{ item: { id: string; upc: string; description: string; unitCents: number; departmentId: string | null; taxClass: TaxClass; minAge: number } | null }>(
      `/api/register/lookup?code=${encodeURIComponent(c)}`
    );
    refocus();
    if (!r.ok) return note(r.why, true);
    const item = r.body.item;
    if (!item) return note(`${c} isn't in the price book. Type the price and tap its department.`, true);
    // No price on file: a typed one stands in for it, rather than ringing $0.00.
    const unitCents = item.unitCents > 0 ? item.unitCents : entryCents;
    if (unitCents <= 0) return note(`${item.description || c} has no price on file. Type one, then scan it again.`, true);
    const dept = boot?.departments.find((d) => d.id === item.departmentId);
    add({
      key: newRecordId(),
      description: item.description || c,
      departmentId: item.departmentId,
      itemId: item.id,
      upc: item.upc,
      qty,
      unitCents,
      taxClass: item.taxClass,
      negative: Boolean(dept?.negative),
      restricted: item.minAge > 0,
      minAge: item.minAge,
    });
  }

  const bump = (key: string, by: number) =>
    setLines((ls) => ls.flatMap((l) => (l.key !== key ? [l] : l.qty + by <= 0 ? [] : [{ ...l, qty: l.qty + by }])));

  function clearSale() {
    setLines([]);
    setTenders([]);
    setEntry("");
    setQty(1);
    setSelected(null);
    setAgeOk(false);
    setUnsaved(null);
    setSay(null);
    refocus();
  }

  /* ---------------- paying ---------------- */

  async function complete(paid: Tender[]) {
    setBusy(true);
    const r = await api<{ sale: { number: number; subtotalCents: number; taxCents: number; totalCents: number; changeCents: number } }>(
      "/api/register/sales",
      post({
        id: saleId,
        date,
        ageChecked: ageOk,
        lines: lines.map((l) => ({ description: l.description, departmentId: l.departmentId, itemId: l.itemId, qty: l.qty, unitCents: l.unitCents })),
        tenders: paid,
      })
    );
    setBusy(false);
    if (!r.ok) {
      /* Not saved. The sale stays on the screen exactly as it was, and the
         same id goes again on retry — so a dropped connection can neither
         lose the sale nor ring it twice. No change is shown: money must not
         leave the drawer for a sale the books do not have. */
      setUnsaved(paid);
      return note(r.status === 0 ? "No connection — the sale is NOT saved yet. Press Try again." : r.why, true);
    }
    const s = r.body.sale;
    setDone({ ...s, lines, tenders: paid, at: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) });
    setLines([]);
    setTenders([]);
    setEntry("");
    setQty(1);
    setSelected(null);
    setAgeOk(false);
    setUnsaved(null);
    setSay(null);
    setSaleId(newRecordId());
    refocus();
  }

  function tender(kind: TenderKind, cents?: number) {
    if (lines.length === 0) return note("Nothing has been rung.", true);
    if (busy) return;
    // What was typed, or else what is owed. A card can never be for more
    // than is left: only cash makes change.
    let amount = cents ?? (entryCents > 0 ? entryCents : due);
    if (kind !== "cash") amount = Math.min(amount, due);
    if (amount <= 0) return;
    const next = [...tenders, { kind, cents: amount }];
    setEntry("");
    if (paidCents(next) >= totals.totalCents) return void complete(next);
    setTenders(next);
    note(`${fmt(amount)} ${TENDER_LABEL[kind].toLowerCase()} taken. ${fmt(totals.totalCents - paidCents(next))} still due.`);
    refocus();
  }

  /* ---------------- journal, void, no sale ---------------- */

  async function openJournal() {
    const [rows, day] = await Promise.all([
      api<{ rows: JournalRow[] }>(`/api/register/sales?date=${date}`),
      api<{ day: DayTotals }>(`/api/register/day?date=${date}`),
    ]);
    if (!rows.ok) return note(rows.why, true);
    setJournal({ rows: rows.body.rows, day: day.ok ? day.body.day : null });
  }

  async function voidSale(row: JournalRow, withPin?: string) {
    const r = await api<{ number: number }>(`/api/register/sales/${row.id}/void`, post({ pin: withPin }));
    if (!r.ok) {
      // A clerk needs the manager PIN; an owner's login does not.
      if (r.status === 403 || r.status === 409) {
        setPinFor(row);
        if (withPin !== undefined) note(r.why, true);
        return;
      }
      return note(r.why, true);
    }
    setPinFor(null);
    setPin("");
    note(`Receipt ${row.number} voided.`);
    void openJournal();
  }

  async function noSale() {
    const r = await api<{ count: number }>("/api/register/events", post({ date }));
    note(r.ok ? `No sale logged (${r.body.count} today).` : r.why, !r.ok);
    refocus();
  }

  /* ---------------- render ---------------- */

  if (bootWhy) {
    return (
      <div className="reg reg-wait">
        <p>{bootWhy}</p>
        <button className="reg-key reg-go" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }
  if (!boot) return <div className="reg reg-wait">Opening the register…</div>;

  const paid = paidCents(tenders);
  const payout = totals.totalCents < 0;

  return (
    <div className="reg" onClick={refocus}>
      <header className="reg-top">
        <span className="reg-store">
          {boot.storeName}
          {visitingFrom && <em className="reg-visiting">not {visitingFrom} — you are ringing sales in this store</em>}
        </span>
        <span className="reg-who">{boot.cashier}</span>
        <button className="reg-link" onClick={() => void openJournal()}>
          Receipts
        </button>
        <button className="reg-link" onClick={() => void noSale()}>
          No sale
        </button>
        <Link className="reg-link" href="/">
          Back office
        </Link>
      </header>

      <main className="reg-main">
        {/* What is being sold. */}
        <section className="reg-sale" aria-label="This sale">
          {done && lines.length === 0 ? (
            <div className="reg-done">
              <span className="reg-done-k">{done.changeCents > 0 ? "Change due" : done.totalCents < 0 ? "Paid out" : "Paid"}</span>
              <span className="reg-done-v">{fmt(done.changeCents > 0 ? done.changeCents : Math.abs(done.totalCents))}</span>
              <span className="reg-done-s">
                Receipt {done.number} · {fmt(done.totalCents)} · {done.at}
              </span>
              <button className="reg-key" onClick={() => window.print()}>
                Print receipt
              </button>
            </div>
          ) : lines.length === 0 ? (
            <p className="reg-empty">Scan something, or type a price and tap its department.</p>
          ) : (
            <ul className="reg-lines">
              {lines.map((l) => (
                <li key={l.key} className={`reg-line${selected === l.key ? " on" : ""}`} onClick={() => setSelected(selected === l.key ? null : l.key)}>
                  <span className="reg-qty">{l.qty}</span>
                  <span className="reg-what">
                    {l.description}
                    {l.qty !== 1 && <em>{fmt(l.unitCents)} each</em>}
                  </span>
                  <span className={`reg-amt${l.negative ? " neg" : ""}`}>{fmt(lineCents(l))}</span>
                  {selected === l.key && (
                    <span className="reg-lineacts" onClick={(e) => e.stopPropagation()}>
                      <button className="reg-key" onClick={() => bump(l.key, -1)} aria-label={`One fewer ${l.description}`}>
                        −
                      </button>
                      <button className="reg-key" onClick={() => bump(l.key, 1)} aria-label={`One more ${l.description}`}>
                        +
                      </button>
                      <button className="reg-key reg-warn" onClick={() => bump(l.key, -l.qty)}>
                        Remove
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="reg-totals">
            <div>
              <span>Subtotal</span>
              <span>{fmt(totals.subtotalCents)}</span>
            </div>
            <div>
              <span>{boot.inclusive ? "Tax (in the prices)" : "Tax"}</span>
              <span>{fmt(totals.taxCents)}</span>
            </div>
            {paid > 0 && (
              <div>
                <span>Paid</span>
                <span>{fmt(paid)}</span>
              </div>
            )}
            <div className="reg-total">
              <span>{paid > 0 ? "Still due" : payout ? "Pay out" : "Total"}</span>
              <span>{fmt(paid > 0 ? due : Math.abs(totals.totalCents))}</span>
            </div>
          </div>
        </section>

        {/* How to ring it. */}
        <section className="reg-ring" aria-label="Ring up">
          <form
            className="reg-scan"
            onSubmit={(e) => {
              e.preventDefault();
              void scan(code);
            }}
          >
            <input
              id="reg-scan"
              value={code}
              inputMode="none"
              autoComplete="off"
              aria-label="Barcode"
              placeholder="Scan a barcode"
              onChange={(e) => setCode(e.target.value)}
            />
            <button type="button" className="reg-key" onClick={() => setCamera(true)} aria-label="Scan with the camera">
              Camera
            </button>
          </form>

          <div className={`reg-entry${say?.bad ? " bad" : ""}`} aria-live="polite">
            <span className="reg-entry-v">
              {qty !== 1 && <em>{qty} ×</em>} {fmt(entryCents)}
            </span>
            <span className="reg-entry-s">{say?.text ?? "Price, then department"}</span>
          </div>

          <div className="reg-depts">
            {boot.departments.map((d) => (
              <button key={d.id} className={`reg-key reg-dept${d.negative ? " neg" : ""}`} onClick={() => ringDepartment(d)}>
                {d.code && <em>{d.code}</em>}
                {d.name}
              </button>
            ))}
            {boot.departments.length === 0 && <p className="reg-empty">No departments yet. Tick them in Setup › Departments.</p>}
          </div>

          <div className="reg-pad">
            {["7", "8", "9", "4", "5", "6", "1", "2", "3", "00", "0"].map((k) => (
              <button key={k} className="reg-key" onClick={() => setEntry((e) => (e + k).replace(/^0+/, "").slice(0, 7))}>
                {k}
              </button>
            ))}
            <button className="reg-key" onClick={() => setEntry((e) => e.slice(0, -1))} aria-label="Delete the last digit">
              ⌫
            </button>
            {/* Quantity the way a till takes it: 3, then ×, then the item. */}
            <button
              className="reg-key reg-soft"
              onClick={() => {
                const n = parseInt(entry || "0", 10);
                if (n > 0 && n <= 999) {
                  setQty(n);
                  setEntry("");
                } else note("Type how many, then ×.", true);
              }}
            >
              × Qty
            </button>
            <button
              className="reg-key reg-soft"
              onClick={() => {
                setEntry("");
                setQty(1);
                setSay(null);
              }}
            >
              Clear
            </button>
            <button className="reg-key reg-warn" disabled={lines.length === 0 || busy} onClick={clearSale}>
              Void sale
            </button>
          </div>
        </section>
      </main>

      {/* How it is paid. */}
      <footer className="reg-pay">
        {unsaved ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete(unsaved)}>
            {busy ? "Saving…" : "Try again — the sale is not saved"}
          </button>
        ) : payout ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete([])}>
            Pay out {fmt(Math.abs(totals.totalCents))} cash
          </button>
        ) : lines.length > 0 && totals.totalCents === 0 ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete([])}>
            Finish — nothing to pay
          </button>
        ) : (
          <>
            {entryCents > 0 && lines.length > 0 ? (
              <button className="reg-key reg-go" disabled={busy} onClick={() => tender("cash")}>
                Cash {fmt(entryCents)}
              </button>
            ) : (
              quickCash(due).map((c, i) => (
                <button key={c} className={`reg-key ${i === 0 ? "reg-go" : "reg-cash"}`} disabled={busy || lines.length === 0} onClick={() => tender("cash", c)}>
                  {i === 0 ? `Cash ${fmt(c)}` : fmt(c)}
                </button>
              ))
            )}
            {lines.length === 0 && <span className="reg-pay-hint">Cash, card, EBT and check appear here once something is rung.</span>}
            {lines.length > 0 &&
              (["card", "ebt", "check"] as const).map((k) => (
                <button key={k} className="reg-key reg-tender" disabled={busy} onClick={() => tender(k)}>
                  {TENDER_LABEL[k]}
                </button>
              ))}
          </>
        )}
      </footer>

      {/* Tobacco, alcohol, lottery. */}
      {agePrompt && (
        <div className="reg-modal" role="dialog" aria-label="Check ID">
          <div className="reg-card">
            <h2>Check ID — {agePrompt.minAge} or over</h2>
            <p>
              {agePrompt.description} needs it. The customer must be born <strong>on or before {bornOnOrBefore(new Date(), agePrompt.minAge)}</strong>.
            </p>
            <div className="reg-cardacts">
              <button
                className="reg-key reg-go"
                onClick={() => {
                  setAgeOk(true);
                  push(agePrompt);
                  setAgePrompt(null);
                  refocus();
                }}
              >
                ID checked
              </button>
              <button
                className="reg-key reg-warn"
                onClick={() => {
                  setAgePrompt(null);
                  note(`${agePrompt.description} not sold.`, true);
                  refocus();
                }}
              >
                Don&apos;t sell it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Today's receipts. */}
      {journal && (
        <div className="reg-modal" role="dialog" aria-label="Receipts">
          <div className="reg-card reg-journal">
            <h2>
              Today
              <button className="reg-link" onClick={() => setJournal(null)}>
                Close
              </button>
            </h2>
            {journal.day && (
              <div className="reg-daybar">
                <span>
                  <em>Sales</em>
                  {journal.day.sales}
                </span>
                <span>
                  <em>Rang</em>
                  {fmt(journal.day.totalCents)}
                </span>
                <span>
                  <em>Cash</em>
                  {fmt(journal.day.tenders.cash)}
                </span>
                <span>
                  <em>Card</em>
                  {fmt(journal.day.tenders.card)}
                </span>
                <span>
                  <em>Tax</em>
                  {fmt(journal.day.taxCents)}
                </span>
                <span>
                  <em>Voids</em>
                  {journal.day.voids}
                </span>
                <span>
                  <em>No sales</em>
                  {journal.day.noSales}
                </span>
              </div>
            )}
            <ul className="reg-receipts">
              {journal.rows.length === 0 && <li className="reg-empty">Nothing rung yet today.</li>}
              {journal.rows.map((r) => (
                <li key={r.id} className={r.status !== "DONE" ? "void" : ""}>
                  <span className="reg-rno">#{r.number}</span>
                  <span className="reg-rwhat">
                    {r.lines.map((l) => `${l.qty !== 1 ? `${l.qty} × ` : ""}${l.description}`).join(", ")}
                    <em>
                      {new Date(r.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} · {r.cashier} ·{" "}
                      {r.tenders.map((t) => t.kind).join(" + ") || "no tender"}
                    </em>
                  </span>
                  <span className="reg-ramt">{fmt(Math.round(r.total * 100))}</span>
                  {r.status === "DONE" ? (
                    <button className="reg-key reg-warn" onClick={() => void voidSale(r)}>
                      Void
                    </button>
                  ) : (
                    <span className="reg-voided">void</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {pinFor && (
        <div className="reg-modal" role="dialog" aria-label="Manager PIN">
          <form
            className="reg-card"
            onSubmit={(e) => {
              e.preventDefault();
              void voidSale(pinFor, pin);
            }}
          >
            <h2>Manager PIN</h2>
            <p>Voiding receipt {pinFor.number} takes a manager. The sale is kept on file as void, not deleted.</p>
            <input className="reg-pin" type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} aria-label="Manager PIN" />
            <div className="reg-cardacts">
              <button type="submit" className="reg-key reg-warn" disabled={!pin}>
                Void it
              </button>
              <button
                type="button"
                className="reg-key"
                onClick={() => {
                  setPinFor(null);
                  setPin("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <CameraScanner
        open={camera}
        onClose={() => setCamera(false)}
        kind="product"
        accepts={(digits) => digits.length === 8 || (digits.length >= 11 && digits.length <= 14)}
        onScan={(raw) => {
          setCamera(false);
          void scan(raw);
        }}
      />

      {/* Printed, never shown: the last receipt, at the width of a till roll. */}
      {done && (
        <div className="reg-receipt" aria-hidden="true">
          <h3>{boot.storeName}</h3>
          <p>
            Receipt {done.number} · {date} {done.at}
            <br />
            {boot.cashier}
          </p>
          <table>
            <tbody>
              {done.lines.map((l) => (
                <tr key={l.key}>
                  <td>
                    {l.qty !== 1 ? `${l.qty} × ` : ""}
                    {l.description}
                  </td>
                  <td>{fmt(lineCents(l))}</td>
                </tr>
              ))}
              <tr className="sum">
                <td>Subtotal</td>
                <td>{fmt(done.subtotalCents)}</td>
              </tr>
              <tr>
                <td>Tax</td>
                <td>{fmt(done.taxCents)}</td>
              </tr>
              <tr className="sum">
                <td>Total</td>
                <td>{fmt(done.totalCents)}</td>
              </tr>
              {done.tenders.map((t, i) => (
                <tr key={i}>
                  <td>{TENDER_LABEL[t.kind]}</td>
                  <td>{fmt(t.cents)}</td>
                </tr>
              ))}
              {done.changeCents > 0 && (
                <tr>
                  <td>Change</td>
                  <td>{fmt(changeCents(done.totalCents, done.tenders))}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p>Thank you</p>
        </div>
      )}
    </div>
  );
}
