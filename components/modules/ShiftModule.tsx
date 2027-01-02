"use client";

import { useEffect, useMemo, useState } from "react";
import { CrudPanel, RowActs, Tiles, money, todayStr, useCollection, type Row } from "./common";
import {
  LOW_DAYS, TANK_GRADES, blankReading, boxOr, boxesOf, dayVariance, daysLeft, daysLeftText, gradeName, gradesOnHand, readingNow, readingSaid, roomIn, unsold, uncounted,
  type ReadingBoxes, type TankFacts,
} from "@/lib/modules/fuel";
import { DayPicker } from "./DayPicker";
import { FuelBookPanel } from "./monthly/FuelBook";
import { monthDays, monthName, monthStep } from "@/lib/modules/fuelBook";
import { TankGauge } from "./charts";
import { RecordBar, useRecordForm } from "../useRecordForm";
import { ScanPrice } from "./ScanPrice";
import { PriceSearch, type BookQuestion } from "./PriceSearch";
import { isCharge, marginText } from "@/lib/pricebook/book";
import { NewFromInvoices } from "./invoices/ToPrice";
import { bookFigures } from "@/lib/invoices/inventory";
import type { ToPrice } from "@/lib/invoices/receiving";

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

type ShiftForm = Record<string, string>;

function ShiftDay({ date, onToast }: { date: string; onToast: (m: string) => void }) {
  const { rows, loading, remove, reload } = useCollection(`/api/shifts?date=${date}`, onToast);
  const { rows: cashiers } = useCollection("/api/setup/cashiers", onToast);

  /* It files itself when the drawer has been counted. Before that there is
     no over or short to file: every shift half-way through typing would go
     into the books as short by whatever the register took. */
  const rec = useRecordForm<ShiftForm>({
    form: "shift",
    endpoint: "/api/shifts",
    date,
    empty: () => ({}),
    // The shift number is filled in for them, so on its own it is not a start.
    isBlank: (v) => Object.entries(v).every(([k, x]) => k === "shiftNumber" || !x),
    missing: (v) => (!v.cashCounted ? "the cash counted" : !Number(v.shiftNumber) ? "the shift number" : null),
    toBody: (v) => ({ ...v, date }),
    onFiled: () => void reload(),
    onToast,
  });
  const form = rec.value;
  // The next one that is free, so nobody starts by typing over shift 1.
  const free = rows.filter((r) => r.id !== rec.id).reduce((top, r) => Math.max(top, Number(r.shiftNumber)), 0) + 1;
  const set = (k: string, v: string) =>
    rec.setValue((f) => ({ ...f, ...(f.shiftNumber || loading ? {} : { shiftNumber: String(free) }), [k]: v }));

  const n = (k: string) => Number(form[k]) || 0;
  const expected = n("openingFloat") + n("posCashSales") - n("safeDrops") - n("payouts") - n("lotteryPaid");
  const overShort = n("cashCounted") - expected;

  const dayOverShort = useMemo(() => rows.reduce((s, r) => s + Number(r.overShort), 0), [rows]);
  const worst = useMemo(
    () => rows.slice().sort((a, b) => Math.abs(Number(b.overShort)) - Math.abs(Number(a.overShort)))[0],
    [rows]
  );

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
                      <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
                        <td>{String(r.shiftNumber)}</td>
                        <td>{((r.cashier as Row | null)?.name as string) ?? "—"}</td>
                        <td>{money(Number(r.expectedCash))}</td>
                        <td>{money(Number(r.cashCounted))}</td>
                        <td>
                          {money(os)}
                          {Math.abs(os) >= 5 && <span className="badge-80">check</span>}
                        </td>
                        <RowActs
                          onEdit={() =>
                            rec.open(r.id, {
                              shiftNumber: String(r.shiftNumber),
                              cashierId: String(r.cashierId ?? ""),
                              ...Object.fromEntries(SHIFT_FIELDS.map(([k]) => [k, String(r[k] ?? 0)])),
                            })
                          }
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
              <label>Shift #</label>
              <input
                type="number"
                value={form.shiftNumber ?? (loading ? "" : String(free))}
                onChange={(e) => rec.setValue((f) => ({ ...f, shiftNumber: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Cashier</label>
              <select value={form.cashierId ?? ""} onChange={(e) => set("cashierId", e.target.value)}>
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
                onChange={(e) => set(k, e.target.value)}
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

          <RecordBar rec={rec} what="shift" />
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
const gal = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

const READING_BOXES = [
  ["openGallons", "Opening"],
  ["deliveredGallons", "Delivered"],
  ["soldGallons", "Sold (metered)"],
  ["actualGallons", "Actual (stick or ATG)"],
] as const;

export function FuelModule({ onToast }: { onToast: (m: string) => void }) {
  const [date, setDate] = useState(todayStr());
  const [tab, setTab] = useState<"readings" | "month" | "tanks">("readings");
  // The month the book is open on. It follows the day being read until
  // somebody steps it themselves.
  const [stepped, setStepped] = useState<string | null>(null);
  const month = stepped ?? date.slice(0, 7);
  const { rows: tanks, loading: tanksLoading } = useCollection("/api/setup/tanks", onToast);
  const { rows, loading: readingsLoading, reload } = useCollection(`/api/fuel/readings?date=${date}`, onToast);

  /* What each tank held at its last reading, and what the tanker left on
     this day. Kept with the day it was asked for, so one day's figures are
     never read as another's while the next answer is on its way. */
  const [known, setKnown] = useState<{ date: string; facts: Record<string, TankFacts>; pace: Record<string, number> } | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/fuel/day?date=${date}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tanks?: { tankId: string; carried?: number | null; since?: string | null; cameIn?: number | null; pumped?: number | null }[]; pace?: Record<string, number> } | null) => {
        /* No answer is not a reason to stop readings being taken: the cards
           then work as they always did, from what is typed. The facts are
           the server's (`factsSince`): what each tank was left at, and what
           has come in and sold since. */
        setKnown({
          date,
          facts: Object.fromEntries((d?.tanks ?? []).map((t) => [t.tankId, { carried: t.carried ?? null, delivered: t.cameIn ?? null, sold: t.pumped ?? null, since: t.since ?? null }])),
          pace: d?.pace ?? {},
        });
      })
      .catch(() => {
        if (!ac.signal.aborted) setKnown({ date, facts: {}, pace: {} });
      });
    return () => ac.abort();
  }, [date]);
  const ready = known?.date === date;
  const facts = ready ? known.facts : {};
  const pace = ready ? known.pace : {};

  /* A card starts on the reading its tank already has for the day, so it
     is drawn only once that is known. Drawn a moment early it would start
     empty over a reading that is on file, and file an opening left for the
     books to fill as zero. */
  const drawn = ready && !readingsLoading && !tanksLoading;
  const onFile = useMemo(() => Object.fromEntries(rows.map((r) => [String(r.tankId), r])), [rows]);

  const list = tanks.map((t) => ({ id: String(t.id), grade: String(t.grade), capacity: Number(t.capacity) || 0, tankNumber: Number(t.tankNumber) || 0 }));
  const onHand = gradesOnHand(
    list,
    Object.fromEntries(
      rows.map((r) => [
        String(r.tankId),
        { openGallons: Number(r.openGallons) || 0, deliveredGallons: Number(r.deliveredGallons) || 0, soldGallons: Number(r.soldGallons) || 0, actualGallons: Number(r.actualGallons) || 0 },
      ])
    ),
    facts
  );
  const over = dayVariance(rows.map((r) => Number(r.variance)), list.length);

  return (
    <>
      <div className="module-toolbar">
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          <button className={tab === "readings" ? "active" : ""} onClick={() => setTab("readings")}>
            Readings
          </button>
          <button className={tab === "month" ? "active" : ""} onClick={() => setTab("month")}>
            Month
          </button>
          <button className={tab === "tanks" ? "active" : ""} onClick={() => setTab("tanks")}>
            Tanks
          </button>
        </div>
        {/* The same strip of days as Daily: a reading is taken every day,
            and the native date box is three gestures to go back one. */}
        {tab === "readings" && <DayPicker date={date} onChange={setDate} />}
        {tab === "month" && (
          <div className="month-step">
            <button type="button" className="btn btn-ghost btn-sm" aria-label="The month before" onClick={() => setStepped(monthStep(month, -1))}>
              &#8249;
            </button>
            <span>{monthName(month)}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="The month after"
              disabled={month >= todayStr().slice(0, 7)}
              onClick={() => setStepped(monthStep(month, 1))}
            >
              &#8250;
            </button>
          </div>
        )}
      </div>

      {tab === "month" && <FuelBookPanel {...monthDays(month)} onToast={onToast} />}

      {tab === "month" ? null : tab === "tanks" ? (
        <CrudPanel
          title="Tanks"
          endpoint="/api/setup/tanks"
          onToast={onToast}
          emptyText="No tanks yet. Add each underground tank so gallons can be reconciled."
          defaults={{ active: true }}
          required={["tankNumber", "grade"]}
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
            { key: "tankNumber", label: "Tank", format: (r) => `Tank ${r.tankNumber}` },
            // By name, as everywhere else: "DSL" is the code it is stored under.
            { key: "grade", label: "Grade", format: (r) => gradeName(String(r.grade)) },
            { key: "capacity", label: "Capacity", format: (r) => (Number(r.capacity) > 0 ? `${gal(Number(r.capacity))} gal` : "—") },
          ]}
        />
      ) : (
        <>
          <Tiles
            items={[
              { ...over, hero: true },
              ...onHand.map((g) => {
                /* How long it lasts is the figure a load is ordered by, and
                   it was nowhere: a percentage says how full, not how soon. */
                const left = daysLeft(g.gallons, pace[g.grade]);
                const low = left !== null && left < LOW_DAYS;
                return {
                  label: `${g.label} on hand${low ? " · low" : ""}`,
                  value: g.gallons === null ? "—" : gal(g.gallons),
                  sub: g.gallons === null ? "Not read yet" : [g.capacity > 0 ? `of ${gal(g.capacity)} gal` : "gallons", daysLeftText(left)].filter(Boolean).join(" · "),
                  warn: low,
                };
              }),
            ]}
          />

          {!drawn ? (
            <div className="empty-state">Loading…</div>
          ) : list.length === 0 ? (
            <div className="card">
              <div className="empty-state">No tanks yet. Add each underground tank on the Tanks tab, and it gets a card here to read it on.</div>
            </div>
          ) : (
            <div className="fuel-tanks">
              {list.map((t) => (
                /* A card of its own for the tank and the day: picking
                   another day starts every card afresh, on that day's
                   reading, and nothing typed for one day follows to the
                   next. */
                <TankCard key={`${t.id}:${date}`} tank={t} date={date} facts={facts[t.id]} onFile={onFile[t.id]} onChanged={() => void reload()} onToast={onToast} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

/**
 * One tank on one day: its level, the four boxes, and what they come to.
 *
 * Every tank used to share one form, picked from a list, so a store never
 * saw its tanks side by side and a reading was four boxes with no tank in
 * sight. Each card files itself, the way the one form did.
 */
function TankCard({ tank, date, facts, onFile, onChanged, onToast }: {
  tank: { id: string; grade: string; capacity: number; tankNumber: number };
  date: string;
  facts: TankFacts | undefined;
  /** The reading this tank already has for the day, when it has one. */
  onFile: Row | undefined;
  onChanged: () => void;
  onToast: (m: string) => void;
}) {
  /* It files itself once the tank has been read. Without that figure there
     is no variance, only a tank that looks empty. */
  const rec = useRecordForm<ReadingBoxes>({
    // By tank, so a figure half-typed for one is never offered to another.
    form: `tank-reading:${tank.id}`,
    endpoint: "/api/fuel/readings",
    date,
    empty: () => ({}),
    initial: onFile ? { id: String(onFile.id), value: boxesOf(onFile) } : undefined,
    isBlank: blankReading,
    missing: (v) => (!v.actualGallons ? "the actual gallons" : null),
    toBody: (v) => ({
      ...v,
      tankId: tank.id,
      openGallons: boxOr(v.openGallons, facts?.carried),
      deliveredGallons: boxOr(v.deliveredGallons, facts?.delivered),
      soldGallons: boxOr(v.soldGallons, facts?.sold),
      date,
    }),
    onFiled: onChanged,
    onToast,
  });
  const boxes = rec.value;
  const now = readingNow(boxes, facts);
  const said = readingSaid(boxes, facts);
  /* What an empty box counts as, and so what it shows greyed. */
  const fromBooks: Record<string, number | null | undefined> = { openGallons: facts?.carried, deliveredGallons: facts?.delivered, soldGallons: facts?.sold };
  /* Against what the box counts as, not what is typed in it: left empty it
     already counts the delivery, and saying it was left out would be wrong. */
  const left = rec.state.filed ? uncounted({ deliveredGallons: boxOr(boxes.deliveredGallons, facts?.delivered) }, facts) : 0;
  const notSold = rec.state.filed ? unsold({ soldGallons: boxOr(boxes.soldGallons, facts?.sold) }, facts) : 0;
  /* What a load is sized by: the room left in the tank. */
  const room = roomIn(tank.capacity, now.holds);

  return (
    <div className="card fuel-tank">
      <div className="card-head">
        <h3>{gradeName(tank.grade)}</h3>
        <span className={`count-pill${rec.state.filed ? " on" : ""}`}>{rec.state.filed ? "Read" : "Not read yet"}</span>
      </div>
      <div className="fuel-tank-body">
        <TankGauge
          label={`Tank ${tank.tankNumber}`}
          gallons={now.holds}
          capacity={tank.capacity}
          pct={now.holds !== null && tank.capacity > 0 ? (now.holds / tank.capacity) * 100 : null}
          sub={room === null ? undefined : `Room for ${gal(room)} gal`}
        />
        <div className="fuel-tank-boxes">
          {READING_BOXES.map(([k, label]) => (
            <div className="field-row" key={k}>
              <label htmlFor={`f-${tank.id}-${k}`}>{label}</label>
              <input
                id={`f-${tank.id}-${k}`}
                type="number"
                step="0.001"
                value={boxes[k] ?? ""}
                placeholder={fromBooks[k] != null ? String(fromBooks[k]) : "0"}
                onChange={(e) => rec.setValue((f) => ({ ...f, [k]: e.target.value }))}
              />
            </div>
          ))}
          {/* In words as well as greyed in the box: a figure the screen
              supplied has to be seen to be one, or nobody checks it. */}
          {said.length > 0 && <p className="helper-inline">{said.join(" ")} Type in a box to say otherwise.</p>}
          {/* Said, not written in: only whoever stuck the tank knows if the
              stick went in before the hose. */}
          {left > 0 && (
            <p className="helper-inline fuel-left">
              A delivery of {gal(left)} gal was recorded this day and is not in this reading. Add it under Delivered if the tank was stuck after it came.
            </p>
          )}

          {notSold > 0 && (
            <p className="helper-inline fuel-left">
              The close-out has {gal(notSold)} gal sold{facts?.since ? " since the last reading" : " this day"} and none of it is in this reading. Add it under Sold, or the tank reads short by it.
            </p>
          )}

          <div className="subtotal-row">
            <span>Book gallons</span>
            <span className="val">{gal(now.book)}</span>
          </div>
          {/* Nothing to compare until the tank has been stuck. */}
          <div className="subtotal-row">
            <span>{now.variance === null ? "Over / short" : now.variance < 0 ? "Short" : "Over"}</span>
            <span className="val">
              {now.variance === null ? "—" : Math.abs(now.variance).toFixed(1)}
              {now.variance !== null && Math.abs(now.variance) >= 50 && <span className="badge-80">check</span>}
            </span>
          </div>

          <RecordBar rec={rec} what="reading" single />
        </div>
      </div>
    </div>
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
  const [picked, setTab] = useState<"new" | "scan" | "search" | "list" | null>(null);
  /* What an invoice brought in and nobody has priced. Listed here because
     this is where prices are decided; the invoice only says what arrived. */
  const fresh = useCollection("/api/pricebook/unpriced", onToast);
  const waiting = fresh.rows as unknown as ToPrice[];
  /* Lands on the new items when there are some, once the answer is in, and
     never moves a screen somebody has already chosen a tab on. */
  const tab = picked ?? (!fresh.loading && waiting.length > 0 ? "new" : "scan");
  const depts = departments.map((d) => ({ id: String(d.id), name: String(d.name) }));
  const book = bookFigures(items.map((i) => ({ unitCost: Number(i.unitCost), retailPrice: Number(i.retailPrice), forSale: i.active !== false, charge: isCharge(String(i.upc)) })));
  /* A tile pressed: Search, already asked the tile's question. The number
     is only so that pressing the same tile twice asks again. */
  const [preset, setPreset] = useState<{ n: number; ask: BookQuestion } | null>(null);
  const ask = (q: BookQuestion) => {
    setPreset((p) => ({ n: (p?.n ?? 0) + 1, ask: q }));
    setTab("search");
  };
  const changed = () => {
    void reload();
    void fresh.reload();
    setSaved((n) => n + 1);
  };

  return (
    <>
      <Tiles
        items={[
          { label: "Items for sale", value: String(book.forSale), hero: true, sub: book.ownUse ? `${book.ownUse} not for sale` : undefined },
          { label: "Average margin", value: `${book.avgMargin.toFixed(1)}%`, sub: book.noCost ? `${book.noCost} left out: no cost on file` : "on what has a cost", onClick: book.noCost ? () => ask("noCost") : undefined },
          { label: "Waiting for a price", value: String(book.unpriced), sub: waiting.length ? `${waiting.length} new from invoices` : book.unpriced ? "the register asks each time" : "none", onClick: book.unpriced ? () => ask("unpriced") : undefined },
          { label: "Priced below cost", value: String(book.belowCost), sub: book.belowCost ? "needs attention" : "none", onClick: book.belowCost ? () => ask("belowCost") : undefined },
        ]}
      />
      <div className="pb-tabs">
        {([
          ["new", "New from invoices", "What a delivery brought in, waiting for a price"],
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
            {id === "new" && waiting.length > 0 && <span className="count-pill inv-tabcount">{waiting.length}</span>}
          </button>
        ))}
      </div>

      {/* Scanning first, because on a shop floor the item is in your hand
          and the table is the thing you would rather not open. */}
      {tab === "new" && <NewFromInvoices rows={waiting} loading={fresh.loading} onToast={onToast} onChanged={changed} />}

      {tab === "scan" && <ScanPrice departments={depts} onToast={onToast} onChanged={changed} />}

      {tab === "search" && <PriceSearch departments={depts} onToast={onToast} onChanged={changed} preset={preset} />}

      {tab === "list" && (
      <CrudPanel
        title="Items"
        endpoint="/api/pricebook/items"
        refreshKey={saved}
        onToast={onToast}
        emptyText="No items yet. Add what you sell so margins and reorder points can be tracked."
        defaults={{ taxable: true, active: true, packSize: 1 }}
        required={["upc", "description"]}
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
          // Off for what the store uses itself: the register will not ring it.
          { key: "active", label: "For sale", type: "checkbox" },
        ]}
        columns={[
          { key: "description", label: "Item" },
          { key: "upc", label: "UPC" },
          { key: "department", label: "Department", format: (r) => String((r.department as { name?: string } | null)?.name ?? "—") },
          { key: "unitCost", label: "Cost", format: (r) => money(Number(r.unitCost)) },
          { key: "retailPrice", label: "Retail", format: (r) => (r.active === false ? "Not for sale" : Number(r.retailPrice) > 0 ? money(Number(r.retailPrice)) : "No price yet") },
          {
            key: "margin",
            label: "Margin",
            // No cost on file is said, not shown as a hundred percent.
            format: (r) => marginText(Number(r.unitCost), Number(r.retailPrice), r.active !== false),
          },
        ]}
      />
      )}
    </>
  );
}
