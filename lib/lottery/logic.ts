// Pure derived-data logic for the Lottery module, ported from
// ticketledger_1.html's in-page <script> (same formulas, same edge cases —
// see the original comments preserved below). Operates on a `LotteryData`
// blob instead of a global `state` object so it can run on the server (API
// routes) or the client (React) identically.

import type {
  LotteryData,
  LotteryBook,
  BookStatus,
  DailyReportRow,
  GoneBook,
  SettlementWeekRow,
} from "./types";
import { emptyReport } from "./types";

/* ---------------------------------------------------------
   DATES
--------------------------------------------------------- */
export function isoDate(d: Date): string {
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}
export function todayStr(): string {
  return isoDate(new Date());
}
export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
export function fmtDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.getMonth() + 1 + "/" + d.getDate() + "/" + d.getFullYear();
}
export function startOfWeek(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() - d.getDay()); // back up to Sunday
  return isoDate(d);
}

/* ---------------------------------------------------------
   FORMATTERS
--------------------------------------------------------- */
export function money(n: number | null | undefined): string {
  n = Number(n) || 0;
  const neg = n < 0;
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return neg ? "($" + abs + ")" : "$" + abs;
}

// Whole dollars, for the Lottery module only.
//
// Lottery does not deal in change. Tickets are priced in whole dollars, a
// book's value is a whole multiple of them, and the paper report a clerk
// types from prints whole dollars too — so ".00" on the end of every figure
// on the screen is pure noise, and it is noise on the one screen that has the
// most figures on it. Everywhere else in the app keeps money(): fuel is
// priced to the tenth of a cent, and a P&L that hid cents would be wrong.
//
// Rounds rather than truncates, so a value that somehow arrives with cents
// lands on the nearer dollar instead of always drifting down. The one
// calculation that can produce cents — the commission in computeWeekTotals —
// is rounded at the source instead, so the settlement line's arithmetic still
// adds up on screen.
export function lottoMoney(n: number | null | undefined): string {
  // Cents only where there are cents. Rounding every figure to the dollar
  // kept the columns tidy and made them wrong the moment a box could hold
  // 171.50: the rows would each lose their cents and stop adding up to the
  // total printed under them. A lottery day is whole dollars nearly all of
  // the time, so this still reads as $456 almost everywhere — and when it
  // does not, the figure on screen is the figure that was typed.
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const cents = Math.abs(Math.round(v * 100) % 100) !== 0;
  const abs = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  return v < 0 ? "($" + abs + ")" : "$" + abs;
}

/* ---------------------------------------------------------
   THE CUSTOMER-FACING BOARD
--------------------------------------------------------- */

export interface DisplayOptions {
  includeVending: boolean;
  /** Books still in the safe — what the store HAS, not only what is out. */
  includeSafe?: boolean;
  hideSoldOut: boolean;
  /**
   * A hand-picked set of book numbers.
   *
   * Empty or absent means "everything the sources allow", which is what the
   * board always did — a store that never opens the picker sees no change.
   * Non-empty narrows to exactly these, and still only to books the sources
   * above would have shown: picking a book and then switching its source off
   * must not put it back on the screen.
   */
  picked?: readonly string[];
}

export interface DisplayTile {
  bookNumber: string;
  bin: number | null;
  gameNumber: string;
  gameName: string;
  price: number;
  /** The ticket number this book is up to — the "End #" on the tile. */
  endNumber: number;
  /** Tickets left in the book. Zero means the bin needs refilling. */
  remaining: number;
  soldOut: boolean;
  where: "counter" | "vending" | "free" | "safe";
  /** The ticket's own artwork, when the state publishes one. */
  imageUrl: string | null;
}

/**
 * What a digital board shows, derived entirely from the books on hand.
 *
 * Nothing here is stored twice. The bin is the book's own slot, the End
 * number is its latest reading, the price is the game's price — so the screen
 * above the counter cannot say something the counter does not. A board that
 * kept its own copies would be a second set of numbers to keep in step, and
 * the first time they disagreed the screen would be telling customers to ask
 * for a ticket that isn't there.
 *
 * Ordered by bin, because that is how someone standing at the counter reads
 * it: they are looking for the number the clerk asks them for. Books with no
 * bin assigned sort to the end rather than being dropped — an unassigned book
 * is still stock a customer can buy.
 */
export function displayTiles(data: LotteryData, opts: DisplayOptions, date: string): DisplayTile[] {
  const wanted = new Set<string>([
    "counter",
    "free",
    ...(opts.includeVending ? ["vending"] : []),
    ...(opts.includeSafe ? ["safe"] : []),
  ]);
  const picked = opts.picked && opts.picked.length ? new Set(opts.picked) : null;

  return data.books
    // A whole book never had a box, so it is not a gap on the rack to show.
    .filter(
      (b) => wanted.has(b.status) || (!opts.hideSoldOut && b.status === "sold" && b.dateSoldOut === date && !isWholeBook(b))
    )
    // A pick list narrows what the sources allow; it never widens it. A book
    // picked and then un-sourced must leave the screen, or turning vending
    // off would quietly leave yesterday's picks up there.
    .filter((b) => !picked || picked.has(b.bookNumber))
    .map((b): DisplayTile => {
      const endNumber = currentPosition(b);
      const remaining = Math.max(0, (b.ticketCount || 0) - endNumber);
      return {
        bookNumber: b.bookNumber,
        bin: b.slot ?? null,
        gameNumber: b.gameNumber || "",
        gameName: b.gameName || `Game ${b.gameNumber || "?"}`,
        price: Number(b.price) || 0,
        endNumber,
        remaining,
        soldOut: b.status === "sold" || remaining === 0,
        where:
          b.status === "vending" ? "vending" : b.status === "free" ? "free" : b.status === "safe" ? "safe" : "counter",
        // The catalogue holds the artwork, so one picture serves every book
        // of that game and a new book of a known game arrives with its own.
        imageUrl: data.games?.[b.gameNumber]?.imageUrl ?? null,
      };
    })
    .filter((t) => !(opts.hideSoldOut && t.soldOut))
    .sort((a, b) => {
      if (a.bin === null && b.bin === null) return a.bookNumber.localeCompare(b.bookNumber);
      if (a.bin === null) return 1;
      if (b.bin === null) return -1;
      return a.bin - b.bin;
    });
}

/**
 * One slot on the board: a box on the rack, and whatever is in it.
 *
 * `tile` is null for a box that is empty today.
 */
export interface RackSlot {
  bin: number | null;
  tile: DisplayTile | null;
}

/**
 * Lay the board out the way the rack is laid out.
 *
 * The board already showed each book's box number, and it already put them
 * in box order — and that is not the same as being the rack. If boxes 17
 * and 19 have books in them and 18 is empty, a board that simply lists what
 * it has puts 19 in the eighteenth position. A clerk says "number 19", the
 * customer counts to the nineteenth picture and is looking at number 20.
 * Every missing box shifts everything after it by one, and the numbers are
 * the entire point of the screen.
 *
 * So the grid is indexed by box number rather than packed: box 19 is in the
 * nineteenth place whatever is or is not in the eighteenth, and an empty box
 * shows as an empty box, which is also what it looks like on the wall.
 *
 * Books with no box number go on the end — they are real stock and dropping
 * them would be worse — and so does a second book sharing a box, which is
 * somebody mid-swap rather than a thing to hide.
 */
