"use client";

import { useCallback, useEffect, useState } from "react";
import { money, todayStr } from "@/lib/lottery/logic";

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

export function useCollection(endpoint: string, onToast: (m: string) => void) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(endpoint);
      const data = await res.json();
      setRows(data.rows || []);
    } catch {
      onToast("Couldn't load that list");
    } finally {
      setLoading(false);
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
        onToast("Couldn't delete that");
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
   CrudPanel — list + inline add form, used by the modules
   whose job is simply "keep a list of these".
--------------------------------------------------------- */

export function CrudPanel({
  title,
  endpoint,
  fields,
  columns,
  onToast,
  emptyText,
  defaults,
  refreshKey,
}: {
  title: string;
  endpoint: string;
  fields: FieldDef[];
  columns: { key: string; label: string; format?: (r: Row) => string }[];
  onToast: (m: string) => void;
  emptyText: string;
  defaults?: Record<string, unknown>;
  /* Bumped by a caller that wrote to this endpoint by another route.
     The panel keeps its own copy of the rows, so something saved past it
     — the price book's scan box, for instance — left the table showing
     nothing while the tile above it counted one. */
  refreshKey?: number;
}) {
  const { rows, loading, create, remove, reload } = useCollection(endpoint, onToast);
  useEffect(() => {
    // Not on first render; useCollection has already loaded by then.
    if (refreshKey === undefined || refreshKey === 0) return;
    void reload();
  }, [refreshKey, reload]);
  const [draft, setDraft] = useState<Record<string, unknown>>(defaults ?? {});
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const okSaved = await create(draft);
    setBusy(false);
    if (okSaved) {
      setDraft(defaults ?? {});
      onToast(`${title} saved`);
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="count-pill">{rows.length}</span>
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
                  <tr key={r.id}>
                    {columns.map((c) => (
                      <td key={c.key}>{c.format ? c.format(r) : String(r[c.key] ?? "—")}</td>
                    ))}
                    <td>
                      <button className="rowbtn" title="Delete" onClick={() => remove(r.id)}>
                        &times;
                      </button>
                    </td>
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
            <Field key={f.key} def={f} value={draft[f.key]} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
          ))}
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
          {busy ? "Saving…" : `Add ${title.replace(/s$/, "").toLowerCase()}`}
        </button>
      </div>
    </div>
  );
}

export function Tiles({ items }: { items: { label: string; value: string; sub?: string; hero?: boolean }[] }) {
  return (
    <div className="tiles">
      {items.map((t, i) => (
        <div key={i} className={`tile${t.hero ? " hero" : ""}`}>
          <span className="lbl">{t.label}</span>
          <span className="val">{t.value}</span>
          {t.sub && <span className="sub">{t.sub}</span>}
        </div>
      ))}
    </div>
  );
}
