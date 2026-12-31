"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  lotteryCountedHere,
  ownTaxLine,
  parseSheetExtras,
  expenseCashFrom,
  purchaseCashFrom,
  withExpenseCashFrom,
  taxCountedFrom,
  withLotteryCounted,
  withPurchaseCashFrom,
  withTaxFrom,
  type DaySheetSection,
} from "@/lib/modules/daySheet";
import { todayStr } from "./common";
import { DepartmentCatalogPanel } from "./DepartmentCatalogPanel";

// Everything about what the Daily close-out is made of, in the one place it
// is changed. Daily is for typing the day and nothing else.
//
// Three parts. The departments, which are picked from the standard list and
// are the same list the close-out and Purchases show — that is
// DepartmentCatalogPanel. The other lines of the sheet (accounted for, paid
// out, other income), which are the store's own words. And the switches for
// how the day is worked out.
//
// The departments part used to be a typed form here: a name box, a
// four-way tax class, and up and down arrows. It was replaced on request —
// names come from a list so every store's Tobacco is the same Tobacco, a
// department is taxed or it is not, and the Order number is a position.

interface Line {
  id: string;
  section: DaySheetSection;
  name: string;
  active: boolean;
}

const NAME_MAX = 60;

/* The parts of the close-out that are not departments. In the order the
   sheet shows them, and under the names it shows them by. */
const OTHER_LINES: { id: DaySheetSection; label: string; blurb: string; example: string }[] = [
  { id: "MONEY_IN", label: "Accounted for", blurb: "Where the day's takings ended up", example: "Cash, credit cards, EBT" },
  { id: "PAYOUT", label: "Paid out", blurb: "Cash that left the drawer", example: "Purchase payout" },
  { id: "OTHER_INCOME", label: "Other income", blurb: "Anything that came in outside the register", example: "ATM commission" },
];

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** The reply, and why it was refused if it was. */
async function send(url: string, init?: RequestInit): Promise<{ ok: boolean; body: Record<string, unknown> | null; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  const body = (await res?.json().catch(() => null)) as Record<string, unknown> | null;
  if (res?.ok) return { ok: true, body, why: "" };
  return { ok: false, body, why: typeof body?.error === "string" ? body.error : "No connection, so that didn't save. Try it again." };
}

