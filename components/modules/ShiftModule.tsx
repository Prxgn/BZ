"use client";

import { useEffect, useMemo, useState } from "react";
import { CrudPanel, RowActs, Tiles, money, todayStr, useCollection, type Row } from "./common";
import { TANK_GRADES, boxOr, tankFacts, uncounted, type TankFacts } from "@/lib/modules/fuel";
import { RecordBar, useRecordForm } from "../useRecordForm";
import { ScanPrice } from "./ScanPrice";
import { PriceSearch } from "./PriceSearch";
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
export function FuelModule({ onToast }: { onToast: (m: string) => void }) {
  const [date, setDate] = useState(todayStr());
  const [tab, setTab] = useState<"readings" | "tanks">("readings");
  const { rows: tanks } = useCollection("/api/setup/tanks", onToast);
  const { rows, remove, reload } = useCollection(`/api/fuel/readings?date=${date}`, onToast);

  /* What each tank held at its last reading, and what the tanker left on
     this day. Kept with the day it was asked for, so one day's figures are
     never read as another's while the next answer is on its way. */
  const [known, setKnown] = useState<{ date: string; facts: Record<string, TankFacts> } | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/fuel/day?date=${date}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tanks?: { tankId: string; grade: string; carried?: number | null }[]; delivered?: Record<string, number> } | null) => {
        const list = d?.tanks ?? [];
        /* No answer is not a reason to stop readings being taken: the form
           then works as it always did, from what is typed. */
        setKnown({
          date,
          facts: tankFacts(list.map((t) => ({ id: t.tankId, grade: t.grade })), Object.fromEntries(list.map((t) => [t.tankId, t.carried])), d?.delivered ?? {}),
        });
      })
      .catch(() => {
        if (!ac.signal.aborted) setKnown({ date, facts: {} });
      });
    return () => ac.abort();
  }, [date]);
  const ready = known?.date === date;
  const facts = ready ? known.facts : {};

  /* It files itself once the tank has been read. Without that figure there
     is no variance, only a tank that looks empty. It also waits for the
     tank's last reading to be looked up: filed a moment early, an opening
     left for the books to fill would go in as zero. */
  const rec = useRecordForm<Record<string, string>>({
    form: "tank-reading",
    endpoint: "/api/fuel/readings",
    date,
    empty: () => ({}),
    isBlank: (v) => Object.values(v).every((x) => !x),
    missing: (v) => (!v.tankId ? "a tank picked" : !v.actualGallons ? "the actual gallons" : !ready ? "the tank's last reading" : null),
    toBody: (v) => ({
      ...v,
      openGallons: boxOr(v.openGallons, facts[v.tankId]?.carried),
      deliveredGallons: boxOr(v.deliveredGallons, facts[v.tankId]?.delivered),
      date,
    }),
    onFiled: () => void reload(),
    onToast,
  });
  const form = rec.value;
  const set = (k: string, v: string) => rec.setValue((f) => ({ ...f, [k]: v }));

  const n = (k: string) => Number(form[k]) || 0;
  const mine: TankFacts | undefined = facts[form.tankId];
  /* What an empty box counts as, and so what it shows greyed. */
  const fromBooks: Record<string, number | null | undefined> = { openGallons: mine?.carried, deliveredGallons: mine?.delivered };
  const empty = (k: string) => (form[k] ?? "").trim() === "";
  const said = [
    mine?.carried != null && empty("openGallons") ? `Opening starts at ${mine.carried.toLocaleString()}, where the last reading left this tank.` : "",
    mine?.delivered != null && empty("deliveredGallons") ? `Delivered starts at ${mine.delivered.toLocaleString()}, from the delivery recorded this day.` : "",
  ].filter(Boolean);
  const book = boxOr(form.openGallons, mine?.carried) + boxOr(form.deliveredGallons, mine?.delivered) - n("soldGallons");
  const variance = n("actualGallons") - book;
  const totalVariance = useMemo(() => rows.reduce((s, r) => s + Number(r.variance), 0), [rows]);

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
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const t = r.tank as Row | null;
                        const bookG =
                          Number(r.openGallons) + Number(r.deliveredGallons) - Number(r.soldGallons);
                        const v = Number(r.variance);
                        return (
                          <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
                            <td>
                              {t ? `${t.tankNumber} ${t.grade}` : "—"}
                            </td>
                            <td>{Number(r.openGallons).toLocaleString()}</td>
                            <td>
                              {Number(r.deliveredGallons).toLocaleString()}
                              {/* Said, not written in: only whoever stuck the tank
                                  knows if the stick went in before the hose. */}
                              {uncounted({ deliveredGallons: Number(r.deliveredGallons) }, facts[String(r.tankId)]) > 0 && (
                                <span className="badge-80" title="A delivery was recorded on this day and is not in this reading. Use Edit to add it under Delivered.">
                                  +{uncounted({ deliveredGallons: Number(r.deliveredGallons) }, facts[String(r.tankId)]).toLocaleString()} not counted
                                </span>
                              )}
                            </td>
                            <td>{Number(r.soldGallons).toLocaleString()}</td>
                            <td>{bookG.toLocaleString()}</td>
                            <td>{Number(r.actualGallons).toLocaleString()}</td>
                            <td>
                              {v.toFixed(1)}
                              {Math.abs(v) >= 50 && <span className="badge-80">check</span>}
                            </td>
                            <RowActs
                              onEdit={() =>
                                rec.open(r.id, {
                                  tankId: String(r.tankId),
                                  ...Object.fromEntries(
                                    ["openGallons", "deliveredGallons", "soldGallons", "actualGallons"].map((k) => [k, String(r[k] ?? 0)])
                                  ),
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
              <div className="form-field">
                <label>Tank</label>
                <select value={form.tankId ?? ""} onChange={(e) => set("tankId", e.target.value)}>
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
                    placeholder={fromBooks[k] != null ? String(fromBooks[k]) : "0"}
                    onChange={(e) => set(k, e.target.value)}
                  />
                </div>
              ))}
              {/* In words as well as greyed in the box: a figure the screen
                  supplied has to be seen to be one, or nobody checks it. */}
              {said.length > 0 && <p className="helper-inline">{said.join(" ")} Type in a box to say otherwise.</p>}

              <div className="subtotal-row">
                <span>Book gallons</span>
                <span className="val">{book.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span>
              </div>
              {/* Nothing to compare until the tank has been stuck. With the
                  opening now filled in, a blank stick read as the whole tank
                  short. */}
              <div className="subtotal-row">
                <span>{empty("actualGallons") ? "Over / short" : variance < 0 ? "Short" : "Over"}</span>
                <span className="val">{empty("actualGallons") ? "—" : Math.abs(variance).toFixed(1)}</span>
              </div>

              <RecordBar rec={rec} what="reading" />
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
  const [picked, setTab] = useState<"new" | "scan" | "search" | "list" | null>(null);
  /* What an invoice brought in and nobody has priced. Listed here because
     this is where prices are decided; the invoice only says what arrived. */
  const fresh = useCollection("/api/pricebook/unpriced", onToast);
  const waiting = fresh.rows as unknown as ToPrice[];
  /* Lands on the new items when there are some, once the answer is in, and
     never moves a screen somebody has already chosen a tab on. */
  const tab = picked ?? (!fresh.loading && waiting.length > 0 ? "new" : "scan");
  const depts = departments.map((d) => ({ id: String(d.id), name: String(d.name) }));
  const book = bookFigures(items.map((i) => ({ unitCost: Number(i.unitCost), retailPrice: Number(i.retailPrice), forSale: i.active !== false })));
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
          { label: "Average margin", value: `${book.avgMargin.toFixed(1)}%` },
          { label: "Waiting for a price", value: String(book.unpriced), sub: waiting.length ? `${waiting.length} new from invoices` : book.unpriced ? "the register asks each time" : "none" },
          { label: "Priced below cost", value: String(book.belowCost), sub: book.belowCost ? "needs attention" : "none" },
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

      {tab === "search" && <PriceSearch departments={depts} onToast={onToast} />}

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
          { key: "unitCost", label: "Cost", format: (r) => money(Number(r.unitCost)) },
          { key: "retailPrice", label: "Retail", format: (r) => (r.active === false ? "Not for sale" : Number(r.retailPrice) > 0 ? money(Number(r.retailPrice)) : "No price yet") },
          {
            key: "margin",
            label: "Margin",
            format: (r) => {
              const c = Number(r.unitCost);
              const p = Number(r.retailPrice);
              return p > 0 && r.active !== false ? `${(((p - c) / p) * 100).toFixed(1)}%` : "—";
            },
          },
        ]}
      />
      )}
    </>
  );
}
