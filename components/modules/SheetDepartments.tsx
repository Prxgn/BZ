"use client";

import { useState } from "react";
import { TAX_CLASSES, type TaxClass } from "@/lib/tax/rates";
import { departmentKey } from "@/lib/modules/daySheet";
import { CODE_MAX, cleanDepartmentCode, departmentCode } from "@/lib/modules/departments";

// Changing which departments the close-out has.
//
// The department here is the one in Setup, not a copy of it: a name or a tax
// class changed on either screen is changed on both. A department only Daily
// knew about could never be given a class, and was taxed at the full rate
// whatever it sold.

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
  const [code, setCode] = useState("");
  const [cls, setCls] = useState<TaxClass>("STANDARD");
  const [busy, setBusy] = useState(false);

  const shown = new Set(lines.map((l) => l.departmentId));
  const offered = departments.filter((d) => !shown.has(d.id));

  async function add(body: Record<string, unknown>) {
    setBusy(true);
    const ok = await onChange("POST", body);
    setBusy(false);
    return ok;
  }

  return (
    <div className="cs-depts">
      {lines.map((l) => (
        // Keyed on the name, so a refused or a cleaned-up one shows what is
        // really stored.
        <Row key={`${l.id}-${l.name}`} line={l} onChange={onChange} onRemove={() => onRemove(l.id)} />
      ))}

      <form
        className="cs-dept cs-dept-new"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          if (await add({ name, code, taxClass: cls })) {
            setName("");
            setCode("");
          }
        }}
      >
        {/* The number first, because that is the order it is read off the
            printout — the register says "104 TOBACCO", not the other way
            round, and a form that asks in the other order makes somebody
            hold a number in their head while they type a word. */}
        <input
          type="text"
          className="cs-dept-code"
          value={code}
          maxLength={CODE_MAX}
          inputMode="numeric"
          placeholder="No."
          aria-label="Register number for the new department"
          onChange={(e) => setCode(cleanDepartmentCode(e.target.value))}
        />
        <input
          type="text"
          value={name}
          maxLength={60}
          placeholder="New department"
          aria-label="New department name"
          onChange={(e) => setName(e.target.value)}
        />
        <ClassSelect value={cls} label="Tax class for the new department" onPick={setCls} />
        <button type="submit" className="btn btn-sm btn-gold" disabled={busy || !name.trim()}>
          Add
        </button>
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
        {TAX_CLASSES.map((c) => (
          <li key={c.value}>
            <strong>{c.label}</strong> {c.hint}
          </li>
        ))}
        <li>
          <strong>No.</strong> the register&apos;s own department number, so the terminal report can be keyed down the
          page
        </li>
        <li>
          <strong>Counted here</strong> off for fuel and lottery, which this app already counts from their own screens.
          Still typed and still reported — just not added to the day twice
        </li>
        <li>
          <strong>Paidout</strong> a department that subtracts from sales rather than adding to them
        </li>
      </ul>
    </div>
  );
}

function Row({ line, onChange, onRemove }: { line: DepartmentLine; onChange: ChangeDepartments; onRemove: () => void }) {
  const [name, setName] = useState(line.name);
  const [code, setCode] = useState(line.code);

  async function rename() {
    const next = name.trim();
    if (!next || next === line.name) return setName(line.name);
    // Only capitals or spacing changed is still a rename.
    if (!(await onChange("PATCH", { lineId: line.id, name: next }))) setName(line.name);
  }

  async function renumber() {
    const next = cleanDepartmentCode(code);
    if (next === line.code) return setCode(line.code);
    if (!(await onChange("PATCH", { lineId: line.id, code: next }))) setCode(line.code);
  }

  return (
    <div className="cs-dept" data-dept={departmentKey(line.name)}>
      <input
        type="text"
        className="cs-dept-code"
        value={code}
        maxLength={CODE_MAX}
        inputMode="numeric"
        placeholder="No."
        aria-label={`Register number of ${line.name}`}
        onChange={(e) => setCode(cleanDepartmentCode(e.target.value))}
        onBlur={() => void renumber()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <input
        type="text"
        value={name}
        maxLength={60}
        aria-label={`Name of ${line.name}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void rename()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <ClassSelect
        value={line.departmentId ? line.taxClass : null}
        label={`Tax class of ${line.name}`}
        unpicked={line.taxable ? "Pick a class (taxed)" : "Pick a class (not taxed)"}
        onPick={(taxClass) => void onChange("PATCH", { lineId: line.id, taxClass })}
      />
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

function ClassSelect({
  value,
  label,
  unpicked,
  onPick,
}: {
  value: TaxClass | null;
  label: string;
  /** What to say of a line nobody has picked a class for. */
  unpicked?: string;
  onPick: (c: TaxClass) => void;
}) {
  return (
    <select
      value={value ?? ""}
      aria-label={label}
      className={value ? "" : "unpicked"}
      onChange={(e) => onPick(e.target.value as TaxClass)}
    >
      {value === null && (
        <option value="" disabled>
          {unpicked}
        </option>
      )}
      {TAX_CLASSES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}
