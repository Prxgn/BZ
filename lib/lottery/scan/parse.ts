import type { LotteryStateCode } from "../types";
import { SCAN_PROFILES, effectiveProfile, profileForDigits, type CalibratedProfile, type LayoutMap } from "./profiles";

export interface ParsedTicketScan {
  raw: string;
  digits: string;
  gameNumber: string;
  packNumber: string;
  ticketNumber: number;
  stateLabel: string;
  confirmed: boolean;
}

// Pulls the printed game/pack/ticket-in-pack number out of a raw scanner
// capture. Returns null (rather than a best-effort guess) when the digit
// count doesn't match the store's state profile — a wrong-length read is
// far more likely to be a bad scan or a different barcode entirely than a
// tolerable variation, and this data feeds financial reconciliation.
export function parseTicketBarcode(
  raw: string,
  state: LotteryStateCode,
  calibration?: CalibratedProfile | null
): ParsedTicketScan | null {
  const profile = calibration ? effectiveProfile(state, calibration) : (SCAN_PROFILES[state] ?? SCAN_PROFILES.OTHER);
  const digits = raw.replace(/[^0-9]/g, "");
  // The printed identifier is a PREFIX of what the barcode carries, not the
  // whole of it. A real Pennsylvania ticket prints 1801-0010769-080 — fourteen
  // digits — and its barcode scans as sixteen: those two extra digits are a
  // validation suffix the lottery encodes but doesn't print. Demanding an
  // exact length refused every genuine scan.
  if (digits.length < profile.totalDigits) return null;
  // Too much left over isn't a suffix — it's a different barcode. The
  // allowance is the state's own: New Jersey encodes ten unprinted digits,
  // Pennsylvania two, and a single shared number cannot be right for both.
  if (digits.length - profile.totalDigits > profile.suffixDigits) return null;

  const gameNumber = digits.slice(0, profile.gameDigits);
  const packNumber = digits.slice(profile.gameDigits, profile.gameDigits + profile.packDigits);
  // Bounded on both sides. Slicing to the end swept the suffix into the ticket
  // number — 080 became 08053, which is past the end of any book and would
  // have been rejected as an impossible reading.
  const ticketStart = profile.gameDigits + profile.packDigits;
  const ticketNumber = Number(digits.slice(ticketStart, ticketStart + profile.ticketDigits));

  return { raw, digits, gameNumber, packNumber, ticketNumber, stateLabel: profile.label, confirmed: profile.confirmed };
}

export interface ScanBook {
  bookNumber: string;
  gameNumber: string;
  packNumber: string;
}

/** The same game, whether or not somebody typed its leading zeros. */
export function sameGame(a: string, b: string): boolean {
  const bare = (s: string) => s.trim().replace(/^0+(?=\d)/, "");
  return bare(a) === bare(b);
}

/**
 * What to file a scanned book under.
 *
 * The pack number, because that is what is on the ticket — unless a book of
 * ANOTHER game already has it. Packs are numbered per game, so two games
 * reaching the same pack is ordinary, and a book number is unique across the
 * whole store. The second one was refused as "already on file" while sitting
 * unfiled in somebody's hand. Pass the removed books too: their rows still
 * hold their numbers.
 */
export function bookNumberForScan(
  books: Pick<ScanBook, "bookNumber" | "gameNumber">[],
  gameNumber: string,
  packNumber: string
): string {
  const taken = books.some((b) => b.bookNumber === packNumber && b.gameNumber && !sameGame(b.gameNumber, gameNumber));
  return taken ? `${gameNumber}-${packNumber}` : packNumber;
}

export interface ResolvedScan extends ParsedTicketScan {
  /** How the split was determined. */
  via: "profile" | "book-match";
  /** The book this scan belongs to, when it could be identified. */
  bookNumber: string | null;
}

