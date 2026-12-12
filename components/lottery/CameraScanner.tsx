"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CAMERA_FORMATS,
  bandRect,
  newGateState,
  offerFrame,
  pickNativeFormats,
  scanSupport,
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
async function makeDecoder(support: ScanSupport): Promise<FrameDecoder> {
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
    const formats = pickNativeFormats(supported ?? [...CAMERA_FORMATS]);
    if (formats) {
      const detector = new Detector({ formats });
      return async (video) => (await detector.detect(video)).map((f) => f.rawValue);
    }
    // Falls through to the library below, which reads ITF everywhere.
  }

  const { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } = await import("@zxing/library");
  const hints = new Map<number, unknown>();
  // The same symbologies the native path asks for, named the way this
  // library names them. Without the list it tries everything, which is
  // slower and more willing to find a barcode that is not there.
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.ITF,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.CODABAR,
  ]);
  // Worth the cost on a phone held at arm's length over a shelf, and
  // affordable now that it is searching a band rather than a whole frame.
  hints.set(DecodeHintType.TRY_HARDER, true);
  const reader = new BrowserMultiFormatReader(hints as never);

  return async (video) => {
    try {
      const whole = reader.createBinaryBitmap(video);
      const band = bandRect(video.videoWidth, video.videoHeight);
      const bitmap = band && whole.isCropSupported()
        ? whole.crop(band.left, band.top, band.width, band.height)
        : whole;
      const result = reader.decodeBitmap(bitmap);
      const text = result?.getText?.();
      return text ? [text] : [];
    } catch {
      /* Not found in this frame, which is the normal case and not a fault.
         Letting this escape is what broke the scanner: the loop counted
         every empty frame as an error, decided after ten seconds that the
         browser could not read lottery books at all, and switched itself
         off — on exactly the phones that needed the library most. */
      return [];
    }
  };
}

export function CameraScanner({
  open,
  onScan,
  onClose,
}: {
  open: boolean;
  onScan: (raw: string) => void;
  onClose: () => void;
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
  useEffect(() => {
    onScanRef.current = onScan;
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
  const [hint, setHint] = useState("Fill the box with the barcode");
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
            setHint("Got it");
            gateRef.current = newGateState();
            onScanRef.current(digits);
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
        : "No barcode found. Move closer, fill the box, and try the light."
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
        const decode = await makeDecoder(support);
        if (cancelled) return;
        decoderRef.current = decode;

        // The back camera, as large as it will give us: a lottery barcode is
        // a long thin thing and the extra pixels across its width are what
        // make the difference between a read and a near miss. Continuous
        // focus because the thing being read is held a hand's width away and
        // a fixed-focus frame of a close barcode is a blur.
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            focusMode: { ideal: "continuous" },
          } as MediaTrackConstraints,
          audio: false,
        });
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
          if (v && !busyRef.current) {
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
            if (found.length > 0) everFound = true;

            /* Twenty seconds of finding nothing is a hint, not a verdict,
               and above all it does not switch the scanner off. The
               version that did that counted every empty frame on the
               library path as a fault and killed itself after ten seconds
               — on exactly the phones that have no native reader and need
               the library most. */
            if (!everFound && !nudged && Date.now() - startedAt > 20_000) {
              nudged = true;
              setHint("Still looking — fill the box with the barcode, or press Scan now.");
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
  }, [open, support, stop, frame]);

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
    <div className="cam-shell" role="dialog" aria-label="Scan a book with the camera">
      <div className="cam-bar">
        <span className="cam-title">Scan a book</span>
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
            {/* Drawn at the same fraction of the height the decoder
                reads, so filling it is a true instruction rather than a
                decorative one. */}
            <div className="cam-window" aria-hidden />
          </div>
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
