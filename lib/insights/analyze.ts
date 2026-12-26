// Document analysis — the deliberately non-AI half.
//
// The obvious way to "add AI to uploads" is to have a model summarize the
// document. But a summary of an invoice is just the invoice again, shorter.
// What actually saves a store owner time is being told what to *do*: this
// cost went up and your retail didn't, so you're now making 12% instead of
// 28% — raise the price to $X to hold your margin.
//
// That is arithmetic, and arithmetic is the one thing a language model is
// worse at than a for-loop. So the analysis is deterministic and always
// runs; the model layer (lib/insights/read.ts) only handles the part it's
// genuinely better at — reading a PDF or a photo of a paper invoice.

export type Severity = "critical" | "warning" | "info";

export interface Finding {
  severity: Severity;
  title: string;
  detail: string;
  // The concrete thing to do about it, when there is one. Findings without
  // an action are observations; findings with one are work.
  action?: string;
  itemUpc?: string;
}

export interface InvoiceLineForAnalysis {
  upc: string;
  description: string;
  quantity: number;
  unitCost: number;
  extended: number;
  matched: boolean;
  previousCost: number | null;
  retailPrice: number | null;
  costChanged: boolean;
}

export interface InvoiceContext {
  invoiceNo: string;
  invoiceDate: string;
  total: number;
  lines: InvoiceLineForAnalysis[];
  // Prior invoices from the same vendor, for duplicate and trend detection.
  priorInvoiceNumbers: string[];
  priorInvoiceTotals: { invoiceNo: string; total: number; date: string }[];
}

const money = (n: number) => `$${Math.abs(n).toFixed(2)}`;
const pct = (n: number) => `${n.toFixed(1)}%`;

function marginPct(cost: number, retail: number): number {
  return retail > 0 ? ((retail - cost) / retail) * 100 : 0;
}

// Retail price that restores a target margin at the new cost, rounded to a
// price a store would actually put on a shelf.
export function priceForMargin(cost: number, targetMarginPct: number): number {
  if (targetMarginPct >= 100) return cost;
  const raw = cost / (1 - targetMarginPct / 100);
  // Round up to the next 9-cent ending — the convention almost every
  // convenience store already prices to.
  const rounded = Math.ceil(raw * 10) / 10 - 0.01;
  return rounded < raw ? rounded + 0.1 : rounded;
}

