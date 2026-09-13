// The fallback adapters. When a register isn't speaking NAXML, it is almost
// always dumping either a CSV day-report or a JSON payload — so rather than
// writing a parser per brand, these two match on *meaning* (what a column or
// key is called) instead of on an exact vendor schema. That's what lets a
// register nobody has seen before still land in the right fields.

import {
  canonicalGrade,
  canonicalTender,
  emptyReport,
  normalizeDate,
  num,
  PosParseError,
  type DetectionResult,
  type NormalizedDayReport,
  type PosAdapter,
} from "../types";

/* ---------------------------------------------------------
   Field vocabulary — the synonym table doing the real work.
   Adding a newly-encountered header here teaches every site
   at once, which is cheaper than a new adapter per brand.
--------------------------------------------------------- */
// Each field lists patterns strongest-first. Specificity matters more than it
// looks: a sheet with both "Net Sales" and a per-row "Amount" column must bind
// netSales to the former, or the day's total silently becomes the sum of the
// department rows. Score = how specific the winning pattern was.
const SYNONYMS: Record<string, RegExp[]> = {
  businessDate: [/^(business|report|sales|trans(action)?)\s*_?date$/i, /^bus_?dt$/i, /^date$/i, /^day$/i],
  grossSales: [/^gross\s*_?(sales|amount|total)$/i, /^total\s*_?gross$/i, /gross/i],
  netSales: [/^net\s*_?(sales|amount|total)$/i, /^total\s*_?sales$/i, /^sales$/i, /^amount$/i],
  taxTotal: [/^(sales\s*_?)?tax\s*_?(amount|total|collected)$/i, /^(sales\s*_?)?tax$/i],
  customerCount: [/^customer\s*_?count$/i, /^cust_?cnt$/i, /^transaction\s*_?count$/i, /^tickets?$/i, /^receipts?$/i],
  lotteryOnline: [/^(lotto|online\s*_?lottery)\s*_?sales$/i, /^lotto$/i],
  lotteryInstant: [/^(instant|scratch\s*_?off|scratchoff)\s*_?sales$/i, /^(instant|scratchoff)$/i],
  lotteryPaid: [/^lottery\s*_?(paid|payout)$/i, /^lotto\s*_?paid$/i],
};

// True when a column holds genuinely different values row to row — the signal
// that it's per-row detail rather than one day-level figure repeated.
function varies(rows: string[][], col: number): boolean {
  const nums = rows
    .map((r) => r[col])
    .filter((v) => v !== undefined && String(v).trim() !== "")
    .map(num);
  return new Set(nums.map((n) => n.toFixed(4))).size > 1;
}

interface FieldMatch {
  field: string;
  score: number;
}

function matchFieldScored(header: string): FieldMatch | null {
  const h = header.trim();
  let best: FieldMatch | null = null;
  for (const [field, patterns] of Object.entries(SYNONYMS)) {
    for (let i = 0; i < patterns.length; i++) {
      if (patterns[i].test(h)) {
        // Earlier pattern = more specific = higher score.
        const score = patterns.length - i;
        if (!best || score > best.score) best = { field, score };
        break;
      }
    }
  }
  return best;
}

function matchField(header: string): string | null {
  return matchFieldScored(header)?.field ?? null;
}

// Resolve each field to at most one column, letting the most specific header
// win when several could claim the same field.
function bindColumns(headers: string[]): Record<string, number> {
  const bound: Record<string, { col: number; score: number }> = {};
  headers.forEach((h, i) => {
    const m = matchFieldScored(h);
    if (!m) return;
    const cur = bound[m.field];
    if (!cur || m.score > cur.score) bound[m.field] = { col: i, score: m.score };
  });
  const out: Record<string, number> = {};
  for (const [f, v] of Object.entries(bound)) out[f] = v.col;
  return out;
}

