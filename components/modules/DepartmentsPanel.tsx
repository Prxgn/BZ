"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TAX_CLASSES, asTaxClass, type TaxClass } from "@/lib/tax/rates";
import {
  departmentKey,
  lotteryCountedHere,
  ownTaxLine,
  parseSheetExtras,
  taxCountedFrom,
  withLotteryCounted,
  withTaxFrom,
  type DaySheetSection,
} from "@/lib/modules/daySheet";
import { CODE_MAX, departmentCode, moveInOrder } from "@/lib/modules/departments";
import {
  departmentChange,
  marginChanged,
  marginPercent,
  marginShare,
  taxBadge,
  type DepartmentDraft,
} from "@/lib/modules/departmentSetup";
import { todayStr } from "./common";

// Everything about what the Daily close-out is made of, in the one place it
// is changed.
//
// It used to be split. Daily had an "Edit departments" mode for the order,
// the names and what was on the sheet; Setup had a second list for the tax
// class, the register number and the margin. So the answer to "where do I
// change a department" was "it depends which part", and the screen a manager
// keys a day on carried rename, remove and drag handles one tap away from
// the figures. Now Daily is for typing the day and nothing else, and a
// department is defined, arranged, added and removed here.
//
// Laid out the way the register's own back office lays it out, because that
// is the list every owner has already learned to read: the number, the name,
// what it is taxed as, and an edit and a remove at the end of the row.

interface Line {
  id: string;
  section: DaySheetSection;
  name: string;
  taxClass: TaxClass;
  departmentId: string | null;
  code: string;
  counts: boolean;
  negative: boolean;
  active: boolean;
}

interface Department {
  id: string;
  name: string;
  code?: string | null;
  taxClass: string;
  margin?: number | null;
  countsToDay?: boolean | null;
  negative?: boolean | null;
}

const NAME_MAX = 60;

/* The parts of the close-out that are not departments. In the order the
   sheet shows them, and under the names it shows them by. */
const OTHER_LINES: { id: DaySheetSection; label: string; blurb: string; example: string }[] = [
  { id: "MONEY_IN", label: "Accounted for", blurb: "Where the day's takings ended up", example: "Cash, credit cards, EBT" },
  { id: "PAYOUT", label: "Paid out", blurb: "Cash that left the drawer", example: "Purchase payout" },
  { id: "OTHER_INCOME", label: "Other income", blurb: "Anything that came in outside the register", example: "ATM commission" },
];

