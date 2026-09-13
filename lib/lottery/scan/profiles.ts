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
}

// FL: tickets print a 12-digit number "GGG-PPPPPP-TTT" (3-digit game +
// 6-digit pack + 3-digit ticket-in-pack) above the barcode — documented on
// the back of Florida Scratch-Off tickets.
// GA: same vendor family (Scientific Games / Pollard) as FL; no
// GA-specific digit count is publicly documented, so this starts from the
// same 12-digit layout pending a real scan to confirm.
// NJ: the New Jersey Lottery doesn't publish the retailer barcode layout
// either, so this starts from the common 12-digit shape. Calibrate it from a
// real ticket under Setup > Scanner rather than trusting this default.
// PA: confirmed against a real ticket — a Jurassic Park $10 scratch-off
// printed "1747-0017880-059", and the ticket back names GAME 1747. That's
// 4-digit game + 7-digit pack + 3-digit ticket = the 14 digits 61 Pa. Code
// § 819 specifies. The earlier 3/8/3 guess had the total right and the split
// wrong, which is the worst kind of wrong: every scan parses, and every one
// files against a pack that doesn't exist.
export const SCAN_PROFILES: Record<LotteryStateCode, ScanProfile> = {
  FL: { label: "Florida", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: true },
  GA: { label: "Georgia", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false },
  NJ: { label: "New Jersey", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false },
  PA: { label: "Pennsylvania", totalDigits: 14, gameDigits: 4, packDigits: 7, ticketDigits: 3, confirmed: true },
  OTHER: { label: "Other", totalDigits: 12, gameDigits: 3, packDigits: 6, ticketDigits: 3, confirmed: false },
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
  // A calibration whose parts don't add up to the whole would silently
  // mis-slice every scan; fall back rather than trust it.
  if (cal.scanGameDigits + cal.scanPackDigits + cal.scanTicketDigits !== cal.scanTotalDigits) return base;

  return {
    label: base.label,
    totalDigits: cal.scanTotalDigits,
    gameDigits: cal.scanGameDigits,
    packDigits: cal.scanPackDigits,
    ticketDigits: cal.scanTicketDigits,
    // Calibrated against a real ticket from this store — the strongest
    // confirmation available.
    confirmed: true,
  };
}

/**
 * Work out the digit split from a scan plus what's printed on the ticket.
 * Returns null when the printed values can't be located in the scanned digits,
 * which means the ticket was mis-typed or the scan wasn't the ticket barcode.
 */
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
 * How many unprinted digits a barcode may carry after the printed identifier.
 *
 * Pennsylvania encodes two. Allowing an unbounded suffix would mean a layout
 * "fits" almost any longer scan — a 12-digit Florida split would happily claim
 * an 18-digit barcode from something else entirely, and a half-typed
 * calibration would look like a valid prefix. Four is comfortably above every
 * suffix observed and still narrow enough to reject a different format.
 */
export const MAX_SUFFIX_DIGITS = 4;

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
    return { label: base.label, totalDigits: gameDigits + packDigits + ticketDigits, gameDigits, packDigits, ticketDigits, confirmed: true };
  }

  // A layout is usable whenever it FITS the scan, because the identifier sits
  // at the front and anything after it is a suffix to ignore. Requiring an
  // exact match is what made a 16-digit barcode of a 14-digit ticket look like
  // an unknown format.
  const fits = (p: ScanProfile) =>
    p.totalDigits <= digitCount && digitCount - p.totalDigits <= MAX_SUFFIX_DIGITS;

  const fromLegacy = legacy ? effectiveProfile(state, legacy) : null;
  if (fromLegacy && fits(fromLegacy)) return fromLegacy;

  if (fits(base)) return base;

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
