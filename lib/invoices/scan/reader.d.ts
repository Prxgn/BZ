export interface ScannedItem {
  upc: string;
  itemNumber: string;
  name: string;
  /** The heading it was printed under, on invoices that have them. */
  section: string;
  pack: string;
  /** Single cans, bottles or packs in a case. Null when the invoice does not say. */
  unitsPerCase: number | null;
  /** Cases, as billed. */
  qty: number | null;
  /** Net cost of one case, after allowances. */
  unitCost: number | null;
  lineTotal: number | null;
  status: "ok" | "check";
  issues: string[];
  /** A line is there, and nothing on it could be read. */
  unread: boolean;
  /** A picture of the line, when it needs checking. */
  image?: string;
}

export interface ScannedPage {
  vendor: string;
  invoiceNumber: string;
  /** Two readings of the number differ, and nothing on the page settles it. */
  numberUnsure?: boolean;
  invoiceDate: string;
  dueDate: string;
  pageNumber: number | null;
  /** The 3 in "Page 1 of 3". */
  pageOf?: number | null;
  printedTotal: number | null;
  printedCases: number | null;
  hardToRead: boolean;
  items: ScannedItem[];
  /** Billed at nothing, so it never came. */
  notDelivered: ScannedItem[];
  rawText: string;
  photos: string[];
}

export interface ScanResult extends ScannedPage {
  pages: ScannedPage[];
  failedPages: { page: number; message: string }[];
}

export interface Reader {
  scan(file: File, options?: { onProgress?: (message: string) => void; signal?: AbortSignal }): Promise<ScanResult>;
  close(): Promise<void>;
}

/** One row of print, as one reading of the page saw it. */
export interface ReadLine {
  y: number;
  h: number;
  words: { text: string; conf: number; x0: number; x1: number; y0: number; y1: number }[];
}
/** Several readings of one page made into rows. For the checks. */
export function assemble(readings: (ReadLine | null)[][], rowHeight: number): object[];
export function buildResult(rows: object[], headings: string[]): Omit<ScannedPage, "photos">;
/** What a file is, from its first 64 bytes. Null when it is not a picture or a PDF. */
export function pictureKind(head: Uint8Array): "jpeg" | "png" | "tiff" | "gif" | "pdf" | "webp" | "bmp" | "avif" | "heif" | null;
export function isPicture(file: File): Promise<boolean>;
export function create(options?: Record<string, unknown>): Reader;
export function upcValid(upc: string): boolean;
export function caseUnits(name: string, pack: string): number | null;
