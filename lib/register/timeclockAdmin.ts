import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { isDay, rangeProblem } from "./reportShape";
import {
  EMP_PIN_RULE,
  PIN_LOCK_MINUTES,
  PIN_TRIES,
  isStale,
  normalizeEmployeePin,
  openBreak,
  overlaps,
  punchProblem,
  stateOf,
  timesheet,
  workedMinutes,
  type Break,
  type ClockAction,
  type ClockState,
  type Punch,
  type SheetEntry,
  type SheetPerson,
} from "./timeclock";

/**
 * The time clock, against the database.
 *
 * Two halves. Clocking in and out is anybody signed in at the till, proved
 * by the employee's own PIN. Who the employees are, what their PINs are,
 * and every hour on the timesheet are the owner's — the routes ask for the
 * owner; nothing here decides that.
 *
 * Every time written by a punch is this server's clock. A till's clock is
 * whatever somebody set it to, and a timesheet is money.
 */

type Fail = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Fail => ({ ok: false, status, error });

const ACTIONS: ClockAction[] = ["in", "out", "break", "resume"];

/** Breaks as stored, read back defensively: the column is JSON, and a row
    written by hand in a database console is still a row. */
function breaksOf(v: unknown): Break[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((b) => {
    const start = (b as { start?: unknown })?.start;
    const end = (b as { end?: unknown })?.end;
    if (typeof start !== "string" || Number.isNaN(Date.parse(start))) return [];
    return [{ start, end: typeof end === "string" && !Number.isNaN(Date.parse(end)) ? end : null }];
  });
}

/** Breaks as the JSON column takes them. */
const stored = (bs: Break[]) => bs.map((b) => ({ start: b.start, end: b.end }));

type Row = { clockIn: Date; clockOut: Date | null; missed: boolean; breaks: unknown };
const punchOf = (r: Row): Punch => ({ clockIn: r.clockIn.toISOString(), clockOut: r.clockOut?.toISOString() ?? null, missed: r.missed, breaks: breaksOf(r.breaks) });

export interface BoardPerson {
  id: string;
  name: string;
  hasPin: boolean;
  state: ClockState;
  /** When they clocked in, or went on break. Null when out. */
  since: string | null;
}

/**
 * Who works here and who is on the clock. Names and states only: what
 * anybody's hours come to is on the timesheet, which is the owner's.
 */
export async function board(storeId: string): Promise<BoardPerson[]> {
  const [people, open] = await Promise.all([
    prisma.cashier.findMany({ where: { storeId, active: true }, select: { id: true, name: true, pinHash: true }, orderBy: { name: "asc" } }),
    prisma.timeEntry.findMany({ where: { storeId, clockOut: null, missed: false }, select: { cashierId: true, clockIn: true, clockOut: true, missed: true, breaks: true } }),
  ]);
  const openOf = new Map(open.map((e) => [e.cashierId, punchOf(e)]));
  return people.map((p) => {
    const mine = openOf.get(p.id) ?? null;
    const state = stateOf(mine);
    return { id: p.id, name: p.name, hasPin: Boolean(p.pinHash), state, since: !mine ? null : state === "break" ? (openBreak(mine)?.start ?? mine.clockIn) : mine.clockIn };
  });
}

export type Proved = { ok: true; person: { id: string; name: string } } | Fail;

/**
 * Is this PIN this employee's own?
 *
 * The one place a PIN is tried, for the clock and for signing in to
 * ring: the employee is one of this store's and still works here, and
 * wrong tries are counted on their row whichever of the two they were
 * made at — two doors with a count each would be twice the guesses.
 */
