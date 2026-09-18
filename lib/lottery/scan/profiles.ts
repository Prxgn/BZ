import type { LotteryStateCode } from "../types";

export interface ScanProfile {
  label: string;
  totalDigits: number;
  gameDigits: number;
  packDigits: number;
  ticketDigits: number;
  // Whether this exact digit split has been verified against a real
  // scanned ticket, vs. a best-guess default pending calibration. No state
  // lottery publishes the retailer barcode's byte-level format (confirmed
  // for FL/GA/PA — it's explicitly deferred to internal "standards on
  // file"), so anything not calibrated against a real scan should be
  // treated as a starting point, not a guarantee.
  confirmed: boolean;
  /**
   * How many unprinted validation digits this state's barcode carries after
   * the printed identifier.
   *
   * This has to be per-state, not one global number. New Jersey encodes ten
   * — a real ticket printing 01990-092344-001 scans as twenty-four digits —
   * while Pennsylvania encodes two. A single cap generous enough for NJ would
   * let Florida's twelve-digit layout claim a twenty-two-digit barcode from
   * something else entirely, and a cap tight enough for PA rejects NJ
   * outright, which is exactly the bug this replaced.
   */
  suffixDigits: number;
}

// FL: tickets print a 12-digit number "GGG-PPPPPP-TTT" (3-digit game +
// 6-digit pack + 3-digit ticket-in-pack) above the barcode — documented on
// the back of Florida Scratch-Off tickets.
// GA: confirmed against a real ticket. A Georgia crossword scratch-off
// printed "1898-0042582-058 (041)" — 4-digit game + 7-digit pack + 3-digit
// ticket, the same shape as Pennsylvania rather than Florida.
//
// The old 12-digit 3/6/3 guess came from GA sharing a vendor family with FL,
// and it failed in the quiet way: twelve digits still FIT a fourteen-digit
// scan with two left over, so nothing was refused and nothing was flagged.
// The ticket above silently became game 189, pack 800425, ticket 820, and
// the book was filed under 189-800425 — a pack that does not exist, with a
// ticket number past the end of any book. A guess that parses is worse than
// one that refuses.
// NJ: confirmed against a real ticket. A New Jersey scratch-off printed
// "01990-092344-001 (029)" and its barcode scanned as the twenty-four digits
// 019900923440011396954702 — so the printed identifier is the first fourteen
// (5-digit game + 6-digit pack + 3-digit ticket, which is how the ticket
// itself groups them) and the remaining ten are an unprinted validation
// number. The previous 12-digit 3/6/3 guess sliced that same scan into
// game 019, pack 900923, ticket 440: every field wrong, and nothing on the
// ticket to match it against.
//
// Worth re-checking against a second NJ ticket from a different game. If the
// fifth digit turns out to be constant across games it belongs to the pack
// rather than the game, and this is 4/7/3 like Pennsylvania. Every NJ ticket
// seen so far groups it with the game, and the app asks for the numbers "as
// printed", so that is what this follows.
// PA: confirmed against a real ticket — a Jurassic Park $10 scratch-off
// printed "1747-0017880-059", and the ticket back names GAME 1747. That's
// 4-digit game + 7-digit pack + 3-digit ticket = the 14 digits 61 Pa. Code
// § 819 specifies. The earlier 3/8/3 guess had the total right and the split
// wrong, which is the worst kind of wrong: every scan parses, and every one
// files against a pack that doesn't exist.
export const SCAN_PROFILES: Record<LotteryStateCode, ScanProfile> = {
  FL: { label: "Florida", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: true, suffixDigits: 4 },
  GA: { label: "Georgia", totalDigits: 14, gameDigits: 4, packDigits: 7, ticketDigits: 3, confirmed: true, suffixDigits: 4 },
  // IL: no ticket read clearly enough to calibrate from yet.
  IL: { label: "Illinois", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false, suffixDigits: 4 },
  // KY: a void sample ticket reads "851-VOID04-0-099" with GAME / PACK /
  // TICKET labelled beneath it — three labels over FOUR groups, and the pack
  // field carries the letters VOID04 rather than digits. So the game is 851
  // (the ticket face says KY-851) but the pack width is genuinely unknown:
  // the lone "0" is either the last digit of a 7-digit pack or a separate
  // check digit, and a void sample cannot settle which. Left unconfirmed
  // rather than guessed, which means it prompts once and learns the truth.
  KY: { label: "Kentucky", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false, suffixDigits: 4 },
  NJ: { label: "New Jersey", totalDigits: 14, gameDigits: 5, packDigits: 6, ticketDigits: 3, confirmed: true, suffixDigits: 10 },
  PA: { label: "Pennsylvania", totalDigits: 14, gameDigits: 4, packDigits: 7, ticketDigits: 3, confirmed: true, suffixDigits: 4 },
  // The unknown state keeps the NARROWEST allowance, not the widest. A
  // generous one here sounds helpful and is the opposite: it lets the generic
  // 3/6/3 guess claim a scan of any length, slicing at an invented boundary
  // and filing sales against a pack that does not exist. A store here should
  // be asked once and then have its real layout learned, which the layout map
  // handles at whatever suffix length its tickets actually carry.
  OTHER: { label: "Other", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false, suffixDigits: 4 },
};