export function analyzeInvoice(ctx: InvoiceContext): Finding[] {
  const findings: Finding[] = [];

  // --- Duplicate invoice -------------------------------------------------
  if (ctx.invoiceNo && ctx.priorInvoiceNumbers.includes(ctx.invoiceNo)) {
    findings.push({
      severity: "critical",
      title: "This invoice number was already imported",
      detail: `Invoice ${ctx.invoiceNo} is already in your records. Importing it again would double-count ${money(ctx.total)} of purchases.`,
      action: "Check the Imported invoices list below before importing.",
    });
  }

  // --- Margin erosion ----------------------------------------------------
  // The finding that pays for the whole feature: a cost rose, retail didn't
  // follow, and nobody noticed until the month looked thin.
  for (const l of ctx.lines) {
    if (!l.costChanged || l.previousCost === null || l.retailPrice === null) continue;
    if (l.unitCost <= l.previousCost) continue;

    const oldMargin = marginPct(l.previousCost, l.retailPrice);
    const newMargin = marginPct(l.unitCost, l.retailPrice);
    const drop = oldMargin - newMargin;
    if (drop < 1) continue;

    const suggested = priceForMargin(l.unitCost, oldMargin);
    const rise = ((l.unitCost - l.previousCost) / l.previousCost) * 100;

    findings.push({
      severity: newMargin < 10 ? "critical" : "warning",
      title: `${l.description || l.upc}: cost up ${pct(rise)}`,
      detail: `Cost moved ${money(l.previousCost)} → ${money(l.unitCost)}. At the current retail of ${money(l.retailPrice)}, your margin drops from ${pct(oldMargin)} to ${pct(newMargin)}.`,
      action: `Raise retail to ${money(suggested)} to hold ${pct(oldMargin)}.`,
      itemUpc: l.upc,
    });
  }

  // --- Selling below cost ------------------------------------------------
  for (const l of ctx.lines) {
    if (l.retailPrice === null || l.retailPrice <= 0) continue;
    if (l.unitCost <= l.retailPrice) continue;
    findings.push({
      severity: "critical",
      title: `${l.description || l.upc}: selling below cost`,
      detail: `You pay ${money(l.unitCost)} and sell for ${money(l.retailPrice)} — losing ${money(l.unitCost - l.retailPrice)} on every unit.`,
      action: `Raise retail above ${money(l.unitCost)} or stop stocking it.`,
      itemUpc: l.upc,
    });
  }

  // --- Cost decreases (worth catching too) -------------------------------
  const drops = ctx.lines.filter(
    (l) => l.costChanged && l.previousCost !== null && l.unitCost < l.previousCost
  );
  if (drops.length > 0) {
    const saved = drops.reduce((s, l) => s + (l.previousCost! - l.unitCost) * l.quantity, 0);
    findings.push({
      severity: "info",
      title: `${drops.length} item${drops.length === 1 ? "" : "s"} got cheaper`,
      detail: `Costs came down on ${drops.map((l) => l.description || l.upc).slice(0, 3).join(", ")}${drops.length > 3 ? ` and ${drops.length - 3} more` : ""}, saving ${money(saved)} on this order.`,
      action: "Leave retail where it is and take the extra margin, or pass some on.",
    });
  }

  // --- Unmatched items ---------------------------------------------------
  const unmatched = ctx.lines.filter((l) => !l.matched);
  if (unmatched.length > 0) {
    findings.push({
      severity: "warning",
      title: `${unmatched.length} item${unmatched.length === 1 ? " isn't" : "s aren't"} in your price book`,
      detail: `${unmatched.map((l) => l.description || l.upc).slice(0, 4).join(", ")}${unmatched.length > 4 ? ` and ${unmatched.length - 4} more` : ""}. Their margins can't be tracked until they're added.`,
      action: "Add them under Price Book so future invoices match automatically.",
    });
  }

  // --- Quantity / total anomalies ---------------------------------------
  // A fat-fingered quantity is the most common invoice-entry error, and the
  // cheapest one to catch before it's posted.
  for (const l of ctx.lines) {
    if (l.quantity > 0 && l.unitCost > 0) {
      const expected = l.quantity * l.unitCost;
      if (l.extended > 0 && Math.abs(expected - l.extended) > Math.max(0.02, expected * 0.02)) {
        findings.push({
          severity: "warning",
          title: `${l.description || l.upc}: line doesn't add up`,
          detail: `${l.quantity} × ${money(l.unitCost)} is ${money(expected)}, but the line total says ${money(l.extended)}.`,
          action: "Check the invoice — one of the three numbers is wrong.",
          itemUpc: l.upc,
        });
      }
    }
  }

  const lineSum = ctx.lines.reduce((s, l) => s + l.extended, 0);
  if (ctx.total > 0 && Math.abs(lineSum - ctx.total) > Math.max(0.05, ctx.total * 0.01)) {
    findings.push({
      severity: "warning",
      title: "Line items don't sum to the invoice total",
      detail: `The lines add to ${money(lineSum)}, but the invoice total reads ${money(ctx.total)} — a ${money(Math.abs(lineSum - ctx.total))} gap.`,
      action: "This is usually tax, freight, or a missed line. Confirm before importing.",
    });
  }

  // --- Spend trend -------------------------------------------------------
  if (ctx.priorInvoiceTotals.length >= 2) {
    const avg = ctx.priorInvoiceTotals.reduce((s, p) => s + p.total, 0) / ctx.priorInvoiceTotals.length;
    if (avg > 0 && ctx.total > avg * 1.5) {
      findings.push({
        severity: "info",
        title: "Larger order than usual",
        detail: `${money(ctx.total)} against a recent average of ${money(avg)} from this vendor.`,
        action: "Expected if you're stocking up; worth a look if not.",
      });
    }
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

// One-line plain-English verdict for the top of the preview, so the common
// case ("nothing to worry about") doesn't require reading a list.
export function summarize(findings: Finding[], lineCount: number): string {
  const crit = findings.filter((f) => f.severity === "critical").length;
  const warn = findings.filter((f) => f.severity === "warning").length;

  if (crit > 0) {
    return `${lineCount} lines read. ${crit} thing${crit === 1 ? "" : "s"} need${crit === 1 ? "s" : ""} your attention before importing.`;
  }
  if (warn > 0) {
    return `${lineCount} lines read. ${warn} thing${warn === 1 ? "" : "s"} worth a look, nothing blocking.`;
  }
  return `${lineCount} lines read. Nothing unusual — safe to import.`;
}