/**
 * The next box on the rack that nothing is sitting in.
 *
 * A book going onto the counter goes into a numbered box, and the person
 * holding it is standing at the rack looking at the gap. Offering the
 * lowest free number means the common case — filling the hole a sold-out
 * book left, or carrying on along the row — needs no typing at all, and
 * the number is on screen to check against the rack before it is saved.
 *
 * Only places that have boxes are counted. A book in the safe has no box
 * and must not hold a number against one.
 */
export function nextFreeSlot(
  books: LotteryBook[],
  where: "counter" | "vending" = "counter",
  machine?: number | null
): number {
  const taken = new Set<number>();
  for (const b of books) {
    if (b.status !== where) continue;
    /* Box 1 on the counter and box 1 in a machine are two different
       places, and two machines have a box 1 each. Pooling them was the
       first version of this and it would have offered box 2 in an empty
       machine because the counter already had a book in box 1 — a
       number that matches nothing anybody can see on the rack. */
    if (where === "vending" && machine != null && b.vendingMachine !== machine) continue;
    if (typeof b.slot === "number" && b.slot > 0) taken.add(b.slot);
  }
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

export function rackSlots(tiles: DisplayTile[]): RackSlot[] {
  const numbered = tiles.filter((t) => t.bin !== null && t.bin > 0);
  const loose = tiles.filter((t) => t.bin === null || t.bin <= 0);
  if (numbered.length === 0) return loose.map((t) => ({ bin: null, tile: t }));

  const byBin = new Map<number, DisplayTile>();
  const sharing: DisplayTile[] = [];
  for (const t of numbered) {
    const b = t.bin as number;
    if (byBin.has(b)) sharing.push(t);
    else byBin.set(b, t);
  }

  const highest = Math.max(...byBin.keys());

  /* A typed box number is somebody's finger on a keyboard, and the field
     takes anything up to 999. One book filed in box 400 would otherwise
     turn a rack of forty into a grid of four hundred, almost all of it
     empty, and the screen would be useless until somebody found the typo.
     So there is a ceiling on empty boxes rather than a ratio: a counted
     number is predictable, where a ratio quietly packs a real rack whose
     books happen to sit high up it. Two dozen gaps is more rack than
     anyone runs with holes in; past that they are more likely wrong. */
  const MOST_EMPTY_BOXES = 24;
  if (highest - byBin.size > MOST_EMPTY_BOXES) {
    return [...numbered, ...loose]
      .sort((a, b) => (a.bin ?? Number.MAX_SAFE_INTEGER) - (b.bin ?? Number.MAX_SAFE_INTEGER))
      .map((t) => ({ bin: t.bin ?? null, tile: t }));
  }

  const out: RackSlot[] = [];
  for (let b = 1; b <= highest; b++) out.push({ bin: b, tile: byBin.get(b) ?? null });
  for (const t of [...sharing, ...loose]) out.push({ bin: t.bin ?? null, tile: t });
  return out;
}

/**
 * How many tickets across, so that all of them fit on the screen at once.
 *
 * A board is mirrored onto a television bolted above a counter. Nobody
 * walks up to it and scrolls, so "fits" is not a nicety — a row below the
 * fold is a row that does not exist. The stored column count could not do
 * this: seven across is right for forty games and absurd for eight, and a
 * store that adds a game should not have to go and change a number.
 *
 * So it is solved rather than configured. For each possible column count,
 * work out how big a ticket could be if the rows were shared out over the
 * height available, and keep the count that makes the ticket biggest. That
 * is the arrangement a person would reach by trial and error, found in
 * one pass over at most a few dozen options.
 *
 * `aspect` is how tall a tile is against its width — the ticket is square
 * and the name under it adds a little — so the height each row needs is
 * the ticket's width times that.
 */
export function fitColumns(count: number, width: number, height: number, aspect = 1.18): number {
  if (count <= 0) return 1;
  // Before the first measurement there is nothing to solve against. A
  // square-ish guess beats both 1 and some arbitrary default, and it is
  // replaced the moment the board has a size.
  if (!(width > 0) || !(height > 0)) return Math.max(1, Math.ceil(Math.sqrt(count)));

  let best = 1;
  let bestSize = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    // The ticket can be no wider than its column and no taller than its
    // row; whichever runs out first is the size.
    const size = Math.min(width / cols, height / rows / aspect);
    if (size > bestSize) {
      bestSize = size;
      best = cols;
    }
  }
  return best;
}

/** The price buttons along the top of a board, smallest first. */
export function displayPriceTiers(tiles: DisplayTile[]): number[] {
  return [...new Set(tiles.map((t) => t.price))].filter((p) => p > 0).sort((a, b) => a - b);
}

/**
 * A commission rate as a percentage: 0.05 -> "5%", 0.055 -> "5.5%".
 *
 * Lives here rather than in the panel that shows it because a percentage is
 * the one figure on the Lottery module that legitimately carries a decimal,
 * and the check that keeps cents off those screens works by refusing a
 * fractional toFixed anywhere in components/lottery. Keeping the one honest
 * exception beside the money formatters means that rule needs no loophole.
 */
