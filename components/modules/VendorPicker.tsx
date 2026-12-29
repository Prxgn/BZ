"use client";

import { useState } from "react";
import { cleanVendorName, MAX_VENDOR_NAME, vendorNamed } from "@/lib/modules/vendors";
import type { Row } from "./common";

// The vendor on a form, with a way to add one without leaving it.
//
// An invoice from somebody new is exactly when the vendor is missing, and
// the list lives in Setup: the person typing had to abandon the invoice to
// add them. The last choice on the list is now "Add a vendor", which turns
// the box into a name and two buttons, saves the vendor, and picks it.
//
// Only the name is asked for. Account number and phone are still in Setup;
// asking for them here would turn a detour avoided into a form within a form.

const ADD = "__add__";

export function VendorPicker({
  vendors,
  value,
  onChange,
  reload,
  onToast,
}: {
  vendors: Row[];
  value: string;
  onChange: (vendorId: string) => void;
  /** Fetch the vendor list again; resolves once it has. */
  reload: () => Promise<void>;
  onToast: (m: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const clean = cleanVendorName(name);

  const stop = () => {
    setAdding(false);
    setName("");
  };

  const add = async () => {
    if (!clean || busy) return;
    // Already on the list, however it was typed: pick it, never a twin.
    const have = vendorNamed(vendors, clean);
    if (have) {
      onChange(String(have.id));
      onToast(`${String(have.name)} is already on the list — picked it.`);
      return stop();
    }
    setBusy(true);
    try {
      const res = await fetch("/api/setup/vendors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: clean, active: true }) });
      const body = (await res.json().catch(() => null)) as { row?: { id?: string }; error?: string } | null;
      if (!res.ok || !body?.row?.id) return onToast(body?.error || "Couldn't add that vendor");
      // The list first, then the pick: a pick the list does not hold yet
      // shows as blank, and reads as if the vendor had not been saved.
      await reload();
      onChange(body.row.id);
      onToast(`${clean} added.`);
      stop();
    } catch {
      onToast("No connection — the vendor was not added.");
    } finally {
      setBusy(false);
    }
  };

  if (adding) {
    return (
      <div className="vendor-add">
        <input
          autoFocus
          aria-label="New vendor name"
          placeholder="Vendor name"
          value={name}
          maxLength={MAX_VENDOR_NAME}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
            if (e.key === "Escape") stop();
          }}
        />
        <button type="button" className="btn btn-sm btn-gold" disabled={!clean || busy} onClick={() => void add()}>
          {busy ? "Adding…" : "Add"}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={stop}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <select aria-label="Vendor" value={value} onChange={(e) => (e.target.value === ADD ? setAdding(true) : onChange(e.target.value))}>
      <option value="">—</option>
      {vendors.map((v) => (
        <option key={String(v.id)} value={String(v.id)}>
          {String(v.name)}
        </option>
      ))}
      <option value={ADD}>+ Add a vendor…</option>
    </select>
  );
}
