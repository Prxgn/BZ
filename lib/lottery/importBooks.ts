/**
 * Bringing a rack over from another back-office app.
 *
 * A store switching to this one does not start with an empty rack. It has
 * fifty or a hundred books out, each part-sold, and the money sitting in
 * them is the Begin figure every day afterwards is measured from. Typing
 * that in by hand is an evening's work and one fat finger away from a
 * wrong opening inventory that quietly poisons every day after it.
 *
 * The columns are matched by MEANING rather than by a vendor's schema —
 * the same approach the POS adapters take, and for the same reason: there
 * is no one format. Elistars exports one shape, the next app exports
 * another, and a store's own spreadsheet a third. A synonym table teaches
 * every one of them at once; a parser per vendor teaches one.
 *
 * Nothing here writes. It reads a file and produces a PLAN — what would be
 * created, what would be skipped and why — because importing a hundred
 * books is not an action anybody should take blind, and because the rules
 * it has to respect (a game's price is set in the catalog, not by whatever
 * book arrives last) are rules where being wrong in bulk is much worse
 * than being wrong once.
 */

export type ImportField =
  | "bookNumber"
  | "gameNumber"
  | "gameName"
  | "price"
  | "ticketCount"
  | "dateReceived"
  | "dateActivated"
  | "status"
  | "slot"
  | "endReading";

/**
 * What a column might be called, strongest pattern first.
 *
 * Order matters more than it looks. A sheet with both "Book #" and "Game #"
 * must not bind the game column to bookNumber just because the word "number"
 * appears in it — so the specific patterns come before the loose ones.
 */
