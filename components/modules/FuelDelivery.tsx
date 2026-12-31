"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { money, useCollection, type Row } from "./common";
import { RecordBar, useRecordForm } from "../useRecordForm";
import { TankGauge } from "./charts";
import {
  TANK_GRADES,
  deliveryTotals,
  gradeDay,
  gradeName,
  lastCostPerGallon,
  paymentGap,
  standingTank,
  tankFacts,
  type DeliveryLine,
  type GradeDay,
  type TankDay,
} from "@/lib/modules/fuel";
import { deliveredByChoices, pickedFor } from "@/lib/modules/vendors";

interface Line extends DeliveryLine {
  id?: string;
}

interface Delivery {
  id: string;
  date: string;
  invoiceNo: string;
  deliveredAt: string;
  vendorId: string | null;
  vendor: { id: string; name: string } | null;
  notes: string;
  paymentMethod: string;
  paymentDate: string | null;
  paymentAmount: number;
  lines: Line[];
}

interface Tank {
  id: string;
  tankNumber: number;
  grade: string;
  capacity: number;
  gallons: number | null;
  date: string | null;
  pct: number | null;
}

const PAYMENT_METHODS = ["EFT", "Check", "Cash", "Card", "On account"];

const gal = (n: number) => Math.round(n).toLocaleString();
/** Fuel is priced to a ten-thousandth of a cent and the bill prints it that
    way, so rounding to cents here would make the screen disagree with the
    paper it was copied from. */
const perGal = (n: number | null) => (n === null ? "—" : `$${n.toFixed(4)}`);

function blankLines(): Line[] {
  // Tank grades only. A tanker drops what a tank can hold, and no tanker
  // drops mid grade — the dispenser makes that out of the other two.
  return TANK_GRADES.map(([grade]) => ({ grade, grossGallons: 0, netGallons: 0, amount: 0, taxFreight: 0 }));
}