export function pctLabel(rate: number | null | undefined): string {
  const n = (Number(rate) || 0) * 100;
  const s = n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${s || "0"}%`;
}

/* ---------------------------------------------------------
   THE MONTH
--------------------------------------------------------- */

export interface LotteryMonthDay {
  date: string;
  /** Gross online sales, as the terminal report prints them — before any of
      the things that come off. The grid shows what was sold and what was
      paid out side by side, because that is how the paper report reads. */
  onlineSale: number;
  /** Online prizes paid out of the drawer. */
  onlinePays: number;
  onlineNet: number;
  /** Face value of the tickets that came off the shelf. This is what the
      by-game table adds up to, and it is NOT what settles. */
  instantSales: number;
  /** Instant prizes paid out of the drawer. */
  paysInstant: number;
  /** Instant sales less the prizes paid on them — what the weekly settlement
      calls instant, so the two screens can be read side by side. */
  instant: number;
  free: number;
  /** Online plus instant, both net of prizes. Free books are shown but never
      added — no cash settles for them, so counting them would overstate what
      is owed. */
  total: number;
  receivedValue: number;
  activated: number;

  /* The scratch-off inventory, as a running count. Begin plus what came in,
     less what went back and what sold, is End — and End is the next day's
     Begin. The grid is only worth reading if that holds on every row, which
     is why it is asserted rather than assumed. */
  begin: number;
  /** Everything that joined the count today: books received, plus stock that
      was already on the shelf the day the store started counting. */
  received: number;
  wholeReturn: number;
  partReturn: number;
  /** Face value of the tickets that left the shelf, free books included — a
      free ticket is still gone, whatever the store settles for it. */
  sold: number;
  end: number;
}

export interface LotteryMonthGame {
  gameNumber: string;
  gameName: string;
  price: number;
  tickets: number;
  dollars: number;
}

export interface LotteryMonth {
  month: string;
  label: string;
  days: LotteryMonthDay[];
  onlineNet: number;
  instantSales: number;
  paysInstant: number;
  instant: number;
  free: number;
  total: number;
  commission: number;
  owed: number;
  received: { count: number; value: number };
  activated: number;
  soldOut: number;
  returnedFull: { count: number; value: number };
  returnedPartial: { count: number; value: number };
  beginInventory: number;
  endInventory: number;
  games: LotteryMonthGame[];
  /** Days in the month that have a reading or a report entry. A month with
      three of thirty accounted for is a month nobody should be settling on,
      and the figure says so without anyone counting rows. */
  daysWithActivity: number;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Every date in a month, as YYYY-MM-DD. */
export function datesInMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return [];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= last; d++) out.push(`${month}-${String(d).padStart(2, "0")}`);
  return out;
}

/** Which months this store has any lottery activity in, newest first. */
export function lotteryMonths(data: LotteryData): string[] {
  const seen = new Set<string>();
  Object.keys(data.reportsByDate).forEach((d) => seen.add(d.slice(0, 7)));
  data.books.forEach((b) => {
    [b.dateReceived, b.dateActivated, b.dateReturned, b.dateSoldOut].forEach((d) => {
      if (d) seen.add(String(d).slice(0, 7));
    });
    Object.keys(b.readings || {}).forEach((d) => seen.add(d.slice(0, 7)));
  });
  return [...seen].sort().reverse();
}

/**
 * A month of lottery, in one object.
 *
 * Built from the same helpers the daily screens use rather than its own
 * arithmetic — a monthly total that disagreed with the days it summed would
 * be worse than no monthly total at all. Commission is rounded the way the
 * weekly settlement rounds it, so the two never differ by pennies.
 */
export function lotteryMonthReport(data: LotteryData, month: string): LotteryMonth {
  const dates = datesInMonth(month);
  const [y, m] = month.split("-").map(Number);
  const label = MONTH_NAMES[(m || 1) - 1] + " " + (y || "");

  // One cache for the whole month. beginForDate walks forward from the first
  // book the store ever counted, so without this a thirty-row grid would walk
  // that chain thirty times over.
  const walkCache = new Map<string, number>();

  const days: LotteryMonthDay[] = dates.map((date) => {
    const rep = getReport(data, date);
    const onlineNet = onlineNetForDate(data, date);
    const instantSales = instantSalesTodayTotal(data, date);
    // Prizes paid on instant tickets come off instant sales, exactly as
    // onlineNetForDate already takes paysOnline off online. Leaving them in
    // would have this month claim more was owed to the lottery than the weeks
    // inside it do — and the weeks are what the store actually pays on.
    const instant = instantNetForDate(data, date);
    const free = freeSalesTodayTotal(data, date);
    return {
      date,
      onlineSale: Number(rep.grossSales || 0),
      onlinePays: Number(rep.paysOnline || 0),
      onlineNet,
      instantSales,
      paysInstant: instantSales - instant,
      instant,
      free,
      total: onlineNet + instant,
      receivedValue: receivedTodayValue(data, date),
      activated: activatedTodayCount(data, date),
      begin: beginForDate(data, date, walkCache),
      received: receivedIntoStockTodayValue(data, date) + openingStockTodayValue(data, date),
      wholeReturn: fullReturnTodayValue(data, date),
      partReturn: partialReturnTodayValue(data, date),
      sold: instantSales + free,
      end: endForDate(data, date, walkCache),
    };
  });

  const sum = (pick: (d: LotteryMonthDay) => number) => days.reduce((t, d) => t + pick(d), 0);
  const onlineNet = sum((d) => d.onlineNet);
  const instantSales = sum((d) => d.instantSales);
  const paysInstant = sum((d) => d.paysInstant);
  const instant = sum((d) => d.instant);
  const free = sum((d) => d.free);
  const total = onlineNet + instant;
  // Rounded at the source, exactly as computeWeekTotals does it, so a month
  // and the weeks inside it never disagree by a few cents.
  const commission = Math.round(total * (Number(data.commissionRate) || 0));

  const inMonth = (d: string | null | undefined) => !!d && String(d).slice(0, 7) === month;
  const received = data.books.filter((b) => inMonth(b.dateReceived));
  const returned = data.books.filter((b) => inMonth(b.dateReturned));
  const returnedFull = returned.filter(isFullReturn);
  const returnedPartial = returned.filter((b) => !isFullReturn(b));

  // Tickets sold per game across the month, biggest first. This is the
  // question a manager actually asks of a month: what should I reorder.
  const gameMap = new Map<string, LotteryMonthGame>();
  for (const b of data.books) {
    for (const date of dates) {
      const sold = soldFor(b, date);
      if (sold <= 0) continue;
      const key = `${b.gameNumber}|${b.gameName}|${b.price}`;
      const g = gameMap.get(key) ?? {
        gameNumber: b.gameNumber || "—",
        gameName: b.gameName || "Untitled Game",
        price: Number(b.price) || 0,
        tickets: 0,
        dollars: 0,
      };
      g.tickets += sold;
      g.dollars += sold * (Number(b.price) || 0);
      gameMap.set(key, g);
    }
  }

  const firstOfMonth = dates[0];
  const lastOfMonth = dates[dates.length - 1];
  const walk = new Map<string, number>();

  return {
    month,
    label,
    days,
    onlineNet,
    instantSales,
    paysInstant,
    instant,
    free,
    total,
    commission,
    owed: total - commission,
    received: { count: received.length, value: received.reduce((t, b) => t + Number(b.totalValue || 0), 0) },
    activated: sum((d) => d.activated),
    soldOut: data.books.filter((b) => inMonth(b.dateSoldOut)).length,
    returnedFull: {
      count: returnedFull.length,
      value: returnedFull.reduce((t, b) => t + Number(b.returnValue ?? b.totalValue ?? 0), 0),
    },
    returnedPartial: {
      count: returnedPartial.length,
      value: returnedPartial.reduce((t, b) => t + Number(b.returnValue ?? 0), 0),
    },
    beginInventory: firstOfMonth ? beginForDate(data, firstOfMonth, walk) : 0,
    endInventory: lastOfMonth ? endForDate(data, lastOfMonth, walk) : 0,
    games: [...gameMap.values()].sort((a, b) => b.dollars - a.dollars),
    // Keyed off the parts, not the net. A day that sold $400 and paid $400
    // back out nets to nothing, and it was still a day the store traded.
    daysWithActivity: days.filter(
      (d) =>
        d.onlineNet !== 0 ||
        d.instantSales !== 0 ||
        d.paysInstant !== 0 ||
        d.free !== 0 ||
        d.receivedValue !== 0 ||
        d.activated !== 0
    ).length,
  };
}

/* ---------------------------------------------------------
   REPORT FIGURE BOUNDS
--------------------------------------------------------- */
/**
 * The largest plausible figure on a day's lottery report.
 *
 * A handheld scanner is a keyboard: it types the scanned digits into whichever
 * field happens to have focus. Scan a ticket while the cursor is resting in
 * the Begin box and the barcode goes straight into it — and a real store did
 * exactly that, storing a Begin of 458,594,073,046,016. That one value then
 * became the Begin of every following day, because Begin carries forward, so
 * a single stray scan put $458 trillion on the Lottery screen permanently.
 *
 * A million dollars is far above anything a convenience store books against a
 * single day's lottery, and comfortably below any barcode: the shortest run
 * the scanner will even accept is eight digits, which is ten million.
 */
export const MAX_REPORT_AMOUNT = 1_000_000;

/**
 * Why this figure can't be stored, or null when it's fine.
 *
 * Shared by the panel and the API so a value the screen refuses can't be put
 * there by any other route either.
 */
export function reportAmountProblem(value: unknown, label = "That figure"): string | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return `${label} has to be a number.`;
  // Nothing typed onto a lottery report is a negative quantity. Gross sales,
  // cancels, debits, pays, coupons, discounts and the opening inventory are
  // all amounts of something. Cash Balance can certainly come out negative,
  // but that is computed from these, never typed — so a minus sign in one of
  // these boxes is a typo or a stray keystroke, and letting it through flows
  // straight into the day's balance and the week's settlement.
  if (n < 0) return `${label} can't be negative.`;
  if (n > MAX_REPORT_AMOUNT) {
    return `${label} of ${lottoMoney(n)} is too large to be real — if you scanned a ticket while the cursor was in this box, clear it and scan again with the box unfocused.`;
  }
  return null;
}

