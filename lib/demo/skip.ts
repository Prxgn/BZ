/* Stepping back and forward through the sign-in page's guide video.

   Kept apart from the player so the two things that can go wrong are tested
   without a browser: stepping past either end of the clip, and the arrow keys
   being taken from somebody who is typing a password in the box beside it. */

/** How far one press of an arrow, or one tap of a skip button, moves. */
export const SKIP_SECONDS = 5;

/**
 * Where the clip should be after a skip.
 *
 * Never before the start or past the end: a browser asked to seek to a
 * negative time, or beyond the last frame, is left to do whatever it likes,
 * and what Safari likes is to stall. A clip whose length is not known yet
 * (nothing of it has loaded) has no end to hold it to.
 */
export function seekTarget(now: number, by: number, duration: number): number {
  const end = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return Math.min(Math.max(0, now + by), end);
}

export interface ArrowContext {
  /** Focus is in something the arrows already mean something to: a text box, a list. */
  typing: boolean;
  /** Focus is on the player or one of its own buttons. */
  inPlayer: boolean;
  /** The clip is running right now. */
  playing: boolean;
  /** Held with Ctrl, Alt, Shift or the Command key. */
  modified: boolean;
}

/**
 * How many seconds an arrow key should move the clip, or 0 to leave the key
 * alone.
 *
 * The player shares its page with the sign-in box. The arrows belong to the
 * clip when somebody is plainly using it, which is when it is playing or
 * when focus is on it, and to the text box whenever the cursor is in one,
 * whatever the clip is doing: moving the caret through a username must never
 * scrub a video.
 */
export function arrowSkip(key: string, at: ArrowContext): number {
  if (at.modified || at.typing) return 0;
  if (!at.inPlayer && !at.playing) return 0;
  if (key === "ArrowRight") return SKIP_SECONDS;
  if (key === "ArrowLeft") return -SKIP_SECONDS;
  return 0;
}
