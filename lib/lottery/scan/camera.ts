/**
 * Reading a ticket barcode with a phone camera.
 *
 * The hardware scanner on the counter fires once per trigger pull. A camera
 * does not: it decodes the same barcode thirty times a second for as long as
 * it is pointed at it, and it will happily decode a DIFFERENT barcode on the
 * same shelf halfway through. Everything in this file exists to turn that
 * stream into the single clean `raw` string the keyboard-wedge scanner would
 * have produced, so that `parseTicketBarcode` and everything downstream of it
 * cannot tell the two apart.
 *
 * The part that matters most is the double read. Lottery books are printed in
 * Interleaved 2 of 5 — every digit count the app knows about is even, which
 * is ITF's defining constraint — and ITF carries no check digit. A camera
 * that catches the edge of a barcode can decode a PREFIX of it as a complete,
 * perfectly valid shorter number. Length alone will not catch that: a short
 * read of a sixteen-digit Pennsylvania barcode can land on fourteen, which is
 * a length Pennsylvania accepts. Two independent frames agreeing is what
 * makes that unlikely rather than merely uncommon, and these are the numbers
 * a store's inventory is counted in.
 */

/** Symbologies worth trying. Lottery books are ITF; the rest cost nothing. */
export const CAMERA_FORMATS = ["itf", "code_128", "code_39", "code_93", "codabar"] as const;

export interface GateResult {
  /** The scan to hand on, or null while the gate is still unconvinced. */
  accepted: string | null;
  /** Why nothing came out, for the hint under the viewfinder. */
  reason: "confirming" | "repeat" | "empty" | null;
}

/** How long the same code stays suppressed after it has been accepted. */
export const REPEAT_MS = 2500;

/**
 * Decide whether a decoded frame is a scan.
 *
 * Deliberately a plain function over explicit state rather than a hook: the
 * rules here are the ones worth testing, and they should be testable without
 * a camera, a browser or a React tree.
 */
export interface GateState {
  /** The value seen on the previous frame, awaiting a second opinion. */
  pending: string | null;
  /** The last value actually handed on, and when. */
  lastAccepted: string | null;
  lastAcceptedAt: number;
}

export function newGateState(): GateState {
  return { pending: null, lastAccepted: null, lastAcceptedAt: 0 };
}

export function offerFrame(state: GateState, decoded: string, now: number): GateResult {
  // Everything downstream counts digits, so the gate does too. A scanner that
  // prefixes a symbology character, or a decoder that hands back the ITF
  // start/stop guard, must not read as a different barcode.
  const digits = String(decoded ?? "").replace(/[^0-9]/g, "");
  if (!digits) {
    state.pending = null;
    return { accepted: null, reason: "empty" };
  }

  // The same book held in front of the lens for a second is one scan, not
  // forty. It can still be scanned again deliberately once the window passes.
  if (digits === state.lastAccepted && now - state.lastAcceptedAt < REPEAT_MS) {
    return { accepted: null, reason: "repeat" };
  }

  // First sighting: hold it and wait for the next frame to agree.
  if (state.pending !== digits) {
    state.pending = digits;
    return { accepted: null, reason: "confirming" };
  }

  // Two frames in a row read the same number. Good enough to spend money on.
  state.pending = null;
  state.lastAccepted = digits;
  state.lastAcceptedAt = now;
  return { accepted: digits, reason: null };
}

/**
 * Which decoder this browser can offer.
 *
 * `BarcodeDetector` is native, fast and free, and Chrome on Android has it.
 * Safari does not, on any iOS version — and a store's phones are not all
 * Android — so a fallback is not optional. "zxing" means we load one.
 */
export type ScanSupport = "native" | "fallback" | "none";

export function scanSupport(win: {
  BarcodeDetector?: unknown;
  isSecureContext?: boolean;
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
}): ScanSupport {
  // getUserMedia is gated on a secure context. On http://<lan-ip> — which is
  // exactly how somebody tests this from a phone on the shop wifi — the
  // camera is simply absent, and saying so beats a permission dialog that
  // never appears.
  const media = win?.navigator?.mediaDevices?.getUserMedia;
  if (!media || win?.isSecureContext === false) return "none";
  return win?.BarcodeDetector ? "native" : "fallback";
}
