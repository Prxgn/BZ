import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { refusal } from "@/lib/modules/refusal";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { cashPaid } from "@/lib/modules/purchase";
import { BILLS, COINS, cashExpenses, checkDrawer, parseSheetExtras } from "@/lib/modules/daySheet";
import { departmentsFor, sheetLinesFor } from "@/lib/modules/sheetLines";
import { STATE_TAX, resolveRates, taxStateOr } from "@/lib/tax/rates";
import { FUEL_GRADES } from "@/lib/modules/fuel";
import { lotteryByDate } from "@/lib/modules/lotteryRange";

// One day's close-out: the store's own lines, the amounts entered against
// them for this date, and the handful of figures every till has whatever it
// calls anything else.
//
// A store with no lines yet gets a generic starting set — deliberately
// generic. Seeding somebody else's Kratom and loyalty scheme would be worse
// than seeding nothing, because a wrong line looks like a considered default
// and gets left alone.
// `negative` is deliberately absent from every one of these. A payout is
// somewhere the day's money WENT, not a deduction from it — the sheet
// reconciles what came in against where it ended up, and cash handed to a
// bread vendor ended up with the bread vendor. Seeding payouts as negative
// put a perfectly balanced day out by twice the payout. The flag is for a
// line that subtracts within its own group: a refunds line under sales, a
// cash-short line under what was accounted for.
const DEFAULT_LINES: { section: "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME"; name: string; taxable?: boolean; negative?: boolean }[] = [
  { section: "SALES", name: "Grocery", taxable: true },
  { section: "SALES", name: "Beverage", taxable: true },
  { section: "SALES", name: "Snacks", taxable: true },
  { section: "SALES", name: "Tobacco", taxable: true },
  { section: "SALES", name: "Beer & Wine", taxable: true },
  { section: "SALES", name: "Food (non-taxable)", taxable: false },
  { section: "MONEY_IN", name: "Cash" },
  { section: "MONEY_IN", name: "Credit Cards" },
  { section: "MONEY_IN", name: "Debit" },
  // A terminal report prints Cash, Check and Credit/Debit. Without this a
  // new store had nowhere to put the middle one until it made a line.
  { section: "MONEY_IN", name: "Checks" },
  { section: "MONEY_IN", name: "Food Stamp / EBT" },
  { section: "MONEY_IN", name: "Bank Deposit" },
  { section: "PAYOUT", name: "Purchase Payout" },
  { section: "PAYOUT", name: "Expense Payout" },
  { section: "OTHER_INCOME", name: "Other Income" },
];

// Creating the starting set is a WRITE, so it happens on POST and never on
// GET. The session cookie is SameSite=Lax, which withholds itself from a
// cross-site POST but still travels on a top-level GET navigation — so a GET
// that creates rows is a link somebody can be walked into following. Nothing
// is disclosed by it, but a request that changes a store because it was read
// is the wrong shape regardless.
async function seedLines(storeId: string) {
  const existing = await prisma.daySheetLine.count({ where: { storeId } });
  if (existing > 0) return;
  await prisma.daySheetLine.createMany({
    data: DEFAULT_LINES.map((l, i) => ({
      storeId,
      section: l.section,
      name: l.name,
      taxable: l.taxable ?? true,
      negative: l.negative ?? false,
      sortOrder: i,
    })),
  });
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  try {
    return await openDay(request, session.storeId);
  } catch (e) {
    const no = refusal(e);
    if (!no) throw e;
    console.error(e);
    return NextResponse.json({ error: no.error }, { status: no.status });
  }
}