export async function provePin(storeId: string, rawCashierId: unknown, rawPin: unknown, now: Date): Promise<Proved> {
  const cashierId = typeof rawCashierId === "string" ? rawCashierId : "";
  const person = await prisma.cashier.findFirst({ where: { id: cashierId, storeId, active: true }, select: { id: true, name: true, pinHash: true, pinFails: true, pinLockedUntil: true } });
  if (!person) return bad("That isn't one of this store's employees.", 404);
  if (!person.pinHash) return bad(`${person.name} has no PIN yet. The owner sets one under Employees.`, 409);

  if (person.pinLockedUntil && person.pinLockedUntil > now) {
    const wait = Math.max(1, Math.ceil((person.pinLockedUntil.getTime() - now.getTime()) / 60_000));
    return bad(`Too many wrong PINs for ${person.name}. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`, 429);
  }
  const pin = normalizeEmployeePin(rawPin);
  if (!pin || !verifyPassword(pin, person.pinHash)) {
    /* Counted on the row. The fifth wrong try locks the PIN for a while;
       the count starts again after that, so a lock is a pause and never
       something only the owner can undo on a busy morning. */
    const fails = person.pinFails + 1;
    const locked = fails >= PIN_TRIES;
    await prisma.cashier.updateMany({
      where: { id: person.id, storeId },
      data: { pinFails: locked ? 0 : fails, pinLockedUntil: locked ? new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000) : null },
    });
    await new Promise((r) => setTimeout(r, 250));
    return bad(locked ? `Too many wrong PINs for ${person.name}. Try again in ${PIN_LOCK_MINUTES} minutes.` : "That PIN is not right.", locked ? 429 : 403);
  }
  if (person.pinFails) await prisma.cashier.updateMany({ where: { id: person.id, storeId }, data: { pinFails: 0, pinLockedUntil: null } });
  // The name and nothing of the PIN: the hash stays in here.
  return { ok: true, person: { id: person.id, name: person.name } };
}

export type PunchResult = { ok: true; name: string; state: ClockState; at: string; minutes: number | null; leftToFix: boolean } | Fail;

/**
 * One press of the clock: in, out, on break, back.
 *
 * The employee is one of this store's and still works here; the PIN is
 * theirs; and what they may do is decided from the shift they have open,
 * looked up here — the browser says what was pressed, never what state
 * anybody is in.
 */
export async function punch(storeId: string, body: Record<string, unknown> | null): Promise<PunchResult> {
  const action = ACTIONS.find((a) => a === body?.action);
  if (!action) return bad("Clock in, clock out, or a break?");
  const date = body?.date;
  if (!isDay(date)) return bad("Which day?");
  const now = new Date();
  const proved = await provePin(storeId, body?.cashierId, body?.pin, now);
  if (!proved.ok) return proved;
  const person = proved.person;

  const open = await prisma.timeEntry.findFirst({ where: { storeId, cashierId: person.id, clockOut: null, missed: false }, select: { id: true, clockIn: true, clockOut: true, missed: true, breaks: true } });
  const at = now.toISOString();
  const done = (state: ClockState, minutes: number | null = null, leftToFix = false): PunchResult => ({ ok: true, name: person.name, state, at, minutes, leftToFix });

  /* A shift open longer than anybody works was never ended. It is not
     closed at "now" — that would pay for the night — and it is not left
     in the way of today's clock-in. It is set aside for the owner. */
  let leftToFix = false;
  let current = open;
  if (current && isStale(punchOf(current), at)) {
    await prisma.timeEntry.updateMany({ where: { id: current.id, storeId, clockOut: null }, data: { missed: true } });
    leftToFix = true;
    current = null;
  }

  if (action === "in") {
    if (current) return bad(`${person.name} is already clocked in.`, 409);
    try {
      await prisma.timeEntry.create({ data: { storeId, cashierId: person.id, date, clockIn: now } });
    } catch (e) {
      // Two tills in the same second: the database keeps one open shift
      // per person, and the second press is told what the first did.
      if ((e as { code?: string })?.code === "P2002") return bad(`${person.name} is already clocked in.`, 409);
      throw e;
    }
    return done("in", null, leftToFix);
  }

  if (!current) {
    return leftToFix
      ? bad(`${person.name}'s last shift was never clocked out, so it has been left for the owner to fix. Clock in to start today.`, 409)
      : bad(`${person.name} isn't clocked in.`, 409);
  }
  const mine = punchOf(current);
  const state = stateOf(mine);
  /* Every change below names the shift as still open. If another till
     closed it a moment ago, nothing is changed and this press is refused
     rather than written over a shift that has ended. */
  const stillOpen = { id: current.id, storeId, clockOut: null, missed: false };
  const gone = bad("That shift was just changed on another till. Look again.", 409);

  if (action === "break") {
    if (state !== "in") return bad(`${person.name} is already on a break.`, 409);
    const n = await prisma.timeEntry.updateMany({ where: stillOpen, data: { breaks: stored([...mine.breaks, { start: at, end: null }]) } });
    return n.count ? done("break") : gone;
  }
  if (action === "resume") {
    if (state !== "break") return bad(`${person.name} isn't on a break.`, 409);
    const n = await prisma.timeEntry.updateMany({ where: stillOpen, data: { breaks: stored(mine.breaks.map((b) => (b.end === null ? { ...b, end: at } : b))) } });
    return n.count ? done("in") : gone;
  }
  // Out. A break still running ends with the shift.
  const breaks = mine.breaks.map((b) => (b.end === null ? { ...b, end: at } : b));
  const n = await prisma.timeEntry.updateMany({ where: stillOpen, data: { clockOut: now, breaks: stored(breaks) } });
  return n.count ? done("out", workedMinutes({ ...mine, clockOut: at, breaks }, at)) : gone;
}

