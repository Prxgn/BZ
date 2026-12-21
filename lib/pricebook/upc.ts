/**
 * One barcode, written four ways.
 *
 * A shop's scanner does not emit a single format, and matching barcodes as
 * plain strings quietly fails on all of these:
 *
 *  - UPC-A, twelve digits, which is what most American packaging carries.
 *  - EAN-13, the same number with a leading zero. Plenty of scanners and
 *    almost every European vendor file give the thirteen-digit form.
 *  - The same number after a spreadsheet has eaten the leading zero. Open a
 *    vendor's CSV in Excel, save it, and 012345678905 becomes 12345678905.
 *    This is the most common of the four and the least obvious.
 *  - UPC-E, eight digits, on packs too small for a full barcode. It is not
 *    a truncation; it is a compression with its own expansion rule.
 *
 * All four are the same product. The fix is to compare a canonical form
 * rather than what was typed, and the canonical form retail already has is
 * GTIN-14: every barcode left-padded with zeros to fourteen digits. UPC-A,
 * EAN-13 and the Excel-damaged version all land on the same key.
 *
 * What is stored and shown stays exactly as it was entered. This is only
 * for deciding whether two barcodes are the same product.
 */

/** Just the digits. Scanners and spreadsheets add spaces and hyphens. */
export function upcDigits(raw: unknown): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/**
 * The GTIN check digit: weights of 3 and 1 alternating from the right,
 * summed, then whatever is needed to reach the next multiple of ten.
 */
export function checkDigit(withoutCheck: string): number {
  let sum = 0;
  // Rightmost of the body carries weight 3, then alternating.
  for (let i = withoutCheck.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(withoutCheck[i]) * w;
  }
  return (10 - (sum % 10)) % 10;
}

/** Whether a complete barcode's own last digit agrees with the rest of it. */
export function checkDigitOk(code: string): boolean {
  const d = upcDigits(code);
  if (d.length < 8) return false;
  return checkDigit(d.slice(0, -1)) === Number(d[d.length - 1]);
}

/**
 * UPC-E to UPC-A.
 *
 * Eight digits: a number system digit (0 or 1), six of data, a check digit.
 * The sixth data digit says where the zeros it stands for were taken from,
 * which is why this cannot be done by padding.
 */
export function expandUpcE(code: string): string | null {
  const d = upcDigits(code);
  if (d.length !== 8) return null;
  const ns = d[0];
  if (ns !== "0" && ns !== "1") return null;
  const [a, b, c, e, f, g] = d.slice(1, 7);

  let body: string;
  if (g === "0" || g === "1" || g === "2") body = `${ns}${a}${b}${g}0000${c}${e}${f}`;
  else if (g === "3") body = `${ns}${a}${b}${c}00000${e}${f}`;
  else if (g === "4") body = `${ns}${a}${b}${c}${e}00000${f}`;
  else body = `${ns}${a}${b}${c}${e}${f}0000${g}`;

  // Eleven digits of body; the check digit is the UPC-A's own, recomputed
  // rather than carried over, so a mistyped eighth digit cannot propagate.
  return body + String(checkDigit(body));
}

/**
 * The canonical key for comparing two barcodes, or "" when the input is not
 * one. Never shown to anybody — `upc` keeps whatever was entered.
 */
export function gtin(raw: unknown): string {
  const d = upcDigits(raw);
  if (!d) return "";

  // UPC-E first: eight digits mean compression, not a short barcode.
  if (d.length === 8) {
    const full = expandUpcE(d);
    if (full) return full.padStart(14, "0");
  }

  /* Eleven to fourteen covers UPC-A, EAN-13, ITF-14 and the
     spreadsheet-damaged eleven. Shorter than eleven is a store's own
     internal code, a PLU, or a typo: left alone, compared as itself, so
     two different internal codes never collide by padding. */
  if (d.length >= 11 && d.length <= 14) return d.padStart(14, "0");
  return d;
}

/**
 * The ways this barcode might already be sitting in the price book.
 *
 * Canonical matching is correct but needs every item in hand to do it,
 * which is fine once per invoice and wasteful for a price check somebody
 * does forty times along a shelf. These are the renderings an item is
 * actually stored as — what was typed, and the same digits padded to each
 * ordinary barcode length — so the common case is one indexed lookup.
 *
 * It is a fast path, not the answer: a UPC-A cannot produce the UPC-E it
 * might be stored as, because that is a compression and not a padding. A
 * miss here has to fall back to comparing canonically.
 */
export function upcVariants(raw: unknown): string[] {
  const d = upcDigits(raw);
  if (!d) return [];
  const out = new Set<string>([String(raw ?? ""), d]);
  const trimmed = d.replace(/^0+/, "") || "0";
  for (const len of [11, 12, 13, 14]) {
    if (trimmed.length <= len) out.add(trimmed.padStart(len, "0"));
  }
  out.add(trimmed);
  return [...out].filter(Boolean);
}

/** Whether two barcodes, however written, are the same product. */
export function sameProduct(a: unknown, b: unknown): boolean {
  const ka = gtin(a);
  return ka !== "" && ka === gtin(b);
}
