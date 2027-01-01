import { newRecordId } from "@/lib/recordId";
import { gtin, sameProduct } from "@/lib/pricebook/upc";
import type { ParsedInvoice } from "./parse";
import { costMove, invoiceTotal, keptForStore, outOfBook, sellingAt, type CostMove, type KnownItem, type ReceivedLine } from "./receiving";
import { departmentFor, type StoreDepartment } from "./scan/departments";
import type { ScannedItem, ScannedPage } from "./scan/reader";

/**
 * An invoice that has been read and not yet recorded.
 *
 * A machine read it, so everything here is about one question: could a line
 * be missing or wrong? The paper usually answers it — a printed total, a
 * printed case count, a page number — and this checks all three before it
 * lets anything be recorded. No React and no browser, so check.ts can run it.
 */
export interface DraftLine {
  key: string;
  upc: string;
  name: string;
  pack: string;
  departmentId: string | null;
  cases: number | null;
  unitsPerCase: number | null;
  caseCost: number | null;
  charge: boolean;
  /** The store keeps it for itself: received, costed, never sold. */
  notForSale?: boolean;
  status: "ok" | "check";
  issues: string[];
  page: number | null;
  image?: string;
}

export interface Draft {
  id: string;
  vendor: string;
  number: string;
  /** The number as read, when its readings differed; empty otherwise. */
  unsureNumber: string;
  date: string;
  due: string;
  received: string;
  lines: DraftLine[];
  /** Totals and case counts the paper prints, one per page that has them. */
  totals: number[];
  caseCounts: number[];
  pageNumbers: number[];
  /** "Page 1 of 3": how many pages the paper says there are, or 0. */
  pagesPrinted: number;
  pageCount: number;
  hardToRead: boolean;
  scanned: boolean;
  notDelivered: string[];
  /** Pages that look like one already here, held back until somebody says. */
  repeats: { file: string; lines: DraftLine[] }[];
  /** The warnings somebody has compared with the paper and accepted. */
  accepted: string;
  photos: string[];
}

export interface Context {
  known: Record<string, KnownItem>;
  vendors: string[];
  departments: StoreDepartment[];
  today: string;
}

const cents = (n: number) => Math.round(n * 100);

export function blankLine(over: Partial<DraftLine> = {}): DraftLine {
  return {
    key: newRecordId(), upc: "", name: "", pack: "", departmentId: null, cases: 1, unitsPerCase: null, caseCost: null,
    charge: false, status: "ok", issues: [], page: null, ...over,
  };
}

export function blankDraft(over: Partial<Draft> = {}): Draft {
  return {
    id: newRecordId(), vendor: "", number: "", unsureNumber: "", date: "", due: "", received: "", lines: [], totals: [], caseCounts: [], pageNumbers: [],
    pagesPrinted: 0, pageCount: 1, hardToRead: false, scanned: false, notDelivered: [], repeats: [], accepted: "", photos: [], ...over,
  };
}

/* ---------------- Names ---------------- */

const words = (v: string) =>
  v.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter((w) => w && !["the", "inc", "llc", "co", "company"].includes(w));

/** "Gold Coast Eagle Dist." and "Gold Coast Eagle" are one supplier. */
export function sameVendor(a: string, b: string): boolean {
  const x = words(a).join("");
  const y = words(b).join("");
  return !x || !y || x.startsWith(y) || y.startsWith(x);
}

/** A supplier the store already has, if its name is printed on the page.
    So the second invoice from anybody fills in its own vendor. */
export function vendorOnPage(text: string, vendors: string[]): string {
  const page = ` ${words(text.replace(/\n/g, " ")).join(" ")} `;
  const hit = vendors
    .map((v) => ({ v, w: words(v) }))
    // One short word is on every invoice there is.
    .filter(({ w }) => w.join("").length >= 6 && page.includes(` ${w.slice(0, 3).join(" ")} `));
  return hit.sort((a, b) => b.w.length - a.w.length)[0]?.v ?? "";
}

/* ---------------- Figures ---------------- */

export const asReceived = (l: DraftLine): ReceivedLine => ({
  upc: l.upc, description: l.name, departmentId: l.departmentId, cases: l.cases ?? 0, unitsPerCase: l.unitsPerCase ?? 0, caseCost: l.caseCost ?? 0, charge: l.charge,
  notForSale: !l.charge && l.notForSale === true,
});
export const goods = (d: Draft) => d.lines.filter((l) => !l.charge);
export const totalOf = (d: Draft) => invoiceTotal(d.lines.map(asReceived));
export const casesOf = (d: Draft) => goods(d).reduce((n, l) => n + (l.cases ?? 0), 0);
export const needUnits = (d: Draft) => goods(d).filter((l) => !(Number(l.unitsPerCase) > 0));
export const toCheck = (d: Draft) => d.lines.filter((l) => l.status !== "ok");

