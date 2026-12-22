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

/**
 * What the camera is looking for, which is not the same in both places it
 * is used.
 *
 * A lottery book is printed in Interleaved 2 of 5. A tin of beans is not —
 * it carries UPC-A or EAN-13, which are different symbologies entirely. A
 * reader told to look for ITF cannot read a UPC no matter how well it is
 * held, and that is not a tuning problem but a flat impossibility: the
 * price book's camera was given the lottery's list and so could never have
 * read a single product.
 *
 * Each list leads with what that screen actually exists to read, and
 * carries the others because they cost nothing to try.
 */
export const LOTTERY_FORMATS = ["itf", "code_128", "code_39", "code_93", "codabar"] as const;

/* Retail, and everything a shop actually has on its shelves.
 
   UPC-A and EAN-13 are the same number in two renderings and both turn
   up; UPC-E is the compressed one on a small pack and EAN-8 the short
   European equivalent. GS1 DataBar is the one people forget — it is what
   is on loose produce, on small items with no room for a full barcode,
   and on coupons, and a reader not told about it walks straight past a
   whole aisle. ITF-14 and GS1-128 are case codes in the stockroom for the
   very same products, and Code 39 is what older shelf-label printers put
   out.
 
   The browser's own detector has no DataBar in its list at all, so those
   two drop out of the native set on their own and are read by the
   library instead. Nothing has to know that here: the native path keeps
   whatever the browser admits to supporting. */
export const PRODUCT_FORMATS = [
  "ean_13",
  "upc_a",
  "upc_e",
  "ean_8",
  "databar",
  "databar_expanded",
  "itf",
  "code_128",
  "code_39",
] as const;

/** Kept for callers that predate the split; the lottery is the default. */
export const CAMERA_FORMATS = LOTTERY_FORMATS;

export type ScanKind = "lottery" | "product";

/** The symbologies, and the one that must be there, for each screen. */
export function formatsFor(kind: ScanKind): { all: readonly string[]; required: string } {
  return kind === "product"
    ? { all: PRODUCT_FORMATS, required: "ean_13" }
    : { all: LOTTERY_FORMATS, required: "itf" };
}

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
 * Which of a phone's rear cameras to read a barcode with.
 *
 * A laptop has one camera and none of this matters, which is why the
 * scanner worked on a Mac and not on a phone. A phone has three or four,
 * and `facingMode: "environment"` does not pick between them — it hands
 * back whatever the browser considers the back camera, which is usually
 * a VIRTUAL device that switches lens as the subject moves.
 *
 * Both of its habits are fatal here. It starts on the ultra-wide, whose
 * focus is fixed and whose minimum focus distance is further away than
 * anybody holds a lottery book — so the barcode is a blur at the distance
 * it is actually read at. And it changes lens mid-scan, which refocuses,
 * so the frames either side of the switch are soft. A barcode reader
 * needs the plain wide camera, held still, and nothing else.
 *
 * Labels are the only thing distinguishing them, they differ by platform,
 * and they are empty until camera permission has been granted — so this
 * runs after the first stream is open, not before.
 *
 * iOS offers "Back Camera" (the single wide lens, what is wanted),
 * alongside "Back Dual Wide Camera" and "Back Triple Camera" (the
 * switching ones) and "Back Ultra Wide Camera". Android labels its own
 * "camera2 0, facing back" and so on, where 0 is conventionally the main
 * sensor, and newer ones name the lens outright.
 */
const BACK = /back|rear|environment|facing back/i;
/* Lenses that are wrong for a barcode a hand's width away: the ultra-wide
   cannot focus that close, the telephoto cannot either, and the
   dual/triple/virtual devices are the ones that switch. "Wide" alone is
   not here — on iOS the plain back camera is a wide lens and is exactly
   what is wanted; only "ultra wide" is a problem. */
const WRONG_LENS = /ultra|telephoto|tele\b|macro|depth|dual|triple|virtual/i;

export function pickCamera(devices: { deviceId: string; kind: string; label: string }[]): string | null {
  const backs = devices.filter((d) => d.kind === "videoinput" && BACK.test(d.label));
  if (backs.length === 0) return null;

  // iOS names the one we want exactly, and it is never the right answer
  // to guess past it.
  const plain = backs.find((d) => /^back camera$/i.test(d.label.trim()));
  if (plain) return plain.deviceId;

  /* Drop the lenses we know are wrong, unless that leaves nothing — a
     phone that only offers an ultra-wide is still better than no
     camera. */
  const usable = backs.filter((d) => !WRONG_LENS.test(d.label));
  const pool = usable.length > 0 ? usable : backs;

  /* Android labels its cameras "camera2 N, facing back" and says nothing
     about the lens, so the index is all there is: zero is the main
     sensor by convention, and a convention beats whatever order
     enumerateDevices happened to return. Unnumbered labels all score the
     same and a stable sort leaves them in the order given. */
  const index = (d: { label: string }) => Number(/camera2 (\d+)/i.exec(d.label)?.[1] ?? 99);
  return [...pool].sort((a, b) => index(a) - index(b))[0].deviceId;
}