const NEW_DEPARTMENT: DepartmentDraft = { code: "", name: "", taxClass: "STANDARD", margin: "", counts: true, negative: false };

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
  const [departments, setDepartments] = useState<Department[]>([]);
  const [extras, setExtras] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The department whose form is open: its id, "new", or nothing. */
  const [open, setOpen] = useState<string | null>(null);
  /* The row being dragged, by index. Held here rather than leaning on the
     drag event's own data, which Safari will not read during dragover. */
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  /* Held in a ref: the caller's function is a new one on every render, and
     a loader that depended on it would reload for ever. */
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);

  /* Three reads, because three routes own the parts. The close-out's route
     knows which departments are on the sheet and in what order; Setup's
     knows the margin, which the close-out never reads and so never sends. */
  const load = useCallback(async () => {
    const [sheet, chart, store] = await Promise.all([
      send("/api/daysheet/departments"),
      send("/api/setup/departments"),
      send("/api/store"),
    ]);
    if (!sheet.ok || !chart.ok || !store.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setLines((sheet.body?.lines as Line[]) ?? []);
    setDepartments((chart.body?.rows as Department[]) ?? []);
    setExtras(parseSheetExtras(store.body?.sheetExtras as string | null));
    setLoaded(true);
    changed.current?.();
  }, []);

  /* A sales line from before departments existed has no tax class anywhere
     that can be changed. Opening this screen makes each one a department,
     once, and the server does nothing if there are none. */
  const adopted = useRef(false);
  useEffect(() => {
    void (async () => {
      if (!adopted.current) {
        adopted.current = true;
        await send("/api/daysheet/departments", json("POST", { adopt: true }));
      }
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

  const onSheet = lines.filter((l) => l.section === "SALES" && l.active);
  const shown = new Set(onSheet.map((l) => l.departmentId));
  const offSheet = departments.filter((d) => !shown.has(d.id));
  const byId = new Map(departments.map((d) => [d.id, d]));

  const draftOf = (d: Department | undefined, l?: Line): DepartmentDraft => ({
    code: (l?.code ?? d?.code ?? "").trim(),
    name: l?.name ?? d?.name ?? "",
    taxClass: l?.taxClass ?? asTaxClass(d?.taxClass) ?? "STANDARD",
    margin: marginPercent(d?.margin),
    counts: l ? l.counts : d?.countsToDay !== false,
    negative: l ? l.negative : Boolean(d?.negative),
  });

  /* ---------------------------------------------------------
     Saving a department
  --------------------------------------------------------- */

  async function saveMargin(id: string | undefined, draft: DepartmentDraft) {
    const margin = marginShare(draft.margin);
    if (!id || margin === null) return { ok: true, why: "" };
    return send("/api/setup/departments", json("PATCH", { id, margin }));
  }

  async function saveNew(draft: DepartmentDraft, onDaily: boolean) {
    if (!onDaily) {
      // Kept for Purchases only. It never reaches the close-out, so Setup's
      // own route makes it and there is no line to make beside it.
      return send(
        "/api/setup/departments",
        json("POST", {
          name: draft.name.trim(),
          code: draft.code,
          taxClass: draft.taxClass,
          taxable: draft.taxClass === "STANDARD" || draft.taxClass === "FOOD",
          margin: marginShare(draft.margin) ?? 0,
          countsToDay: draft.counts,
          negative: draft.negative,
          active: true,
          sortOrder: (departments.length + 1) * 10,
        })
      );
    }
    const made = await send(
      "/api/daysheet/departments",
      json("POST", { name: draft.name, taxClass: draft.taxClass, code: draft.code, countsToDay: draft.counts, negative: draft.negative })
    );
    if (!made.ok) return made;
    const key = departmentKey(draft.name);
    const dept = ((made.body?.departments as Department[]) ?? []).find((d) => departmentKey(d.name) === key);
    return saveMargin(dept?.id, draft);
  }

  async function saveExisting(d: Department, line: Line | undefined, before: DepartmentDraft, draft: DepartmentDraft) {
    const changed = departmentChange(before, draft);
    if (Object.keys(changed).length > 0) {
      /* On the close-out, its route does the saving: it refuses a second
         department of the same name and keeps the line in step. Off it,
         there is no line, and Setup's own route is the whole of it. */
      const r = line
        ? await send("/api/daysheet/departments", json("PATCH", { lineId: line.id, ...changed }))
        : await send(
            "/api/setup/departments",
            json("PATCH", {
              id: d.id,
              ...changed,
              ...(changed.taxClass ? { taxable: draft.taxClass === "STANDARD" || draft.taxClass === "FOOD" } : {}),
            })
          );
      if (!r.ok) return r;
    }
    return marginChanged(before, draft) ? saveMargin(d.id, draft) : { ok: true, why: "" };
  }

  /* ---------------------------------------------------------
     On and off the close-out, and gone for good
  --------------------------------------------------------- */

  function takeOff(line: Line) {
    /* Taken off, not deleted. The line carries every figure ever typed
       against it, and deleting it would take a slice out of every past day. */
    if (!window.confirm(`Take ${line.name} off the Daily close-out?\n\nFigures already entered against it are kept. It stays in the list below, and can be put back.`)) return;
    void change(() => send("/api/daysheet/lines", json("PATCH", { id: line.id, active: false })), `${line.name} taken off Daily`);
  }

  function putBack(d: Department) {
    void change(() => send("/api/daysheet/departments", json("POST", { departmentId: d.id })), `${d.name} is on Daily`);
  }

  function removeForGood(d: Department) {
    if (!window.confirm(`Delete ${d.name} for good?\n\nA department with past sales on Daily cannot be deleted, and will stay here.`)) return;
    void change(() => send(`/api/setup/departments?id=${encodeURIComponent(d.id)}`, { method: "DELETE" }), `${d.name} deleted`);
  }

  /* The list as it should now read, sent whole rather than as "move this one
     up": a drag is a dozen small moves, and one of them going missing leaves
     the order silently wrong on one device and not the other. */
  const move = (from: number, to: number) => {
    if (busy || from === to || to < 0 || to >= onSheet.length) return;
    const next = moveInOrder(onSheet, from, to);
    void change(() => send("/api/daysheet/departments", json("PATCH", { order: next.map((l) => l.id) })));
  };

  /* ---------------------------------------------------------
     The lines that are not departments
  --------------------------------------------------------- */

  const addLine = (section: DaySheetSection, name: string) =>
    change(() => send("/api/daysheet/lines", json("POST", { section, name, sortOrder: lines.length })), `${name} added`);

  const renameLine = (line: Line, name: string) =>
    change(() => send("/api/daysheet/lines", json("PATCH", { id: line.id, name })));

  function removeLine(line: Line) {
    if (!window.confirm(`Remove "${line.name}"?\n\nFigures already entered against it are kept, but past days stop counting them until you add it back.`)) return;
    void change(() => send("/api/daysheet/lines", json("PATCH", { id: line.id, active: false })), `${line.name} removed`);
  }

  /* ---------------------------------------------------------
     The store's switches for the close-out
  --------------------------------------------------------- */

  async function saveExtras(next: string[]) {
    const before = extras;
    setExtras(next);
    const r = await send("/api/store", json("PATCH", { sheetExtras: next }));
    if (!r.ok) {
      onToast("Couldn't save that");
      setExtras(before);
    }
  }

  if (failed) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700 }}>No connection, so the departments can&apos;t be opened yet.</p>
        <button className="btn btn-gold" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!loaded) return <div className="empty-state">Loading…</div>;

  const editorFor = (d: Department, line?: Line) => {
    const before = draftOf(d, line);
    return (
      <DepartmentForm
        start={before}
        busy={busy}
        onCancel={() => setOpen(null)}
        onSave={async (draft) => {
          if (await change(() => saveExisting(d, line, before, draft), `${draft.name.trim()} saved`)) setOpen(null);
        }}
      />
    );
  };

  return (
    <div className="ds-setup">
      <section className="card ds-card">
        <div className="card-head">
          <h3>
            Departments <span className="ds-count">{onSheet.length + offSheet.length}</span>
          </h3>
          <button className="btn btn-sm btn-gold" disabled={busy} onClick={() => setOpen(open === "new" ? null : "new")}>
            + Add department
          </button>
        </div>
        <div className="card-body">
          <p className="ds-lead">
            What the register rings sales under. Money typed against a department on Daily is used to balance the
            day&apos;s short or over, unless it is marked as counted elsewhere.
          </p>

          {open === "new" && (
            <DepartmentForm
              start={NEW_DEPARTMENT}
              isNew
              busy={busy}
              onCancel={() => setOpen(null)}
              onSave={async (draft, onDaily) => {
                if (await change(() => saveNew(draft, onDaily), `${draft.name.trim()} added`)) setOpen(null);
              }}
            />
          )}

          {onSheet.length === 0 && offSheet.length === 0 && open !== "new" && (
            <p className="ds-empty">No departments yet. Add the ones your register report prints.</p>
          )}

          {onSheet.length > 0 && (
            <ul className="ds-list" aria-label="Departments on the Daily close-out">
              {onSheet.map((l, i) => {
                const d = l.departmentId ? byId.get(l.departmentId) : undefined;
                const id = d?.id ?? l.id;
                return (
                  <li
                    key={l.id}
                    className={`ds-row${dragging === i ? " dragging" : ""}${over === i && dragging !== null && dragging !== i ? " over" : ""}`}
                    /* Only the handle starts a drag. A draggable row cannot
                       have its text selected: the browser picks the row up. */
                    draggable={false}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOver(i);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragging !== null) move(dragging, i);
                      setDragging(null);
                      setOver(null);
                    }}
                  >
                    <div className="ds-rowline">
                      {/* Drag for a mouse, arrows for everything else. A phone
                          gets no HTML5 drag events at all. */}
                      <span className="ds-order">
                        <span
                          className="cs-grip"
                          draggable
                          role="button"
                          tabIndex={-1}
                          aria-label={`Drag ${l.name} to reorder`}
                          title="Drag to reorder"
                          onDragStart={(e) => {
                            // Firefox starts no drag at all without something on it.
                            e.dataTransfer.setData("text/plain", l.id);
                            e.dataTransfer.effectAllowed = "move";
                            setDragging(i);
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setOver(null);
                          }}
                        >
                          ⠿
                        </span>
                        <button className="cs-nudge" disabled={busy || i === 0} aria-label={`Move ${l.name} up`} onClick={() => move(i, i - 1)}>
                          ▲
                        </button>
                        <button
                          className="cs-nudge"
                          disabled={busy || i === onSheet.length - 1}
                          aria-label={`Move ${l.name} down`}
                          onClick={() => move(i, i + 1)}
                        >
                          ▼
                        </button>
                      </span>
                      <DepartmentFace code={l.code} name={l.name} taxClass={l.taxClass} counts={l.counts} negative={l.negative} />
                      <span className="ds-acts">
                        {d && (
                          <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setOpen(open === id ? null : id)}>
                            Edit
                          </button>
                        )}
                        <button className="btn btn-sm btn-ghost ds-remove" disabled={busy} aria-label={`Take ${l.name} off Daily`} title="Take off the Daily close-out" onClick={() => takeOff(l)}>
                          Remove
                        </button>
                      </span>
                    </div>
                    {d && open === id && editorFor(d, l)}
                  </li>
                );
              })}
            </ul>
          )}

          {offSheet.length > 0 && (
            <>
              <h4 className="ds-sub">Not on the Daily close-out</h4>
              <p className="ds-lead">Kept for Purchases and for past days. Nothing is typed against these on Daily.</p>
              <ul className="ds-list" aria-label="Departments not on the Daily close-out">
                {offSheet.map((d) => (
                  <li key={d.id} className="ds-row ds-off">
                    <div className="ds-rowline">
                      <DepartmentFace
                        code={d.code ?? ""}
                        name={d.name}
                        taxClass={asTaxClass(d.taxClass) ?? "STANDARD"}
                        counts={d.countsToDay !== false}
                        negative={Boolean(d.negative)}
                      />
                      <span className="ds-acts">
                        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => putBack(d)}>
                          Put on Daily
                        </button>
                        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setOpen(open === d.id ? null : d.id)}>
                          Edit
                        </button>
                        <button className="btn btn-sm btn-ghost ds-remove" disabled={busy} aria-label={`Delete ${d.name}`} onClick={() => removeForGood(d)}>
                          Delete
                        </button>
                      </span>
                    </div>
                    {open === d.id && editorFor(d)}
                  </li>
                ))}
              </ul>
            </>
          )}

          <ul className="ds-key">
            <li>
              <span className="ds-badge ds-elsewhere">Counted elsewhere</span> for fuel and lottery, which this app counts
              from their own screens. Still typed and reported, not added to the day twice.
            </li>
            <li>
              <span className="ds-badge ds-neg">Neg</span> a paidout department: it comes off the day&apos;s sales.
            </li>
          </ul>
        </div>
      </section>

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

        <SheetOptions
          extras={extras}
          ownLine={ownTaxLine(lines)}
          onSave={(next) => void saveExtras(next)}
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   One department, as the list reads it.
--------------------------------------------------------- */
function DepartmentFace({
  code,
  name,
  taxClass,
  counts,
  negative,
}: {
  code: string;
  name: string;
  taxClass: TaxClass;
  counts: boolean;
  negative: boolean;
}) {
  const tax = taxBadge(taxClass);
  return (
    <span className="ds-face">
      {/* The number first and in a box of its own: it is what the printout is
          sorted by and what somebody's finger is on while they read down. */}
      <span className={`ds-no${departmentCode(code) ? "" : " none"}`}>{departmentCode(code) || "—"}</span>
      <span className="ds-what">
        <strong>{name}</strong>
        <span className="ds-badges">
          <span className={`ds-badge ds-${tax.tone}`}>{tax.label}</span>
          {!counts && <span className="ds-badge ds-elsewhere">Counted elsewhere</span>}
          {negative && <span className="ds-badge ds-neg">Neg</span>}
        </span>
      </span>
    </span>
  );
}