/* ---------------------------------------------------------
   A day's fuel deliveries.

   The bill of lading prices each grade separately, so this does too — and
   it prices them while you type rather than after you save, because the
   per-gallon figure is the one thing a manager checks the paper against and
   finding out it was wrong on the next screen is finding out too late.
--------------------------------------------------------- */
export function FuelDeliveryPanel({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const [rows, setRows] = useState<Delivery[]>([]);
  const [history, setHistory] = useState<Delivery[]>([]);
  const [tanks, setTanks] = useState<Tank[]>([]);
  const [day, setDay] = useState<{
    tanks: (TankDay & { tankId: string; tankNumber: number; read: boolean; carried?: number | null })[];
    delivered?: Record<string, number>;
    pump: { grade: string; gallons: number; amount: number }[];
  } | null>(null);
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const { rows: vendors } = useCollection("/api/setup/vendors", onToast);
  /* The people who actually deliver fuel. The form used to offer only the
     vendors, which is the grocery suppliers. */
  const { rows: jobbers } = useCollection("/api/setup/jobbers", onToast);

  const load = useCallback(
    (signal?: AbortSignal) =>
      Promise.all([
        fetch(`/api/daily/fuel-purchases?date=${date}`, { signal }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/daily/fuel-purchases`, { signal }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/reports/fuel-month?start=${date}&end=${date}`, { signal }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/fuel/day?date=${date}`, { signal }).then((r) => (r.ok ? r.json() : null)),
      ]).then(([today, all, fuel, forecourt]) => {
        if (!today) return;
        setRows(today.rows ?? []);
        setHistory(all?.rows ?? []);
        setTanks(fuel?.tanks ?? []);
        setDay(forecourt ?? null);
        setLoadedDate(date);
      }),
    [date]
  );

  // Aborted on a date change, and the answer applied only if it is still the
  // day being asked about — the same guard every other windowed screen uses.
  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal).catch(() => {
      /* aborted, or offline — the panel keeps what it had */
    });
    return () => ac.abort();
  }, [load]);

  const costByGrade = useMemo(() => {
    const m = new Map<string, { perGallon: number; date: string }>();
    for (const [grade] of TANK_GRADES) {
      const c = lastCostPerGallon(history, grade);
      if (c) m.set(grade, c);
    }
    return m;
  }, [history]);

  if (loadedDate !== date) return <div className="empty-state">Loading…</div>;

  const dayTotal = rows.reduce((t, d) => t + deliveryTotals(d.lines).total, 0);
  const dayGallons = rows.reduce((t, d) => t + deliveryTotals(d.lines).netGallons, 0);

  async function remove(d: Delivery) {
    if (!window.confirm(`Delete this delivery?\n\n${d.vendor?.name ?? "Delivery"} — ${money(deliveryTotals(d.lines).total)}`)) return;
    const res = await fetch(`/api/daily/fuel-purchases?id=${d.id}`, { method: "DELETE" });
    if (!res.ok) return onToast("Couldn't delete that delivery");
    onToast("Delivery deleted");
    void load();
  }

  /* Begin, sold, delivered, end — one column per grade.
     This is the walk a forecourt is actually read by, and the app had
     every number for it already: the tanks say how big they are, the
     readings say what was in them, the day sheet says what went through
     the pump, and the deliveries say what the last gallon cost. What was
     missing was the one place they sit next to each other. */
  /* A tank nobody has read today still holds what it held, plus what the
     tanker left: it used to be drawn as empty with nothing delivered, on
     the very day a delivery was recorded on this screen. */
  const facts = day
    ? tankFacts(
        day.tanks.map((t) => ({ id: t.tankId, grade: t.grade })),
        Object.fromEntries(day.tanks.map((t) => [t.tankId, t.carried])),
        day.delivered ?? {}
      )
    : {};
  const standing = day ? day.tanks.map((t) => standingTank(t, facts[t.tankId])) : [];
  const strip: GradeDay[] = day
    ? TANK_GRADES.map(([grade]) => grade)
        .filter((grade) => standing.some((t) => t.grade === grade))
        .map((grade) => {
          const p = day.pump.find((x) => x.grade === grade);
          return gradeDay(grade, standing, p ? p.amount : null, costByGrade.get(grade)?.perGallon ?? null);
        })
    : [];

  return (
    <>
      {strip.length > 0 && (
        <div className="grade-strip">
          {strip.map((g) => (
            <div className="grade-col" key={g.grade}>
              <div className="grade-head">{g.label}</div>
              <GradeLine
                k="Begin"
                v={gals(g.begin)}
                /* Against the tank's size, because "2,645" means nothing
                   without knowing whether that is nearly full or nearly a
                   call to the jobber. */
                sub={g.capacity > 0 ? `of ${gals(g.capacity)}` : undefined}
              />
              <GradeLine k="Sold" v={gals(g.sold)} at={g.soldPerGallon} />
              <GradeLine k="Dlvd" v={gals(g.delivered)} />
              <GradeLine
                k="End"
                v={gals(g.end)}
                at={g.costPerGallon}
                lead
                /* A stick reading and begin-plus-delivered-less-sold are
                   two different claims. Saying which one this is, is the
                   difference between noticing a leak and not. */
                sub={g.endMeasured ? undefined : "book figure — not sticked"}
              />
              {g.variance !== null && g.variance !== 0 && (
                <div className={`grade-var${Math.abs(g.variance) >= 50 ? " bad" : ""}`}>
                  {g.variance > 0 ? "+" : ""}
                  {gals(g.variance)} against the book
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tanks.length > 0 && (
        <div className="tanks">
          {tanks.map((t) => {
            const c = costByGrade.get(t.grade);
            return (
              <TankGauge
                key={t.id}
                label={`${gradeName(t.grade)} · #${t.tankNumber}`}
                sub={c ? `last in at ${perGal(c.perGallon)}` : undefined}
                gallons={t.gallons}
                capacity={t.capacity}
                pct={t.pct}
              />
            );
          })}
        </div>
      )}

      <div className="module-toolbar">
        <button className="btn btn-gold btn-sm" onClick={() => setEditing("new")} disabled={editing === "new"}>
          + Record a delivery
        </button>
        {rows.length > 0 && (
          <span className="month-blurb">
            {rows.length} delivery{rows.length === 1 ? "" : " / deliveries"} · {gal(dayGallons)} gal · {money(dayTotal)}
          </span>
        )}
      </div>

      {editing === "new" && (
        <DeliveryForm
          date={date}
          vendors={vendors}
          jobbers={jobbers}
          onToast={onToast}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}

      {rows.length === 0 && editing !== "new" && (
        <div className="empty-state">
          <p style={{ fontWeight: 700, marginBottom: 6 }}>No fuel delivered on this day</p>
          <p>Record one when the tanker comes and each grade gets its own price per gallon.</p>
        </div>
      )}

      {rows.map((d) =>
        editing === d.id ? (
          <DeliveryForm
            key={d.id}
            date={date}
            vendors={vendors}
            jobbers={jobbers}
            existing={d}
            onToast={onToast}
            onDone={() => {
              setEditing(null);
              void load();
            }}
            />
        ) : (
          <DeliveryCard key={d.id} d={d} onEdit={() => setEditing(d.id)} onDelete={() => remove(d)} />
        )
      )}
    </>
  );
}

