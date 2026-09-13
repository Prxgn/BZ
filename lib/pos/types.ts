// The single shape every register's data gets converted into, no matter what
// brand of POS it came from or what format it arrived in. Adapters are the
// only code that knows about vendor quirks; everything downstream (UI,
// reports, reconciliation) reads this and only this.

export interface NormalizedDepartment {
  code: string;
  name: string;
  amount: number;
  count?: number;
  taxable?: boolean;
}

export interface NormalizedFuelGrade {
  grade: string; // "REG" | "MID" | "PRE" | "DSL" or whatever the site calls it
  gallons: number;
  amount: number;
  pricePerGallon?: number;
}

export interface NormalizedTender {
  type: string; // cash, credit, debit, ebt, check, gift...
  amount: number;
  count?: number;
}

export interface NormalizedDayReport {
  businessDate: string; // YYYY-MM-DD
  grossSales: number;
  netSales: number;
  taxTotal: number;
  customerCount: number | null;
  departments: NormalizedDepartment[];
  fuel: NormalizedFuelGrade[];
  tenders: NormalizedTender[];
  lotteryOnlineSales: number | null;
  lotteryInstantSales: number | null;
  lotteryPaidOut: number | null;
  // Anything the adapter recognized but the normalized shape has no home for.
  // Kept so a site can be debugged without re-pulling from the register.
  extra?: Record<string, unknown>;
}

export interface DetectionResult {
  // 0 = definitely not mine, 1 = certain. Adapters should be honest here:
  // returning a high number on a weak signal is how the wrong parser wins.
  confidence: number;
  reason: string;
}

export interface PosAdapter {
  id: string;
  label: string;
  // What this adapter expects to receive, for the setup screen's benefit.
  formats: string[];
  detect(payload: string, contentType?: string): DetectionResult;
  parse(payload: string): NormalizedDayReport;
}

export class PosParseError extends Error {
  constructor(
    message: string,
    public adapterId: string
  ) {
    super(message);
    this.name = "PosParseError";
  }
}

/* ---------------------------------------------------------
   Shared helpers — the same defensive parsing every adapter
   needs, in one place rather than copy-pasted per vendor.
--------------------------------------------------------- */

export function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  // Registers emit money as "1,234.56", "$1234.56", "(12.34)" for negatives,
  // and occasionally "1234.56-" with a trailing sign.
  const s = v.trim().replace(/[$,\s]/g, "");
  if (!s) return 0;
  const parenNeg = /^\(.*\)$/.test(s);
  const trailNeg = /-$/.test(s);
  const cleaned = s.replace(/[()]/g, "").replace(/-$/, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return parenNeg || trailNeg ? -n : n;
}

// Registers disagree wildly on date format. Accept the common ones and
// always emit YYYY-MM-DD.
export function normalizeDate(v: string): string | null {
  const s = String(v || "").trim();
  if (!s) return null;

  // ISO, possibly with a time component
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;

  // MM/DD/YYYY or M/D/YY
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) {
    const mm = m[1].padStart(2, "0");
    const dd = m[2].padStart(2, "0");
    let yyyy = m[3];
    if (yyyy.length === 2) yyyy = Number(yyyy) > 70 ? `19${yyyy}` : `20${yyyy}`;
    return `${yyyy}-${mm}-${dd}`;
  }

  // YYYYMMDD
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;

  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return null;
}

export function emptyReport(businessDate: string): NormalizedDayReport {
  return {
    businessDate,
    grossSales: 0,
    netSales: 0,
    taxTotal: 0,
    customerCount: null,
    departments: [],
    fuel: [],
    tenders: [],
    lotteryOnlineSales: null,
    lotteryInstantSales: null,
    lotteryPaidOut: null,
  };
}

// Grade naming is a free-for-all across vendors ("UNL", "Unleaded", "87",
// "Regular", "REG"). Fold them onto a small set so fuel totals actually add up.
export function canonicalGrade(raw: string): string {
  const s = String(raw || "").toUpperCase();
  if (/DIESEL|DSL|\bDIE\b/.test(s)) return "DSL";
  if (/PREM|PRE\b|SUPER|93|91/.test(s)) return "PRE";
  if (/MID|PLUS|89/.test(s)) return "MID";
  if (/REG|UNL|87|REGULAR/.test(s)) return "REG";
  if (/KERO/.test(s)) return "KERO";
  if (/E85/.test(s)) return "E85";
  return s.slice(0, 8) || "OTHER";
}

export function canonicalTender(raw: string): string {
  const s = String(raw || "").toUpperCase();
  if (/CASH/.test(s)) return "cash";
  if (/CREDIT|VISA|MASTER|AMEX|DISCOVER|\bCC\b/.test(s)) return "credit";
  if (/DEBIT/.test(s)) return "debit";
  if (/EBT|FOOD ?STAMP|SNAP/.test(s)) return "ebt";
  if (/CHECK|CHEQUE/.test(s)) return "check";
  if (/GIFT/.test(s)) return "gift";
  if (/LOTT/.test(s)) return "lottery";
  return s.toLowerCase().slice(0, 16) || "other";
}