/**
 * Which decoder this browser can offer.
 *
 * `BarcodeDetector` is native, fast and free, and Chrome on Android has it.
 * Safari does not, on any iOS version — and a store's phones are not all
 * Android — so a fallback is not optional. "zxing" means we load one.
 */
export type ScanSupport = "native" | "fallback" | "none";

/* The band crop used to live here: the scanner read a strip across the
   middle of the frame rather than all of it, because a strip is quicker.
   It is gone, and the reason is worth keeping.

   Cropping is what made the camera ask to be lined up — "fill the box" —
   which is not how a scanner behaves and not how anybody holds a phone
   over a shelf. It also quietly prevented the case it most needed to
   handle: a ticket lying at an angle, or on its side, is cut in half by a
   horizontal band, and the reader's own rotation retry cannot recover a
   barcode that was sliced before it ever saw it.

   Reading the whole frame costs more per attempt. That became affordable
   when each attempt started waiting for the last one to finish instead of
   stacking up behind a timer. */

/**
 * The angles to try a frame at.
 *
 * This is the difference between reading a barcode and reading a QR code,
 * and it is worth being clear about why one is harder than the other.
 *
 * A QR code carries three finder patterns — the squares in its corners —
 * so a decoder can find the symbol anywhere in a picture and work out
 * which way up it is before reading a single bit. A 1-D barcode has
 * nothing of the kind. It is read by sweeping straight rows across the
 * picture and hoping a row happens to cross every bar in order, which
 * means the reader is not finding the barcode so much as bumping into it.
 *
 * A row crossing a tilted barcode still gets the bars in the right order
 * and in the right relative widths, so a little tilt is free. But the row
 * leaves through the long edge before reaching the end once the tilt
 * passes roughly height-over-length — about 12 degrees for a lottery
 * book, which is a long, short barcode. Measured against this library:
 * reliable to 10 degrees, to 20 for a taller symbol, then nothing until
 * the frame is square on again.
 *
 * So the frame is turned instead, and the gap between angles is set by
 * what the reader tolerates either side of each one. Thirty degrees
 * apart was the first guess and it left holes: the tolerance measured on
 * a clean rendering shrinks once a frame has been resampled, which every
 * turned frame has been. Twenty degrees apart leaves at most ten to make
 * up, which is inside the tolerance of even the short, wide barcode on a
 * lottery book.
 *
 * Straight on and sideways come first because that is what nearly every
 * ticket is, and the first angle that reads wins — so the obliques cost
 * nothing on the frames that were going to read anyway, and only cost
 * time on frames with no barcode in them at all.
 */
export const SCAN_ANGLES = [0, 90, 20, 110, 40, 130, 60, 150, 80, 160] as const;

/**
 * The shortest run of digits the camera will hand on when the store's own
 * layout does not recognise it.
 *
 * Two states ship without a confirmed layout — Illinois and Kentucky, and
 * anything filed as Other — so a camera that only ever believed a known
 * length would read nothing at all in those stores, and there would be no
 * way to teach it one. The add-book sheet exists for exactly that: it
 * shows the digits beside the ticket in somebody's hand.
 *
 * But a guess still has to be the size of a ticket. The shortest real
 * layout here is Florida's twelve, and every wrong read measured while
 * building this was shorter — six-digit prefixes of a tilted ticket, and
 * one eight-digit fragment at an angle where the real barcode was never
 * found at all. Twelve is therefore not a round number: it is above every
 * fragment seen and at or below every genuine ticket.
 */
export const MIN_GUESS_DIGITS = 12;

/**
 * Whether the native detector is any use for a lottery book.
 *
 * `BarcodeDetector` existing is not the same as `BarcodeDetector` being able
 * to read the thing we point it at, and this is where the camera quietly
 * failed. Chrome on Android decodes ITF. Chrome and Edge on macOS expose the
 * same object but hand the work to Apple's Vision framework, which does not
 * do ITF at all — so the detector was built, the camera opened, the
 * viewfinder filled with a perfectly sharp barcode, and `detect()` rejected
 * on every single frame. The loop treats a rejection as "no barcode in this
 * frame", which is the right rule for a blurred one and the reason nobody
 * ever saw an error: it looked exactly like holding the phone wrong.
 *
 * So the decision is made on what the browser SAYS it can read, not on
 * whether the object exists, and ITF is the one that has to be there —
 * every lottery book in the app is printed in it.
 */
export function pickNativeFormats(
  supported: readonly string[],
  kind: ScanKind = "lottery"
): string[] | null {
  const { all, required } = formatsFor(kind);
  const usable = all.filter((f) => supported.includes(f));
  /* The must-have differs by screen. Requiring ITF of a detector being
     used to read shelf barcodes would send a phone that reads EAN-13
     perfectly well down the slow path for no reason — and requiring
     EAN-13 of the lottery would do the mirror image. */
  if (!usable.includes(required)) return null;
  return usable;
}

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
