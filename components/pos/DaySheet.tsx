"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { money } from "@/lib/lottery/logic";
import { localToday } from "@/lib/lottery/dates";

// The daily close-out sheet.
//
// One screen where the manager types the day's readings and it reconciles
// what came in against what was accounted for. Everything else on it exists
// to produce those two figures and the short or over between them.
//
// Every line is a row in the database, not markup. One store's sheet lists
// Fountain/Coffee and Kratom, another lists Car Wash and Propane, and the
// money lines are worse because they are named after whichever loyalty
// scheme and card processor that store happens to use. A sheet with those
// baked in fits exactly one store.

type Section = "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME";

interface Line {
  id: string;
  section: Section;
  name: string;
  taxable: boolean;
  negative: boolean;
  sortOrder: number;
  active: boolean;
}

interface Sheet {
  totalizerBegin: number;
  totalizerEnd: number;
  voids: number;
  customerCount: number;
  openingMoney: number;
  closingMoney: number;
  notes: string;
}

const BLANK: Sheet = {
  totalizerBegin: 0,
  totalizerEnd: 0,
  voids: 0,
  customerCount: 0,
  openingMoney: 0,
  closingMoney: 0,
  notes: "",
};

const SECTIONS: { id: Section; label: string; blurb: string }[] = [
  { id: "SALES", label: "Sales", blurb: "What the register rang up" },
  { id: "OTHER_INCOME", label: "Other income", blurb: "Anything that came in outside the till" },
  { id: "MONEY_IN", label: "Money accounted for", blurb: "Where the takings ended up" },
  { id: "PAYOUT", label: "Paid out", blurb: "Cash that left the drawer" },
];

