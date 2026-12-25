"use client";

import { useEffect, useRef, useState } from "react";
import { departmentKey } from "@/lib/modules/daySheet";
import { departmentCode, moveInOrder } from "@/lib/modules/departments";
import { CATALOG_GROUPS, DEPARTMENT_CATALOG } from "@/lib/modules/departmentCatalog";

// Changing which departments the close-out has, and what order they come in.
//
// The department here is the one in Setup, not a copy of it. What that means
// is divided deliberately: ARRANGING them is this screen's job, because this
// is the screen somebody is looking at while they key a day and think "those
// two are the wrong way round". DEFINING them — taxed or not, the register
// number, the margin — is Setup's, because it is set once and lived with.
//
// Names are not typed. A department is one of the standard list, so that
// every store's Tobacco is the same Tobacco and reports can line up on it.

export interface SheetDepartment {
  id: string;
  name: string;
  taxClass: string;
  code?: string;
  countsToDay?: boolean;
  negative?: boolean;
}

export interface DepartmentLine {
  id: string;
  name: string;
  taxable: boolean;
  departmentId: string | null;
  code: string;
  counts: boolean;
  negative: boolean;
}

/** Sends the change and shows what the server says. False if it was refused. */
export type ChangeDepartments = (method: "POST" | "PATCH", body: Record<string, unknown>) => Promise<boolean>;

export function SheetDepartments({
  lines,
  departments,
  onChange,
  onRemove,
}: {
  lines: DepartmentLine[];
  departments: SheetDepartment[];
  onChange: ChangeDepartments;
  onRemove: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  /* The row being dragged, by index. Held here rather than leaning on the
     drag event's own data, which Safari will not read during dragover. */
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  /* A line that was never a department cannot be set up anywhere, because
     Setup lists departments. Opening this panel brings them in. Once per
     mount, and the server is idempotent anyway. */
  const adopted = useRef(false);
  const orphans = lines.filter((l) => !l.departmentId).length;
  useEffect(() => {
    if (adopted.current || orphans === 0) return;
    adopted.current = true;
    void onChange("POST", { adopt: true });
  }, [orphans, onChange]);

  const onSheet = new Set(lines.map((l) => l.departmentId));
  const fromSetup = departments.filter((d) => !onSheet.has(d.id));
  /* Standard departments this store has not got at all yet — not in Setup,
     not on the sheet. Matched by name, since a store that typed "Tobacco"
     before the list existed already has that one. */
  const known = new Set([...departments.map((d) => departmentKey(d.name)), ...lines.map((l) => departmentKey(l.name))]);
  const fromList = DEPARTMENT_CATALOG.filter((c) => !known.has(departmentKey(c.name)));

  async function add(body: Record<string, unknown>) {
    setBusy(true);
    const ok = await onChange("POST", body);
    setBusy(false);
    return ok;
  }

  /* The list as it should now read, sent whole: a drag is a dozen small
     moves and one going missing leaves the order silently wrong. */
  async function saveOrder(next: DepartmentLine[]) {
    setBusy(true);
    await onChange("PATCH", { order: next.map((l) => l.id) });
    setBusy(false);
  }
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= lines.length) return;
    void saveOrder(moveInOrder(lines, from, to));
  };

  return (
    <div className="cs-depts">
      {lines.length > 1 && (
        <p className="cs-dept-hint">
          Drag a row by its handle to change the order, or set the Order number in Setup — the close-out, Setup and
          Purchases all follow it.
        </p>
      )}

      {lines.map((l, i) => (
        <Row
          key={l.id}
          line={l}
          dragging={dragging === i}
          over={over === i && dragging !== null && dragging !== i}
          onChange={onChange}
          onRemove={() => onRemove(l.id)}
          onDragStart={() => setDragging(i)}
          onDragOver={() => setOver(i)}
          onDrop={() => {
            if (dragging !== null) move(dragging, i);
            setDragging(null);
            setOver(null);
          }}
          onDragEnd={() => {
            setDragging(null);
            setOver(null);
          }}
        />
      ))}

      {fromSetup.length > 0 && (
        <div className="cs-dept-offer">
          <span>Already in Setup:</span>
          {fromSetup.map((d) => (
            <button key={d.id} className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void add({ departmentId: d.id })}>
              + {departmentCode(d.code) && <em className="cs-deptno">{departmentCode(d.code)}</em>} {d.name}
            </button>
          ))}
        </div>
      )}

      {/* The standard list, grouped the way a store thinks about its
          shelves. One tap puts it in Setup and on the sheet. There is no
          box to type a name into, on purpose. */}
      {fromList.length > 0 && (
        <details className="cs-dept-list">
          <summary>Add from the standard list ({fromList.length} left)</summary>
          {CATALOG_GROUPS.map((g) => {
            const rows = fromList.filter((c) => c.group === g);
            if (rows.length === 0) return null;
            return (
              <div className="cs-dept-group" key={g}>
                <span className="cs-dept-groupname">{g}</span>
                {rows.map((c) => (
                  <button key={c.key} className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void add({ catalog: c.key })}>
                    + {c.name}
                  </button>
                ))}
              </div>
            );
          })}
        </details>
      )}

      <ul className="cs-dept-key">
        <li>
          <strong>Counted here</strong> off for fuel and lottery, which this app already counts from their own screens.
          Still typed and still reported — just not added to the day twice
        </li>
        <li>
          <strong>Paidout</strong> a department that subtracts from sales rather than adding to them
        </li>
        <li>
          <strong>Taxed or not, register number, margin and order</strong> are in <strong>Setup &rsaquo; Departments</strong>.
          Set once and lived with; this screen is for what is on the sheet and the order it is in
        </li>
      </ul>
    </div>
  );
}

