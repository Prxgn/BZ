// NAXML (Conexxus / PCATS) — the actual published standard for convenience
// store and petroleum POS data exchange. Gilbarco Passport, Verifone
// Commander, and most modern c-store systems can emit it, which makes this
// the highest-value adapter to support: one implementation covers many
// brands. Element names vary a little by version (3.x vs 4.x) and by vendor,
// so lookups here are tag-name based rather than path based.

import { parseXml, findAll, find, textOf, type XmlNode } from "../xml";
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

function firstText(node: XmlNode, tags: string[]): string {
  for (const t of tags) {
    const v = textOf(node, t);
    if (v) return v;
  }
  return "";
}

export const naxmlAdapter: PosAdapter = {
  id: "naxml",
  label: "NAXML (Conexxus / PCATS)",
  formats: ["XML"],

  detect(payload: string): DetectionResult {
    const s = payload.slice(0, 4000);
    if (!/<\w/.test(s)) return { confidence: 0, reason: "not XML" };

    let score = 0;
    const hits: string[] = [];
    const signals: [RegExp, number, string][] = [
      [/NAXML|nax:/i, 0.5, "NAXML namespace"],
      [/MovementReport|MovementHeader/i, 0.35, "MovementReport"],
      [/MerchandiseCodeMovement|MerchandiseCode/i, 0.2, "MerchandiseCodeMovement"],
      [/FuelProductMovement|FuelGradeMovement/i, 0.2, "FuelProductMovement"],
      [/TenderMovement/i, 0.15, "TenderMovement"],
      [/BusinessDate/i, 0.15, "BusinessDate"],
      [/POSJournal|SalesMovement/i, 0.1, "POS journal"],
    ];
    for (const [re, w, label] of signals) {
      if (re.test(s)) {
        score += w;
        hits.push(label);
      }
    }
    return {
      confidence: Math.min(1, score),
      reason: hits.length ? `matched ${hits.join(", ")}` : "XML but no NAXML markers",
    };
  },

  parse(payload: string): NormalizedDayReport {
    const doc = parseXml(payload);
    if (!doc) throw new PosParseError("Could not read the XML", "naxml");

    const header = find(doc, "MovementHeader") || find(doc, "TransmissionHeader") || doc;
    const rawDate =
      firstText(header, ["BusinessDate", "ReportDate", "TransmissionDate", "EndDate"]) ||
      firstText(doc, ["BusinessDate", "ReportDate"]);
    const businessDate = normalizeDate(rawDate);
    if (!businessDate) throw new PosParseError("No business date found in the report", "naxml");

    const report = emptyReport(businessDate);

    // --- Merchandise / department movement ---
    const deptNodes = [
      ...findAll(doc, "MerchandiseCodeMovement"),
      ...findAll(doc, "MerchandiseCodeSummary"),
      ...findAll(doc, "DepartmentMovement"),
    ];
    for (const n of deptNodes) {
      const code = firstText(n, ["MerchandiseCode", "DepartmentID", "DepartmentCode", "Code"]);
      const name = firstText(n, ["MerchandiseCodeDescription", "DepartmentName", "Description", "Name"]);
      const amount = num(firstText(n, ["SalesAmount", "Amount", "NetSalesAmount", "TotalAmount"]));
      const count = num(firstText(n, ["SalesQuantity", "Quantity", "TransactionCount", "Count"]));
      if (!code && !name && !amount) continue;
      report.departments.push({
        code: code || name || "—",
        name: name || code || "Department",
        amount,
        count: count || undefined,
      });
    }

    // --- Fuel movement ---
    const fuelNodes = [
      ...findAll(doc, "FuelProductMovement"),
      ...findAll(doc, "FuelGradeMovement"),
      ...findAll(doc, "FuelProductSummary"),
    ];
    for (const n of fuelNodes) {
      const grade = firstText(n, ["FuelGradeDescription", "FuelProductDescription", "FuelGradeID", "ProductCode", "Description"]);
      const gallons = num(firstText(n, ["FuelGradeVolume", "Volume", "SalesVolume", "Quantity", "Gallons"]));
      const amount = num(firstText(n, ["FuelGradeAmount", "SalesAmount", "Amount", "TotalAmount"]));
      if (!grade && !gallons && !amount) continue;
      report.fuel.push({
        grade: canonicalGrade(grade),
        gallons,
        amount,
        pricePerGallon: gallons ? Number((amount / gallons).toFixed(3)) : undefined,
      });
    }

    // --- Tenders ---
    for (const n of [...findAll(doc, "TenderMovement"), ...findAll(doc, "TenderSummary")]) {
      const type = firstText(n, ["TenderCode", "TenderType", "TenderSubCode", "Description", "Name"]);
      const amount = num(firstText(n, ["TenderAmount", "Amount", "SalesAmount", "TotalAmount"]));
      const count = num(firstText(n, ["TenderCount", "Count", "TransactionCount"]));
      if (!type && !amount) continue;
      report.tenders.push({ type: canonicalTender(type), amount, count: count || undefined });
    }

    // --- Totals ---
    const totalsNode = find(doc, "SalesTotals") || find(doc, "TransactionSummary") || doc;
    report.grossSales = num(firstText(totalsNode, ["GrossSalesAmount", "GrossAmount", "TotalSalesAmount"]));
    report.netSales = num(firstText(totalsNode, ["NetSalesAmount", "NetAmount", "TotalNetSales"]));
    report.taxTotal = num(firstText(totalsNode, ["TaxAmount", "SalesTaxAmount", "TotalTaxAmount"]));
    const cust = firstText(totalsNode, ["CustomerCount", "TransactionCount", "CustomerCountTotal"]);
    report.customerCount = cust ? num(cust) : null;

    // Lottery often arrives as its own movement block rather than a department.
    for (const n of findAll(doc, "LotteryMovement")) {
      const kind = firstText(n, ["LotteryType", "Description", "Name"]).toLowerCase();
      const amount = num(firstText(n, ["SalesAmount", "Amount"]));
      const paid = num(firstText(n, ["PayoutAmount", "PaidAmount"]));
      if (/instant|scratch/.test(kind)) report.lotteryInstantSales = amount;
      else if (/online|draw|lotto/.test(kind)) report.lotteryOnlineSales = amount;
      if (paid) report.lotteryPaidOut = (report.lotteryPaidOut || 0) + paid;
    }

    // Fall back to department rows when there's no dedicated lottery block.
    if (report.lotteryInstantSales === null || report.lotteryOnlineSales === null) {
      for (const d of report.departments) {
        const n = d.name.toLowerCase();
        if (report.lotteryInstantSales === null && /instant|scratch/.test(n)) report.lotteryInstantSales = d.amount;
        if (report.lotteryOnlineSales === null && /lotto|online lottery|lottery/.test(n) && !/scratch|instant/.test(n)) {
          report.lotteryOnlineSales = d.amount;
        }
      }
    }

    // Derive whichever total the vendor left out rather than showing a zero.
    if (!report.netSales && report.grossSales) report.netSales = report.grossSales - report.taxTotal;
    if (!report.grossSales && report.netSales) report.grossSales = report.netSales + report.taxTotal;
    if (!report.netSales && !report.grossSales) {
      const dept = report.departments.reduce((s, d) => s + d.amount, 0);
      const fuel = report.fuel.reduce((s, f) => s + f.amount, 0);
      report.netSales = dept + fuel;
      report.grossSales = report.netSales + report.taxTotal;
    }

    return report;
  },
};
