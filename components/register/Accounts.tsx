"use client";

import { useEffect, useMemo, useState } from "react";
import { newRecordId } from "@/lib/recordId";
import { fmt } from "@/lib/register/cart";
import { PAY_KINDS, availableCents, chargeProblem, limitCentsOf, paymentProblem, type EntryKind, type PayKind } from "@/lib/register/accounts";

// House accounts.
//
// For everybody at the till: who has an account, what they owe, and
// taking a payment on it. For the owner as well: opening an account,
// its limit, its statement, and taking a wrongly keyed payment back.
//
// Nothing here decides anything. What somebody owes, whether a charge
// fits under their limit and who may change an account are all settled
// on the server; what is shown here is so the cashier is not surprised.

export interface Account {
  id: string;
  name: string;
  phone: string;
  /** 0 is no limit. */
  limitCents: number;
  owedCents: number;
  active: boolean;
}
interface Line {
  id: string;
  kind: EntryKind;
  cents: number;
  voided: boolean;
  at: string;
  tender: PayKind | "";
  cashier: string;
  receipt: number | null;
  owedCents: number;
}

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const PAY_SAYS: Record<PayKind, string> = { cash: "Cash", card: "Card", check: "Check" };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const roomSays = (a: Account) => {
  const room = availableCents(a.limitCents, a.owedCents);
  return room === null ? "No limit" : `${fmt(room)} left of ${fmt(a.limitCents)}`;
};
/** Below nothing happens when a sale is voided after it was paid for: the store owes them. */
const owesSays = (cents: number) => (cents > 0 ? `Owes ${fmt(cents)}` : cents < 0 ? `Has ${fmt(-cents)} credit` : "Owes nothing");
const matches = (a: Account, q: string) => !q.trim() || `${a.name} ${a.phone}`.toLowerCase().includes(q.trim().toLowerCase());

/* ---------------------------------------------------------
   Picking whose account a sale goes on. Shown inside the till's own
   dialog, in the middle of taking payment.
--------------------------------------------------------- */