/**
 * Strip a typed value down to digits.
 *
 * For the boxes that take a count or a price. `<input type="number">` accepts
 * "-", "e" and "." from the keyboard however the min attribute is set — min
 * only blocks the spinner and form validation, not typing — so a book could
 * be entered at -1 a ticket, and its value, its sales and the store's whole
 * inventory figure would go negative with it.
 */
export function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * A money figure, as somebody types it.
 *
 * This replaces digitsOnly on the report boxes, where it was doing real
 * damage: it strips every non-digit, so the decimal point in "171.50" was
 * deleted and the digits closed up into 17150. A hundred times the figure,
 * silently, in a box that feeds the day's cash balance and the week's
 * settlement. The box was built whole-dollar on the reasoning that the
 * paper report prints whole dollars — but refusing cents and multiplying
 * by a hundred are not the same refusal, and only one of them is safe.
 *
 * Accepts what people actually type: a currency symbol, thousands commas,
 * trailing spaces. Keeps the FIRST decimal point and drops any second one,
 * so a stutter does not become a different number. Rounds to the cent,
 * because a third decimal in a money box is a slip, not a figure.
 */
export function moneyFromInput(raw: string): number | null {
  const cleaned = String(raw ?? "").replace(/[^0-9.]/g, "");
  if (cleaned === "" || cleaned === ".") return null;
  // Everything up to the first point, then at most what follows it.
  const [whole, ...rest] = cleaned.split(".");
  const frac = rest.join("");
  if (!Number.isFinite(Number(whole || "0"))) return null;
  // Cents are taken off the STRING rather than by multiplying the parsed
  // number by a hundred. 1.005 * 100 is 100.49999999999999 in binary
  // floating point, so the obvious rounding quietly turns 1.005 into 1.00
  // — right half the time and wrong the other half, which is the worst
  // kind of rounding rule to have in a box that holds money.
  const cents = Number((frac + "00").slice(0, 2));
  const third = Number(frac[2] ?? "0");
  const total = Number(whole || "0") * 100 + cents + (third >= 5 ? 1 : 0);
  if (!Number.isFinite(total)) return null;
  return total / 100;
}

/* ---------------------------------------------------------
   DERIVED DATA HELPERS
--------------------------------------------------------- */
export function getReport(data: LotteryData, date: string): DailyReportRow {
  return data.reportsByDate[date] || emptyReport(date);
}

/**
 * A book that was not out yet on the day being looked at.
 *
 * Status is what a book IS, today. A day in the past is what it WAS. Four
 * books activated on the 7th were showing on the 6th's counter, because the
 * only thing the list asked was "is this book on the counter" — present
 * tense — and the answer on the 7th is yes for a book that spent the 6th in
 * the safe. The 6th then counted a rack of 53 that had 49 books on it, and
 * the safe beneath it was four light.
 *
 * It costs nothing on today's screen, where nothing has been activated
 * later than today, and it is the whole difference on any earlier one.
 */
function notOutYetOn(b: LotteryBook, on?: string): boolean {
  return Boolean(on && b.dateActivated && (b.dateActivated as string) > (on as string));
}

/** And a book the store did not have yet. */
function notHereYetOn(b: LotteryBook, on?: string): boolean {
  return Boolean(on && b.dateReceived && (b.dateReceived as string) > (on as string));
}

export function safeBooks(data: LotteryData, on?: string): LotteryBook[] {
  return data.books
    // Not in the building yet is not in the safe.
    .filter((b) => !notHereYetOn(b, on))
    .filter(
      (b) =>
        b.status === "safe" ||
        // A book sent back straight out of the safe never reached a counter,
        // so this is the only list its last day could appear in.
        (goneButSellingOn(b, on) && placeOf(b) === "safe") ||
        // Out now, but it was still in the safe on this day.
        notOutYetOn(b, on)
    )
    .sort((a, b) => a.bookNumber.localeCompare(b.bookNumber));
}
// A book that sold out is off the counter from the next day — but on the day
// it ran out it still belongs in the list, because that day's last tickets are
// real sales and the row is where their count and dollars are shown. Dropping
// it immediately made the day's total disagree with the books that produced
// it. Pass the date being viewed to include the ones that ended on it.
// A sold-out book still belongs to the place it sold out in, which is what
// vendingMachine records. Without that test it matched both lists at once and
// a search across locations returned the same book twice.
/**
 * A book that has left the shelf, on a day it was still on it.
 *
 * Sold out and returned are both "gone from today onward" — but a book that
 * sold tickets on the 6th and was not marked gone until the 8th was dropped
 * from the 6th's list while those same sales still counted on the Report
 * panel. The two screens then disagreed about one day's money, by $221 on a
 * single real day.
 *
 * So the rule is not "the day it left" but "any day it was selling": a
 * reading on that date, or the date it left. That is what the list is for —
 * the row is where a day's count and dollars are shown, and a day's sales
 * cannot be shown by a row that is not there.
 */
function goneButSellingOn(b: LotteryBook, on?: string): boolean {
  if (!on || (b.status !== "sold" && b.status !== "returned")) return false;
  return readingOn(b, on) !== null || b.dateSoldOut === on || b.dateReturned === on;
}

/**
 * Which list a book that has left belongs to.
 *
 * Nothing records where it went from, so it is derived — and it has to come
 * out as exactly one place, or the same book shows twice on one screen and
 * twice in any total built from them. A machine number means that machine;
 * otherwise the counter if anybody ever activated it, and the safe if
 * nobody did.
 */
export function placeOf(b: LotteryBook): "counter" | "vending" | "safe" {
  if (b.vendingMachine !== null && b.vendingMachine !== undefined) return "vending";
  return b.dateActivated ? "counter" : "safe";
}

/**
 * A book that went out the door in one piece.
 *
 * Somebody buys the whole pack, so it never sits in a box on the rack: it
 * comes out of the safe, is activated and is sold out in the same breath.
 * Nothing is stored to say so, because nothing needs to be — a book whose
 * every ticket sold on the day it was activated, with no box and no
 * machine, IS a whole book, however it was keyed in. Deriving it means the
 * mark on the screen cannot disagree with the figures beside it.
 */
export function isWholeBook(
  b: Pick<
    LotteryBook,
    "status" | "dateActivated" | "dateSoldOut" | "slot" | "vendingMachine" | "activationStart" | "ticketCount" | "readings"
  >
): boolean {
  if (b.status !== "sold" || !b.dateActivated || b.dateSoldOut !== b.dateActivated) return false;
  if (b.slot != null || b.vendingMachine != null) return false;
  if ((b.activationStart || 0) !== 0) return false;
  const days = Object.keys(b.readings);
  return days.length === 1 && days[0] === b.dateSoldOut && b.readings[days[0]] === b.ticketCount;
}

/**
 * Why this book cannot be sold whole on this day, or null if it can.
 *
 * Only out of the safe. A book already on the rack has a box and a count,
 * and closing it is what Soldout on its own row is for — selling it "whole"
 * would count tickets that were sold, and paid for, on earlier days a
 * second time.
 */
