"use client";

import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/register/cart";
import { MAX_STOCK_ITEMS, OUT_REASONS, countGap, daysLeft, entryText, isLow, lowAtOf, qtyOf, qtyText, stockValueText, type StockEntry, type StockRow } from "@/lib/register/stock";

// Stock on hand: how many of an item the store has.
//
// Opened from the register by an owner. An item is counted once — "there
// are 24 on the shelf" — and from then on the number looks after itself:
// every one the register sells comes off, a return goes back, a delivery
// put away here is added and anything written off here is taken away.
// Counting it again is how a shortage shows: the screen says what the
// books expected beside what was found.
//
// Everything this screen can do is checked again on the server
// (/api/register/stock asks for the owner on every verb).

interface Found {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
}

const API = "/api/register/stock";

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const digits = (raw: string) => raw.replace(/[^\d.]/g, "").slice(0, 9);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dayTime = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** One line under an item's name: what is there, and how long it will last. */
function about(r: StockRow): string {
  const left = daysLeft(r.have, r.soldWeek);
  return [
    r.have < 0 ? `${qtyText(r.have)} — count it again` : `${qtyText(r.have)} on the shelf`,
    r.lowAt !== null ? `low at ${qtyText(r.lowAt)}` : "",
    r.soldWeek > 0 ? `sold ${qtyText(r.soldWeek)} this week` : "",
    left !== null ? `about ${left} day${left === 1 ? "" : "s"} left` : "",
    `counted ${day(r.countedAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function Stock({ storeName, onClose }: { storeName: string; onClose: () => void }) {
  const [list, setList] = useState<StockRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const [only, setOnly] = useState<"all" | "low">("all");
  const [find, setFind] = useState("");

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ stock: StockRow[] }>(API);
      if (stale) return;
      if (r.ok) setList(r.body.stock);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  const one = list?.find((r) => r.itemId === open) ?? null;
  const low = useMemo(() => (list ?? []).filter((r) => isLow(r.have, r.lowAt)), [list]);
  const shown = useMemo(() => {
    const term = find.trim().toLowerCase();
    return (only === "low" ? low : list ?? []).filter((r) => !term || r.description.toLowerCase().includes(term) || r.upc.startsWith(term));
  }, [list, low, only, find]);

  return (
    <div className="reg reg-rep reg-accts reg-tags reg-levels reg-stock" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Stock</span>
        {list && list.length > 0 && !one && (
          <button className="reg-link" onClick={() => window.print()}>
            Print a count sheet
          </button>
        )}
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {why && <p className="reg-bad">{why}</p>}
        {one ? (
          <OneItem key={one.itemId} row={one} onBack={() => setOpen(null)} onList={setList} />
        ) : (
          <>
            {list && list.length < MAX_STOCK_ITEMS && (
              <StartCounting
                kept={list}
                onOpen={setOpen}
                onCounted={(id, next) => {
                  setList(next);
                  setOpen(id);
                }}
              />
            )}
            {list && (
              <section className="reg-repcard reg-stocklist">
                <h3>What you keep count of</h3>
                {list.length === 0 ? (
                  <p className="reg-empty">Nothing yet. Find an item above and say how many are on the shelf; the register takes it from there.</p>
                ) : (
                  <>
                    <p className="reg-fine reg-stocksum">
                      {[`${list.length} item${list.length === 1 ? "" : "s"}`, low.length === 0 ? "none running low" : `${low.length} running low`, stockValueText(list, fmt)].filter(Boolean).join(" · ")}
                    </p>
                    <div className="reg-repranges reg-stockonly">
                      <button className={`reg-tab${only === "all" ? " on" : ""}`} onClick={() => setOnly("all")}>
                        Everything
                      </button>
                      <button className={`reg-tab${only === "low" ? " on" : ""}`} onClick={() => setOnly("low")}>
                        Running low{low.length > 0 ? ` (${low.length})` : ""}
                      </button>
                    </div>
                    <input className="reg-text reg-stockfind" aria-label="Find in your stock" placeholder="Find in this list" value={find} onChange={(e) => setFind(e.target.value)} />
                    {shown.length === 0 ? (
                      <p className="reg-empty">{only === "low" && !find.trim() ? "Nothing is running low." : "Nothing here by that name."}</p>
                    ) : (
                      <div className="reg-acctlist">
                        {shown.map((r) => (
                          <button key={r.itemId} className={`reg-acct${isLow(r.have, r.lowAt) ? " low" : ""}${r.have < 0 ? " neg" : ""}`} onClick={() => setOpen(r.itemId)}>
                            <b>
                              {r.description}
                              {isLow(r.have, r.lowAt) && <i className="reg-lowtag">Low</i>}
                            </b>
                            <span>{about(r)}</span>
                            {/* Only on paper: somewhere to write what was found. */}
                            <span className="reg-countbox" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {list.length >= MAX_STOCK_ITEMS && <p className="reg-fine">A store keeps count of up to {MAX_STOCK_ITEMS} items.</p>}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Starting on an item: find it, and say how many there are.
--------------------------------------------------------- */

function StartCounting({ kept, onOpen, onCounted }: { kept: StockRow[]; onOpen: (id: string) => void; onCounted: (id: string, list: StockRow[]) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [pick, setPick] = useState<Found | null>(null);
  const [qty, setQty] = useState("");
  const [lowAt, setLowAt] = useState("");
  const [why, setWhy] = useState("");
  const have = useMemo(() => new Set(kept.map((r) => r.itemId)), [kept]);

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

  function choose(item: Found) {
    setQ("");
    setFound(null);
    setWhy("");
    // One it already counts is opened, not started a second time.
    if (have.has(item.id)) return onOpen(item.id);
    setPick(item);
    setQty("");
    setLowAt("");
  }

  async function enter() {
    const code = q.trim();
    if (!/^\d{6,14}$/.test(code)) return;
    const r = await call<{ item: Found | null }>(`/api/register/lookup?code=${encodeURIComponent(code)}`);
    if (r.ok && r.body.item) choose(r.body.item);
    else setWhy("That barcode isn't in the price book.");
  }

  async function start() {
    if (!pick) return;
    const r = await call<{ stock: StockRow[] }>(API, send("POST", { itemId: pick.id, qty, lowAt }));
    if (!r.ok) return setWhy(r.why);
    setPick(null);
    onCounted(pick.id, r.body.stock);
  }

  const n = qtyOf(qty);
  const low = lowAtOf(lowAt);

  return (
    <section className="reg-repcard reg-stocknew">
      <h3>Keep count of an item</h3>
      <p className="reg-fine">Say how many are on the shelf now. From then on every one the register sells comes off the number by itself.</p>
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
      {why && <p className="reg-bad">{why}</p>}
      {shown && (
        <ul className="reg-receipts reg-dealfind">
          {shown.length === 0 ? (
            <li className="reg-empty">Nothing in the price book by that name.</li>
          ) : (
            shown.map((i) => (
              <li key={i.id}>
                <span className="reg-rwhat">
                  {i.description}
                  <em>{have.has(i.id) ? "Already counted" : fmt(i.unitCents)}</em>
                </span>
                <button className="reg-key" onClick={() => choose(i)}>
                  {have.has(i.id) ? "Open" : "Count it"}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {pick && (
        <div className="reg-levelset">
          <p>
            <b>{pick.description}</b>
          </p>
          <label>
            On the shelf now
            <input className="reg-text" autoFocus aria-label="How many are on the shelf" inputMode="decimal" value={qty} placeholder="0" onChange={(e) => setQty(digits(e.target.value))} />
          </label>
          <label>
            Running low at (leave blank for never)
            <input className="reg-text" aria-label="Running low at" inputMode="decimal" value={lowAt} placeholder="6" onChange={(e) => setLowAt(digits(e.target.value))} />
          </label>
          <div className="reg-cardacts">
            <button className="reg-key reg-go" disabled={n === null || !low.ok} onClick={() => void start()}>
              {n === null ? "Start counting it" : `Start at ${qtyText(n)}`}
            </button>
            <button className="reg-key" onClick={() => setPick(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------
   One item: how many there are, and the four things that change it.
--------------------------------------------------------- */

type Doing = null | "count" | "in" | "out" | "low";

function OneItem({ row, onBack, onList }: { row: StockRow; onBack: () => void; onList: (list: StockRow[]) => void }) {
  const [doing, setDoing] = useState<Doing>(null);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<string>(OUT_REASONS[0]);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [past, setPast] = useState<StockEntry[] | null>(null);
  const [stamp, setStamp] = useState(0);
  const [sure, setSure] = useState(false);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ entries: StockEntry[] }>(`${API}?id=${encodeURIComponent(row.itemId)}`);
      if (!stale && r.ok) setPast(r.body.entries);
    })();
    return () => {
      stale = true;
    };
  }, [row.itemId, stamp]);

  const begin = (what: Doing) => {
    setDoing(what);
    setSaid(null);
    setSure(false);
    setQty(what === "low" && row.lowAt !== null ? qtyText(row.lowAt) : "");
  };
  const after = (list: StockRow[], text: string) => {
    onList(list);
    setSaid({ text, bad: false });
    setDoing(null);
    setQty("");
    setStamp((n) => n + 1);
  };

  async function go() {
    if (doing === "count") {
      const r = await call<{ stock: StockRow[]; was: number | null }>(API, send("POST", { itemId: row.itemId, qty }));
      if (!r.ok) return setSaid({ text: r.why, bad: true });
      const found = qtyOf(qty) ?? 0;
      const gap = r.body.was === null ? 0 : countGap(found, r.body.was);
      after(r.body.stock, gap === 0 ? `Counted ${qtyText(found)}, as the books said.` : gap < 0 ? `Counted ${qtyText(found)}. The books said ${qtyText(r.body.was ?? 0)}: ${qtyText(-gap)} short.` : `Counted ${qtyText(found)}. The books said ${qtyText(r.body.was ?? 0)}: ${qtyText(gap)} more than expected.`);
    } else if (doing === "in" || doing === "out") {
      const r = await call<{ stock: StockRow[] }>(API, send("PUT", { itemId: row.itemId, move: doing, qty, reason }));
      if (!r.ok) return setSaid({ text: r.why, bad: true });
      after(r.body.stock, doing === "in" ? `${qtyText(qtyOf(qty) ?? 0)} added.` : `${qtyText(qtyOf(qty) ?? 0)} taken off.`);
    } else if (doing === "low") {
      const r = await call<{ stock: StockRow[] }>(API, send("PUT", { itemId: row.itemId, lowAt: qty }));
      if (!r.ok) return setSaid({ text: r.why, bad: true });
      after(r.body.stock, qty.trim() === "" ? "It will not be flagged as low." : `It is flagged at ${qtyText(qtyOf(qty) ?? 0)} or fewer.`);
    }
  }

  async function stop() {
    const r = await call<{ stock: StockRow[] }>(API, send("DELETE", { itemId: row.itemId }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    onList(r.body.stock);
    onBack();
  }

  const low = isLow(row.have, row.lowAt);
  const left = daysLeft(row.have, row.soldWeek);
  const okQty = doing === "low" ? lowAtOf(qty).ok : qtyOf(qty, doing === "in" || doing === "out") !== null;
  const title = { count: "How many are on the shelf now?", in: "How many came in?", out: "How many to take off?", low: "Running low at how many? Leave blank for never." };
  const label = { count: "Set the count", in: "Add them", out: "Take them off", low: "Save" };

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All stock
        </button>
      </div>

      <section className="reg-repcard reg-acctone reg-stockone">
        <h2>{row.description}</h2>
        <p className={`reg-stocknum${low ? " low" : ""}${row.have < 0 ? " neg" : ""}`}>
          <strong>{qtyText(row.have)}</strong> on the shelf{low ? " · running low" : ""}
        </p>
        <p className="reg-fine">
          {row.have < 0 ? "More has been rung than the last count said was there. Count it again. " : ""}
          Counted {qtyText(row.counted)} on {day(row.countedAt)}. {row.soldWeek > 0 ? `Sold ${qtyText(row.soldWeek)} in the last week${left !== null ? `, so about ${left} day${left === 1 ? "" : "s"} left` : ""}.` : "None sold in the last week."}{" "}
          {row.lowAt !== null ? `Flagged at ${qtyText(row.lowAt)} or fewer.` : "Never flagged as low."}
        </p>
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
        <div className="reg-cardacts reg-stockacts">
          <button className={`reg-key${doing === "in" ? " on" : ""}`} onClick={() => begin("in")}>
            A delivery came in
          </button>
          <button className={`reg-key${doing === "count" ? " on" : ""}`} onClick={() => begin("count")}>
            Count it
          </button>
          <button className={`reg-key${doing === "out" ? " on" : ""}`} onClick={() => begin("out")}>
            Take some off
          </button>
          <button className={`reg-key${doing === "low" ? " on" : ""}`} onClick={() => begin("low")}>
            Low at…
          </button>
        </div>
        {doing && (
          <div className="reg-levelset">
            <label>
              {title[doing]}
              <input
                className="reg-text"
                autoFocus
                aria-label={title[doing]}
                inputMode="decimal"
                value={qty}
                placeholder="0"
                onChange={(e) => setQty(digits(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && okQty) void go();
                }}
              />
            </label>
            {doing === "out" && (
              <label>
                Why
                <select className="reg-text" aria-label="Why it is being taken off" value={reason} onChange={(e) => setReason(e.target.value)}>
                  {OUT_REASONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            )}
            {doing === "count" && <p className="reg-fine">The books say {qtyText(row.have)}. If you find a different number, the difference is kept so you can see it later.</p>}
            <div className="reg-cardacts">
              <button className="reg-key reg-go" disabled={!okQty} onClick={() => void go()}>
                {label[doing]}
              </button>
              <button className="reg-key" onClick={() => setDoing(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {past && (
        <section className="reg-repcard">
          <h3>What has happened to it</h3>
          <p className="reg-fine">Sales are not listed here: they come off by themselves. These are the counts, deliveries and write-offs.</p>
          {past.length === 0 ? (
            <p className="reg-empty">Nothing yet.</p>
          ) : (
            <ul className="reg-receipts reg-stockpast">
              {past.map((e, i) => (
                <li key={`${e.at}-${i}`}>
                  <span className="reg-rwhat">
                    {entryText(e)}
                    <em>
                      {dayTime(e.at)}
                      {e.by ? ` · ${e.by}` : ""}
                    </em>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="reg-cardacts reg-stockstop">
        {sure ? (
          <>
            <button className="reg-key reg-warn" onClick={() => void stop()}>
              Yes, stop counting it
            </button>
            <button className="reg-key" onClick={() => setSure(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button className="reg-key" onClick={() => setSure(true)}>
            Stop keeping count of it
          </button>
        )}
      </div>
    </>
  );
}
