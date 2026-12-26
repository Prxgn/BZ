"use client";

import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/register/cart";
import { MAX_TAG_CENTS, tagCentsOf, tagName } from "@/lib/register/tagalong";

// Tag-alongs: a charge that rings by itself with an item — a bottle
// deposit, a bag fee.
//
// Opened from the register by an owner. A charge is made here once and
// put on the items that carry it; from then on the till adds it without
// a button for a cashier to remember, and the server adds it again when
// the sale is saved, so it cannot be left off.
//
// Everything this screen can do is checked again on the server
// (/api/register/tagalongs asks for the owner on every verb).

interface Dept {
  id: string;
  name: string;
  negative: boolean;
  minAge: number;
}
interface Charge {
  id: string;
  description: string;
  unitCents: number;
  departmentId: string | null;
  department: string;
  active: boolean;
  carriers: number;
}
interface Carrier {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
}

const API = "/api/register/tagalongs";

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

export function TagAlongs({ storeName, departments, onClose, onChanged }: { storeName: string; departments: Dept[]; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState<Charge[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState("");

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ charges: Charge[] }>(API);
      if (stale) return;
      if (r.ok) setList(r.body.charges);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  /* Whatever changed here changes what the till rings: hand the new list
     to this screen and have the register fetch its own copy again. */
  const changed = (next: Charge[]) => {
    setList(next);
    onChanged();
  };
  const one = list?.find((c) => c.id === open) ?? null;

  return (
    <div className="reg reg-rep reg-accts reg-tags" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Tag-alongs</span>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {why && <p className="reg-bad">{why}</p>}
        {one ? (
          <OneCharge key={one.id} charge={one} departments={departments} onBack={() => setOpen(null)} onList={changed} />
        ) : (
          <>
            <NewCharge
              departments={departments}
              onMade={(id, next) => {
                changed(next);
                setOpen(id);
              }}
            />
            {list && (
              <section className="reg-repcard">
                <h3>Your tag-alongs</h3>
                {list.length === 0 ? (
                  <p className="reg-empty">None yet. Make one above, then say which items it rings with.</p>
                ) : (
                  <div className="reg-acctlist">
                    {list.map((c) => (
                      <button key={c.id} className={`reg-acct${c.active ? "" : " gone"}`} onClick={() => setOpen(c.id)}>
                        <b>{c.description}</b>
                        <span>{c.active ? (c.carriers > 0 ? `Rings with ${items(c.carriers)}` : "Not on anything yet") : "Switched off"}</span>
                        <em className="owes">{fmt(c.unitCents)}</em>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Making one: a name, an amount, and the department it is filed under —
   which is what decides whether it is taxed and where it lands on the
   close-out, exactly as for anything else that is sold.
--------------------------------------------------------- */

function NewCharge({ departments, onMade }: { departments: Dept[]; onMade: (id: string, list: Charge[]) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  // Not money going out, and not something that needs ID: the server refuses both.
  const can = useMemo(() => departments.filter((d) => !d.negative && d.minAge === 0), [departments]);
  const cents = tagCentsOf(price);
  const ready = tagName(name).length > 0 && cents !== null && departmentId !== "";

  async function make() {
    setBusy(true);
    const r = await call<{ id: string; charges: Charge[] }>(API, send("POST", { name, price, departmentId }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    setName("");
    setPrice("");
    setWhy("");
    onMade(r.body.id, r.body.charges);
  }

  return (
    <section className="reg-repcard reg-tagnew">
      <h3>Make a tag-along</h3>
      <p className="reg-fine">A charge that rings by itself whenever its item is sold, and comes back when the item is returned: a bottle deposit, a bag fee.</p>
      <div className="reg-acctpay">
        <label>
          What it is called on the receipt
          <input className="reg-text" aria-label="Tag-along name" value={name} maxLength={60} placeholder="Bottle deposit" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          How much, each
          <input className="reg-text" aria-label="Tag-along amount" inputMode="decimal" value={price} placeholder="0.05" onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))} />
        </label>
        <label>
          Filed under
          <select className="reg-text" aria-label="Tag-along department" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Pick a department</option>
            {can.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <p className="reg-fine">The department decides whether it is taxed and where it shows on the close-out.</p>
        {price !== "" && cents === null && <p className="reg-bad">An amount up to {fmt(MAX_TAG_CENTS)}.</p>}
        {why && <p className="reg-bad">{why}</p>}
        <button className="reg-key reg-go" disabled={!ready || busy} onClick={() => void make()}>
          Make it
        </button>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------
   One charge: what it is, and what rings it.
--------------------------------------------------------- */

function OneCharge({ charge, departments, onBack, onList }: { charge: Charge; departments: Dept[]; onBack: () => void; onList: (list: Charge[]) => void }) {
  const [name, setName] = useState(charge.description);
  const [price, setPrice] = useState((charge.unitCents / 100).toFixed(2));
  const [on, setOn] = useState<Carrier[] | null>(null);
  const [more, setMore] = useState(0);
  const [stamp, setStamp] = useState(0);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Carrier[] | null>(null);
  const [dept, setDept] = useState("");
  const [sure, setSure] = useState(false);
  const have = useMemo(() => new Set((on ?? []).map((i) => i.id)), [on]);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ items: Carrier[]; more: number }>(`${API}?id=${encodeURIComponent(charge.id)}`);
      if (stale || !r.ok) return;
      setOn(r.body.items);
      setMore(r.body.more);
    })();
    return () => {
      stale = true;
    };
  }, [charge.id, stamp]);

  /* Search as it is typed, by name; a scanner types a whole barcode and
     presses Enter, which is looked up exactly instead. An answer to a
     question that has since changed is dropped. */
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await call<{ items: Carrier[] }>(`/api/register/lookup?q=${encodeURIComponent(term)}`);
      if (!stale && r.ok) setFound(r.body.items);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length < 2 ? null : found;

  const after = (list: Charge[], text: string, bad = false) => {
    onList(list);
    setSaid({ text, bad });
    setStamp((n) => n + 1);
  };

  async function save() {
    const r = await call<{ charges: Charge[] }>(API, send("POST", { id: charge.id, name, price }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.charges, "Saved. It rings at the new amount from the next sale.");
  }

  async function turn(active: boolean) {
    const r = await call<{ charges: Charge[] }>(API, send("POST", { id: charge.id, active }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.charges, active ? "It is back on, on everything it was on." : "It is off: it rings with nothing until it is switched back on. What it was on is remembered.");
  }

  async function put(body: { itemIds?: string[]; departmentId?: string }, what: string) {
    const r = await call<{ linked: number; skipped: number; charges: Charge[] }>(API, send("PUT", { chargeId: charge.id, ...body }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    const left = r.body.skipped > 0 ? ` ${items(r.body.skipped)} left alone — already a tag-along, or switched off.` : "";
    after(r.body.charges, r.body.linked > 0 ? `${charge.description} now rings with ${what}.${left}` : `Nothing was added.${left}`, r.body.linked === 0);
  }

  async function add(item: Carrier) {
    setQ("");
    setFound(null);
    await put({ itemIds: [item.id] }, item.description);
  }

  async function enter() {
    const code = q.trim();
    if (!/^\d{6,14}$/.test(code)) return;
    const r = await call<{ item: Carrier | null }>(`/api/register/lookup?code=${encodeURIComponent(code)}`);
    if (r.ok && r.body.item) await add(r.body.item);
    else setSaid({ text: "That barcode isn't in the price book.", bad: true });
  }

  async function off(body: { itemIds?: string[]; all?: true }, text: string) {
    const r = await call<{ unlinked: number; charges: Charge[] }>(API, send("DELETE", { chargeId: charge.id, ...body }));
    setSure(false);
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    after(r.body.charges, text);
  }

  const cents = tagCentsOf(price);
  const dirty = tagName(name) !== charge.description || (cents !== null && cents !== charge.unitCents);
  const deptName = departments.find((d) => d.id === dept)?.name ?? "";

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All tag-alongs
        </button>
        <button className="reg-key" onClick={() => void turn(!charge.active)}>
          {charge.active ? "Switch it off" : "Switch it back on"}
        </button>
      </div>

      <section className="reg-repcard reg-acctone">
        <h2>{charge.description}</h2>
        <p className="reg-acctowes owes">{fmt(charge.unitCents)} each</p>
        <p className="reg-fine">
          {charge.active ? (charge.carriers > 0 ? `Rings with ${items(charge.carriers)}.` : "Not on anything yet.") : "Switched off — it rings with nothing."}
          {charge.department ? ` Filed under ${charge.department}.` : ""}
        </p>
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
        <div className="reg-acctpay">
          <label>
            Name
            <input className="reg-text" aria-label="Tag-along name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Amount, each
            <input className="reg-text" aria-label="Tag-along amount" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))} />
          </label>
          {cents === null && <p className="reg-bad">An amount up to {fmt(MAX_TAG_CENTS)}.</p>}
          <button className="reg-key reg-go" disabled={!dirty || cents === null || tagName(name) === ""} onClick={() => void save()}>
            Save
          </button>
        </div>
      </section>

      <section className="reg-repcard">
        <h3>Put it on</h3>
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
              shown
                .filter((i) => i.id !== charge.id)
                .map((i) => (
                  <li key={i.id}>
                    <span className="reg-rwhat">
                      {i.description}
                      <em>{fmt(i.unitCents)}</em>
                    </span>
                    <button className="reg-key" disabled={have.has(i.id)} onClick={() => void add(i)}>
                      {have.has(i.id) ? "On it" : "Add"}
                    </button>
                  </li>
                ))
            )}
          </ul>
        )}
        <div className="reg-tagdept">
          <select className="reg-text" aria-label="A whole department" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Or a whole department…</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button className="reg-key" disabled={!dept} onClick={() => void put({ departmentId: dept }, `everything in ${deptName}`)}>
            Put it on everything in it
          </button>
        </div>
        <p className="reg-fine">A whole department means the items in it today. Something added to the price book later needs adding here too.</p>
      </section>

      {on && (
        <section className="reg-repcard">
          <h3>What rings it</h3>
          {on.length === 0 ? (
            <p className="reg-empty">Nothing yet.</p>
          ) : (
            <ul className="reg-receipts reg-dealfind reg-tagon">
              {on.map((i) => (
                <li key={i.id}>
                  <span className="reg-rwhat">
                    {i.description}
                    <em>{fmt(i.unitCents)}</em>
                  </span>
                  <button className="reg-key" onClick={() => void off({ itemIds: [i.id] }, `${i.description} no longer rings it.`)}>
                    Take off
                  </button>
                </li>
              ))}
            </ul>
          )}
          {more > 0 && <p className="reg-fine">And {items(more)} more, not listed.</p>}
          {on.length > 0 &&
            (sure ? (
              <button className="reg-tab reg-clockadd reg-acctsure" onClick={() => void off({ all: true }, `${charge.description} is off everything.`)}>
                Yes, take it off all {charge.carriers}
              </button>
            ) : (
              <button className="reg-tab reg-clockadd" onClick={() => setSure(true)}>
                Take it off everything
              </button>
            ))}
        </section>
      )}
    </>
  );
}