/* ---------------------------------------------------------
   The owner's half.
--------------------------------------------------------- */

export interface EmployeeRow {
  id: string;
  name: string;
  active: boolean;
  hasPin: boolean;
  /** Their own sign-in approves a return, a void or a deep discount. */
  manager: boolean;
}

export async function employees(storeId: string): Promise<EmployeeRow[]> {
  const rows = await prisma.cashier.findMany({ where: { storeId }, select: { id: true, name: true, active: true, pinHash: true, manager: true }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return rows.map((r) => ({ id: r.id, name: r.name, active: r.active, hasPin: Boolean(r.pinHash), manager: r.manager }));
}

/** Add an employee, rename one, give one a new PIN, or mark one as gone. */
export async function saveEmployee(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Fail> {
  const id = typeof body?.id === "string" && body.id ? body.id : null;
  const name = String(body?.name ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return bad("What is their name?");
  const active = body?.active !== false;
  // Only when it was sent: a form that does not know about managers must
  // not quietly take the mark away.
  const manager = typeof body?.manager === "boolean" ? { manager: body.manager } : {};
  const wantsPin = body?.pin !== undefined && body?.pin !== null && String(body.pin) !== "";
  const pin = wantsPin ? normalizeEmployeePin(body?.pin) : null;
  if (wantsPin && !pin) return bad(EMP_PIN_RULE);

  const existing = id ? await prisma.cashier.findFirst({ where: { id, storeId }, select: { id: true } }) : null;
  if (id && !existing) return bad("That employee isn't this store's.", 404);

  /* Two "Sam"s on the clock-in list is somebody clocking in as the wrong
     one. Names are compared the way people read them. */
  const twins = await prisma.cashier.findMany({ where: { storeId, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
  if (twins.some((t) => t.name.trim().toLowerCase() === name.toLowerCase())) return bad(`There is already an employee called ${name}.`, 409);

  if (id && !active) {
    const working = await prisma.timeEntry.count({ where: { storeId, cashierId: id, clockOut: null, missed: false } });
    if (working) return bad(`${name} is clocked in. Clock them out first, so the hours are not left open.`, 409);
  }

  // A new PIN clears any lock: the owner setting one is the owner saying
  // who it belongs to.
  const pinData = pin ? { pinHash: hashPassword(pin), pinFails: 0, pinLockedUntil: null } : {};
  if (id) {
    await prisma.cashier.updateMany({ where: { id, storeId }, data: { name, active, ...manager, ...pinData } });
    return { ok: true, id };
  }
  const made = await prisma.cashier.create({ data: { storeId, name, active, ...manager, ...pinData }, select: { id: true } });
  return { ok: true, id: made.id };
}

/** Whether the owner asks everybody to sign in before they ring. */
export async function signInAsked(storeId: string): Promise<boolean> {
  return (await prisma.store.findUnique({ where: { id: storeId }, select: { signInToRing: true } }))?.signInToRing === true;
}

/** Ask everybody to sign in before they ring, or stop asking. */
export async function askSignIn(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Fail> {
  if (typeof body?.on !== "boolean") return bad("On or off?");
  if (body.on) {
    /* Turned on with nobody able to sign in, it would ask the impossible.
       (The till never refuses in that case, but the switch should not
       say something is on that cannot be.) */
    const able = await prisma.cashier.count({ where: { storeId, active: true, pinHash: { not: null } } });
    if (!able) return bad("Give at least one employee a PIN first, so somebody can sign in.", 409);
  }
  await prisma.store.update({ where: { id: storeId }, data: { signInToRing: body.on } });
  return { ok: true, id: storeId };
}

export interface Sheet {
  from: string;
  to: string;
  people: SheetPerson[];
}

/** The timesheet for a range of days: everybody who works here now, and
    anybody who has left but has hours in the range. */
export async function sheet(storeId: string, from: string, to: string): Promise<Sheet> {
  const rows = await prisma.timeEntry.findMany({
    where: { storeId, date: { gte: from, lte: to } },
    select: { id: true, cashierId: true, date: true, clockIn: true, clockOut: true, missed: true, breaks: true, note: true, editedBy: true },
    orderBy: { clockIn: "asc" },
  });
  const entries: SheetEntry[] = rows.map((r) => ({ id: r.id, cashierId: r.cashierId, date: r.date, note: r.note, editedBy: r.editedBy, ...punchOf(r) }));
  const worked = new Set(entries.map((e) => e.cashierId));
  const staff = await prisma.cashier.findMany({ where: { storeId }, select: { id: true, name: true, active: true } });
  return { from, to, people: timesheet(staff.filter((c) => c.active || worked.has(c.id)), entries, new Date().toISOString()) };
}

const isoOf = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/**
 * A shift written or corrected by hand: the forgotten clock-out, the
 * morning the tablet was dead. Kept with who wrote it.
 */
export async function saveEntry(storeId: string, editor: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Fail> {
  const id = typeof body?.id === "string" && body.id ? body.id : null;
  const cashierId = typeof body?.cashierId === "string" ? body.cashierId : "";
  const person = await prisma.cashier.findFirst({ where: { id: cashierId, storeId }, select: { id: true, name: true } });
  if (!person) return bad("That employee isn't this store's.", 404);
  const existing = id ? await prisma.timeEntry.findFirst({ where: { id, storeId }, select: { id: true } }) : null;
  if (id && !existing) return bad("That shift isn't this store's.", 404);

  const clockIn = isoOf(body?.clockIn);
  if (!clockIn) return bad("Say when the shift started.");
  const draft = { clockIn, clockOut: isoOf(body?.clockOut), breaks: breaksOf(body?.breaks) };
  const now = new Date().toISOString();
  const why = punchProblem(draft, now);
  if (why) return bad(why);
  /* The day it is filed under is the day on the wall where the owner is,
     which this server cannot know — so the form says, and it has to be
     the day the shift started give or take the time zone. */
  const date = body?.date;
  if (!isDay(date) || Math.abs(Date.parse(`${date}T12:00:00Z`) - Date.parse(clockIn)) > 36 * 3_600_000) return bad("Which day was that shift?");

  /* One person cannot be in two places. Two shifts that share any time
     would both be paid. */
  const near = await prisma.timeEntry.findMany({
    where: { storeId, cashierId: person.id, missed: false, ...(id ? { id: { not: id } } : {}), clockIn: { lt: new Date(draft.clockOut as string) } },
    select: { clockIn: true, clockOut: true, date: true },
    orderBy: { clockIn: "desc" },
    take: 50,
  });
  const clash = near.find((n) => overlaps(draft, { clockIn: n.clockIn.toISOString(), clockOut: n.clockOut?.toISOString() ?? null }, now));
  if (clash) return bad(`${person.name} already has a shift on ${clash.date} that overlaps that one.`, 409);

  const data = {
    cashierId: person.id,
    date,
    clockIn: new Date(draft.clockIn),
    clockOut: new Date(draft.clockOut as string),
    missed: false,
    breaks: stored(draft.breaks),
    note: String(body?.note ?? "").trim().slice(0, 200),
    editedBy: editor.slice(0, 80),
  };
  if (id) {
    await prisma.timeEntry.updateMany({ where: { id, storeId }, data });
    return { ok: true, id };
  }
  const made = await prisma.timeEntry.create({ data: { storeId, ...data }, select: { id: true } });
  return { ok: true, id: made.id };
}

export async function removeEntry(storeId: string, id: string): Promise<boolean> {
  const gone = await prisma.timeEntry.deleteMany({ where: { id, storeId } });
  return gone.count > 0;
}

export { rangeProblem };
