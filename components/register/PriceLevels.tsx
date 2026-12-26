"use client";

import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/register/cart";
import { MAX_LEVELS, MAX_LEVEL_ITEMS, levelCentsOf, levelNameOf } from "@/lib/register/levels";

// Price levels: a second price list for some customers — wholesale to
// the shop down the road, a staff price.
//
// Opened from the register by an owner. A level is named here and given
// a price for each item it covers; at the till a sale is put on the
// level, and those items ring at that price. The server prices the sale
// from the store's own list again when it is saved, so the till's copy
// is only there to show the right total.
//
// Everything this screen can do is checked again on the server
// (/api/register/levels asks for the owner on every verb).

interface Level {
  id: string;
  name: string;
  clerkOk: boolean;
  active: boolean;
  items: number;
}
interface Priced {
  itemId: string;
  upc: string;
  description: string;
  unitCents: number;
  levelCents: number;
}
interface Found {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
}

const API = "/api/register/levels";

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
const money = (raw: string) => raw.replace(/[^\d.]/g, "").slice(0, 8);
const who = (clerkOk: boolean) => (clerkOk ? "Cashiers can use it" : "Takes a manager");

export function PriceLevels({ storeName, onClose, onChanged }: { storeName: string; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState<Level[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState("");

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ levels: Level[] }>(API);
      if (stale) return;
      if (r.ok) setList(r.body.levels);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  /* Whatever changed here changes what the till rings: hand the new list
     to this screen and have the register fetch its own copy again. */
  const changed = (next: Level[]) => {
    setList(next);
    onChanged();
  };
  const one = list?.find((l) => l.id === open) ?? null;

  return (
    <div className="reg reg-rep reg-accts reg-tags reg-levels" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Price levels</span>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {why && <p className="reg-bad">{why}</p>}
        {one ? (
          <OneLevel key={one.id} level={one} onBack={() => setOpen(null)} onList={changed} />
        ) : (
          <>
            {list && list.length < MAX_LEVELS && (
              <NewLevel
                onMade={(id, next) => {
                  changed(next);
                  setOpen(id);
                }}
              />
            )}
            {list && (
              <section className="reg-repcard">
                <h3>Your price levels</h3>
                {list.length === 0 ? (
                  <p className="reg-empty">None yet. Make one above, then say what each item costs on it.</p>
                ) : (
                  <div className="reg-acctlist">
                    {list.map((l) => (
                      <button key={l.id} className={`reg-acct${l.active ? "" : " gone"}`} onClick={() => setOpen(l.id)}>
                        <b>{l.name}</b>
                        <span>{l.active ? `${l.items > 0 ? `Prices ${items(l.items)}` : "No prices yet"} · ${who(l.clerkOk)}` : "Switched off"}</span>
                      </button>
                    ))}
                  </div>
                )}
                {list.length >= MAX_LEVELS && <p className="reg-fine">A store has up to {MAX_LEVELS} price levels. Rename one to reuse it.</p>}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Making one: a name, and who may put a sale on it.
--------------------------------------------------------- */

function NewLevel({ onMade }: { onMade: (id: string, list: Level[]) => void }) {
  const [name, setName] = useState("");
  const [clerkOk, setClerkOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");

  async function make() {
    setBusy(true);
    const r = await call<{ id: string; levels: Level[] }>(API, send("POST", { name, clerkOk }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    setName("");
    setWhy("");
    onMade(r.body.id, r.body.levels);
  }

  return (
    <section className="reg-repcard reg-tagnew">
      <h3>Make a price level</h3>
      <p className="reg-fine">A second price for some customers: wholesale, a staff price. Items you price on it ring at that price when a sale is put on the level; everything else rings as usual.</p>
      <div className="reg-acctpay">
        <label>
          What it is called
          <input className="reg-text" aria-label="Level name" value={name} maxLength={24} placeholder="Wholesale" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="reg-levelwho">
          <input type="checkbox" aria-label="Cashiers may use it" checked={clerkOk} onChange={(e) => setClerkOk(e.target.checked)} />
          Cashiers may use it without a manager
        </label>
        <p className="reg-fine">Left off, a sale on this level takes your login or the manager PIN, like a big discount.</p>
        {why && <p className="reg-bad">{why}</p>}
        <button className="reg-key reg-go" disabled={levelNameOf(name) === "" || busy} onClick={() => void make()}>
          Make it
        </button>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------
   One level: what it is called, who may use it, and what it prices.
--------------------------------------------------------- */

function OneLevel({ level, onBack, onList }: { level: Level; onBack: () => void; onList: (list: Level[]) => void }) {
  const [name, setName] = useState(level.name);
  const [clerkOk, setClerkOk] = useState(level.clerkOk);
  const [on, setOn] = useState<Priced[] | null>(null);
  const [stamp, setStamp] = useState(0);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  /* The item whose price is being typed, and what has been typed. */
  const [pick, setPick] = useState<Found | null>(null);
  const [price, setPrice] = useState("");
  const have = useMemo(() => new Map((on ?? []).map((p) => [p.itemId, p.levelCents])), [on]);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ prices: Priced[] }>(`${API}?id=${encodeURIComponent(level.id)}`);
      if (stale || !r.ok) return;
      setOn(r.body.prices);
    })();
    return () => {
      stale = true;
    };
  }, [level.id, stamp]);

  /* Search as it is typed, by name; a scanner types a whole barcode and
     presses Enter, which is looked up exactly instead. An answer to a
     question that has since changed is dropped. */
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await call<{ items: Found[] }>(`/api/register/lookup?q=${encodeURIComponent(term)}`);
      if (!stale && r.ok) setFound(r.body.items);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length < 2 ? null : found;

  const after = (list: Level[], text: string) => {
    onList(list);
    setSaid({ text, bad: false });
    setStamp((n) => n + 1);
  };

  async function save() {
    const r = await call<{ levels: Level[] }>(API, send("POST", { id: level.id, name, clerkOk }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.levels, "Saved.");
  }

  async function turn(active: boolean) {
    const r = await call<{ levels: Level[] }>(API, send("POST", { id: level.id, active }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.levels, active ? "It is back on, with the prices it had." : "It is off: no till can ring on it until it is switched back on. Its prices are remembered.");
  }

  function choose(item: Found) {
    setQ("");
    setFound(null);
    setPick(item);
    const now = have.get(item.id);
    setPrice(now ? (now / 100).toFixed(2) : "");
  }

  async function enter() {
    const code = q.trim();
    if (!/^\d{6,14}$/.test(code)) return;
    const r = await call<{ item: Found | null }>(`/api/register/lookup?code=${encodeURIComponent(code)}`);
    if (r.ok && r.body.item) choose(r.body.item);
    else setSaid({ text: "That barcode isn't in the price book.", bad: true });
  }

  async function setTo() {
    if (!pick) return;
    const r = await call<{ levels: Level[] }>(API, send("PUT", { levelId: level.id, itemId: pick.id, price }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    const cents = levelCentsOf(price) ?? 0;
    after(r.body.levels, `${pick.description} is ${fmt(cents)} on ${level.name}.`);
    setPick(null);
    setPrice("");
  }

  async function off(p: Priced) {
    const r = await call<{ levels: Level[] }>(API, send("DELETE", { levelId: level.id, itemId: p.itemId }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.levels, `${p.description} rings at its shelf price on ${level.name} again.`);
  }

  const cents = levelCentsOf(price);
  const dirty = levelNameOf(name) !== level.name || clerkOk !== level.clerkOk;

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All price levels
        </button>
        <button className="reg-key" onClick={() => void turn(!level.active)}>
          {level.active ? "Switch it off" : "Switch it back on"}
        </button>
      </div>

      <section className="reg-repcard reg-acctone">
        <h2>{level.name}</h2>
        <p className="reg-fine">
          {level.active ? (level.items > 0 ? `Prices ${items(level.items)}.` : "No prices yet.") : "Switched off — no till can ring on it."} {who(level.clerkOk)}.
        </p>
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
        <div className="reg-acctpay">
          <label>
            Name
            <input className="reg-text" aria-label="Level name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="reg-levelwho">
            <input type="checkbox" aria-label="Cashiers may use it" checked={clerkOk} onChange={(e) => setClerkOk(e.target.checked)} />
            Cashiers may use it without a manager
          </label>
          <button className="reg-key reg-go" disabled={!dirty || levelNameOf(name) === ""} onClick={() => void save()}>
            Save
          </button>
        </div>
      </section>

      <section className="reg-repcard">
        <h3>Price an item on it</h3>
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
                    <em>
                      {fmt(i.unitCents)}
                      {have.has(i.id) ? ` · ${fmt(have.get(i.id) ?? 0)} here` : ""}
                    </em>
                  </span>
                  <button className="reg-key" onClick={() => choose(i)}>
                    {have.has(i.id) ? "Change" : "Price it"}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
        {pick && (
          <div className="reg-levelset">
            <p>
              <b>{pick.description}</b> is {pick.unitCents > 0 ? fmt(pick.unitCents) : "not priced"} on the shelf.
            </p>
            <label>
              On {level.name}
              <input className="reg-text" autoFocus aria-label="Level price" inputMode="decimal" value={price} placeholder="0.00" onChange={(e) => setPrice(money(e.target.value))} onKeyDown={(e) => e.key === "Enter" && cents !== null && void setTo()} />
            </label>
            {cents !== null && pick.unitCents > 0 && cents > pick.unitCents && <p className="reg-fine">That is more than the shelf price. It will ring dearer on this level.</p>}
            <div className="reg-cardacts">
              <button className="reg-key reg-go" disabled={cents === null} onClick={() => void setTo()}>
                {cents === null ? "Set the price" : `Set to ${fmt(cents)}`}
              </button>
              <button className="reg-key" onClick={() => setPick(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <p className="reg-fine">Only the items priced here change on this level. Up to {MAX_LEVEL_ITEMS} of them.</p>
      </section>

      {on && (
        <section className="reg-repcard">
          <h3>What it prices</h3>
          {on.length === 0 ? (
            <p className="reg-empty">Nothing yet.</p>
          ) : (
            <ul className="reg-receipts reg-dealfind reg-tagon reg-levelon">
              {on.map((p) => (
                <li key={p.itemId}>
                  <span className="reg-rwhat">
                    {p.description}
                    <em>
                      {fmt(p.levelCents)} here · {p.unitCents > 0 ? `${fmt(p.unitCents)} on the shelf` : "no shelf price"}
                    </em>
                  </span>
                  <button className="reg-key" onClick={() => choose({ id: p.itemId, upc: p.upc, description: p.description, unitCents: p.unitCents })}>
                    Change
                  </button>
                  <button className="reg-key" onClick={() => void off(p)}>
                    Take off
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
