"use client";

import { useEffect, useMemo, useState } from "react";
import { newRecordId } from "@/lib/recordId";
import { fmt } from "@/lib/register/cart";
import { LOAD_KINDS, cardCode, cardTail, giftCentsOf, loadProblem, redeemProblem, type GiftKind, type LoadKind } from "@/lib/register/giftcards";

// Gift cards.
//
// For everybody at the till: selling a card, adding money to one, and
// telling a customer what theirs holds. For the owner as well: the list
// of every card, a card's history, taking a wrongly keyed load back, and
// turning a lost card off.
//
// Nothing here decides anything. What a card holds and whether it covers
// what is taken from it are settled on the server; what is shown here is
// so the cashier is not surprised.

export interface Looked {
  found: boolean;
  code: string;
  tail: string;
  balanceCents: number;
  active: boolean;
}
interface Card {
  id: string;
  code: string;
  balanceCents: number;
  active: boolean;
  createdAt: string;
}
interface Line {
  id: string;
  kind: GiftKind;
  cents: number;
  voided: boolean;
  at: string;
  tender: LoadKind | "";
  cashier: string;
  receipt: number | null;
  balanceCents: number;
}

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const look = (code: string) => call<Looked>(`/api/register/giftcards?code=${encodeURIComponent(code)}`);

const PAY_SAYS: Record<LoadKind, string> = { cash: "Cash", card: "Card", check: "Check" };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/** Four at a time, the way it is printed on the card. */
const spaced = (code: string) => code.replace(/(.{4})(?=.)/g, "$1 ");

/* ---------------------------------------------------------
   Paying with a card. Shown inside the till's own dialog, in the middle
   of taking payment: the card is scanned or typed, the till says what is
   on it, and takes as much of what is due as the card can cover.
--------------------------------------------------------- */

