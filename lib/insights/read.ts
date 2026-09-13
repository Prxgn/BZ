import Anthropic from "@anthropic-ai/sdk";
import type { ParsedInvoice } from "@/lib/invoices/parse";
import { normalizeDate, num } from "@/lib/pos/types";

// Reading a PDF or a phone photo of a paper invoice — the one part of this
// pipeline a language model does better than parsing code. The CSV/JSON
// parser handles structured exports; this handles everything a vendor hands
// you on paper or emails as a PDF.
//
// Deliberately scoped to extraction only. The model returns numbers; every
// judgment about those numbers (margin, duplicates, anomalies) is made by
// lib/insights/analyze.ts, which is deterministic. A model that is merely
// reading has a small blast radius when it's wrong, and the preview step
// means a person sees the numbers before anything is saved.

export function isConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const INVOICE_SCHEMA = {
  type: "object",
  properties: {
    invoiceNo: { type: "string", description: "Invoice number, or empty string if absent" },
    invoiceDate: { type: "string", description: "Invoice date as YYYY-MM-DD" },
    vendorName: { type: "string", description: "Vendor or supplier name, or empty string" },
    total: { type: "number", description: "Invoice grand total" },
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          upc: { type: "string", description: "UPC or item code; empty string if not printed" },
          description: { type: "string" },
          quantity: { type: "number" },
          unitCost: { type: "number", description: "Cost per unit, not the extended total" },
          extended: { type: "number", description: "Line total" },
        },
        required: ["upc", "description", "quantity", "unitCost", "extended"],
        additionalProperties: false,
      },
    },
    // Surfaced to the operator rather than guessed at. A smudged digit
    // should become a question, not a silent number.
    unreadable: {
      type: "array",
      items: { type: "string" },
      description: "Anything illegible or ambiguous, described plainly. Empty if all clear.",
    },
  },
  required: ["invoiceNo", "invoiceDate", "vendorName", "total", "lines", "unreadable"],
  additionalProperties: false,
} as const;

const SYSTEM = `You read supplier invoices for a convenience store and extract them as structured data.

Rules:
- Transcribe only what is printed. Never infer, complete, or correct a value that isn't legible.
- unitCost is cost per single unit. If the invoice shows a case price and a case quantity, unitCost is the per-unit figure — do not report the case price as unitCost.
- If a value is smudged, cut off, or ambiguous, put a plain description of the problem in "unreadable" and use 0 for that field. Do not guess.
- Dates become YYYY-MM-DD. If the year is absent, use the current year.
- Money is a number with no currency symbol or thousands separator.`;

export interface ReadResult {
  invoice: ParsedInvoice & { vendorName: string };
  unreadable: string[];
  model: string;
}

export async function readDocument(
  data: string,
  mediaType: string
): Promise<ReadResult> {
  if (!isConfigured()) {
    throw new Error(
      "Reading PDFs and photos needs an ANTHROPIC_API_KEY on the server. CSV and JSON files work without one."
    );
  }

  const client = new Anthropic();

  const documentBlock =
    mediaType === "application/pdf"
      ? ({
          type: "document" as const,
          source: { type: "base64" as const, media_type: "application/pdf" as const, data },
        })
      : ({
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: mediaType as "image/png" | "image/jpeg" | "image/gif" | "image/webp",
            data,
          },
        });

  const response = await client.messages.create({
    model: "claude-opus-4-8",
    max_tokens: 16000,
    // Reading a dense or poorly-scanned invoice benefits from the model
    // working through it rather than answering at a glance.
    thinking: { type: "adaptive" },
    system: SYSTEM,
    output_config: { format: { type: "json_schema", schema: INVOICE_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [documentBlock, { type: "text", text: "Extract this invoice." }],
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("The reader declined to process that document.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("That document is too long to read in one pass — try splitting it.");
  }

  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("No readable result came back.");

  let parsed: {
    invoiceNo: string;
    invoiceDate: string;
    vendorName: string;
    total: number;
    lines: { upc: string; description: string; quantity: number; unitCost: number; extended: number }[];
    unreadable: string[];
  };
  try {
    parsed = JSON.parse(text.text);
  } catch {
    throw new Error("The reader returned something unexpected. Try the CSV path instead.");
  }

  // Re-derive anything the model may have fumbled arithmetically rather than
  // trusting it — the same defensive treatment the CSV path gets.
  const lines = (parsed.lines ?? []).map((l) => {
    const quantity = num(l.quantity as unknown as string);
    const unitCost = num(l.unitCost as unknown as string);
    let extended = num(l.extended as unknown as string);
    if (!extended && quantity && unitCost) extended = quantity * unitCost;
    return {
      upc: String(l.upc ?? "").replace(/\s/g, ""),
      description: String(l.description ?? ""),
      quantity,
      unitCost,
      extended,
    };
  });

  return {
    invoice: {
      invoiceNo: String(parsed.invoiceNo ?? ""),
      invoiceDate: normalizeDate(String(parsed.invoiceDate ?? "")) ?? normalizeDate(new Date().toISOString())!,
      vendorName: String(parsed.vendorName ?? ""),
      total: num(parsed.total as unknown as string) || lines.reduce((s, l) => s + l.extended, 0),
      lines,
      format: mediaType === "application/pdf" ? "pdf" : "image",
    },
    unreadable: Array.isArray(parsed.unreadable) ? parsed.unreadable.map(String) : [],
    model: response.model,
  };
}
