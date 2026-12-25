"use client";

import { useMemo, useState } from "react";
import { useCollection, type Row } from "./common";
import { CATALOG_GROUPS, DEPARTMENT_CATALOG, catalogFor, type CatalogDepartment } from "@/lib/modules/departmentCatalog";
import { CODE_MAX, cleanDepartmentCode, compareDepartments } from "@/lib/modules/departments";

/**
 * A store's departments, picked from the standard list.
 *
 * Typed in by hand, every store's chart was its own spelling of the same
 * forty things, and reports across stores had nothing to line up on. So
 * the list is fixed and a store ticks what it has. Everything that is the
 * store's own business — the register's number, taxed or not, counted on
 * the day, paidout, margin, order — is on the row once it is ticked.
 *
 * Departments a store already had under a name the list does not know are
 * kept, listed at the end, and cannot be renamed. Nothing a store has
 * recorded against is ever made to disappear.
 */

interface Dept {
  id: string;
  name: string;
  code: string;
  taxable: boolean;
  countsToDay: boolean;
  negative: boolean;
  margin: number;
  sortOrder: number;
  active: boolean;
}

const asDept = (r: Row): Dept => ({
  id: String(r.id),
  name: String(r.name),
  code: String(r.code ?? ""),
  taxable: r.taxable !== false,
  countsToDay: r.countsToDay !== false,
  negative: Boolean(r.negative),
  margin: Number(r.margin) || 0,
  sortOrder: Number(r.sortOrder) || 0,
  active: r.active !== false,
});

