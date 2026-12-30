"use client";

import { useEffect, useState } from "react";
import { addDay, rangeProblem } from "@/lib/register/reportShape";
import { EMP_PIN_MAX, EMP_PIN_MIN, EMP_PIN_RULE, actionsFor, decimalHours, hoursText, punchProblem, type Break, type ClockAction, type ClockState, type SheetPerson } from "@/lib/register/timeclock";

// The time clock.
//
// For everybody: pick your name, type your PIN, clock in or out or take a
// break. For the owner, two more tabs: the hours (a timesheet for any
// range of days, with the forgotten clock-outs to fix) and the employees
// (names and PINs).
//
// Nothing here decides anything. What somebody may do next, whose PIN it
// is and who may read the hours are all settled on the server; this is
// where the answer gets typed. The times shown are the server's.

interface Person {
  id: string;
  name: string;
  hasPin: boolean;
  state: ClockState;
  since: string | null;
}
interface Employee {
  id: string;
  name: string;
  active: boolean;
  hasPin: boolean;
  manager?: boolean;
}
interface Sheet {
  from: string;
  to: string;
  people: SheetPerson[];
}
type Entry = SheetPerson["days"][number]["entries"][number];

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const STATE_SAYS: Record<ClockState, string> = { out: "Not clocked in", in: "Clocked in", break: "On break" };
const ACTION_SAYS: Record<ClockAction, string> = { in: "Clock in", out: "Clock out", break: "Start break", resume: "Back from break" };

