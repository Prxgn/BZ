/** More digits than any count of tickets. No book holds ten thousand. */
const LONGEST_COUNT = 4;

/**
 * Which End box Tab should go to, or null to leave Tab alone.
 *
 * Null at either end of the list, so the keyboard can still get out of it,
 * and null when what is in the box is a barcode: many scanners finish with a
 * Tab of their own, and moving on that would file the scan against the row
 * below the one it was aimed at.
 */
export function tabTarget(typed: string, index: number, count: number, back: boolean): number | null {
  if (index < 0 || typed.length > LONGEST_COUNT) return null;
  const to = index + (back ? -1 : 1);
  return to >= 0 && to < count ? to : null;
}
