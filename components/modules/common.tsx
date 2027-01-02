"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { money, todayStr } from "@/lib/lottery/logic";
import { RecordBar, useRecordForm } from "../useRecordForm";

export { money, todayStr };

/* ---------------------------------------------------------
   Shared field primitives, so every module's forms look and
   behave the same without each one restyling inputs.
--------------------------------------------------------- */

export interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "number" | "money" | "date" | "select" | "checkbox" | "textarea";
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  width?: string;
}

export function Field({
  def,
  value,
  onChange,
}: {
  def: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const t = def.type ?? "text";

  if (t === "checkbox") {
    return (
      <label className="check-row">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
        <span>{def.label}</span>
      </label>
    );
  }

  return (
    <div className="form-field">
      <label>
        {def.label}
        {def.hint && <span className="hint"> {def.hint}</span>}
      </label>
      {t === "select" ? (
        <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : t === "textarea" ? (
        <textarea
          className="pos-textarea"
          rows={3}
          value={String(value ?? "")}
          placeholder={def.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          type={t === "money" || t === "number" ? "number" : t}
          step={t === "money" ? "0.01" : undefined}
          value={value === null || value === undefined ? "" : String(value)}
          placeholder={def.placeholder}
          onChange={(e) => onChange(t === "money" || t === "number" ? e.target.value : e.target.value)}
        />
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   useCollection — the data hook every CRUD module shares.
--------------------------------------------------------- */

export interface Row {
  id: string;
  [k: string]: unknown;
}

const NONE: Row[] = [];

export function useCollection(endpoint: string, onToast: (m: string) => void) {
  /* Kept with the address they came from. A list that changes with the date
     must not show Monday's rows under Tuesday while Tuesday's are coming,
     and one that is only being refreshed must not blink to "Loading" each
     time the form under it saves itself. */
  const [got, setGot] = useState<{ from: string; rows: Row[] } | null>(null);
  const loading = got?.from !== endpoint;
  const rows = loading ? NONE : got.rows;

  const load = useCallback(async () => {
    try {
      const res = await fetch(endpoint);
      const data = await res.json();
      setGot({ from: endpoint, rows: data.rows || [] });
    } catch {
      onToast("Couldn't load that list");
      setGot((g) => (g?.from === endpoint ? g : { from: endpoint, rows: [] }));
    }
  }, [endpoint, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const create = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        onToast(e.error || "Couldn't save that");
        return false;
      }
      await load();
      return true;
    },
    [endpoint, load, onToast]
  );

  const update = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        onToast(e.error || "Couldn't update that");
        return false;
      }
      await load();
      return true;
    },
    [endpoint, load, onToast]
  );

  const remove = useCallback(
    async (id: string) => {
      const res = await fetch(`${endpoint}${endpoint.includes("?") ? "&" : "?"}id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        onToast(e.error || "Couldn't delete that");
        return false;
      }
      await load();
      return true;
    },
    [endpoint, load, onToast]
  );

  return { rows, loading, reload: load, create, update, remove };
}

/* ---------------------------------------------------------
   CrudPanel — list + form, used by the modules whose job is simply "keep a
   list of these". The form files itself; Edit brings a row back into it.
--------------------------------------------------------- */

type Draft = Record<string, unknown>;

/** The labels of what is still empty, as somebody would say them. */
export function stillNeeds(value: Draft, fields: FieldDef[], required: string[]): string | null {
  const gaps = fields.filter((f) => {
    if (!required.includes(f.key)) return false;
    const v = String(value[f.key] ?? "").trim();
    // An amount of nothing is an amount nobody has typed yet.
    return v === "" || (f.type === "money" && !Number(v));
  });
  if (gaps.length === 0) return null;
  return gaps.map((f) => `the ${f.label === f.label.toUpperCase() ? f.label : f.label.toLowerCase()}`).join(" and ");
}

export function CrudPanel({
  title,
  endpoint,
  fields,
  columns,
  onToast,
  emptyText,
  defaults,
  required = [fields[0].key],
  also,
  date,
  refreshKey,
  headTotal,
}: {
  title: string;
  endpoint: string;
  fields: FieldDef[];
  columns: { key: string; label: string; format?: (r: Row) => string }[];
  onToast: (m: string) => void;
  emptyText: string;
  defaults?: Draft;
  /** What it takes to be one of these. It files itself once it has them. */
  required?: string[];
  /** A rule no single field can say — a check needs its number, an EFT its
      date. Returns what is still needed, in words, or null. */
  also?: (v: Draft) => string | null;
  /** The day on screen, for a list that is kept by the day. */
  date?: string;
  /* Bumped by a caller that wrote to this endpoint by another route.
     The panel keeps its own copy of the rows, so something saved past it
     — the price book's scan box, for instance — left the table showing
     nothing while the tile above it counted one. */
  refreshKey?: number;
  /** What the list comes to, said in its heading. */
  headTotal?: (rows: Row[]) => ReactNode;
}) {
  const { rows, loading, remove, reload } = useCollection(endpoint, onToast);
  useEffect(() => {
    // Not on first render; useCollection has already loaded by then.
    if (refreshKey === undefined || refreshKey === 0) return;
    void reload();
  }, [refreshKey, reload]);

  const rec = useRecordForm<Draft>({
    form: title.toLowerCase().replace(/ /g, "-"),
    endpoint: endpoint.split("?")[0],
    date,
    empty: () => ({ ...defaults }),
    missing: (v) => stillNeeds(v, fields, required) ?? also?.(v) ?? null,
    toBody: (v) => v,
    onFiled: () => void reload(),
    onToast,
  });
  const what = title.replace(/s$/, "").toLowerCase();

  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="count-pill">{rows.length}</span>
        {headTotal && <span className="head-total">{headTotal(rows)}</span>}
      </div>

      <div className="card-body tight">
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">{emptyText}</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
                    {columns.map((c) => (
                      <td key={c.key}>{c.format ? c.format(r) : String(r[c.key] ?? "—")}</td>
                    ))}
                    <RowActs
                      /* Only the boxes on the form. A row carries more than
                         they show, and an edit must leave the rest alone. */
                      onEdit={() => rec.open(r.id, Object.fromEntries(fields.map((f) => [f.key, r[f.key] ?? ""])))}
                      onDelete={() => void remove(r.id).then((ok) => ok && rec.removed(r.id))}
                    />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="field-grid">
          {fields.map((f) => (
            <Field key={f.key} def={f} value={rec.value[f.key]} onChange={(v) => rec.setValue((d) => ({ ...d, [f.key]: v }))} />
          ))}
        </div>
        <RecordBar rec={rec} what={what} />
      </div>
    </div>
  );
}

/** Edit and delete, at the end of a row whose form is under the list. */
export function RowActs({ onEdit, onDelete }: { onEdit: () => void; onDelete?: () => void }) {
  return (
    <td className="row-edit">
      <button className="btn btn-ghost btn-sm" onClick={onEdit}>
        Edit
      </button>
      {onDelete && (
        <button className="rowbtn" title="Delete" onClick={onDelete}>
          &times;
        </button>
      )}
    </td>
  );
}

export function Tiles({ items }: { items: { label: string; value: string; sub?: string; hero?: boolean; warn?: boolean; onClick?: () => void }[] }) {
  return (
    <div className="tiles">
      {items.map((t, i) => {
        const inside = (
          <>
            <span className="lbl">{t.label}</span>
            <span className="val">{t.value}</span>
            {t.sub && <span className="sub">{t.sub}</span>}
          </>
        );
        /* A figure that is a count of something is a way in to the list of
           it: a tile that says "3 priced below cost" and leads nowhere
           leaves somebody hunting three items in a book of thousands. */
        return t.onClick ? (
          <button key={i} type="button" className={`tile tap${t.hero ? " hero" : ""}`} onClick={t.onClick}>
            {inside}
          </button>
        ) : (
          <div key={i} className={`tile${t.hero ? " hero" : ""}${t.warn ? " warn" : ""}`}>
            {inside}
          </div>
        );
      })}
    </div>
  );
}