async function openDay(request: Request, storeId: string) {

  const date = new URL(request.url).searchParams.get("date") || "";
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });

  const [lines, entries, sheet, checkDays, books, lottoReports, fuel, departments, store, cashBought, spent] = await Promise.all([
    sheetLinesFor(storeId),
    prisma.daySheetEntry.findMany({ where: { storeId, date } }),
    prisma.daySheet.findUnique({ where: { storeId_date: { storeId, date } } }),
    // Every day up to this one, because the check drawer opens on whatever
    // the day before it closed with. Only the four fields the walk needs.
    prisma.daySheet.findMany({
      where: { storeId, date: { lte: date } },
      select: { date: true, checkOpeningOverride: true, checksIn: true, checksBanked: true, checkCommission: true },
    }),
    // What the lottery took today. Sourced rather than typed: the store has
    // already counted these tickets on the Lottery screen, and asking for the
    // figure twice is asking for the two to disagree.
    prisma.book.findMany({
      where: { storeId, status: { not: "FREE" } },
      include: { readings: { where: { date: { lte: date } }, orderBy: { date: "asc" } } },
    }),
    prisma.dailyReport.findMany({ where: { storeId, date } }),
    // What the pumps took today, by grade.
    prisma.daySheetFuel.findMany({ where: { storeId, date }, orderBy: { grade: "asc" } }),
    departmentsFor(storeId),
    prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { sheetExtras: true, lotteryState: true, taxState: true, stateRateOverride: true, localRate: true, localFoodRate: true, taxIncludedInSales: true },
    }),
    // What was paid to vendors out of the till today. Sourced, like the
    // lottery: it was written down on the purchase, and a second box for it
    // here is a second figure that can disagree with the first.
    prisma.purchase.findMany({ where: { storeId, date }, select: { paidCash: true } }),
    // And what was paid out of it for expenses, for the same reason.
    prisma.expense.findMany({ where: { storeId, date }, select: { amount: true, tender: true } }),
  ]);
  // A store nobody picked a tax state for is taxed where its lottery is, and
  // told so, rather than shown a tax line of nothing.
  const taxState = taxStateOr(store.taxState, store.lotteryState);
  const rates = resolveRates({ ...store, taxState });

  const amounts: Record<string, number> = {};
  for (const e of entries) amounts[e.lineId] = e.amount;

  const lotto = lotteryByDate(books, lottoReports, date, date).get(date);

  // A store that has never opened this gets an empty list and a flag; the
  // panel asks for the starting set with a POST.
  return NextResponse.json({
    lines,
    amounts,
    sheet,
    needsSetup: lines.length === 0,
    departments,
    // With the day rather than fetched beside it: a sheet that knew its
    // figures before it knew it counts tax would flash "Over" first.
    extras: parseSheetExtras(store.sheetExtras),
    tax: {
      rates: { standard: rates.standard, food: rates.food },
      inclusive: store.taxIncludedInSales,
      configured: Boolean(taxState) || rates.standard > 0,
      assumedState: store.taxState ? null : (STATE_TAX[taxState]?.name ?? null),
    },
    checks: checkDrawer(checkDays, date),
    purchaseCash: cashPaid(cashBought),
    expenseCash: cashExpenses(spent),
    fuel,
    lottery: {
      instant: lotto?.instant ?? 0,
      online: lotto?.online ?? 0,
      total: (lotto?.instant ?? 0) + (lotto?.online ?? 0),
    },
  });
}

// Saves one amount, or one of the fixed per-day figures. Bounded the same way
// the lottery report is: a scanner types into whatever box has focus, and a
// barcode landing in a money field once put $458 trillion into a store's
// opening figure.
const MAX_AMOUNT = 10_000_000;
const SHEET_FIELDS = [
  "totalizerBegin", "totalizerEnd", "voids", "customerCount", "openingMoney", "closingMoney",
  "checksIn", "checksBanked", "checkCommission",
  // The register's own audit counters. Stored and shown, in neither column.
  "noSaleCount", "errorCount", "errorAmount", "voidCount", "safeDropCount", "safeDropAmount", "registerCash",
] as const;

/* The ones that count things rather than measuring money. A register
   reports eleven voids, not eleven point four. */
const WHOLE_FIELDS = new Set(["customerCount", "noSaleCount", "errorCount", "voidCount", "safeDropCount"]);