/**
 * Turn a raw scan into game/pack/ticket, falling back to the books already on
 * file when the state's digit layout doesn't fit.
 *
 * Only Florida's layout is confirmed; the others are best guesses, and a
 * strict length check turns every scan in an uncalibrated state into "didn't
 * match the format" with no way forward. But the layout doesn't actually have
 * to be known in advance: if a book on file has a pack number, and that pack
 * number appears inside the scanned digits, the book is identified and the
 * digits after it are the ticket count. That works in any state, and it turns
 * the first successful scan into calibration data.
 */
export function resolveTicketScan(
  raw: string,
  state: LotteryStateCode,
  books: ScanBook[],
  calibration?: CalibratedProfile | null,
  layouts: LayoutMap = {}
): ResolvedScan | null {
  const digits = raw.replace(/[^0-9]/g, "");
  // Whatever length arrived, use the layout the store has learned for it.
  // Falling back to a single global profile is what made a store with two
  // ticket lengths permanently broken for one of them.
  const forLength = profileForDigits(state, digits.length, layouts, calibration);
  const profile = forLength ?? effectiveProfile(state, calibration);

  const byProfile = forLength
    ? (() => {
        const gameNumber = digits.slice(0, forLength.gameDigits);
        const packNumber = digits.slice(forLength.gameDigits, forLength.gameDigits + forLength.packDigits);
        // Bounded slice: anything past the printed identifier is a validation
        // suffix, not part of the ticket number.
        const start = forLength.gameDigits + forLength.packDigits;
        const ticketNumber = Number(digits.slice(start, start + forLength.ticketDigits));
        return { raw, digits, gameNumber, packNumber, ticketNumber, stateLabel: forLength.label, confirmed: forLength.confirmed };
      })()
    : null;
  if (byProfile) {
    const hit = books.find((b) => b.gameNumber === byProfile.gameNumber && b.packNumber === byProfile.packNumber);
    // A profile parse that also identifies a real book is the strongest
    // possible signal — take it.
    if (hit) return { ...byProfile, via: "profile", bookNumber: hit.bookNumber };
  }

  // Longest match wins: game+pack together is a far more specific hit than a
  // pack number that might coincidentally appear in a longer string.
  let best: { book: ScanBook; at: number; len: number } | null = null;
  for (const b of books) {
    if (!b.packNumber) continue;
    /* The ticket has already said which game it is, so a book of another
       game is not a match however well its pack number fits. Packs are
       numbered per game: without this, a new book of 1801 was taken for the
       book of 1796 with the same pack, and its count was written there.
       A book with no game on file can still be found by pack alone. */
    if (byProfile && b.gameNumber && !sameGame(b.gameNumber, byProfile.gameNumber)) continue;
    for (const key of [`${b.gameNumber}${b.packNumber}`, b.packNumber]) {
      if (key.length < 4) continue; // too short to identify anything
      const at = digits.indexOf(key);
      if (at < 0) continue;
      if (!best || key.length > best.len) best = { book: b, at, len: key.length };
      break;
    }
  }

  if (best) {
    const after = digits.slice(best.at + best.len);
    // Trailing digits after the pack are the ticket-in-pack count. If the
    // barcode carries nothing after it, fall back to the profile's field width
    // taken from the end of the string.
    const tail = after.length > 0 ? after : digits.slice(-profile.ticketDigits);
    // Where the layout and the book agree on the pack, the layout knows how
    // wide the ticket number is. The tail does not: it runs on into the
    // validation digits, and ticket 7 came out as 753.
    const ticketNumber =
      byProfile && byProfile.packNumber === best.book.packNumber ? byProfile.ticketNumber : Number(tail);
    if (Number.isFinite(ticketNumber)) {
      return {
        raw,
        digits,
        gameNumber: best.book.gameNumber,
        packNumber: best.book.packNumber,
        ticketNumber,
        stateLabel: profile.label,
        confirmed: profile.confirmed,
        via: "book-match",
        bookNumber: best.book.bookNumber,
      };
    }
  }

  // Profile parse with no matching book still beats nothing — it's how a book
  // that has never been scanned gets adopted.
  if (byProfile) return { ...byProfile, via: "profile", bookNumber: null };
  return null;
}