export function DepartmentCatalogPanel({ onToast }: { onToast: (m: string) => void }) {
  const { rows, loading, reload } = useCollection("/api/setup/departments", onToast);
  const [busy, setBusy] = useState(false);

  const depts = useMemo(() => rows.map(asDept), [rows]);
  // What the store has, by the name the list would give it.
  const byCatalogKey = useMemo(() => {
    const m = new Map<string, Dept>();
    for (const d of depts) {
      const c = catalogFor(d.name);
      if (c) m.set(c.key, d);
    }
    return m;
  }, [depts]);
  /* What the store has, in the order it is listed everywhere: lowest
     Order number first, top to bottom. This is the list the close-out and
     Purchases show, in the same order, so changing a number here is seen
     to work here first. */
  const mine = useMemo(() => depts.filter((d) => d.active).sort(compareDepartments), [depts]);
  const inUse = mine.length;

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>, said?: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/setup/departments", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) onToast(d.error || "Couldn't save that");
      else if (said) onToast(said);
      await reload();
    } catch {
      onToast("No connection, so that didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const pick = (c: CatalogDepartment, on: boolean) => {
    const have = byCatalogKey.get(c.key);
    if (on) return void send(have ? "PATCH" : "POST", have ? { id: have.id, active: true } : { catalog: c.key }, `${c.name} added`);
  };

  return (
    <div className="card">
      <div className="card-head">
        <h3>Departments</h3>
        <span className="count-pill">{inUse}</span>
      </div>
      <div className="card-body">
        <p className="helper-inline">
          Tick what this store sells. Names come from the standard list so every store&apos;s Tobacco is the same
          Tobacco. On each ticked row: the register&apos;s number, taxed or not, whether it counts on the close-out,
          whether it is a paidout, the usual margin, and the order it is listed in — top to bottom, lowest first.
        </p>

        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : (
          <>
            <div className="cat-group">
              <h4 className="cat-groupname">This store&apos;s departments — in order</h4>
              {mine.length === 0 && <p className="helper-inline">None yet. Tick what this store sells from the list below.</p>}
              {mine.map((d, i) => (
                <div className="cat-row on" key={d.id}>
                  <label className="cat-pick">
                    <input
                      type="checkbox"
                      checked
                      disabled={busy}
                      aria-label={`${d.name} is on this store's chart`}
                      onChange={() => void send("PATCH", { id: d.id, active: false }, `${d.name} taken off the chart — its figures are kept`)}
                    />
                    <span className="cat-name">{d.name}</span>
                    {!catalogFor(d.name) && (
                      <span className="cat-own" title="Typed in before the standard list existed. Kept, and can't be renamed.">
                        store&apos;s own
                      </span>
                    )}
                  </label>
                  {/* Keyed on what the server holds, so a refused or a
                      re-sorted row shows what is really stored. */}
                  <Controls
                    key={`${d.id}-${d.code}-${i}-${d.margin}`}
                    d={d}
                    position={i + 1}
                    busy={busy}
                    onSave={(patch) => void send("PATCH", { id: d.id, ...patch })}
                  />
                </div>
              ))}
            </div>

            <h4 className="cat-groupname cat-more">Add from the standard list</h4>
            {CATALOG_GROUPS.map((g) => {
              const left = DEPARTMENT_CATALOG.filter((c) => c.group === g && !byCatalogKey.get(c.key)?.active);
              if (left.length === 0) return null;
              return (
                <div className="cat-group" key={g}>
                  <span className="cat-subgroup">{g}</span>
                  <div className="cat-chips">
                    {left.map((c) => (
                      <button key={c.key} className="btn btn-sm btn-ghost" disabled={busy} onClick={() => pick(c, true)}>
                        + {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

/* The store's own business about a department it has. Each box saves
   itself when left, like every other setting in the app. */
function Controls({
  d,
  position,
  busy,
  onSave,
}: {
  d: Dept;
  /** Where the row is in the list, counting from 1. What the Order box
      shows and what it sets: type 3 and the row becomes third. */
  position: number;
  busy: boolean;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const [code, setCode] = useState(d.code);
  const [margin, setMargin] = useState(d.margin ? String(Math.round(d.margin * 1000) / 10) : "");
  const [order, setOrder] = useState(String(position));

  return (
    <span className="cat-controls">
      <label className="cat-field" title="The register's own number for it, off the terminal report">
        <span>No.</span>
        <input
          type="text"
          inputMode="numeric"
          maxLength={CODE_MAX}
          value={code}
          placeholder="—"
          onChange={(e) => setCode(cleanDepartmentCode(e.target.value))}
          onBlur={() => code !== d.code && onSave({ code })}
        />
      </label>
      <label className={`cat-flag${d.taxable ? " on" : ""}`} title="Charged sales tax at the register">
        <input type="checkbox" checked={d.taxable} disabled={busy} onChange={(e) => onSave({ taxable: e.target.checked })} />
        <span>Taxed</span>
      </label>
      <label className={`cat-flag${d.countsToDay ? " on" : ""}`} title="Off for fuel and lottery, which this app counts from their own screens">
        <input type="checkbox" checked={d.countsToDay} disabled={busy} onChange={(e) => onSave({ countsToDay: e.target.checked })} />
        <span>Counted here</span>
      </label>
      <label className={`cat-flag${d.negative ? " on" : ""}`} title="Subtracts from sales rather than adding to them">
        <input type="checkbox" checked={d.negative} disabled={busy} onChange={(e) => onSave({ negative: e.target.checked })} />
        <span>Paidout</span>
      </label>
      <label className="cat-field" title="Share of the selling price this keeps. Retail fills in from cost at this rate.">
        <span>Margin %</span>
        <input
          type="number"
          step="0.1"
          inputMode="decimal"
          className="no-spin"
          value={margin}
          placeholder="—"
          onChange={(e) => setMargin(e.target.value)}
          onBlur={() => {
            const m = Number(margin);
            const next = Number.isFinite(m) && m > 0 && m < 100 ? m / 100 : 0;
            if (next !== d.margin) onSave({ margin: next });
          }}
        />
      </label>
      <label className="cat-field" title="Its place in the list. Type 3 and it becomes third — here, on the close-out and in Purchases">
        <span>Order</span>
        <input
          type="number"
          step="1"
          min="1"
          inputMode="numeric"
          className="no-spin"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={() => {
            const n = Math.round(Number(order));
            if (!Number.isFinite(n) || n < 1) return setOrder(String(position));
            if (n !== position) onSave({ position: n });
          }}
        />
      </label>
    </span>
  );
}