// Denomination counts. Whole notes and coins, so they round rather than
// storing a third of a five-dollar bill, and bounded well below the money
// cap — a hundred thousand of one denomination is already absurd.
const COUNT_FIELDS = [...BILLS, ...COINS].map(([k]) => k) as string[];
const MAX_COUNT = 100_000;

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  // First use: lay down the starting set. Idempotent, so a double-click or a
  // retry cannot produce two of everything.
  if (body?.initialise === true) {
    await seedLines(session.storeId);
    const lines = await sheetLinesFor(session.storeId);
    return NextResponse.json({ lines });
  }

  // One grade's pump figures. Gallons and price are what gets keyed; the
  // amount is arithmetic and is never accepted from the client.
  if (typeof body?.fuelGrade === "string") {
    const grade = body.fuelGrade;
    if (!FUEL_GRADES.some(([g]) => g === grade)) {
      return NextResponse.json({ error: `${grade || "(blank)"} is not a fuel grade.` }, { status: 400 });
    }
    const gallons = Number(body.gallons) || 0;
    const amount = Number(body.amount) || 0;
    if (gallons < 0 || amount < 0) return NextResponse.json({ error: "Fuel can't be a negative quantity." }, { status: 400 });
    if (gallons > MAX_AMOUNT || amount > MAX_AMOUNT) {
      return NextResponse.json({ error: "That figure is too large to be real." }, { status: 400 });
    }
    const row = await prisma.daySheetFuel.upsert({
      where: { storeId_date_grade: { storeId: session.storeId, date, grade } },
      create: { storeId: session.storeId, date, grade, gallons, amount },
      update: { gallons, amount },
    });
    return NextResponse.json({ fuel: row });
  }

  // An amount against one of the store's own lines.
  if (typeof body?.lineId === "string") {
    const amount = Number(body.amount) || 0;
    if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
      return NextResponse.json({ error: "That figure is too large to be real." }, { status: 400 });
    }
    // Scoped to this store, so a line id from somewhere else finds nothing.
    const line = await prisma.daySheetLine.findFirst({ where: { id: body.lineId, storeId: session.storeId }, select: { id: true } });
    if (!line) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const row = await prisma.daySheetEntry.upsert({
      where: { lineId_date: { lineId: line.id, date } },
      create: { storeId: session.storeId, lineId: line.id, date, amount },
      update: { amount },
    });
    return NextResponse.json({ entry: row });
  }

  // One of the fixed figures, or the note.
  const data: Record<string, number | string | null> = {};
  for (const f of SHEET_FIELDS) {
    if (f in body) {
      const n = WHOLE_FIELDS.has(f) ? Math.round(Number(body[f]) || 0) : Number(body[f]) || 0;
      if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) {
        return NextResponse.json({ error: `${f} has to be a number between 0 and ${MAX_AMOUNT}.` }, { status: 400 });
      }
      data[f] = n;
    }
  }
  for (const f of COUNT_FIELDS) {
    if (f in body) {
      const n = Math.round(Number(body[f]) || 0);
      if (!Number.isFinite(n) || n < 0 || n > MAX_COUNT) {
        return NextResponse.json({ error: `${f} has to be a count between 0 and ${MAX_COUNT}.` }, { status: 400 });
      }
      data[f] = n;
    }
  }

  // Null clears a typed figure: the day goes back to whatever the Lottery
  // screen says, or to the sales tax worked out from its departments.
  for (const f of ["lotteryOverride", "salesTaxOverride"] as const) {
    if (!(f in body)) continue;
    const raw = body[f];
    if (raw === null || raw === "") {
      data[f] = null;
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < -MAX_AMOUNT || n > MAX_AMOUNT) {
        return NextResponse.json({ error: "That figure is too large to be real." }, { status: 400 });
      }
      data[f] = n;
    }
  }

  // Null clears a recount and puts the day back on the carried balance.
  if ("checkOpeningOverride" in body) {
    const raw = body.checkOpeningOverride;
    if (raw === null || raw === "") {
      data.checkOpeningOverride = null as unknown as number;
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) {
        return NextResponse.json({ error: `The opening balance has to be between 0 and ${MAX_AMOUNT}.` }, { status: 400 });
      }
      data.checkOpeningOverride = n;
    }
  }

  if (typeof body?.notes === "string") data.notes = body.notes.slice(0, 4000);
  /* The printout's own number. Kept as text because registers pad them and
     Z-0054 is a report number on plenty of tills; trimmed and capped
     because this is a box a barcode scanner can land in. */
  if (typeof body?.reportNumber === "string") data.reportNumber = body.reportNumber.trim().slice(0, 24);
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });

  const sheet = await prisma.daySheet.upsert({
    where: { storeId_date: { storeId: session.storeId, date } },
    create: { storeId: session.storeId, date, ...data },
    update: data,
  });
  return NextResponse.json({ sheet });
}