const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function DepartmentsPanel({ onToast, onChanged }: { onToast: (m: string) => void; onChanged?: () => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [extras, setExtras] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  /* Held in a ref: the caller's function is a new one on every render, and
     a loader that depended on it would reload for ever. */
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);

  const load = useCallback(async () => {
    const [sheet, store] = await Promise.all([send("/api/daysheet/departments"), send("/api/store")]);
    if (!sheet.ok || !store.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setLines((sheet.body?.lines as Line[]) ?? []);
    setExtras(parseSheetExtras(store.body?.sheetExtras as string | null));
    setLoaded(true);
    changed.current?.();
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  /** Runs one change, says why if it was refused, and redraws from the server. */
  async function change(work: () => Promise<{ ok: boolean; why: string }>, done?: string): Promise<boolean> {
    setBusy(true);
    const r = await work();
    await load();
    setBusy(false);
    if (!r.ok) onToast(r.why);
    else if (done) onToast(done);
    return r.ok;
  }

  const addLine = (section: DaySheetSection, name: string) =>
    change(() => send("/api/daysheet/lines", json("POST", { section, name, sortOrder: lines.length })), `${name} added`);

  const renameLine = (line: Line, name: string) =>
    change(() => send("/api/daysheet/lines", json("PATCH", { id: line.id, name })));

  function removeLine(line: Line) {
    if (!window.confirm(`Remove "${line.name}"?\n\nFigures already entered against it are kept, but past days stop counting them until you add it back.`)) return;
    void change(() => send("/api/daysheet/lines", json("PATCH", { id: line.id, active: false })), `${line.name} removed`);
  }

  async function saveExtras(next: string[]) {
    const before = extras;
    setExtras(next);
    const r = await send("/api/store", json("PATCH", { sheetExtras: next }));
    if (!r.ok) {
      onToast("Couldn't save that");
      setExtras(before);
    }
  }

  return (
    <div className="ds-setup">
      {/* The departments: picked from the standard list, taxed or not, in
          the order the store puts them. It loads itself, so it is drawn
          whether or not the rest of this screen could be read. */}
      <DepartmentCatalogPanel onToast={onToast} onChanged={() => void load()} />

      {failed ? (
        <div className="empty-state">
          <p style={{ fontWeight: 700 }}>No connection, so the rest of the close-out&apos;s setup can&apos;t be opened yet.</p>
          <button className="btn btn-gold" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !loaded ? (
        <div className="empty-state">Loading…</div>
      ) : (
        <div className="ds-side">
          {OTHER_LINES.map((sec) => (
            <LineList
              key={sec.id}
              sec={sec}
              lines={lines.filter((l) => l.section === sec.id && l.active)}
              busy={busy}
              onAdd={(name) => addLine(sec.id, name)}
              onRename={renameLine}
              onRemove={removeLine}
            />
          ))}

          <SheetOptions extras={extras} ownLine={ownTaxLine(lines)} onSave={(next) => void saveExtras(next)} />
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   Accounted for, paid out, other income: a name each and nothing else.
--------------------------------------------------------- */
function LineList({
  sec,
  lines,
  busy,
  onAdd,
  onRename,
  onRemove,
}: {
  sec: { id: DaySheetSection; label: string; blurb: string; example: string };
  lines: Line[];
  busy: boolean;
  onAdd: (name: string) => Promise<boolean>;
  onRename: (line: Line, name: string) => Promise<boolean>;
  onRemove: (line: Line) => void;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  async function rename(line: Line) {
    const next = renaming?.name.trim() ?? "";
    setRenaming(null);
    if (next && next !== line.name) await onRename(line, next);
  }

  return (
    <section className="card ds-card">
      <div className="card-head">
        <h3>
          {sec.label} <span className="ds-count">{lines.length}</span>
        </h3>
      </div>
      <div className="card-body">
        <p className="ds-lead">{sec.blurb}.</p>
        <ul className="ds-list">
          {lines.map((l) => (
            <li key={l.id} className="ds-row">
              <div className="ds-rowline">
                {renaming?.id === l.id ? (
                  <input
                    type="text"
                    className="ds-rename"
                    value={renaming.name}
                    maxLength={NAME_MAX}
                    aria-label={`New name for ${l.name}`}
                    autoFocus
                    onChange={(e) => setRenaming({ id: l.id, name: e.target.value })}
                    onBlur={() => void rename(l)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <strong className="ds-linename">{l.name}</strong>
                )}
                <span className="ds-acts">
                  <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setRenaming({ id: l.id, name: l.name })}>
                    Edit
                  </button>
                  <button className="btn btn-sm btn-ghost ds-remove" disabled={busy} aria-label={`Remove ${l.name}`} onClick={() => onRemove(l)}>
                    Remove
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="ds-addline"
          onSubmit={async (e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n || busy) return;
            if (await onAdd(n)) setName("");
          }}
        >
          <input
            type="text"
            value={name}
            maxLength={NAME_MAX}
            placeholder={sec.example}
            aria-label={`New ${sec.label.toLowerCase()} line`}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn btn-sm btn-gold" disabled={busy || !name.trim()}>
            Add
          </button>
        </form>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------
   How this store's close-out is worked out.

   These were buttons that appeared on Daily in its editing mode, each beside
   the figure it changed. They are decisions about the shop, made once, and
   they sit with the rest of them now.
--------------------------------------------------------- */
function SheetOptions({ extras, ownLine, onSave }: { extras: string[]; ownLine?: string; onSave: (next: string[]) => void }) {
  const from = taxCountedFrom(extras, Boolean(ownLine));
  const [day, setDay] = useState(from ?? todayStr());
  const boughtFrom = purchaseCashFrom(extras);
  const [boughtDay, setBoughtDay] = useState(boughtFrom ?? todayStr());
  const spentFrom = expenseCashFrom(extras);
  const [spentDay, setSpentDay] = useState(spentFrom ?? todayStr());
  const lotteryHere = lotteryCountedHere(extras);

  return (
    <section className="card ds-card">
      <div className="card-head">
        <h3>How the day is worked out</h3>
      </div>
      <div className="card-body ds-options">
        <div className="ds-option">
          <label className="ds-check">
            <input type="checkbox" checked={lotteryHere} aria-label="Lottery counts toward the day" onChange={(e) => onSave(withLotteryCounted(extras, e.target.checked))} />
            <span>
              Lottery is counted here{" "}
              <em>Turn off if lottery money is kept in its own drawer. The figures stay on Daily, out of Total in and the over or short</em>
            </span>
          </label>
        </div>

        <div className="ds-option">
          <strong>Sales tax</strong>
          <p className="ds-lead">
            {from ? `Counted on Daily from ${dayLabel(from)} on.` : "Not counted on Daily."}{" "}
            {ownLine
              ? `This sheet has a line called ${ownLine}. Remove it if that is where the tax gets typed, or it will be counted twice.`
              : "The rate comes from Tax › Rates & setup."}
          </p>
          <div className="ds-taxrow">
            <input type="date" value={day} aria-label="Count sales tax from this day" onChange={(e) => setDay(e.target.value)} />
            <button className="btn btn-sm btn-gold" disabled={!day || day === from} onClick={() => onSave(withTaxFrom(extras, day))}>
              {from ? "Change the start day" : "Count from this day"}
            </button>
            {from && (
              <button className="btn btn-sm btn-ghost" onClick={() => onSave(withTaxFrom(extras, null))}>
                Stop counting
              </button>
            )}
          </div>
        </div>

        {/* The same shape as sales tax, for the same reason: a day already
            closed must not move because the app learned something new. */}
        <div className="ds-option">
          <strong>Purchases paid in cash</strong>
          <p className="ds-lead">
            {boughtFrom
              ? `Counted as paid out on Daily from ${dayLabel(boughtFrom)} on.`
              : "Not counted on Daily."}{" "}
            Cash only, from Daily › Purchases. A figure typed on the Purchase Payout line is used instead.
          </p>
          <div className="ds-taxrow">
            <input type="date" value={boughtDay} aria-label="Count cash purchases from this day" onChange={(e) => setBoughtDay(e.target.value)} />
            <button className="btn btn-sm btn-gold" disabled={!boughtDay || boughtDay === boughtFrom} onClick={() => onSave(withPurchaseCashFrom(extras, boughtDay))}>
              {boughtFrom ? "Change the start day" : "Count from this day"}
            </button>
            {boughtFrom && (
              <button className="btn btn-sm btn-ghost" onClick={() => onSave(withPurchaseCashFrom(extras, null))}>
                Stop counting
              </button>
            )}
          </div>
        </div>

        <div className="ds-option">
          <strong>Expenses paid in cash</strong>
          <p className="ds-lead">
            {spentFrom ? `Counted as paid out on Daily from ${dayLabel(spentFrom)} on.` : "Not counted on Daily."} Cash only, from Daily › Expenses. A
            figure typed on the Expense Payout line is used instead.
          </p>
          <div className="ds-taxrow">
            <input type="date" value={spentDay} aria-label="Count cash expenses from this day" onChange={(e) => setSpentDay(e.target.value)} />
            <button className="btn btn-sm btn-gold" disabled={!spentDay || spentDay === spentFrom} onClick={() => onSave(withExpenseCashFrom(extras, spentDay))}>
              {spentFrom ? "Change the start day" : "Count from this day"}
            </button>
            {spentFrom && (
              <button className="btn btn-sm btn-ghost" onClick={() => onSave(withExpenseCashFrom(extras, null))}>
                Stop counting
              </button>
            )}
          </div>
        </div>

        <div className="ds-option">
          <strong>Also show on Daily</strong>
          <p className="ds-lead">Counting the safe and the coin tray by denomination, if this store does.</p>
          <div className="ds-taxrow">
            {([["safe", "Safe"], ["change", "Change"]] as const).map(([id, label]) => (
              <label className="ds-check" key={id}>
                <input
                  type="checkbox"
                  checked={extras.includes(id)}
                  onChange={(e) => onSave(e.target.checked ? [...extras, id] : extras.filter((x) => x !== id))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
