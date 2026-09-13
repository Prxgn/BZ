// Future dates shouldn't be enterable. A reading or close-out filed against a
// day that hasn't happened silently skews every report that reads it, and it's
// almost always a mis-tap on a date picker rather than anything deliberate.
//
// The timezone question is the interesting part. The server runs in UTC; a
// store in Pennsylvania is up to five hours behind it. At 8pm local on the
// 8th, UTC has already rolled to the 9th — so a strict server-side "no later
// than UTC today" would be wrong in the other direction for a store ahead of
// UTC, rejecting a close-out for the day they are actually in.
//
// So the two sides do different jobs: the client caps at the user's real local
// date (which it knows exactly), and the server allows one day of slack —
// enough to cover every timezone, still refusing "next week", which is the
// mistake worth catching.

/** Today in the viewer's own timezone, YYYY-MM-DD. */
export function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** True when `date` is after today in the viewer's timezone. */
export function isFutureDate(date: string, today = localToday()): boolean {
  return date > today;
}

/** Never return a date later than today. */
export function clampToToday(date: string, today = localToday()): string {
  return date > today ? today : date;
}

/**
 * Server-side bound: the latest date any record may be filed against.
 * One day past UTC today, so no real timezone is refused its own current day.
 */
export function maxAcceptableDate(now = new Date()): string {
  const d = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function isTooFarAhead(date: string, now = new Date()): boolean {
  return date > maxAcceptableDate(now);
}
