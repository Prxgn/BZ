"use client";

import { useCallback, useEffect, useState } from "react";
import { money } from "./common";
import { PriceBox } from "./invoices/PriceBox";
import { QUESTIONS, isCharge, marginText, type BookQuestion } from "@/lib/pricebook/book";

export type { BookQuestion };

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
  taxed: "",
  active: "yes",
  // "no" leaves out the charges that ring with other items. Only a tile asks.
  charges: "",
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
  onChanged,
  preset,
}: {
  departments: { id: string; name: string }[];
  onToast: (m: string) => void;
  /** Something was saved from the results: the tiles and the list look again. */
  onChanged?: () => void;
  /** A tile's question to open on, already asked. */
  preset?: { n: number; ask: BookQuestion } | null;
}) {
  const [f, setF] = useState({ ...BLANK });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [found, setFound] = useState(0);
  const [busy, setBusy] = useState(false);
  /** The row being changed, if one is. One at a time. */
  const [editing, setEditing] = useState<string | null>(null);
  /** The tile's question the results on screen answer, until the boxes are touched. */
  const [asked, setAsked] = useState<BookQuestion | null>(null);

  const set = (k: keyof typeof BLANK, v: string) => {
    setAsked(null);
    setF((x) => ({ ...x, [k]: v }));
  };

  const ask = useCallback(
    async (filters: typeof BLANK): Promise<{ rows: Row[]; found: number } | null> => {
      try {
        const q = new URLSearchParams();
        for (const [k, v] of Object.entries(filters)) if (v !== "") q.set(k, v);
        const res = await fetch(`/api/pricebook/search?${q.toString()}`);
        const d = (await res.json()) as { rows?: Row[]; found?: number; error?: string };
        if (!res.ok) {
          onToast(d.error || "Could not search");
          return null;
        }
        return { rows: d.rows ?? [], found: d.found ?? 0 };
      } catch {
        onToast("Could not search");
        return null;
      }
    },
    [onToast]
  );

  const run = useCallback(
    async (filters: typeof BLANK = f) => {
      setBusy(true);
      const got = await ask(filters);
      setBusy(false);
      if (!got) return;
      setRows(got.rows);
      setFound(got.found);
    },
    [f, ask]
  );

  /* A tile was pressed: put its question in the boxes, so it can be seen
     and narrowed, and answer it without a second press. */
  const presetN = preset?.n ?? 0;
  const presetAsk = preset?.ask ?? null;
  useEffect(() => {
    if (!presetAsk) return;
    const filters = { ...BLANK, ...QUESTIONS[presetAsk].filters };
    let live = true;
    void ask(filters).then((got) => {
      if (!live || !got) return;
      setF(filters);
      setAsked(presetAsk);
      setEditing(null);
      setRows(got.rows);
      setFound(got.found);
    });
    return () => {
      live = false;
    };
  }, [presetN, presetAsk, ask]);

  return (
    <div className="card ps-card">
      <div className="card-head">
        <h3>{asked ? QUESTIONS[asked].title : "Search the price book"}</h3>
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
          <select value={f.taxed} onChange={(e) => set("taxed", e.target.value)}>
            <option value="">Taxed or not</option>
            <option value="yes">Taxed</option>
            <option value="no">Not taxed</option>
          </select>
          <select value={f.active} onChange={(e) => set("active", e.target.value)}>
            <option value="yes">For sale</option>
            <option value="no">Not for sale</option>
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
              setAsked(null);
              setEditing(null);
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
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) =>
                  editing === r.id ? (
                    <EditRow
                      key={r.id}
                      row={r}
                      onToast={onToast}
                      onCancel={() => setEditing(null)}
                      onSaved={() => {
                        setEditing(null);
                        // The row may no longer answer the question: ask again.
                        void run();
                        onChanged?.();
                      }}
                    />
                  ) : (
                    <tr key={r.id} className={r.belowCost ? "ps-bad" : undefined}>
                      <td>
                        {r.description || <span className="ps-dim">No description</span>}
                        {!r.active && <span className="ps-tag">not for sale</span>}
                      </td>
                      <td className="ps-mono">{r.upc}</td>
                      <td>{r.department?.name ?? <span className="ps-dim">—</span>}</td>
                      <td className="num">{r.unitCost > 0 ? money(r.unitCost) : <span className="ps-dim">No cost</span>}</td>
                      <td className="num">{r.retailPrice > 0 ? money(r.retailPrice) : <span className="ps-dim">No price yet</span>}</td>
                      <td className="num">
                        {marginText(r.unitCost, r.retailPrice, true)}
                        {r.belowCost && <span className="ps-tag bad">below cost</span>}
                      </td>
                      <td className="num ps-dim">{ago(r.updatedAt)}</td>
                      <td className="num">
                        {/* A charge that rings with other items is kept under Deals, with what carries it. */}
                        {!isCharge(r.upc) && (
                          <button className="btn btn-ghost btn-sm" onClick={() => setEditing(r.id)}>
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * One found line, changed where it was found.
 *
 * Search could find an item among thousands and then do nothing with it:
 * the price had to be changed in the full list, which meant scrolling to
 * the line that had just been found. The save is the list's own, so it
 * leaves the same dated row of price history.
 */
function EditRow({ row, onToast, onSaved, onCancel }: { row: Row; onToast: (m: string) => void; onSaved: () => void; onCancel: () => void }) {
  const [name, setName] = useState(row.description);
  const [cost, setCost] = useState(row.unitCost > 0 ? String(row.unitCost) : "");
  const [price, setPrice] = useState(row.retailPrice > 0 ? String(row.retailPrice) : "");
  const [forSale, setForSale] = useState(row.active);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch("/api/pricebook/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, description: name, unitCost: cost === "" ? 0 : cost, retailPrice: price === "" ? 0 : price, active: forSale }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onToast(d.error || "Could not save that");
        return;
      }
      onToast(`${name || row.upc} saved`);
      onSaved();
    } catch {
      onToast("No connection, so that is not saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr className="ps-editing">
      <td colSpan={8}>
        <form
          className="inv-update-act ps-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="ps-edit-name">
            Name
            <input value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Cost each
            <input type="number" min="0" step="0.01" inputMode="decimal" className="no-spin" aria-label={`Cost of ${name}`} value={cost} onChange={(e) => setCost(e.target.value)} />
          </label>
          <PriceBox cost={Number(cost) || 0} price={price} onPrice={setPrice} label="Price each" name={name} />
          <label className="ps-edit-sale">
            <input type="checkbox" checked={forSale} onChange={(e) => setForSale(e.target.checked)} /> For sale
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <span className="ps-dim ps-mono">{row.upc}</span>
        </form>
      </td>
    </tr>
  );
}
