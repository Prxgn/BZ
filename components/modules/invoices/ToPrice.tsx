"use client";

import { useState } from "react";
import { MAX_TO_PRICE, firstPrice, type ToPrice } from "@/lib/invoices/receiving";
import { money } from "../common";

/**
 * New from invoices: what came in on a delivery and has no shelf price yet.
 *
 * An invoice puts anything new in the price book at no price, and the
 * register asks for one each time until somebody sets it. This is where it
 * is set, once, by the person who decides prices; or where the item is
 * marked as something the store uses itself, which nobody ticked on the
 * invoice.
 */
const day = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}/${d.slice(2, 4)}` : "");

export function NewFromInvoices({ rows, loading, onToast, onChanged }: { rows: ToPrice[]; loading: boolean; onToast: (m: string) => void; onChanged: () => void }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>New from invoices</h3>
        <span className="count-pill">{rows.length}</span>
      </div>
      <div className="card-body" style={{ paddingBottom: 4 }}>
        <p className="helper-inline" style={{ marginTop: 0 }}>
          These came in on an invoice and are not priced yet. Give each a price to put it on sale; until then the register asks for a price every time.
          Anything the store uses itself, mark <b>Not for sale</b>.
        </p>
      </div>
      {loading ? (
        <div className="empty-state">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="empty-state">Nothing waiting. When an invoice brings in something new, it shows up here to be priced.</div>
      ) : (
        rows.map((r) => <One key={r.id} r={r} onToast={onToast} onChanged={onChanged} />)
      )}
      {rows.length >= MAX_TO_PRICE && <div className="empty-state">Showing the first {MAX_TO_PRICE}. Price these and the rest appear.</div>}
    </div>
  );
}

function One({ r, onToast, onChanged }: { r: ToPrice; onToast: (m: string) => void; onChanged: () => void }) {
  const first = firstPrice(r);
  const [price, setPrice] = useState(first ? first.toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const name = r.description || r.upc;
  const asked = Number(price);

  async function send(url: string, body: object, said: string) {
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return onToast(d.error || "That was not saved");
      onToast(said);
      onChanged();
    } catch {
      onToast("That was not saved. Check the connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inv-update">
      <div className="inv-update-what">
        <strong>{name}</strong>
        <span className="hint">{[r.department || "No department", r.upc].filter(Boolean).join(" · ")}</span>
        <div className="inv-update-move">
          costs you <b>{money(r.unitCost)}</b> each{r.packSize > 1 ? `, ${money(r.unitCost * r.packSize)} a case of ${r.packSize}` : ""}
        </div>
        {r.lastDate && (
          <div className="inv-update-move">
            Came in {day(r.lastDate)}
            {r.lastVendor && ` from ${r.lastVendor}`}
          </div>
        )}
      </div>
      <form
        className="inv-update-act"
        onSubmit={(e) => {
          e.preventDefault();
          void send("/api/invoices/prices", { itemId: r.id, price: asked }, `${name} is on sale at ${money(asked)}`);
        }}
      >
        <label>
          {first ? "Price each, at the department's margin" : "Price each"}
          <input type="number" min="0.01" step="0.01" inputMode="decimal" className="no-spin" aria-label={`Price of ${name}`} value={price} onChange={(e) => setPrice(e.target.value)} />
          {/* Said here, not after: a price under cost loses money on every one sold. */}
          {asked > 0 && asked < r.unitCost && <span className="badge-80">below cost</span>}
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy || !(asked > 0)}>
          Put on sale
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void send("/api/pricebook/forsale", { itemId: r.id, forSale: false }, `${name} is marked not for sale`)}>
          Not for sale
        </button>
      </form>
    </div>
  );
}