/**
 * A layout the store worked out from one of its own tickets.
 *
 * No state lottery publishes the retailer barcode's digit split, so shipping a
 * guess per state means every uncalibrated state is a coin flip. Letting the
 * store derive the split once from a ticket it's holding beats guessing on its
 * behalf — and it makes states nobody has profiled work on day one.
 */
export interface CalibratedProfile {
  scanTotalDigits: number | null;
  scanGameDigits: number | null;
  scanPackDigits: number | null;
  scanTicketDigits: number | null;
}

export function effectiveProfile(state: string, cal?: CalibratedProfile | null): ScanProfile {
  const base = SCAN_PROFILES[state as keyof typeof SCAN_PROFILES] ?? SCAN_PROFILES.OTHER;
  if (
    !cal ||
    cal.scanTotalDigits === null ||
    cal.scanGameDigits === null ||
    cal.scanPackDigits === null ||
    cal.scanTicketDigits === null
  ) {
    return base;
  }
  const printed = cal.scanGameDigits + cal.scanPackDigits + cal.scanTicketDigits;
  // Parts that read past the end of the scan would mis-slice every ticket, so
  // that is still refused. Parts that fall SHORT of it are normal, though —
  // scanTotalDigits is the length of the whole barcode and the printed
  // identifier is only its prefix. Demanding the two match exactly is what
  // made a calibration taken from a New Jersey ticket unusable: NJ prints
  // fourteen digits and scans twenty-four, so every such calibration was
  // thrown away and the state's wrong default used instead.
  if (printed > cal.scanTotalDigits) return base;
  const suffixDigits = cal.scanTotalDigits - printed;
  if (suffixDigits > MAX_SUFFIX_DIGITS) return base;

  return {
    label: base.label,
    totalDigits: printed,
    gameDigits: cal.scanGameDigits,
    packDigits: cal.scanPackDigits,
    ticketDigits: cal.scanTicketDigits,
    // Calibrated against a real ticket from this store — the strongest
    // confirmation available.
    confirmed: true,
    suffixDigits,
  };
}

/**
 * Work out the digit split from a scan plus what's printed on the ticket.
 * Returns null when the printed values can't be located in the scanned digits,
 * which means the ticket was mis-typed or the scan wasn't the ticket barcode.
 */
/**
 * The narrowest each printed field can plausibly be.
 *
 * Taken from the formats confirmed against real tickets — Florida 3/6/3,
 * Pennsylvania 4/7/3, New Jersey 5/6/3 — with room to spare underneath. These
 * exist to reject a partly-typed calibration, which is otherwise
 * indistinguishable from a format carrying a long validation suffix.
 */