export function GiftPick({ dueCents, onPick }: { dueCents: number; onPick: (card: { code: string; tail: string }, cents: number) => void }) {
  const [typed, setTyped] = useState("");
  const [card, setCard] = useState<Looked | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    if (busy) return;
    if (!cardCode(typed)) return setWhy("That isn't a card number. Scan the card, or type the number on it.");
    setBusy(true);
    const r = await look(typed);
    setBusy(false);
    if (!r.ok) return (setCard(null), setWhy(r.why));
    setWhy(null);
    setCard(r.body);
  }

  const use = card ? Math.min(dueCents, card.balanceCents) : 0;
  const no = card ? (card.found ? redeemProblem({ active: card.active, balanceCents: card.balanceCents }, use) : "No money has been put on a card with that number.") : null;
  return (
    <>
      <p className="reg-fine">Scan the gift card, or type the number on it.</p>
      <div className="reg-giftfind">
        <input
          className="reg-text"
          aria-label="Gift card number"
          autoFocus
          autoComplete="off"
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setCard(null), setWhy(null))}
          onKeyDown={(e) => e.key === "Enter" && void check()}
          placeholder="Card number"
        />
        <button className="reg-key" disabled={busy || !typed.trim()} onClick={() => void check()}>
          {busy ? "Checking…" : "Check the card"}
        </button>
      </div>
      {why && <p className="reg-bad">{why}</p>}
      {card && (
        <div className="reg-giftsays">
          {card.found && (
            <p className="reg-giftheld">
              {fmt(card.balanceCents)} <span>on card {card.tail}</span>
            </p>
          )}
          {no ? (
            <p className="reg-bad">{no}</p>
          ) : (
            <>
              <button className="reg-key reg-go reg-wide" onClick={() => onPick({ code: card.code, tail: card.tail }, use)}>
                Take {fmt(use)} from this card
              </button>
              {use < dueCents && <p className="reg-fine">That leaves {fmt(dueCents - use)} to pay another way.</p>}
            </>
          )}
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   The gift cards screen.
--------------------------------------------------------- */

export function GiftCards({ storeName, owner, date, onClose }: { storeName: string; owner: boolean; date: string; onClose: () => void }) {
  const [list, setList] = useState<Card[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);

  // Only the owner has a list at all: it is every number that spends like cash.
  useEffect(() => {
    if (!owner) return;
    let stale = false;
    void (async () => {
      const r = await call<{ cards: Card[] }>("/api/register/giftcards/manage");
      if (!stale && r.ok) setList(r.body.cards);
    })();
    return () => {
      stale = true;
    };
  }, [owner, stamp]);

  const one = list?.find((c) => c.id === open) ?? null;
  const heldAll = useMemo(() => (list ?? []).reduce((t, c) => t + c.balanceCents, 0), [list]);
  const wanted = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const shown = (list ?? []).filter((c) => !wanted || c.code.includes(wanted));

  return (
    <div className="reg reg-rep reg-accts reg-gifts" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Gift cards</span>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {one ? (
          <OneCard key={one.id} card={one} onBack={() => setOpen(null)} onList={setList} />
        ) : (
          <>
            {owner && list && (
              <div className="reg-daybar reg-reptiles">
                <div>
                  <span>Held on gift cards</span>
                  <b>{fmt(heldAll)}</b>
                </div>
                <div>
                  <span>Cards sold</span>
                  <b>{list.length}</b>
                </div>
              </div>
            )}
            <Sell date={date} onLoaded={() => setStamp((n) => n + 1)} />
            {owner && list && list.length > 0 && (
              <section className="reg-repcard">
                <h3>Every card</h3>
                <p className="reg-fine">What is on these cards is money the store has been paid and still owes in goods.</p>
                <input className="reg-text" aria-label="Find a card" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a card — any part of its number" />
                <div className="reg-acctlist">
                  {shown.map((c) => (
                    <button key={c.id} className={`reg-acct${c.active ? "" : " gone"}`} onClick={() => setOpen(c.id)}>
                      <b>{spaced(c.code)}</b>
                      <span>{c.active ? `Sold ${when(c.createdAt)}` : "Turned off"}</span>
                      <em className={c.balanceCents > 0 ? "owes" : ""}>{c.balanceCents > 0 ? `${fmt(c.balanceCents)} on it` : "Empty"}</em>
                    </button>
                  ))}
                  {shown.length === 0 && <p className="reg-empty">No card with that number.</p>}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Selling a card, adding to one, or just saying what one holds: the
   same three steps — the card, the amount, how it was paid.
--------------------------------------------------------- */

const QUICK = [1000, 2500, 5000, 10000];

function Sell({ date, onLoaded }: { date: string; onLoaded: () => void }) {
  const [typed, setTyped] = useState("");
  const [card, setCard] = useState<Looked | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  // One id per load, kept until the server has it: a press sent twice
  // over a bad connection is then one load, not two.
  const [loadId, setLoadId] = useState(() => newRecordId());

  async function check() {
    if (busy) return;
    if (!cardCode(typed)) return setSaid({ text: "That isn't a card number. Scan the card, or type the number on it.", bad: true });
    setBusy(true);
    const r = await look(typed);
    setBusy(false);
    if (!r.ok) return (setCard(null), setSaid({ text: r.why, bad: true }));
    setSaid(null);
    setCard(r.body);
  }

  const cents = giftCentsOf(amount) ?? 0;
  const loadWhy = card && amount.trim() ? loadProblem({ active: card.active, balanceCents: card.balanceCents }, cents) : null;

  async function load(tender: LoadKind) {
    if (busy || !card || !cents || loadWhy) return;
    setBusy(true);
    const r = await call<{ tail: string; loadedCents: number; balanceCents: number }>("/api/register/giftcards", post({ id: loadId, code: card.code, cents, tender, date }));
    setBusy(false);
    if (!r.ok) return setSaid({ text: r.why === "No connection." ? "No connection — the card is NOT loaded yet. Press the button again." : r.why, bad: true });
    setLoadId(newRecordId());
    setAmount("");
    setTyped("");
    setCard(null);
    setSaid({ text: `${fmt(r.body.loadedCents)} ${PAY_SAYS[tender].toLowerCase()} put on card ${r.body.tail}. It holds ${fmt(r.body.balanceCents)} now.`, bad: false });
    onLoaded();
  }

  return (
    <section className="reg-repcard reg-acctone reg-giftsell">
      <h3>Sell a card, add money, or check one</h3>
      <div className="reg-giftfind">
        <input
          className="reg-text"
          aria-label="Gift card number"
          autoComplete="off"
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setCard(null))}
          onKeyDown={(e) => e.key === "Enter" && void check()}
          placeholder="Scan the card, or type its number"
        />
        <button className="reg-key" disabled={busy || !typed.trim()} onClick={() => void check()}>
          {busy && !card ? "Checking…" : "Look up"}
        </button>
      </div>
      {card && (
        <>
          <p className="reg-giftheld">
            {card.found ? fmt(card.balanceCents) : "New card"} <span>{card.found ? `on card ${card.tail}` : `— nothing on ${card.tail} yet`}</span>
          </p>
          {!card.active ? (
            <p className="reg-bad">This card has been turned off. Nothing can go on it or come off it.</p>
          ) : (
            <div className="reg-acctpay">
              <label>
                <span>{card.found ? "Add to the card" : "Put on the card"}</span>
                <input className="reg-text" aria-label="Amount for the card" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" />
              </label>
              <div className="reg-giftquick">
                {QUICK.map((c) => (
                  <button key={c} className="reg-key" onClick={() => setAmount((c / 100).toFixed(2))}>
                    {fmt(c)}
                  </button>
                ))}
              </div>
              <p className="reg-fine">Take the money first. How was it paid?</p>
              <div className="reg-acctways">
                {LOAD_KINDS.map((k) => (
                  <button key={k} className={`reg-key${k === "cash" ? " reg-go" : " reg-tender"}`} disabled={busy || !cents || Boolean(loadWhy)} onClick={() => void load(k)}>
                    {PAY_SAYS[k]}
                  </button>
                ))}
              </div>
              {loadWhy && <p className="reg-bad">{loadWhy}</p>}
            </div>
          )}
        </>
      )}
      {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
    </section>
  );
}

/* ---------------------------------------------------------
   One card, for the owner: what it holds, everything that happened to
   it, and the two corrections.
--------------------------------------------------------- */

function OneCard({ card, onBack, onList }: { card: Card; onBack: () => void; onList: (c: Card[]) => void }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [more, setMore] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [stamp, setStamp] = useState(0);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ lines: Line[]; more: boolean }>(`/api/register/giftcards/manage?id=${encodeURIComponent(card.id)}`);
      if (stale || !r.ok) return;
      setLines(r.body.lines);
      setMore(r.body.more);
    })();
    return () => {
      stale = true;
    };
  }, [card.id, stamp]);

  async function takeBack(id: string) {
    const r = await call<{ cards: Card[] }>(`/api/register/giftcards/manage?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setSure(null);
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    onList(r.body.cards);
    setSaid({ text: "That was taken back off the card. It stays in the history, crossed out. Give the customer their money back.", bad: false });
    setStamp((n) => n + 1);
  }

  async function turn(active: boolean) {
    const r = await call<{ cards: Card[] }>("/api/register/giftcards/manage", post({ id: card.id, active }));
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    onList(r.body.cards);
    setSaid({ text: active ? "The card is back on." : "The card is off. Nobody can spend it or add to it until it is turned back on.", bad: false });
  }

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All cards
        </button>
        <button className="reg-key" onClick={() => void turn(!card.active)}>
          {card.active ? "Turn this card off — lost or stolen" : "Turn this card back on"}
        </button>
      </div>
      <section className="reg-repcard reg-acctone">
        <h2>{spaced(card.code)}</h2>
        <p className={`reg-acctowes${card.balanceCents > 0 ? " owes" : ""}`}>{card.balanceCents > 0 ? `${fmt(card.balanceCents)} on it` : "Empty"}</p>
        <p className="reg-fine">{card.active ? `Card ${cardTail(card.code)}, first sold ${when(card.createdAt)}.` : "Turned off — what is on it stays on it, but it cannot be spent."}</p>
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
      </section>
      {lines && (
        <section className="reg-repcard">
          <h3>History</h3>
          <div className="reg-repscroll">
            <table className="reg-table reg-reptable reg-accttable">
              <thead>
                <tr>
                  <th>When</th>
                  <th>What</th>
                  <th>Amount</th>
                  <th>On the card after</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={l.voided ? "gone" : ""}>
                    <td>{when(l.at)}</td>
                    <td>
                      {l.kind === "LOAD" ? `Money put on — ${l.tender ? PAY_SAYS[l.tender].toLowerCase() : ""}` : `Spent${l.receipt ? ` — receipt ${l.receipt}` : ""}`}
                      {l.voided ? (l.kind === "LOAD" ? " (taken back)" : " (sale voided)") : ""}
                      {l.cashier ? <small> · {l.cashier}</small> : null}
                    </td>
                    <td>{l.kind === "LOAD" ? fmt(l.cents) : `-${fmt(l.cents)}`}</td>
                    <td>{fmt(l.balanceCents)}</td>
                    <td>
                      {l.kind === "LOAD" && !l.voided && (sure === l.id ? (
                        <button className="reg-tab reg-clockadd reg-acctsure" onClick={() => void takeBack(l.id)}>
                          Yes, take it back
                        </button>
                      ) : (
                        <button className="reg-tab reg-clockadd" onClick={() => setSure(l.id)}>
                          Take back
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && <p className="reg-fine">Older entries are not shown. What the card holds still counts all of them.</p>}
        </section>
      )}
    </>
  );
}
