"use client";

import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { money } from "./common";
import { gtin } from "@/lib/pricebook/upc";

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

  const reset = useCallback(() => {
    setCode("");
    setLooked(null);
    setItem(null);
    setPrice("");
    setCost("");
    setDescription("");
    setDepartmentId("");
    // Straight back to waiting for the next barcode.
    boxRef.current?.focus();
  }, []);

  const look = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      if (!gtin(trimmed)) {
        onToast("That does not look like a barcode");
        return;
      }
      setLooking(true);
      try {
        const res = await fetch(`/api/pricebook/scan?code=${encodeURIComponent(trimmed)}`);
        const d = (await res.json()) as { item?: Item | null; error?: string };
        if (!res.ok) {
          onToast(d.error || "Could not look that up");
          return;
        }
        setLooked(trimmed);
        setItem(d.item ?? null);
        // Pre-filled with what it is now, so a price that is already right
        // takes no typing to confirm and a wrong one is edited, not retyped.
        setPrice(d.item ? String(d.item.retailPrice) : "");
        setCost(d.item ? String(d.item.unitCost) : "");
        setDescription(d.item?.description ?? "");
        setDepartmentId(d.item?.departmentId ?? "");
      } catch {
        onToast("Could not look that up");
      } finally {
        setLooking(false);
      }
    },
    [onToast]
  );

  const save = useCallback(async () => {
    if (!looked) return;
    setSaving(true);
    try {
      const res = await fetch("/api/pricebook/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: looked,
          retailPrice: price,
          ...(cost !== "" ? { unitCost: cost } : {}),
          ...(description ? { description } : {}),
          ...(departmentId ? { departmentId } : {}),
        }),
      });
      const d = (await res.json()) as { error?: string; created?: boolean; changed?: boolean; item?: Item };
      if (!res.ok) {
        onToast(d.error || "Could not save that price");
        return;
      }
      onToast(
        d.created
          ? `Added ${d.item?.description || looked} at ${money(Number(price))}`
          : d.changed
            ? `${d.item?.description || looked} now ${money(Number(price))}`
            : "Nothing changed"
      );
      onChanged();
      reset();
    } catch {
      onToast("Could not save that price");
    } finally {
      setSaving(false);
    }
  }, [looked, price, cost, description, departmentId, onToast, onChanged, reset]);

  const margin =
    Number(price) > 0 ? ((Number(price) - Number(cost || 0)) / Number(price)) * 100 : null;

  return (
    <div className="card sp-card">
      <div className="card-head">
        <h3>Scan and price</h3>
        {looked && (
          <button className="btn btn-sm btn-ghost" onClick={reset}>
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
          <div className="sp-result">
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
                  <span className="sp-meta">{looked} — saving adds it</span>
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
                  onChange={(e) => setPrice(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && price !== "") void save();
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
              {!item && (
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
              <button className="btn btn-gold" disabled={saving || price === ""} onClick={() => void save()}>
                {saving ? "Saving…" : item ? "Set the price" : "Add it at this price"}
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
