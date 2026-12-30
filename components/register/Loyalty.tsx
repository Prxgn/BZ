"use client";

import { useEffect, useState } from "react";
import { newRecordId } from "@/lib/recordId";
import { fmt } from "@/lib/register/cart";
import { MAX_BACK_PERCENT, adjustProblem, backPer100, phoneOf, phoneShown, planOf, planWords, pointsFor, rewardsIn, usableCents, type Plan, type PointsKind } from "@/lib/register/loyalty";

// Loyalty: points for regular customers.
//
// At the till, for everybody: finding a customer by their phone number,
// signing one up, and paying part of a sale with their rewards. For the
// owner: the plan, everybody who has joined, a customer's history, and
// adding or taking points by hand.
//
// Nothing here decides anything. What a customer holds, what a sale
// earns and whether points can pay for it are settled on the server;
// what is shown here is so nobody at the counter is surprised.

/** The customer on a sale, as the till was last told. */
export interface OnSale {
  phone: string;
  tail: string;
  name: string;
  points: number;
  active: boolean;
}
interface Looked extends OnSale {
  found: boolean;
  plan: Plan;
}
interface Member {
  id: string;
  phone: string;
  name: string;
  points: number;
  active: boolean;
  createdAt: string;
}
interface Program {
  plan: Plan;
  saved: boolean;
  members: Member[];
  total: number;
  matched: number;
  outstanding: number;
  outstandingCents: number;
}
interface Line {
  id: string;
  kind: PointsKind;
  points: number;
  voided: boolean;
  at: string;
  note: string;
  cashier: string;
  receipt: number | null;
  balance: number;
}

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const pts = (n: number) => `${n.toLocaleString("en-US")} point${n === 1 ? "" : "s"}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** What a customer's points are good for right now, in a few words. */
export function worth(plan: Plan, points: number): string {
  const n = rewardsIn(plan, points);
  if (n > 0) return `${fmt(n * plan.rewardCents)} in rewards to use`;
  return `${pts(Math.max(0, plan.rewardPoints - Math.max(0, points)))} to go until ${fmt(plan.rewardCents)} off`;
}

/* ---------------------------------------------------------
   The customer on this sale. Shown inside the till's own dialog: the
   phone number is typed, the till says who it is and what they hold, or
   offers to sign them up on the spot.
--------------------------------------------------------- */

export function MemberPick({ current, onPick, onRemove }: { current: OnSale | null; onPick: (m: OnSale, plan: Plan) => void; onRemove: () => void }) {
  const [typed, setTyped] = useState("");
  const [name, setName] = useState("");
  const [seen, setSeen] = useState<Looked | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    if (busy) return;
    if (!phoneOf(typed)) return setWhy("That isn't a phone number. Ten digits, area code first.");
    setBusy(true);
    const r = await call<Looked>(`/api/register/loyalty?phone=${encodeURIComponent(typed)}`);
    setBusy(false);
    if (!r.ok) return (setSeen(null), setWhy(r.why));
    setWhy(null);
    setSeen(r.body);
  }

  async function signUp() {
    if (busy || !seen) return;
    setBusy(true);
    const r = await call<Looked>("/api/register/loyalty", post({ phone: seen.phone, name }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    onPick(r.body, r.body.plan);
  }

  return (
    <>
      {current && (
        <div className="reg-giftsays reg-loyon">
          <p className="reg-fine">
            On this sale: <b>{current.name || phoneShown(current.phone)}</b> · {pts(current.points)}
          </p>
          <button className="reg-key" onClick={onRemove}>
            Take them off this sale
          </button>
        </div>
      )}
      <p className="reg-fine">The customer&apos;s phone number, area code first.</p>
      <div className="reg-giftfind">
        <input
          className="reg-text"
          aria-label="Customer phone number"
          autoFocus
          autoComplete="off"
          inputMode="tel"
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setSeen(null), setWhy(null))}
          onKeyDown={(e) => e.key === "Enter" && void check()}
          placeholder="Phone number"
        />
        <button className="reg-key" disabled={busy || !typed.trim()} onClick={() => void check()}>
          {busy && !seen ? "Looking…" : "Look up"}
        </button>
      </div>
      {why && <p className="reg-bad">{why}</p>}
      {seen && seen.found && (
        <div className="reg-giftsays">
          <p className="reg-giftheld">
            {pts(seen.points)} <span>{seen.name ? `— ${seen.name}` : `— ${phoneShown(seen.phone)}`}</span>
          </p>
          {seen.active ? (
            <>
              <p className="reg-fine">{worth(seen.plan, seen.points)}.</p>
              <button className="reg-key reg-go reg-wide" onClick={() => onPick(seen, seen.plan)}>
                Put them on this sale
              </button>
            </>
          ) : (
            <p className="reg-bad">This customer&apos;s points have been turned off. Ask the owner.</p>
          )}
        </div>
      )}
      {seen && !seen.found && (
        <div className="reg-giftsays">
          <p className="reg-fine">
            <b>{phoneShown(seen.phone)}</b> hasn&apos;t joined yet. {planWords(seen.plan)}
          </p>
          <input className="reg-text" aria-label="Customer name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name (optional)" maxLength={40} />
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void signUp()}>
            {busy ? "Signing up…" : "Sign them up and put them on this sale"}
          </button>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Paying with points. Whole rewards only, and the customer chooses how
   many: somebody saving up is not made to spend.
--------------------------------------------------------- */

export function PointsPick({ member, plan, eligibleCents, dueCents, onPick }: { member: OnSale; plan: Plan; eligibleCents: number; dueCents: number; onPick: (cents: number) => void }) {
  const most = usableCents(plan, member.points, eligibleCents, dueCents);
  const [cents, setCents] = useState(most);
  const have = rewardsIn(plan, member.points);
  return (
    <>
      <p className="reg-giftheld">
        {pts(member.points)} <span>— {member.name || phoneShown(member.phone)}</span>
      </p>
      {most <= 0 ? (
        <p className="reg-bad">
          {have <= 0
            ? `They need ${pts(plan.rewardPoints)} for ${fmt(plan.rewardCents)} off.`
            : "Nothing on this sale can be paid with points. Points don't pay for tobacco, alcohol, lottery, fuel or services, and a reward can't be for more than is owed."}
        </p>
      ) : (
        <div className="reg-giftsays">
          <div className="reg-loystep">
            <button className="reg-key" aria-label="One reward fewer" disabled={cents <= plan.rewardCents} onClick={() => setCents((c) => c - plan.rewardCents)}>
              −
            </button>
            <b>{fmt(cents)}</b>
            <button className="reg-key" aria-label="One reward more" disabled={cents >= most} onClick={() => setCents((c) => c + plan.rewardCents)}>
              +
            </button>
          </div>
          <button className="reg-key reg-go reg-wide" onClick={() => onPick(cents)}>
            Take {fmt(cents)} off for {pts(pointsFor(plan, cents))}
          </button>
          <p className="reg-fine">That leaves them {pts(member.points - pointsFor(plan, cents))}.</p>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   The owner's screen.
--------------------------------------------------------- */

export function Loyalty({ storeName, onClose }: { storeName: string; onClose: () => void }) {
  const [prog, setProg] = useState<Program | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    // A moment after the last key, so a number being typed is one question.
    const t = setTimeout(
      () =>
        void (async () => {
          const r = await call<Program>(`/api/register/loyalty/manage?q=${encodeURIComponent(q)}`);
          if (stale) return;
          if (!r.ok) return setFailed(r.why);
          setFailed(null);
          setProg(r.body);
        })(),
      q ? 250 : 0
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const one = prog?.members.find((m) => m.id === open) ?? null;

  return (
    <div className="reg reg-rep reg-accts reg-loy" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Loyalty</span>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {failed && <p className="reg-bad">{failed}</p>}
        {!prog ? (
          !failed && <p className="reg-empty">Loading…</p>
        ) : one ? (
          <OneMember key={one.id} member={one} plan={prog.plan} q={q} onBack={() => setOpen(null)} onProgram={setProg} />
        ) : (
          <>
            <div className="reg-daybar reg-reptiles">
              <div>
                <span>Customers joined</span>
                <b>{prog.total.toLocaleString("en-US")}</b>
              </div>
              <div>
                <span>Points they hold</span>
                <b>{prog.outstanding.toLocaleString("en-US")}</b>
              </div>
              <div>
                <span>Worth, if all were spent</span>
                <b>{fmt(prog.outstandingCents)}</b>
              </div>
            </div>
            <PlanCard key={`${prog.plan.active}-${prog.plan.pointsPerDollar}-${prog.plan.rewardPoints}-${prog.plan.rewardCents}`} plan={prog.plan} saved={prog.saved} q={q} onProgram={setProg} />
            {(prog.total > 0 || q) && (
              <section className="reg-repcard">
                <h3>Customers</h3>
                <p className="reg-fine">Customers join at the till, with their phone number. These numbers are theirs: this list is only for the owner.</p>
                <input className="reg-text" aria-label="Find a customer" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer — part of a number or a name" />
                <div className="reg-acctlist">
                  {prog.members.map((m) => (
                    <button key={m.id} className={`reg-acct${m.active ? "" : " gone"}`} onClick={() => setOpen(m.id)}>
                      <b>{m.name || phoneShown(m.phone)}</b>
                      <span>{m.active ? (m.name ? phoneShown(m.phone) : `Joined ${when(m.createdAt)}`) : "Turned off"}</span>
                      <em className={m.points > 0 ? "owes" : ""}>{pts(m.points)}</em>
                    </button>
                  ))}
                  {prog.members.length === 0 && <p className="reg-empty">Nobody matches that.</p>}
                </div>
                {prog.matched > prog.members.length && (
                  <p className="reg-fine">
                    Showing the newest {prog.members.length} of {prog.matched.toLocaleString("en-US")}. Type part of a number or a name to find anyone.
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function PlanCard({ plan, saved, q, onProgram }: { plan: Plan; saved: boolean; q: string; onProgram: (p: Program) => void }) {
  const [per, setPer] = useState(String(plan.pointsPerDollar));
  const [need, setNeed] = useState(String(plan.rewardPoints));
  const [off, setOff] = useState((plan.rewardCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);

  const typed = (active: boolean) => planOf({ active, pointsPerDollar: per.trim(), rewardPoints: need.trim(), rewardCents: Math.round(Number(off) * 100) });
  const now = typed(plan.active);
  const changed = typeof now === "string" || now.pointsPerDollar !== plan.pointsPerDollar || now.rewardPoints !== plan.rewardPoints || now.rewardCents !== plan.rewardCents;

  async function save(active: boolean) {
    const p = typed(active);
    if (typeof p === "string") return setSaid({ text: p, bad: true });
    setBusy(true);
    const r = await call<Program>("/api/register/loyalty/manage", post({ what: "plan", ...p, q }));
    setBusy(false);
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    onProgram(r.body);
  }

  return (
    <section className="reg-repcard reg-acctone reg-loyplan">
      <h3>The plan {plan.active ? <em className="reg-loyon-tag">On</em> : <em className="reg-loyoff-tag">Off</em>}</h3>
      {!saved && <p className="reg-fine">Not started yet. Set what customers earn, then turn it on: a Customer button appears at the till.</p>}
      <div className="reg-loyfields">
        <label>
          <span>Points for every $1 spent</span>
          <input className="reg-text" aria-label="Points for every dollar" inputMode="numeric" value={per} onChange={(e) => setPer(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label>
          <span>Points that make a reward</span>
          <input className="reg-text" aria-label="Points that make a reward" inputMode="numeric" value={need} onChange={(e) => setNeed(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label>
          <span>A reward takes off ($)</span>
          <input className="reg-text" aria-label="What a reward takes off" inputMode="decimal" value={off} onChange={(e) => setOff(e.target.value.replace(/[^0-9.]/g, ""))} />
        </label>
      </div>
      {typeof now === "string" ? (
        <p className="reg-bad">{now}</p>
      ) : (
        <p className="reg-fine">
          {planWords(now)} That gives back {fmt(backPer100(now))} for every $100 a customer spends (the most allowed is {MAX_BACK_PERCENT}%).
        </p>
      )}
      <p className="reg-fine">Tobacco, alcohol, lottery, fuel, money orders and other services, deposits and paid-outs never earn points and can&apos;t be paid for with them.</p>
      <div className="reg-cardacts">
        {plan.active ? (
          <>
            <button className="reg-key reg-go" disabled={busy || !changed || typeof now === "string"} onClick={() => void save(true)}>
              Save changes
            </button>
            <button className="reg-key" disabled={busy} onClick={() => void save(false)}>
              Turn loyalty off
            </button>
          </>
        ) : (
          <>
            <button className="reg-key reg-go" disabled={busy || typeof now === "string"} onClick={() => void save(true)}>
              Turn loyalty on
            </button>
            {changed && typeof now !== "string" && (
              <button className="reg-key" disabled={busy} onClick={() => void save(false)}>
                Save, but leave it off
              </button>
            )}
          </>
        )}
      </div>
      {plan.active && <p className="reg-fine">Turned off, nobody earns or spends. Customers keep the points they have for when it is turned back on.</p>}
      {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
    </section>
  );
}

const KIND_SAYS: Record<PointsKind, string> = { EARN: "Earned", REDEEM: "Spent", ADJUST: "Changed by the owner" };

function OneMember({ member, plan, q, onBack, onProgram }: { member: Member; plan: Plan; q: string; onBack: () => void; onProgram: (p: Program) => void }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [more, setMore] = useState(false);
  const [name, setName] = useState(member.name);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [stamp, setStamp] = useState(0);
  // One id per adjustment, kept until the server has it: a press sent
  // twice over a bad connection is then one adjustment, not two.
  const [adjustId, setAdjustId] = useState(() => newRecordId());

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ lines: Line[]; more: boolean }>(`/api/register/loyalty/manage?id=${encodeURIComponent(member.id)}`);
      if (stale || !r.ok) return;
      setLines(r.body.lines);
      setMore(r.body.more);
    })();
    return () => {
      stale = true;
    };
  }, [member.id, stamp]);

  async function change(body: Record<string, unknown>, done: string) {
    setBusy(true);
    const r = await call<Program>("/api/register/loyalty/manage", post({ ...body, q }));
    setBusy(false);
    if (!r.ok) return (setSaid({ text: r.why === "No connection." ? "No connection — nothing was changed. Press the button again." : r.why, bad: true }), false);
    onProgram(r.body);
    setSaid({ text: done, bad: false });
    setStamp((n) => n + 1);
    return true;
  }

  const n = Number(amount);
  const adjustWhy = amount.trim() && amount !== "-" ? adjustProblem(member.points, Number.isFinite(n) ? n : 0) : null;

  async function adjust() {
    if (busy || !amount.trim() || adjustWhy) return;
    const ok = await change({ what: "adjust", id: adjustId, memberId: member.id, points: n, note, date: today() }, n > 0 ? `${pts(n)} added.` : `${pts(-n)} taken off.`);
    if (!ok) return;
    setAdjustId(newRecordId());
    setAmount("");
    setNote("");
  }

  return (
    <>
      <div className="reg-cardacts reg-acctback">
        <button className="reg-key" onClick={onBack}>
          All customers
        </button>
        <button className="reg-key" disabled={busy} onClick={() => void change({ what: "member", id: member.id, active: !member.active }, member.active ? "Their points are off. They keep what they have, but earn and spend nothing until it is turned back on." : "Their points are back on.")}>
          {member.active ? "Turn this customer's points off" : "Turn their points back on"}
        </button>
      </div>
      <section className="reg-repcard reg-acctone">
        <h2>{member.name || phoneShown(member.phone)}</h2>
        <p className={`reg-acctowes${member.points > 0 ? " owes" : ""}`}>{pts(member.points)}</p>
        <p className="reg-fine">
          {phoneShown(member.phone)} · joined {when(member.createdAt)} · {member.active ? worth(plan, member.points) : "turned off"}
        </p>
        <div className="reg-loyfields reg-loyname">
          <label>
            <span>Name</span>
            <input className="reg-text" aria-label="Customer name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="No name on file" />
          </label>
          <button className="reg-key" disabled={busy || name.trim() === member.name} onClick={() => void change({ what: "member", id: member.id, name }, "Name saved.")}>
            Save name
          </button>
        </div>
        {said && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
      </section>
      <section className="reg-repcard reg-acctone">
        <h3>Add or take off points</h3>
        <p className="reg-fine">For a sale rung without their number, or a thank-you. Type a minus to take points off. It is kept in their history with your note.</p>
        <div className="reg-loyfields">
          <label>
            <span>Points</span>
            <input className="reg-text" aria-label="Points to add or take off" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9-]/g, "").replace(/(?!^)-/g, ""))} placeholder="50 or -50" />
          </label>
          <label>
            <span>Why</span>
            <input className="reg-text" aria-label="Why the points are changed" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Missed on receipt 14" />
          </label>
          <button className="reg-key reg-go" disabled={busy || !amount.trim() || amount === "-" || Boolean(adjustWhy)} onClick={() => void adjust()}>
            {n < 0 ? "Take off" : "Add"}
          </button>
        </div>
        {adjustWhy && <p className="reg-bad">{adjustWhy}</p>}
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
                  <th>Points</th>
                  <th>Held after</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={l.voided ? "gone" : ""}>
                    <td>{when(l.at)}</td>
                    <td>
                      {l.kind === "EARN" && l.points < 0 ? "Taken back for a return" : KIND_SAYS[l.kind]}
                      {l.receipt ? ` — receipt ${l.receipt}` : ""}
                      {l.note ? ` — ${l.note}` : ""}
                      {l.voided ? " (sale voided)" : ""}
                      {l.cashier ? <small> · {l.cashier}</small> : null}
                    </td>
                    <td>{l.points > 0 ? `+${l.points.toLocaleString("en-US")}` : l.points.toLocaleString("en-US")}</td>
                    <td>{l.balance.toLocaleString("en-US")}</td>
                  </tr>
                ))}
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={4}>Nothing yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {more && <p className="reg-fine">Older entries are not shown. What they hold still counts all of them.</p>}
        </section>
      )}
    </>
  );
}