/** An ISO time as a `datetime-local` box wants it: the wall clock here. */
function boxOf(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const isoOf = (box: string): string | null => (box && !Number.isNaN(new Date(box).getTime()) ? new Date(box).toISOString() : null);

/**
 * The breaks a hand-written shift is saved with. If the minutes typed are
 * what the clock recorded and those breaks still fit, they are kept as
 * they were. Otherwise it is one break of that length in the middle of
 * the shift: the minutes are what is paid on, and nobody remembers at
 * what time a break last Tuesday began.
 */
function breaksFor(clockIn: string, clockOut: string, minutes: number, was: { breaks: Break[]; minutes: number } | null): Break[] {
  const a = Date.parse(clockIn);
  const b = Date.parse(clockOut);
  if (was && was.minutes === minutes && was.breaks.every((k) => k.end !== null && Date.parse(k.start) >= a && Date.parse(k.end) <= b)) return was.breaks;
  if (minutes <= 0) return [];
  const len = Math.min(minutes * 60_000, b - a);
  const start = a + Math.floor((b - a - len) / 2);
  return [{ start: new Date(start).toISOString(), end: new Date(start + len).toISOString() }];
}

type Tab = "clock" | "hours" | "staff";

export function TimeClock({ storeName, owner, date, onClose }: { storeName: string; owner: boolean; date: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("clock");
  return (
    <div className="reg reg-rep reg-clock" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Time clock</span>
        {tab === "hours" && (
          <button className="reg-link" onClick={() => window.print()}>
            Print
          </button>
        )}
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        {owner && (
          <div className="reg-tabs reg-repranges">
            {(
              [
                ["clock", "Clock in / out"],
                ["hours", "Hours"],
                ["staff", "Employees"],
              ] as const
            ).map(([t, label]) => (
              <button key={t} className={`reg-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {tab === "clock" && <Punch date={date} owner={owner} onStaff={() => setTab("staff")} />}
        {tab === "hours" && owner && <Hours today={date} />}
        {tab === "staff" && owner && <Staff />}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Clocking in and out.
--------------------------------------------------------- */

function Punch({ date, owner, onStaff }: { date: string; owner: boolean; onStaff: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const r = await call<{ people: Person[] }>("/api/register/timeclock");
      if (stale) return;
      if (r.ok) setPeople(r.body.people);
      else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, []);

  const person = people?.find((p) => p.id === who) ?? null;
  const pick = (id: string | null) => {
    setWho(id);
    setPin("");
    setWhy(null);
  };

  async function press(action: ClockAction) {
    if (!person || busy) return;
    setBusy(true);
    const r = await call<{ punch: { name: string; state: ClockState; at: string; minutes: number | null; leftToFix: boolean }; people: Person[] }>(
      "/api/register/timeclock",
      post({ cashierId: person.id, pin, action, date })
    );
    setBusy(false);
    setPin("");
    if (!r.ok) return setWhy(r.why);
    const p = r.body.punch;
    const did = action === "in" ? "clocked in" : action === "out" ? "clocked out" : action === "break" ? "went on break" : "is back from break";
    setSaid(
      `${p.name} ${did} at ${clock(p.at)}.` +
        (p.minutes !== null ? ` Worked ${hoursText(p.minutes)}.` : "") +
        (p.leftToFix ? " The last shift was never clocked out, so it has been left for the owner to fix." : "")
    );
    setPeople(r.body.people);
    pick(null);
  }

  if (!people) return why ? <p className="reg-bad">{why}</p> : <p className="reg-fine">Opening the time clock…</p>;

  if (person) {
    const ready = pin.length >= EMP_PIN_MIN;
    return (
      <section className="reg-repcard reg-clockone">
        <h2>{person.name}</h2>
        <p className={`reg-clockstate ${person.state}`}>
          {STATE_SAYS[person.state]}
          {person.since ? ` since ${clock(person.since)}` : ""}
        </p>
        {person.hasPin ? (
          <>
            <input
              className="reg-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={EMP_PIN_MAX}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="Your PIN"
              aria-label="Your PIN"
            />
            {why && <p className="reg-bad">{why}</p>}
            <div className="reg-clockacts">
              {actionsFor(person.state).map((a) => (
                <button key={a} className={`reg-key ${a === "out" ? "reg-warnkey" : "reg-go"}`} disabled={!ready || busy} onClick={() => void press(a)}>
                  {ACTION_SAYS[a]}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="reg-bad">{person.name} has no PIN yet. {owner ? "Set one under Employees." : "The owner sets one under Employees."}</p>
        )}
        <button className="reg-key" onClick={() => pick(null)}>
          Not me
        </button>
      </section>
    );
  }

  return (
    <>
      {said && <p className="reg-clocksaid">{said}</p>}
      {why && <p className="reg-bad">{why}</p>}
      {people.length === 0 ? (
        <p className="reg-empty">
          Nobody is on the employee list yet.{" "}
          {owner ? (
            <button className="reg-link" onClick={onStaff}>
              Add employees
            </button>
          ) : (
            "The owner adds employees here."
          )}
        </p>
      ) : (
        <>
          <p className="reg-fine">Tap your name.</p>
          <div className="reg-clockppl">
            {people.map((p) => (
              <button key={p.id} className={`reg-clockp ${p.state}`} onClick={() => (setSaid(null), pick(p.id))}>
                <b>{p.name}</b>
                <span>
                  {STATE_SAYS[p.state]}
                  {p.since ? ` since ${clock(p.since)}` : ""}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   The owner: hours.
--------------------------------------------------------- */

type Preset = "week" | "lastweek" | "two" | "custom";

/** Sunday of the week a day is in. Weeks run Sunday to Saturday. */
function sundayOf(day: string): string {
  return addDay(day, -new Date(`${day}T12:00:00Z`).getUTCDay());
}
function rangeOf(p: Preset, today: string): { from: string; to: string } {
  const sun = sundayOf(today);
  if (p === "lastweek") return { from: addDay(sun, -7), to: addDay(sun, -1) };
  if (p === "two") return { from: addDay(sun, -7), to: addDay(sun, 6) };
  return { from: sun, to: addDay(sun, 6) };
}

interface Draft {
  id: string | null;
  cashierId: string;
  name: string;
  in: string;
  out: string;
  breakMin: string;
  note: string;
  was: { breaks: Break[]; minutes: number } | null;
}

function Hours({ today }: { today: string }) {
  const [preset, setPreset] = useState<Preset>("week");
  const [range, setRange] = useState(() => rangeOf("week", today));
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formWhy, setFormWhy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const problem = rangeProblem(range.from, range.to);

  useEffect(() => {
    if (problem) return;
    let stale = false;
    void (async () => {
      const r = await call<{ sheet: Sheet }>(`/api/register/timeclock/manage?from=${range.from}&to=${range.to}`);
      // An answer to a range since changed is dropped.
      if (stale) return;
      if (!r.ok) return setWhy(r.why);
      setWhy(null);
      setSheet(r.body.sheet);
    })();
    return () => {
      stale = true;
    };
  }, [range.from, range.to, problem, stamp]);

  const shown = sheet && sheet.from === range.from && sheet.to === range.to && !problem ? sheet : null;
  const total = shown ? shown.people.reduce((t, p) => t + p.minutes, 0) : 0;
  const toFix = shown ? shown.people.reduce((t, p) => t + p.toFix, 0) : 0;
  const oneWeek = shown ? Date.parse(`${shown.to}T00:00:00Z`) - Date.parse(`${shown.from}T00:00:00Z`) <= 6 * 86_400_000 : false;

  const edit = (p: SheetPerson, e: Entry | null) => {
    setFormWhy(null);
    setSure(null);
    setDraft(
      e
        ? { id: e.id, cashierId: p.cashierId, name: p.name, in: boxOf(e.clockIn), out: e.clockOut ? boxOf(e.clockOut) : "", breakMin: e.breakMin ? String(e.breakMin) : "", note: e.note, was: { breaks: e.breaks, minutes: e.breakMin } }
        : { id: null, cashierId: p.cashierId, name: p.name, in: "", out: "", breakMin: "", note: "", was: null }
    );
  };

  /* The same rule the server applies, so Save is only offered for a shift
     that will be kept. */
  const figures = (d: Draft) => {
    const clockIn = isoOf(d.in);
    const clockOut = isoOf(d.out);
    const minutes = Math.max(0, Math.round(Number(d.breakMin) || 0));
    const breaks = clockIn && clockOut && Date.parse(clockOut) > Date.parse(clockIn) ? breaksFor(clockIn, clockOut, minutes, d.was) : [];
    return { clockIn, clockOut, breaks };
  };
  const draftWhy = draft ? (() => {
    const f = figures(draft);
    return f.clockIn ? punchProblem({ clockIn: f.clockIn, clockOut: f.clockOut, breaks: f.breaks }, new Date().toISOString()) : "Say when the shift started.";
  })() : null;

  async function save() {
    if (!draft || draftWhy) return;
    const f = figures(draft);
    const r = await call("/api/register/timeclock/manage", post({ what: "entry", id: draft.id, cashierId: draft.cashierId, clockIn: f.clockIn, clockOut: f.clockOut, breaks: f.breaks, date: draft.in.slice(0, 10), note: draft.note }));
    if (!r.ok) return setFormWhy(r.why);
    setDraft(null);
    setStamp((n) => n + 1);
  }
  async function remove(id: string) {
    const r = await call(`/api/register/timeclock/manage?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!r.ok) return setFormWhy(r.why);
    setDraft(null);
    setSure(null);
    setStamp((n) => n + 1);
  }

  return (
    <>
      <div className="reg-tabs reg-repranges">
        {(
          [
            ["week", "This week"],
            ["lastweek", "Last week"],
            ["two", "Last week and this"],
          ] as const
        ).map(([p, label]) => (
          <button key={p} className={`reg-tab${preset === p ? " on" : ""}`} onClick={() => (setPreset(p), setRange(rangeOf(p, today)))}>
            {label}
          </button>
        ))}
      </div>
      <div className="reg-jfind">
        <label>
          <span>From</span>
          <input className="reg-text" type="date" aria-label="From" value={range.from} onChange={(e) => (setPreset("custom"), setRange({ ...range, from: e.target.value }))} />
        </label>
        <label>
          <span>To</span>
          <input className="reg-text" type="date" aria-label="To" value={range.to} onChange={(e) => (setPreset("custom"), setRange({ ...range, to: e.target.value }))} />
        </label>
      </div>

      {problem ? (
        <p className="reg-bad">{problem}</p>
      ) : why ? (
        <p className="reg-bad">{why}</p>
      ) : !shown ? (
        <p className="reg-fine">Adding up the hours…</p>
      ) : (
        <>
          <h3 className="reg-rephead">
            {longDay(shown.from)} – {longDay(shown.to)}
          </h3>
          <div className="reg-daybar reg-reptiles">
            <span className="big">
              <em>Hours worked</em>
              <b>{hoursText(total)}</b>
              <i>{decimalHours(total)} hours. Breaks are not counted.</i>
            </span>
            <span>
              <em>Employees</em>
              <b>{shown.people.length}</b>
            </span>
            <span>
              <em>Shifts to fix</em>
              <b>{toFix}</b>
            </span>
          </div>
          {toFix > 0 && <p className="reg-bad">{toFix === 1 ? "One shift was never clocked out. It counts no hours until you say when it ended." : `${toFix} shifts were never clocked out. They count no hours until you say when they ended.`}</p>}

          {draft && (
            <section className="reg-repcard reg-clockform">
              <h3>{draft.id ? `Change ${draft.name}'s shift` : `Add a shift for ${draft.name}`}</h3>
              <div className="reg-jfind">
                <label>
                  <span>Clocked in</span>
                  <input className="reg-text" type="datetime-local" aria-label="Clocked in" value={draft.in} onChange={(e) => setDraft({ ...draft, in: e.target.value })} />
                </label>
                <label>
                  <span>Clocked out</span>
                  <input className="reg-text" type="datetime-local" aria-label="Clocked out" value={draft.out} onChange={(e) => setDraft({ ...draft, out: e.target.value })} />
                </label>
              </div>
              <div className="reg-jfind">
                <label>
                  <span>Unpaid break, minutes</span>
                  <input className="reg-text" inputMode="numeric" aria-label="Unpaid break, minutes" value={draft.breakMin} onChange={(e) => setDraft({ ...draft, breakMin: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="0" />
                </label>
                <label>
                  <span>Why it was changed</span>
                  <input className="reg-text" aria-label="Why it was changed" value={draft.note} maxLength={200} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="Forgot to clock out" />
                </label>
              </div>
              {(formWhy || (draft.in && draft.out && draftWhy)) && <p className="reg-bad">{formWhy ?? draftWhy}</p>}
              <div className="reg-cardacts">
                <button className="reg-key" onClick={() => setDraft(null)}>
                  Cancel
                </button>
                {draft.id &&
                  (sure === draft.id ? (
                    <button className="reg-key reg-warnkey" onClick={() => void remove(draft.id as string)}>
                      Yes, delete it
                    </button>
                  ) : (
                    <button className="reg-key" onClick={() => setSure(draft.id)}>
                      Delete
                    </button>
                  ))}
                <button className="reg-key reg-go" disabled={Boolean(draftWhy)} onClick={() => void save()}>
                  Save shift
                </button>
              </div>
            </section>
          )}

          {shown.people.length === 0 && <p className="reg-empty">Nobody is on the employee list yet. Add them under Employees.</p>}
          {shown.people.map((p) => (
            <section key={p.cashierId} className="reg-repcard">
              <h3>
                <span>
                  {p.name} · {hoursText(p.minutes)} <em className="reg-clockdec">({decimalHours(p.minutes)})</em>
                  {oneWeek && p.minutes > 40 * 60 && <em className="reg-clockover"> · over 40 hours</em>}
                </span>
                <button className="reg-tab reg-clockadd" onClick={() => edit(p, null)}>
                  Add a shift
                </button>
              </h3>
              {p.days.length === 0 ? (
                <p className="reg-fine">No hours in these days.</p>
              ) : (
                <div className="reg-repscroll">
                  <table className="reg-table reg-reptable reg-clocktable">
                    <thead>
                      <tr>
                        <th>Day</th>
                        <th>In – out</th>
                        <th>Break</th>
                        <th>Hours</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {p.days.flatMap((d) =>
                        d.entries.map((e) => (
                          <tr key={e.id} className={e.missed || e.stale ? "short" : ""}>
                            <td>{longDay(d.date)}</td>
                            <td>
                              {clock(e.clockIn)} – {e.clockOut ? clock(e.clockOut) : e.missed || e.stale ? "never clocked out" : "still working"}
                              {e.editedBy && <em> · changed by {e.editedBy}{e.note ? `: ${e.note}` : ""}</em>}
                            </td>
                            <td>{e.breakMin ? hoursText(e.breakMin) : "—"}</td>
                            <td>{e.missed || e.stale ? "fix" : hoursText(e.minutes)}</td>
                            <td>
                              <button className="reg-tab reg-clockadd" onClick={() => edit(p, e)}>
                                {e.missed || e.stale ? "Fix" : "Change"}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          <p className="reg-fine">Times are the server&apos;s clock, shown in this device&apos;s time zone. A shift written or changed by hand says who changed it. Weeks run Sunday to Saturday.</p>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   The owner: employees.
--------------------------------------------------------- */

function Staff() {
  const [list, setList] = useState<Employee[] | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ id: string | null; name: string; pin: string; active: boolean; hasPin: boolean; manager: boolean } | null>(null);
  // Whether the owner asks everybody to sign in before they ring.
  const [signIn, setSignIn] = useState(false);
  const [signInWhy, setSignInWhy] = useState<string | null>(null);
  const [formWhy, setFormWhy] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const r = await call<{ employees: Employee[]; signInToRing?: boolean }>(`/api/register/timeclock/manage?from=${today}&to=${today}`);
      if (stale) return;
      if (!r.ok) return setWhy(r.why);
      setList(r.body.employees);
      setSignIn(r.body.signInToRing === true);
    })();
    return () => {
      stale = true;
    };
  }, []);

  async function askSignIn(on: boolean) {
    setSignInWhy(null);
    const r = await call<{ signInToRing?: boolean }>("/api/register/timeclock/manage", post({ what: "signin", on }));
    if (!r.ok) return setSignInWhy(r.why);
    setSignIn(r.body.signInToRing === true);
  }

  const pinWhy = draft && draft.pin && (draft.pin.length < EMP_PIN_MIN || draft.pin.length > EMP_PIN_MAX) ? EMP_PIN_RULE : null;
  async function save() {
    if (!draft || !draft.name.trim() || pinWhy) return;
    const r = await call<{ employees: Employee[] }>("/api/register/timeclock/manage", post({ what: "employee", id: draft.id, name: draft.name, active: draft.active, manager: draft.manager, ...(draft.pin ? { pin: draft.pin } : {}) }));
    if (!r.ok) return setFormWhy(r.why);
    setList(r.body.employees);
    setDraft(null);
  }

  if (!list) return why ? <p className="reg-bad">{why}</p> : <p className="reg-fine">Opening the employee list…</p>;

  return (
    <>
      {draft ? (
        <section className="reg-repcard reg-clockform">
          <h3>{draft.id ? "Change an employee" : "Add an employee"}</h3>
          <div className="reg-jfind">
            <label>
              <span>Name</span>
              <input className="reg-text" aria-label="Name" autoFocus maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="First name, or first and last" />
            </label>
            <label>
              <span>{draft.hasPin ? "New PIN (leave empty to keep theirs)" : "Clock-in PIN"}</span>
              <input
                className="reg-text"
                aria-label="Clock-in PIN"
                inputMode="numeric"
                autoComplete="off"
                maxLength={EMP_PIN_MAX}
                value={draft.pin}
                onChange={(e) => setDraft({ ...draft, pin: e.target.value.replace(/\D/g, "") })}
                placeholder={`${EMP_PIN_MIN} to ${EMP_PIN_MAX} digits`}
              />
            </label>
          </div>
          <label className="reg-clockworks">
            <input type="checkbox" aria-label="Manager" checked={draft.manager} onChange={(e) => setDraft({ ...draft, manager: e.target.checked })} />
            <span>Manager — signed in to ring, they approve returns, voids and big discounts themselves, without the manager PIN</span>
          </label>
          {draft.id && (
            <label className="reg-clockworks">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
              <span>{draft.active ? "Works here" : "No longer works here — kept for their past hours, off the clock-in list"}</span>
            </label>
          )}
          {(formWhy || pinWhy) && <p className="reg-bad">{formWhy ?? pinWhy}</p>}
          <div className="reg-cardacts">
            <button className="reg-key" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button className="reg-key reg-go" disabled={!draft.name.trim() || Boolean(pinWhy)} onClick={() => void save()}>
              {draft.id ? "Save" : "Add employee"}
            </button>
          </div>
        </section>
      ) : (
        <button className="reg-key reg-go reg-newdeal" onClick={() => (setFormWhy(null), setDraft({ id: null, name: "", pin: "", active: true, hasPin: false, manager: false }))}>
          Add an employee
        </button>
      )}

      {list.length === 0 ? (
        <p className="reg-empty">Nobody yet. Add each person who clocks in, with a PIN only they know.</p>
      ) : (
        <section className="reg-repcard">
          <table className="reg-table reg-reptable reg-clocktable">
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={e.active ? "" : "gone"}>
                  <td>{e.name}</td>
                  <td>
                    {!e.active ? "No longer works here" : e.hasPin ? "PIN set" : "No PIN yet — cannot clock in"}
                    {e.active && e.manager ? " · Manager" : ""}
                  </td>
                  <td>
                    <button className="reg-tab reg-clockadd" onClick={() => (setFormWhy(null), setDraft({ id: e.id, name: e.name, pin: "", active: e.active, hasPin: e.hasPin, manager: e.manager === true }))}>
                      Change
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <p className="reg-fine">A PIN is never shown again once it is set. If somebody forgets theirs, give them a new one here.</p>

      <section className="reg-repcard reg-clockform">
        <h3>Signing in to ring</h3>
        <label className="reg-clockworks">
          <input type="checkbox" aria-label="Everybody signs in to ring" checked={signIn} onChange={(e) => void askSignIn(e.target.checked)} />
          <span>Everybody signs in with their own PIN before they ring a sale or open the drawer</span>
        </label>
        <p className="reg-fine">
          {signIn ? "On: a till on an employee login will not ring until somebody has signed in. The owner's own login is not asked." : "Off: signing in is there for whoever wants their name on their sales, and nobody is made to."}
        </p>
        {signInWhy && <p className="reg-bad">{signInWhy}</p>}
      </section>
    </>
  );
}