export function wholeBookProblem(
  b: Pick<LotteryBook, "status" | "dateReceived" | "ticketCount" | "readings">,
  date: string
): string | null {
  if (b.status !== "safe") return "Only a book in the safe can be sold as a whole book.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Pick the day it was sold.";
  if (b.dateReceived && b.dateReceived > date) return `That book was not received until ${b.dateReceived}.`;
  if (!b.ticketCount || b.ticketCount < 1) return "That book has no ticket count, so there is nothing to count as sold.";
  // A book that went back to the safe after selling from the rack. Its
  // earlier days are closed; a whole-book sale would have to pretend they
  // never happened.
  if (Object.keys(b.readings).length > 0) return "That book has already sold tickets from the counter, so it is not a whole book.";
  return null;
}

/**
 * Why a book standing where this one is cannot be marked sold out.
 *
 * A book in the safe has never been in front of a customer. Marking it sold
 * out there closed a $600 pack without it ever appearing on the counter —
 * which is exactly what somebody walking out with one would want the record
 * to say. A whole book that really sold goes through WB on the Counter,
 * which activates it on the way and leaves it on the day's counter list.
 */
export function soldOutProblem(status: BookStatus): string | null {
  if (status === "safe") {
    return "A book in the safe cannot be marked sold out. If the whole book was sold, use WB on the Counter.";
  }
  return null;
}

/**
 * Whether a book had sold out by the day on screen.
 *
 * A book that has since sold out is still listed on every earlier day it
 * was selling, because that row is where the day's count and dollars are
 * shown. But it was marked "TO" on all of them: a book that ended the 22nd
 * on ticket 23 and ran out on the 24th read as sold out on the 22nd, with
 * its ending number gone. The count and the money beside it were right,
 * which is what made the mark look random.
 *
 * So the mark belongs to the day it sold out, not to the book. A book with
 * no day on file keeps the mark: there is nothing to say it was earlier.
 */
export function soldOutBy(b: Pick<LotteryBook, "status" | "dateSoldOut">, on?: string): boolean {
  if (b.status !== "sold") return false;
  return !on || !b.dateSoldOut || b.dateSoldOut <= on;
}

/** Kept for the screens that ask the question directly. */
export function returnedOnDate(b: LotteryBook, on?: string): boolean {
  return b.status === "returned" && !!on && b.dateReturned === on;
}

export function counterBooks(data: LotteryData, on?: string): LotteryBook[] {
  return data.books
    .filter((b) => !notOutYetOn(b, on))
    .filter((b) => b.status === "counter" || (goneButSellingOn(b, on) && placeOf(b) === "counter"))
    .sort((a, b) => a.bookNumber.localeCompare(b.bookNumber));
}
// Books that are out and selling but not settled for in cash.
export function freeBooks(data: LotteryData): LotteryBook[] {
  return data.books
    .filter((b) => b.status === "free")
    .sort((a, b) => a.bookNumber.localeCompare(b.bookNumber));
}
export function vendingBooks(data: LotteryData, machine?: number, soldOutOn?: string): LotteryBook[] {
  return data.books
    .filter((b) => !notOutYetOn(b, soldOutOn))
    .filter((b) => b.status === "vending" || (goneButSellingOn(b, soldOutOn) && placeOf(b) === "vending"))
    // Machine 1 absorbs anything with no machine recorded — books activated
    // before the store had more than one, which would otherwise disappear
    // from every tab.
    .filter((b) => machine === undefined || (b.vendingMachine ?? 1) === machine)
    .sort((a, b) => a.bookNumber.localeCompare(b.bookNumber));
}

function priorReading(book: LotteryBook, date: string): number {
  const dates = Object.keys(book.readings).filter((d) => d < date).sort();
  if (dates.length === 0) return book.activationStart || 0;
  return book.readings[dates[dates.length - 1]];
}
export function readingOn(book: LotteryBook, date: string): number | null {
  const v = book.readings[date];
  return v === undefined ? null : v;
}
export function startFor(book: LotteryBook, date: string): number {
  return priorReading(book, date);
}
export function soldFor(book: LotteryBook, date: string): number {
  const end = readingOn(book, date);
  if (end === null) return 0;
  const diff = end - startFor(book, date);
  return diff > 0 ? diff : 0;
}
export function dollarsFor(book: LotteryBook, date: string): number {
  return soldFor(book, date) * (book.price || 0);
}

export interface ReadingHistoryRow {
  date: string;
  start: number;
  end: number;
  sold: number;
}
// Every reading ever taken on a book, in order, each with the number it
// started that day on. This is the answer to "why does this row say what it
// says" — the single question a counter row can't answer by itself, because
// its Start comes from a day that isn't on screen.
//
// Walks once and carries the previous reading forward, rather than calling
// startFor per row: startFor re-scans and re-sorts the whole readings map
// every time, which on a book with a year of history is the same work over
// and over inside a hover.
export function readingHistory(book: LotteryBook): ReadingHistoryRow[] {
  const dates = Object.keys(book.readings).sort();
  let prev = book.activationStart || 0;
  return dates.map((date) => {
    const end = book.readings[date];
    const row = { date, start: prev, end, sold: Math.max(0, end - prev) };
    prev = end;
    return row;
  });
}

// How a book is written on the ticket and everywhere a person reads it:
// the 4-digit game number, then the pack. The two are distinct fields — the
// game says which ticket it is, the pack says which box of them — and joining
// them into one opaque string is what made rows unidentifiable.
export function bookLabel(book: { gameNumber?: string; bookNumber: string }): string {
  // Already carries its game: typed that way, or filed that way because
  // another game had the same pack number.
  if (book.gameNumber && book.bookNumber.startsWith(`${book.gameNumber}-`)) return book.bookNumber;
  return book.gameNumber ? `${book.gameNumber}-${book.bookNumber}` : book.bookNumber;
}

/**
 * What a lottery search box finds a book by: its game number, read from
 * the first digit.
 *
 * It used to look for what was typed anywhere in the game number, the pack
 * number and the name. Somebody after game 1763 typed "17" and got most of
 * the store: every game of the 17-hundreds, and every pack that happened to
 * have a 17 somewhere in it. A number typed here is the start of a game
 * number and nothing else.
 *
 * Typed past the end of the game number, the rest is the start of the pack,
 * so the whole number off a ticket still lands on its one book. Words are a
 * game's name; a number is never looked for in a name, or "500" would find
 * "$500 Blowout".
 */
export function matchesGameSearch(book: { gameNumber?: string; bookNumber: string; gameName?: string }, typed: string): boolean {
  const term = typed.trim().toLowerCase();
  if (!term) return true;
  if (!/^[\d\s-]+$/.test(term)) return (book.gameName || "").toLowerCase().includes(term);
  const digits = digitsOnly(term);
  const game = digitsOnly(book.gameNumber || "");
  if (digits.length <= game.length) return game.startsWith(digits);
  // The label is game then pack, with the game written once.
  const pack = digitsOnly(bookLabel(book)).slice(game.length);
  return digits.startsWith(game) && pack.startsWith(digits.slice(game.length));
}

// Where a book physically is. One definition, because three panels were each
// deciding it with their own ternary and a free book came out labelled
// "Counter" in two of them.
export function whereLabel(b: LotteryBook): string {
  if (b.status === "vending") return b.vendingMachine && b.vendingMachine > 1 ? `Machine ${b.vendingMachine}` : "Vending";
  if (b.status === "free") return "Free";
  if (b.status === "safe") return "Safe";
  if (b.status === "sold") return "Sold out";
  if (b.status === "returned") return "Returned";
  return "Counter";
}

