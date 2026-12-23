"use client";

import { useEffect, useRef } from "react";

// USB/Bluetooth handheld barcode scanners act as a keyboard: they "type"
// the scanned digits into whatever input is focused, then usually send a
// terminator. There's no special browser API for that — the only thing that
// distinguishes it from a human typing is speed, so this buffers keydowns
// and flags a run as a scan when it's all-digit, long enough to plausibly
// be a ticket number, and arrived far faster than anyone could type it.

// Acceptance threshold on the AVERAGE gap. 40ms was tuned on a wired USB
// scanner and quietly refused most Bluetooth ones: a BLE HID link delivers on
// the connection interval, so 30-70ms per character is normal and entirely
// outside the device's control. 85ms accepts those while still sitting well
// under sustained human typing — nobody hand-types 14 digits at 85ms each
// without pausing, and the worst case is a filled field they can clear.
export const MAX_GAP_MS = 85;
export const MIN_SCAN_LENGTH = 8;

// How long a character can lag behind the previous one and still belong to the
// same scan. Deliberately much larger than MAX_GAP_MS: a Bluetooth hiccup
// mid-scan used to split one barcode into two useless fragments, because the
// same constant decided both "is this fast enough to be a scan" and "is this
// still the same scan". Those are different questions, so they get different
// numbers — buffer generously, judge the speed at the end.
const SAME_RUN_MS = 300;

// Scanners that send no suffix at all are common enough to handle. This is the
// wait after the last character before the run is considered finished.
const IDLE_FLUSH_MS = 300;

// 2D scanners often lead with an AIM symbology identifier — "]C1" for Code
// 128, "]d2" for Data Matrix, "]Q3" for QR, "]I1" for Interleaved 2 of 5.
// It's a configuration setting most people don't know exists, and without
// stripping it every 2D scan fails as "contains non-digit characters".
const AIM_PREFIX = /^\][A-Za-z][0-9]/;

/** Strip a leading AIM identifier, if the scanner is configured to send one. */
export function stripPrefix(buffer: string): string {
  return AIM_PREFIX.test(buffer) ? buffer.slice(3) : buffer;
}

export interface ScanAttempt {
  buffer: string;
  /** Average milliseconds between keystrokes. Infinity for a single char. */
  avgGap: number;
  terminator: "Enter" | "Tab" | "idle";
  accepted: boolean;
  /** Why it was rejected, for the diagnostic screen. Null when accepted. */
  reason: string | null;
}

/** Long enough that a Tab after it is a scanner's and not a person's. */
export function couldBeScan(buffer: string): boolean {
  return stripPrefix(buffer).length >= MIN_SCAN_LENGTH;
}

export function judge(raw: string, avgGap: number, terminator: ScanAttempt["terminator"]): ScanAttempt {
  const buffer = stripPrefix(raw);
  const base = { buffer, avgGap, terminator };
  if (buffer.length === 0) return { ...base, accepted: false, reason: "nothing captured" };
  if (!/^[0-9]+$/.test(buffer)) {
    return {
      ...base,
      accepted: false,
      reason: `read "${buffer}" — that isn't all digits. If your scanner adds a prefix or symbology ID, turn it off.`,
    };
  }
  if (buffer.length < MIN_SCAN_LENGTH) {
    return { ...base, accepted: false, reason: `only ${buffer.length} digits; needs at least ${MIN_SCAN_LENGTH}` };
  }
  if (avgGap > MAX_GAP_MS) {
    return {
      ...base,
      accepted: false,
      reason: `keystrokes averaged ${avgGap.toFixed(0)}ms apart — too slow to be a scan. Lower the scanner's inter-character delay, or pair it over USB instead of Bluetooth.`,
    };
  }
  return { ...base, accepted: true, reason: null };
}

/**
 * @param onScan     fires with the raw digits when a scan is recognised
 * @param enabled    only listen while the relevant panel is on screen
 * @param onAttempt  every completed run, accepted or not — used by the
 *                   scanner diagnostic so a misconfigured device can say what
 *                   it actually sent instead of failing silently.
 */
export function useScannerCapture(
  onScan: (raw: string) => void,
  enabled: boolean,
  onAttempt?: (attempt: ScanAttempt) => void
) {
  const bufferRef = useRef("");
  const startRef = useRef(0);
  const lastRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the callbacks in refs so a caller passing inline functions doesn't
  // tear down and rebuild the listener on every render — which would drop
  // the buffer mid-scan.
  const onScanRef = useRef(onScan);
  const onAttemptRef = useRef(onAttempt);
  // Assigned after commit, not during render. A render can be discarded — by
  // StrictMode, or by React abandoning work it started — and a ref written
  // during one that never commits would leave the listener holding a callback
  // from a render that never happened. The listener only ever reads these at
  // event time, which is always after a commit, so nothing is missed.
  useEffect(() => {
    onScanRef.current = onScan;
    onAttemptRef.current = onAttempt;
  });

  useEffect(() => {
    if (!enabled) return;

    function clearTimer() {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }

    function finish(terminator: ScanAttempt["terminator"]) {
      clearTimer();
      const buf = bufferRef.current;
      bufferRef.current = "";
      if (buf.length === 0) return;

      const gaps = buf.length - 1;
      const avgGap = gaps > 0 ? (lastRef.current - startRef.current) / gaps : Infinity;
      const attempt = judge(buf, avgGap, terminator);
      onAttemptRef.current?.(attempt);
      if (attempt.accepted) onScanRef.current(buf);
    }

    function onKeyDown(e: KeyboardEvent) {
      const now = performance.now();

      // Enter and Tab are the two suffixes scanners ship with. Tab would
      // otherwise move focus and silently discard the scan. Only a scan's,
      // though: a person typing 12 and Tab quickly had the Tab swallowed too.
      if (e.key === "Enter" || e.key === "Tab") {
        if (bufferRef.current.length > 0) {
          if (e.key === "Tab" && couldBeScan(bufferRef.current)) e.preventDefault();
          finish(e.key === "Enter" ? "Enter" : "Tab");
        }
        return;
      }

      // Modifier presses arrive as their own keydown events and must not
      // break a run — some scanners assert Shift around characters.
      if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return;

      if (/^[0-9]$/.test(e.key)) {
        if (bufferRef.current === "" || now - lastRef.current > SAME_RUN_MS) {
          bufferRef.current = e.key;
          startRef.current = now;
        } else {
          bufferRef.current += e.key;
        }
        lastRef.current = now;
      } else if (e.key.length === 1) {
        // A printable non-digit — an AIM prefix character, or a person typing.
        // Kept so the diagnostic can show exactly what arrived; a stray prefix
        // is invisible otherwise. stripPrefix() handles the known ones.
        if (bufferRef.current === "" || now - lastRef.current > SAME_RUN_MS) {
          bufferRef.current = e.key;
          // Without this the run's start time is left over from a previous
          // scan, and the average gap comes out nonsensical.
          startRef.current = now;
        } else {
          bufferRef.current += e.key;
        }
        lastRef.current = now;
      } else {
        bufferRef.current = "";
      }

      // Restart the idle timer so a suffix-less scanner still completes.
      clearTimer();
      timerRef.current = setTimeout(() => finish("idle"), IDLE_FLUSH_MS);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimer();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled]);
}
