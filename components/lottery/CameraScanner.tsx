"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  MIN_GUESS_DIGITS,
  SCAN_ANGLES,
  formatsFor,
  newGateState,
  pickCamera,
  offerFrame,
  pickNativeFormats,
  scanSupport,
  type ScanKind,
  type ScanSupport,
} from "@/lib/lottery/scan/camera";

/**
 * The phone's camera, standing in for the scanner on the counter.
 *
 * It produces exactly what the keyboard-wedge scanner produces — a raw string
 * of digits handed to the same `onScan` — so nothing downstream of this
 * component knows or cares which one a book came from. The barcode profile,
 * the per-store calibration, the counter matching and `NewBookFromScan` are
 * all reused untouched.
 *
 * The library decoder reads only the band inside the viewfinder, not the
 * whole frame. That is not tidiness: a lottery barcode is a couple of
 * hundred pixels of a 1080p picture, and hunting the whole picture for it
 * is both far slower and far worse at finding it. Cropping to the strip
 * somebody is already aiming with is most of the difference between a
 * camera that scans and one that sits there looking like it is about to.
 */
type FrameDecoder = (video: HTMLVideoElement) => Promise<string[]>;

export interface ScanResult {
  ok: boolean;
  text: string;
}

/** Whether a run of digits is a length this store's tickets actually use. */
type Accepts = (digits: string) => boolean;

/**
 * The decoder this browser can give us, behind one signature.
 *
 * Chrome has a barcode reader built in; Safari has none, on any iOS version,
 * so a store whose clerks carry iPhones needs the library. It is loaded here
 * and only here — a dynamic import keeps roughly 300KB out of the bundle
 * every Android phone and every desktop downloads for nothing.
 *
 * Whichever one is used, "no barcode in this frame" comes back as an empty
 * array. Only a real fault throws. The library signals not-found by throwing,
 * which is normal on most frames, so it is swallowed here rather than left
 * for the caller to guess about.
 */
