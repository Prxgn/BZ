"use client";

import { useEffect, useRef, useState } from "react";
import { TAX_CLASSES, type TaxClass } from "@/lib/tax/rates";
import { departmentKey } from "@/lib/modules/daySheet";
import { departmentCode, moveInOrder } from "@/lib/modules/departments";

// Changing which departments the close-out has, and what order they come in.
//
// The department here is the one in Setup, not a copy of it. What that means
// is divided deliberately: ARRANGING them is this screen's job, because this
// is the screen somebody is looking at while they key a day and think "those
// two are the wrong way round". DEFINING them — the tax class, the register
// number, the margin — is Setup's, because it is set once and lived with,
// and having it in two places made this panel a wall of dropdowns above the
// only figures anybody came here to type.

export interface SheetDepartment {
  id: string;
  name: string;
  taxClass: string;
  /** The register's own number for it, off the terminal report. */
  code?: string;
  countsToDay?: boolean;
  negative?: boolean;
}

export interface DepartmentLine {
  id: string;
  name: string;
  taxable: boolean;
  taxClass: TaxClass;
  departmentId: string | null;
  /** The register's number, blank until the store types one. */
  code: string;
  /** False where the money is counted on another screen — fuel, lottery. */
  counts: boolean;
  /** A paidout line: it subtracts from the day's sales. */
  negative: boolean;
}

/** Sends the change and shows what the server says. False if it was refused. */
export type ChangeDepartments = (method: "POST" | "PATCH", body: Record<string, unknown>) => Promise<boolean>;