// Rack order: books with a bin number first, in bin order, then everything
// unassigned. `fallback` decides that tail — a book nobody has placed yet
// still has to land somewhere predictable.
export function bySlot(fallback: (a: LotteryBook, b: LotteryBook) => number) {
  return (a: LotteryBook, b: LotteryBook): number => {
    const sa = a.slot ?? null;
    const sb = b.slot ?? null;
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    return fallback(a, b);
  };
}

// Most recent ticket reading ever logged for a book, regardless of date —
// i.e. how far into the book selling has actually gotten. A book still in
// the Safe (never activated) is at position 0.
export function currentPosition(book: LotteryBook): number {
  const dates = Object.keys(book.readings).sort();
  if (dates.length === 0) return book.activationStart || 0;
  return book.readings[dates[dates.length - 1]];
}
// Dollar value of the tickets still unsold in a book right now — this is
// what you actually get credit for on a return, not the book's full face
// value (that would overcredit a book that's already partly sold).
export function remainingValue(book: LotteryBook): number {
  const remaining = Math.max(0, (book.ticketCount || 0) - currentPosition(book));
  return remaining * (book.price || 0);
}

// Sums a specific list of books (e.g. just Counter, or just Vending) —
// unlike instantSalesTodayTotal (which totals every non-safe book for the
// Report tab's overall Cash Balance), this keeps each location's own footer
// scoped to only its own books.
export function totalDollarsForBooks(books: LotteryBook[], date: string): number {
  return books.reduce((s, b) => s + dollarsFor(b, date), 0);
}

// Cash-settled instant sales: what the store owes on. A free book sells real
// tickets, but the store never pays for them, so its dollars must not reach a
// settlement total. They are reported separately by freeSalesTodayTotal and
// added back wherever the question is about inventory rather than cash.
//
// What counts is whether a reading exists for that date — NOT where the book
// sits today. This used to filter out books currently in the safe, which meant
// "Move to Safe" silently erased a book's sales from every day it had already
// sold on: a closed Tuesday could change on Friday because somebody tidied the
// counter. It also put this module permanently at odds with the P&L, which
// reads the same readings without that filter.
//
// The old filter was redundant anyway. A book that was never activated has no
// readings, so it contributes nothing either way.
/**
 * Whether this day was brought over from another app rather than run here.
 *
 * An imported day has no book readings behind it — the rack it describes was
 * counted in somebody else's software — so anything derived from readings
 * has to stand aside and use the figure that came with it.
 */
export function isImportedDay(data: LotteryData, date: string): boolean {
  const rep = data.reportsByDate?.[date];
  return Boolean(rep && rep.importedAt && rep.instantImported !== null && rep.instantImported !== undefined);
}

export function instantSalesTodayTotal(data: LotteryData, date: string): number {
  // A day that came from another app carries its own figure. Deriving this
  // one from readings that do not exist would turn a real month of
  // scratch-off sales into nothing — $18,076 of Onestop's October into $0 —
  // and it would do it silently, which is the worst way to be wrong about
  // the biggest number on the screen.
  const rep = data.reportsByDate?.[date];
  if (rep && rep.importedAt && rep.instantImported !== null && rep.instantImported !== undefined) {
    return Number(rep.instantImported) || 0;
  }

  let total = 0;
  data.books
    .filter((b) => b.status !== "free")
    .forEach((b) => {
      if (b.readings[date] !== undefined) total += dollarsFor(b, date);
    });
  return total;
}
// Face value of tickets sold out of free books. Not money owed — shown so the
// count is visible rather than silently missing.
export function freeSalesTodayTotal(data: LotteryData, date: string): number {
  let total = 0;
  data.books
    .filter((b) => b.status === "free")
    .forEach((b) => {
      if (b.readings[date] !== undefined) total += dollarsFor(b, date);
    });
  return total;
}
export function receivedTodayValue(data: LotteryData, date: string): number {
  return data.books
    .filter((b) => b.dateReceived === date)
    .reduce((s, b) => s + Number(b.totalValue || 0), 0);
}
export function receivedTodayCount(data: LotteryData, date: string): number {
  return data.books.filter((b) => b.dateReceived === date).length;
}
export function activatedTodayCount(data: LotteryData, date: string): number {
  return data.books.filter((b) => b.dateActivated === date).length;
}
// A return is "full" if the book hadn't sold any tickets yet (still had its
// full face value), and "partial" if some tickets had already sold before
// it came back — same credit formula either way (remaining tickets ×
// price), just filed under a different bucket.
/* ---------------------------------------------------------
   WHAT WENT BACK

   A returned book leaves the inventory walk and then leaves the screen with
   it: every list filters it out, and the only way to see one was a "show
   all" checkbox on another panel. A book that went back to the lottery is
   not a book that stopped existing — somebody has to be able to point at it
   and say when it went and what was still in it.
--------------------------------------------------------- */
export interface ReturnedBook {
  bookNumber: string;
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
  dateReceived: string | null;
  dateActivated: string | null;
  dateReturned: string;
  /** Whether the whole book went back, or what was left of a part-sold one. */
  full: boolean;
  /** Tickets that sold before it went back, and what they came to. */
  sold: number;
  soldValue: number;
  /** Face value of what went back. */
  credit: number;
  totalValue: number;
}

/**
 * Every book that has gone back, newest first.
 *
 * Keyed off the return date rather than the status, so a book marked
 * returned with no date still appears — a row with a missing date is a
 * problem somebody can fix, and a row that silently is not there is not.
 */
export function returnedBooks(data: LotteryData): ReturnedBook[] {
  return data.books
    .filter((b) => b.status === "returned" || b.dateReturned)
    .map((b) => {
      const sold = currentPosition(b);
      const price = Number(b.price) || 0;
      const total = Number(b.totalValue) || 0;
      const full = isFullReturn(b);
      return {
        bookNumber: b.bookNumber,
        gameNumber: b.gameNumber || "",
        gameName: b.gameName || "Untitled Game",
        price,
        ticketCount: Number(b.ticketCount) || 0,
        dateReceived: b.dateReceived ?? null,
        dateActivated: b.dateActivated ?? null,
        dateReturned: b.dateReturned ?? "",
        full,
        sold,
        soldValue: sold * price,
        // A full return credits the whole book when nobody said otherwise; a
        // partial credits only what was counted back.
        credit: Number(b.returnValue != null ? b.returnValue : full ? total : 0),
        totalValue: total,
      };
    })
    .sort((a, b) => (b.dateReturned || "").localeCompare(a.dateReturned || ""));
}

/**
 * Everything that has left the rack lately, both ways out, newest first.
 *
 * Two different events in one list because the question a manager asks is
 * one question: what has gone out of this store, and on whose say-so. A
 * book that went back to the lottery and a book somebody took out of the
 * system are the same shape of hole in the inventory on the day it happens;
 * what differs is whether anything came back for it, which is exactly what
 * the L and R marks are for.
 *
 * L — went back to the lottery, credited for whatever was unsold.
 * R — removed here, by a person, for nothing.
 */
