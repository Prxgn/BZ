// Report output. Three ways out, all client-side — no server round trip, no
// PDF library in the bundle. Print uses the browser's own print pipeline
// (which is also how you get a PDF: "Save as PDF" in the print dialog), and
// CSV is what actually gets opened in Excel by anyone doing real work.

export interface ExportColumn {
  key: string;
  label: string;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote when the value contains a delimiter, quote, or newline — and
  // double any embedded quotes, per RFC 4180.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns: ExportColumn[], rows: Record<string, unknown>[]): string {
  const head = columns.map((c) => csvCell(c.label)).join(",");
  const body = rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(","));
  return [head, ...body].join("\r\n");
}

export function downloadCsv(filename: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  // The BOM is what makes Excel open a UTF-8 CSV without mangling accents
  // and currency symbols — without it, "£" becomes "Â£" on a default
  // Windows install.
  const blob = new Blob(["﻿" + toCsv(columns, rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function printReport() {
  window.print();
}

// A stable, sortable filename: store-report-2026-09-01_to_2026-09-07.csv
export function reportFilename(prefix: string, start: string, end: string): string {
  const clean = prefix.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return start === end ? `${clean}-${start}` : `${clean}-${start}_to_${end}`;
}