export const MIN_GAME_DIGITS = 3;
export const MIN_PACK_DIGITS = 5;
export const MIN_TICKET_DIGITS = 2;

export function deriveProfile(
  digits: string,
  game: string,
  pack: string,
  ticket: string
): CalibratedProfile | null {
  if (!/^\d+$/.test(digits)) return null;
  const g = game.trim();
  const p = pack.trim();
  const t = ticket.trim();
  if (!g || !p || !t) return null;

  // The three fields must appear in order at the START of the barcode. They
  // need not account for all of it — a validation suffix after the printed
  // number is normal — but nothing may be skipped or reordered.
  // Implausibly narrow fields are a half-typed calibration, not a real
  // layout. This used to be caught by the suffix cap: "12"/"345"/"678" left
  // six digits unaccounted for, which the old limit of four refused. New
  // Jersey legitimately carries a ten-digit suffix, so that length argument
  // no longer separates the two — and bounding the field widths is a better
  // test anyway, because it says what a lottery number actually looks like.
  // Every confirmed format is game 3-5, pack 6-7, ticket 3.
  if (g.length < MIN_GAME_DIGITS || p.length < MIN_PACK_DIGITS || t.length < MIN_TICKET_DIGITS) return null;

  const combined = g + p + t;
  if (!digits.startsWith(combined)) return null;
  // Leaving a long tail unaccounted for means the numbers are partial, not
  // that the barcode has a suffix.
  if (digits.length - combined.length > MAX_SUFFIX_DIGITS) return null;

  return {
    scanTotalDigits: digits.length,
    scanGameDigits: g.length,
    scanPackDigits: p.length,
    scanTicketDigits: t.length,
  };
}

/* ---------------------------------------------------------
   Learned layouts, per digit length.
--------------------------------------------------------- */
// A single global layout can only ever fit one ticket length, and a store
// carries stock from more than one vendor — 12-digit books alongside 14-digit
// ones is ordinary. So layouts are keyed by how many digits the barcode has,
// and each length is learned once from a real ticket and then just works.
export type LayoutMap = Record<string, [number, number, number]>;

/**
 * The ceiling on unprinted digits any barcode may carry after the printed
 * identifier, across every state.
 *
 * Per-state allowances live on each ScanProfile and are what parsing actually
 * uses; this is the outer bound for a layout LEARNED from a ticket, where the
 * state is not part of the stored record.
 *
 * It was four, which was wrong and not conservatively wrong. Pennsylvania
 * encodes two, so four looked like comfortable headroom — but New Jersey
 * encodes ten, and a real NJ ticket therefore could not be taught at all:
 * deriveProfile refused the calibration, learnLayout returned null, and the
 * "a manager can teach it under Setup > Scanner" prompt reappeared on every
 * single scan with no way to ever dismiss it.
 *
 * Twelve covers NJ with headroom. The protection against a layout claiming an
 * unrelated barcode does not really come from this number anyway — it comes
 * from requiring the typed game, pack and ticket to appear in that order at
 * the very start of the scanned digits, which a different format will not do.
 */
export const MAX_SUFFIX_DIGITS = 12;