async function makeDecoder(support: ScanSupport, accepts: Accepts, kind: ScanKind): Promise<FrameDecoder> {
  if (support === "native") {
    const Detector = (
      window as unknown as {
        BarcodeDetector: (new (o: unknown) => {
          detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]>;
        }) & { getSupportedFormats?: () => Promise<string[]> };
      }
    ).BarcodeDetector;

    /* Ask what it can actually read before trusting it with the job. A
       detector that exists but cannot do ITF is worse than no detector:
       every frame rejects, the loop reads that as "nothing in shot", and
       the camera looks like it is simply never finding the barcode. */
    const supported = await Detector.getSupportedFormats?.().catch(() => [] as string[]);
    const formats = pickNativeFormats(supported ?? [...formatsFor(kind).all], kind);
    if (formats) {
      const detector = new Detector({ formats });
      return async (video) => (await detector.detect(video)).map((f) => f.rawValue);
    }
    // Falls through to the library below, which reads ITF everywhere.
  }

  const { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType, BinaryBitmap, HybridBinarizer, HTMLCanvasElementLuminanceSource } =
    await import("@zxing/library");
  const hints = new Map<number, unknown>();
  // The same symbologies the native path asks for, named the way this
  // library names them. Without the list it tries everything, which is
  // slower and more willing to find a barcode that is not there.
  /* The symbologies this screen exists to read, named the way this
     library names them. A lottery book is Interleaved 2 of 5; a tin of
     beans is UPC-A or EAN-13, which are not on the lottery's list at all
     — so the price book's camera, given that list, could never have read
     a single product however well it was held. */
  const BY_NAME: Record<string, number> = {
    itf: BarcodeFormat.ITF,
    code_128: BarcodeFormat.CODE_128,
    code_39: BarcodeFormat.CODE_39,
    code_93: BarcodeFormat.CODE_93,
    codabar: BarcodeFormat.CODABAR,
    ean_13: BarcodeFormat.EAN_13,
    ean_8: BarcodeFormat.EAN_8,
    upc_a: BarcodeFormat.UPC_A,
    upc_e: BarcodeFormat.UPC_E,
    /* GS1 DataBar, which is what loose produce, small packs and coupons
       carry. The browser's own detector has no such format, so these two
       exist only on this path — which is the point of still having it. */
    databar: BarcodeFormat.RSS_14,
    databar_expanded: BarcodeFormat.RSS_EXPANDED,
  };
  hints.set(
    DecodeHintType.POSSIBLE_FORMATS,
    formatsFor(kind).all.map((f) => BY_NAME[f]).filter((v) => v !== undefined)
  );
  // Worth the cost on a phone held at arm's length over a shelf, and
  // affordable now that it is searching a band rather than a whole frame.
  hints.set(DecodeHintType.TRY_HARDER, true);
  const reader = new BrowserMultiFormatReader(hints as never);

  /* One canvas, reused, that the frame is drawn onto at each angle.
     Making a new one per attempt would mean six allocations of a
     1080p bitmap per frame on a phone. */
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  return async (video) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!ctx || !w || !h) return [];

    /* The whole frame, at every angle, keeping the best answer — not the
       first one.

       Taking the first was the obvious design and it is actively
       dangerous. A row crossing a TILTED barcode leaves through the long
       edge before it reaches the end, and Interleaved 2 of 5 carries no
       check digit, so the reader hands back the part it did see as a
       complete, perfectly valid, shorter number. Measured here: a ticket
       lying twenty degrees over reads as "180700" when the frame is taken
       straight — the first six digits of "18070005993500". Nothing about
       that read looks wrong. It is not even unstable: the ticket is lying
       still, so every frame produces the same wrong number, and the
       two-frames-must-agree rule confirms it rather than catching it.

       Filing a book under a number that is a prefix of its real one is
       the worst outcome this component can produce — worse by far than
       failing to read. So every angle is tried, the candidates are
       collected, and the LONGEST wins, because a truncated read is by
       definition shorter than the whole. On top of that the store's own
       idea of a ticket length throws out anything the wrong size, which
       is what makes a six-digit fragment impossible rather than merely
       unlikely.

       Straight on and sideways come first, so the common ticket is found
       on the first or second draw and the sweep stops there. */
    const seen = new Map<string, number>();
    for (const angle of SCAN_ANGLES) {
      const rad = (angle * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      // The box that holds the whole frame once it has been turned —
      // anything smaller crops the corners off, which is the mistake
      // this whole change exists to undo.
      const cw = Math.ceil(w * cos + h * sin);
      const ch = Math.ceil(w * sin + h * cos);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      ctx.save();
      // White, so the corners the turned frame does not cover read as
      // quiet zone rather than as black bars.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, cw, ch);
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate(rad);
      ctx.drawImage(video, -w / 2, -h / 2, w, h);
      ctx.restore();

      try {
        const bitmap = new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)));
        const text = reader.decodeBitmap(bitmap)?.getText?.();
        const digits = String(text ?? "").replace(/[^0-9]/g, "");
        if (digits) {
          seen.set(digits, (seen.get(digits) ?? 0) + 1);
          /* A length this store's tickets actually use is strong enough
             evidence to stop early — the common case is a ticket held
             straight, found on the first draw, and there is no reason to
             turn the frame nine more times to confirm it. */
          if (accepts(digits)) return [digits];
        }
      } catch {
        /* Not found at this angle, which is the normal case and not a
           fault. Letting this escape is what broke the scanner once: the
           loop counted every empty frame as an error, decided after ten
           seconds that the browser could not read lottery books at all,
           and switched itself off — on exactly the phones that needed
           the library most. */
      }
    }

    /* Nothing the store recognises. A guess is still worth handing on,
       because two states ship without a confirmed layout and the
       add-book sheet is how one gets taught — it shows the digits beside
       the ticket in somebody's hand.

       But only a guess the size of a ticket. Longest first, then
       whichever turned up at the most angles, since both favour the
       whole read over a fragment of it; and below twelve digits, drop
       it entirely. Every wrong read measured while building this was
       shorter than that — six-digit prefixes of a tilted ticket, and an
       eight-digit fragment at an angle where the real barcode was never
       found at all. Handing one of those on is how a book ends up filed
       against a pack that does not exist. */
    const best = [...seen.entries()]
      .sort((a, b) => b[0].length - a[0].length || b[1] - a[1])
      .find(([digits]) => digits.length >= MIN_GUESS_DIGITS);
    return best ? [best[0]] : [];
  };
}

