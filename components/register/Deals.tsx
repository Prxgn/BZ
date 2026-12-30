"use client";

import { useEffect, useMemo, useState } from "react";
import { todayStr } from "@/lib/lottery/logic";
import { fmt } from "@/lib/register/cart";
import { MAX_DEAL_QTY, dealLabel, dealProblem, dealRunsOn, type DealKind } from "@/lib/register/deals";

// The owner's deals: "2 for $5", "buy 2 get 1 free".
//
// Opened from the register by an owner. A deal is made here once and then
// the till applies it by itself whenever the things on it are rung — no
// button for a cashier to remember, and nothing for one to get wrong.
//
// Everything this screen can do is checked again on the server
// (/api/register/deals asks for the owner on every verb). The form uses the
// same rules the server does (dealProblem), so Save is only offered for a
// deal that will be accepted.

interface DealItem {
  id: string;
  description: string;
  upc: string;
  unitCents: number;
}

interface DealRow {
  id: string;
  name: string;
  kind: DealKind;
  buyQty: number;
  priceCents: number;
  getQty: number;
  percentOff: number;
  startDate: string;
  endDate: string;
  active: boolean;
  itemIds: string[];
  items: DealItem[];
}

interface Draft {
  id: string | null;
  name: string;
  kind: DealKind;
  buyQty: string;
  price: string;
  getQty: string;
  percentOff: number;
  startDate: string;
  endDate: string;
  active: boolean;
  items: DealItem[];
}

