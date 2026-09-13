// Vendor invoice parsing. Same philosophy as the POS adapters in lib/pos:
// match on what a column *means* rather than on a per-vendor schema, so an
// invoice format nobody has seen before still lands in the right fields.
// Kept separate from lib/pos because the shapes differ — an invoice is a
// list of purchased items, not a day of sales.

import { num, normalizeDate } from "@/lib/pos/types";

export interface ParsedInvoiceLine {
  upc: string;
  description: string;
  quantity: number;
  unitCost: number;
  extended: number;
}

export interface ParsedInvoice {
  invoiceNo: string;
  invoiceDate: string;
  total: number;
  lines: ParsedInvoiceLine[];
  format: string;
}

const COLUMNS: Record<string, RegExp[]> = {
  upc: [/^upc$/i, /^(item_?)?(code|number|no|sku)$/i, /^barcode$/i, /upc/i],
  description: [/^description$/i, /^(item_?)?(name|desc)$/i, /^product$/i, /descri/i],
  quantity: [/^(qty|quantity)$/i, /^units$/i, /^cases?$/i, /qty|quantity/i],
  unitCost: [/^unit_?cost$/i, /^cost$/i, /^price$/i, /^each$/i, /cost/i],
  extended: [/^extended$/i, /^ext_?(cost|price|amount)$/i, /^(line_?)?total$/i, /^amount$/i],
  invoiceNo: [/^invoice_?(no|number|#)$/i, /^inv_?no$/i, /invoice/i],
  invoiceDate: [/^invoice_?date$/i, /^date$/i, /date/i],
};

function bindColumns(headers: string[]): Record<string, number> {
  const bound: Record<string, { col: number; score: number }> = {};
  headers.forEach((h, i) => {
    const header = h.trim();
    for (const [field, patterns] of Object.entries(COLUMNS)) {
      for (let p = 0; p < patterns.length; p++) {
        if (patterns[p].test(header)) {
          const score = patterns.length - p;
          if (!bound[field] || score > bound[field].score) bound[field] = { col: i, score };
          break;
        }
      }
    }
  });
  const out: Record<string, number> = {};
  for (const [f, v] of Object.entries(bound)) out[f] = v.col;
  return out;
}

function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (c === delim && !q) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseCsv(payload: string): ParsedInvoice {
  const rows = payload.split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) throw new Error("Not enough rows to read an invoice");

  const delim = [",", "\t", ";", "|"].reduce((best, d) =>
    rows[0].split(d).length > rows[0].split(best).length ? d : best
  , ",");

  const headers = splitLine(rows[0], delim);
  const bound = bindColumns(headers);
  const at = (r: string[], f: string) => (f in bound ? r[bound[f]] : undefined);

  const body = rows.slice(1).map((r) => splitLine(r, delim));

  // Invoice number and date usually repeat on every line; take the first
  // non-empty rather than assuming a header row carries them.
  let invoiceNo = "";
  let invoiceDate = "";
  for (const r of body) {
    if (!invoiceNo) invoiceNo = at(r, "invoiceNo") ?? "";
    if (!invoiceDate) invoiceDate = normalizeDate(at(r, "invoiceDate") ?? "") ?? "";
    if (invoiceNo && invoiceDate) break;
  }

  const lines: ParsedInvoiceLine[] = [];
  for (const r of body) {
    const upc = (at(r, "upc") ?? "").replace(/\s/g, "");
    const description = at(r, "description") ?? "";
    if (!upc && !description) continue;

    const quantity = num(at(r, "quantity") ?? "");
    const unitCost = num(at(r, "unitCost") ?? "");
    let extended = num(at(r, "extended") ?? "");
    // Vendors omit one of the three routinely; derive whichever is missing
    // rather than storing a zero that looks like a real number.
    if (!extended && quantity && unitCost) extended = quantity * unitCost;

    lines.push({ upc, description, quantity, unitCost, extended });
  }

  if (lines.length === 0) throw new Error("No item lines found — check the column headers");

  return {
    invoiceNo,
    invoiceDate: invoiceDate || normalizeDate(new Date().toISOString())!,
    total: lines.reduce((s, l) => s + l.extended, 0),
    lines,
    format: "csv",
  };
}

function parseJson(payload: string): ParsedInvoice {
  const root = JSON.parse(payload) as Record<string, unknown>;
  const pick = (o: Record<string, unknown>, re: RegExp): unknown => {
    for (const [k, v] of Object.entries(o)) if (re.test(k)) return v;
    return undefined;
  };

  const findLines = (o: unknown, depth = 0): Record<string, unknown>[] => {
    if (depth > 5 || !o || typeof o !== "object") return [];
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (/lines?|items?|details?|products?/i.test(k) && Array.isArray(v) && v.length && typeof v[0] === "object") {
        return v as Record<string, unknown>[];
      }
    }
    for (const v of Object.values(o as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        const found = findLines(v, depth + 1);
        if (found.length) return found;
      }
    }
    return [];
  };

  const rawLines = findLines(root);
  if (rawLines.length === 0) throw new Error("No item lines found in the JSON");

  const lines: ParsedInvoiceLine[] = rawLines.map((l) => {
    const quantity = num(pick(l, /qty|quantity|units/i) as string);
    const unitCost = num(pick(l, /unit_?cost|^cost$|price|each/i) as string);
    let extended = num(pick(l, /extended|ext_?|line_?total|^amount$|^total$/i) as string);
    if (!extended && quantity && unitCost) extended = quantity * unitCost;
    return {
      upc: String(pick(l, /upc|sku|barcode|item_?(code|number)/i) ?? "").replace(/\s/g, ""),
      description: String(pick(l, /desc|name|product/i) ?? ""),
      quantity,
      unitCost,
      extended,
    };
  });

  return {
    invoiceNo: String(pick(root, /invoice_?(no|number)/i) ?? ""),
    invoiceDate: normalizeDate(String(pick(root, /invoice_?date|^date$/i) ?? "")) ?? normalizeDate(new Date().toISOString())!,
    total: num(pick(root, /^total$|invoice_?total|grand_?total/i) as string) || lines.reduce((s, l) => s + l.extended, 0),
    lines,
    format: "json",
  };
}

export function parseInvoice(payload: string): ParsedInvoice {
  const head = payload.trim();
  if (!head) throw new Error("Empty file");
  if (/^[{[]/.test(head)) return parseJson(head);
  return parseCsv(head);
}