function sniffDelimiter(line: string): string {
  const candidates = [",", "\t", ";", "|"];
  let best = ",";
  let bestCount = 0;
  for (const d of candidates) {
    const c = line.split(d).length;
    if (c > bestCount) {
      bestCount = c;
      best = d;
    }
  }
  return best;
}

function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export const genericCsvAdapter: PosAdapter = {
  id: "generic-csv",
  label: "Delimited report (CSV / TSV)",
  formats: ["CSV", "TSV"],

  detect(payload: string): DetectionResult {
    const head = payload.slice(0, 3000).trim();
    if (!head) return { confidence: 0, reason: "empty" };
    if (/^\s*[<{[]/.test(head)) return { confidence: 0, reason: "looks like XML or JSON" };

    const lines = head.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { confidence: 0.05, reason: "no data rows" };

    const delim = sniffDelimiter(lines[0]);
    const headers = splitCsvLine(lines[0], delim);
    if (headers.length < 2) return { confidence: 0.05, reason: "single column" };

    const known = headers.filter((h) => matchField(h)).length;
    const consistent = lines.slice(1, 6).every((l) => Math.abs(splitCsvLine(l, delim).length - headers.length) <= 1);

    let confidence = 0.3;
    if (consistent) confidence += 0.2;
    confidence += Math.min(0.4, known * 0.12);
    return {
      confidence: Math.min(0.92, confidence),
      reason: `${headers.length} columns, ${known} recognized`,
    };
  },

  parse(payload: string): NormalizedDayReport {
    const lines = payload.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new PosParseError("Not enough rows to read", "generic-csv");

    const delim = sniffDelimiter(lines[0]);
    const headers = splitCsvLine(lines[0], delim);
    const rows = lines.slice(1).map((l) => splitCsvLine(l, delim));

    const bound = bindColumns(headers);
    const colOf = (field: string) => (field in bound ? bound[field] : -1);
    const dateCol = colOf("businessDate");

    const dateRaw = dateCol >= 0 ? rows.find((r) => r[dateCol])?.[dateCol] : "";
    const businessDate = normalizeDate(dateRaw || "");
    if (!businessDate) {
      throw new PosParseError("Couldn't find a date column — add one named 'Business Date'", "generic-csv");
    }

    const report = emptyReport(businessDate);

    // A day-level total behaves one of two ways in a per-row export: it's
    // stated once (blank on the other rows), or repeated identically on every
    // row. Either way the correct answer is that single value — summing it is
    // how a day's sales silently multiply by the number of departments. Only
    // genuinely varying values get summed.
    const dayValue = (field: string): number | null => {
      const c = colOf(field);
      if (c < 0) return null;
      const values = rows.map((r) => r[c]).filter((v) => v !== undefined && String(v).trim() !== "");
      if (values.length === 0) return null;
      const nums = values.map(num);
      const distinct = new Set(nums.map((n) => n.toFixed(4)));
      if (distinct.size === 1) return nums[0];
      return nums.reduce((s, n) => s + n, 0);
    };

    report.grossSales = dayValue("grossSales") ?? 0;
    report.netSales = dayValue("netSales") ?? 0;
    report.taxTotal = dayValue("taxTotal") ?? 0;
    const cc = dayValue("customerCount");
    report.customerCount = cc === null ? null : Math.round(cc);
    report.lotteryOnlineSales = dayValue("lotteryOnline");
    report.lotteryInstantSales = dayValue("lotteryInstant");
    report.lotteryPaidOut = dayValue("lotteryPaid");

    // Row-per-department layout: a name-ish column plus an amount column.
    // Columns already bound to a day-level total are excluded, except that a
    // bare "Amount" bound to netSales is really the per-row detail column when
    // a more specific total column (e.g. "Net Sales") also exists — reclaim it.
    const claimed = new Set(Object.values(bound));
    const netCol = colOf("netSales");
    const netIsGeneric = netCol >= 0 && /^amount$|^sales$/i.test(headers[netCol].trim());
    const hasSpecificTotal = headers.some((h, i) => i !== netCol && /^(net|gross|total)\s*_?sales$/i.test(h.trim()));
    if (netIsGeneric && hasSpecificTotal) {
      claimed.delete(netCol);
      report.netSales = 0; // re-derived from the detail rows below
    }

    const nameCol = headers.findIndex(
      (h, i) => !claimed.has(i) && /dept|department|category|product|description|name|item|grade|tender/i.test(h)
    );
    let amtCol = headers.findIndex((h, i) => !claimed.has(i) && i !== nameCol && /amount|sales|total|value|\$/i.test(h));

    // A sheet with one money column and a name column is the commonest export
    // there is: that column is simultaneously the per-row detail and (summed)
    // the day's total. Serving both roles is correct here — refusing to reuse
    // it is what silently drops every department row.
    //
    // Header wording is the wrong signal for this. "Net Sales" is a specific
    // header and still the per-row detail on a departments sheet. What
    // actually distinguishes detail from a repeated day total is whether the
    // values VARY across rows — the same test dayValue() uses. A column that
    // repeats one figure on every line is the day's total stated N times, and
    // reusing it would bill each department for the whole day.
    //
    // A single data row is the exception: "repeated" needs at least two rows
    // to mean anything, and one row under a name column is one department.
    if (amtCol < 0 && netCol >= 0 && nameCol >= 0 && (rows.length === 1 || varies(rows, netCol))) {
      amtCol = netCol;
    }

    const qtyCol = headers.findIndex((h, i) => !claimed.has(i) && i !== amtCol && /qty|quantity|count|units|gallons|volume/i.test(h));

    if (nameCol >= 0 && amtCol >= 0) {
      const isFuelCol = /grade|fuel/i.test(headers[nameCol]);
      const isTenderCol = /tender|payment/i.test(headers[nameCol]);
      for (const r of rows) {
        const name = r[nameCol];
        if (!name) continue;
        const amount = num(r[amtCol]);
        const qty = qtyCol >= 0 ? num(r[qtyCol]) : 0;
        if (isFuelCol) {
          report.fuel.push({ grade: canonicalGrade(name), gallons: qty, amount });
        } else if (isTenderCol) {
          report.tenders.push({ type: canonicalTender(name), amount, count: qty || undefined });
        } else {
          report.departments.push({ code: name, name, amount, count: qty || undefined });
        }
      }
    }

    if (!report.netSales) {
      report.netSales =
        report.departments.reduce((s, d) => s + d.amount, 0) + report.fuel.reduce((s, f) => s + f.amount, 0);
    }
    if (!report.grossSales) report.grossSales = report.netSales + report.taxTotal;
    return report;
  },
};

/* ---------------------------------------------------------
   JSON — modern cloud registers (Square, Clover, Lightspeed,
   and most in-house middleware) all POST JSON. Key names
   differ; shapes are close enough to walk generically.
--------------------------------------------------------- */

function deepFind(obj: unknown, re: RegExp, depth = 0): unknown {
  if (depth > 6 || obj === null || typeof obj !== "object") return undefined;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (re.test(k) && (typeof v === "number" || typeof v === "string")) return v;
  }
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === "object") {
      const found = deepFind(v, re, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function deepFindArray(obj: unknown, re: RegExp, depth = 0): Record<string, unknown>[] | undefined {
  if (depth > 6 || obj === null || typeof obj !== "object") return undefined;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (re.test(k) && Array.isArray(v) && v.every((x) => x && typeof x === "object")) {
      return v as Record<string, unknown>[];
    }
  }
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === "object") {
      const found = deepFindArray(v, re, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

function pick(row: Record<string, unknown>, re: RegExp): unknown {
  for (const [k, v] of Object.entries(row)) if (re.test(k)) return v;
  return undefined;
}

export const genericJsonAdapter: PosAdapter = {
  id: "generic-json",
  label: "JSON payload (cloud POS / middleware)",
  formats: ["JSON"],

  detect(payload: string): DetectionResult {
    const head = payload.trim();
    if (!/^[{[]/.test(head)) return { confidence: 0, reason: "not JSON" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(head);
    } catch {
      return { confidence: 0.05, reason: "starts like JSON but won't parse" };
    }
    const hasDate = deepFind(parsed, /date|day|period/i) !== undefined;
    const hasMoney = deepFind(parsed, /sales|amount|total|revenue/i) !== undefined;
    let confidence = 0.35;
    if (hasDate) confidence += 0.3;
    if (hasMoney) confidence += 0.25;
    return {
      confidence: Math.min(0.9, confidence),
      reason: `valid JSON${hasDate ? ", has a date" : ""}${hasMoney ? ", has sales figures" : ""}`,
    };
  },

  parse(payload: string): NormalizedDayReport {
    let root: unknown;
    try {
      root = JSON.parse(payload);
    } catch {
      throw new PosParseError("Payload isn't valid JSON", "generic-json");
    }
    if (Array.isArray(root)) root = { rows: root };

    const rawDate = String(deepFind(root, /business_?date|report_?date|^date$|sales_?date|day$/i) ?? "");
    const businessDate = normalizeDate(rawDate);
    if (!businessDate) throw new PosParseError("No recognizable date field in the payload", "generic-json");

    const report = emptyReport(businessDate);
    report.grossSales = num(deepFind(root, /gross/i) as string);
    report.netSales = num(deepFind(root, /net_?sales|net_?amount|^total$|total_?sales/i) as string);
    report.taxTotal = num(deepFind(root, /tax/i) as string);
    const cc = deepFind(root, /customer_?count|transaction_?count|ticket_?count/i);
    report.customerCount = cc === undefined ? null : Math.round(num(cc as string));

    const depts = deepFindArray(root, /departments?|categor|merchandise|items?|sales_?by/i);
    for (const d of depts ?? []) {
      const name = String(pick(d, /name|description|department|category|label/i) ?? "");
      const amount = num(pick(d, /amount|sales|total|value|money/i) as string);
      if (!name && !amount) continue;
      report.departments.push({
        code: String(pick(d, /code|id|number/i) ?? name),
        name: name || "Department",
        amount,
        count: num(pick(d, /count|qty|quantity|units/i) as string) || undefined,
      });
    }

    const fuel = deepFindArray(root, /fuel|grades?|pumps?/i);
    for (const f of fuel ?? []) {
      const grade = String(pick(f, /grade|name|product|description/i) ?? "");
      const gallons = num(pick(f, /gallons?|volume|qty|quantity|litres?/i) as string);
      const amount = num(pick(f, /amount|sales|total|value/i) as string);
      if (!grade && !gallons && !amount) continue;
      report.fuel.push({ grade: canonicalGrade(grade), gallons, amount });
    }

    const tenders = deepFindArray(root, /tenders?|payments?|payment_?types?|tender_?summary/i);
    for (const t of tenders ?? []) {
      const type = String(pick(t, /type|name|tender|method|description/i) ?? "");
      const amount = num(pick(t, /amount|total|value|sales/i) as string);
      if (!type && !amount) continue;
      report.tenders.push({ type: canonicalTender(type), amount, count: num(pick(t, /count|qty/i) as string) || undefined });
    }

    const online = deepFind(root, /lotto|online_?lottery/i);
    const instant = deepFind(root, /instant|scratch/i);
    const paid = deepFind(root, /lottery_?paid|lotto_?paid|lottery_?payout/i);
    report.lotteryOnlineSales = online === undefined ? null : num(online as string);
    report.lotteryInstantSales = instant === undefined ? null : num(instant as string);
    report.lotteryPaidOut = paid === undefined ? null : num(paid as string);

    if (!report.netSales) {
      report.netSales =
        report.departments.reduce((s, d) => s + d.amount, 0) + report.fuel.reduce((s, f) => s + f.amount, 0);
    }
    if (!report.grossSales) report.grossSales = report.netSales + report.taxTotal;
    return report;
  },
};
