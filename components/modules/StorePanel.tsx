"use client";

import { hasGroceryRate } from "@/lib/modules/departmentCatalog";
import { useCallback, useEffect, useState } from "react";
import { STATE_TAX } from "@/lib/tax/rates";

// Everything about "who this store is and what rates it charges", in the one
// place someone would look for it. Store identity previously lived in a modal
// that only opened from inside Lottery, and the tax state lived on the second
// tab of a reporting screen — so neither was findable unless you already knew.

const LOTTERY_STATES: [string, string][] = [
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["IL", "Illinois"],
  ["KY", "Kentucky"],
  ["NJ", "New Jersey"],
  ["PA", "Pennsylvania"],
  ["OTHER", "Other / not selling lottery"],
];

const pct = (n: number) => `${n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;

interface StoreInfo {
  name: string;
  legalEntity: string;
  lotteryState: string;
  commissionRate: number;
}

interface TaxInfo {
  settings: {
    taxState: string;
    stateRateOverride: number | null;
    localRate: number;
    localFoodRate: number | null;
    taxIncludedInSales: boolean;
  };
  rates: { stateName: string | null; stateRate: number; standard: number; food: number; note: string | null };
}

export function StorePanel({ onToast }: { onToast: (m: string) => void }) {
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [tax, setTax] = useState<TaxInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("");
  const [legal, setLegal] = useState("");
  const [local, setLocal] = useState("");
  const [foodLocal, setFoodLocal] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, t] = await Promise.all([
        fetch("/api/store").then((r) => r.json()),
        fetch("/api/tax/settings").then((r) => r.json()),
      ]);
      setStore(s);
      setName(s.name ?? "");
      setLegal(s.legalEntity ?? "");
      setTax(t);
      setLocal(String(t.settings.localRate ?? 0));
      setFoodLocal(t.settings.localFoodRate === null ? "" : String(t.settings.localFoodRate));
    } catch {
      onToast("Couldn't load store settings");
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveStore(patch: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch("/api/store", {
      method: "PATCH",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(d.error || "Couldn't save that");
      return;
    }
    setStore(d);
    onToast("Saved");
  }

  async function saveTax(patch: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch("/api/tax/settings", {
      method: "PATCH",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(d.error || "Couldn't save that");
      return;
    }
    setTax(d);
    onToast("Saved");
  }

  if (!store || !tax) return <div className="empty-state">Loading…</div>;

  const needsState = !tax.settings.taxState;

  return (
    <>
      {needsState && (
        <div className="findings">
          <div className="finding finding-warning">
            <div className="finding-title">Set your state to turn on tax</div>
            <div className="finding-detail">
              Until a state is selected, tax owed can&apos;t be calculated and the Tax screen stays empty.
            </div>
            <div className="finding-action">Pick your state under Sales tax below, then enter your local rate.</div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Store</h3>
        </div>
        <div className="card-body">
          <div className="field-grid">
            <div className="form-field">
              <label>Store name</label>
              <input
                value={name}
                maxLength={60}
                disabled={busy}
                placeholder="Your store"
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name !== store.name && saveStore({ name })}
              />
            </div>
            <div className="form-field">
              <label>Legal entity / DBA</label>
              <input
                value={legal}
                maxLength={80}
                disabled={busy}
                placeholder="Legal entity"
                onChange={(e) => setLegal(e.target.value)}
                onBlur={() => legal !== store.legalEntity && saveStore({ legalEntity: legal })}
              />
            </div>
          </div>
          <p className="helper-inline">Shown in the header and on printed reports.</p>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Sales tax</h3>
          <span className="row-value">{tax.settings.taxState ? pct(tax.rates.standard) : "not set"}</span>
        </div>
        <div className="card-body">
          <div className="form-field">
            <label>State</label>
            <select
              value={tax.settings.taxState}
              disabled={busy}
              onChange={(e) => saveTax({ taxState: e.target.value })}
            >
              <option value="">— select your state —</option>
              {Object.entries(STATE_TAX)
                .sort((a, b) => a[1].name.localeCompare(b[1].name))
                .map(([code, s]) => (
                  <option key={code} value={code}>
                    {s.name} ({pct(s.stateRate)})
                  </option>
                ))}
            </select>
            <p className="helper-inline">Sets the state portion from the published 2025–26 rate.</p>
          </div>

          <div className="field-grid">
            <div className="form-field">
              <label>Local rate %</label>
              <input
                type="number"
                step="0.001"
                value={local}
                disabled={busy}
                onChange={(e) => setLocal(e.target.value)}
                onBlur={() => saveTax({ localRate: Number(local) || 0 })}
              />
              <p className="helper-inline">County + city + district, added together.</p>
            </div>
            <div className="form-field">
              <label>Local rate on food %</label>
              <input
                type="number"
                step="0.001"
                placeholder="same as local"
                value={foodLocal}
                disabled={busy}
                onChange={(e) => setFoodLocal(e.target.value)}
                onBlur={() => saveTax({ localFoodRate: foodLocal === "" ? null : Number(foodLocal) })}
              />
              <p className="helper-inline">Only if groceries are taxed differently locally.</p>
            </div>
          </div>

          {tax.settings.taxState && (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">
                  {tax.rates.stateName}: {pct(tax.rates.standard)} standard, {pct(tax.rates.food)} on grocery food
                </div>
                <div className="finding-detail">
                  {pct(tax.rates.stateRate)} state + {pct(tax.settings.localRate)} local.
                  {tax.rates.note ? ` ${tax.rates.note}` : ""} Confirm against your return — state rates change and
                  local rates vary by jurisdiction.
                </div>
                <div className="finding-action">
                  {/* It used to say "assign a tax class", which nobody has
                      been able to do since departments became taxed-or-not. */}
                  {hasGroceryRate(tax.rates)
                    ? `Under the Departments tab, tick Taxed on what is charged tax, and Grocery rate on what is charged ${pct(tax.rates.food)}.`
                    : "Under the Departments tab, tick Taxed on each department that is charged tax."}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Lottery</h3>
        </div>
        <div className="card-body">
          <div className="field-grid">
            <div className="form-field">
              <label>Lottery state</label>
              <select
                value={store.lotteryState}
                disabled={busy}
                onChange={(e) => saveStore({ lotteryState: e.target.value })}
              >
                {LOTTERY_STATES.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
              <p className="helper-inline">Decides how scanned ticket barcodes are read.</p>
            </div>
            <div className="form-field">
              <label>Commission %</label>
              <input
                type="number"
                step="0.1"
                disabled={busy}
                defaultValue={(store.commissionRate * 100).toFixed(1)}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0 && v <= 100) saveStore({ commissionRate: v / 100 });
                }}
              />
              <p className="helper-inline">Your retailer commission on lottery sales.</p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
