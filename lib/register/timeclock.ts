/**
 * The time clock's arithmetic.
 *
 * What state somebody is in, what they may do next, and how many minutes
 * a stretch of work comes to. Shared by the screen and the server, and
 * importing nothing that reaches the database — the same arrangement as
 * the cart — so that what a timesheet pays can be checked without one.
 *
 * Every time here is an ISO string. Nothing in this file reads the clock:
 * "now" is always handed in, so the same punches always add up the same.
 */

export interface Break {
  start: string;
  /** Null while the break is still running. */
  end: string | null;
}

export interface Punch {
  clockIn: string;
  /** Null while the shift is still running. */
  clockOut: string | null;
  /** Nobody clocked out, and nobody has yet said when the shift ended. */
  missed: boolean;
  breaks: Break[];
}

export type ClockState = "out" | "in" | "break";
export type ClockAction = "in" | "out" | "break" | "resume";

/** A PIN an employee clocks in with: 4 to 6 digits. Shorter than the
    manager PIN's ceiling on purpose — it is typed many times a day, at a
    counter, and all it proves is "this punch is mine". */
export const EMP_PIN_MIN = 4;
export const EMP_PIN_MAX = 6;
export const EMP_PIN_RULE = `A clock-in PIN is ${EMP_PIN_MIN} to ${EMP_PIN_MAX} digits.`;

export function normalizeEmployeePin(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  return /^\d+$/.test(s) && s.length >= EMP_PIN_MIN && s.length <= EMP_PIN_MAX ? s : null;
}

/** Wrong tries before a PIN is locked, and for how long. Four digits is
    ten thousand guesses; five a quarter-hour is a year of trying. */
export const PIN_TRIES = 5;
export const PIN_LOCK_MINUTES = 15;

/** Longer than this and an open shift is somebody who went home without
    clocking out, not somebody still working. */
export const STALE_HOURS = 16;

/** The longest stretch an owner may write in by hand. */
export const MAX_SHIFT_HOURS = 24;

const ms = (iso: string) => Date.parse(iso);
const MIN = 60_000;

/** The break that is running, if one is. */
export function openBreak(p: Pick<Punch, "breaks">): Break | null {
  return p.breaks.find((b) => b.end === null) ?? null;
}

/** Where somebody stands, from the shift they have open (or have not). */
export function stateOf(open: Punch | null): ClockState {
  if (!open || open.clockOut !== null || open.missed) return "out";
  return openBreak(open) ? "break" : "in";
}

/** What they may do from there. Clocking out from a break is allowed: a
    break that runs into the end of the day is how days end. */
export function actionsFor(state: ClockState): ClockAction[] {
  if (state === "out") return ["in"];
  if (state === "in") return ["break", "out"];
  return ["resume", "out"];
}

/** Has this open shift run so long that it was plainly never ended? */
export function isStale(p: Punch, now: string): boolean {
  return p.clockOut === null && !p.missed && ms(now) - ms(p.clockIn) > STALE_HOURS * 60 * MIN;
}

/**
 * Minutes on break. A break still running counts up to `end` — the
 * clock-out, or now. A break is only counted for the part of it that lies
 * inside the shift: one written in by hand that starts before the
 * clock-in cannot take off more than was worked.
 */
export function breakMinutes(p: Punch, now: string): number {
  if (p.missed) return 0;
  const from = ms(p.clockIn);
  const to = ms(p.clockOut ?? now);
  let total = 0;
  for (const b of p.breaks) {
    const s = Math.max(ms(b.start), from);
    const e = Math.min(ms(b.end ?? p.clockOut ?? now), to);
    if (e > s) total += e - s;
  }
  return Math.round(total / MIN);
}

/**
 * Minutes worked: in to out, less the breaks. Breaks are unpaid.
 *
 * A missed clock-out counts NOTHING, rather than counting to midnight or
 * to "now": every guess at when somebody left is wrong, and one that pays
 * sixteen hours is wrong expensively. It shows as a shift to fix.
 */
