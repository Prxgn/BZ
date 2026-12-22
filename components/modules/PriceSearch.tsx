"use client";

import { useCallback, useState } from "react";
import { money } from "./common";

interface Row {
  id: string;
  upc: string;
  description: string;
  unitCost: number;
  retailPrice: number;
  packSize: number;
  active: boolean;
  updatedAt: string;
  margin: number;
  belowCost: boolean;
  department: { name: string; taxClass: string } | null;
}

const BLANK = {
  name: "",
  upc: "",
  departmentId: "",
  taxClass: "",
  active: "yes",
  priceOp: "gt",
  price: "",
  costOp: "gt",
  cost: "",
  marginOp: "lt",
  margin: "",
  staleDays: "",
  sort: "description",
  then: "",
  limit: "300",
};

const SORTS: [string, string][] = [
  ["description", "Name"],
  ["upc", "Barcode"],
  ["retailPrice", "Price"],
  ["unitCost", "Cost"],
  ["margin", "Margin"],
  ["updatedAt", "Last changed"],
];

/** How long ago, in the words somebody would use. */
function ago(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

/**
 * Finding one line in a price book of several thousand.
 *
 * Scrolling a table is fine for twenty items and useless for three
 * thousand, and the questions an owner actually has are narrow: what is
 * selling under cost, what has not been repriced since the summer, what
 * is over ten pounds in one department. Each is one query, if the screen
 * will take it.
 *
 * The filters are in one row of plain boxes rather than a wall of
 * controls. Everything left blank is simply not asked about, so the empty
 * form means "everything" and nobody has to clear anything to start.
 */
export function PriceSearch({
  departments,
  onToast,
}: {
  departments: { id: string; name: string }[];
  onToast: (m: string) => void;
}) {
  const [f, setF] = useState({ ...BLANK });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [found, setFound] = useState(0);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof BLANK, v: string) => setF((x) => ({ ...x, [k]: v }));

  const run = useCallback(async () => {
    setBusy(true);
    try {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(f)) if (v !== "") q.set(k, v);
      const res = await fetch(`/api/pricebook/search?${q.toString()}`);
      const d = (await res.json()) as { rows?: Row[]; found?: number; error?: string };
      if (!res.ok) {
        onToast(d.error || "Could not search");
        return;
      }
      setRows(d.rows ?? []);
      setFound(d.found ?? 0);
    } catch {
      onToast("Could not search");
    } finally {
      setBusy(false);
    }
  }, [f, onToast]);

  return (
    <div className="card ps-card">
      <div className="card-head">
        <h3>Search the price book</h3>
        {rows && (
          <span className="ps-count">
            {found} match{found === 1 ? "" : "es"}
            {rows.length < found ? ` — showing ${rows.length}` : ""}
          </span>
        )}
      </div>
      <div className="card-body">
        <div className="ps-filters">
          <input
            className="ps-wide"
            value={f.name}
            placeholder="Part of the name"
            onChange={(e) => set("name", e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void run()}
          />
          <input
            value={f.upc}
            placeholder="Barcode starts with"
            inputMode="numeric"
            onChange={(e) => set("upc", e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void run()}
          />
          <select value={f.departmentId} onChange={(e) => set("departmentId", e.target.value)}>
            <option value="">Any department</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select value={f.taxClass} onChange={(e) => set("taxClass", e.target.value)}>
            <option value="">Any tax class</option>
            <option value="STANDARD">Standard</option>
            <option value="FOOD">Food</option>
            <option value="EXEMPT">Exempt</option>
          </select>
          <select value={f.active} onChange={(e) => set("active", e.target.value)}>
            <option value="yes">Selling</option>
            <option value="no">Discontinued</option>
            <option value="">Either</option>
          </select>
        </div>

        <div className="ps-filters ps-compare">
          {([
            ["Price", "priceOp", "price"],
            ["Cost", "costOp", "cost"],
            ["Margin %", "marginOp", "margin"],
          ] as const).map(([label, opKey, valKey]) => (
            <span className="ps-cmp" key={valKey}>
              <label>{label}</label>
              <select value={f[opKey]} onChange={(e) => set(opKey, e.target.value)}>
                <option value="gt">over</option>
                <option value="lt">under</option>
              </select>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                className="no-spin"
                value={f[valKey]}
                onChange={(e) => set(valKey, e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void run()}
              />
            </span>
          ))}
          <span className="ps-cmp">
            <label>Not changed in</label>
            <input
              type="number"
              step="1"
              inputMode="numeric"
              className="no-spin"
              value={f.staleDays}
              placeholder="days"
              onChange={(e) => set("staleDays", e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void run()}
            />
          </span>
        </div>

        <div className="ps-do">
          <span className="ps-cmp">
            <label>Sort by</label>
            <select value={f.sort} onChange={(e) => set("sort", e.target.value)}>
              {SORTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label>then</label>
            <select value={f.then} onChange={(e) => set("then", e.target.value)}>
              <option value="">—</option>
              {SORTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </span>
          <span className="ps-cmp">
            <label>Show</label>
            <select value={f.limit} onChange={(e) => set("limit", e.target.value)}>
              {["50", "100", "300", "1000"].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </span>
          <button className="btn btn-gold btn-sm" disabled={busy} onClick={() => void run()}>
            {busy ? "Searching…" : "Search"}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setF({ ...BLANK });
              setRows(null);
            }}
          >
            Reset
          </button>
        </div>

        {rows === null ? (
          <p className="footer-head-note">
            Everything left blank is not asked about, so searching with nothing filled in lists the whole book.
          </p>
        ) : rows.length === 0 ? (
          <p className="footer-head-note">Nothing matches that.</p>
        ) : (
          <div className="ps-results">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Barcode</th>
                  <th>Department</th>
                  <th className="num">Cost</th>
                  <th className="num">Price</th>
                  <th className="num">Margin</th>
                  <th className="num">Changed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.belowCost ? "ps-bad" : undefined}>
                    <td>
                      {r.description || <span className="ps-dim">No description</span>}
                      {!r.active && <span className="ps-tag">discontinued</span>}
                    </td>
                    <td className="ps-mono">{r.upc}</td>
                    <td>{r.department?.name ?? <span className="ps-dim">—</span>}</td>
                    <td className="num">{money(r.unitCost)}</td>
                    <td className="num">{money(r.retailPrice)}</td>
                    <td className="num">
                      {r.retailPrice > 0 ? `${r.margin.toFixed(1)}%` : "—"}
                      {r.belowCost && <span className="ps-tag bad">below cost</span>}
                    </td>
                    <td className="num ps-dim">{ago(r.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