export function goneBooks(data: LotteryData): GoneBook[] {
  const out: GoneBook[] = [];

  for (const b of data.books) {
    // Keyed off the date as well as the status, so a book marked returned
    // with no date still shows — the same reason returnedBooks() does it.
    if (b.status !== "returned" && !b.dateReturned) continue;
    const sold = currentPosition(b);
    const price = Number(b.price) || 0;
    const total = Number(b.totalValue) || 0;
    out.push({
      bookNumber: b.bookNumber,
      gameNumber: b.gameNumber || "",
      gameName: b.gameName || "Untitled Game",
      price,
      ticketCount: Number(b.ticketCount) || 0,
      totalValue: total,
      how: "lotto",
      on: b.dateReturned || "",
      sold,
      soldValue: sold * price,
      credit: Number(b.returnValue != null ? b.returnValue : isFullReturn(b) ? total : 0),
      lastStatus: b.status,
      removedBy: null,
      removedAt: null,
      removedReason: null,
    });
  }

  for (const b of data.removedBooks || []) {
    const sold = currentPosition(b);
    const price = Number(b.price) || 0;
    out.push({
      bookNumber: b.bookNumber,
      gameNumber: b.gameNumber || "",
      gameName: b.gameName || "Untitled Game",
      price,
      ticketCount: Number(b.ticketCount) || 0,
      totalValue: Number(b.totalValue) || 0,
      how: "removed",
      on: b.removedOn || (b.removedAt ? b.removedAt.slice(0, 10) : ""),
      sold,
      soldValue: sold * price,
      // Nothing comes back for a removal. That is the point of the mark.
      credit: 0,
      lastStatus: b.status,
      removedBy: b.removedBy,
      removedAt: b.removedAt || null,
      removedReason: b.removedReason,
    });
  }

  // Undated rows sort to the bottom rather than the top: a missing date is a
  // thing to fix, not the most recent news.
  return out.sort((x, y) => (y.on || "").localeCompare(x.on || ""));
}

/**
 * What left the rack on one particular day.
 *
 * The daily report is a day's account of itself, so the removals belong on
 * it beside the figures they moved — a book marked removed is the reason
 * the shelf balance above it dropped, and the two being on the same screen
 * is what makes the drop explicable rather than mysterious.
 */
export function goneOnDate(data: LotteryData, date: string): GoneBook[] {
  return goneBooks(data).filter((g) => g.on === date);
}

/** The mark a row wears: L went back to the lottery, R was removed here. */
export function goneMark(g: { how: "lotto" | "removed" }): "L" | "R" {
  return g.how === "lotto" ? "L" : "R";
}

export function isFullReturn(b: LotteryBook): boolean {
  return (b.returnType || "full") === "full";
}
export function fullReturnTodayValue(data: LotteryData, date: string): number {
  return data.books
    .filter((b) => b.dateReturned === date && isFullReturn(b))
    .reduce((s, b) => s + Number(b.returnValue != null ? b.returnValue : b.totalValue || 0), 0);
}
export function fullReturnTodayCount(data: LotteryData, date: string): number {
  return data.books.filter((b) => b.dateReturned === date && isFullReturn(b)).length;
}
export function partialReturnTodayValue(data: LotteryData, date: string): number {
  return data.books
    .filter((b) => b.dateReturned === date && !isFullReturn(b))
    .reduce((s, b) => s + Number(b.returnValue != null ? b.returnValue : 0), 0);
}
export function partialReturnTodayCount(data: LotteryData, date: string): number {
  return data.books.filter((b) => b.dateReturned === date && !isFullReturn(b)).length;
}

/* ---------------------------------------------------------
   LOTTERY OFFICE HELPERS (Settlement / Manage Books / Reports)
--------------------------------------------------------- */
/**
 * Where a price band starts in a counter list.
 *
 * The rack runs in price order, so one chip over a run of $50 books is the
 * thing a clerk is looking for; the same chip on all fifty rows is that one
 * fact repeated fifty times, in the width of a column. A row starts a band
 * when it is the first, or when the row above it is a different price —
 * which also means a list that is NOT in price order simply gets a chip on
 * every row, rather than banding things that are not together.
 */
export function startsPriceBand(books: { price: number }[], i: number): boolean {
  if (i <= 0) return true;
  return books[i - 1]?.price !== books[i]?.price;
}

export function tierClass(price: number): string {
  const p = Number(price) || 0;
  if (p >= 50) return "tier-50";
  if (p >= 30) return "tier-30";
  if (p >= 20) return "tier-20";
  if (p >= 10) return "tier-10";
  if (p >= 5) return "tier-5";
  if (p >= 3) return "tier-3";
  if (p >= 2) return "tier-2";
  return "tier-1";
}
// How far into a book selling has gotten, as a 0-100 percent (clamped).
export function soldPctOf(b: LotteryBook): number {
  const total = b.ticketCount || 0;
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((currentPosition(b) / total) * 100)));
}
// Debits are card payments already counted inside grossSales, so they come
// back out: the register rang them, but that money is not in the drawer.
// Subtracted here once, and the cash balance reads this — never both.
export function onlineNetForDate(data: LotteryData, date: string): number {
  const rep = getReport(data, date);
  return (
    Number(rep.grossSales || 0) -
    Number(rep.cancels || 0) -
    Number(rep.debits || 0) -
    Number(rep.paysOnline || 0) -
    Number(rep.couponCash || 0) -
    Number(rep.discounts || 0)
  );
}
export function instantNetForDate(data: LotteryData, date: string): number {
  const rep = getReport(data, date);
  return instantSalesTodayTotal(data, date) - Number(rep.paysInstant || 0);
}

// Every distinct week (by its Sunday) that has any recorded activity — a
// started day, a book event, or a daily report entry.
export function settlementWeeksList(data: LotteryData): string[] {
  const active = new Set<string>();
  Object.values(data.reportsByDate).forEach((r) => {
    if (r.dayStarted) active.add(r.date);
  });
  Object.keys(data.reportsByDate).forEach((d) => active.add(d));
  data.books.forEach((b) => {
    [b.dateReceived, b.dateActivated, b.dateReturned, b.dateSoldOut].forEach((d) => {
      if (d) active.add(d);
    });
  });
  const weeks = new Set<string>();
  active.forEach((d) => weeks.add(startOfWeek(d)));
  return Array.from(weeks).sort();
}
export interface WeekTotals {
  start: string;
  end: string;
  online: number;
  instant: number;
  gross: number;
  commission: number;
  amountOwed: number;
}
export function computeWeekTotals(data: LotteryData, weekStart: string): WeekTotals {
  const end = addDays(weekStart, 6);
  let online = 0,
    instant = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(weekStart, i);
    online += onlineNetForDate(data, d);
    instant += instantNetForDate(data, d);
  }
  const gross = online + instant;
  // Rounded to whole dollars at the source, not just on the way to the
  // screen. The settlement row shows "Online + Instant - Comm." next to the
  // amount owed; if the commission carried cents and only the display was
  // rounded, those four whole-dollar figures would visibly fail to add up.
  // Deriving amountOwed from the rounded commission keeps the line honest.
  const commission = Math.round(gross * (Number(data.commissionRate) || 0));
  return { start: weekStart, end, online, instant, gross, commission, amountOwed: gross - commission };
}

