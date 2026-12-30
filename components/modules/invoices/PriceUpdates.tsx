"use client";

import { useState } from "react";
import type { PriceUpdate } from "@/lib/invoices/receiving";
import { money } from "../common";
import { PriceBox } from "./PriceBox";

/**
 * What a supplier changed, one question a line: does your price still work?
 *
 * A row stays until it is answered. Told once in a toast, a cost rise is
 * found again at the end of the month as a margin that has gone.
 */
export function PriceUpdates({
  rows,
  loading,
  onToast,
  onAnswered,
}: {
  rows: PriceUpdate[];
  loading: boolean;
  onToast: (m: string) => void;
  onAnswered: () => void;
}) {
  const moved = rows.filter((r) => r.oldCost !== null);
  const fresh = rows.filter((r) => r.oldCost === null);
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Cost changes</h3>
          <span className="count-pill">{moved.length}</span>
        </div>
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : moved.length === 0 ? (
          <div className="empty-state">No cost changes waiting. When a supplier&apos;s price moves on an invoice, it shows up here.</div>
        ) : (
          moved.map((r) => <Update key={`${r.id}-${r.newCost}`} r={r} onToast={onToast} onAnswered={onAnswered} />)
        )}
      </div>
      {fresh.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3>New items without a price</h3>
            <span className="count-pill">{fresh.length}</span>
          </div>
          <div className="card-body" style={{ paddingBottom: 4 }}>
            <p className="helper-inline" style={{ marginTop: 0 }}>
              First seen on an invoice and added to your price book. The register asks for a price each time until you set one.
            </p>
          </div>
          {fresh.map((r) => (
            <Update key={r.id} r={r} onToast={onToast} onAnswered={onAnswered} />
          ))}
        </div>
      )}
    </>
  );
}

function Update({ r, onToast, onAnswered }: { r: PriceUpdate; onToast: (m: string) => void; onAnswered: () => void }) {
  const [price, setPrice] = useState(r.suggested ? r.suggested.toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const up = (r.percent ?? 0) > 0;
  const name = r.description || r.upc;

  async function answer(body: { price: number } | { keep: true }) {
    setBusy(true);
    try {
      const res = await fetch("/api/invoices/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: r.id, ...body }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return onToast(d.error || "The price was not saved");
      onToast("keep" in body ? `${name} stays at ${money(r.retailPrice)}` : `${name} now sells at ${money(body.price)}`);
      onAnswered();
    } catch {
      onToast("The price was not saved. Check the connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inv-update">
      <div className="inv-update-what">
        <strong>{name}</strong>
        <span className="hint">
          {[r.department, r.upc].filter(Boolean).join(" · ")}
        </span>
        <div className="inv-update-move">
          {r.oldCost !== null ? (
            <>
              <span className={up ? "inv-up" : "inv-down"}>
                {up ? "Up" : "Down"} {Math.abs(r.percent ?? 0)}%
              </span>{" "}
              {r.packSize > 1 && (
                <>
                  case of {r.packSize} was {money(r.oldCost * r.packSize)}, now <b>{money(r.newCost * r.packSize)}</b>;{" "}
                </>
              )}
              each was {money(r.oldCost)}, now <b>{money(r.newCost)}</b>
            </>
          ) : (
            <>
              costs you <b>{money(r.newCost)}</b> each{r.packSize > 1 ? `, ${money(r.newCost * r.packSize)} a case of ${r.packSize}` : ""}
            </>
          )}
        </div>
        {r.retailPrice > 0 && (
          <div className="inv-update-move">
            You sell it at {money(r.retailPrice)}
            {r.retailPrice < r.newCost && <span className="badge-80">below cost</span>}
          </div>
        )}
      </div>
      <form
        className="inv-update-act"
        onSubmit={(e) => {
          e.preventDefault();
          void answer({ price: Number(price) });
        }}
      >
        {/* On what it costs NOW: the margin that matters is the one the new cost leaves. */}
        <PriceBox cost={r.newCost} price={price} onPrice={setPrice} label={r.oldCost === null || r.suggested === null ? "Price each" : "Price each to keep your margin"} name={name} />
        <button className="btn btn-primary btn-sm" disabled={busy || !(Number(price) > 0)}>
          Set price
        </button>
        {r.retailPrice > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void answer({ keep: true })}>
            Keep {money(r.retailPrice)}
          </button>
        )}
      </form>
    </div>
  );
}