/* ---------------------------------------------------------
   The form for one department: everything about it, in one place.
--------------------------------------------------------- */
function DepartmentForm({
  start,
  isNew,
  busy,
  onSave,
  onCancel,
}: {
  start: DepartmentDraft;
  isNew?: boolean;
  busy: boolean;
  onSave: (draft: DepartmentDraft, onDaily: boolean) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<DepartmentDraft>(start);
  const [onDaily, setOnDaily] = useState(true);
  const set = <K extends keyof DepartmentDraft>(k: K, v: DepartmentDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  const nameOk = d.name.trim().length > 0 && d.name.trim().length <= NAME_MAX;
  const marginOk = marginShare(d.margin) !== null;
  const reclassed = !isNew && d.taxClass !== start.taxClass;

  return (
    <form
      className="ds-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!nameOk || !marginOk || busy) return;
        /* The one change here that reaches back into closed days. Said
           before it is made, not discovered on next month's tax figure. */
        if (reclassed && !window.confirm(`Change how ${d.name.trim()} is taxed?\n\nEvery day already entered against it is re-worked at the new class, so past days' sales tax will change.`)) return;
        onSave(d, onDaily);
      }}
    >
      <div className="ds-fields">
        <label className="ds-f ds-f-no">
          <span>Register no.</span>
          <input type="text" value={d.code} maxLength={CODE_MAX} placeholder="104" inputMode="numeric" onChange={(e) => set("code", e.target.value)} />
        </label>
        <label className="ds-f ds-f-name">
          <span>Name</span>
          <input type="text" value={d.name} maxLength={NAME_MAX} placeholder="Tobacco" autoFocus={isNew} onChange={(e) => set("name", e.target.value)} />
        </label>
        <label className="ds-f">
          <span>Tax class</span>
          <select value={d.taxClass} onChange={(e) => set("taxClass", (asTaxClass(e.target.value) ?? "STANDARD") as TaxClass)}>
            {TAX_CLASSES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ds-f ds-f-no">
          <span>Margin %</span>
          <input type="text" value={d.margin} placeholder="30" inputMode="decimal" onChange={(e) => set("margin", e.target.value)} />
        </label>
      </div>
      <p className="ds-hint">
        {TAX_CLASSES.find((c) => c.value === d.taxClass)?.hint}. Margin is the share of the selling price this department
        keeps, used to fill in retail on Purchases.
      </p>
      {!marginOk && <p className="ds-hint ds-bad">A margin is between 0 and 100.</p>}

      <div className="ds-checks">
        <label className="ds-check">
          <input type="checkbox" checked={d.counts} onChange={(e) => set("counts", e.target.checked)} />
          <span>
            Counted here <em>Turn off for fuel and lottery departments, which are counted on their own screens</em>
          </span>
        </label>
        <label className="ds-check">
          <input type="checkbox" checked={d.negative} onChange={(e) => set("negative", e.target.checked)} />
          <span>
            Paidout <em>Subtracts from the day&apos;s sales instead of adding to them</em>
          </span>
        </label>
        {isNew && (
          <label className="ds-check">
            <input type="checkbox" checked={onDaily} onChange={(e) => setOnDaily(e.target.checked)} />
            <span>
              On the Daily close-out <em>Turn off for a department used on Purchases only</em>
            </span>
          </label>
        )}
      </div>

      <div className="ds-formacts">
        <button type="submit" className="btn btn-sm btn-gold" disabled={busy || !nameOk || !marginOk}>
          {isNew ? "Add department" : "Save"}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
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