function Row({
  line,
  dragging,
  over,
  onChange,
  onRemove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  line: DepartmentLine;
  dragging: boolean;
  over: boolean;
  onChange: ChangeDepartments;
  onRemove: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  return (
    <div
      className={`cs-dept${dragging ? " dragging" : ""}${over ? " over" : ""}`}
      data-dept={departmentKey(line.name)}
      /* Only the handle starts a drag; a draggable row swallows text
         selection in anything inside it. */
      draggable={false}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      <span
        className="cs-grip"
        draggable
        role="button"
        tabIndex={-1}
        aria-label={`Drag ${line.name} to reorder`}
        title="Drag to reorder — or set the Order number in Setup"
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", line.id);
          e.dataTransfer.effectAllowed = "move";
          onDragStart();
        }}
        onDragEnd={onDragEnd}
      >
        ⠿
      </span>
      {departmentCode(line.code) && <em className="cs-deptno">{departmentCode(line.code)}</em>}
      {/* Said, not typed. The name is the standard list's. */}
      <span className="cs-dept-name">{line.name}</span>
      <span className="cs-dept-class" title="Change this in Setup › Departments">
        {line.taxable ? "Taxed" : "Not taxed"}
      </span>
      <span className="cs-dept-acts">
        <Flag
          on={line.counts}
          label={`${line.name} counts toward the day`}
          title="Off for fuel and lottery, which are counted on their own screens"
          onPick={(v) => void onChange("PATCH", { lineId: line.id, countsToDay: v })}
        >
          Counted here
        </Flag>
        <Flag
          on={line.negative}
          label={`${line.name} subtracts from sales`}
          title="A paidout line: it comes off the day's sales rather than adding to them"
          onPick={(v) => void onChange("PATCH", { lineId: line.id, negative: v })}
        >
          Paidout
        </Flag>
        <button className="btn btn-sm btn-ghost" aria-label={`Remove ${line.name}`} onClick={onRemove}>
          Remove
        </button>
      </span>
    </div>
  );
}

function Flag({
  on,
  label,
  title,
  children,
  onPick,
}: {
  on: boolean;
  label: string;
  title: string;
  children: React.ReactNode;
  onPick: (v: boolean) => void;
}) {
  return (
    <label className={`cs-dept-flag${on ? " on" : ""}`} title={title}>
      <input type="checkbox" checked={on} aria-label={label} onChange={(e) => onPick(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