export function workedMinutes(p: Punch, now: string): number {
  if (p.missed) return 0;
  const span = Math.round((ms(p.clockOut ?? now) - ms(p.clockIn)) / MIN);
  return Math.max(0, span - breakMinutes(p, now));
}

/** "7h 30m", "45m", "0m". */
export function hoursText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}

/** Hours as payroll types them: 7.5, 38.25. Two places. */
export function decimalHours(minutes: number): string {
  return (Math.max(0, minutes) / 60).toFixed(2);
}

/**
 * Why a shift written by hand cannot be kept, or null if it can.
 * The same rule on the owner's form and on the server.
 */
export function punchProblem(p: { clockIn: string; clockOut: string | null; breaks: Break[] }, now: string): string | null {
  const start = ms(p.clockIn);
  if (!Number.isFinite(start)) return "Say when the shift started.";
  if (start > ms(now) + 5 * MIN) return "That shift starts in the future.";
  if (p.clockOut === null) return "Say when the shift ended.";
  const end = ms(p.clockOut);
  if (!Number.isFinite(end)) return "Say when the shift ended.";
  if (end <= start) return "That shift ends before it starts.";
  if (end - start > MAX_SHIFT_HOURS * 60 * MIN) return `A shift is at most ${MAX_SHIFT_HOURS} hours. For two days' work, write two shifts.`;
  if (end > ms(now) + 5 * MIN) return "That shift ends in the future.";
  for (const b of p.breaks) {
    const s = ms(b.start);
    const e = b.end === null ? NaN : ms(b.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return "A break needs a start and a later end.";
    if (s < start || e > end) return "A break has to be inside the shift.";
  }
  return null;
}

/** Do two stretches of time share any? Touching ends do not overlap:
    out at 2:00 and back in at 2:00 is two shifts. */
export function overlaps(a: { clockIn: string; clockOut: string | null }, b: { clockIn: string; clockOut: string | null }, now: string): boolean {
  return ms(a.clockIn) < ms(b.clockOut ?? now) && ms(b.clockIn) < ms(a.clockOut ?? now);
}

export interface SheetEntry extends Punch {
  id: string;
  cashierId: string;
  date: string;
  note: string;
  editedBy: string;
}

export interface SheetDay {
  date: string;
  minutes: number;
  entries: (SheetEntry & { minutes: number; breakMin: number; running: boolean; stale: boolean })[];
}

export interface SheetPerson {
  cashierId: string;
  name: string;
  minutes: number;
  /** Shifts with no clock-out, counted as nothing until fixed. */
  toFix: number;
  days: SheetDay[];
}

/**
 * A timesheet: each person's shifts by day, and what they add up to.
 *
 * Everybody on the list is in it, hours or not — a week somebody did not
 * work is an answer, and a name missing from payroll is a question.
 * A shift still running counts up to now and says so.
 */
export function timesheet(people: { id: string; name: string }[], entries: SheetEntry[], now: string): SheetPerson[] {
  return people
    .map((person) => {
      const mine = entries.filter((e) => e.cashierId === person.id).sort((a, b) => ms(a.clockIn) - ms(b.clockIn));
      const days = new Map<string, SheetDay>();
      for (const e of mine) {
        const minutes = workedMinutes(e, now);
        const day = days.get(e.date) ?? { date: e.date, minutes: 0, entries: [] };
        day.minutes += minutes;
        day.entries.push({ ...e, minutes, breakMin: breakMinutes(e, now), running: e.clockOut === null && !e.missed, stale: isStale(e, now) });
        days.set(e.date, day);
      }
      const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
      return {
        cashierId: person.id,
        name: person.name,
        minutes: list.reduce((t, d) => t + d.minutes, 0),
        toFix: mine.filter((e) => e.missed || isStale(e, now)).length,
        days: list,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