/* ---------------------------------------------------------
   A delivery, as it reads off the bill.
--------------------------------------------------------- */
function DeliveryCard({ d, onEdit, onDelete }: { d: Delivery; onEdit: () => void; onDelete: () => void }) {
  const t = deliveryTotals(d.lines);
  const gap = d.paymentAmount ? paymentGap(t.total, d.paymentAmount) : 0;

  return (
    <div className="bol">
      <div className="bol-head">
        <div>
          <h3>{d.vendor?.name || "Delivery"}</h3>
          <span className="bol-meta">
            {d.deliveredAt && <>{d.deliveredAt} · </>}
            {d.invoiceNo ? `BOL ${d.invoiceNo}` : "no bill number"}
          </span>
        </div>
        <div className="bol-landed">
          <span className="k">Landed</span>
          <span className="v">{perGal(t.perGallon)}</span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-table grid-table bol-table">
          <thead>
            <tr>
              <th>Grade</th>
              <th>Gross</th>
              <th>Net</th>
              <th>Shrink</th>
              <th>Per gallon</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {t.lines.map((l, i) => (
              <tr key={`${l.grade}-${i}`}>
                <td>
                  {gradeName(l.grade)}
                  {l.taxFreight > 0 && (
                    <span className="hint">
                      + {perGal(l.taxPerGallon)}/gal tax &amp; freight · {money(l.taxFreight)}
                    </span>
                  )}
                </td>
                <td>{gal(l.grossGallons)}</td>
                <td>{gal(l.netGallons)}</td>
                {/* Gross less net is the temperature correction. Named, because
                    an unexplained hundred gallons looks like a short drop. */}
                <td className="shrink">{l.shrink ? gal(l.shrink) : "—"}</td>
                <td className="lead">{perGal(l.totalPerGallon)}</td>
                <td className="lead">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Load</td>
              <td>{gal(t.grossGallons)}</td>
              <td>{gal(t.netGallons)}</td>
              <td>{t.shrink ? gal(t.shrink) : "—"}</td>
              <td>{perGal(t.perGallon)}</td>
              <td>{money(t.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="bol-foot">
        <span className="bol-pay">
          {d.paymentAmount ? (
            <>
              <strong>{d.paymentMethod || "Paid"}</strong>
              {d.paymentDate && <> {d.paymentDate}</>} · {money(d.paymentAmount)}
              {gap !== 0 && (
                <span className="bol-gap">
                  {gap > 0 ? "over" : "short"} by {money(Math.abs(gap))}
                </span>
              )}
            </>
          ) : (
            <span className="bol-unpaid">Not settled yet</span>
          )}
        </span>
        <span className="bol-actions">
          <button className="btn btn-sm btn-ghost" onClick={onEdit}>
            Edit
          </button>
          <button className="btn btn-sm btn-ghost" onClick={onDelete}>
            Delete
          </button>
        </span>
      </div>
    </div>
  );
}

interface DeliveryFormValue {
  lines: Line[];
  vendorId: string;
  invoiceNo: string;
  deliveredAt: string;
  paymentMethod: string;
  paymentDate: string;
  paymentAmount: number;
}

/** A delivery on file, back in its boxes; or, with none, an empty form. */
function deliveryForm(d?: Delivery): DeliveryFormValue {
  const lines = blankLines();
  for (const { grade, grossGallons, netGallons, amount, taxFreight } of d?.lines ?? []) {
    const l = { grade, grossGallons, netGallons, amount, taxFreight };
    const slot = lines.find((b) => b.grade === grade);
    // A grade the form no longer offers still gets a row of its own. Mid
    // grade stopped being a delivery line here, and dropping a saved one
    // on sight would quietly delete it the next time anything saved.
    if (slot) Object.assign(slot, l);
    else lines.push(l);
  }
  return {
    lines,
    vendorId: d?.vendorId ?? "",
    invoiceNo: d?.invoiceNo ?? "",
    deliveredAt: d?.deliveredAt ?? "",
    paymentMethod: d?.paymentMethod ?? "",
    paymentDate: d?.paymentDate ?? "",
    paymentAmount: d?.paymentAmount ?? 0,
  };
}

/* ---------------------------------------------------------
   Keying one in.

   Per gallon appears as you type. It is the one figure a manager checks
   against the paper, and finding out on the next screen that it came out
   wrong is finding out too late.
--------------------------------------------------------- */
function DeliveryForm({
  date,
  vendors,
  jobbers,
  existing,
  onToast,
  onDone,
}: {
  date: string;
  vendors: Row[];
  jobbers: Row[];
  existing?: Delivery;
  onToast: (m: string) => void;
  onDone: () => void;
}) {
  /* It files itself once there are gallons or an amount on it, and from then
     on typing corrects it. The card for it appears when the form is closed. */
  const rec = useRecordForm<DeliveryFormValue>({
    form: "delivery",
    endpoint: "/api/daily/fuel-purchases",
    date,
    initial: existing && { id: existing.id, value: deliveryForm(existing) },
    empty: () => deliveryForm(),
    missing: (v) => {
      const sum = deliveryTotals(v.lines);
      return sum.netGallons === 0 && sum.amount === 0 ? "net gallons or an amount" : null;
    },
    toBody: (v) => ({
      ...v,
      date,
      vendorId: v.vendorId || null,
      paymentDate: v.paymentDate || null,
      lines: v.lines.filter((l) => l.grossGallons || l.netGallons || l.amount || l.taxFreight),
    }),
    onFiled: () => {},
    onToast,
  });
  const { lines, vendorId, invoiceNo, deliveredAt, paymentMethod, paymentDate, paymentAmount } = rec.value;
  const set = (patch: Partial<DeliveryFormValue>) => rec.setValue((v) => ({ ...v, ...patch }));

  const t = deliveryTotals(lines);
  const gap = paymentAmount ? paymentGap(t.total, paymentAmount) : 0;
  const who = deliveredByChoices(jobbers, vendors);

  const edit = (grade: string, key: keyof DeliveryLine, v: number) =>
    rec.setValue((f) => ({ ...f, lines: f.lines.map((l) => (l.grade === grade ? { ...l, [key]: v } : l)) }));

  return (
    <div className="bol bol-edit">
      <div className="bol-head">
        <div className="bol-ident">
          <select value={pickedFor(vendorId, jobbers, vendors)} onChange={(e) => set({ vendorId: e.target.value })} aria-label="Jobber">
            <option value="">Who delivered it</option>
            {who.jobbers.length > 0 ? (
              <>
                <optgroup label="Jobbers">
                  {who.jobbers.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
                {who.others.length > 0 && (
                  <optgroup label="Other vendors">
                    {who.others.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            ) : (
              who.others.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.name}
                </option>
              ))
            )}
          </select>
          <input
            value={invoiceNo}
            onChange={(e) => set({ invoiceNo: e.target.value })}
            placeholder="Bill of lading #"
            aria-label="Bill of lading number"
          />
          <input
            value={deliveredAt}
            onChange={(e) => set({ deliveredAt: e.target.value })}
            placeholder="Time on site"
            aria-label="Time on site"
          />
        </div>
        <div className="bol-landed">
          <span className="k">Landed</span>
          <span className="v">{perGal(t.perGallon)}</span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-table grid-table bol-table">
          <thead>
            <tr>
              <th>Grade</th>
              <th>Gross</th>
              <th>Net</th>
              <th>Amount</th>
              <th>Tax &amp; freight</th>
              <th>Per gallon</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const f = t.lines.find((x) => x.grade === l.grade);
              const used = l.grossGallons || l.netGallons || l.amount || l.taxFreight;
              return (
                <tr key={l.grade} className={used ? "" : "idle"}>
                  <td>{gradeName(l.grade)}</td>
                  <td>
                    <Num value={l.grossGallons} onChange={(v) => edit(l.grade, "grossGallons", v)} />
                  </td>
                  <td>
                    <Num value={l.netGallons} onChange={(v) => edit(l.grade, "netGallons", v)} />
                  </td>
                  <td>
                    <Num value={l.amount} onChange={(v) => edit(l.grade, "amount", v)} cents />
                  </td>
                  <td>
                    <Num value={l.taxFreight} onChange={(v) => edit(l.grade, "taxFreight", v)} cents />
                  </td>
                  <td className="lead">{used ? perGal(f?.totalPerGallon ?? null) : "—"}</td>
                  <td className="lead">{used ? money(f?.total ?? 0) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>Load</td>
              <td>{gal(t.grossGallons)}</td>
              <td>{gal(t.netGallons)}</td>
              <td>{money(t.amount)}</td>
              <td>{money(t.taxFreight)}</td>
              <td>{perGal(t.perGallon)}</td>
              <td>{money(t.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {t.shrink !== 0 && (
        <p className="helper-inline">
          {gal(Math.abs(t.shrink))} gallons between gross and net — warm fuel measures bigger than it is, and the
          jobber bills the corrected figure. A gap far from about 1% is worth a second look at the bill.
        </p>
      )}

      <div className="bol-payrow">
        <span className="bol-paylabel">Settled by</span>
        <select value={paymentMethod} onChange={(e) => set({ paymentMethod: e.target.value })} aria-label="Payment method">
          <option value="">Not yet</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <input type="date" value={paymentDate} onChange={(e) => set({ paymentDate: e.target.value })} aria-label="Payment date" />
        <Num value={paymentAmount} onChange={(v) => set({ paymentAmount: v })} cents />
        <button className="btn btn-sm btn-ghost" onClick={() => set({ paymentAmount: Math.round(t.total * 100) / 100 })}>
          Match the load
        </button>
        {gap !== 0 && (
          <span className="bol-gap">
            {gap > 0 ? "over" : "short"} by {money(Math.abs(gap))}
          </span>
        )}
      </div>

      <RecordBar rec={rec} what="delivery" onNext={onDone} />
      {/* Half-typed is kept, and comes back with "Record a delivery". */}
      {(rec.blank || rec.missing) && (
        <div className="bol-foot">
          <span className="bol-pay" />
          <span className="bol-actions">
            <button className="btn btn-sm btn-ghost" onClick={onDone}>
              Close
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

/** A number on the bill. Gallons are whole; money carries cents. */
function Num({ value, onChange, cents }: { value: number; onChange: (v: number) => void; cents?: boolean }) {
  return (
    <input
      type="number"
      step={cents ? "0.01" : "1"}
      min="0"
      inputMode="decimal"
      className="no-spin tape-input"
      value={value || ""}
      placeholder={cents ? "0.00" : "0"}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
    />
  );
}

/** Gallons, grouped, with no cents — a tank is not measured that finely. */
function gals(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString();
}

/** Fuel is priced to a tenth of a cent, and the tenth is the margin. */
function ppg(n: number): string {
  return `$${(Number(n) || 0).toFixed(3)}`;
}

function GradeLine({
  k,
  v,
  at,
  sub,
  lead,
}: {
  k: string;
  v: string;
  at?: number | null;
  sub?: string;
  lead?: boolean;
}) {
  return (
    <div className={`grade-line${lead ? " lead" : ""}`}>
      <span className="grade-k">{k}</span>
      <span className="grade-v">
        {v}
        {at ? <span className="grade-at"> @ {ppg(at)}</span> : null}
        {sub ? <span className="grade-sub">{sub}</span> : null}
      </span>
    </div>
  );
}