const classLabel = (c: string) => TAX_CLASSES.find((t) => t.value === c)?.label ?? "Standard";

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
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  /* The row being dragged, by index. Held here rather than leaning on the
     drag event's own data, which Safari will not read during dragover —
     so the row under the cursor could never be worked out at the moment
     it mattered. */
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  /* A line that was never a department cannot be given a class, because
     the one place classes are set lists departments. So opening this panel
     brings them in. Once per mount, and the server is idempotent anyway. */
  const adopted = useRef(false);
  const orphans = lines.filter((l) => !l.departmentId).length;
  useEffect(() => {
    if (adopted.current || orphans === 0) return;
    adopted.current = true;
    void onChange("POST", { adopt: true });
  }, [orphans, onChange]);

  const shown = new Set(lines.map((l) => l.departmentId));
  const offered = departments.filter((d) => !shown.has(d.id));

  /* The list as it should now read. Sent whole rather than as "move this
     one up": a drag is a dozen small moves, and one of them going missing
     leaves the order silently wrong on one device and not the other. */
  async function saveOrder(next: DepartmentLine[]) {
    setBusy(true);
    await onChange("PATCH", { order: next.map((l) => l.id) });
    setBusy(false);
  }

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= lines.length) return;
    void saveOrder(moveInOrder(lines, from, to));
  };

  async function add(body: Record<string, unknown>) {
    setBusy(true);
    const ok = await onChange("POST", body);
    setBusy(false);
    return ok;
  }

  return (
    <div className="cs-depts">
      {lines.length > 1 && (
        <p className="cs-dept-hint">
          Drag a row by its handle to put the list in your own order, or use the arrows. The close-out, Setup and
          Purchases all follow it.
        </p>
      )}

      {lines.map((l, i) => (
        // Keyed on the name, so a refused or a cleaned-up one shows what is
        // really stored.
        <Row
          key={`${l.id}-${l.name}`}
          line={l}
          index={i}
          count={lines.length}
          busy={busy}
          dragging={dragging === i}
          over={over === i && dragging !== null && dragging !== i}
          onChange={onChange}
          onRemove={() => onRemove(l.id)}
          onMove={move}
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

      <form
        className="cs-dept cs-dept-new"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          if (await add({ name, taxClass: "STANDARD" })) setName("");
        }}
      >
        <input
          type="text"
          className="cs-dept-name"
          value={name}
          maxLength={60}
          placeholder="New department"
          aria-label="New department name"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-sm btn-gold" disabled={busy || !name.trim()}>
          Add
        </button>
        {/* It arrives taxed at the standard rate, which is what most things
            are. Anything else is a decision, and decisions are in Setup. */}
        <span className="cs-dept-note">Taxed as Standard until Setup says otherwise</span>
      </form>

      {offered.length > 0 && (
        <div className="cs-dept-offer">
          <span>From Setup:</span>
          {offered.map((d) => (
            <button
              key={d.id}
              className="btn btn-sm btn-ghost"
              disabled={busy}
              title={classLabel(d.taxClass)}
              onClick={() => void add({ departmentId: d.id })}
            >
              + {departmentCode(d.code) && <em className="cs-deptno">{departmentCode(d.code)}</em>} {d.name}
            </button>
          ))}
        </div>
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
          <strong>Tax class, register number and margin</strong> are in <strong>Setup &rsaquo; Departments</strong>.
          They are set once and lived with; this screen is for the order and what is on the sheet
        </li>
      </ul>
    </div>
  );
}

function Row({
  line,
  index,
  count,
  busy,
  dragging,
  over,
  onChange,
  onRemove,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  line: DepartmentLine;
  index: number;
  count: number;
  busy: boolean;
  dragging: boolean;
  over: boolean;
  onChange: ChangeDepartments;
  onRemove: () => void;
  onMove: (from: number, to: number) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const [name, setName] = useState(line.name);

  async function rename() {
    const next = name.trim();
    if (!next || next === line.name) return setName(line.name);
    // Only capitals or spacing changed is still a rename.
    if (!(await onChange("PATCH", { lineId: line.id, name: next }))) setName(line.name);
  }

  return (
    <div
      className={`cs-dept${dragging ? " dragging" : ""}${over ? " over" : ""}`}
      data-dept={departmentKey(line.name)}
      /* Only the handle starts a drag. The row is full of text boxes, and
         a draggable row makes selecting a word in one of them impossible —
         the browser picks up the row instead of the text. */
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
      {/* Drag for a mouse, arrows for everything else. A phone gets no
          HTML5 drag events at all, and this screen is used on one. */}
      <span className="cs-dept-grip">
        <span
          className="cs-grip"
          draggable
          role="button"
          tabIndex={-1}
          aria-label={`Drag ${line.name} to reorder`}
          title="Drag to reorder"
          onDragStart={(e) => {
            // Firefox starts no drag at all without something on it.
            e.dataTransfer.setData("text/plain", line.id);
            e.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
        >
          ⠿
        </span>
        <button
          className="cs-nudge"
          disabled={busy || index === 0}
          aria-label={`Move ${line.name} up`}
          onClick={() => onMove(index, index - 1)}
        >
          ▲
        </button>
        <button
          className="cs-nudge"
          disabled={busy || index === count - 1}
          aria-label={`Move ${line.name} down`}
          onClick={() => onMove(index, index + 1)}
        >
          ▼
        </button>
      </span>
      {/* Shown, not typed. The number identifies the row against the
          printout; changing it is a definition, and definitions are in
          Setup along with the class and the margin. */}
      {departmentCode(line.code) && <em className="cs-deptno">{departmentCode(line.code)}</em>}
      <input
        type="text"
        className="cs-dept-name"
        value={name}
        maxLength={60}
        aria-label={`Name of ${line.name}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void rename()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      {/* What it is taxed as, said and not asked. Changing it changes every
          day already closed against this department, which is not a thing
          to do by brushing a dropdown on the screen where the day is
          typed. */}
      <span className="cs-dept-class" title="Change this in Setup › Departments">
        {classLabel(line.taxClass)}
      </span>
      {/* The flags and Remove travel together: wrapped in one box they
          either all fit beside the name or all drop to a second line, and
          Remove never ends up stranded on a line of its own. */}
      <span className="cs-dept-acts">
      {/* Two toggles rather than two more dropdowns. Both are the exception
          rather than the rule — most departments count and most add — so
          they read as flags that are off, which is what they are. */}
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

export function Flag({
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