export function DaySheet({ onToast }: { onToast: (msg: string) => void }) {
  const [date, setDate] = useState(localToday());
  const [lines, setLines] = useState<Line[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState<Sheet>(BLANK);
  // Which date the figures on screen belong to. Loading is derived from it
  // rather than held separately, so there is no state to set while the
  // effect below is still running.
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const loading = loadedDate !== date;

  // Used to put the screen back in step after a save is refused. The effect
  // below owns the normal path.
  const load = useCallback(
    async (d: string) => {
      try {
        const res = await fetch(`/api/daysheet?date=${encodeURIComponent(d)}`);
        if (!res.ok) throw new Error();
        const body = await res.json();
        setLines(body.lines ?? []);
        setAmounts(body.amounts ?? {});
        setSheet({ ...BLANK, ...(body.sheet ?? {}) });
        setLoadedDate(d);
      } catch {
        onToast("Couldn't load the day sheet");
      }
    },
    [onToast]
  );

  // Fetched in the effect and applied in the promise's callback rather than
  // in the effect body — the state lands when the server answers, not while
  // React is still rendering. Aborted on unmount and on a date change, so
  // flicking through days doesn't let a slow answer overwrite a fast one.
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/daysheet?date=${encodeURIComponent(date)}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!body) return;
        setLines(body.lines ?? []);
        setAmounts(body.amounts ?? {});
        setSheet({ ...BLANK, ...(body.sheet ?? {}) });
        setLoadedDate(date);
      })
      .catch(() => {
        /* aborted, or offline — the panel keeps what it had */
      });
    return () => ac.abort();
  }, [date]);

  // Saved on blur rather than on every keystroke: these are figures read off
  // a printed report a digit at a time, and saving mid-number once stored a
  // half-typed "17" as 1.
  async function saveAmount(lineId: string, raw: string) {
    const amount = Number(raw) || 0;
    if (amounts[lineId] === amount) return;
    setAmounts((a) => ({ ...a, [lineId]: amount }));
    const res = await fetch("/api/daysheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, lineId, amount }),
    });
    if (!res.ok) {
      onToast((await res.json().catch(() => ({})))?.error ?? "That figure didn't save");
      void load(date);
    }
  }

  async function saveField(field: keyof Sheet, value: number | string) {
    setSheet((s) => ({ ...s, [field]: value }));
    const res = await fetch("/api/daysheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, [field]: value }),
    });
    if (!res.ok) {
      onToast((await res.json().catch(() => ({})))?.error ?? "That didn't save");
      void load(date);
    }
  }

  async function addLine(section: Section) {
    const name = window.prompt(`Name for the new ${section === "SALES" ? "sales" : "money"} line`)?.trim();
    if (!name) return;
    const res = await fetch("/api/daysheet/lines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, name, negative: section === "PAYOUT", sortOrder: lines.length }),
    });
    if (!res.ok) return onToast("Couldn't add that line");
    await load(date);
    onToast(`${name} added`);
  }

  async function renameLine(line: Line) {
    const name = window.prompt("Rename this line", line.name)?.trim();
    if (!name || name === line.name) return;
    const res = await fetch("/api/daysheet/lines", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: line.id, name }),
    });
    if (!res.ok) return onToast("Couldn't rename that line");
    setLines((ls) => ls.map((l) => (l.id === line.id ? { ...l, name } : l)));
  }

  // Removed rather than deleted. A line carries every amount ever entered
  // against it, so deleting one takes a slice out of every past day with it —
  // this hides it from today onward and leaves the history readable.
  async function removeLine(line: Line) {
    if (!window.confirm(`Remove "${line.name}" from the sheet?\n\nFigures already entered against it are kept.`)) return;
    const res = await fetch("/api/daysheet/lines", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: line.id, active: false }),
    });
    if (!res.ok) return onToast("Couldn't remove that line");
    setLines((ls) => ls.filter((l) => l.id !== line.id));
    onToast(`${line.name} removed`);
  }

  const shown = useMemo(() => lines.filter((l) => l.active), [lines]);
  const sumOf = useCallback(
    (section: Section) => shown.filter((l) => l.section === section).reduce((t, l) => t + (amounts[l.id] || 0), 0),
    [shown, amounts]
  );

  const sales = sumOf("SALES");
  const otherIncome = sumOf("OTHER_INCOME");
  const accountedFor = sumOf("MONEY_IN");
  const paidOut = sumOf("PAYOUT");

  // Total In is what the day produced. Total Out is what can be shown for it.
  // The gap between them is the only number on this screen anybody argues
  // about, so it gets said plainly rather than left to be worked out.
  const totalIn = sales + otherIncome;
  const totalOut = accountedFor + paidOut;
  const diff = totalOut - totalIn;
  const overShort = Math.abs(diff) < 0.005 ? "balanced" : diff > 0 ? "over" : "short";

  const ringUp = sheet.totalizerEnd - sheet.totalizerBegin;

  return (
    <div className="ds-wrap">
      <div className="ds-head">
        <div className="ds-date">
          <label htmlFor="ds-date">Day</label>
          <input id="ds-date" type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className={`btn btn-sm ${editing ? "btn-gold" : "btn-ghost"}`} onClick={() => setEditing((v) => !v)}>
          {editing ? "Done editing lines" : "Edit lines"}
        </button>
      </div>

      {/* The answer, before the detail that produces it. */}
      <div className="ds-verdict">
        <div className="ds-fig">
          <span className="k">Total in</span>
          <span className="v">{money(totalIn)}</span>
        </div>
        <div className="ds-fig">
          <span className="k">Total out</span>
          <span className="v">{money(totalOut)}</span>
        </div>
        <div className={`ds-fig ds-gap ${overShort}`}>
          <span className="k">{overShort === "balanced" ? "Balanced" : overShort}</span>
          <span className="v">{overShort === "balanced" ? money(0) : money(Math.abs(diff))}</span>
        </div>
      </div>

      {loading ? (
        <p className="footer-note">Loading…</p>
      ) : (
        <div className="ds-cols">
          {SECTIONS.map((sec) => {
            const mine = shown.filter((l) => l.section === sec.id);
            return (
              <div className="card ds-card" key={sec.id}>
                <div className="card-head">
                  <h3>{sec.label}</h3>
                  <span className="row-value">{money(sumOf(sec.id))}</span>
                </div>
                <div className="card-body">
                  <p className="ds-blurb">{sec.blurb}</p>
                  {mine.length === 0 && <p className="footer-note">No lines yet.</p>}
                  {mine.map((l) => (
                    <div className="field-row" key={l.id}>
                      <label>
                        {l.name}
                        {l.section === "SALES" && !l.taxable && <span className="hint">Not taxed</span>}
                      </label>
                      {editing ? (
                        <span className="ds-lineactions">
                          <button className="btn btn-sm btn-ghost" onClick={() => renameLine(l)}>
                            Rename
                          </button>
                          <button className="btn btn-sm btn-ghost" onClick={() => removeLine(l)}>
                            Remove
                          </button>
                        </span>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          inputMode="decimal"
                          className="no-spin"
                          defaultValue={amounts[l.id] ?? ""}
                          placeholder="0.00"
                          key={`${l.id}-${date}-${amounts[l.id] ?? ""}`}
                          onBlur={(e) => saveAmount(l.id, e.target.value)}
                        />
                      )}
                    </div>
                  ))}
                  {editing && (
                    <button className="btn btn-sm btn-gold btn-block" onClick={() => addLine(sec.id)} style={{ marginTop: 10 }}>
                      + Add a line
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* The figures every till has, whatever a store calls the rest. */}
          <div className="card ds-card">
            <div className="card-head">
              <h3>Register</h3>
              <span className="row-value">{money(ringUp)}</span>
            </div>
            <div className="card-body">
              <p className="ds-blurb">Straight off the till, before anything is split up</p>
              <NumRow label="Totalizer begin" value={sheet.totalizerBegin} onSave={(v) => saveField("totalizerBegin", v)} />
              <NumRow label="Totalizer end" value={sheet.totalizerEnd} onSave={(v) => saveField("totalizerEnd", v)} />
              <div className="field-row readonly">
                <label>
                  Rang up<span className="hint">End less begin</span>
                </label>
                <input type="text" value={money(ringUp)} disabled />
              </div>
              <NumRow label="Voids" value={sheet.voids} onSave={(v) => saveField("voids", v)} />
              <NumRow label="Customer count" value={sheet.customerCount} onSave={(v) => saveField("customerCount", v)} whole />
            </div>
          </div>

          <div className="card ds-card">
            <div className="card-head">
              <h3>Drawer</h3>
              <span className="row-value">{money(sheet.closingMoney - sheet.openingMoney)}</span>
            </div>
            <div className="card-body">
              <p className="ds-blurb">What was in it at open and at close</p>
              <NumRow label="Opening money" value={sheet.openingMoney} onSave={(v) => saveField("openingMoney", v)} />
              <NumRow label="Closing money" value={sheet.closingMoney} onSave={(v) => saveField("closingMoney", v)} />
              <div className="ticket-divider" />
              <label className="ds-noteslabel" htmlFor="ds-notes">
                Notes
              </label>
              <textarea
                id="ds-notes"
                className="ds-notes"
                defaultValue={sheet.notes}
                placeholder="Anything about today worth remembering"
                key={`notes-${date}`}
                onBlur={(e) => saveField("notes", e.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      <p className="footer-note">
        Every line here is yours to name. Use <strong>Edit lines</strong> to add what this store actually sells and
        remove what it doesn&apos;t — figures already entered against a removed line are kept.
      </p>
    </div>
  );
}

function NumRow({
  label,
  value,
  onSave,
  whole,
}: {
  label: string;
  value: number;
  onSave: (v: number) => void;
  whole?: boolean;
}) {
  return (
    <div className="field-row">
      <label>{label}</label>
      <input
        type="number"
        step={whole ? "1" : "0.01"}
        min="0"
        inputMode={whole ? "numeric" : "decimal"}
        className="no-spin"
        defaultValue={value || ""}
        placeholder={whole ? "0" : "0.00"}
        key={`${label}-${value}`}
        onBlur={(e) => onSave(whole ? Math.round(Number(e.target.value) || 0) : Number(e.target.value) || 0)}
      />
    </div>
  );
}