const BLANK: Draft = { id: null, name: "", kind: "PRICE", buyQty: "2", price: "", getQty: "1", percentOff: 100, startDate: "", endDate: "", active: true, items: [] };
const OFFS = [100, 75, 50, 25, 10];

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Dollars as typed ("5", "5.00", "$4.99") to cents; 0 for anything else. */
function centsOf(typed: string): number {
  const n = Number(typed.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

/** A draft, as the figures the rules and the server read. */
function figures(d: Draft) {
  return {
    kind: d.kind,
    buyQty: Number(d.buyQty),
    priceCents: centsOf(d.price),
    getQty: Number(d.getQty),
    percentOff: d.percentOff,
    startDate: d.startDate,
    endDate: d.endDate,
    itemIds: d.items.map((i) => i.id),
  };
}

/** When a deal runs, in a few words. */
function when(d: Pick<DealRow, "startDate" | "endDate" | "active">, today: string): string {
  if (!d.active) return "Switched off";
  if (d.endDate && today > d.endDate) return `Ended ${d.endDate}`;
  if (d.startDate && today < d.startDate) return `Starts ${d.startDate}`;
  return d.endDate ? `Running until ${d.endDate}` : "Running";
}

export function Deals({ onClose, onTags, onLevels, onBulk }: { onClose: () => void; /** Open the tag-alongs (deposits and fees). They are the owner's prices too, and live behind the same button so the till's top bar stays one row. */ onTags?: () => void; /** Open the price levels, for the same reason. */ onLevels?: () => void; /** Open bulk changes, for the same reason. */ onBulk?: () => void }) {
  const [deals, setDeals] = useState<DealRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayStr();

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ deals: DealRow[] }>("/api/register/deals");
      if (stale) return;
      if (r.ok) setDeals(r.body.deals);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  async function flip(d: DealRow) {
    setBusy(true);
    const r = await call<{ deals: DealRow[] }>("/api/register/deals", post({ id: d.id, active: !d.active }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    setWhy(null);
    setDeals(r.body.deals);
  }

  async function save(d: Draft) {
    setBusy(true);
    const r = await call<{ deals: DealRow[] }>("/api/register/deals", post({ id: d.id, name: d.name, active: d.active, ...figures(d) }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    setWhy(null);
    setDeals(r.body.deals);
    setDraft(null);
  }

  async function remove(id: string) {
    setBusy(true);
    const r = await call<{ deals: DealRow[] }>(`/api/register/deals?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    setWhy(null);
    setDeals(r.body.deals);
    setDraft(null);
  }

  const edit = (d: DealRow) => {
    setWhy(null);
    setDraft({
      id: d.id,
      name: d.name,
      kind: d.kind,
      buyQty: String(d.buyQty),
      price: d.kind === "PRICE" ? (d.priceCents / 100).toFixed(2) : "",
      getQty: String(d.getQty),
      percentOff: d.percentOff,
      startDate: d.startDate,
      endDate: d.endDate,
      active: d.active,
      items: d.items,
    });
  };

  return (
    <div className="reg-modal" role="dialog" aria-label="Deals" onClick={(e) => e.stopPropagation()}>
      <div className="reg-card reg-journal">
        <h2>
          {draft ? (draft.id ? "Change a deal" : "New deal") : "Deals"}
          <button className="reg-link" onClick={draft ? () => (setDraft(null), setWhy(null)) : onClose}>
            {draft ? "Back" : "Close"}
          </button>
        </h2>
        {why && <p className="reg-bad">{why}</p>}

        {draft ? (
          <DealForm draft={draft} onChange={setDraft} busy={busy} onSave={() => void save(draft)} onRemove={draft.id ? () => void remove(draft.id as string) : null} />
        ) : (
          <>
            <p className="reg-fine">A deal comes off by itself when the things on it are rung. Nothing for the cashier to press.</p>
            <button className="reg-key reg-go reg-newdeal" onClick={() => (setWhy(null), setDraft(BLANK))}>
              New deal
            </button>
            {onTags && (
              <button className="reg-key reg-totags" onClick={onTags}>
                Tag-alongs — a deposit or fee that rings with an item
              </button>
            )}
            {onLevels && (
              <button className="reg-key reg-totags" onClick={onLevels}>
                Price levels — a second price for some customers
              </button>
            )}
            {onBulk && (
              <button className="reg-key reg-totags" onClick={onBulk}>
                Bulk changes — one change to many items at once
              </button>
            )}
            {deals === null ? (
              !why && <p className="reg-fine">Opening…</p>
            ) : deals.length === 0 ? (
              <p className="reg-empty">No deals yet. Try “2 for $5” on a drink.</p>
            ) : (
              <ul className="reg-receipts reg-deals">
                {deals.map((d) => (
                  <li key={d.id} className={d.active && dealRunsOn(d, today) ? "" : "off"}>
                    <span className="reg-rwhat">
                      {d.name || dealLabel(d)}
                      <em>
                        {d.name ? `${dealLabel(d)} · ` : ""}
                        {d.items.length} item{d.items.length === 1 ? "" : "s"} · {when(d, today)}
                      </em>
                    </span>
                    <button className="reg-key" disabled={busy} onClick={() => edit(d)}>
                      Change
                    </button>
                    <button className={`reg-key reg-dealsw${d.active ? " on" : ""}`} role="switch" aria-checked={d.active} aria-label={`${d.name || dealLabel(d)} on or off`} disabled={busy} onClick={() => void flip(d)}>
                      {d.active ? "On" : "Off"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DealForm({ draft, onChange, busy, onSave, onRemove }: { draft: Draft; onChange: (d: Draft) => void; busy: boolean; onSave: () => void; onRemove: (() => void) | null }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<DealItem[] | null>(null);
  const [sure, setSure] = useState(false);
  const set = (change: Partial<Draft>) => onChange({ ...draft, ...change });
  const f = figures(draft);
  const problem = dealProblem(f);
  const have = useMemo(() => new Set(draft.items.map((i) => i.id)), [draft.items]);

  /* Search as it is typed, by name; a scanner types a whole barcode and
     presses Enter, which is looked up exactly instead. An answer to a
     question that has since changed is dropped. */
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await call<{ items: DealItem[] }>(`/api/register/lookup?q=${encodeURIComponent(term)}`);
      if (!stale && r.ok) setFound(r.body.items);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length < 2 ? null : found;

  const add = (item: DealItem) => {
    if (!have.has(item.id)) set({ items: [...draft.items, item] });
    setQ("");
    setFound(null);
  };

  async function enter() {
    const code = q.trim();
    if (!/^\d{6,14}$/.test(code)) return;
    const r = await call<{ item: DealItem | null }>(`/api/register/lookup?code=${encodeURIComponent(code)}`);
    if (r.ok && r.body.item) add(r.body.item);
  }

  /* What the deal does to the things on it, in money — so "2 for $5" on
     something that already costs $2.49 is seen to do nothing before it is
     saved, not discovered at the till. */
  const dearest = draft.items.reduce((m, i) => Math.max(m, i.unitCents), 0);
  const idle = draft.kind === "PRICE" && f.priceCents > 0 && draft.items.length > 0 && Number.isInteger(f.buyQty) && dearest * f.buyQty <= f.priceCents;

  return (
    <>
      <div className="reg-tabs">
        <button className={`reg-tab${draft.kind === "PRICE" ? " on" : ""}`} onClick={() => set({ kind: "PRICE" })}>
          So many for a price
        </button>
        <button className={`reg-tab${draft.kind === "FREE" ? " on" : ""}`} onClick={() => set({ kind: "FREE" })}>
          Buy some, get some
        </button>
      </div>

      {draft.kind === "PRICE" ? (
        <div className="reg-jfind">
          <label>
            <span>How many</span>
            <input className="reg-text" inputMode="numeric" aria-label="How many" value={draft.buyQty} onChange={(e) => set({ buyQty: e.target.value.replace(/\D/g, "").slice(0, 2) })} />
          </label>
          <label>
            <span>For this price</span>
            <input className="reg-text" inputMode="decimal" aria-label="Deal price" placeholder="5.00" value={draft.price} onChange={(e) => set({ price: e.target.value.replace(/[^\d.]/g, "").slice(0, 8) })} />
          </label>
        </div>
      ) : (
        <div className="reg-jfind">
          <label>
            <span>Buy</span>
            <input className="reg-text" inputMode="numeric" aria-label="Buy how many" value={draft.buyQty} onChange={(e) => set({ buyQty: e.target.value.replace(/\D/g, "").slice(0, 2) })} />
          </label>
          <label>
            <span>Get</span>
            <input className="reg-text" inputMode="numeric" aria-label="Get how many" value={draft.getQty} onChange={(e) => set({ getQty: e.target.value.replace(/\D/g, "").slice(0, 2) })} />
          </label>
          <label>
            <span>At</span>
            <select className="reg-text" aria-label="How much off" value={draft.percentOff} onChange={(e) => set({ percentOff: Number(e.target.value) })}>
              {OFFS.map((p) => (
                <option key={p} value={p}>
                  {p === 100 ? "Free" : `${p}% off`}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <p className="reg-dealsays">
        {problem && draft.items.length > 0 ? problem : `${dealLabel(f)}${draft.kind === "FREE" ? " — the cheaper ones are the ones that come off" : ""}`}
        {f.buyQty > MAX_DEAL_QTY ? "" : idle ? ". Everything on it already costs that or less, so this would take nothing off." : ""}
      </p>

      <h3>What it is on</h3>
      <input
        className="reg-text"
        aria-label="Find an item"
        placeholder="Scan, or type a name"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void enter();
        }}
      />
      {shown && (
        <ul className="reg-receipts reg-dealfind">
          {shown.length === 0 ? (
            <li className="reg-empty">Nothing in the price book by that name.</li>
          ) : (
            shown.map((i) => (
              <li key={i.id}>
                <span className="reg-rwhat">
                  {i.description}
                  <em>{fmt(i.unitCents)}</em>
                </span>
                <button className="reg-key" disabled={have.has(i.id)} onClick={() => add(i)}>
                  {have.has(i.id) ? "Added" : "Add"}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {draft.items.length === 0 ? (
        <p className="reg-fine">Nothing yet. Any mix of the things added here counts toward the deal.</p>
      ) : (
        <ul className="reg-receipts reg-dealitems">
          {draft.items.map((i) => (
            <li key={i.id}>
              <span className="reg-rwhat">
                {i.description}
                <em>{fmt(i.unitCents)} each</em>
              </span>
              <button className="reg-key" onClick={() => set({ items: draft.items.filter((x) => x.id !== i.id) })} aria-label={`Take ${i.description} off the deal`}>
                Take off
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>When</h3>
      <div className="reg-jfind">
        <label>
          <span>Starts</span>
          <input className="reg-text" type="date" aria-label="Starts" value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </label>
        <label>
          <span>Ends after</span>
          <input className="reg-text" type="date" aria-label="Ends" value={draft.endDate} onChange={(e) => set({ endDate: e.target.value })} />
        </label>
      </div>
      <p className="reg-fine">Leave both empty and it runs until it is switched off.</p>

      <input className="reg-text" aria-label="Name on the receipt" placeholder={`Name on the receipt (${dealLabel(f)})`} maxLength={40} value={draft.name} onChange={(e) => set({ name: e.target.value })} />

      <div className="reg-cardacts">
        <button className="reg-key reg-go" disabled={busy || Boolean(problem)} onClick={onSave}>
          {draft.id ? "Save" : "Start this deal"}
        </button>
        {onRemove &&
          (sure ? (
            <button className="reg-key reg-warn" disabled={busy} onClick={onRemove}>
              Yes, delete it
            </button>
          ) : (
            <button className="reg-key" disabled={busy} onClick={() => setSure(true)}>
              Delete
            </button>
          ))}
      </div>
    </>
  );
}
