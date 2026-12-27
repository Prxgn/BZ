/**
 * Which days have something on them.
 *
 * The strip of days on Daily was ten identical chips: nothing said which
 * days had been done and which had been skipped, so catching up on a week
 * meant opening every day to find the empty one. A day with something
 * recorded on it is now drawn a shade darker.
 *
 * This is the part with no database in it: what a window of days is, and
 * how wide one may be.
 */

/** The four tabs of Daily, each with its own idea of a day being done. */
export const DAY_KINDS = ["sale", "purchase", "expense", "fuel"] as const;
export type DayKind = (typeof DAY_KINDS)[number];
export type DaysWith = Record<DayKind, string[]>;

export const NO_DAYS: DaysWith = { sale: [], purchase: [], expense: [], fuel: [] };

/** The widest window answered. The strip shows ten days; this leaves room
    for a month's view without letting one request read a store's history. */
export const MAX_DAY_WINDOW = 62;

/** A real calendar day, written the one way the app stores them. */
export function isIsoDay(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = new Date(`${x}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === x;
}

/** The window asked for, if it is one: two real days, in order, not too far apart. */
export function dayWindow(from: unknown, to: unknown): { from: string; to: string } | null {
  if (!isIsoDay(from) || !isIsoDay(to) || from > to) return null;
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  return days <= MAX_DAY_WINDOW ? { from, to } : null;
}

/** Each day once, in order, whatever came back from however many tables. */
export function daysOf(...rows: readonly { date: string }[][]): string[] {
  return [...new Set(rows.flat().map((r) => r.date))].sort();
}

/** What came back from the server, trusted no further than its shape. */
export function readDaysWith(body: unknown): DaysWith {
  const b = (body ?? {}) as Record<string, unknown>;
  const list = (k: DayKind) => (Array.isArray(b[k]) ? (b[k] as unknown[]).filter(isIsoDay) : []);
  return { sale: list("sale"), purchase: list("purchase"), expense: list("expense"), fuel: list("fuel") };
}