export function parseLayouts(raw: string | null | undefined): LayoutMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: LayoutMap = {};
    for (const [len, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(v) || v.length !== 3) continue;
      const [g, p, t] = v.map((n) => Math.round(Number(n)));
      const total = Number(len);
      // The three parts must FIT inside the scan; they needn't fill it, since
      // barcodes commonly carry a validation suffix after the printed number.
      // A split larger than the scan would read past the end, so that's still
      // refused.
      if (![g, p, t, total].every((n) => Number.isFinite(n) && n > 0)) continue;
      if (g + p + t > total) continue;
      if (total - (g + p + t) > MAX_SUFFIX_DIGITS) continue;
      out[String(total)] = [g, p, t];
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeLayouts(map: LayoutMap): string {
  return JSON.stringify(map);
}

/** Record what a real ticket of this length turned out to look like. */
export function learnLayout(map: LayoutMap, digits: string, game: string, pack: string, ticket: string): LayoutMap | null {
  const derived = deriveProfile(digits, game, pack, ticket);
  if (!derived) return null;
  return {
    ...map,
    [String(derived.scanTotalDigits)]: [
      derived.scanGameDigits as number,
      derived.scanPackDigits as number,
      derived.scanTicketDigits as number,
    ],
  };
}

/**
 * The layout to use for a scan of this length.
 *
 * Order matters: a length the store has actually taught it beats the legacy
 * single-layout calibration, which beats the state's published guess. Anything
 * learned is `confirmed` — it came from a ticket someone was holding.
 */
export function profileForDigits(
  state: string,
  digitCount: number,
  layouts: LayoutMap,
  legacy?: CalibratedProfile | null
): ScanProfile | null {
  const base = SCAN_PROFILES[state as keyof typeof SCAN_PROFILES] ?? SCAN_PROFILES.OTHER;

  const learned = layouts[String(digitCount)];
  if (learned) {
    const [gameDigits, packDigits, ticketDigits] = learned;
    const printed = gameDigits + packDigits + ticketDigits;
    // Keyed by the exact scan length, so the suffix is simply whatever this
    // length has left over once the identifier is taken off the front.
    return {
      label: base.label,
      totalDigits: printed,
      gameDigits,
      packDigits,
      ticketDigits,
      confirmed: true,
      suffixDigits: digitCount - printed,
    };
  }

  // A layout is usable whenever it FITS the scan, because the identifier sits
  // at the front and anything after it is a suffix to ignore. Requiring an
  // exact match is what made a 16-digit barcode of a 14-digit ticket look like
  // an unknown format.
  // Each state's own suffix allowance, not one global tolerance. Florida's
  // twelve-digit layout must not claim a twenty-two-digit barcode just
  // because New Jersey's tickets happen to be long.
  const fits = (p: ScanProfile) =>
    p.totalDigits <= digitCount && digitCount - p.totalDigits <= p.suffixDigits;

  const fromLegacy = legacy ? effectiveProfile(state, legacy) : null;
  if (fromLegacy && fits(fromLegacy)) return fromLegacy;

  // An UNCONFIRMED layout is never used to parse. This is the lesson Georgia
  // taught: its unverified 12-digit 3/6/3 guess still fitted a real 14-digit
  // Georgia barcode with two digits to spare, so every scan parsed, none was
  // flagged, and every book was filed under a pack that does not exist. A
  // guess that refuses costs one prompt and then gets taught the truth; a
  // guess that parses corrupts the books silently.
  //
  // Confirmed layouts still apply, as do anything learned or calibrated —
  // those came from a ticket someone was holding.
  if (base.confirmed && fits(base)) return base;

  // No layout for this length. The caller asks rather than guessing — a wrong
  // split files sales against the wrong pack, which is worse than a prompt.
  return null;
}

/**
 * True when a scan looks like a retail UPC rather than a lottery ticket.
 *
 * Scratch-off tickets carry two barcodes: the ticket number, and a UPC-A for
 * the till. Scanning the wrong one is an easy mistake — they're inches apart —
 * and without this the app would treat the UPC as an unknown ticket format and
 * cheerfully learn a layout from it, mis-slicing every real ticket afterwards.
 *
 * The check digit alone is NOT enough to decide. A 12-digit lottery ticket
 * passes the mod-10 test by coincidence roughly one time in ten — so for
 * Florida and Georgia, whose tickets are 12 digits, this test on its own would
 * reject about a tenth of every genuine scan. It therefore only applies when a
 * 12-digit number isn't a ticket length this store actually uses, which the
 * caller decides.
 */
export function looksLikeRetailBarcode(digits: string, twelveIsATicketLength: boolean): boolean {
  if (twelveIsATicketLength) return false;
  if (digits.length !== 12 || !/^\d{12}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === Number(digits[11]);
}