function gameKey(b: LotteryBook): string {
  return b.gameNumber ? "g:" + b.gameNumber : "n:" + (b.gameName || "unknown");
}
export interface GameSummary {
  gameNumber: string;
  gameName: string;
  price: number;
  received: number;
  activated: number;
  settled: number;
}
export function gameSummaries(data: LotteryData): GameSummary[] {
  const map: Record<string, GameSummary> = {};
  data.books.forEach((b) => {
    const key = gameKey(b);
    if (!map[key]) {
      map[key] = {
        gameNumber: b.gameNumber || "—",
        gameName: b.gameName || "Untitled Game",
        price: b.price || 0,
        received: 0,
        activated: 0,
        settled: 0,
      };
    }
    map[key].received++;
    if (b.dateActivated) map[key].activated++;
    if (b.settled) map[key].settled++;
  });
  return Object.values(map).sort((a, b) => String(a.gameNumber).localeCompare(String(b.gameNumber)));
}
export interface TopSellingGame {
  gameNumber: string;
  gameName: string;
  price: number;
  total: number;
}
export function topSellingGames30(data: LotteryData): TopSellingGame[] {
  const since = addDays(todayStr(), -30);
  const map: Record<string, TopSellingGame> = {};
  data.books.forEach((b) => {
    Object.keys(b.readings).forEach((d) => {
      if (d < since) return;
      const sold = soldFor(b, d);
      if (sold <= 0) return;
      const key = gameKey(b);
      if (!map[key]) {
        map[key] = { gameNumber: b.gameNumber || "—", gameName: b.gameName || "Untitled Game", price: b.price || 0, total: 0 };
      }
      map[key].total += sold * (b.price || 0);
    });
  });
  return Object.values(map).sort((a, b) => b.total - a.total);
}
export function totalLiability(data: LotteryData): number {
  return data.books
    .filter((b) => b.status === "safe" || b.status === "counter" || b.status === "vending")
    .reduce((s, b) => s + remainingValue(b), 0);
}
// Flags the Reports panel as possibly out of date: today's day has been
// started but at least one counter/vending book has no reading logged yet
// today.
export function isReportsStale(data: LotteryData): boolean {
  const today = todayStr();
  const rep = data.reportsByDate[today];
  if (!rep || !rep.dayStarted) return true;
  const active = [...counterBooks(data), ...vendingBooks(data), ...freeBooks(data)];
  return active.length > 0 && !active.some((b) => readingOn(b, today) !== null);
}

// Every book that is out selling but has no reading filed for this date.
// This is what the close-of-day check asks about: a book nobody counted is
// indistinguishable from a book that sold nothing, and the difference is real
// money.
export function booksMissingReading(data: LotteryData, date: string): LotteryBook[] {
  return [...counterBooks(data), ...vendingBooks(data), ...freeBooks(data)].filter(
    (b) => readingOn(b, date) === null
  );
}

// Earliest date we have any real data for — the wall the backward walk
// stops at, so it can never recurse past the start of actual inventory.
/**
 * The day a book joins the inventory count.
 *
 * Normally that's the day it was received. But a store adopting the app
 * already has books on the shelf, and those get entered on whatever day
 * someone sat down to type them in — with their real reading history, which
 * starts earlier. Onestop has 44 books like that out of 94: entered on
 * 2026-09-09, selling since 2026-08-31.
 *
 * Counting those from their entry date means the inventory walk subtracts
 * sales of stock it never added. It did, and the result was an End of
 * -$382 on the first day of the chain and a flat $0 for the week before it.
 * A negative value of tickets on hand is not a number that can be true.
 */
export function inventoryStartDate(book: LotteryBook): string | null {
  const readingDates = Object.keys(book.readings || {});
  const firstReading = readingDates.length ? readingDates.sort()[0] : null;
  if (!book.dateReceived) return firstReading;
  if (!firstReading) return book.dateReceived;
  return firstReading < book.dateReceived ? firstReading : book.dateReceived;
}

/**
 * Face value of books that were already on the shelf on this date.
 *
 * These are the books whose history starts before the app knew about them.
 * Their value has to enter the count on the day their history starts, or
 * every sale before they were typed in comes out of nothing. Shown as its own
 * row rather than folded into Received, so the rows on screen still add up to
 * End and the Received line still matches the paper report it's checked
 * against.
 */
export function openingStockTodayValue(data: LotteryData, date: string): number {
  return data.books
    .filter((b) => b.dateReceived !== date && inventoryStartDate(b) === date)
    .reduce((s, b) => s + Number(b.totalValue || 0), 0);
}

export function openingStockTodayCount(data: LotteryData, date: string): number {
  return data.books.filter((b) => b.dateReceived !== date && inventoryStartDate(b) === date).length;
}

/**
 * Face value received into stock on this date.
 *
 * Differs from receivedTodayValue by excluding books that were already
 * counted as opening stock. A book entered on the 10th that had been selling
 * since the 5th joins the inventory on the 5th; counting it again on the 10th
 * because that is its dateReceived would add its value to the store twice,
 * and the End total would climb by a whole book out of nowhere.
 *
 * receivedTodayValue keeps its plain meaning — what was entered that day —
 * because the Receive panel and the paper-report comparison are about the act
 * of receiving, not about the running inventory value.
 */
export function receivedIntoStockTodayValue(data: LotteryData, date: string): number {
  return data.books
    .filter((b) => b.dateReceived === date && inventoryStartDate(b) === date)
    .reduce((s, b) => s + Number(b.totalValue || 0), 0);
}

function earliestAnchorDate(data: LotteryData): string {
  // Anchored on the first day any book joins the count — which for a store
  // that brought existing stock with it is earlier than the first receipt.
  const dates = data.books.map(inventoryStartDate).filter(Boolean) as string[];
  if (dates.length === 0) return todayStr();
  dates.sort();
  return dates[0];
}

export function beginForDate(data: LotteryData, date: string, cache?: Map<string, number>): number {
  const rep = data.reportsByDate[date];
  if (rep && rep.beginOverride !== null && rep.beginOverride !== undefined) {
    return Number(rep.beginOverride);
  }
  const anchor = earliestAnchorDate(data);
  if (date <= anchor) return 0;
  return endForDate(data, addDays(date, -1), cache);
}

// Walks forward day-by-day from the anchor date up to the requested date,
// computing End for each day along the way (using a cache so repeated calls
// in one render don't recompute the same chain). Deliberately a loop, not
// recursion — a date picker can jump decades away in one click. A day-count
// cap is a last-resort safety valve against pathological jumps.
const DATE_WALK_CAP = 20000; // ~54 years
export function endForDate(data: LotteryData, date: string, cache: Map<string, number> = new Map()): number {
  const anchor = earliestAnchorDate(data);
  if (date < anchor) return 0; // nothing tracked before the very first book ever received
  if (cache.has(date)) return cache.get(date)!;

  let cursor = anchor;
  let runningBegin = 0;
  let currentEnd = 0;
  let steps = 0;

  while (steps < DATE_WALK_CAP) {
    steps++;
    if (cache.has(cursor)) {
      currentEnd = cache.get(cursor)!;
    } else {
      const rep = data.reportsByDate[cursor];
      const override = rep && rep.beginOverride !== null && rep.beginOverride !== undefined ? Number(rep.beginOverride) : null;
      const begin = override !== null ? override : runningBegin;
      // Each book's value enters the count exactly once, on the day it joins
      // it — these two are disjoint by construction.
      const received = receivedIntoStockTodayValue(data, cursor);
      const opening = openingStockTodayValue(data, cursor);
      // Inventory, not cash: a ticket sold from a free book has still left
      // the store, so it has to come off the value on hand.
      const sold = instantSalesTodayTotal(data, cursor) + freeSalesTodayTotal(data, cursor);
      const returnFull = fullReturnTodayValue(data, cursor);
      const returnPart = partialReturnTodayValue(data, cursor);
      currentEnd = begin + received + opening - returnPart - returnFull - sold;
      cache.set(cursor, currentEnd);
    }
    if (cursor === date) break;
    runningBegin = currentEnd;
    cursor = addDays(cursor, 1);
  }
  return currentEnd;
}

export function isDayStarted(data: LotteryData, date: string): boolean {
  return !!data.reportsByDate[date]?.dayStarted;
}

export function getSettlementWeek(data: LotteryData, weekStart: string): SettlementWeekRow {
  return data.settlementWeeks[weekStart] || { weekStart, settled: false, dateSettled: null };
}
