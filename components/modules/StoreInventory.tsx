"use client";

import { useEffect, useState } from "react";
import { NO_DEPARTMENT, findInInventory, inCases, type Inventory, type InventoryGroup, type InventoryItem } from "@/lib/invoices/inventory";
import { money } from "./common";

/**
 * Store inventory: what came in on invoices in these days, by department.
 *
 * A department is one line until it is opened, so a month of deliveries is
 * a short list and not a scroll. It says "came in", never "on hand": see
 * lib/invoices/inventory.ts for why.
 */
const day = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}/${d.slice(2, 4)}` : "—");
const count = (n: number) => n.toLocaleString("en-US");
const items = (n: number) => `${count(n)} ${n === 1 ? "item" : "items"}`;

export function StoreInventory({ start, end, onToast }: { start: string; end: string; onToast: (m: string) => void }) {
  const [got, setGot] = useState<{ range: string; data: Inventory } | null>(null);
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const range = `${start}:${end}`;

  /* The same care as the report above it: a window asked for and then
     changed must not be answered by the one that came back last. */
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/invoices/inventory?start=${start}&end=${end}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't load the store's inventory");
        setGot({ range: `${start}:${end}`, data: body });
      })
      .catch(() => {
        /* aborted, or offline: the screen keeps what it had */
      });
    return () => ac.abort();
  }, [start, end, onToast]);

  const data = got?.range === range ? got.data : null;
  const shown = data ? findInInventory(data.groups, find) : [];
  const searching = find.trim() !== "";

  return (
    <div className="card store-inv">
      <div className="card-head">
        <h3>Store inventory</h3>
        {data && <span className="count-pill">{data.items}</span>}
      </div>
      <div className="card-body">
        <p className="helper-inline" style={{ marginTop: 0 }}>
          Everything that came in on an invoice between {day(start)} and {day(end)}, by department. Counts are single units. This is what was
          received, not what is left on the shelf.
        </p>
        {data && data.items > 0 && (
          <>
            <div className="store-inv-sum">
              <span>
                <b>{count(data.units)}</b> units
              </span>
              <span>
                <b>{money(data.cost)}</b> at cost
              </span>
              {data.retail > 0 && (
                <span>
                  <b>{money(data.retail)}</b> at your prices
                </span>
              )}
              {data.unpriced > 0 && <span className="store-inv-todo">{items(data.unpriced)} waiting for a price in Price book</span>}
            </div>
            <div className="form-field" style={{ marginBottom: 0 }}>
              <label htmlFor="store-inv-find">
                Find an item<span className="hint">By name, UPC, department or vendor.</span>
              </label>
              <input id="store-inv-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
          </>
        )}
      </div>
      <div className="card-body tight">
        {!data ? (
          <div className="empty-state">Loading…</div>
        ) : data.items === 0 ? (
          <div className="empty-state">Nothing came in on an invoice between these days. Record one under Invoices and it is listed here, by department.</div>
        ) : shown.length === 0 ? (
          <div className="empty-state">Nothing matches that.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table store-inv-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Came in</th>
                  <th>Cost each</th>
                  <th>Cost in all</th>
                  <th>Sells at</th>
                  <th className="inv-x">Last delivery</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((g) => (
                  <Group
                    key={g.key}
                    g={g}
                    // A search opens what it found; otherwise only what was asked for.
                    open={searching || open.has(g.key)}
                    onToggle={() =>
                      setOpen((was) => {
                        const next = new Set(was);
                        if (!next.delete(g.key)) next.add(g.key);
                        return next;
                      })
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Group({ g, open, onToggle }: { g: InventoryGroup; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={`store-inv-group${g.key === "own" ? " own" : ""}`}>
        <td className="inv-wrap">
          <button className="inv-open" aria-expanded={open} onClick={onToggle}>
            {g.name}
          </button>
          <span className="hint">
            {items(g.items.length)}
            {g.key === "own" && " the store uses itself"}
            {g.name === NO_DEPARTMENT && g.key === "none" && ": pick one on the invoice, or in Price book"}
            {g.key === "nobook" && ": no barcode that checks out on the invoice"}
          </span>
        </td>
        <td>
          <strong>{count(g.units)}</strong>
        </td>
        <td />
        <td>
          <strong>{money(g.cost)}</strong>
        </td>
        <td>{g.retail > 0 ? money(g.retail) : ""}</td>
        <td className="inv-x" />
      </tr>
      {open && g.items.slice(0, 400).map((i) => <ItemRow key={i.id} i={i} />)}
      {open && g.items.length > 400 && (
        <tr className="inv-sub">
          <td colSpan={6}>Showing 400 of {g.items.length}. Search to narrow it down.</td>
        </tr>
      )}
    </>
  );
}

function ItemRow({ i }: { i: InventoryItem }) {
  const cases = inCases(i.units, i.packSize);
  // A line the price book could not take has no price to have.
  const unmatched = i.id.startsWith("line:");
  return (
    <tr className="inv-sub">
      <td className="inv-wrap">
        {i.description || i.upc}
        <span className="hint">{i.upc}</span>
      </td>
      <td>
        {count(i.units)}
        {cases && <span className="hint">{cases}</span>}
      </td>
      <td>{money(i.lastCost)}</td>
      <td>{money(i.cost)}</td>
      <td>{!i.forSale ? "Not for sale" : unmatched ? "Not in Price book" : i.retailPrice > 0 ? money(i.retailPrice) : <span className="store-inv-todo">No price yet</span>}</td>
      <td className="inv-x">
        {day(i.lastDate)}
        {i.lastVendor && <span className="hint">{i.lastVendor}</span>}
      </td>
    </tr>
  );
}
