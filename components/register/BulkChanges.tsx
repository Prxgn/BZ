"use client";

import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/register/cart";
import { MAX_BULK, ROUNDINGS, bulkChangeOf, bulkPlan, bulkWords, isPriceChange, underCost, type BulkItem, type Rounding } from "@/lib/register/bulk";

// Bulk changes: one change made to many items at once.
//
// Opened by an owner from Deals & prices. Three steps down the page:
// which items, what change, and then every item with what it becomes,
// before anything is written. Items can be unticked there one by one.
// The preview is drawn with the same rule the server writes with.

const API = "/api/register/bulk";
type Kind = "percent" | "amount" | "margin" | "department" | "quickKey" | "forSale";
const KINDS: { id: Kind; name: string }[] = [
  { id: "percent", name: "Prices by a percent" },
  { id: "amount", name: "Prices by an amount" },
  { id: "margin", name: "Price from cost" },
  { id: "department", name: "Move department" },
  { id: "quickKey", name: "Register button" },
  { id: "forSale", name: "For sale" },
];
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function BulkChanges({ storeName, onClose, onChanged }: { storeName: string; onClose: () => void; /** The till prices with what it was given at the start. */ onChanged: () => void }) {
  const [department, setDepartment] = useState("");
  const [q, setQ] = useState("");
  const [got, setGot] = useState<{ key: string; items: BulkItem[]; more: boolean; departments: { id: string; name: string }[] } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<Kind>("percent");
  const [down, setDown] = useState(false);
  const [figure, setFigure] = useState("");
  const [rounding, setRounding] = useState<Rounding>("none");
  const [toDept, setToDept] = useState("");
  const [on, setOn] = useState(true);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [again, setAgain] = useState(0);

  /* The list follows what is picked, a moment after typing stops. An
     answer to a choice that has since changed is dropped. */
  const key = `${department}|${q.trim()}|${again}`;
  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      const res = await fetch(`${API}?department=${encodeURIComponent(department)}&q=${encodeURIComponent(q.trim())}`).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (stale) return;
      if (!body) return setSaid({ text: "The price book could not be read. Check the connection.", bad: true });
      setGot({ key, ...body });
      setOff(new Set());
      setSure(false);
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [department, q, key]);

  const loaded = got?.key === key ? got : null;
  const departments = got?.departments ?? [];
  const chosen = useMemo(() => (loaded?.items ?? []).filter((i) => !off.has(i.id)), [loaded, off]);

  const n = Number(figure);
  const change = bulkChangeOf(
    kind === "percent" ? { kind, percent: down ? -n : n, rounding }
    : kind === "amount" ? { kind, cents: Math.round((down ? -n : n) * 100), rounding }
    : kind === "margin" ? { kind, percent: n, rounding }
    : kind === "department" ? { kind, departmentId: toDept }
    : { kind, on }
  );
  const ready = typeof change !== "string";
  const plan = ready ? bulkPlan(chosen, change) : null;
  const words = ready ? bulkWords(change, departments.find((d) => d.id === toDept)?.name) : "";
  const pricing = ready && isPriceChange(change);

  async function apply() {
    if (!ready || !plan || plan.changing === 0) return;
    if (!sure) return setSure(true);
    setBusy(true);
    setSure(false);
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: chosen.map((i) => i.id), change }) }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    setBusy(false);
    if (!res?.ok || !body) return setSaid({ text: body?.error ?? "Nothing was changed: the app could not be reached.", bad: true });
    setSaid({ text: `${count(body.changed, "item")} ${body.words}.${pricing && body.changed > 0 ? " New shelf labels can be printed under Labels." : ""}`, bad: false });
    setFigure("");
    setAgain((x) => x + 1);
    onChanged();
  }

  return (
    <div className="reg reg-rep reg-accts reg-tags reg-bulk" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Bulk changes</span>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        <section className="reg-repcard">
          <h3>1. Which items</h3>
          <div className="reg-bulkpick">
            <label>
              Department
              <select className="reg-text" aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
                <option value="none">No department</option>
              </select>
            </label>
            <label>
              Name or barcode
              <input className="reg-text" aria-label="Name or barcode" placeholder="Any" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          <p className="reg-fine">
            {!loaded ? "Looking…" : loaded.items.length === 0 ? "Nothing in the price book matches that." : `${count(loaded.items.length, "item")} found${off.size ? `, ${off.size} left out` : ""}.`}
            {loaded?.more && ` There are more than ${MAX_BULK}: pick a department or type part of a name, and do it in parts.`}
          </p>
        </section>

        <section className="reg-repcard">
          <h3>2. What to change</h3>
          <div className="reg-repranges reg-bulkkinds">
            {KINDS.map((k) => (
              <button key={k.id} className={`reg-tab${kind === k.id ? " on" : ""}`} onClick={() => { setKind(k.id); setSure(false); }}>
                {k.name}
              </button>
            ))}
          </div>
          <div className="reg-bulkhow">
            {(kind === "percent" || kind === "amount") && (
              <>
                <div className="reg-repranges">
                  <button className={`reg-tab${!down ? " on" : ""}`} onClick={() => setDown(false)}>Up</button>
                  <button className={`reg-tab${down ? " on" : ""}`} onClick={() => setDown(true)}>Down</button>
                </div>
                <label>
                  {kind === "percent" ? "Percent" : "Dollars"}
                  <input className="reg-text" aria-label={kind === "percent" ? "Percent" : "Dollars"} inputMode="decimal" placeholder={kind === "percent" ? "6" : "0.25"} value={figure} onChange={(e) => { setFigure(e.target.value.replace(/[^\d.]/g, "")); setSure(false); }} />
                </label>
              </>
            )}
            {kind === "margin" && (
              <label>
                Margin, percent of the price
                <input className="reg-text" aria-label="Margin" inputMode="decimal" placeholder="30" value={figure} onChange={(e) => { setFigure(e.target.value.replace(/[^\d.]/g, "")); setSure(false); }} />
              </label>
            )}
            {(kind === "percent" || kind === "amount" || kind === "margin") && (
              <label>
                Round
                <select className="reg-text" aria-label="Round" value={rounding} onChange={(e) => setRounding(e.target.value as Rounding)}>
                  {ROUNDINGS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === "department" && (
              <label>
                Move to
                <select className="reg-text" aria-label="Move to" value={toDept} onChange={(e) => { setToDept(e.target.value); setSure(false); }}>
                  <option value="">Pick a department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(kind === "quickKey" || kind === "forSale") && (
              <div className="reg-repranges">
                <button className={`reg-tab${on ? " on" : ""}`} onClick={() => setOn(true)}>{kind === "quickKey" ? "Give them a button" : "Put on sale"}</button>
                <button className={`reg-tab${!on ? " on" : ""}`} onClick={() => setOn(false)}>{kind === "quickKey" ? "Take the button off" : "Not for sale"}</button>
              </div>
            )}
          </div>
          {kind === "margin" && <p className="reg-fine">A 30% margin on something that costs $0.70 is a price of $1.00. Items with no cost on file are left alone.</p>}
          {kind === "forSale" && <p className="reg-fine">Not for sale: the register will not ring it. Use it for what the store keeps for itself, or has stopped selling.</p>}
          {!ready && figure !== "" && <p className="reg-bad">{change}</p>}
        </section>

        <section className="reg-repcard">
          <h3>3. Look before it is written</h3>
          {!plan ? (
            <p className="reg-empty">{typeof change === "string" ? change : "Pick the items first."}</p>
          ) : (
            <>
              <p className="reg-bulksum">
                <b>{count(plan.changing, "item")}</b> will be {words}.{plan.same > 0 && ` ${plan.same} already ${plan.same === 1 ? "is" : "are"}.`}
                {plan.skipped > 0 && ` ${plan.skipped} cannot be changed this way; each says why.`}
              </p>
              {/* Said before, not after: under cost loses money on every one sold. */}
              {plan.belowCost > 0 && <p className="reg-bad">{count(plan.belowCost, "price")} would be under what the item costs. They are marked below; untick any you do not mean.</p>}
              <div className="reg-cardacts">
                <button className={`reg-key ${sure ? "reg-warn" : "reg-go"}`} disabled={busy || plan.changing === 0} onClick={() => void apply()}>
                  {busy ? "Changing…" : sure ? `Yes, change ${count(plan.changing, "item")}` : `Change ${count(plan.changing, "item")}`}
                </button>
                {sure && (
                  <button className="reg-key" onClick={() => setSure(false)}>
                    Not yet
                  </button>
                )}
              </div>
              <ul className="reg-receipts reg-bulklist">
                {(loaded?.items ?? []).slice(0, MAX_BULK).map((i) => {
                  const left = off.has(i.id);
                  const r = left ? null : plan.rows.find((x) => x.item.id === i.id)?.result;
                  const under = r?.does === "change" && r.cents !== undefined && underCost(i, r.cents);
                  return (
                    <li key={i.id} className={left || r?.does === "skip" ? "out" : ""}>
                      <input
                        type="checkbox"
                        aria-label={`Include ${i.description}`}
                        checked={!left}
                        onChange={() => {
                          setSure(false);
                          setOff((was) => {
                            const next = new Set(was);
                            if (!next.delete(i.id)) next.add(i.id);
                            return next;
                          });
                        }}
                      />
                      <span className="reg-rwhat">
                        {i.description || i.upc}
                        <em>{left ? "Left out" : r?.does === "skip" ? r.why : r?.does === "same" ? "Already so" : under ? `Under its cost of ${fmt(Math.round(i.cost * 100))}` : i.upc}</em>
                      </span>
                      <span className="reg-bulknow">{i.priceCents > 0 ? fmt(i.priceCents) : "No price"}</span>
                      <span className={`reg-bulkto${under ? " under" : ""}`}>{r?.does === "change" ? (r.cents !== undefined ? fmt(r.cents) : "Changes") : "—"}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
        </section>
      </div>
    </div>
  );
}