export function AccountPick({ chargeCents, onPick }: { chargeCents: number; onPick: (a: Account) => void }) {
  const [list, setList] = useState<Account[] | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ accounts: Account[] }>("/api/register/accounts");
      if (stale) return;
      if (r.ok) setList(r.body.accounts);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  if (!list) return why ? <p className="reg-bad">{why}</p> : <p className="reg-fine">Opening the accounts…</p>;
  if (list.length === 0) return <p className="reg-empty">No customer has an account yet. The owner opens one under Accounts.</p>;
  const shown = list.filter((a) => matches(a, q));
  return (
    <>
      <p className="reg-fine">{fmt(chargeCents)} goes on the account you pick. They pay it later.</p>
      <input className="reg-text" aria-label="Find a customer" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or phone" />
      <div className="reg-acctlist">
        {shown.map((a) => {
          const no = chargeProblem({ name: a.name, active: a.active, limitCents: a.limitCents, owedCents: a.owedCents }, chargeCents);
          return (
            <button key={a.id} className="reg-acct" disabled={Boolean(no)} onClick={() => onPick(a)}>
              <b>{a.name}</b>
              <span>{no ?? `${owesSays(a.owedCents)} · ${roomSays(a)}`}</span>
            </button>
          );
        })}
        {shown.length === 0 && <p className="reg-empty">Nobody by that name.</p>}
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   The accounts screen.
--------------------------------------------------------- */

export function Accounts({ storeName, owner, date, onClose }: { storeName: string; owner: boolean; date: string; onClose: () => void }) {
  const [list, setList] = useState<Account[] | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  // The owner's list has the closed accounts too: closed can still owe.
  const listUrl = owner ? "/api/register/accounts/manage" : "/api/register/accounts";
  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ accounts: Account[] }>(listUrl);
      if (stale) return;
      if (r.ok) setList(r.body.accounts);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, [listUrl]);

  const one = list?.find((a) => a.id === open) ?? null;
  const owedAll = useMemo(() => (list ?? []).reduce((t, a) => t + a.owedCents, 0), [list]);
  const shown = (list ?? []).filter((a) => matches(a, q));

  return (
    <div className="reg reg-rep reg-accts" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Accounts</span>
        {one && (
          <button className="reg-link" onClick={() => window.print()}>
            Print
          </button>
        )}
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {!list ? (
          why ? (
            <p className="reg-bad">{why}</p>
          ) : (
            <p className="reg-fine">Opening the accounts…</p>
          )
        ) : draft ? (
          <AccountForm draft={draft} onCancel={() => setDraft(null)} onSaved={(accounts, id) => (setList(accounts), setDraft(null), setOpen(id))} />
        ) : one ? (
          <One
            key={one.id}
            account={one}
            owner={owner}
            date={date}
            onBack={() => setOpen(null)}
            onList={setList}
            onChange={() => setDraft({ id: one.id, name: one.name, phone: one.phone, limit: one.limitCents ? (one.limitCents / 100).toFixed(2) : "", active: one.active })}
          />
        ) : (
          <>
            <div className="reg-daybar reg-reptiles">
              <div>
                <span>Owed to the store</span>
                <b>{fmt(owedAll)}</b>
              </div>
              <div>
                <span>Accounts</span>
                <b>{list.filter((a) => a.active).length}</b>
              </div>
            </div>
            {owner && (
              <button className="reg-key reg-go reg-newdeal" onClick={() => setDraft({ id: null, name: "", phone: "", limit: "", active: true })}>
                Open an account
              </button>
            )}
            {list.length === 0 ? (
              <p className="reg-empty">
                No customer has an account yet. {owner ? "Open one for each customer you let buy now and pay later." : "The owner opens one for each customer who may buy now and pay later."}
              </p>
            ) : (
              <>
                <input className="reg-text" aria-label="Find a customer" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer — name or phone" />
                <div className="reg-acctlist">
                  {shown.map((a) => (
                    <button key={a.id} className={`reg-acct${a.active ? "" : " gone"}`} onClick={() => setOpen(a.id)}>
                      <b>{a.name}</b>
                      <span>
                        {a.active ? roomSays(a) : "Closed"}
                        {a.phone ? ` · ${a.phone}` : ""}
                      </span>
                      <em className={a.owedCents > 0 ? "owes" : ""}>{owesSays(a.owedCents)}</em>
                    </button>
                  ))}
                  {shown.length === 0 && <p className="reg-empty">Nobody by that name.</p>}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   One account: take a payment; for the owner, the statement.
--------------------------------------------------------- */

function One({ account, owner, date, onBack, onList, onChange }: { account: Account; owner: boolean; date: string; onBack: () => void; onList: (a: Account[]) => void; onChange: () => void }) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  // One id per payment, kept until the server has it: a press sent twice
  // over a bad connection is then one payment, not two.
  const [payId, setPayId] = useState(() => newRecordId());
  const [lines, setLines] = useState<Line[] | null>(null);
  const [more, setMore] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);

  useEffect(() => {
    if (!owner) return;
    let stale = false;
    void (async () => {
      const r = await call<{ lines: Line[]; more: boolean }>(`/api/register/accounts/manage?id=${encodeURIComponent(account.id)}`);
      if (stale || !r.ok) return;
      setLines(r.body.lines);
      setMore(r.body.more);
    })();
    return () => {
      stale = true;
    };
  }, [owner, account.id, stamp]);

  const cents = limitCentsOf(amount) ?? 0;
  const payWhy = amount.trim() ? paymentProblem(account.owedCents, cents) : null;

  async function pay(tender: PayKind) {
    if (busy || !cents || payWhy) return;
    setBusy(true);
    const r = await call<{ name: string; paidCents: number; owedCents: number; accounts: Account[] }>("/api/register/accounts", post({ id: payId, accountId: account.id, cents, tender, date }));
    setBusy(false);
    if (!r.ok) return setSaid({ text: r.why === "No connection." ? "No connection — the payment is NOT saved yet. Press the button again." : r.why, bad: true });
    setPayId(newRecordId());
    setAmount("");
    setSaid({ text: `${fmt(r.body.paidCents)} ${PAY_SAYS[tender].toLowerCase()} taken from ${r.body.name}. ${r.body.owedCents > 0 ? `They still owe ${fmt(r.body.owedCents)}.` : "They owe nothing now."}`, bad: false });
    // The till's list leaves closed accounts out; keep this one on screen.
    onList(r.body.accounts.some((a) => a.id === account.id) ? r.body.accounts : [...r.body.accounts, { ...account, owedCents: r.body.owedCents }]);
    setStamp((n) => n + 1);
  }

  async function takeBack(id: string) {
    const r = await call<{ accounts: Account[] }>(`/api/register/accounts/manage?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setSure(null);
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    onList(r.body.accounts);
    setSaid({ text: "That payment was taken back. It stays on the statement, crossed out.", bad: false });
    setStamp((n) => n + 1);
  }

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All accounts
        </button>
        {owner && (
          <button className="reg-key" onClick={onChange}>
            Change this account
          </button>
        )}
      </div>
      <section className="reg-repcard reg-acctone">
        <h2>{account.name}</h2>
        <p className={`reg-acctowes${account.owedCents > 0 ? " owes" : ""}`}>{owesSays(account.owedCents)}</p>
        <p className="reg-fine">
          {account.active ? roomSays(account) : "Closed — nothing more can go on it, but it can still be paid off."}
          {account.phone ? ` · ${account.phone}` : ""}
        </p>
        {account.owedCents > 0 && (
          <div className="reg-acctpay">
            <label>
              <span>They are paying</span>
              <input className="reg-text" aria-label="Payment amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" />
            </label>
            <button className="reg-key" onClick={() => setAmount((account.owedCents / 100).toFixed(2))}>
              All of it — {fmt(account.owedCents)}
            </button>
            <div className="reg-acctways">
              {PAY_KINDS.map((k) => (
                <button key={k} className={`reg-key${k === "cash" ? " reg-go" : " reg-tender"}`} disabled={busy || !cents || Boolean(payWhy)} onClick={() => void pay(k)}>
                  {PAY_SAYS[k]}
                </button>
              ))}
            </div>
            {payWhy && <p className="reg-bad">{payWhy}</p>}
          </div>
        )}
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
      </section>

      {owner && lines && (
        <section className="reg-repcard">
          <h3>Statement</h3>
          {lines.length === 0 ? (
            <p className="reg-empty">Nothing has gone on this account yet. At the till, ring the sale and press On account.</p>
          ) : (
            <div className="reg-repscroll">
              <table className="reg-table reg-reptable reg-accttable">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What</th>
                    <th>Amount</th>
                    <th>Owed after</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className={l.voided ? "gone" : ""}>
                      <td>{when(l.at)}</td>
                      <td>
                        {l.kind === "CHARGE" ? `Sale${l.receipt ? ` — receipt ${l.receipt}` : ""}` : `Payment — ${l.tender ? PAY_SAYS[l.tender].toLowerCase() : ""}`}
                        {l.voided ? (l.kind === "CHARGE" ? " (sale voided)" : " (taken back)") : ""}
                        {l.cashier ? <small> · {l.cashier}</small> : null}
                      </td>
                      <td>{l.kind === "CHARGE" ? fmt(l.cents) : `-${fmt(l.cents)}`}</td>
                      <td>{fmt(l.owedCents)}</td>
                      <td>
                        {l.kind === "PAYMENT" && !l.voided && (sure === l.id ? (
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
          )}
          {more && <p className="reg-fine">Older entries are not shown. What is owed still counts all of them.</p>}
        </section>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Opening or changing an account. The owner's.
--------------------------------------------------------- */

interface Draft {
  id: string | null;
  name: string;
  phone: string;
  limit: string;
  active: boolean;
}

function AccountForm({ draft: first, onCancel, onSaved }: { draft: Draft; onCancel: () => void; onSaved: (accounts: Account[], id: string) => void }) {
  const [draft, setDraft] = useState(first);
  const [why, setWhy] = useState<string | null>(null);
  const limitWhy = limitCentsOf(draft.limit) === null ? "That limit isn't an amount." : null;

  async function save() {
    if (!draft.name.trim() || limitWhy) return;
    const r = await call<{ id: string; accounts: Account[] }>("/api/register/accounts/manage", post(draft));
    if (!r.ok) return setWhy(r.why);
    onSaved(r.body.accounts, r.body.id);
  }

  return (
    <section className="reg-repcard reg-clockform">
      <h3>{draft.id ? "Change an account" : "Open an account"}</h3>
      <div className="reg-jfind">
        <label>
          <span>Customer</span>
          <input className="reg-text" aria-label="Customer" autoFocus maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name, or the business" />
        </label>
        <label>
          <span>Phone (optional)</span>
          <input className="reg-text" aria-label="Phone" inputMode="tel" maxLength={30} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        </label>
        <label>
          <span>The most they may owe</span>
          <input className="reg-text" aria-label="Limit" inputMode="decimal" value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="Leave empty for no limit" />
        </label>
      </div>
      {draft.id && (
        <label className="reg-clockworks">
          <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
          <span>{draft.active ? "Open — sales can go on it" : "Closed — nothing more can go on it. What they owe stays, and can still be paid."}</span>
        </label>
      )}
      {(why || limitWhy) && <p className="reg-bad">{why ?? limitWhy}</p>}
      <div className="reg-cardacts">
        <button className="reg-key" onClick={onCancel}>
          Cancel
        </button>
        <button className="reg-key reg-go" disabled={!draft.name.trim() || Boolean(limitWhy)} onClick={() => void save()}>
          {draft.id ? "Save" : "Open the account"}
        </button>
      </div>
    </section>
  );
}
