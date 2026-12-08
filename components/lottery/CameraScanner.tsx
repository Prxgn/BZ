"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CAMERA_FORMATS,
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
 * The decode loop runs on an interval rather than `requestAnimationFrame`.
 * Sixty attempted decodes a second heats a phone up for nothing: a barcode
 * held in front of a lens is still there eight frames later, and 120ms is
 * faster than anyone can move a book.
 */
type FrameDecoder = (video: HTMLVideoElement) => Promise<string[]>;

/**
 * The decoder this browser can give us, behind one signature.
 *
 * Chrome has a barcode reader built in; Safari has none, on any iOS version,
 * so a store whose clerks carry iPhones needs the library. It is loaded here
 * and only here — a dynamic import keeps roughly 300KB out of the bundle
 * every Android phone and every desktop downloads for nothing.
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
  // Worth the cost on a phone held at arm's length over a shelf.
  hints.set(DecodeHintType.TRY_HARDER, true);
  const reader = new BrowserMultiFormatReader(hints as never);

  return async (video) => {
    // Throws on every frame with no barcode in it, which is most frames.
    // The caller treats a throw as "nothing here" rather than a fault.
    const result = reader.decodeBitmap(reader.createBinaryBitmap(video));
    const text = result?.getText?.();
    return text ? [text] : [];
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
  const gateRef = useRef(newGateState());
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
  const [hint, setHint] = useState("Point the camera at the barcode");
  const [torchOn, setTorchOn] = useState(false);
  const [canTorch, setCanTorch] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    if (!open || support === "none") return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    (async () => {
      try {
        /* Build the decoder before touching the camera. On Safari that means
           fetching one, and asking for the lens first would leave it running
           over a network round trip with nothing reading from it. */
        const decode = await makeDecoder(support);
        if (cancelled) return;

        // The back camera, as large as it will give us: a lottery barcode is
        // a long thin thing and the extra pixels across its width are what
        // make the difference between a read and a near miss.
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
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
        let decodes = 0;
        let errors = 0;

        timer = setInterval(async () => {
          const v = videoRef.current;
          if (!v || v.readyState < 2) return;
          // A failed frame is a frame, not a fault: the lens moved, or the
          // decoder choked on a blur. The next one is 120ms away, and on the
          // fallback path "nothing here" arrives as a thrown exception on
          // every single empty frame, which is most of them.
          const found = await decode(v).catch(() => {
            errors++;
            return [] as string[];
          });
          decodes++;

          /* A decoder that has never once succeeded, and has thrown on
             nearly every frame it was given, is not a person holding the
             phone badly — it is a decoder that cannot read this symbology.
             That used to look identical to a bad angle and so went on
             looking like a bad angle forever. Say it instead. */
          if (found.length === 0 && decodes > 80 && errors > decodes * 0.9 && Date.now() - startedAt > 10_000) {
            setError(
              "This browser's barcode reader cannot read lottery books. Try Chrome on an Android phone, or use the scanner on the counter."
            );
            if (timer) clearInterval(timer);
            return;
          }

          for (const value of found) {
            const r = offerFrame(gateRef.current, value, Date.now());
            if (r.accepted) {
              setHint("Got it");
              onScanRef.current(r.accepted);
            } else if (r.reason === "confirming") {
              setHint("Hold still\u2026");
            } else if (r.reason === "repeat") {
              setHint("Already scanned \u2014 point at the next one");
            }
          }
        }, 120);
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
      if (timer) clearInterval(timer);
      stop();
    };
  }, [open, support, stop]);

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
            {/* A long thin window, the shape of the barcode it is looking for.
                It frames the shot for the person holding the phone; the
                decoder itself reads the whole frame. */}
            <div className="cam-window" aria-hidden />
          </div>
          <div className="cam-foot">
            <span className="cam-hint">{error ?? hint}</span>
            {canTorch && (
              <button className="btn btn-ghost btn-sm" onClick={toggleTorch}>
                {torchOn ? "Light off" : "Light on"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
