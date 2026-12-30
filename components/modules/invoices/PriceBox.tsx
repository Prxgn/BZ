"use client";

import { useState } from "react";
import { marginPercent, priceAtMargin } from "@/lib/invoices/receiving";

/**
 * A shelf price and the margin it makes, side by side, each typed from
 * the other.
 *
 * Somebody pricing a delivery thinks in one or the other: "sell it at
 * $2.49", or "I want thirty percent on this". Either box can be typed in.
 * A price says what margin it makes; a margin sets the price that makes
 * it, to the cent.
 *
 * The margin box keeps what was typed for as long as the price it set
 * stands. Worked back from the rounded price, 30 would turn into 30.1
 * under the cursor.
 */
export function PriceBox({ cost, price, onPrice, label, name }: { cost: number; price: string; onPrice: (price: string) => void; label: string; name: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const asked = Number(price);
  const made = marginPercent(cost, asked);
  const margin = typed ?? (made === null ? "" : String(made));
  // A margin that sets no price — over 99, or below zero — is said, not ignored.
  const noPrice = typed !== null && typed.trim() !== "" && priceAtMargin(cost, Number(typed)) === null;

  return (
    <>
      <label>
        {label}
        <input
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          className="no-spin"
          aria-label={`Price of ${name}`}
          value={price}
          onChange={(e) => {
            setTyped(null);
            onPrice(e.target.value);
          }}
        />
        {/* Said here, not after: a price under cost loses money on every one sold. */}
        {asked > 0 && cost > 0 && asked < cost && <span className="badge-80">below cost</span>}
      </label>
      {/* With no cost on file there is nothing to take a margin of. */}
      {cost > 0 && (
        <label className="inv-margin">
          Margin %
          <input
            type="number"
            min="0"
            max="99"
            step="0.1"
            inputMode="decimal"
            className="no-spin"
            aria-label={`Margin on ${name}, percent`}
            value={margin}
            onChange={(e) => {
              setTyped(e.target.value);
              const next = e.target.value.trim() === "" ? null : priceAtMargin(cost, Number(e.target.value));
              if (next !== null) onPrice(next.toFixed(2));
            }}
          />
          {noPrice && <span className="badge-80">0 to 99</span>}
        </label>
      )}
    </>
  );
}