export const IMPORT_SYNONYMS: Record<ImportField, RegExp[]> = {
  bookNumber: [/^book\s*#?$/i, /^book\s*(number|no|nbr)$/i, /^pack\s*(number|no|nbr)?$/i, /^ticket\s*book$/i, /book/i],
  gameNumber: [/^game\s*#?$/i, /^game\s*(number|no|nbr)$/i, /^gm\s*#?$/i],
  gameName: [/^game\s*name$/i, /^name$/i, /^description$/i, /^title$/i, /^game\s*desc/i],
  price: [/^(ticket\s*)?price$/i, /^denom(ination)?$/i, /^\$\$?$/, /^value$/i, /^cost$/i],
  ticketCount: [/^tickets?$/i, /^ticket\s*count$/i, /^(pack|book)\s*size$/i, /^count$/i, /^qty$/i],
  dateReceived: [/^(date\s*)?rec(ei)?v?(e)?d$/i, /^rcvd$/i, /^received\s*(on|date)$/i, /^date$/i],
  dateActivated: [/^(date\s*)?activated$/i, /^act(ivation)?\s*date$/i, /^opened$/i],
  status: [/^status$/i, /^location$/i, /^where$/i, /^state$/i, /^position$/i],
  slot: [/^(box|bin|slot)\s*#?$/i, /^(box|bin|slot)\s*(number|no)$/i, /^rack\s*#?$/i],
  endReading: [/^end(ing)?$/i, /^end\s*(ticket|number|no|reading)$/i, /^current$/i, /^last\s*sold$/i],
};

/**
 * Split a delimited file into a header row and body rows.
 *
 * Written out rather than pulled in because the one thing it has to get
 * right is the thing a naive split gets wrong: a money column exported as
 * "1,500.00" carries a comma INSIDE its quotes, and splitting on commas
 * turns one book into two half-books. Handles quoted fields, escaped
 * quotes, tabs, and the BOM Excel puts at the front of everything it saves.
 */
export function parseDelimited(text: string): { headers: string[]; rows: string[][] } {
  const clean = String(text ?? "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!clean.trim()) return { headers: [], rows: [] };

  // Tab or comma, whichever the first line has more of. Excel's "save as
  // text" is tab-separated and looks nothing like its CSV.
  const firstLine = clean.slice(0, clean.indexOf("\n") === -1 ? undefined : clean.indexOf("\n"));
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";

  const all: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      all.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  all.push(row);

  // A trailing newline leaves one empty row; so does a blank line mid-file.
  const nonEmpty = all.filter((r) => r.some((v) => String(v).trim() !== ""));
  if (!nonEmpty.length) return { headers: [], rows: [] };
  const [headers, ...rows] = nonEmpty;
  return { headers: headers.map((h) => h.trim()), rows };
}

/** Which column holds which field, by the strongest pattern that matched. */
export function matchColumns(headers: string[]): Partial<Record<ImportField, number>> {
  const out: Partial<Record<ImportField, number>> = {};
  const scores: Partial<Record<ImportField, number>> = {};

  headers.forEach((raw, i) => {
    const h = raw.trim();
    if (!h) return;
    for (const [field, patterns] of Object.entries(IMPORT_SYNONYMS) as [ImportField, RegExp[]][]) {
      const hit = patterns.findIndex((p) => p.test(h));
      if (hit === -1) continue;
      // Earlier pattern = stronger. A column only takes a field off another
      // column if it matched that field more specifically.
      const score = patterns.length - hit;
      if (scores[field] === undefined || score > (scores[field] as number)) {
        scores[field] = score;
        out[field] = i;
      }
      break;
    }
  });
  return out;
}

/** A date as this app stores them, from the handful of ways apps write one. */
export function normalizeImportDate(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  // Already ours.
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // US, which is what every app in this trade exports: 7/24/2026, 07/24/26.
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    const [, mo, d, y] = m;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const month = Number(mo);
    const day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return null;
}

/** A money or count figure, however the exporting app dressed it up. */
export function importNumber(raw: string): number | null {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!s || !/^-?\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Where a book is, from whatever word the other app used for it.
 *
 * Anything unrecognised becomes "safe" rather than being guessed at. A book
 * filed in the wrong place is visible and takes one tap to move; a book
 * guessed onto the counter is counted as selling and quietly changes the
 * day's figures.
 */
export function normalizeStatus(raw: string): "safe" | "counter" | "vending" | "returned" {
  const s = String(raw ?? "").trim().toLowerCase();
  if (/return/.test(s)) return "returned";
  if (/vend|machine|slot\s*machine/.test(s)) return "vending";
  if (/counter|rack|shelf|active|selling|out/.test(s)) return "counter";
  return "safe";
}

export interface DraftBook {
  bookNumber: string;
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  dateReceived: string;
  dateActivated: string | null;
  status: "safe" | "counter" | "vending" | "returned";
  slot: number | null;
  endReading: number | null;
}

export interface SkippedRow {
  line: number;
  bookNumber: string;
  reason: string;
}

export interface ImportPlan {
  /** Which column was read as which field, for the screen to show back. */
  columns: Partial<Record<ImportField, number>>;
  headers: string[];
  ready: DraftBook[];
  skipped: SkippedRow[];
  /** Fields the file has no column for at all. */
  missing: ImportField[];
}

/** Fields without which a row cannot become a book. */
const REQUIRED: ImportField[] = ["bookNumber", "price", "ticketCount"];

/**
 * Read a file into a plan.
 *
 * `existing` and `games` are what the store already has. Neither is
 * overwritten: a book already on file is skipped rather than replaced,
 * because an import is somebody bringing history in, not correcting what
 * is already counted — and a price that disagrees with the game catalog is
 * refused outright, since one mistyped row must not be able to redefine a
 * game and double the money on every ticket sold from it.
 */
export function planImport(
  text: string,
  existing: Iterable<string>,
  games: Record<string, number> = {},
  fallbackDate = ""
): ImportPlan {
  const { headers, rows } = parseDelimited(text);
  const columns = matchColumns(headers);
  const missing = REQUIRED.filter((f) => columns[f] === undefined);

  const have = new Set([...existing].map((b) => b.trim().toUpperCase()));
  const seen = new Set<string>();
  const ready: DraftBook[] = [];
  const skipped: SkippedRow[] = [];

  if (!headers.length || missing.length) return { columns, headers, ready, skipped, missing };

  const at = (r: string[], f: ImportField) => {
    const i = columns[f];
    return i === undefined ? "" : (r[i] ?? "");
  };

  rows.forEach((r, idx) => {
    const line = idx + 2; // header is line 1, and people count from 1
    const bookNumber = String(at(r, "bookNumber")).trim();
    const note = (reason: string) => skipped.push({ line, bookNumber, reason });

    if (!bookNumber) return note("no book number");
    const key = bookNumber.toUpperCase();

    if (have.has(key)) return note("already on file — left as it is");
    if (seen.has(key)) return note("appears twice in this file");

    const price = importNumber(at(r, "price"));
    if (price === null) return note("no price");
    if (!Number.isInteger(price) || price < 1) return note(`price of ${price} is not a whole dollar`);

    const ticketCount = importNumber(at(r, "ticketCount"));
    if (ticketCount === null) return note("no ticket count");
    if (!Number.isInteger(ticketCount) || ticketCount < 1) return note(`ticket count of ${ticketCount} is not a whole number`);

    const gameNumber = String(at(r, "gameNumber")).trim();
    // The catalog decides a game's price. A row that disagrees is a typo
    // somewhere, and importing it would redefine the game for every book.
    const known = gameNumber ? games[gameNumber] : undefined;
    if (known !== undefined && known > 0 && known !== price) {
      return note(`game ${gameNumber} is $${known} on file, this row says $${price}`);
    }

    const dateReceived = normalizeImportDate(at(r, "dateReceived")) ?? fallbackDate;
    if (!dateReceived) return note("no received date, and no date given to fall back on");

    const endRaw = importNumber(at(r, "endReading"));
    const slotRaw = importNumber(at(r, "slot"));

    seen.add(key);
    ready.push({
      bookNumber,
      gameNumber,
      gameName: String(at(r, "gameName")).trim(),
      price,
      ticketCount,
      dateReceived,
      dateActivated: normalizeImportDate(at(r, "dateActivated")),
      status: normalizeStatus(at(r, "status")),
      slot: slotRaw !== null && Number.isInteger(slotRaw) && slotRaw > 0 ? slotRaw : null,
      endReading: endRaw !== null && Number.isInteger(endRaw) && endRaw >= 0 && endRaw <= ticketCount ? endRaw : null,
    });
  });

  return { columns, headers, ready, skipped, missing };
}

/* ---------------------------------------------------------
   A list copied off a screen
--------------------------------------------------------- */

/** A book already on file, as far as an import needs to know it. */
export interface KnownBook {
  bookNumber: string;
  gameNumber: string;
}

export interface CopiedBook {
  gameNumber: string;
  packNumber: string;
  price: number;
  value: number;
}

/**
 * Every book in a list that was copied rather than exported.
 *
 * The other apps do not all have an export. What a store owner can always
 * do is select the safe list on the old screen and copy it — and what
 * arrives is not a table. It is each book on a line of its own and its
 * money on the next:
 *
 *     1539-0849643
 *      $20 $600
 *
 * sometimes with the line breaks still spelled out as a backslash and an
 * "n", because it came out of a browser's inspector, and sometimes with the
 * whole list in there twice. So this does not look for rows. It looks for
 * the one shape that is unmistakable — game, dash, pack, then a price and a
 * book value — wherever it falls, and takes each book once.
 *
 * The ticket count is not on the screen, but it does not need to be: a
 * book's value is its price times its tickets, and both of those are.
 */
export function readCopiedList(text: string): CopiedBook[] {
  // Spelled-out breaks become real ones first, or the "n" would sit between
  // a pack number and its price and the pair would never be seen together.
  const clean = String(text ?? "").replace(/\\[nrt]/g, " ");
  const found = new Map<string, CopiedBook>();
  /* A date may sit between the book and its money. Copied from the old
     app's own safe screen, rather than out of the inspector, every book
     carries the day it was received on a line of its own:

         1539-0849643
         11/20/26
         $20
         $600

     The first version did not allow for it, and a list copied the ordinary
     way read as no books at all. The date is stepped over, not used: the
     books are being filed as the safe stood on one day, and that day is
     asked for on the screen. */
  const date = String.raw`(?:\s*(?:\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}))?`;
  const money = String.raw`\$\s*([\d,]+(?:\.\d+)?)`;
  const shape = new RegExp(String.raw`(?<![\d-])(\d{3,5})-(\d{5,9})(?![\d-])${date}\s*${money}\s+${money}`, "g");
  for (const m of clean.matchAll(shape)) {
    const key = `${m[1]}-${m[2]}`;
    if (found.has(key)) continue;
    found.set(key, {
      gameNumber: m[1],
      packNumber: m[2],
      price: Number(m[3].replace(/,/g, "")),
      value: Number(m[4].replace(/,/g, "")),
    });
  }
  return [...found.values()];
}

/** The same game, whether or not somebody typed its leading zeros. */
function sameGameNumber(a: string, b: string): boolean {
  const bare = (s: string) => s.trim().replace(/^0+(?=\d)/, "");
  return bare(a) === bare(b);
}

/**
 * Plan an import from whatever was pasted.
 *
 * A file with a header row goes through planImport as it always did. A
 * list copied off a screen has no header to match, so it is read by shape
 * and comes out as the same kind of plan — the screen that shows the plan
 * and the route that carries it out do not need to know which it was.
 *
 * Everything from a copied list lands in the safe: it is a list of the
 * safe, and it carries no end numbers to place a book anywhere else.
 */
export function planPaste(
  text: string,
  existing: KnownBook[],
  games: Record<string, number> = {},
  date = ""
): ImportPlan {
  const asFile = planImport(text, existing.map((b) => b.bookNumber), games, date);
  // A real file wins when it reads as one. A copied list has no header, so
  // planImport comes back naming the columns it could not find.
  if (asFile.headers.length > 0 && asFile.missing.length === 0) return asFile;

  const copied = readCopiedList(text);
  if (copied.length === 0) return asFile;

  const ready: DraftBook[] = [];
  const skipped: SkippedRow[] = [];
  // Packs are numbered per game, so the same pack number under two games is
  // ordinary. A book number is unique across the store, so the second one
  // carries its game in front — the same rule a scanned book is filed by.
  const taken = new Map<string, string>();
  for (const b of existing) taken.set(b.bookNumber.trim(), b.gameNumber);

  copied.forEach((c, i) => {
    const label = `${c.gameNumber}-${c.packNumber}`;
    const note = (reason: string) => skipped.push({ line: i + 1, bookNumber: label, reason });

    if (!date) return note("no received date given");
    if (!Number.isInteger(c.price) || c.price < 1) return note(`price of ${c.price} is not a whole dollar`);
    const ticketCount = c.value / c.price;
    if (!Number.isInteger(ticketCount) || ticketCount < 1) {
      return note(`a $${c.value} book of $${c.price} tickets is not a whole number of tickets`);
    }
    // The catalog decides a game's price, here as everywhere else.
    const known = games[c.gameNumber];
    if (known !== undefined && known > 0 && known !== c.price) {
      return note(`game ${c.gameNumber} is $${known} on file, this list says $${c.price}`);
    }

    const holder = taken.get(c.packNumber);
    if (taken.has(label) || (holder !== undefined && (holder === "" || sameGameNumber(holder, c.gameNumber)))) {
      return note("already on file — left as it is");
    }
    const bookNumber = holder !== undefined ? label : c.packNumber;
    taken.set(bookNumber, c.gameNumber);

    ready.push({
      bookNumber,
      gameNumber: c.gameNumber,
      gameName: "",
      price: c.price,
      ticketCount,
      dateReceived: date,
      dateActivated: null,
      status: "safe",
      slot: null,
      endReading: null,
    });
  });

  return { columns: {}, headers: [], ready, skipped, missing: [] };
}

/** The pack number a ticket's barcode will carry for this book, if it can be told. */
export function packNumberOf(b: Pick<DraftBook, "bookNumber" | "gameNumber">): string {
  if (/^\d+$/.test(b.bookNumber)) return b.bookNumber;
  const tail = b.gameNumber && b.bookNumber.startsWith(`${b.gameNumber}-`) ? b.bookNumber.slice(b.gameNumber.length + 1) : "";
  return /^\d+$/.test(tail) ? tail : "";
}
