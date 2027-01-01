"use client";

import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { money } from "./common";
import { gtin } from "@/lib/pricebook/upc";
import { marginPercent, priceAtMargin } from "@/lib/invoices/receiving";

const CameraScanner = dynamic(() => import("../lottery/CameraScanner").then((m) => m.CameraScanner), {
  ssr: false,
});

interface Item {
  id: string;
  upc: string;
  description: string;
  departmentId: string | null;
  unitCost: number;
  retailPrice: number;
}

/**
 * Something in your hand, and what it sells for.
 *
 * The price book was a table you typed into, which is the wrong way round
 * on a shop floor: the item is in front of you and the question is what it
 * is priced at and whether that is still right. So this is a scan, a
 * figure, and a save — and then the box is empty and waiting, because
 * nobody prices one item.
 *
 * The barcode box takes a counter scanner without any help: a wedge
 * scanner types the digits and presses Enter, which is exactly what a
 * person does. The camera is the same reader the lottery module uses,
 * pointed at a shelf instead of a ticket.
 */
export function ScanPrice({
  departments,
  onToast,
  onChanged,
}: {
  departments: { id: string; name: string }[];
  onToast: (m: string) => void;
  onChanged: () => void;
}) {
  const [code, setCode] = useState("");
  const [looking, setLooking] = useState(false);
  const [looked, setLooked] = useState<string | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [description, setDescription] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [saving, setSaving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const boxRef = useRef<HTMLInputElement | null>(null);

  /** A margin as it was typed, kept for as long as the price it set stands:
      worked back from the rounded price, 30 would turn into 30.1 under the
      cursor. */
  const [typedMargin, setTypedMargin] = useState<string | null>(null);

  /** Added to the book just now, so its name can still be typed. */
  const [added, setAdded] = useState(false);

  const reset = useCallback(() => {
    setCode("");
    setLooked(null);
    setItem(null);
    setAdded(false);
    setPrice("");
    setCost("");
    setTypedMargin(null);
    setDescription("");
    setDepartmentId("");
    // Straight back to waiting for the next barcode.
    boxRef.current?.focus();
  }, []);

  /* What the shelf label is about to say, if it differs from the book. A
     price is stored when somebody leaves the boxes and not while they type:
     every price set leaves a dated row behind, and 19.99 typed a key at a
     time would leave four of them. */
  const same = (typed: string, now: number) => typed !== "" && Math.abs(Number(typed) - now) < 0.001;
  const pending =
    looked !== null &&
    price !== "" &&
    (!item ||
      !same(price, item.retailPrice) ||
      (cost !== "" && !same(cost, item.unitCost)) ||
      (added && (description.trim() !== item.description || departmentId !== (item.departmentId ?? ""))));

  /** True once the book has it, or there was nothing to tell it. */
  const save = async (): Promise<boolean> => {
    if (!looked || !pending) return true;
    setSaving(true);
    try {
      const res = await fetch("/api/pricebook/scan", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: looked,
          retailPrice: price,
          ...(cost !== "" ? { unitCost: cost } : {}),
          ...(description ? { description } : {}),
          ...(departmentId ? { departmentId } : {}),
        }),
      });
      const d = (await res.json()) as { error?: string; created?: boolean; item?: Item };
      if (!res.ok) {
        onToast(d.error || "Could not save that price");
        return false;
      }
      if (d.created) setAdded(true);
      if (d.item) setItem(d.item);
      onToast(`${d.item?.description || looked} ${d.created ? "added at" : "now"} ${money(Number(price))}`);
      onChanged();
      return true;
    } catch {
      onToast("No connection, so that price is not saved yet. Leave it on the screen and press Save now.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const look = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!gtin(trimmed)) {
      onToast("That does not look like a barcode");
      return;
    }
    setLooking(true);
    try {
      // Scanning the next one is also how somebody says the last is done.
      if (!(await save())) return;
      const res = await fetch(`/api/pricebook/scan?code=${encodeURIComponent(trimmed)}`);
      const d = (await res.json()) as { item?: Item | null; error?: string };
      if (!res.ok) {
        onToast(d.error || "Could not look that up");
        return;
      }
      setLooked(trimmed);
      setItem(d.item ?? null);
      setAdded(false);
      // Pre-filled with what it is now, so a price that is already right
      // takes no typing to confirm and a wrong one is edited, not retyped.
      setPrice(d.item ? String(d.item.retailPrice) : "");
      setCost(d.item ? String(d.item.unitCost) : "");
      setTypedMargin(null);
      setDescription(d.item?.description ?? "");
      setDepartmentId(d.item?.departmentId ?? "");
    } catch {
      onToast("Could not look that up");
    } finally {
      setLooking(false);
    }
  };

  /* Leaving the boxes saves, except by way of Clear. Which button is being
     pressed is not in the blur on a phone or in Safari, so it is noted on
     the way down. */
  const clearing = useRef(false);
  const settled = (e: React.FocusEvent<HTMLElement>) => {
    if (clearing.current || e.currentTarget.contains(e.relatedTarget)) return;
    void save();
  };

  const costNow = Number(cost || 0);
  const made = marginPercent(costNow, Number(price));
  // Said only where there is a cost: without one it read "100.0% margin".
  const margin = costNow > 0 && Number(price) > 0 ? ((Number(price) - costNow) / Number(price)) * 100 : null;

  return (
    <div className="card sp-card">
      <div className="card-head">
        <h3>Scan and price</h3>
        {looked && (
          <button
            className="btn btn-sm btn-ghost"
            onPointerDown={() => {
              clearing.current = true;
            }}
            onClick={() => {
              clearing.current = false;
              reset();
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="card-body">
        <div className="sp-find">
          <input
            ref={boxRef}
            className="sp-code"
            value={code}
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            placeholder="Scan a barcode, or type it"
            onChange={(e) => setCode(e.target.value)}
            /* A counter scanner types the digits and presses Enter. This
               is the whole of supporting one. */
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void look(code);
              }
            }}
          />
          <button className="btn btn-sm" disabled={looking || !code.trim()} onClick={() => void look(code)}>
            {looking ? "Looking…" : "Look up"}
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => setCameraOpen(true)}>
            Camera
          </button>
        </div>

        {looked && (
          <div className="sp-result" data-autosave="" onBlur={settled}>
            <div className="sp-what">
              {item ? (
                <>
                  <span className="sp-name">{item.description || "No description yet"}</span>
                  <span className="sp-meta">
                    {looked} · now {money(item.retailPrice)} · cost {money(item.unitCost)}
                  </span>
                </>
              ) : (
                <>
                  <span className="sp-name">Not in the price book</span>
                  <span className="sp-meta">{looked} — a price adds it</span>
                </>
              )}
            </div>

            <div className="field-grid">
              <div className="form-field">
                <label>Retail price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={price}
                  placeholder="0.00"
                  onChange={(e) => {
                    setTypedMargin(null);
                    setPrice(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && price !== "") void save().then((ok) => ok && reset());
                  }}
                />
              </div>
              {/* The other way to say a price: "thirty percent on this".
                  With no cost there is nothing to take a margin of. */}
              <div className="form-field">
                <label>
                  Margin %<span className="hint">{costNow > 0 ? "Type one to set the price" : "Needs a cost first"}</span>
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="99"
                  inputMode="decimal"
                  aria-label="Margin, percent"
                  disabled={!(costNow > 0)}
                  value={typedMargin ?? (made === null ? "" : String(made))}
                  onChange={(e) => {
                    setTypedMargin(e.target.value);
                    const next = e.target.value.trim() === "" ? null : priceAtMargin(costNow, Number(e.target.value));
                    if (next !== null) setPrice(next.toFixed(2));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && price !== "") void save().then((ok) => ok && reset());
                  }}
                />
              </div>
              <div className="form-field">
                <label>
                  Unit cost<span className="hint">Leave as it is if unchanged</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={cost}
                  placeholder="0.00"
                  onChange={(e) => setCost(e.target.value)}
                />
              </div>
              {(!item || added) && (
                <>
                  <div className="form-field">
                    <label>Description</label>
                    <input
                      value={description}
                      placeholder="What it is"
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Department</label>
                    <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                      <option value="">—</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="sp-do">
              <button
                className="btn btn-gold"
                disabled={saving || price === ""}
                onClick={() => void save().then((ok) => ok && reset())}
              >
                {saving ? "Saving…" : pending ? "Save now" : "Next item"}
              </button>
              {margin !== null && (
                <span className={`sp-margin${margin < 0 ? " bad" : ""}`}>
                  {margin < 0 ? "Below cost" : `${margin.toFixed(1)}% margin`}
                </span>
              )}
            </div>
          </div>
        )}

        <p className="footer-head-note">
          A counter scanner works here with no setup — it types the barcode and presses Enter. Every price
          set leaves a dated row behind, the same history an invoice writes.
        </p>
      </div>

      <CameraScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        /* Shelf barcodes, not lottery books. Without this the reader is
           told to look for Interleaved 2 of 5 and cannot see a UPC at
           all, however well the phone is held. */
        kind="product"
        /* The lengths a retail barcode comes in. Telling the reader what
           counts lets it stop at the first angle that produces one. */
        accepts={(digits) => digits.length === 8 || (digits.length >= 11 && digits.length <= 14)}
        onScan={(raw) => {
          setCameraOpen(false);
          setCode(raw);
          void look(raw);
        }}
      />
    </div>
  );
}