/** Several pages can print a total. One that matches the lines is trusted,
    otherwise the largest, which is the final one. */
export const printedTotal = (d: Draft) =>
  d.totals.find((t) => cents(t) === cents(totalOf(d))) ?? (d.totals.length ? Math.max(...d.totals) : null);
/** "Total items" can mean cases or lines, depending on who printed it. */
const countFits = (d: Draft, n: number) => Math.abs(n - casesOf(d)) < 0.001 || n === goods(d).length;
export const printedCases = (d: Draft) => d.caseCounts.find((n) => countFits(d, n)) ?? (d.caseCounts.length ? Math.max(...d.caseCounts) : null);

const usd = (n: number) => `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/** Everything that suggests a line or a page is missing. */
export function doubts(d: Draft): string[] {
  const out: string[] = [];
  const total = totalOf(d);
  const printed = printedTotal(d);
  const count = printedCases(d);
  if (printed !== null && cents(printed) !== cents(total)) {
    out.push(`The invoice prints a total of ${usd(printed)} and these lines add up to ${usd(total)}. Look for a missing line, a misread one, or tax and fees to add as a charge.`);
  }
  if (count !== null && !countFits(d, count)) {
    out.push(`The invoice prints ${count} cases and these lines add up to ${casesOf(d)}. Look for a missing line or a wrong quantity.`);
  }
  /* Nothing on the paper to add up to, so nothing here can notice a line
     that was never read. Only a person counting can. */
  if (d.scanned && printed === null && count === null) {
    const n = goods(d).length;
    out.push(`No total or case count was found on this invoice, so there is nothing to check the lines against. Count them on the paper: there ${n === 1 ? "is 1" : `are ${n}`} here.`);
  }
  const last = Math.max(0, d.pagesPrinted, ...d.pageNumbers);
  const gone = Array.from({ length: last }, (_, i) => i + 1).filter((n) => !d.pageNumbers.includes(n));
  if (gone.length) out.push(`Page ${gone.join(", ")} of this invoice has not been scanned.`);
  if (d.unsureNumber && d.unsureNumber === d.number) out.push(`The invoice number was hard to read. Check that it is ${d.number}.`);
  if (d.hardToRead) out.push("Much of this photo could not be read reliably. Compare every line with the paper, or take it again flat and in even light.");
  if (d.repeats.length) out.push("A page that looks like a repeat is being held back.");
  return out;
}

/** What proves nothing was skipped, in words, or null when nothing does. */
export function proof(d: Draft): string | null {
  const printed = printedTotal(d);
  if (printed !== null && cents(printed) === cents(totalOf(d))) return `Every line is accounted for: it matches the ${usd(printed)} printed on the invoice.`;
  const count = printedCases(d);
  if (printed === null && count !== null && countFits(d, count)) return `Nothing skipped: it matches the count of ${count} printed on the invoice.`;
  return null;
}

/** What stands between this and being recorded, or null when it is ready. */
export function blocker(d: Draft): string | null {
  if (!d.lines.length) return "No lines yet.";
  const flagged = toCheck(d).length;
  if (flagged) return `${flagged} highlighted ${flagged === 1 ? "line needs" : "lines need"} checking first.`;
  if (d.lines.some((l) => l.cases === null || l.caseCost === null)) return "A line has no quantity or no cost.";
  const units = needUnits(d).length;
  if (units) return `Fill in units per case on ${units} ${units === 1 ? "line" : "lines"}.`;
  const gaps = ([["vendor", "vendor"], ["number", "invoice number"], ["date", "invoice date"], ["received", "received date"]] as const)
    .filter(([k]) => !d[k].trim()).map(([, label]) => label);
  if (gaps.length) return `Fill in the ${gaps.join(", ")}.`;
  const worries = doubts(d);
  if (worries.length && d.accepted !== worries.join()) return "Tick the box above once you have compared it with the paper.";
  return null;
}

/** The cost move on a line. A line still in doubt raises no alarm: half of
    those would be the reader's mistake rather than the supplier's price. */
export function moveOn(l: DraftLine, known: Record<string, KnownItem>, received: string): CostMove | null {
  if (l.charge || l.status !== "ok" || !l.upc || !l.caseCost || !l.unitsPerCase) return null;
  return costMove({ caseCost: l.caseCost, unitsPerCase: l.unitsPerCase }, known[l.upc], received);
}

/* ---------------- From paper to lines ---------------- */

/** What the store already knows about the barcode, put onto the line. */
export function applyKnown(l: DraftLine, vendor: string, ctx: Context, section = ""): DraftLine {
  const known = ctx.known[l.upc];
  const next = { ...l, issues: [...l.issues] };
  next.departmentId = known?.departmentId ?? l.departmentId ?? departmentFor({ name: l.name, section, pack: l.pack }, vendor, ctx.departments);
  if (!known) return next;
  /* Remembered, so the cups are marked once and not on every delivery. And
     an item that is selling stays so, whatever the line was marked while
     its barcode was still being typed. */
  next.notForSale = !known.forSale || keptForStore(l.notForSale, known);
  if (known.description) next.name = known.description;
  // A barcode the store already carries is not misread, whatever its
  // check digit says.
  if (next.issues.length === 1 && /check digit/.test(next.issues[0])) {
    next.issues = [];
    next.status = "ok";
  }
  if (known.unitsPerCase) {
    if (l.unitsPerCase && l.unitsPerCase !== known.unitsPerCase) {
      next.status = "check";
      next.issues.push(`The invoice shows ${l.unitsPerCase} units per case and your records say ${known.unitsPerCase}`);
    }
    next.unitsPerCase = known.unitsPerCase;
  }
  return next;
}

function fromScan(it: ScannedItem, page: number | null, vendor: string, ctx: Context): DraftLine {
  const l = blankLine({
    // A crease or a stamp beside the name reads as a mark in front of it.
    upc: it.upc, name: it.name.replace(/^[^\p{L}\p{N}]+/u, ""), pack: it.pack, cases: it.qty, unitsPerCase: it.unitsPerCase, caseCost: it.unitCost,
    status: it.status, issues: it.issues, page, image: it.image,
  });
  return it.unread ? l : applyKnown(l, vendor, ctx, it.section);
}

const sorted = (lines: DraftLine[]) =>
  [...lines].sort((a, b) => Number(a.charge) - Number(b.charge) || (a.page ?? 1e6) - (b.page ?? 1e6));

/** Put a page that has been read where it belongs: onto the invoice it is
    part of, or a new one. */
export function addPage(drafts: Draft[], page: ScannedPage, file: string, ctx: Context): Draft[] {
  const read = page.vendor || vendorOnPage(page.rawText, ctx.vendors);
  const vendor = (read && [...ctx.vendors, ...drafts.map((d) => d.vendor)].find((v) => v && sameVendor(v, read))) || read;
  const lines = page.items.map((it) => fromScan(it, page.pageNumber, vendor, ctx));
  const onto = page.invoiceNumber ? drafts.find((d) => d.number === page.invoiceNumber && sameVendor(d.vendor, vendor)) : undefined;
  const base = onto ?? blankDraft({ pageCount: 0, scanned: true });

  /* The same page photographed twice would double the stock and the bill.
     It is held back and named rather than dropped, because a supplier can
     genuinely bill the same few things on two pages. */
  const have = base.lines.map(sig);
  const again = lines.filter((l) => {
    const i = have.indexOf(sig(l));
    if (i >= 0) have.splice(i, 1);
    return i >= 0;
  }).length;
  const newPage = page.pageNumber !== null && !base.pageNumbers.includes(page.pageNumber);
  const repeat = lines.length > 2 ? again >= lines.length * 0.6 : lines.length > 0 && again === lines.length && !newPage;

  const next: Draft = repeat
    ? { ...base, repeats: [...base.repeats, { file, lines }] }
    : {
        ...base,
        lines: sorted([...base.lines, ...lines]),
        totals: page.printedTotal ? [...base.totals, page.printedTotal] : base.totals,
        caseCounts: page.printedCases ? [...base.caseCounts, page.printedCases] : base.caseCounts,
        pageNumbers: page.pageNumber ? [...base.pageNumbers, page.pageNumber] : base.pageNumbers,
        pagesPrinted: Math.max(base.pagesPrinted, page.pageOf ?? 0),
        pageCount: base.pageCount + 1,
        hardToRead: base.hardToRead || page.hardToRead,
        notDelivered: [...base.notDelivered, ...page.notDelivered.map((n) => n.name || n.upc)],
        photos: [...base.photos, ...page.photos],
        vendor: base.vendor || vendor,
        number: base.number || page.invoiceNumber,
        unsureNumber: base.number ? base.unsureNumber : page.numberUnsure ? page.invoiceNumber : "",
        date: base.date || page.invoiceDate,
        due: base.due || page.dueDate,
        // Goods come with their invoice, so that is the day, unless the
        // reader has the year wrong and it has not happened yet.
        received: base.received || (page.invoiceDate && page.invoiceDate <= ctx.today ? page.invoiceDate : ctx.today),
      };
  return onto ? drafts.map((d) => (d === onto ? next : d)) : [...drafts, next];
}

// Not every invoice prints barcodes, and without the name two different
// things at one price would look like the same line twice.
const sig = (l: DraftLine) => `${l.upc || l.name.toLowerCase()}|${l.cases}|${l.caseCost}`;

/** Two open invoices that turn out to be one, once a number is typed in. */
export function joinTwin(drafts: Draft[], id: string): Draft[] {
  const from = drafts.find((d) => d.id === id);
  const into = from?.number ? drafts.find((d) => d.id !== id && d.number === from.number && sameVendor(d.vendor, from.vendor)) : undefined;
  if (!from || !into) return drafts;
  const joined: Draft = {
    ...into,
    lines: sorted([...into.lines, ...from.lines]),
    totals: [...into.totals, ...from.totals],
    caseCounts: [...into.caseCounts, ...from.caseCounts],
    pageNumbers: [...into.pageNumbers, ...from.pageNumbers],
    pagesPrinted: Math.max(into.pagesPrinted, from.pagesPrinted),
    repeats: [...into.repeats, ...from.repeats],
    notDelivered: [...into.notDelivered, ...from.notDelivered],
    photos: [...into.photos, ...from.photos],
    pageCount: into.pageCount + from.pageCount,
    hardToRead: into.hardToRead || from.hardToRead,
    scanned: into.scanned || from.scanned,
    vendor: into.vendor || from.vendor,
    date: into.date || from.date,
    due: into.due || from.due,
    received: into.received || from.received,
  };
  return drafts.filter((d) => d !== from).map((d) => (d === into ? joined : d));
}

/** A CSV or JSON file, which already says what it means. Its quantities and
    costs are per unit, so a "case" of it is one. */
export function fromFile(parsed: ParsedInvoice, ctx: Context): Draft {
  return blankDraft({
    number: parsed.invoiceNo, date: parsed.invoiceDate, received: parsed.invoiceDate <= ctx.today ? parsed.invoiceDate : ctx.today,
    totals: parsed.format === "json" && parsed.total ? [parsed.total] : [],
    lines: parsed.lines.map((l) => {
      const known = ctx.known[l.upc];
      const adds = Math.abs(l.quantity * l.unitCost - l.extended) < 0.011;
      return blankLine({
        upc: l.upc, name: known?.description || l.description, cases: l.quantity, unitsPerCase: 1, caseCost: l.unitCost,
        departmentId: known?.departmentId ?? departmentFor({ name: l.description }, "", ctx.departments),
        status: adds ? "ok" : "check",
        issues: adds ? [] : [`${l.quantity} × ${l.unitCost} is not the ${usd(l.extended)} on the line`],
      });
    }),
  });
}

/** The keys a page's barcodes should be looked up under: as printed. */
export const barcodesOn = (lines: { upc: string }[]) => [...new Set(lines.map((l) => l.upc).filter((u) => gtin(u)))];

/**
 * Why a line on the screen is staying out of the price book, or null when
 * it is going in. A line nobody has started on is left alone: a blank row
 * that already complains is read as an error in the form.
 */
export function keptOut(l: DraftLine, known: Record<string, KnownItem>): string | null {
  if (l.charge || !(l.name.trim() || l.upc.trim())) return null;
  return outOfBook(l, known[l.upc]);
}

/** How many lines of goods are staying out of the price book. */
export const keptOutCount = (d: Draft, known: Record<string, KnownItem>) => goods(d).filter((l) => keptOut(l, known)).length;

/** Mark a line as the store's own, or for sale, and every other line of the
    same product with it. A line with no barcode is only itself, and one
    that is staying out of the price book has no item to switch off. */
export function setNotForSale(d: Draft, key: string, on: boolean, known: Record<string, KnownItem>): Draft {
  const line = d.lines.find((l) => l.key === key);
  if (!line || line.charge) return d;
  const same = (l: DraftLine) => l.key === key || (!l.charge && sameProduct(l.upc, line.upc));
  return { ...d, lines: d.lines.map((l) => (same(l) ? { ...l, notForSale: keptOut(l, known) === null && keptForStore(on, known[l.upc]) } : l)) };
}

/** Why a line's box cannot be ticked, or null when it can. */
export function lockedOnSale(l: DraftLine, known: Record<string, KnownItem>): string | null {
  const price = l.charge ? null : sellingAt(known[l.upc]);
  return price === null ? null : `On sale at $${price.toFixed(2)}. To stop selling it, change it in Price book.`;
}

/** How many lines of goods are marked as the store's own. One that is
    staying out of the book is not counted: its tick is not taken. */
export const ownUseCount = (d: Draft, known: Record<string, KnownItem> = {}) => goods(d).filter((l) => l.notForSale && keptOut(l, known) === null).length;

/** One department for a barcode, wherever it appears on the invoice. */
export function setDepartment(d: Draft, key: string, departmentId: string | null): Draft {
  const line = d.lines.find((l) => l.key === key);
  return {
    ...d,
    lines: d.lines.map((l) => (l.key === key || (line?.upc && !l.departmentId && sameProduct(l.upc, line.upc)) ? { ...l, departmentId } : l)),
  };
}
