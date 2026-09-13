// Format auto-detection. Every adapter scores the payload; the highest score
// wins. This is the honest version of "works with any register": the app
// doesn't need to be told the brand, but it also isn't magic — it recognizes
// *shapes*, and an unrecognized shape is reported as unrecognized rather than
// silently mis-parsed into someone's sales figures.

import { naxmlAdapter } from "./adapters/naxml";
import { genericCsvAdapter, genericJsonAdapter } from "./adapters/generic";
import type { NormalizedDayReport, PosAdapter } from "./types";

export const ADAPTERS: PosAdapter[] = [naxmlAdapter, genericCsvAdapter, genericJsonAdapter];

// Below this, we refuse rather than guess. Money data is the wrong place to
// be optimistic about a weak match.
export const MIN_CONFIDENCE = 0.35;

export interface DetectionReport {
  adapterId: string;
  label: string;
  confidence: number;
  reason: string;
}

export function detectAll(payload: string, contentType?: string): DetectionReport[] {
  return ADAPTERS.map((a) => {
    const d = a.detect(payload, contentType);
    return { adapterId: a.id, label: a.label, confidence: d.confidence, reason: d.reason };
  }).sort((x, y) => y.confidence - x.confidence);
}

export interface IngestOutcome {
  ok: boolean;
  adapterId?: string;
  adapterLabel?: string;
  confidence?: number;
  report?: NormalizedDayReport;
  candidates: DetectionReport[];
  error?: string;
}

export function ingest(payload: string, opts: { contentType?: string; forceAdapterId?: string } = {}): IngestOutcome {
  const candidates = detectAll(payload, opts.contentType);

  if (opts.forceAdapterId) {
    const forced = ADAPTERS.find((a) => a.id === opts.forceAdapterId);
    if (!forced) return { ok: false, candidates, error: `No adapter named "${opts.forceAdapterId}"` };
    try {
      return {
        ok: true,
        adapterId: forced.id,
        adapterLabel: forced.label,
        confidence: candidates.find((c) => c.adapterId === forced.id)?.confidence ?? 1,
        report: forced.parse(payload),
        candidates,
      };
    } catch (err) {
      return { ok: false, candidates, error: err instanceof Error ? err.message : "Parse failed" };
    }
  }

  const best = candidates[0];
  if (!best || best.confidence < MIN_CONFIDENCE) {
    return {
      ok: false,
      candidates,
      error: "This doesn't match any format the app knows yet. Send a sample and it can be taught.",
    };
  }

  // Try each viable candidate in order — a high detection score can still fail
  // on a real parse (truncated file, unexpected nesting), and the runner-up is
  // often correct in that case.
  for (const c of candidates.filter((c) => c.confidence >= MIN_CONFIDENCE)) {
    const adapter = ADAPTERS.find((a) => a.id === c.adapterId)!;
    try {
      return {
        ok: true,
        adapterId: adapter.id,
        adapterLabel: adapter.label,
        confidence: c.confidence,
        report: adapter.parse(payload),
        candidates,
      };
    } catch {
      continue;
    }
  }

  return { ok: false, candidates, error: `Recognized as ${best.label} but the contents couldn't be read.` };
}
