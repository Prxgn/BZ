"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CAMERA_FORMATS,
  newGateState,
  offerFrame,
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
    if (!open || support !== "native") return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    (async () => {
      try {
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

        const Detector = (window as unknown as { BarcodeDetector: new (o: unknown) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        const detector = new Detector({ formats: [...CAMERA_FORMATS] });

        timer = setInterval(async () => {
          const v = videoRef.current;
          if (!v || v.readyState < 2) return;
          let found: { rawValue: string }[] = [];
          try {
            found = await detector.detect(v);
          } catch {
            // A failed frame is a frame, not a fault: the lens moved, or the
            // decoder choked on a blur. The next one is 120ms away.
            return;
          }
          for (const f of found) {
            const r = offerFrame(gateRef.current, f.rawValue, Date.now());
            if (r.accepted) {
              setHint("Got it");
              onScanRef.current(r.accepted);
            } else if (r.reason === "confirming") {
              setHint("Hold still…");
            } else if (r.reason === "repeat") {
              setHint("Already scanned — point at the next one");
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

      {support === "fallback" && (
        <div className="cam-msg">
          <p>
            This browser has a camera but no built-in barcode reader. Safari on iPhone and iPad is the common case.
          </p>
          <p className="footer-note">
            Use the counter scanner, or type the book number in by hand — the Receive screen takes it either way.
          </p>
        </div>
      )}

      {support === "native" && (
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