export function CameraScanner({
  open,
  onScan,
  onClose,
  accepts,
  kind = "lottery",
  paused = false,
  hidden = false,
  title = "Scan a book",
  result = null,
  progress,
}: {
  open: boolean;
  onScan: (raw: string) => void;
  onClose: () => void;
  /** Keep the camera stream alive while a scanned book is being reviewed. */
  paused?: boolean;
  hidden?: boolean;
  title?: string;
  /* What became of the last scan. The camera covers the page, toasts and
     all, so somebody working down a rack with it open would otherwise never
     learn that the last ticket was refused. */
  result?: ScanResult | null;
  /** How the count is going, so they know when to stop. */
  progress?: string;
  /* What this store's tickets look like, so the camera is exactly as
     strict about a length as the rest of the app is. Without it a
     truncated read of a tilted ticket is merely unlikely to be taken;
     with it, it is the wrong size and cannot be. */
  accepts?: (digits: string) => boolean;
  /* Which symbologies to look for. A lottery book and a tin of beans are
     printed in different ones, and a reader told to look for the wrong
     one cannot read the right one at all. */
  kind?: ScanKind;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decoderRef = useRef<FrameDecoder | null>(null);
  const gateRef = useRef(newGateState());
  /* One decode at a time, shared between the loop and the button.

     The library path is entirely synchronous — createBinaryBitmap draws
     the frame and decodeBitmap reads it without ever yielding — so a hard
     frame can hold the main thread for longer than the gap between
     attempts. On a fixed interval those attempts queue up behind it, and
     the queue is paid for by the one thread that also paints the
     viewfinder: the picture stutters, the button stops responding, and
     the whole thing looks like a camera that cannot see a barcode. */
  const busyRef = useRef(false);
  const onScanRef = useRef(onScan);
  const pausedRef = useRef(paused);
  /* Held in a ref so a new predicate does not tear the camera down and
     build it again mid-scan. */
  const acceptsRef = useRef<Accepts>(() => false);
  useEffect(() => {
    onScanRef.current = onScan;
    pausedRef.current = paused;
    acceptsRef.current = accepts ?? (() => false);
  });

  /* Capability is read from the live window, not guessed from a user agent
     string, which lies and goes stale. Through this hook rather than an
     effect so there is no first paint that does not yet know whether it can
     offer a camera, and no server pass disagreeing with the client's. */
  const support = useSyncExternalStore(
    () => () => {},
    () => scanSupport(window as never),
    (): ScanSupport => "none"
  );
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState("Point the camera at the barcode");
  const [torchOn, setTorchOn] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [grabbing, setGrabbing] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  /** The live frame, once there is one worth reading. */
  const frame = useCallback((): HTMLVideoElement | null => {
    const v = videoRef.current;
    return v && v.readyState >= 2 ? v : null;
  }, []);

  /**
   * One deliberate scan, for the button.
   *
   * The automatic loop needs two frames to agree before it believes a
   * number, because ITF carries no check digit and a camera that catches
   * the edge of a barcode decodes a PREFIX of it as a perfectly valid
   * shorter number. Pressing the button does not lower that bar — it
   * raises the effort instead, taking a burst of frames in quick
   * succession and looking for agreement among them. A press is somebody
   * saying "it is lined up now", which is worth more attempts, not less
   * certainty.
   */
  const grabNow = useCallback(async () => {
    const decode = decoderRef.current;
    if (!decode || grabbing) return;
    setGrabbing(true);
    setError(null);
    setHint("Reading…");

    const seen = new Map<string, number>();
    let sawPicture = false;
    for (let i = 0; i < 12; i++) {
      const v = frame();
      if (v) sawPicture = true;
      if (v && !busyRef.current) {
        busyRef.current = true;
        const found = await decode(v)
          .catch(() => [] as string[])
          .finally(() => {
            busyRef.current = false;
          });
        for (const raw of found) {
          const digits = String(raw).replace(/[^0-9]/g, "");
          if (!digits) continue;
          const n = (seen.get(digits) ?? 0) + 1;
          seen.set(digits, n);
          // Two frames out of the burst agreeing is the same bar the
          // automatic loop holds, met faster.
          if (n >= 2) {
            setGrabbing(false);
            gateRef.current = { pending: null, lastAccepted: digits, lastAcceptedAt: Date.now() };
            setHint("Got it");
            if (!pausedRef.current) onScanRef.current(digits);
            return;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 70));
    }

    setGrabbing(false);
    if (!sawPicture) {
      /* Not a reading problem. Blaming somebody's aim for a camera that
         never started is how a dead end gets mistaken for a hard one. */
      setHint("The camera isn't running, so there is nothing to read yet.");
      return;
    }
    // Something was read but never twice: that is the prefix problem, and
    // handing it on would file a book under a number that is not on it.
    setHint(
      seen.size > 0
        ? "Nearly — hold it still and try again"
        : "No barcode found. Move closer, or try the light."
    );
  }, [frame, grabbing]);

  useEffect(() => {
    if (!open || support === "none") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    (async () => {
      try {
        /* Build the decoder before touching the camera. On Safari that means
           fetching one, and asking for the lens first would leave it running
           over a network round trip with nothing reading from it. */
        const decode = await makeDecoder(support, acceptsRef.current, kind);
        if (cancelled) return;
        decoderRef.current = decode;

        // The back camera, as large as it will give us: a lottery barcode is
        // a long thin thing and the extra pixels across its width are what
        // make the difference between a read and a near miss. Continuous
        // focus because the thing being read is held a hand's width away and
        // a fixed-focus frame of a close barcode is a blur.
        const want = (extra: MediaTrackConstraints): MediaStreamConstraints => ({
          video: {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            focusMode: { ideal: "continuous" },
            ...extra,
          } as MediaTrackConstraints,
          audio: false,
        });

        let stream = await navigator.mediaDevices.getUserMedia(
          want({ facingMode: { ideal: "environment" } })
        );
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        /* Now pick the lens, which could not be done before.
 
           A laptop has one camera and none of this matters — which is
           exactly why this worked on a Mac and not on a phone. A phone
           has three or four, and facingMode does not choose between
           them: it hands back a virtual device that starts on the
           ultra-wide and switches lens as the subject moves. The
           ultra-wide cannot focus as close as anybody holds a ticket, and
           every switch refocuses, so the frames around it are soft.
 
           Device labels are empty until permission has been granted, so
           the first stream above is what makes this possible at all. If
           the browser already gave us the right one, nothing happens. */
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const wanted = pickCamera(devices as unknown as { deviceId: string; kind: string; label: string }[]);
          const current = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
          if (wanted && wanted !== current) {
            const better = await navigator.mediaDevices.getUserMedia(want({ deviceId: { exact: wanted } }));
            // Only once the replacement is actually open, so a refusal
            // leaves the working camera running rather than none.
            stream.getTracks().forEach((t) => t.stop());
            stream = better;
          }
        } catch {
          /* Enumeration refused, or that lens would not open. The stream
             already in hand is a camera, and a camera that might be the
             wrong lens beats no camera at all. */
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          // iOS refuses to play an inline video without both of these, and
          // fails by showing a black rectangle rather than throwing.
          video.setAttribute("playsinline", "true");
          video.muted = true;
          await video.play().catch(() => {});
        }

        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setCanTorch(Boolean(caps.torch));

        const startedAt = Date.now();
        let everFound = false;
        let nudged = false;

        /* Each attempt schedules the next one once it has finished,
           rather than a timer firing regardless. A decode that takes
           300ms therefore costs one attempt, not three queued behind it,
           and the gap afterwards is real time for the browser to paint
           the frame the person is trying to line up. */
        const tick = async () => {
          if (cancelled) return;
          const v = frame();
          if (v && !pausedRef.current && !busyRef.current) {
            busyRef.current = true;
            // A failed frame is a frame, not a fault. Both decoders return
            // an empty array for "nothing in shot"; only a genuine fault
            // throws, and one of those is not worth stopping over either.
            const found = await decode(v)
              .catch(() => [] as string[])
              .finally(() => {
                busyRef.current = false;
              });
            if (cancelled) return;
            if (pausedRef.current) {
              timer = setTimeout(() => void tick(), 120);
              return;
            }
            if (found.length > 0) everFound = true;

            /* Twenty seconds of finding nothing is a hint, not a verdict,
               and above all it does not switch the scanner off. The
               version that did that counted every empty frame on the
               library path as a fault and killed itself after ten seconds
               — on exactly the phones that have no native reader and need
               the library most. */
            if (!everFound && !nudged && Date.now() - startedAt > 20_000) {
              nudged = true;
              setHint("Still looking — try moving closer, or press Scan now.");
            }

            for (const value of found) {
              const r = offerFrame(gateRef.current, value, Date.now());
              if (r.accepted) {
                setHint("Got it");
                onScanRef.current(r.accepted);
              } else if (r.reason === "confirming") {
                setHint("Hold still…");
              } else if (r.reason === "repeat") {
                setHint("Already scanned — point at the next one");
              }
            }
          }
          if (!cancelled) timer = setTimeout(() => void tick(), 120);
        };
        void tick();
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(
          name === "NotAllowedError"
            ? "Camera access was refused. Allow it in the browser's site settings and try again."
            : name === "NotFoundError"
              ? "This device has no camera the browser can reach."
              : "The camera could not be started."
        );
      }
    })();

    return () => {
      cancelled = true;
      decoderRef.current = null;
      if (timer) clearTimeout(timer);
      stop();
    };
  }, [open, support, stop, frame, kind]);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as never);
      setTorchOn(next);
    } catch {
      setCanTorch(false);
    }
  }, [torchOn]);

  if (!open) return null;

  return (
    <div className="cam-shell" style={hidden ? { display: "none" } : undefined} role="dialog" aria-label={`${title} with the camera`}>
      <div className="cam-bar">
        <span className="cam-title">{title}</span>
        <button className="cam-x" onClick={onClose} aria-label="Close the camera">
          ✕
        </button>
      </div>

      {support === "none" && (
        <div className="cam-msg">
          <p>
            This browser will not give a page the camera. That is usually because the app is open over plain
            <code> http://</code> rather than <code>https://</code> — open it on its real address and the camera
            comes back.
          </p>
          <p className="footer-note">The scanner on the counter still works regardless.</p>
        </div>
      )}

      {support !== "none" && (
        <>
          <div className="cam-stage">
            <video ref={videoRef} className="cam-video" playsInline muted />
            {/* A light guide, not a gate. The decoder reads the whole
                frame, so anything that masks the rest of it — as the old
                dark surround did — is a lie about what is being looked
                at, and the reason this felt like it needed lining up. */}
            <div className="cam-aim" aria-hidden />
          </div>
          {(result || progress) && (
            <div className="cam-result" role="status">
              {result && <strong className={result.ok ? "ok" : "bad"}>{result.text}</strong>}
              {progress && <span>{progress}</span>}
            </div>
          )}
          <div className="cam-foot">
            <span className="cam-hint">{error ?? hint}</span>
            {/* A camera that was refused or could not start has no frames
                to offer, so the buttons are not dimmed — they are gone.
                Leaving "Scan now" there sends somebody to press it twelve
                times and be told to move closer. */}
            {!error && (
            <span className="cam-acts">
              {canTorch && (
                <button className="btn btn-ghost btn-sm" onClick={toggleTorch}>
                  {torchOn ? "Light off" : "Light on"}
                </button>
              )}
              {/* Hunting automatically is the fast path when it works and
                  nothing at all when it does not. A button is somebody
                  saying "it is lined up now" — which is worth a burst of
                  hard attempts rather than one more frame of the same. */}
              <button className="btn btn-gold btn-sm" disabled={grabbing} onClick={() => void grabNow()}>
                {grabbing ? "Reading…" : "Scan now"}
              </button>
            </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
