// Build-time self-check. Runs the things that actually break this app:
// adapter correctness against known-answer fixtures, the lottery money math,
// and a scan for API routes that forgot to scope themselves to a store.
//
// Run with:  npx tsx scripts/check.ts
// Exits non-zero on failure so it can gate a deploy.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ingest } from "../lib/pos/detect";
import { analyzeInvoice, type InvoiceLineForAnalysis } from "../lib/insights/analyze";
import { SKIP_SECONDS, arrowSkip, seekTarget, type ArrowContext } from "../lib/demo/skip";
import { STATE_TAX, backOutTax, rateForClass, resolveRates, taxOn, taxStateOr } from "../lib/tax/rates";
import { JOBBER_PICK, MAX_VENDOR_NAME, cleanVendorName, deliveredByChoices, pickedFor, vendorNamed } from "../lib/modules/vendors";
import { MAX_DAY_WINDOW, dayWindow, daysOf, isIsoDay, readDaysWith } from "../lib/modules/daysWith";
import { canAccess, canSeeModule } from "../lib/auth/policy";
import { isPublicFrontPage, isPublicHost } from "../lib/site/hosts";
import { MODULES, MODULE_GROUPS } from "../lib/lottery/modules";
import { emailProblem, MIN_PASSWORD, normalizeEmail, parseRole, passwordProblem } from "../lib/auth/users";
import { createRecordQueue } from "../lib/recordQueue";
import { newRecordId, recordId } from "../lib/recordId";
import { refusal } from "../lib/modules/refusal";
import { createAutosaver, createOutbox, draftKey, OUTBOX_MS, OUTBOX_STORED_MS, DRAFT_DAYS, readDraft, writeDraft, type SendResult } from "../lib/autosave";
import { tabTarget } from "../lib/lottery/endBoxes";
import { couldBeScan } from "../components/lottery/useScannerCapture";
import { correctionProblem, planCorrection } from "../lib/lottery/correctGame";
import { ApiError, worthRetrying } from "../lib/lottery/client";
import { sqlStatements } from "../lib/db/statements";
import { departmentFor } from "../lib/invoices/scan/departments";
import { EVERY_STORE, invoiceScanningOn } from "../lib/invoices/pilot";
import { assemble, buildResult, pictureKind, type ReadLine, type ScannedItem, type ScannedPage } from "../lib/invoices/scan/reader";
import { costEach, costMove, departmentCosts, learnedCase, openPriceUpdates, type ChangeRow, type KnownItem } from "../lib/invoices/receiving";
import { addPage, blocker, doubts, moveOn, proof, type Context as DraftContext, type Draft } from "../lib/invoices/draft";
import { checkDigit, checkDigitOk, expandUpcE, gtin, sameProduct } from "../lib/pricebook/upc";
import { assertSafeDatabase, databaseOf } from "../lib/db/guard";
import { EXPECTED_MIGRATIONS } from "../lib/db/expectedMigrations";
import * as bulk from "../lib/register/bulk";
import * as ring from "../lib/register/person";
import { REGISTER_FILLS_DAILY } from "../lib/register/dailyLink";
import * as ringSeal from "../lib/register/personSeal";
import { createHmac as ringHmac } from "node:crypto";
import * as recv from "../lib/invoices/receiving";
import * as draftOf from "../lib/invoices/draft";
import * as inv from "../lib/invoices/inventory";
import { LABEL_SIZES, MAX_COPIES, MAX_LABELS, MAX_LABEL_DAYS, addLabels, barRuns, barcodeBits, changedItems, checkDigitOk as upcCheckOk, copiesOf, labelCount, labelDaysOf, labelProblem, priceParts, printed, setCopies, type LabelItem, type LabelLine } from "../lib/register/labels";
import { MAX_STOCK_ITEMS, MAX_STOCK_QTY, OUT_REASONS, STOCK_HISTORY, countGap, daysLeft, entryText, isLow, lowAtOf, onHand, qtyOf, qtyText, reasonOf, sortStock, stockItemProblem, stockValue, stockValueText } from "../lib/register/stock";
import { formatRoute, isRouteDate, parseRoute } from "../lib/hashRoute";
import { CATALOG_GROUPS, DEPARTMENT_CATALOG, catalogByKey, catalogFor, catalogMinAge, catalogNames, classFromTaxed, groceryRateChoice, withGroceryRate } from "../lib/modules/departmentCatalog";
import { expenseProblem, settlementProblem } from "../lib/modules/settlement";
import { applyDeals, dealLabel, dealProblem, dealRunsOn, type Deal } from "../lib/register/deals";
import { TOP_ITEMS, addDay, acrossYears, compareReports, daysIn, pctChange, previousRange, rangeProblem, safeZone, shapeReport, yearBefore, type ReportInput } from "../lib/register/reportShape";
import { MAX_LEVELS, MAX_LEVEL_CENTS, MAX_LEVEL_ITEMS, atLevel, levelCents, levelCentsOf, levelItemProblem, levelNameOf, levelSavingCents, levelTakesManager, onLevel, type PriceLevel } from "../lib/register/levels";
import { MAX_TAG_CENTS, NO_TAGS, feeProblem, linkProblem, tagAlongCents, tagCentsOf, tagName, withTagAlongs, type TagCandidate, type TagItem, type TagLine, type TagLinks } from "../lib/register/tagalong";
import { LOAD_KINDS, MAX_CARD_CENTS, MAX_LOAD_CENTS, MIN_LOAD_CENTS, cardCode, cardTail, giftBalanceCents, giftCentsOf, giftHistory, loadProblem, redeemProblem, unloadProblem } from "../lib/register/giftcards";
import { MAX_ACCOUNT_CENTS, PAY_KINDS, accountName, availableCents, balanceCents, chargeProblem, limitCentsOf, paymentProblem, statement } from "../lib/register/accounts";
import { PIN_LOCK_MINUTES, PIN_TRIES, STALE_HOURS, actionsFor, breakMinutes, decimalHours, hoursText, isStale, normalizeEmployeePin, overlaps, punchProblem, stateOf, timesheet, workedMinutes, type Break, type Punch, type SheetEntry } from "../lib/register/timeclock";
import { CLERK_DISCOUNT_PCT, afterDealCents, lineDealCents, ageOn, bornOnOrBefore, cartTotals, changeCents, dueCents, expectedDrawerCents, fmt, lineCents, lineDiscountCents, needsManager, padCents, parseBirthDate, percentOff, quickCash, settle, spreadDiscount, taxWasWaived, taxedAs, tenderProblem, toCents, toDollars, waivesTax, type CartLine } from "../lib/register/cart";
import { APPLY_COMMAND, missingMigrations, readinessMessage } from "../lib/db/ready";
import { clerkMayEditTask, taskScope, threadScope } from "../lib/inbox/access";
import { decodeFile, safeDisposition, MAX_FILE_BYTES } from "../lib/inbox/files";
import { judge, stripPrefix, MAX_GAP_MS, MIN_SCAN_LENGTH } from "../components/lottery/useScannerCapture";
import { instantSalesTodayTotal, startFor, totalDollarsForBooks, vendingBooks } from "../lib/lottery/logic";
import { parseGameRows } from "../components/lottery/OfficePanels";
import { PA_GAMES, lookupPaGame } from "../lib/lottery/scan/paGames";
import { clampToToday, isFutureDate, isTooFarAhead, maxAcceptableDate } from "../lib/lottery/dates";
import { bookNumberForScan, parseTicketBarcode, resolveTicketScan } from "../lib/lottery/scan/parse";
import { SCAN_PROFILES, deriveProfile, effectiveProfile, learnLayout, looksLikeRetailBarcode, parseLayouts, profileForDigits, serializeLayouts } from "../lib/lottery/scan/profiles";
import { soldFor, dollarsFor, remainingValue, currentPosition, computeWeekTotals, money, lottoMoney, bySlot, readingHistory } from "../lib/lottery/logic";
import { bookLabel, booksMissingReading, counterBooks, freeBooks, freeSalesTodayTotal, matchesGameSearch, onlineNetForDate } from "../lib/lottery/logic";
import { displayTiles, displayPriceTiers, digitsOnly, fitColumns, rackSlots } from "../lib/lottery/logic";
import { PA_ARTWORK, paArtwork, paArtworkSource } from "../lib/lottery/scan/paArtwork";
import { returnedBooks, safeBooks } from "../lib/lottery/logic";
import { soldOutBy } from "../lib/lottery/logic";
import { isWholeBook, soldOutProblem, wholeBookProblem } from "../lib/lottery/logic";
import { CLOSE_STEPS, closeDayCheck, dayHasWork, dayView, stepIndex, stepsFor } from "../lib/lottery/closeDay";
import {
  lotteryMonthReport,
  lotteryMonths,
  datesInMonth,
  pctLabel,
  instantNetForDate,
} from "../lib/lottery/logic";
import { lotteryByDate, type RangeReport } from "../lib/modules/lotteryRange";
import { departmentChange, marginChanged, marginPercent, marginShare, taxBadge, type DepartmentDraft } from "../lib/modules/departmentSetup";
import {
  EXPENSE_CASH_FOR_ALL_FROM, cashExpenses, expenseCashFor, expenseCashFrom, expensePayoutLine, withExpenseCashFrom,
  PURCHASE_CASH_FOR_ALL_FROM, isSheetExtra, purchaseCashFor, purchaseCashFrom, purchasePayoutLine, withPurchaseCashFrom,
  billTotal, checkDrawer, coinTotal, daySheetTotals, fuelPricePerGallon, fuelSaleTotal, type SheetLine, resolveSheetLine, taxSetupFor, parseSheetExtras, withTaxFrom, departmentKey, ownTaxLine, TAX_FOR_ALL_FROM, lotteryCountedHere, withLotteryCounted,
  checkDrawerNow,
  isCheckDrawerField,
} from "../lib/modules/daySheet";
import { CODE_MAX, cleanDepartmentCode, compareDepartments, moveInOrder, orderDepartments, orderFromCodes } from "../lib/modules/departments";
import { actingStore } from "../lib/auth/acting";
import { DEFAULT_LAYOUT, isDefaultLayout, moveBlock, PANEL_IDS, parseLayout, serializeLayout, setWide } from "../lib/modules/layout";
import { formatsFor, MIN_GUESS_DIGITS, newGateState, offerFrame, pickCamera, pickNativeFormats, REPEAT_MS, scanSupport, SCAN_ANGLES } from "../lib/lottery/scan/camera";
import { nextFreeSlot } from "../lib/lottery/logic";
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from "@zxing/library";
import { isImportedDay, moneyFromInput, startsPriceBand } from "../lib/lottery/logic";
import { goneBooks, goneMark, goneOnDate } from "../lib/lottery/logic";
import { normalizePin, pinIsTooObvious, PIN_MAX, PIN_MIN } from "../lib/auth/managerPin";
import { importNumber, matchColumns, normalizeImportDate, normalizeStatus, parseDelimited, planImport } from "../lib/lottery/importBooks";
import { packNumberOf, planPaste, readCopiedList } from "../lib/lottery/importBooks";
import { gradeDay, type TankDay } from "../lib/modules/fuel";
import { bookDays, bookRows, daysBetween, fuelBook, gradeNow, marginOf, monthDays, monthName, monthStep } from "../lib/modules/fuelBook";
import { BOOT_LOOK, LOOKS, LOOK_KEY, attrOf, lookOf } from "../lib/appearance";
import { CHARGE_CODE, QUESTIONS, deleteProblem, isCharge, itemProblem, marginText, priceMove, type BookQuestion } from "../lib/pricebook/book";
import { bookFigures as bookTiles } from "../lib/invoices/inventory";
import { blankReading, boxOr, boxesOf, dayVariance, gallonsIn, gradesOnHand, readingEnd, readingNow, readingSaid, standingTank, tankFacts, uncounted } from "../lib/modules/fuel";
import { LOW_DAYS, PACE_DAYS, PACE_LOOK_BACK, dayShift, daysLeft as fuelDaysLeft, daysLeftText, drawnByTankGrade, factsSince, roomIn, sellingPace, unsold } from "../lib/modules/fuel";
import { costPerGallonDelivered, deliveryTotals, FUEL_GRADES, gradeName, lastCostPerGallon, lineFigures,
  MID_PREMIUM_SHARE, midBlendPercents, midCostPerGallon, midDraw, midPremiumShare, paymentGap, TANK_GRADES } from "../lib/modules/fuel";
import { cashPaid, marginFromRetail, owing, paidTotal, purchaseTotals, retailFromCost, tenderOffer, tenderTyped } from "../lib/modules/purchase";
const round2 = (n: number) => Math.round(n * 100) / 100;
import { beginForDate, endForDate, inventoryStartDate, openingStockTodayCount, openingStockTodayValue,
  receivedTodayValue, receivedIntoStockTodayValue, partialReturnTodayValue, fullReturnTodayValue,
  reportAmountProblem, MAX_REPORT_AMOUNT } from "../lib/lottery/logic";
import type { LotteryBook, LotteryData } from "../lib/lottery/types";

let failures = 0;
let checks = 0;

function ok(name: string) {
  checks++;
  console.log(`  \x1b[32mPASS\x1b[0m ${name}`);
}
function fail(name: string, detail: string) {
  checks++;
  failures++;
  console.log(`  \x1b[31mFAIL\x1b[0m ${name}\n       ${detail}`);
}
function eq(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) ok(name);
  else fail(name, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function section(title: string) {
  console.log(`\n\x1b[1m${title}\x1b[0m`);
}

/* ---------------------------------------------------------
   1. POS adapters — known-answer tests
--------------------------------------------------------- */
section("POS adapters");

const NAXML = `<?xml version="1.0"?>
<NAXML-MovementReport xmlns="http://www.naxml.org/POSBO/Vocabulary/2003-10-16">
  <MovementHeader><BusinessDate>2026-09-06</BusinessDate></MovementHeader>
  <MerchandiseCodeMovement><MerchandiseCode>400</MerchandiseCode>
    <MerchandiseCodeDescription>Tobacco</MerchandiseCodeDescription>
    <SalesAmount>4062.71</SalesAmount></MerchandiseCodeMovement>
  <MerchandiseCodeMovement><MerchandiseCode>500</MerchandiseCode>
    <MerchandiseCodeDescription>Instant Scratch Off</MerchandiseCodeDescription>
    <SalesAmount>2772.00</SalesAmount></MerchandiseCodeMovement>
  <FuelProductMovement><FuelGradeDescription>Unleaded Regular</FuelGradeDescription>
    <FuelGradeVolume>1561.019</FuelGradeVolume><FuelGradeAmount>6201.86</FuelGradeAmount></FuelProductMovement>
  <TenderMovement><TenderCode>Cash</TenderCode><TenderAmount>6728.56</TenderAmount></TenderMovement>
  <SalesTotals><GrossSalesAmount>19019.16</GrossSalesAmount>
    <NetSalesAmount>18416.67</NetSalesAmount><TaxAmount>602.49</TaxAmount>
    <CustomerCount>949</CustomerCount></SalesTotals>
</NAXML-MovementReport>`;

{
  const r = ingest(NAXML);
  if (!r.ok || !r.report) fail("NAXML parses", r.error || "no report");
  else {
    eq("NAXML adapter chosen", r.adapterId, "naxml");
    eq("NAXML business date", r.report.businessDate, "2026-09-06");
    eq("NAXML net sales", r.report.netSales, 18416.67);
    eq("NAXML tax", r.report.taxTotal, 602.49);
    eq("NAXML customer count", r.report.customerCount, 949);
    eq("NAXML fuel canonicalized to REG", r.report.fuel[0]?.grade, "REG");
    eq("NAXML instant lottery picked up", r.report.lotteryInstantSales, 2772);
    eq("NAXML tender canonicalized", r.report.tenders[0]?.type, "cash");
  }
}

// The regression that matters most: a per-row export where a bare "Amount"
// column must NOT be mistaken for the day's net sales.
const CSV_PER_ROW = [
  "Business Date,Department,Quantity,Amount,Net Sales,Sales Tax,Customer Count",
  "2026-09-05,Tobacco,198,3890.10,14204.50,498.22,880",
  "2026-09-05,Beer,122,2410.00,,,",
  "2026-09-05,Soda,301,673.33,,,",
].join("\n");

{
  const r = ingest(CSV_PER_ROW);
  if (!r.ok || !r.report) fail("CSV parses", r.error || "no report");
  else {
    eq("CSV adapter chosen", r.adapterId, "generic-csv");
    eq("CSV uses the real total, not the row sum", r.report.netSales, 14204.5);
    eq("CSV does not multiply customer count", r.report.customerCount, 880);
    eq("CSV keeps department rows", r.report.departments.length, 3);
    eq("CSV tax read once", r.report.taxTotal, 498.22);
  }
}

// Same data, but the only money column is a bare "Amount" — here summing the
// rows IS correct, and the adapter has to tell the two layouts apart.
const CSV_ONLY_AMOUNT = [
  "Date,Department,Amount",
  "2026-09-05,Tobacco,100.00",
  "2026-09-05,Beer,50.00",
].join("\n");

{
  const r = ingest(CSV_ONLY_AMOUNT);
  if (!r.ok || !r.report) fail("CSV (amount-only) parses", r.error || "no report");
  else {
    eq("CSV sums rows when no total column exists", r.report.netSales, 150);
    // Regression: that single column has to serve as row detail too, or every
    // department silently vanishes from the day.
    eq("CSV still keeps rows when the only money column is the total", r.report.departments.length, 2);
  }
}

{
  const r = ingest(`{"report_date":"09/04/2026","totals":{"net_sales":11902.10,"tax":578.45},
    "categories":[{"name":"Tobacco","amount":3120.00}],
    "payments":[{"type":"VISA","amount":7692.10}]}`);
  if (!r.ok || !r.report) fail("JSON parses", r.error || "no report");
  else {
    eq("JSON adapter chosen", r.adapterId, "generic-json");
    eq("JSON US date normalized", r.report.businessDate, "2026-09-04");
    eq("JSON net sales", r.report.netSales, 11902.1);
    eq("JSON tender canonicalized", r.report.tenders[0]?.type, "credit");
  }
}

{
  const r = ingest("this is not a register report\njust words");
  if (r.ok) fail("garbage rejected", "adapter accepted non-report text");
  else ok("garbage rejected rather than guessed");
}

{
  const r = ingest("");
  if (r.ok) fail("empty rejected", "adapter accepted empty payload");
  else ok("empty payload rejected");
}

// Money-shape edge cases that show up in real exports.
{
  const r = ingest(["Date,Department,Amount", "2026-09-05,Refunds,\"(1,234.56)\""].join("\n"));
  if (!r.ok || !r.report) fail("parenthesized negative", r.error || "no report");
  else eq("accounting-style negative read as negative", r.report.departments[0]?.amount, -1234.56);
}

{
  // The shape that broke tax: a specific money header ("Net Sales") that is
  // ALSO the per-row detail column. Header wording said "day total", the data
  // said "detail". Getting this wrong dropped every department and computed
  // $0 of tax owed against real tax collected.
  const csv = [
    "Date,Department,Net Sales,Tax",
    "2026-09-05,Grocery,1000.00,40.00",
    "2026-09-05,Beer,2000.00,155.00",
    "2026-09-05,Lotto,500.00,0.00",
  ].join("\n");
  const r = ingest(csv);
  if (!r.ok || !r.report) throw new Error(`departments-sheet parse failed: ${r.error}`);
  eq("departments survive a specific money header", r.report.departments.length, 3);
  eq("day net sales still sums correctly", r.report.netSales, 3500);
  eq("tax total sums correctly", r.report.taxTotal, 195);
  eq("first department carries its own amount", r.report.departments[0].amount, 1000);
}

{
  // The inverse: one money figure repeated on every row IS the day total, and
  // must not be charged to each department.
  const csv = [
    "Date,Department,Net Sales",
    "2026-09-05,Grocery,3500.00",
    "2026-09-05,Beer,3500.00",
  ].join("\n");
  const r = ingest(csv);
  if (!r.ok || !r.report) throw new Error(`repeated-total parse failed: ${r.error}`);
  eq("a repeated day total is not summed", r.report.netSales, 3500);
  eq("a repeated day total is not split into departments", r.report.departments.length, 0);
}

/* ---------------------------------------------------------
   1b. Document analysis — the advice, not just the numbers
--------------------------------------------------------- */
section("Document analysis");

function line(over: Partial<InvoiceLineForAnalysis> = {}): InvoiceLineForAnalysis {
  return {
    upc: "U1",
    description: "Widget",
    quantity: 10,
    unitCost: 1.0,
    extended: 10,
    matched: true,
    previousCost: 1.0,
    retailPrice: 2.0,
    costChanged: false,
    ...over,
  };
}

function ctx(lines: InvoiceLineForAnalysis[], over: Partial<Parameters<typeof analyzeInvoice>[0]> = {}) {
  return {
    invoiceNo: "INV-1",
    invoiceDate: "2026-09-07",
    total: lines.reduce((s, l) => s + l.extended, 0),
    lines,
    priorInvoiceNumbers: [],
    priorInvoiceTotals: [],
    ...over,
  };
}

{
  // Cost 1.00 -> 1.40 at retail 2.00: margin falls 50% -> 30%.
  const f = analyzeInvoice(ctx([line({ unitCost: 1.4, previousCost: 1.0, costChanged: true, extended: 14 })]));
  const erosion = f.find((x) => x.title.includes("cost up"));
  if (!erosion) fail("margin erosion detected", "no finding produced");
  else {
    ok("margin erosion detected");
    // Restoring a 50% margin at a 1.40 cost needs 2.80; the 9-ending
    // convention rounds that to 2.89.
    if (erosion.action?.includes("2.89")) ok("suggests a price that restores the old margin");
    else fail("suggested price", `expected $2.89 in action, got: ${erosion.action}`);
  }
}

{
  const f = analyzeInvoice(ctx([line({ unitCost: 3.0, retailPrice: 2.0 })]));
  if (f.some((x) => x.title.includes("below cost") && x.severity === "critical")) {
    ok("selling below cost flagged critical");
  } else fail("below cost", "not flagged");
}

{
  const f = analyzeInvoice(ctx([line()], { invoiceNo: "DUP-9", priorInvoiceNumbers: ["DUP-9"] }));
  if (f.some((x) => x.title.includes("already imported") && x.severity === "critical")) {
    ok("duplicate invoice flagged critical");
  } else fail("duplicate invoice", "not flagged");
}

{
  // 10 x 1.00 should be 10.00, not 100.00 — a classic fat-fingered line.
  const f = analyzeInvoice(ctx([line({ extended: 100 })]));
  if (f.some((x) => x.title.includes("doesn't add up"))) ok("arithmetic mismatch on a line caught");
  else fail("line math", "not flagged");
}

{
  const f = analyzeInvoice(ctx([line({ matched: false, previousCost: null, retailPrice: null })]));
  if (f.some((x) => x.title.includes("price book"))) ok("unmatched items surfaced");
  else fail("unmatched items", "not flagged");
}

{
  // A clean invoice must stay quiet — a tool that always finds something
  // gets ignored.
  const f = analyzeInvoice(ctx([line()]));
  eq("a clean invoice produces no findings", f.length, 0);
}

{
  const f = analyzeInvoice(
    ctx([
      line({ unitCost: 5.0, retailPrice: 2.0 }),
      line({ upc: "U2", matched: false, previousCost: null, retailPrice: null }),
    ])
  );
  eq("findings are ordered most severe first", f[0].severity, "critical");
}

/* ---------------------------------------------------------
   1a2. Scanner capture — what separates a scan from typing
--------------------------------------------------------- */
section("Scanner capture");

// Mirrors judge() in components/lottery/useScannerCapture.
const SCAN_MAX_GAP = 40;
const SCAN_MIN_LEN = 8;
function judgeScan(buffer: string, avgGap: number) {
  if (buffer.length === 0) return { accepted: false, reason: "empty" };
  if (!/^[0-9]+$/.test(buffer)) return { accepted: false, reason: "non-digit" };
  if (buffer.length < SCAN_MIN_LEN) return { accepted: false, reason: "too short" };
  if (avgGap > SCAN_MAX_GAP) return { accepted: false, reason: "too slow" };
  return { accepted: true, reason: null as string | null };
}

{
  // A real scan: 12 digits, a few ms apart.
  const r = judgeScan("012345678901", 3);
  if (r.accepted) ok("a fast 12-digit read is a scan");
  else fail("scan accepted", r.reason || "");
}

{
  // A person typing the same digits. Must never be mistaken for a scan, or
  // hand-entered corrections would fire ticket lookups.
  const r = judgeScan("012345678901", 110);
  eq("human typing speed is rejected", r.reason, "too slow");
}

{
  // A scanner with "transmit AIM ID" on sends a symbology letter first.
  const r = judgeScan("]I0012345678901", 3);
  eq("a prefixed read is rejected rather than mis-parsed", r.reason, "non-digit");
}

{
  const r = judgeScan("01234", 3);
  eq("a partial read is rejected", r.reason, "too short");
}

{
  // Exactly at the thresholds — boundaries must be inclusive, or a scanner
  // sitting right on 40ms would work intermittently, which is worse than
  // failing outright.
  if (judgeScan("01234567", 40).accepted) ok("a read exactly at the limits is accepted");
  else fail("boundary", "8 digits at 40ms should pass");
  if (!judgeScan("0123456", 3).accepted) ok("one digit under the minimum is rejected");
  else fail("boundary", "7 digits should fail");
}

{
  // Digit-count mismatch is a ticket-format problem, not a hardware one, and
  // parseTicketBarcode must refuse rather than guess a split.
  eq("a 12-digit FL ticket parses", parseTicketBarcode("012345678901", "FL")?.gameNumber, "012");
  // A short tail is a validation suffix — Pennsylvania demonstrably carries
  // two — so it's read, not refused, and the identifier still comes off the
  // front unchanged.
  const withTail = parseTicketBarcode("01234567890123", "FL");
  eq("a 2-digit tail is treated as a suffix", withTail?.gameNumber, "012");
  eq("and doesn't leak into the ticket number", withTail?.ticketNumber, 901);
  // A long tail is a different barcode entirely, and is still refused rather
  // than sliced at an invented boundary.
  eq("a long tail is refused", parseTicketBarcode("012345678901234567", "FL"), null);
  eq("a 12-digit read is not forced into the PA layout", parseTicketBarcode("012345678901", "PA"), null);
}

{
  const p = parseTicketBarcode("012345678901", "FL");
  eq("game/pack/ticket split", `${p?.gameNumber}-${p?.packNumber}-${p?.ticketNumber}`, "012-345678-901");
}

{
  // The scenario that would have broken today's test: an uncalibrated state
  // where the digit layout doesn't fit, but the book is already on file.
  const books = [{ bookNumber: "B1", gameNumber: "1234", packNumber: "567890" }];

  // 16 digits — matches no profile at all. The pack is still in there.
  const r = resolveTicketScan("1234567890" + "042" + "999", "GA", books);
  eq("an off-layout scan still finds the book", r?.bookNumber, "B1");
  eq("game comes from the matched book", r?.gameNumber, "1234");
  eq("pack comes from the matched book", r?.packNumber, "567890");
  eq("resolution method is reported", r?.via, "book-match");
}

{
  // A clean profile parse that also hits a real book is the strongest signal.
  const books = [{ bookNumber: "B2", gameNumber: "012", packNumber: "345678" }];
  const r = resolveTicketScan("012345678901", "FL", books);
  eq("a profile parse that identifies a book wins", r?.via, "profile");
  eq("ticket number from the profile split", r?.ticketNumber, 901);
  eq("book identified", r?.bookNumber, "B2");
}

{
  // A book that has never been scanned has no pack on file, so there's
  // nothing to match against — the profile has to carry it. This is the
  // adoption path and it must keep working.
  const r = resolveTicketScan("012345678901", "FL", []);
  eq("an unknown book still parses by profile", r?.via, "profile");
  eq("no book claimed when none matches", r?.bookNumber, null);
}

{
  // Longest match wins: a pack that merely appears inside another book's
  // longer game+pack key must not steal the scan.
  const books = [
    { bookNumber: "SHORT", gameNumber: "99", packNumber: "5678" },
    { bookNumber: "LONG", gameNumber: "1234", packNumber: "567890" },
  ];
  const r = resolveTicketScan("1234567890042", "GA", books);
  eq("the more specific book match wins", r?.bookNumber, "LONG");
}

{
  // Garbage with no profile fit and no book match must refuse, not invent.
  eq("an unmatchable scan returns null", resolveTicketScan("42", "GA", []), null);
}

{
  // A real Pennsylvania ticket: Jurassic Park $10, printed "1747-0017880-059",
  // with "GAME 1747" on the back. This is the ground truth the PA profile is
  // built from, so it must keep parsing that exact ticket.
  const pa = parseTicketBarcode("17470017880059", "PA");
  eq("PA reads the game from a real ticket", pa?.gameNumber, "1747");
  eq("PA reads the pack from a real ticket", pa?.packNumber, "0017880");
  eq("PA reads the ticket-in-pack from a real ticket", pa?.ticketNumber, 59);
  eq("PA is confirmed against a real ticket", SCAN_PROFILES.PA.confirmed, true);
  eq("PA is 14 digits", SCAN_PROFILES.PA.totalDigits, 14);

  eq("New Jersey is a selectable lottery state", SCAN_PROFILES.NJ?.label, "New Jersey");
  // NJ is now confirmed too — see the "New Jersey barcodes" section for the
  // real ticket it was built from.
  eq("NJ is confirmed against a real ticket", SCAN_PROFILES.NJ.confirmed, true);
  eq("NJ is 14 printed digits", SCAN_PROFILES.NJ.totalDigits, 14);
  // Every state that still ships a guess must say so, or the UI can't warn.
  eq("GA is confirmed against a real ticket", SCAN_PROFILES.GA.confirmed, true);
  eq("GA is 14 printed digits", SCAN_PROFILES.GA.totalDigits, 14);
  // Every state that still ships a guess must say so, or the UI can't warn.
  for (const code of ["IL", "KY", "OTHER"] as const) {
    eq(`${code} ships unconfirmed pending calibration`, SCAN_PROFILES[code].confirmed, false);
  }
  const totals = Object.values(SCAN_PROFILES).every(
    (p) => p.gameDigits + p.packDigits + p.ticketDigits === p.totalDigits
  );
  if (totals) ok("every built-in layout's parts sum to its total");
  else fail("profile arithmetic", "a built-in split doesn't add up");
}

{
  // Calibration: a real NJ ticket printed 4+7+3 = 14 digits.
  const derived = deriveProfile("12345678901234", "1234", "5678901", "234");
  eq("layout derived from a real ticket", derived?.scanTotalDigits, 14);
  eq("game width learned", derived?.scanGameDigits, 4);
  eq("pack width learned", derived?.scanPackDigits, 7);
  eq("ticket width learned", derived?.scanTicketDigits, 3);

  // And it must then drive parsing, overriding the state default.
  const prof = effectiveProfile("NJ", derived);
  eq("calibrated layout replaces the state default", prof.totalDigits, 14);
  eq("a calibrated layout counts as confirmed", prof.confirmed, true);
  const p = parseTicketBarcode("12345678901234", "NJ", derived);
  eq("calibrated parse yields the printed game", p?.gameNumber, "1234");
  eq("calibrated parse yields the printed pack", p?.packNumber, "5678901");
  eq("calibrated parse yields the printed ticket", p?.ticketNumber, 234);
}

{
  // Numbers that don't reconstruct the barcode must be refused, not stored —
  // a bad calibration would silently mis-slice every future scan.
  eq("mistyped calibration refused", deriveProfile("12345678901234", "1234", "5678901", "999"), null);
  // Refused for implausibly narrow fields now, not for the leftover length —
  // New Jersey's real tickets leave ten digits over, so length alone can no
  // longer tell a partial entry from a long validation suffix.
  eq("short calibration refused", deriveProfile("12345678901234", "12", "345", "678"), null);
  eq("a 2-digit game is refused", deriveProfile("019900923440011396954702", "01", "990092", "344"), null);
  eq("a 1-digit ticket is refused", deriveProfile("01990092344001139695470", "01990", "092344", "0"), null);
  eq("empty fields refused", deriveProfile("12345678901234", "1234", "", "234"), null);
}

{
  // A stored calibration whose parts stop adding up must not be trusted.
  // Parts that read past the end of the scan: 4+7+9 is twenty digits out of
  // fourteen. NJ's own default (14 printed digits) is what it must fall back
  // to.
  const bad = { scanTotalDigits: 14, scanGameDigits: 4, scanPackDigits: 7, scanTicketDigits: 9 };
  eq("an inconsistent stored layout falls back to the default", effectiveProfile("NJ", bad).totalDigits, 14);
  eq("no calibration falls back to the default", effectiveProfile("NJ", null).totalDigits, 14);
  // Parts that fall SHORT of the scan are a suffix, not a fault, and must be
  // honoured — this is what a calibration taken from a real NJ ticket looks
  // like, and rejecting it was the bug.
  const nj = { scanTotalDigits: 24, scanGameDigits: 5, scanPackDigits: 6, scanTicketDigits: 3 };
  eq("a calibration with a long suffix is kept", effectiveProfile("NJ", nj).gameDigits, 5);
  eq("and records the suffix width", effectiveProfile("NJ", nj).suffixDigits, 10);
}

{
  // Login lowercases the submitted email before looking it up, so any account
  // stored with capitals is unreachable — every attempt reads as a wrong
  // password with no hint that the row exists. Seeded logins must match.
  const loginSrc = readFileSync("app/api/auth/login/route.ts", "utf8");
  const normalises = /body\.email\.trim\(\)\.toLowerCase\(\)/.test(loginSrc);
  if (normalises) ok("login normalises the email before lookup");
  else fail("login normalisation", "login no longer lowercases; seeded accounts may not match");

  const seedSrc = readFileSync("scripts/seed-onestop.ts", "utf8");
  // The password slot is no longer a literal — it reads from the environment
  // — so match whatever sits in the middle rather than only a quoted string.
  const seeded = [...seedSrc.matchAll(/\["([A-Za-z0-9._@-]+)",\s*[^,]+,\s*"(?:OWNER|CLERK)"\]/g)].map((m) => m[1]);
  const capitalised = seeded.filter((e) => e !== e.toLowerCase());
  if (seeded.length === 0) fail("seed accounts", "couldn't find any seeded logins to check");
  else if (capitalised.length === 0) ok(`all ${seeded.length} seeded logins are stored lowercase`);
  else fail("seed accounts", `unreachable (stored with capitals): ${capitalised.join(", ")}`);

  // No script may carry a working password in source. These were literals
  // until the repository was about to be pushed, which is the moment a
  // laptop-only convenience becomes a handed-over key to a real store's
  // books. A private repository is not a secret store.
  for (const file of ["scripts/seed-onestop.ts", "scripts/create-admin.ts"]) {
    const src = readFileSync(file, "utf8");
    const literal = /(?:password|passwordHash)\s*[:=]\s*"[^"]{6,}"/i.test(src);
    if (literal) fail(`${file} has a password in source`, "read it from the environment instead");
    else ok(`${file} takes its password from the environment`);
  }
}

/* ---------------------------------------------------------
   1a2. Roles — the guard that was never actually checked
--------------------------------------------------------- */
section("Role enforcement");

{
  // A clerk runs the lottery and sees nothing about money the store makes.
  const denied = [
    ["/api/reports/summary", "GET"],
    ["/api/tax/summary", "GET"],
    ["/api/tax/settings", "GET"],
    ["/api/pricebook/items", "GET"],
    ["/api/invoices", "GET"],
    ["/api/jobber/efts", "GET"],
    ["/api/bank/transactions", "GET"],
    ["/api/daily/purchases", "GET"],
    ["/api/daily/expenses", "GET"],
    ["/api/setup/vendors", "GET"],
    ["/api/shifts", "GET"],
    ["/api/pos/days", "GET"],
    ["/api/documents", "GET"],
    ["/api/scan-data", "GET"],
  ] as const;
  const leaked = denied.filter(([path, method]) => canAccess("CLERK", path, method));
  if (leaked.length === 0) ok("a clerk is refused every money-bearing endpoint");
  else fail("clerk lockdown", `reachable: ${leaked.map((l) => l[0]).join(", ")}`);

  // An owner is refused nothing.
  const ownerBlocked = denied.filter(([path, method]) => !canAccess("OWNER", path, method));
  if (ownerBlocked.length === 0) ok("an owner still reaches everything");
  else fail("owner access", `blocked: ${ownerBlocked.map((l) => l[0]).join(", ")}`);
}

{
  // The lottery is the clerk's job — reading, writing, and its own reports.
  const allowed = [
    ["/api/lottery/bootstrap", "GET"],
    ["/api/lottery/readings", "POST"],
    ["/api/lottery/books", "POST"],
    ["/api/lottery/books/BB-001", "PATCH"],
    ["/api/lottery/report", "GET"],
    ["/api/lottery/settlements", "GET"],
    ["/api/account/password", "POST"],
    ["/api/auth/logout", "POST"],
  ] as const;
  const blocked = allowed.filter(([path, method]) => !canAccess("CLERK", path, method));
  if (blocked.length === 0) ok("a clerk can run the whole lottery");
  else fail("clerk lottery access", `blocked: ${blocked.map((b) => b[0]).join(", ")}`);
}

{
  // Store-wide configuration stays with the owner even inside the lottery.
  if (!canAccess("CLERK", "/api/lottery/store", "PATCH")) ok("a clerk can't rewrite store settings");
  else fail("clerk config", "lottery/store is writable by a clerk");
  // Deliberately allowed: the clerk is the one holding the ticket, and the
  // server refuses any split that doesn't reconstruct the scanned barcode, so
  // this can't be set to an arbitrary value.
  if (canAccess("CLERK", "/api/lottery/scan-profile", "POST")) ok("a clerk can teach a barcode layout from a real ticket");
  else fail("clerk calibration", "a clerk can't calibrate, so a new ticket format blocks the whole shift");

  // They may READ store identity (the scan parser needs the lottery state)
  // but not change it.
  if (canAccess("CLERK", "/api/store", "GET")) ok("a clerk can read store identity");
  else fail("clerk store read", "blocked");
  if (!canAccess("CLERK", "/api/store", "PATCH")) ok("a clerk can't write store identity");
  else fail("clerk store write", "allowed");
}

{
  eq("a clerk sees the lottery module", canSeeModule("CLERK", "lottery"), true);
  eq("a clerk sees their own account", canSeeModule("CLERK", "account"), true);
  const hidden = ["report", "monthly", "tax", "pricebook", "invoices", "jobber", "bank", "pos", "setup", "shifts", "fuel"];
  const visible = hidden.filter((m) => canSeeModule("CLERK", m));
  if (visible.length === 0) ok("every other module is locked for a clerk");
  else fail("clerk modules", `visible: ${visible.join(", ")}`);
}

{
  // Unknown paths must default to denied, not allowed. A route added later
  // shouldn't become clerk-readable just because nobody updated the policy.
  if (!canAccess("CLERK", "/api/some/future/route", "GET")) ok("unknown routes default to denied for a clerk");
  else fail("policy default", "an unlisted route was allowed");
}

{
  // The day's instant sales must include vending, not just the counter — they
  // are two tabs of one job now, and a total that quietly dropped the machine
  // would understate the day.
  const bk = (pack: string, status: string, end: number | null) =>
    ({ bookNumber: pack, gameNumber: "1801", packNumber: pack, gameName: "Wizard", price: 1,
       ticketCount: 100, totalValue: 100, status, vendingMachine: status === "vending" ? 1 : null,
       dateReceived: "2026-09-08", dateActivated: "2026-09-08", dateSoldOut: null, dateReturned: null,
       activationStart: 0, returnValue: null, returnType: null, settled: false, dateSettled: null,
       flagged: false, lastReconciledDate: null, readings: end === null ? {} : { "2026-09-08": end },
       id: pack }) as never;

  const data = { books: [bk("0010769", "counter", 42), bk("0022331", "vending", 18), bk("0033442", "safe", null)] } as never;
  eq("instant sales add counter and vending together", instantSalesTodayTotal(data, "2026-09-08"), 60);

  // This check used to assert the opposite, and in doing so it pinned a bug.
  //
  // It built a safe book WITH a reading of 30 and required the total to be
  // zero. But a reading is the record that those tickets sold; a book that
  // truly hasn't sold anything has no reading at all, which the case above
  // already covers with `bk("0033442", "safe", null)`.
  //
  // What the old assertion actually encoded was that "Move to Safe" erases a
  // book's sales from every day it had already sold on — so a closed Tuesday
  // changed on Friday when somebody tidied the counter, and this module
  // disagreed with the P&L about the same month.
  const sellThenShelve = { books: [bk("0033442", "safe", 30)] } as never;
  eq("a book's past sales survive being moved to the safe", instantSalesTodayTotal(sellThenShelve, "2026-09-08"), 30);
  const neverSold = { books: [bk("0044553", "safe", null)] } as never;
  eq("while a book that never sold still contributes nothing", instantSalesTodayTotal(neverSold, "2026-09-08"), 0);
}

{
  // Receiving a book straight to its destination must be ONE request. It was
  // two — create, then activate — which the clerk experiences as one action
  // and which measured 2,687ms against 733ms on the same connection.
  const src = readFileSync("app/api/lottery/books/route.ts", "utf8");
  if (/activateTo/.test(src) && /status:\s*activateTo === "counter"/.test(src)) {
    ok("receiving a book can activate it in the same request");
  } else fail("single-call receive", "books route no longer accepts a destination");

  const modal = readFileSync("components/lottery/NewBookFromScan.tsx", "utf8");
  if (/activateTo:\s*target === "safe" \? null : target/.test(modal)) {
    ok("the scan popup uses the single call");
  } else fail("scan popup", "still making two round trips to add a book");
  if (!/actions\.activateBook\(/.test(modal)) ok("and no longer follows up with a separate activate");
  else fail("scan popup", "a second activate call is still there");

  // Tapping a destination has to be the whole interaction when nothing is
  // missing — the confirm button was a second tap that only restated it.
  if (/function chooseDestination/.test(modal) && /if \(canSaveWith\(d\)\) void save\(d\)/.test(modal)) {
    ok("choosing a destination saves outright when the game is known");
  } else fail("one-tap add", "the destination buttons no longer save directly");
}

/* ---------------------------------------------------------
   1a19. Identifying a game from its number
--------------------------------------------------------- */
section("Game identification");

{
  // Every one of these was verified twice over: against the store's own
  // hand-typed entries and, for two of them, against a photograph of the
  // ticket. If the list ever drifts, these are the ones that would show it.
  const verified: [string, string, number][] = [
    ["1801", "THE WIZARD OF OZ GLINDA THE GOOD WITCH", 1], // photographed ticket
    ["1747", "JURASSIC PARK", 10],                          // photographed ticket
    ["1796", "Ca$h Money", 50],                             // store entered $50
    ["1734", "3s a Charm", 30],                             // store entered $30
    ["1682", "$160 Million Cash Blowout", 30],              // store entered $30
    ["1723", "The Hunt for $3,000,000", 30],                // store entered $30
  ];
  for (const [num, name, price] of verified) {
    const hit = lookupPaGame("PA", num);
    eq(`game ${num} resolves to its published name`, hit?.gameName, name);
    eq(`game ${num} resolves to its published price`, hit?.price, price);
  }
}

{
  eq("the catalog covers the active game list", Object.keys(PA_GAMES).length >= 60, true);

  // Every price must be a real ticket denomination. A stray 0 would make a
  // game's sales vanish; a stray 500 would invent thousands of dollars.
  const denominations = new Set([1, 2, 3, 5, 10, 20, 30, 50]);
  const oddPrices = Object.entries(PA_GAMES).filter(([, [, p]]) => !denominations.has(p));
  if (oddPrices.length === 0) ok("every price is a real ticket denomination");
  else fail("catalog prices", `unexpected: ${oddPrices.map(([n, [, p]]) => `${n}=$${p}`).join(", ")}`);

  const unnamed = Object.entries(PA_GAMES).filter(([, [n]]) => !n.trim());
  eq("no game is missing a name", unnamed.length, 0);

  const badNumbers = Object.keys(PA_GAMES).filter((n) => !/^\d{3,4}$/.test(n));
  eq("every key is a plausible game number", badNumbers.length, 0);
}

{
  // The list is Pennsylvania's. Applying it in another state would put a PA
  // game's name and price on a completely different ticket.
  eq("the list doesn't leak into other states", lookupPaGame("NJ", "1801"), null);
  eq("nor into Florida", lookupPaGame("FL", "1801"), null);
  eq("an unknown game number returns nothing", lookupPaGame("PA", "9999"), null);
}

{
  // The suggestion must never outrank what the store itself recorded.
  const modal = readFileSync("components/lottery/NewBookFromScan.tsx", "utf8");
  // The list is only ever consulted for a game the store has no record of.
  if (/!known && gameNo \? lookupPaGame/.test(modal)) ok("the store's own catalog takes precedence over the list");
  else fail("precedence", "the published list may be overriding the store's own game data");
  // And where both could apply, the store's entry is the one that fills in.
  if (/const fill = known \?\? suggested;/.test(modal)) ok("and a known game's name is used first");
  else fail("precedence", "name resolution order changed");
}

/* ---------------------------------------------------------
   1a20. The game catalog/* ---------------------------------------------------------
   1a20. The game catalog — what removes the typing
--------------------------------------------------------- */
section("Game catalog import");

{
  const { rows, bad } = parseGameRows(
    [
      "1801, The Wizard of Oz, 1, 300",
      "1747\tJurassic Park\t10\t50",       // tabs, as a spreadsheet pastes
      "  1234 , Cash Blast , $5 , 100  ",     // spacing and a dollar sign
      "",                                      // blank lines are skipped
      "not a game row",                        // and junk is reported
    ].join("\n")
  );

  eq("three good rows parsed", rows.length, 3);
  eq("one bad row reported", bad.length, 1);
  eq("comma-separated row", `${rows[0].gameNumber}/${rows[0].gameName}/${rows[0].price}/${rows[0].ticketCount}`, "1801/The Wizard of Oz/1/300");
  eq("tab-separated row", `${rows[1].gameNumber}/${rows[1].gameName}/${rows[1].price}`, "1747/Jurassic Park/10");
  eq("a dollar sign doesn't break the price", rows[2].price, 5);
  eq("surrounding spaces are trimmed", rows[2].gameName, "Cash Blast");
}

{
  // A game name containing a comma must survive — plenty do.
  const { rows } = parseGameRows("1900, Win Big, Win Often, 20, 40");
  eq("a comma inside the name is kept", rows[0]?.gameName, "Win Big, Win Often");
  eq("and the price still reads correctly", rows[0]?.price, 20);
  eq("and the book size still reads correctly", rows[0]?.ticketCount, 40);
}

{
  // Zero price or zero book size would silently zero that game's sales
  // forever, so those lines are refused rather than saved.
  const { rows, bad } = parseGameRows(["1801, Free Game, 0, 300", "1802, No Tickets, 5, 0"].join("\n"));
  eq("a zero price is refused", rows.length, 0);
  eq("both bad lines are reported", bad.length, 2);
}

{
  // The same game twice in one paste keeps the last, not both.
  const { rows } = parseGameRows(["1801, Old Name, 1, 300", "1801, New Name, 1, 200"].join("\n"));
  eq("a repeated game number collapses to one", rows.length, 1);
  eq("and the later line wins", `${rows[0].gameName}/${rows[0].ticketCount}`, "New Name/200");
}

/* ---------------------------------------------------------
   1a21. Barcodes carry more than the printed number/* ---------------------------------------------------------
   1a21. Barcodes carry more than the printed number
--------------------------------------------------------- */
section("Barcode suffix");

{
  // From the store, on a real Wizard of Oz $1 ticket:
  //   printed  1801-0010769-080   (14 digits)
  //   scanned  1801001076908053   (16 digits)
  // The extra "53" is a validation suffix the lottery encodes but never
  // prints. Requiring an exact length refused every genuine PA scan.
  const scanned = "1801001076908053";
  const printed = "18010010769080";

  const p = parseTicketBarcode(scanned, "PA");
  eq("a 16-digit barcode of a 14-digit ticket still parses", p !== null, true);
  eq("game comes off the front", p?.gameNumber, "1801");
  eq("pack is the middle seven", p?.packNumber, "0010769");
  // The bug that made this unusable even once the length check passed: slicing
  // to the end swept the suffix in, so ticket 080 read as 08053 — past the end
  // of any book, and rejected as an impossible reading.
  eq("the ticket number stops at three digits", p?.ticketNumber, 80);

  // The printed form must still parse identically.
  const q = parseTicketBarcode(printed, "PA");
  eq("the printed 14-digit form agrees", q?.ticketNumber, 80);
  eq("and identifies the same pack", q?.packNumber, "0010769");

  // The earlier Jurassic Park ticket, both ways.
  eq("Jurassic Park printed form", parseTicketBarcode("17470017880059", "PA")?.ticketNumber, 59);
  eq("Jurassic Park with a suffix", parseTicketBarcode("1747001788005912", "PA")?.ticketNumber, 59);
}

{
  // A scan SHORTER than the layout is still refused — that's a misread, not a
  // suffix, and guessing at it would file against the wrong pack.
  eq("a short scan is refused", parseTicketBarcode("180100107", "PA"), null);
}

{
  // Calibration has to tolerate the suffix too, or teaching a layout from a
  // real ticket is impossible.
  const derived = deriveProfile("1801001076908053", "1801", "0010769", "080");
  eq("a layout can be derived despite the suffix", derived?.scanGameDigits, 4);
  eq("pack width learned through the suffix", derived?.scanPackDigits, 7);
  eq("ticket width learned through the suffix", derived?.scanTicketDigits, 3);

  // But numbers that aren't actually at the front are still refused.
  eq("a split that isn't a prefix is refused", deriveProfile("1801001076908053", "9999", "0010769", "080"), null);

  const map = learnLayout({}, "1801001076908053", "1801", "0010769", "080")!;
  const prof = profileForDigits("PA", 16, map);
  eq("the learned layout applies to 16-digit scans", `${prof?.gameDigits}/${prof?.packDigits}/${prof?.ticketDigits}`, "4/7/3");
  const scan = resolveTicketScan("1801009999901253", "PA", [], null, map);
  eq("a later scan of that shape reads its own ticket number", scan?.ticketNumber, 12);
  eq("and its own pack", scan?.packNumber, "0099999");
}

/* ---------------------------------------------------------
   1a20c. The customer-facing board
--------------------------------------------------------- */
section("Lottery display board");

{
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "B1", gameNumber: "1001", gameName: "Game One", price: 5, ticketCount: 50,
      totalValue: 250, status: "counter", vendingMachine: null, slot: null,
      dateReceived: "2026-05-01", dateActivated: "2026-05-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const data = {
    commissionRate: 0.05,
    books: [
      bk({ bookNumber: "B1", slot: 3, price: 5, readings: { "2026-05-02": 12 } }),
      bk({ bookNumber: "B2", slot: 1, price: 10, gameName: "Game Two", readings: { "2026-05-02": 4 } }),
      bk({ bookNumber: "B3", slot: null, price: 1, gameName: "No Bin" }),
      bk({ bookNumber: "B4", slot: 2, price: 20, gameName: "In Vending", status: "vending", vendingMachine: 1 }),
      bk({ bookNumber: "B5", slot: 9, price: 5, gameName: "All Gone", status: "sold", dateSoldOut: "2026-05-02", readings: { "2026-05-02": 50 } }),
      bk({ bookNumber: "B6", slot: 4, price: 2, gameName: "Free One", status: "free" }),
    ],
    reportsByDate: {}, settlements: [], settlementWeeks: {},
  } as unknown as LotteryData;

  const normal = displayTiles(data, { includeVending: false, hideSoldOut: true }, "2026-05-02");

  // Bin order is the point: a customer is looking for the number the clerk
  // asked them for, not the order the books were entered.
  eq("tiles come back in bin order", normal.map((t) => t.bin).join(","), "1,3,4,");
  eq("a book with no bin still appears, at the end", normal[normal.length - 1]?.bookNumber, "B3");

  // Vending is off by default — a customer cannot take those off the rack.
  eq("vending books are left off by default", normal.some((t) => t.bookNumber === "B4"), false);
  const withVending = displayTiles(data, { includeVending: true, hideSoldOut: true }, "2026-05-02");
  eq("and included when asked for", withVending.some((t) => t.bookNumber === "B4"), true);

  // A sold-out game left on screen tells customers to ask for what isn't there.
  eq("sold-out games are hidden by default", normal.some((t) => t.bookNumber === "B5"), false);
  const withSold = displayTiles(data, { includeVending: false, hideSoldOut: false }, "2026-05-02");
  eq("and can be shown deliberately", withSold.some((t) => t.bookNumber === "B5"), true);

  // Free books are real stock a customer can walk out with, so they belong on
  // the board even though no cash is settled for them.
  eq("free books are on the board", normal.some((t) => t.bookNumber === "B6"), true);

  // The figures are read from the book, never stored a second time.
  const b1 = normal.find((t) => t.bookNumber === "B1")!;
  eq("End # is the book's own latest reading", b1.endNumber, 12);
  eq("remaining is what's left in the book", b1.remaining, 38);
  eq("price comes off the book", b1.price, 5);
  eq("a book with no reading yet starts at zero", normal.find((t) => t.bookNumber === "B3")?.endNumber, 0);

  // The price buttons along the top are whatever prices are actually up.
  eq("price tiers are the prices on the board", displayPriceTiers(normal).join(","), "1,2,5,10");
  eq("tiers are de-duplicated", displayPriceTiers(normal).length, 4);
}

{
  // The board panel reads its config through the shared CRUD factory, which
  // wraps payloads as { rows } and { row }. Reading them as bare arrays
  // compiles, type-checks and silently shows an empty board forever — this
  // pins the two together.
  const crud = readFileSync(join(findRoot(), "lib/modules/crud.ts"), "utf8");
  eq("the CRUD factory returns a rows envelope", /NextResponse\.json\(\{\s*rows\s*\}\)/.test(crud), true);
  eq("and a row envelope for writes", /NextResponse\.json\(\{\s*row\s*\}\)/.test(crud), true);

  const panel = readFileSync(join(findRoot(), "components/lottery/DisplayPanel.tsx"), "utf8");
  eq("the display panel unwraps rows", /\{\s*rows\s*\}\s*=|body\.rows/.test(panel), true);
  eq("the display panel unwraps row", /\{\s*row\s*\}\s*=/.test(panel), true);
}

/* ---------------------------------------------------------
   1a20a. The module list is grouped, not a wall
--------------------------------------------------------- */
section("Module grouping");

{
  const ids = new Set(MODULE_GROUPS.map((g) => g.id));
  eq("there are a handful of groups, not one per module", MODULE_GROUPS.length >= 3 && MODULE_GROUPS.length <= 6, true);
  eq("group ids are unique", ids.size, MODULE_GROUPS.length);

  // A module with no group, or a typo'd one, would simply vanish from the
  // sidebar — it renders by walking the groups, not the module list.
  for (const m of MODULES) {
    eq(`${m.label} belongs to a real group`, ids.has(m.group), true);
  }
  const placed = MODULE_GROUPS.flatMap((g) => MODULES.filter((m) => m.group === g.id));
  eq("every module appears exactly once when rendered by group", placed.length, MODULES.length);

  // An empty heading reads as something broken rather than something absent.
  for (const g of MODULE_GROUPS) {
    eq(`the "${g.label}" group has modules in it`, MODULES.some((m) => m.group === g.id), true);
  }

  // The horizontal bar renders MODULES flat, so the array itself has to be in
  // group order or the two layouts disagree about where things live.
  const seen: string[] = [];
  for (const m of MODULES) if (seen[seen.length - 1] !== m.group) seen.push(m.group);
  eq("MODULES is stored in group order", seen.length, MODULE_GROUPS.length);
  eq("and in the same order as the groups", seen.join(","), MODULE_GROUPS.map((g) => g.id).join(","));

  // A clerk sees a fraction of these. Whatever they see must still be
  // reachable — at least one group with something in it.
  const clerkGroups = MODULE_GROUPS.filter((g) => MODULES.some((m) => m.group === g.id && canSeeModule("CLERK", m.id)));
  eq("a clerk still sees at least one group", clerkGroups.length > 0, true);
  eq("and the modules a clerk can open are all grouped", MODULES.filter((m) => canSeeModule("CLERK", m.id)).every((m) => ids.has(m.group)), true);
}

/* ---------------------------------------------------------
   1a20a2. The dark theme, and the light one it must not disturb
--------------------------------------------------------- */
section("Dark theme");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  const rel = (hex: string) => {
    const h = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [rel(a), rel(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  // The light theme is what a real store is looking at today. Adding a dark
  // theme must not move a single light pixel, so its tokens are pinned by
  // value here — a change to any of them has to be deliberate enough to come
  // and edit this list.
  const lightRoot = css.slice(css.indexOf(":root{"), css.indexOf("}", css.indexOf(":root{")));
  const lightTokens: [string, string][] = [
    ["--paper", "#F4F6F9"], ["--paper-dim", "#E8EDF3"], ["--ink", "#16243A"],
    ["--ink-soft", "#5A6B82"], ["--green", "#16243A"], ["--gold", "#D9A441"],
    ["--gold-soft", "#FBF2DF"], ["--card", "#FFFFFF"], ["--line", "#DDE3EB"],
  ];
  for (const [t, v] of lightTokens) {
    eq(`light ${t} is still ${v}`, new RegExp(`${t}\\s*:\\s*${v}\\s*;`, "i").test(lightRoot), true);
  }

  /* --gold-soft and --gold-bg are identical in light, and the check that
     pinned them together was really guarding a split that had not changed
     anything yet. They are different ROLES — --gold-soft is text on the
     dark chrome rail, --gold-bg is a pale fill on a white card that dark
     type has to read on — and the night theme, where the accent is slate
     rather than ochre, is where they part company. So assert what each
     has to do rather than what colour it happens to be. */
  const token = (block: string, name: string) =>
    (block.match(new RegExp(`${name}\\s*:\\s*(#[0-9A-Fa-f]{6})`)) ?? [])[1] ?? "";
  {
    const soft = token(lightRoot, "--gold-soft");
    const chrome = token(lightRoot, "--green");
    const c = contrast(soft, chrome);
    eq(`--gold-soft reads on the chrome rail (${c.toFixed(1)}:1)`, c >= 4.5, true);

    const bg = token(lightRoot, "--gold-bg");
    const ink = token(lightRoot, "--ink-strong");
    const cb = contrast(bg, ink);
    eq(`--gold-bg carries dark type (${cb.toFixed(1)}:1)`, cb >= 4.5, true);
    // And it must still read as a FILL on a card, not vanish into it.
    eq("--gold-bg is distinguishable from the card", bg.toUpperCase() !== token(lightRoot, "--card").toUpperCase(), true);

    // The accent fill carries dark type on top of it — that is what makes
    // it usable as a button, and it is the pair that goes wrong first when
    // somebody picks a new accent by eye.
    const fill = token(lightRoot, "--gold");
    const cf = contrast(fill, chrome);
    eq(`the accent fill carries chrome-dark type (${cf.toFixed(1)}:1)`, cf >= 4.5, true);
  }

  /* Day is ochre, night is slate, and that is deliberate: ochre on a dark
     neutral ground reads as a warning rather than an accent. The two must
     actually differ, or one of them has been quietly reverted onto the
     other — which is the way this would most likely break. */
  {
    const darkBlock = css.slice(css.indexOf(':root[data-theme="dark"]'));
    const dayAccent = token(lightRoot, "--gold").toUpperCase();
    const nightAccent = token(darkBlock, "--gold").toUpperCase();
    eq("the day accent is the ochre", dayAccent, "#D9A441");
    eq("the night accent is not", nightAccent !== dayAccent, true);
    // And the night one still has to carry type, whatever it is.
    const nightChrome = token(darkBlock, "--green");
    const cn = contrast(nightAccent, nightChrome);
    eq(`the night accent carries chrome type (${cn.toFixed(1)}:1)`, cn >= 4.5, true);
  }

  // One selector carries the night theme, and there is deliberately no
  // prefers-color-scheme rule: a back office that changed appearance on its
  // own because the monitor rolled over at sunset would be worse than one
  // that never offered a dark theme at all.
  const darkStart = css.indexOf("   NIGHT THEME");
  eq("the night theme section exists", darkStart > 0, true);
  eq("nothing switches theme automatically", /@media[^{]*prefers-color-scheme/.test(css), false);
  // Native controls and scrollbars must follow the APP, not the OS, or a
  // light page ends up wearing dark scrollbars.
  eq("light declares its own colour scheme", /:root\{[\s\S]*?color-scheme:\s*light\s*;/.test(css), true);
  eq("night declares its own colour scheme", /data-theme="dark"\]\{\s*color-scheme:\s*dark\s*;/.test(css), true);
  const dark = css.slice(darkStart);
  const bodyOf = (sel: string) => {
    const at = dark.indexOf(sel + "{");
    if (at < 0) return null;
    let depth = 0, i = at + sel.length;
    for (; i < dark.length; i++) {
      if (dark[i] === "{") depth++;
      else if (dark[i] === "}") { depth--; if (depth === 0) break; }
    }
    return dark.slice(at + sel.length + 1, i).replace(/\s+/g, " ").trim();
  };
  const viaAttr = bodyOf(':root[data-theme="dark"]');
  eq("the night theme block exists", viaAttr !== null, true);

  // The dark palette has to read, and its surfaces have to stack in the
  // right order: in a dark theme elevation is a lighter surface, not a
  // heavier shadow, so the chrome sits under the ground and the ground under
  // the cards. Getting that backwards makes the whole app look flat.
  const darkTok = (name: string) => {
    const m = new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(viaAttr ?? "");
    return m ? m[1] : null;
  };
  const D = {
    paper: darkTok("--paper"), card: darkTok("--card"), green: darkTok("--green"),
    ink: darkTok("--ink"), inkSoft: darkTok("--ink-soft"), gold: darkTok("--gold"),
    goldSoft: darkTok("--gold-soft"),
  };
  for (const [k, v] of Object.entries(D)) eq(`dark ${k} is defined`, v !== null, true);

  if (D.ink && D.card && D.inkSoft && D.paper && D.gold && D.green && D.goldSoft) {
    eq(`dark body text clears 7:1 (${contrast(D.ink, D.card).toFixed(1)}:1)`, contrast(D.ink, D.card) >= 7, true);
    eq(`dark muted text clears 4.5:1 (${contrast(D.inkSoft, D.card).toFixed(1)}:1)`, contrast(D.inkSoft, D.card) >= 4.5, true);
    eq(`dark accent clears 3:1 on a card (${contrast(D.gold, D.card).toFixed(1)}:1)`, contrast(D.gold, D.card) >= 3, true);
    // --gold-soft is the cream TEXT on the navy chrome, which is dark in both
    // themes. Darkening it along with the other golds would put dark text on
    // a dark rail — the exact bug the --gold-bg split exists to prevent.
    eq(`chrome text still reads on the rail (${contrast(D.goldSoft, D.green).toFixed(1)}:1)`, contrast(D.goldSoft, D.green) >= 7, true);
    // The ordering rule this palette exists to satisfy. The first attempt
    // had it backwards: the ground and the chrome went near-black, so every
    // input and the totals band read as a hole punched through the card
    // they sat on. The page ground is the floor; nothing that sits ON a
    // card may be darker than the card.
    const sunken = darkTok("--sunken"), dim = darkTok("--paper-dim");
    eq("dark --sunken is defined", sunken !== null, true);
    eq("cards sit above the ground", rel(D.card) > rel(D.paper), true);
    eq("the chrome sits above the ground too", rel(D.green) > rel(D.paper), true);
    if (sunken) eq("an input is not darker than its card", rel(sunken) >= rel(D.card), true);
    if (dim) eq("a chip is not darker than its card", rel(dim) >= rel(D.card), true);
    if (sunken) eq(`text reads in an input (${contrast(D.ink, sunken).toFixed(1)}:1)`, contrast(D.ink, sunken) >= 7, true);
    if (dim) eq(`muted text reads on a chip (${contrast(D.inkSoft, dim).toFixed(1)}:1)`, contrast(D.inkSoft, dim) >= 4.5, true);
  }
}

/* ---------------------------------------------------------
   1a20a5. The two scripts that can weaken an account
--------------------------------------------------------- */
section("Account tooling");

{
  // Both of these do something the app itself refuses to do, which is the
  // point of them — and the reason each has to be asked for explicitly
  // rather than being the default behaviour of a script someone runs in a
  // hurry.
  const pw = readFileSync(join(findRoot(), "scripts/set-password.ts"), "utf8");
  eq("set-password still applies the app's own rule first", /passwordProblem\(/.test(pw), true);
  eq("and only skips it behind an explicit flag", /ALLOW_SHORT_PASSWORD/.test(pw), true);
  eq("a short password is refused without that flag", /throw new Error\(/.test(pw), true);

  const role = readFileSync(join(findRoot(), "scripts/set-role.ts"), "utf8");
  eq("set-role counts the owners left before demoting", /role: "OWNER", disabled: false, id: \{ not:/.test(role), true);
  eq("and only strands a store behind an explicit flag", /ALLOW_STORE_WITHOUT_OWNER/.test(role), true);
  // Stranding a store is recoverable only by running the script again, so
  // the refusal has to say how.
  eq("the refusal prints the command that undoes it", /ROLE=OWNER npx tsx scripts\/set-role\.ts/.test(role), true);
}

/* ---------------------------------------------------------
   1a20a6. The day sheet belongs to the store, not to one store
--------------------------------------------------------- */
section("Day sheet");

{
  // Comments stripped first. The names below appear in the prose explaining
  // why they must NOT be hard-coded, and a check that cannot tell an example
  // from an implementation would force the explanation out of the file — so
  // it reads what the code does, not what it says about itself.
  const decomment = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const api = decomment(readFileSync(join(findRoot(), "app/api/daysheet/route.ts"), "utf8"));
  const ui = decomment(readFileSync(join(findRoot(), "components/modules/DaySheet.tsx"), "utf8"));

  // The whole point of this screen is that its lines are rows. A name baked
  // into the markup fits exactly one store, and every store's close-out is
  // different — one lists Fountain/Coffee and Kratom, another Car Wash and
  // Propane, and the money lines are named after whichever loyalty scheme
  // and card processor that shop happens to use.
  //
  // These are real line names from the sheet this was modelled on. None of
  // them may appear anywhere in the code.
  for (const name of ["Kratom", "Alteia", "Alpvd", "Fountain/Coffee", "Cigarette Carton", "Pump Test"]) {
    eq(`no store-specific line called "${name}" in the API`, new RegExp(name, "i").test(api), false);
    eq(`nor in the sheet itself`, new RegExp(name, "i").test(ui), false);
  }

  // A store with no lines gets a starting set, and it has to be generic
  // enough to be wrong for nobody in particular.
  eq("a starting set exists", /DEFAULT_LINES/.test(api), true);
  eq("it covers all four sections",
     ["SALES", "MONEY_IN", "PAYOUT", "OTHER_INCOME"].every((s) => new RegExp(`section: "${s}"`).test(api)), true);

  // Naming is the feature. If the sheet cannot be renamed and extended it is
  // just somebody else's sheet with different numbers in it.
  // It is done in Setup, and only there: see "One place to change the sheet".
  const sheetSetup = decomment(readFileSync(join(findRoot(), "components/modules/DepartmentsPanel.tsx"), "utf8"));
  eq("lines can be added", /send\("\/api\/daysheet\/lines", json\("POST"/.test(sheetSetup), true);
  eq("lines can be renamed", /renameLine/.test(sheetSetup), true);
  eq("lines can be removed", /removeLine/.test(sheetSetup), true);
  // Removing hides rather than deletes: a line carries every amount ever
  // entered against it, so deleting one takes a slice out of every past day.
  eq("removing a line keeps its history", /active: false/.test(sheetSetup), true);

  /* -----------------------------------------------------
     One place to change the sheet.

     Daily had an "Edit departments" mode: rename, remove, drag, the tax
     and lottery switches, all one tap from the boxes a day is keyed into.
     Setup had a second list for the class, the number and the margin. So
     where a department was changed depended on which part of it, and the
     owner asked for it to be Setup and Setup alone.
  ----------------------------------------------------- */
  eq("Daily has no editing mode", /setEditing|editing\b/.test(ui), false);
  eq("it changes no line", /\/api\/daysheet\/lines/.test(ui), false);
  eq("and no department", /\/api\/daysheet\/departments/.test(ui), false);
  eq("nor any of the store's switches", /sheetExtras|\/api\/store/.test(ui), false);
  eq("it has no rename or remove to press", />\s*(Rename|Remove|\+ Add a line|Edit departments)\s*</.test(ui), false);
  eq("it says where the sheet is changed instead", /onSetup/.test(ui) && /Setup › Departments/.test(ui), true);
  {
    const shell = decomment(readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8"));
    const setupScreen = decomment(readFileSync(join(findRoot(), "components/modules/SetupModule.tsx"), "utf8"));
    eq("and that button lands on Departments, not on whatever Setup was last on",
       /setSetupStart\("departments"\)/.test(shell) && /useState\(\(\) => start \?\? routeParam\("tab"\) \?\? "store"\)/.test(setupScreen), true);
    eq("Setup's Departments is the one panel, not a second list beside it",
       /tab === "departments" && <DepartmentsPanel/.test(setupScreen) && !/endpoint="\/api\/setup\/departments"/.test(setupScreen), true);
  }
  {
    /* The departments part is the standard list, ticked — a typed name, a
       four-way tax class and up and down arrows were here and were asked
       out. Taxed or not, and Order as a position. */
    const cat = readFileSync(join(findRoot(), "components/modules/DepartmentCatalogPanel.tsx"), "utf8");
    const setupDepts = readFileSync(join(findRoot(), "app/api/setup/departments/route.ts"), "utf8");
    eq("Setup defines a department", ["No.", "Taxed", "Margin %", "Counted here", "Paidout", "Order"].every((w) => cat.includes(w)), true);
    eq("the screen that holds the switches draws that list", /<DepartmentCatalogPanel/.test(sheetSetup), true);
    /* On the chart is on the close-out: one list, not two that disagree. */
    eq("ticking one puts it on the close-out and unticking takes it off",
       /putOnSheet\(/.test(setupDepts) && /takeOffSheet\(/.test(setupDepts), true);
    eq("a store whose two lists had drifted is brought back to one, on a POST", /body\?\.sync === true/.test(setupDepts) && /sync: true/.test(cat), true);
  }
  eq("and holds the switches Daily used to", /withLotteryCounted\(extras, e\.target\.checked\)/.test(sheetSetup) && /withTaxFrom\(extras, day\)/.test(sheetSetup) && /withTaxFrom\(extras, null\)/.test(sheetSetup), true);
  eq("the safe and the coin tray among them", /"safe", "Safe"/.test(sheetSetup) && /"change", "Change"/.test(sheetSetup), true);
  /* Taking the old editor's styles out left one closing brace behind. Every
     check passed and every page of the app answered 500, because the whole
     stylesheet is one file and it no longer parsed. */
  {
    const sheetCss = readFileSync(join(findRoot(), "app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    let depth = 0, low = 0;
    for (const ch of sheetCss) {
      if (ch === "{") depth++;
      else if (ch === "}") low = Math.min(low, --depth);
    }
    eq("the stylesheet closes every block it opens", depth, 0);
    eq("and closes none it never opened", low, 0);
  }

  /* An edit sends what changed and nothing else. The close-out's route
     reads a name it is sent as a rename and a class as a re-tax of every
     day closed against the department. */
  {
    const was: DepartmentDraft = { code: "104", name: "Tobacco", taxClass: "STANDARD", margin: "30", counts: true, negative: false };
    eq("ticking one box sends one thing", departmentChange(was, { ...was, counts: false }), { countsToDay: false });
    eq("saving untouched sends nothing", departmentChange(was, { ...was }), {});
    eq("a space typed after the name is not a rename", departmentChange(was, { ...was, name: "Tobacco " }), {});
    eq("a new class is sent as one", departmentChange(was, { ...was, taxClass: "EXEMPT" }), { taxClass: "EXEMPT" });
    eq("everything at once is everything",
       departmentChange(was, { code: "105", name: "Cigars", taxClass: "FOOD", margin: "30", counts: false, negative: true }),
       { name: "Cigars", taxClass: "FOOD", code: "105", countsToDay: false, negative: true });
    eq("the margin is not the close-out's to carry", "margin" in departmentChange(was, { ...was, margin: "40" }), false);
    eq("so it is noticed on its own", marginChanged(was, { ...was, margin: "40" }), true);
    eq("and 30 retyped as 30.0 is no change", marginChanged(was, { ...was, margin: "30.0" }), false);

    /* Stored as a share of the selling price and typed as a percentage. A
       box that wanted 0.30 got 30 typed into it. */
    eq("a stored margin reads as a percentage", marginPercent(0.3), "30");
    eq("to the cent", marginPercent(0.2875), "28.75");
    eq("none reads as blank", [marginPercent(0), marginPercent(null), marginPercent(undefined)], ["", "", ""]);
    eq("a typed percentage is stored as a share", marginShare("30"), 0.3);
    eq("with or without the sign", marginShare(" 28.75% "), 0.2875);
    eq("blank is no margin", marginShare(""), 0);
    eq("a hundred is not a margin", marginShare("100"), null);
    eq("nor is a word", marginShare("lots"), null);
    eq("nor less than nothing", marginShare("-5"), null);
    eq("there and back is the same number", marginShare(marginPercent(0.3333)), 0.3333);

    eq("a taxed department says so", taxBadge("STANDARD").label, "Tax");
    eq("an exempt one says non-tax, as the register does", taxBadge("EXEMPT").label, "Non-tax");
    eq("food and fuel are their own", [taxBadge("FOOD").tone, taxBadge("FUEL").tone], ["food", "fuel"]);
    eq("a class nobody has heard of is read as taxed, not as free", taxBadge("???").tone, "tax");
  }

  // A GET must not change anything. The session cookie is SameSite=Lax,
  // which withholds itself from a cross-site POST but still travels on a
  // top-level GET navigation — so a GET that writes is a link somebody can
  // be walked into following. Seeding the starting set is a write, and it
  // lives on POST for exactly that reason.
  const getBody = api.slice(api.indexOf("export async function GET"), api.indexOf("export async function POST"));
  for (const write of ["create", "update", "upsert", "delete"]) {
    eq(`the GET handler does not ${write}`, new RegExp(`\\.${write}(Many)?\\(`).test(getBody), false);
  }
  eq("the starting set is laid down by POST", /body\?\.initialise === true/.test(api), true);
  eq("and only when the store has none", /existing > 0\) return;/.test(api), true);

  // Same guard as the lottery report. A scanner types into whatever box has
  // focus, and a barcode landing in a money field once put $458 trillion
  // into a store's opening figure.
  eq("the API bounds what can be stored", /MAX_AMOUNT/.test(api), true);
  eq("and refuses rather than clamping", /status: 400/.test(api), true);
  // A line id from another store must find nothing.
  eq("an amount is written against this store's own line", /storeId: session\.storeId/.test(api), true);
}

/* ---------------------------------------------------------
   1a20a4. The front door
--------------------------------------------------------- */
section("Sign-in demo");

{
  const src = readFileSync(join(findRoot(), "components/lottery/DemoClip.tsx"), "utf8");

  // The file the video is expected at, and the comment telling someone where
  // to put it, have to agree — a mismatch is silent, because a missing video
  // looks exactly like a video that has not been added yet.
  const used = /src="([^"]+\.mp4)"/.exec(src);
  eq("the panel points at a clip file", used !== null, true);
  eq("and the instructions name that same path", used ? src.includes(`public${used[1]}`) : false, true);

  /* The clip is a seven minute guide with a narrator, not a silent loop. It
     sits on the page every person signs in at, many of them on a phone at a
     counter, so it must cost them nothing and say nothing until asked. */
  const tag = /<video[\s\S]*?>/.exec(src)?.[0] ?? "";
  const still = /poster="([^"]+)"/.exec(tag);
  const inPublic = (f: string) => join(findRoot(), "public", f);
  eq("it is a video somebody can pause, seek and make full screen", /\bcontrols\b/.test(tag), true);
  eq("it never starts talking by itself", /autoPlay|\bloop\b/.test(tag), false);
  eq("and nobody downloads it who did not press play", /preload="none"/.test(tag), true);
  eq("it plays in place on a phone rather than taking the screen", /\bplaysInline\b/.test(tag), true);
  eq("until then it shows a still", still !== null, true);
  eq("the clip is in the build", used ? existsSync(inPublic(used[1])) : false, true);
  eq("and so is its still", still ? existsSync(inPublic(still[1])) : false, true);
  eq("the clip is small enough to start promptly on a phone", used && existsSync(inPublic(used[1])) ? statSync(inPublic(used[1])).size < 25 * 1024 * 1024 : false, true);
  eq("the still is one a sign-in page can afford", still && existsSync(inPublic(still[1])) ? statSync(inPublic(still[1])).size < 300 * 1024 : false, true);

  /* A guide is watched by somebody doing the thing it describes, who misses
     a step and wants the last sentence again. The browser's own bar has no
     button for that. */
  eq("a skip moves five seconds", SKIP_SECONDS, 5);
  eq("forward", seekTarget(60, 5, 443), 65);
  eq("and back", seekTarget(60, -5, 443), 55);
  eq("back from the first seconds stops at the start", seekTarget(3, -5, 443), 0);
  eq("forward from the last seconds stops at the end", seekTarget(441, 5, 443), 443);
  eq("a clip whose length is not known yet can still be stepped", seekTarget(10, 5, NaN), 15);
  const at = (over: Partial<ArrowContext> = {}): ArrowContext => ({ typing: false, inPlayer: false, playing: true, modified: false, ...over });
  eq("the right arrow goes forward while it plays", arrowSkip("ArrowRight", at()), 5);
  eq("the left arrow goes back", arrowSkip("ArrowLeft", at()), -5);
  eq("paused, the arrows still work with focus on the player", arrowSkip("ArrowLeft", at({ playing: false, inPlayer: true })), -5);
  eq("paused and somewhere else on the page, they are the page's", arrowSkip("ArrowRight", at({ playing: false })), 0);
  eq("an arrow in the username box moves the caret, never the clip", arrowSkip("ArrowLeft", at({ typing: true })), 0);
  eq("even with the clip playing beside it", arrowSkip("ArrowRight", at({ typing: true, inPlayer: true })), 0);
  eq("a browser shortcut on the arrows is left alone", arrowSkip("ArrowLeft", at({ modified: true })), 0);
  eq("other keys are not its business", arrowSkip("ArrowUp", at()), 0);
  eq("the player has a button back and a button forward", (src.match(/className="demo-skip /g) ?? []).length, 2);
  eq("which move by the same amount as the keys", /skip\(-SKIP_SECONDS\)/.test(src) && /skip\(SKIP_SECONDS\)/.test(src), true);
  eq("each says what it does to someone who cannot see it", (src.match(/aria-label=\{`(Back|Forward) \$\{SKIP_SECONDS\} seconds`\}/g) ?? []).length, 2);
  eq("the keys are decided in one tested place", /arrowSkip\(e\.key,/.test(src), true);
  // Chrome moves a focused video ten seconds on an arrow by itself. Unless
  // the press is taken on the way down and stopped, one press moved fifteen.
  eq("and a browser's own step on the same key is stopped",
     /e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*skip\(by\)/.test(src) && /addEventListener\("keydown", onKey, true\)/.test(src), true);

  // A prospective customer must never be shown scaffolding. Anything the
  // panel RENDERS is read by someone deciding whether to buy this.
  const rendered = src.slice(src.indexOf("return ("));
  const stripped = rendered.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\/[^\n]*/g, "");
  for (const word of ["TODO", "FIXME", "placeholder here", "drop the file", "coming soon", "lorem"]) {
    eq(`the panel shows no "${word}"`, new RegExp(word, "i").test(stripped), false);
  }

  // A missing file must fall back rather than leave a broken player on the
  // front door of the product.
  eq("a missing clip falls back to a still panel", /onError=/.test(src), true);
  eq("the fallback is a real element, not an empty branch", /demo-placeholder/.test(src), true);

  // The employee soft lock is what every account except the two managers now
  // sees, so the shape of it is worth pinning.
  const clerkOpen = MODULES.filter((m) => canSeeModule("CLERK", m.id));
  const clerkLocked = MODULES.filter((m) => !canSeeModule("CLERK", m.id));
  // The register joined them: ringing sales is what a clerk is on shift for.
  eq("an employee keeps Inbox, Register, Lottery and Account", clerkOpen.map((m) => m.id).sort().join(","), "account,inbox,lottery,register");
  eq("and everything else is locked", clerkLocked.length, MODULES.length - 4);
  eq("an owner still sees all of it", MODULES.every((m) => canSeeModule("OWNER", m.id)), true);

  // Locked means SHOWN and unavailable, never absent. A clerk who can see
  // that Reports exists knows to ask their manager for it; one who never
  // sees it assumes the app cannot do it — which is the whole reason
  // LockedModule renders a blurred preview rather than a 404.
  //
  // Grouping the sidebar broke exactly this once, by filtering the list to
  // what the signed-in person could open. Nothing caught it, because every
  // check here was about the POLICY and none about what the nav renders.
  const shell = readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8");
  const grouped = shell.slice(shell.indexOf("MODULE_GROUPS.map("), shell.indexOf("MODULE_GROUPS.map(") + 400);
  eq("the grouped nav lists every module in a group", /MODULES\.filter\(\(m\) => m\.group === g\.id\)/.test(grouped), true);
  eq("and does not filter that list by role", /canSeeModule/.test(grouped), false);

  // A locked row still has to be marked as one, or "shown" becomes
  // "indistinguishable from available".
  eq("a locked row is flagged", /nav-locked/.test(shell), true);
  eq("and carries a padlock", /nav-lock[^-]/.test(shell), true);
  eq("clicking one lands on the locked screen", /<LockedModule/.test(shell), true);

  // Every group has something in it for everyone now, so no heading can come
  // up empty for a clerk.
  for (const g of MODULE_GROUPS) {
    eq(`the "${g.label}" group is non-empty for an employee`, MODULES.some((m) => m.group === g.id), true);
  }
}

/* ---------------------------------------------------------
   1a20a3. Nothing unreadable in either theme
--------------------------------------------------------- */
section("Theme contrast");

// The --green bug in full: it was the navy chrome BACKGROUND in 19 rules and
// strong TEXT in 42. Darkening it for the chrome left 28 of those rendering
// navy text on a navy card at 1.18:1 — invisible, and nothing caught it,
// because the token-by-token checks only looked at the pairs someone thought
// to list. This walks the stylesheet instead.
{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  // Split the stylesheet at the night block. indexOf returning -1 would make
  // slice(0, -1) mean "the whole file bar one character", which silently
  // folds the night rules into the light half and measures them against the
  // light palette — so it is checked rather than assumed.
  const darkAt = css.indexOf("   NIGHT THEME");
  eq("the stylesheet splits at the night theme", darkAt > 0, true);
  const lightCss = css.slice(0, Math.max(darkAt, 0));
  const darkCss = css.slice(Math.max(darkAt, 0));

  const rel = (hex: string) => {
    let h = hex.replace("#", "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [rel(a), rel(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const tokensIn = (src: string) => {
    const out: Record<string, string> = {};
    for (const m of src.matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/g)) out[m[1]] = m[2];
    return out;
  };
  const light = tokensIn(lightCss.slice(0, lightCss.indexOf("}")));
  const dark = { ...light, ...tokensIn(darkCss) };

  const resolve = (raw: string, palette: Record<string, string>): string | null => {
    const v = raw.trim();
    const t = /var\((--[a-z-]+)\)/.exec(v);
    if (t) return palette[t[1]] ?? null;
    const h = /^#[0-9a-fA-F]{3,6}$/.exec(v);
    return h ? h[0] : null;
  };

  // A. Rules that set a background AND a colour together. No guessing at
  //    what sits behind the text — the rule says so itself.
  const rules = [...lightCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  let pairs = 0;
  const failures: string[] = [];
  for (const [, selRaw, body] of rules) {
    const bg = /background(?:-color)?:\s*([^;]+)/.exec(body);
    const fg = /(?<!-)\bcolor:\s*([^;]+)/.exec(body);
    if (!bg || !fg) continue;
    const sel = selRaw.split("\n").join(" ").trim().slice(0, 44);
    for (const [name, palette] of [["light", light], ["dark", dark]] as const) {
      const b = resolve(bg[1], palette), f = resolve(fg[1], palette);
      if (!b || !f) continue;
      pairs++;
      const r = contrast(f, b);
      // 3:1 — these are overwhelmingly chips, badges and buttons, which are
      // large or bold text. Anything below that is unreadable, not merely tight.
      if (r < 3) failures.push(`${name}: ${sel} -> ${r.toFixed(2)}:1 (${f} on ${b})`);
    }
  }
  eq("found background/colour pairs to check", pairs > 40, true);
  eq(`no rule is unreadable in either theme${failures.length ? " :: " + failures.slice(0, 4).join(" | ") : ""}`, failures.length, 0);

  // B. Text whose rule declares NO background of its own. Check A cannot see
  //    these, because nothing in the rule says what is behind them — but
  //    they are the majority of the stylesheet, and they are where the
  //    --green bug lived.
  //
  //    Almost all of it sits on a card. The exception is the chrome: the
  //    navy rail and header are dark in BOTH themes, so their text is cream
  //    or ochre and would read as a failure against a card it never touches.
  //    Those tokens are listed, and each is then checked against the chrome
  //    it actually sits on — an exemption that still has to prove itself.
  //
  //    --green is deliberately NOT here. After the split every one of its
  //    remaining uses declares its own ochre background, so Check A sees all
  //    of them precisely — and an exemption it no longer needs would be a
  //    hole that nothing reports. The assertion at the end of this block is
  //    what caught that.
  const onChrome: Record<string, string> = {
    "--gold-soft": "cream text on the navy rail",
    "--gold": "ochre badges and the log-out link, all on the navy rail",
    // Read on a price badge, never on a card — and checked against every
    // one of those badges, in both themes, in "Price badges" below.
    "--tier-label": "the price on a scratch-off tier badge",
  };

  const bare = new Map<string, string>(); // token -> first selector using it bare
  for (const [, selRaw, body] of rules) {
    if (/background(?:-color)?:/.test(body)) continue;      // Check A's territory
    const m = /(?<!-)\bcolor:\s*var\((--[a-z-]+)\)/.exec(body);
    if (!m) continue;
    if (!bare.has(m[1])) bare.set(m[1], selRaw.split("\n").join(" ").trim().slice(0, 40));
  }
  eq("found text rules with no background of their own", bare.size >= 4, true);

  for (const [t, sel] of [...bare.entries()].sort()) {
    if (t in onChrome) continue;
    const l = light[t], d = dark[t];
    if (!l || !d) continue;
    const rl = contrast(l, light["--card"]), rd = contrast(d, dark["--card"]);
    eq(`${t} reads on a card in light, e.g. ${sel} (${rl.toFixed(1)}:1)`, rl >= 4.5, true);
    eq(`${t} reads on a card in dark, e.g. ${sel} (${rd.toFixed(1)}:1)`, rd >= 4.5, true);
  }

  // The exemptions, checked where they DO sit. --green goes on ochre; the
  // other two go on the navy chrome.
  eq(`--green reads on ochre in dark (${contrast(dark["--green"], dark["--gold"]).toFixed(1)}:1)`,
     contrast(dark["--green"], dark["--gold"]) >= 4.5, true);
  for (const t of ["--gold-soft", "--gold"]) {
    for (const [name, pal] of [["light", light], ["dark", dark]] as const) {
      const r = contrast(pal[t], pal["--green"]);
      eq(`${t} reads on the chrome in ${name} — ${onChrome[t]} (${r.toFixed(1)}:1)`, r >= 4.5, true);
    }
  }
  // An exemption must still be earning its place. One left behind after its
  // last usage was removed is a hole in the check that nothing would report.
  for (const t of Object.keys(onChrome)) {
    eq(`the ${t} exemption is still used by something`, bare.has(t), true);
  }
}

/* ---------------------------------------------------------
   1a20b. The board has to be readable across a shop
--------------------------------------------------------- */
section("Board legibility");

{
  // The first cut of this board put white text over saturated colour and
  // clamped the type down to nothing, and the reply was that the letters
  // weren't readable. So the rules that fixed it are pinned rather than left
  // to whoever restyles it next.
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  const rel = (hex: string) => {
    const h = hex.replace("#", "");
    const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const [r, g, b] = ch.map(f);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [rel(a), rel(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  // Sanity-check the helper against known answers before trusting it.
  eq("contrast of black on white", Math.round(contrast("#000000", "#ffffff")), 21);
  eq("contrast of a colour with itself", Math.round(contrast("#4488cc", "#4488cc")), 1);

  /* The game name sits under the ticket, on the board's own background —
     a television across a shop, so it has to read from the door. The
     default background is the one a store gets without touching anything,
     which is the one worth holding to a standard. */
  const panel = readFileSync(join(findRoot(), "components/lottery/DisplayPanel.tsx"), "utf8");
  const boardBg = /background: "(#[0-9a-fA-F]{6})"/.exec(panel)?.[1] ?? "";
  const nameInk = /\.lotto-tile \.lotto-tile-name\{[^}]*color:(#[0-9a-fA-F]{6})/.exec(css)?.[1] ?? "";
  eq("the board has a default background and the name an ink", Boolean(boardBg && nameInk), true);
  if (boardBg && nameInk) {
    const r = contrast(nameInk, boardBg);
    eq(`game names clear 7:1 on the board (got ${r.toFixed(1)}:1)`, r >= 7, true);
  }

  /* The price moved off a rail down the side of a whole row and onto the
     ticket, in a circle in its corner. It still carries white text, so
     each band colour still has to hold up against white on its own. */
  const bands = [...css.matchAll(/\.lotto-price\.band-(\d+)[^{]*\{background:(#[0-9a-fA-F]{6})/g)];
  eq("every price band has a colour", bands.length >= 7, true);
  for (const [, band, colour] of bands) {
    const r = contrast("#ffffff", colour);
    eq(`the $${band} price circle clears 3:1 against white (got ${r.toFixed(1)}:1)`, r >= 3, true);
  }

  // Type that scales all the way down is a board that is technically laid out
  // and practically unreadable. Every clamp on the board must have a floor.
  const boardRules = css.slice(css.indexOf(".lotto-board{"));
  const clamps = [...boardRules.matchAll(/font-size:clamp\(\s*(\d+)px/g)].map((m) => Number(m[1]));
  eq("the board sets font sizes with clamps", clamps.length >= 6, true);
  eq(`no board text may fall below 9px (smallest is ${Math.min(...clamps)}px)`, Math.min(...clamps) >= 9, true);
}

/* ---------------------------------------------------------
   1a20c1. A month of lottery
--------------------------------------------------------- */
section("Lottery month");

{
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "B1", gameNumber: "1001", gameName: "Alpha", price: 10, ticketCount: 60,
      totalValue: 600, status: "counter", vendingMachine: null, slot: 1,
      dateReceived: "2026-05-01", dateActivated: "2026-05-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const rep = (date: string, over: Record<string, number>) =>
    ({ date, grossSales: 0, cancels: 0, debits: 0, paysOnline: 0, paysInstant: 0,
       couponCash: 0, discounts: 0, beginOverride: null, dayStarted: true, ...over });

  const data = {
    commissionRate: 0.05,
    books: [
      // Both were on the counter before the month started, so only their
      // SALES belong to May, not their arrival.
      bk({ bookNumber: "B1", price: 10, dateReceived: "2026-04-25", dateActivated: "2026-04-25",
           readings: { "2026-05-02": 10, "2026-05-03": 25 } }),
      bk({ bookNumber: "B2", gameNumber: "1002", gameName: "Beta", price: 5, ticketCount: 60, totalValue: 300,
           dateReceived: "2026-04-25", dateActivated: "2026-04-25", readings: { "2026-05-03": 12 } }),
      // Received inside the month, never activated.
      bk({ bookNumber: "B3", gameNumber: "1003", gameName: "Gamma", price: 20, ticketCount: 30, totalValue: 600,
           status: "safe", dateReceived: "2026-05-10", dateActivated: null }),
      // Belongs to the month before and must not be counted.
      bk({ bookNumber: "B4", gameNumber: "1004", gameName: "Delta", price: 5, ticketCount: 60, totalValue: 300,
           dateReceived: "2026-04-20", dateActivated: "2026-04-20", readings: { "2026-04-21": 8 } }),
    ],
    reportsByDate: {
      "2026-05-02": rep("2026-05-02", { grossSales: 400, cancels: 0, debits: 100, paysOnline: 50 }),
      // 40 paid out on instant winners. Money that left the drawer and does
      // not settle — the month has to take it off, exactly as the week does.
      "2026-05-03": rep("2026-05-03", { grossSales: 200, paysInstant: 40 }),
    },
    settlements: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  const m = lotteryMonthReport(data, "2026-05");

  eq("a month covers every one of its days", m.days.length, 31);
  eq("and is labelled in words", m.label, "May 2026");

  // The total must equal the days it is built from. A monthly figure that
  // disagreed with the days under it would be worse than none at all.
  const daySum = m.days.reduce((t, d) => t + d.total, 0);
  eq("the month equals the sum of its days", m.total, daySum);
  eq("online and instant add up to the total", m.onlineNet + m.instant, m.total);

  // B1 sells 10 then 15 more at $10; B2 sells 12 at $5.
  eq("instant sales are the readings", m.instantSales, 10 * 10 + 15 * 10 + 12 * 5);
  // 400 - 100 debits - 50 pays, then 200.
  eq("online is net of debits and pays", m.onlineNet, 250 + 200);

  /* -----------------------------------------------------
     The month has to settle the way the week settles.

     computeWeekTotals nets instant prizes off instant sales; the month
     shipped without doing so, which made it claim more was owed to the
     lottery than the weeks inside it did — on one real store, by $9,685 in a
     single month. The month is the figure a manager would act on, so this is
     pinned three ways: the prizes come off, the net is what totals, and the
     whole month equals the same per-day helpers the settlement reads.
  ----------------------------------------------------- */
  eq("prizes paid on instant tickets are carried", m.paysInstant, 40);
  eq("and come off what settles", m.instant, m.instantSales - 40);
  eq("online and instant add up net, not gross", m.onlineNet + m.instant, m.total);

  const settlementSum = datesInMonth("2026-05").reduce(
    (t, d) => t + onlineNetForDate(data, d) + instantNetForDate(data, d),
    0
  );
  eq("the month agrees with the settlement helpers", m.total, settlementSum);

  // Rounded the way the weekly settlement rounds it, so a month and the
  // weeks inside it never differ by pennies.
  eq("commission is rounded to whole dollars", m.commission, Math.round(m.total * 0.05));
  eq("owed is the total less that commission", m.owed, m.total - m.commission);

  // Only what happened inside the month.
  eq("books received in the month are counted", m.received.count, 1);
  eq("and valued", m.received.value, 600);
  eq("last month's book is not counted", m.days.some((d) => d.date.startsWith("2026-04")), false);

  // What sold, biggest first — the question a manager asks of a month.
  eq("every game that sold appears", m.games.length, 2);
  eq("the biggest seller is first", m.games[0].gameName, "Alpha");
  eq("with its ticket count", m.games[0].tickets, 25);
  eq("and its takings", m.games[0].dollars, 250);
  eq("the second game follows", m.games[1].dollars, 60);

  // Two selling days plus the day the safe book arrived. A month with three
  // days of figures in it is not a month to settle on.
  eq("days with activity are counted", m.daysWithActivity, 3);

  /* -----------------------------------------------------
     The inventory grid has to reconcile on every single row.

     Begin plus what came in, less what went back and what sold, is End —
     and End is tomorrow's Begin. A grid where that fails on one row in
     thirty is worse than no grid, because the eye trusts a table that looks
     like a ledger and nobody re-adds thirty rows by hand.
  ----------------------------------------------------- */
  for (let i = 0; i < m.days.length; i++) {
    const d = m.days[i];
    const walked = d.begin + d.received - d.wholeReturn - d.partReturn - d.sold;
    eq(`${d.date} reconciles begin to end`, Math.round(walked * 100) / 100, Math.round(d.end * 100) / 100);
    if (i > 0) eq(`${d.date} opens on what yesterday closed`, d.begin, m.days[i - 1].end);
  }

  // The month's own begin and end are the first and last of those rows, not
  // a separate sum that could drift from them.
  eq("the month opens where its first day opens", m.beginInventory, m.days[0].begin);
  eq("and closes where its last day closes", m.endInventory, m.days[m.days.length - 1].end);

  // Gross and pays are carried separately, because that is how the terminal
  // report prints them and how the person reading it checks the figure.
  eq("gross online is carried", m.days[1].onlineSale, 400);
  eq("and the pays beside it", m.days[1].onlinePays, 50);
  eq("with the net still the two reconciled", m.days[1].onlineNet, 400 - 100 - 50);

  // An empty month is empty rather than broken.
  const none = lotteryMonthReport(data, "2026-07");
  eq("a month with nothing in it totals zero", none.total, 0);
  eq("and lists no games", none.games.length, 0);
  eq("and says so", none.daysWithActivity, 0);

  // Months are offered newest first, and only where something happened.
  const ms = lotteryMonths(data);
  eq("months are listed newest first", ms[0], "2026-05");
  eq("and include the month a book came from", ms.includes("2026-04"), true);
  eq("but not months with nothing in them", ms.includes("2026-07"), false);

  eq("datesInMonth handles a short month", datesInMonth("2026-02").length, 28);
  eq("and a leap year", datesInMonth("2024-02").length, 29);
  eq("and refuses nonsense", datesInMonth("2026-13").length, 0);

  // A percentage is the one figure on these screens that may carry a
  // decimal, which is why its formatter lives beside the money ones.
  eq("a whole rate reads whole", pctLabel(0.05), "5%");
  eq("a fractional rate keeps its decimal", pctLabel(0.055), "5.5%");
  eq("zero reads as zero", pctLabel(0), "0%");
}

/* ---------------------------------------------------------
   A month of lottery, as the report endpoints see it.

   The Monthly, Report and Inventory screens pull rows for a window rather
   than loading a store's whole history, so their arithmetic is a second
   implementation of the same question. It lives in one tested place for
   exactly that reason.
--------------------------------------------------------- */
section("Lottery over a range");

{
  const book = (
    price: number,
    activationStart: number | null,
    readings: [string, number][]
  ) => ({ price, activationStart, readings: readings.map(([date, endCount]) => ({ date, endCount })) });

  const report = (date: string, over: Partial<RangeReport> = {}): RangeReport => ({
    date,
    grossSales: 0,
    cancels: 0,
    debits: 0,
    paysOnline: 0,
    couponCash: 0,
    discounts: 0,
    paysInstant: 0,
    ...over,
  });

  /* -----------------------------------------------------
     The baseline.

     A $10 book activated in August at ticket 0, read to 30 on 31 August and
     to 34 on 2 September, sold FOUR tickets in September — $40. Measuring
     that September reading against the book's activation start instead would
     book all thirty of August's tickets into September: $340, eight times
     the truth, on the screen a manager settles from.
  ----------------------------------------------------- */
  const carried = lotteryByDate(
    [book(10, 0, [["2026-08-20", 12], ["2026-08-31", 30], ["2026-09-02", 34]])],
    [],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a book read before the window counts only the window's tickets", carried.get("2026-09-02")?.instantSales, 40);
  eq("and August's reading does not become a September row", carried.has("2026-08-31"), false);

  // A book that first appears inside the window still measures from where it
  // was activated — there is nothing earlier to measure against.
  const fresh = lotteryByDate(
    [book(5, 10, [["2026-09-04", 16]])],
    [],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a book activated inside the window measures from its start", fresh.get("2026-09-04")?.instantSales, 30);

  // Readings after the window are not this window's business.
  const later = lotteryByDate(
    [book(10, 0, [["2026-09-28", 5], ["2026-10-02", 40]])],
    [],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a reading after the window is left out", later.has("2026-10-02"), false);
  eq("and does not inflate the window", later.get("2026-09-28")?.instantSales, 50);

  // A reading that goes backwards is a correction or a second physical book
  // on one record, not a negative sale.
  const backwards = lotteryByDate(
    [book(10, 0, [["2026-09-03", 60], ["2026-09-04", 0]])],
    [],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a reading that goes backwards never sells a negative ticket", backwards.get("2026-09-04")?.instantSales, 0);

  // Online, with every one of the six things that comes off it.
  const online = lotteryByDate(
    [],
    [report("2026-09-05", { grossSales: 500, cancels: 20, debits: 50, paysOnline: 100, couponCash: 10, discounts: 5 })],
    "2026-09-01",
    "2026-09-30"
  );
  eq("online is gross less everything rung on it that is not the store's", online.get("2026-09-05")?.online, 315);

  // Prizes come off instant, exactly as the weekly settlement takes them off.
  const prizes = lotteryByDate(
    [book(10, 0, [["2026-09-06", 20]])],
    [report("2026-09-06", { paysInstant: 75 })],
    "2026-09-01",
    "2026-09-30"
  );
  eq("instant sales are the tickets sold", prizes.get("2026-09-06")?.instantSales, 200);
  eq("prizes paid are carried separately", prizes.get("2026-09-06")?.paysInstant, 75);
  eq("and what settles is net of them", prizes.get("2026-09-06")?.instant, 125);

  // A day that paid out everything it sold still happened. Keying a report's
  // "days with activity" off the net would erase it.
  const wash = lotteryByDate(
    [book(10, 0, [["2026-09-07", 10]])],
    [report("2026-09-07", { paysInstant: 100 })],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a day that paid out all it sold still has a row", wash.has("2026-09-07"), true);
  eq("and nets to nothing", wash.get("2026-09-07")?.instant, 0);

  // Reports outside the window are dropped rather than folded into an edge.
  const edge = lotteryByDate(
    [],
    [report("2026-08-31", { grossSales: 900 }), report("2026-10-01", { grossSales: 900 })],
    "2026-09-01",
    "2026-09-30"
  );
  eq("a report outside the window is left out", edge.size, 0);

  // Nothing in, nothing out — not a crash and not a zero row.
  eq("an empty range is empty", lotteryByDate([], [], "2026-09-01", "2026-09-30").size, 0);
}

/* ---------------------------------------------------------
   The same day, read off three different screens.

   A day appears on the Report panel as a cash balance, inside a week on the
   settlement screen, and inside a month on the monthly report. Three screens
   over one set of figures is three chances to disagree, and the month has
   already done so once — it was totalling instant sales gross while the week
   settled them net, and claimed $9,685 more was owed on one real store's
   September than the weeks inside it did.

   These assert the identities rather than the arithmetic: whatever the
   helpers compute, a day has to mean the same thing on all three.
--------------------------------------------------------- */
section("A day, a week and a month agree");

{
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "B1", gameNumber: "2001", gameName: "Alpha", price: 10, ticketCount: 60,
      totalValue: 600, status: "counter", vendingMachine: null, slot: 1,
      dateReceived: "2026-06-01", dateActivated: "2026-06-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const rep = (date: string, over: Record<string, number>) =>
    ({ date, grossSales: 0, cancels: 0, debits: 0, paysOnline: 0, paysInstant: 0,
       couponCash: 0, discounts: 0, beginOverride: null, dayStarted: true, ...over });

  const data = {
    commissionRate: 0.05,
    books: [
      bk({ bookNumber: "W1", price: 10, dateReceived: "2026-06-01", dateActivated: "2026-06-01",
           readings: { "2026-06-07": 9, "2026-06-08": 20, "2026-06-15": 31 } }),
      bk({ bookNumber: "W2", gameNumber: "2002", gameName: "Bravo", price: 5, ticketCount: 60, totalValue: 300,
           dateReceived: "2026-06-01", dateActivated: "2026-06-01",
           readings: { "2026-06-08": 14, "2026-06-20": 25 } }),
    ],
    reportsByDate: {
      "2026-06-07": rep("2026-06-07", { grossSales: 300, debits: 40, paysOnline: 60, paysInstant: 25 }),
      "2026-06-08": rep("2026-06-08", { grossSales: 150, cancels: 10, paysInstant: 90 }),
      "2026-06-15": rep("2026-06-15", { grossSales: 220, discounts: 15, couponCash: 5 }),
      "2026-06-20": rep("2026-06-20", { grossSales: 80, paysInstant: 40 }),
    },
    settlements: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  // What the Report panel puts on screen as Cash Balance, for one day.
  const cashBalance = (d: string) => onlineNetForDate(data, d) + instantNetForDate(data, d);

  // A week is its seven days. 2026-06-07 is a Sunday.
  const week = computeWeekTotals(data, "2026-06-07");
  const sevenDays = [0, 1, 2, 3, 4, 5, 6]
    .map((i) => `2026-06-${String(7 + i).padStart(2, "0")}`)
    .reduce((t, d) => t + cashBalance(d), 0);
  eq("a week is the cash balance of its seven days", week.gross, sevenDays);
  eq("and its online is those days' online", week.online, onlineNetForDate(data, "2026-06-07") + onlineNetForDate(data, "2026-06-08"));
  eq("and its instant is those days' instant, net of prizes", week.instant, instantNetForDate(data, "2026-06-07") + instantNetForDate(data, "2026-06-08"));
  eq("amount owed is the gross less the commission", week.amountOwed, week.gross - week.commission);

  // A month is its days, by the same measure.
  const month = lotteryMonthReport(data, "2026-06");
  const everyDay = datesInMonth("2026-06").reduce((t, d) => t + cashBalance(d), 0);
  eq("a month is the cash balance of its days", month.total, everyDay);
  eq("its rows add up to it", month.total, month.days.reduce((t, d) => t + d.total, 0));
  eq("and its parts add up to it", month.onlineNet + month.instant, month.total);
  eq("instant sold less prizes is what settles", month.instantSales - month.paysInstant, month.instant);
  eq("owed is the total less the commission", month.owed, month.total - month.commission);

  // Commission is rounded the same way in both, so reading a week and the
  // month it sits in never shows two different rates of the same percentage.
  eq("a week rounds its commission", week.commission, Math.round(week.gross * 0.05));
  eq("and a month rounds its the same way", month.commission, Math.round(month.total * 0.05));

  // The month's by-game table is gross tickets sold, which is a different
  // question from what settles — it must tie to instant SOLD, not to instant
  // net of prizes, or the biggest-seller table would shrink by the payouts.
  const gameDollars = month.games.reduce((t, g) => t + g.dollars, 0);
  eq("what sold by game ties to instant sold", gameDollars, month.instantSales);
  eq("and not to what settles", gameDollars === month.instant, false);
}

/* ---------------------------------------------------------
   What a close-out sheet adds up to.

   The sheet is the only record a store without a register keeps of what it
   sold, and Monthly, Report and Tax all read it now. If this arithmetic is
   wrong, every one of those is wrong in the same direction at once.
--------------------------------------------------------- */
section("The close-out sheet");

{
  let n = 0;
  const line = (section: SheetLine["section"], over: Partial<SheetLine> = {}): SheetLine => ({
    id: `l${++n}`,
    section,
    taxable: true,
    negative: false,
    active: true,
    ...over,
  });

  /* -----------------------------------------------------
     A payout is a destination, not a deduction.

     The sheet reconciles what the day took against where it ended up. Cash
     handed to a bread vendor ended up with the bread vendor, so it belongs on
     the right-hand side like every other destination — and the drawer it came
     out of is counted after the fact.

     The seeded lines marked payouts as negative, which would have put this
     perfectly balanced day out by $100: twice the payout, every day, for
     every store. Nothing had been entered yet when it was found.
  ----------------------------------------------------- */
  const sales = line("SALES");
  const cash = line("MONEY_IN");
  const card = line("MONEY_IN");
  const payout = line("PAYOUT");
  const balanced = daySheetTotals(
    [sales, cash, card, payout],
    { [sales.id]: 1000, [cash.id]: 350, [card.id]: 600, [payout.id]: 50 }
  );
  eq("the day took what it rang", balanced.cameIn, 1000);
  eq("and every destination counts toward where it went", balanced.wentOut, 1000);
  eq("so a day with a payout out of the drawer balances", balanced.balanced, true);
  eq("with no gap", balanced.gap, 0);

  // Over and short, and which way round they read.
  const over = daySheetTotals([sales, cash], { [sales.id]: 100, [cash.id]: 130 });
  eq("more accounted for than taken reads as over", over.gap, 30);
  const short = daySheetTotals([sales, cash], { [sales.id]: 100, [cash.id]: 70 });
  eq("less accounted for than taken reads as short", short.gap, -30);

  // Half a cent apart is the same number. Floats guarantee this comes up.
  const rounding = daySheetTotals([sales, cash], { [sales.id]: 0.1 + 0.2, [cash.id]: 0.3 });
  eq("a float's last bit is not a discrepancy", rounding.balanced, true);

  /* -----------------------------------------------------
     A line that really does subtract.

     This is what the flag is for: a refunds line under sales, a cash-short
     line under what was accounted for. It was stored, it was settable, and
     no sum had ever read it.
  ----------------------------------------------------- */
  const refunds = line("SALES", { negative: true });
  const withRefunds = daySheetTotals(
    [sales, refunds, cash],
    { [sales.id]: 1000, [refunds.id]: 40, [cash.id]: 960 }
  );
  eq("a negative line comes off its own group", withRefunds.sales, 960);
  eq("and the day still balances against it", withRefunds.balanced, true);

  // Taxable and not, which is what the tax return asks for.
  const foodLine = line("SALES", { taxable: false });
  const split = daySheetTotals(
    [sales, foodLine, cash],
    { [sales.id]: 800, [foodLine.id]: 200, [cash.id]: 1000 }
  );
  eq("taxable sales are separated", split.taxableSales, 800);
  eq("from those that are not", split.nonTaxableSales, 200);
  eq("and together they are the day's sales", split.taxableSales + split.nonTaxableSales, split.sales);

  // A refund on a taxable line reduces the taxable base, not the other one.
  const taxedRefund = daySheetTotals(
    [sales, foodLine, refunds],
    { [sales.id]: 800, [foodLine.id]: 200, [refunds.id]: 50 }
  );
  eq("a refund comes off the base it was rung against", taxedRefund.taxableSales, 750);
  eq("and leaves the untaxed base alone", taxedRefund.nonTaxableSales, 200);

  // Other income is money the day took that never went through a department.
  const tips = line("OTHER_INCOME");
  const withOther = daySheetTotals([sales, tips, cash], { [sales.id]: 100, [tips.id]: 25, [cash.id]: 125 });
  eq("other income is part of what came in", withOther.cameIn, 125);
  eq("but not part of sales", withOther.sales, 100);
  eq("so it is never taxed as a sale", withOther.taxableSales, 100);

  // A removed line keeps its figures but stops counting. Deleting it instead
  // would take a slice out of every past day.
  const dropped = line("SALES", { active: false });
  const afterRemoval = daySheetTotals([sales, dropped], { [sales.id]: 100, [dropped.id]: 999 });
  eq("a removed line stops counting", afterRemoval.sales, 100);
  eq("and is not one of the lines to fill", afterRemoval.lineCount, 1);

  /* -----------------------------------------------------
     Untouched is not zero.

     Monthly and Tax both key off this: a sheet nobody has opened must not
     blank out a register feed or count as a day of trading, while a genuine
     zero on one line is a figure somebody entered.
  ----------------------------------------------------- */
  eq("an untouched sheet is empty", daySheetTotals([sales, cash], {}).empty, true);
  // A sheet of zeroes is a closed day, not a day that traded nothing through
  // a working till — either way there is no figure for a month to take.
  eq("and so is one with nothing but zeroes on it", daySheetTotals([sales, cash], { [sales.id]: 0 }).empty, true);
  eq("while any figure at all is not empty", daySheetTotals([sales, cash], { [sales.id]: 1 }).empty, false);
  eq("lines filled are counted for the progress line", daySheetTotals([sales, cash], { [sales.id]: 1, [cash.id]: 1 }).filled, 2);

  eq("nothing at all totals nothing", daySheetTotals([], {}).cameIn, 0);
  eq("and balances rather than erroring", daySheetTotals([], {}).balanced, true);

  /* -----------------------------------------------------
     Fuel on the close-out.

     Gallons and price are keyed off the pump report; the amount is
     arithmetic. A third box would be a third thing that can be keyed wrong,
     and on a sheet whose whole job is to reconcile, a figure that disagrees
     with its own two inputs is the worst kind of wrong.
  ----------------------------------------------------- */
  const pump = [
    { grade: "REG", gallons: 1019.334, amount: 4484.26 },
    { grade: "MID", gallons: 9.832, amount: 47.18 },
    { grade: "PRE", gallons: 40.157, amount: 208.78 },
  ];
  eq("the day's fuel is the grades added up", fuelSaleTotal(pump), 4484.26 + 47.18 + 208.78);
  eq("nothing pumped is nothing taken", fuelSaleTotal([]), 0);

  /* The printed per-gallon price is a rounded display, not an input.

     Keying it and multiplying back loses money: 1,019.334 gallons at the
     printed $4.399 comes to $4,484.05, where the report itself says
     $4,484.26. Twenty-one cents, from three decimal places — found by
     checking my own arithmetic against a real pump report rather than
     trusting it. */
  const to3 = (n: number | null) => (n === null ? null : Math.round(n * 1000) / 1000);
  eq("multiplying the printed price back is wrong", Math.round(1019.334 * 4.399 * 100) / 100, 4484.05);
  eq("so the money is what gets typed", fuelSaleTotal([pump[0]]), 4484.26);
  eq("and the price falls out of it", to3(fuelPricePerGallon(pump[0])), 4.399);
  eq("to the same figure the report prints", to3(fuelPricePerGallon(pump[1])), 4.799);
  eq("and the third as well", to3(fuelPricePerGallon(pump[2])), 5.199);

  // No gallons is not a free gallon.
  eq("money with no gallons has no price per gallon",
     fuelPricePerGallon({ grade: "REG", gallons: 0, amount: 100 }), null);
  eq("rather than a price of zero", fuelPricePerGallon({ grade: "REG", gallons: 0, amount: 100 }) === 0, false);

  /* -----------------------------------------------------
     Fuel counts as money the day took.

     Same reason lottery does: it is rung on the same till and the cash is
     in the same drawer, so the tenders already include it. Left out, a
     forecourt's day reads as short by the whole of its fuel.
  ----------------------------------------------------- */
  const withFuel = daySheetTotals([sales, cash], { [sales.id]: 400, [cash.id]: 900 }, { fuel: 500 });
  eq("fuel counts toward what the day took", withFuel.cameIn, 900);
  eq("and a day whose drawer holds it balances", withFuel.balanced, true);
  eq("but it is not an inside sale", withFuel.sales, 400);
  eq("so it is never taxed as one", withFuel.taxableSales, 400);
  eq("a day with nothing but fuel on it is not empty", daySheetTotals([sales], {}, { fuel: 20 }).empty, false);

  // Both at once, which is most forecourts.
  const both = daySheetTotals([sales, cash], { [sales.id]: 100, [cash.id]: 400 }, { fuel: 250, lottery: 50 });
  eq("fuel and lottery both count in", both.cameIn, 400);
  eq("and the day balances against the drawer", both.balanced, true);

  /* -----------------------------------------------------
     The arithmetic above is only right if the seeded lines agree with it.

     The unit tests pass whatever DEFAULT_LINES says, which is exactly how
     the original bug survived: the sum was fine and the data handed to it
     was wrong. Every store gets these lines on first use, so a
     `negative: true` among them is every store's arithmetic, not one.
  ----------------------------------------------------- */
  /* -----------------------------------------------------
     Lottery on the came-in side.

     The tickets are rung on the same till and the cash is in the same
     drawer, so the tenders counted under "accounted for" already include
     them. Left out of what came in, every day with lottery on it read as
     over by exactly the lottery total.
  ----------------------------------------------------- */
  const withLotto = daySheetTotals([sales, cash], { [sales.id]: 400, [cash.id]: 550 }, { lottery: 150 });
  eq("lottery counts toward what the day took", withLotto.cameIn, 550);
  eq("and a day whose drawer holds it balances", withLotto.balanced, true);
  eq("but it is not a sale of the store's", withLotto.sales, 400);
  eq("so it is never taxed as one", withLotto.taxableSales, 400);
  eq("a day with nothing but lottery on it is not empty", daySheetTotals([sales], {}, { lottery: 20 }).empty, false);
  eq("and with neither, it is", daySheetTotals([sales], {}, { lottery: 0 }).empty, true);

  /* -----------------------------------------------------
     Departments, and the tax on them.

     A sales line on Daily was taxed at the full rate whatever it sold, the
     class picked in Setup did nothing here, and the tax itself was on
     neither side: every day read over by exactly the sales tax.
  ----------------------------------------------------- */
  const dept = (name: string, taxClass: string) => ({ ...line("SALES"), name, department: { name, taxClass } });
  const beer = resolveSheetLine({ ...dept("Beer", "STANDARD"), name: "Old name" });
  const milk = resolveSheetLine(dept("Milk", "FOOD"));
  const cards = resolveSheetLine(dept("Gift cards", "EXEMPT"));
  eq("a line goes by its department's name", beer.name, "Beer");
  eq("and by its class, whatever its own old flag says", [beer, milk, cards].map((l) => l.taxClass), ["STANDARD", "FOOD", "EXEMPT"]);
  eq("one nobody has picked a class for keeps the setting it had",
     [true, false].map((taxable) => resolveSheetLine({ ...line("SALES", { taxable }), name: "x", department: null }).taxClass),
     ["STANDARD", "EXEMPT"]);

  const taxedDay = { [beer.id]: 1000, [milk.id]: 200, [cards.id]: 50, [cash.id]: 1310 };
  const stock = [beer, milk, cards, cash];
  const pa = { standard: 6, food: 0 };
  const from22 = ["safe", "tax:2026-12-22"];
  const dayTotals = (date: string, rates = pa, inclusive = false, typed: number | null = null, extras = from22) =>
    daySheetTotals(stock, taxedDay, { salesTax: taxSetupFor(extras, date, rates, inclusive, typed) });

  eq("each class is taxed at its own rate", dayTotals("2026-12-22").tax?.worked, 60);
  eq("groceries too, where the state taxes them", dayTotals("2026-12-22", { standard: 7, food: 4 }).tax?.worked, 78);
  eq("the tax is part of what came in, so the day balances", dayTotals("2026-12-22").balanced, true);
  eq("the register's own figure wins once typed", dayTotals("2026-12-22", pa, false, 59.97).cameIn, 1309.97);
  eq("a day before the store turned it on is left as it was closed", dayTotals("2026-12-21").cameIn, 1250);
  /* Department sales come off the register before tax, so a store that had
     not switched this on read Over by the tax every day. It is counted for
     every store now, from one fixed day so nothing already closed moves. */
  eq("a store that never chose counts it too, from the day every store began to",
     dayTotals(TAX_FOR_ALL_FROM, pa, false, null, ["safe"]).tax?.worked, 60);
  eq("and its days closed before that stay as they were closed", dayTotals("2026-12-24", pa, false, null, ["safe"]).tax, null);
  eq("a store that turned it off stays off", dayTotals("2027-01-05", pa, false, null, ["safe", "tax:off"]).tax, null);
  eq("a sheet that types its tax on a line of its own is not taxed twice",
     taxSetupFor(["safe"], "2027-01-05", pa, false, null, true), null);
  eq("unless that store has said to count it", taxSetupFor(from22, "2027-01-05", pa, false, null, true) !== null, true);
  const named = (name: string, section = "SALES", active = true) => ({ ...line(section as "SALES"), name, active });
  eq("a tax line is one the store types its tax on", ownTaxLine([named("Beer"), named("Sales Tax")]), "Sales Tax");
  eq("non-tax sales is a department, not a tax line", ownTaxLine([named("Non-Tax Sales")]), undefined);
  eq("a line the store took off the sheet is not one", ownTaxLine([named("Sales Tax", "SALES", false)]), undefined);
  eq("nor is money set aside for the tax man", ownTaxLine([named("Tax payment", "PAYOUT")]), undefined);
  eq("a store with no tax state is taxed where its lottery is", taxStateOr("", "PA"), "PA");
  eq("the state it picked wins", taxStateOr("NJ", "PA"), "NJ");
  eq("and a state this app has no rate for is no state", taxStateOr("", "OTHER"), "");
  {
    const read = (f: string) => readFileSync(join(findRoot(), f), "utf8");
    eq("the month report decides it the way the day does",
       /taxSetupFor\(.*ownLine\)/.test(read("app/api/reports/summary/route.ts")) && /taxSetupFor\(.*ownLine\)/.test(read("components/modules/DaySheet.tsx")), true);
    eq("and both tax a store with no state where its lottery is",
       ["app/api/reports/summary/route.ts", "app/api/daysheet/route.ts"].every((f) => /taxStateOr\(store\.taxState, store\.lotteryState\)/.test(read(f))), true);
  }
  eq("tax already inside the sales is not added again", dayTotals("2026-12-22", pa, true).cameIn, 1250);
  eq("a refund takes its tax back with it",
     daySheetTotals([beer, { ...refunds, taxClass: "STANDARD" }], { [beer.id]: 100, [refunds.id]: 50 },
       { salesTax: taxSetupFor(from22, "2026-12-22", pa, false, null) }).tax?.worked, 3);

  eq("the store setting reads back what it was given", parseSheetExtras(JSON.stringify(from22)), from22);
  eq("and drops anything it could never turn off", parseSheetExtras('["safe","tax:soon","nonsense",3]'), ["safe"]);
  eq("nonsense is nothing rather than a crash", parseSheetExtras("{oops"), []);
  eq("turning it on again moves the day rather than adding one", withTaxFrom(from22, "2026-12-01"), ["safe", "tax:2026-12-01"]);
  eq("off is remembered, or the store would be switched back on", withTaxFrom(from22, null), ["safe", "tax:off"]);
  eq("and reads back", parseSheetExtras('["safe","tax:off"]'), ["safe", "tax:off"]);
  eq("the same department spelled two ways is one", departmentKey("Non-Tax Sales"), departmentKey("non tax sales"));

  /* A store that keeps its lottery money in a drawer of its own.

     The lottery figure sat on the came-in side for every store, on the
     reasoning that the tickets are rung on the same till. At a store with a
     separate lottery drawer the cash and cards typed under "accounted for"
     never held that money, so every day read out by exactly the lottery:
     short on a day the lottery sold, over on a day it paid out more in
     prizes than it took. */
  {
    const dept = line("SALES");
    const till = line("MONEY_IN");
    const day = { [dept.id]: 2000, [till.id]: 2000 };
    const oneDrawer = daySheetTotals([dept, till], day, { lottery: -182 });
    const twoDrawers = daySheetTotals([dept, till], day, { lottery: -182, lotteryElsewhere: true });
    eq("in one drawer the lottery is part of what came in", oneDrawer.cameIn, 1818);
    eq("so a day the lottery paid out more than it took reads over", oneDrawer.gap, 182);
    eq("in a drawer of its own it is not part of Total in", twoDrawers.cameIn, 2000);
    eq("and the day balances without it", twoDrawers.gap, 0);
    eq("the figure is still there to show", twoDrawers.lottery, -182);
    eq("and the sheet says how much of it was added", [oneDrawer.lotteryIn, twoDrawers.lotteryIn], [-182, 0]);
    eq("a good lottery day no longer reads short either",
       daySheetTotals([dept, till], day, { lottery: 640, lotteryElsewhere: true }).gap, 0);
    eq("fuel is still counted, it has no drawer of its own",
       daySheetTotals([dept, till], day, { lottery: 640, fuel: 300, lotteryElsewhere: true }).cameIn, 2300);

    eq("every store counts its lottery here until it says otherwise", lotteryCountedHere([]), true);
    eq("and whatever else it has switched on does not change that", lotteryCountedHere(["safe", "tax:2026-12-25"]), true);
    eq("a store with a lottery drawer says so once", lotteryCountedHere(["safe", "lottery:off"]), false);
    eq("turning it off keeps the rest of the sheet's switches", withLotteryCounted(["safe", "tax:off"], false), ["safe", "tax:off", "lottery:off"]);
    eq("turning it off twice is still once", withLotteryCounted(["lottery:off"], false), ["lottery:off"]);
    eq("and on again leaves no trace", withLotteryCounted(["safe", "lottery:off"], true), ["safe"]);
    eq("the store setting keeps it", parseSheetExtras('["lottery:off","lottery:maybe"]'), ["lottery:off"]);

    const read = (f: string) => readFileSync(join(findRoot(), f), "utf8");
    const screen = read("components/modules/DaySheet.tsx");
    const month = read("app/api/reports/summary/route.ts");
    eq("the close-out asks the store's own setting", /lotteryElsewhere: !lotteryHere/.test(screen) && /lotteryHere = lotteryCountedHere\(extras\)/.test(screen), true);
    eq("there is a switch for it where the departments are edited",
       /onSave\(withLotteryCounted\(extras, e\.target\.checked\)\)/.test(read("components/modules/DepartmentsPanel.tsx")), true);
    eq("the figures stay on the sheet either way", /lottery\.instant/.test(screen) && !/lotteryHere &&\s*\(?\s*<div\s+className="cs-group/.test(screen), true);
    eq("and it is said to be left out, not silently dropped", /!lotteryHere && <span className="cs-flagword">not added<\/span>/.test(screen), true);
    eq("the month's over and short is the day's", /lotteryHere = lotteryCountedHere\(extras\)/.test(month) && /\(lotteryHere \? lot : 0\)/.test(month), true);
    eq("and the month says which kind of store it is", /lotteryCounted: lotteryHere/.test(month), true);
  }

  /* Every screen that totals a close-out has to read its lines with their
     departments. One that reads the bare rows goes back to taxing milk. */
  const sources = ["app/api/daysheet/route.ts", "app/api/tax/summary/route.ts", "app/api/reports/summary/route.ts"];
  for (const f of sources) {
    const src = readFileSync(f, "utf8");
    eq(`${f}: reads lines with their tax class`,
       src.includes("sheetLinesFor(") && !/daySheetLine\.findMany/.test(src), true);
  }
  const deptRoute = readFileSync("app/api/daysheet/departments/route.ts", "utf8");
  eq("two taps on Add cannot make two departments",
     deptRoute.indexOf("FOR UPDATE") > 0 && !/prisma\.(department|daySheetLine)\./.test(deptRoute), true);
  eq("a department with past sales cannot be deleted from under them",
     /export async function DELETE[^]*?daySheetLine\.findFirst[^]*?status: 409/.test(readFileSync("app/api/setup/departments/route.ts", "utf8")), true);
  const flow = /\n\.cs-flow\{[^}]*\}/.exec(readFileSync("app/globals.css", "utf8"))?.[0] ?? "";
  /* A day that would not open said "Loading…" for ever. It happened live:
     a version went out ahead of its database update, and the screen gave
     nobody a reason to look there. */
  const panel = readFileSync("components/modules/DaySheet.tsx", "utf8");
  const opening = panel.slice(panel.indexOf("  useEffect(() => {\n    const ac = new AbortController();\n    fetch(`/api/daysheet?date="), panel.indexOf("}, [date, attempt]);"));
  eq("a day that will not open says why, refused or offline", (opening.match(/setFailed\(\{ date, why:/g) ?? []).length, 2);
  eq("and offers another go", /failed\?\.date === date[^]*?setAttempt\([^]*?Try again/.test(panel), true);
  eq("a missing database update is named",
     ["P2021", "P2022"].map((code) => /database update/.test(refusal({ code })?.error ?? "")), [true, true]);

  eq("the close-out is never wider than the phone it is on", /minmax\(\d+px/.test(flow), false);

  const sheetRoute = readFileSync("app/api/daysheet/route.ts", "utf8");
  const defaults = sheetRoute.slice(sheetRoute.indexOf("const DEFAULT_LINES"), sheetRoute.indexOf("function linesFor"));
  eq("the default lines were found to check", defaults.length > 200, true);
  eq("no seeded line is marked as subtracting", /negative:\s*true/.test(defaults), false);
  eq("and payouts are seeded as a destination", /PAYOUT", name: "Purchase Payout" \}/.test(defaults), true);
  /* A terminal report prints Cash, Check and Credit/Debit. */
  eq("a new store starts with somewhere to put the checks it took", /MONEY_IN", name: "Checks" \}/.test(defaults), true);

  /* -----------------------------------------------------
     The register's own chart, in the register's own order.

     The close-out is keyed off a terminal report that lists departments by
     number, down the page. Four screens show that chart — Setup, the
     close-out, Purchases and Tax — and all four have to show it in the
     same order, or keying a printout becomes a search for every line.

     Sorted as numbers. The column has to stay text, because a register
     that prints 001 and 1 means two departments; sorted as text that chart
     reads 1, 101, 11, 12, 201.
  ----------------------------------------------------- */
  /* Nobody has arranged this one, so the printout decides it. */
  const chart = [
    { code: "101", name: "Taxable Sales", sortOrder: 0 },
    { code: "11", name: "Lottery", sortOrder: 0 },
    { code: "201", name: "Vape", sortOrder: 0 },
    { code: "1", name: "Fuel", sortOrder: 0 },
    { code: "", name: "Kratom", sortOrder: 0 },
    { code: "12", name: "Scratch Off", sortOrder: 0 },
  ];
  eq("an unarranged chart falls into the register's number order",
     orderDepartments(chart).map((d) => d.code), ["1", "11", "12", "101", "201", ""]);
  eq("which is not the order sorting those numbers as text gives",
     [...chart].sort((a, b) => a.code.localeCompare(b.code)).map((d) => d.code),
     ["", "1", "101", "11", "12", "201"]);
  eq("a store's own unnumbered department comes after the printout's",
     orderDepartments(chart).at(-1)?.name, "Kratom");

  /* -----------------------------------------------------
     But the store's own order wins.

     The first cut had the number decide, always. That is right about the
     DEFAULT and wrong as a rule: it made the list unchangeable from the
     screen, and it silently stopped Setup's Sort order field doing
     anything at all to a department that had a number. A chart somebody
     has arranged to suit their own counter beats one the till prints.
  ----------------------------------------------------- */
  eq("a chart somebody has arranged beats the one the till prints",
     orderDepartments([
       { code: "201", name: "Vape", sortOrder: 10 },
       { code: "1", name: "Fuel", sortOrder: 20 },
       { code: "101", name: "Taxable Sales", sortOrder: 30 },
     ]).map((d) => d.name), ["Vape", "Fuel", "Taxable Sales"]);
  eq("an unnumbered department can be put first",
     orderDepartments([
       { code: "", name: "Kratom", sortOrder: 10 },
       { code: "1", name: "Fuel", sortOrder: 20 },
     ]).map((d) => d.name), ["Kratom", "Fuel"]);
  eq("and two sharing a place fall back to the number",
     orderDepartments([
       { code: "201", name: "Wireless", sortOrder: 10 },
       { code: "12", name: "Incense", sortOrder: 10 },
     ]).map((d) => d.name), ["Incense", "Wireless"]);
  eq("letters where a store does not use numbers still sort together",
     orderDepartments([{ code: "B2", name: "b", sortOrder: 0 }, { code: "A1", name: "a", sortOrder: 0 }])
       .map((d) => d.code), ["A1", "B2"]);
  {
    // Sorting in place would reorder a React list while it is rendering.
    const was = chart.map((d) => d.code);
    orderDepartments(chart);
    eq("ordering leaves the list it was handed alone", chart.map((d) => d.code), was);
  }
  eq("one department is never before itself", compareDepartments(chart[0], chart[0]), 0);

  /* One tap back to the printout, for a chart that has been dragged into
     a mess. A starting point, not the rule. */
  eq("register-number order can be asked for, whatever the list is in now",
     orderFromCodes([
       { code: "201", name: "Vape", sortOrder: 10 },
       { code: "1", name: "Fuel", sortOrder: 20 },
       { code: "", name: "Kratom", sortOrder: 5 },
       { code: "101", name: "Taxable", sortOrder: 30 },
     ]).map((d) => d.name), ["Fuel", "Taxable", "Vape", "Kratom"]);
  eq("and it leaves the list it was handed alone",
     (() => { const l = [{ code: "9", name: "b", sortOrder: 0 }, { code: "1", name: "a", sortOrder: 0 }];
              orderFromCodes(l); return l.map((d) => d.name); })(), ["b", "a"]);

  /* Moving one row. The ends are where this goes wrong: first row up and
     last row down have to be the list unchanged, not a dropped row. */
  const five = ["a", "b", "c", "d", "e"];
  eq("a row moves down one", moveInOrder(five, 1, 2), ["a", "c", "b", "d", "e"]);
  eq("and up one", moveInOrder(five, 3, 1), ["a", "d", "b", "c", "e"]);
  eq("the first row cannot go above the top", moveInOrder(five, 0, -1), five);
  eq("nor the last below the bottom", moveInOrder(five, 4, 5), five);
  eq("a row dragged across the list keeps everything else in order",
     moveInOrder(five, 0, 4), ["b", "c", "d", "e", "a"]);
  eq("moving a row nowhere changes nothing", moveInOrder(five, 2, 2), five);
  eq("and none of that touches the list it was given", five, ["a", "b", "c", "d", "e"]);

  eq("a number keeps its leading zeros, because a register prints 001 and 1 as two departments",
     [cleanDepartmentCode("001"), cleanDepartmentCode("1")], ["001", "1"]);
  eq("and a stray keystroke is dropped rather than stored", cleanDepartmentCode(" 10 4* "), "104");
  eq("a number nobody could have meant is cut to length", cleanDepartmentCode("1234567890123").length, CODE_MAX);
  eq("and something that is not text at all is no number", cleanDepartmentCode(undefined), "");

  /* -----------------------------------------------------
     Departments the register prints that this app counts elsewhere.

     Fuel comes off the pump report and lottery off the Lottery screen, and
     the register prints both as departments too. A store keying its
     terminal report down the page types them here as well — so they are
     kept and shown, and deliberately not added to Total in a second time.
     Counted twice, every day with a forecourt reads over by the forecourt.
  ----------------------------------------------------- */
  const pumpDept = line("SALES", { counts: false });
  const tobacco = line("SALES");
  const drawer = line("MONEY_IN");
  const keyed = daySheetTotals(
    [tobacco, pumpDept, drawer],
    { [tobacco.id]: 500, [pumpDept.id]: 4000, [drawer.id]: 4500 },
    { fuel: 4000 }
  );
  eq("a department counted elsewhere is no sale of this sheet's", keyed.sales, 500);
  eq("so the pump report is in Total in once, not twice", keyed.cameIn, 4500);
  eq("and the day balances", keyed.balanced, true);
  eq("the figure typed against it is still there to show", keyed.notCounted, 4000);
  eq("and it still counts as a line somebody has filled in", keyed.filled, 3);
  eq("no sales tax is invented on fuel the pumps already sold",
     daySheetTotals(
       [tobacco, pumpDept, drawer],
       { [tobacco.id]: 500, [pumpDept.id]: 4000, [drawer.id]: 4530 },
       { fuel: 4000, salesTax: taxSetupFor(from22, "2026-12-22", pa, false, null) }
     ).tax?.worked, 30);
  eq("a line from before any of this counts, as it always did",
     daySheetTotals([tobacco, drawer], { [tobacco.id]: 10, [drawer.id]: 10 }).sales, 10);

  const pumps = resolveSheetLine({
    ...line("SALES"),
    name: "Fuel",
    department: { name: "Fuel", taxClass: "FUEL", code: " 1 ", countsToDay: false, negative: false },
  });
  eq("a line carries its department's number, trimmed", pumps.code, "1");
  eq("and whether this sheet is where it is counted", pumps.counts, false);
  const paidout = resolveSheetLine({
    ...line("SALES"),
    name: "Lottery Paidout",
    department: { name: "Lottery Paidout", taxClass: "EXEMPT", code: "13", countsToDay: false, negative: true },
  });
  eq("a paidout department subtracts, whatever the line underneath says", paidout.negative, true);
  const plain = resolveSheetLine({ ...line("SALES"), name: "Deli", department: { name: "Deli", taxClass: "FOOD" } });
  eq("a department from before the number existed counts here", plain.counts, true);
  eq("and has no number", plain.code, "");
  eq("a line nobody made a department of keeps its own direction",
     resolveSheetLine({ ...line("SALES", { negative: true }), name: "Refunds", department: null }).negative, true);
  eq("and is counted here, because here is the only place it is",
     resolveSheetLine({ ...line("SALES"), name: "Kratom", department: null }).counts, true);

  const deptRoute2 = readFileSync("app/api/daysheet/departments/route.ts", "utf8");
  const setupDepts = readFileSync("app/api/setup/departments/route.ts", "utf8");
  eq("Setup serves the chart in register order, which Postgres cannot sort text into",
     /orderDepartments\(/.test(setupDepts), true);
  const buy = readFileSync("components/modules/DailyModule.tsx", "utf8");
  eq("Purchases lists the chart in that same order", /compareDepartments\(/.test(buy), true);

  /* -----------------------------------------------------
     Changing the order from the screen.

     There was no way to. The number decided, Setup's Sort order field was
     ignored for anything that had one, and the list could not be moved.
  ----------------------------------------------------- */
  const deptUi = readFileSync("components/modules/DepartmentCatalogPanel.tsx", "utf8");
  eq("a department can be dragged into place", /draggable\b/.test(deptUi), true);
  /* Only the handle drags. A draggable row is full of text boxes that
     then cannot have a word selected in them — the browser picks up the
     row instead of the text. */
  {
    /* The row itself must say draggable={false} and the grip must say
       draggable. Asserted as two facts in order rather than as one regex
       over a span of characters, which a tidy-up of the JSX would break
       without anything being wrong. */
    const row = deptUi.indexOf("draggable={false}");
    const grip = deptUi.indexOf('className="cs-grip"');
    eq("the row itself is not draggable, so its boxes stay selectable", row > 0, true);
    eq("and the handle, which is, comes after it", grip > row, true);
  }
  /* The arrows are gone, on request: two tiny triangles per row were
     clutter on the screen whose standing complaint is clutter. A phone
     still fires no drag events, so the way to order a list from one is
     the Order number in Setup — which is why that number has to WORK. */
  eq("there are no up and down arrows on the rows", /cs-nudge|▲|▼/.test(deptUi), false);
  eq("and the Order box is there for a phone, where nothing drags", /type its place in the Order box/.test(deptUi), true);
  /* Deliberately NOT on this screen: the class, the register number and
     the margin. They are definitions — set once and lived with — and
     having them here made the panel a wall of dropdowns above the only
     figures anybody opened the day to type. Changing a class also changes
     every day already closed against that department, which is not
     something to do by brushing a select on the screen where the day is
     keyed. */
  eq("there is no class dropdown anywhere a department is set up", /ClassSelect|<select/.test(deptUi), false);
  const setupUi = readFileSync("components/modules/DepartmentCatalogPanel.tsx", "utf8");
  eq("Setup is where taxed-or-not is set", /onSave\(\{ taxable: e\.target\.checked \}\)/.test(setupUi), true);
  eq("and where the register number is typed", /onSave\(\{ code \}\)/.test(setupUi), true);
  /* The Order box is a POSITION. As a raw sort key, typing 3 against a
     list numbered 10, 20, 40 sent the row to the top, and typing 2 beside
     another 2 did nothing anybody could see. */
  eq("and where the Order number is typed, as a position", /onSave\(\{ position: n \}\)/.test(setupUi), true);
  eq("the box shows where the row is, not a stored key", /position=\{i \+ 1\}/.test(setupUi), true);
  {
    const sr = readFileSync("app/api/setup/departments/route.ts", "utf8");
    eq("the server moves it there and renumbers the lot 1, 2, 3", /sortOrder: i \+ 1/.test(sr) && /async function moveTo/.test(sr), true);
    eq("under the store's lock, so two edits cannot interleave", /FOR UPDATE/.test(sr), true);
    eq("and a raw sort key can no longer be sent", /fields: \[[^\]]*"sortOrder"/.test(sr), false);
  }

  /* Setup lists departments, so a sheet line that was never made one
     could be given a class nowhere at all. Opening the editor brings them
     in — linked to a department of the same name where Setup already has
     one, because two Tobaccos is the drift this all set out to end. */
  eq("opening the editor brings a line that is not a department into Setup",
     /adopt: true/.test(deptUi), true);
  eq("the server does that, idempotently, on a POST and never on a read",
     /body\?\.adopt === true/.test(deptRoute2) && /departmentId: null/.test(deptRoute2), true);
  eq("and links to a namesake rather than making a second one",
     /byKey\.get\(key\)/.test(deptRoute2), true);
  /* The part that touches ten stores' closed books. A line with no
     department was taxed by its own flag: taxed meant the standard rate,
     not taxed meant exempt. The department it is given has to start from
     exactly that, or adopting would silently retax every day already
     closed. The route derives it the same way resolveSheetLine does. */
  eq("adoption starts a department from the tax the line already had",
     /line\.taxable \? "STANDARD" : "EXEMPT"/.test(deptRoute2), true);
  {
    const before = resolveSheetLine({ ...line("SALES", { taxable: true }), name: "Grocery", department: null });
    const after = resolveSheetLine({
      ...line("SALES", { taxable: true }),
      name: "Grocery",
      department: { name: "Grocery", taxClass: "STANDARD" },
    });
    eq("so a day closed before it is taxed the same after", [before.taxClass, after.taxClass], ["STANDARD", "STANDARD"]);
    const wasExempt = resolveSheetLine({ ...line("SALES", { taxable: false }), name: "Food", department: null });
    const nowExempt = resolveSheetLine({
      ...line("SALES", { taxable: false }),
      name: "Food",
      department: { name: "Food", taxClass: "EXEMPT" },
    });
    eq("and an untaxed one stays untaxed", [wasExempt.taxClass, nowExempt.taxClass], ["EXEMPT", "EXEMPT"]);
  }

  /* The whole list is sent, not "move this one up". A drag is a dozen
     small moves and a dropped one leaves the order silently wrong on one
     device and not the other. */
  /* A drag and the Order box are one call: this row, to that place. Two
     ways of asking and one way of ordering, so they cannot disagree. */
  eq("a drag says which row and where it was dropped", /position: i \+ 1 \}\)/.test(deptUi) && /onSave\(\{ position: n \}\)/.test(deptUi), true);
  eq("the server takes a whole list", /Array\.isArray\(body\?\.order\)/.test(deptRoute2), true);
  eq("and refuses one that is missing a line, has a duplicate, or names a stranger",
     /seen\.size !== lineIds\.length \|\| lineIds\.some\(\(id\) => !known\.has\(id\)\) \|\| seen\.size !== lines\.length/.test(deptRoute2), true);
  // Scoped to this store, so an id from another one is simply not in the map.
  eq("the lines it checks against are this store's only",
     /daySheetLine\.findMany\(\{\s*where: \{ storeId, section: "SALES", active: true \}/.test(deptRoute2), true);
  /* Written to the DEPARTMENT, which is the one row the close-out, Setup
     and Purchases all read. Two sort orders for one thing is two lists
     that drift apart. */
  eq("the order is written where all three screens read it",
     /tx\.department\.update\(\{ where: \{ id: departmentId \}, data: \{ sortOrder: order \} \}\)/.test(deptRoute2), true);
  /* 1, 2, 3 — the position in the list and nothing cleverer. Spaced by
     ten, the Order box in Setup read 10, 20, 30 and looked like it meant
     something else. */
  eq("a dragged list is numbered 1, 2, 3", /const order = i \+ 1;/.test(deptRoute2), true);
  /* Numbering only the sheet's departments left every other one sitting
     at whatever it had — usually 0 — so one drag on Daily sent every
     department NOT on the close-out to the top of Purchases. */
  eq("and every other department is renumbered too, so Purchases does not scramble",
     /notIn: onSheet[\s\S]*?sortOrder: lineIds\.length \+ i \+ 1 \}/.test(deptRoute2), true);
  /* In the order every screen shows them, not the order Postgres can sort
     a text column in — the rest of the chart turning alphabetical is a
     second surprise on top of the one that fixes. */
  eq("the rest keep register-number order rather than going alphabetical",
     /orderDepartments\(\s*await tx\.department\.findMany/.test(deptRoute2), true);
  const sheetLines = readFileSync("lib/modules/sheetLines.ts", "utf8");
  eq("and the close-out reads the department's order, not the line's own",
     /sortOrder: l\.order/.test(sheetLines), true);
  eq("and says what the day has bought into each department", /boughtToday/.test(buy), true);
  const deptSql = readFileSync("prisma/migrations/20261223130000_department_code_and_groups/migration.sql", "utf8");
  for (const col of ["code", "countsToDay", "negative"]) {
    eq(`a migration adds ${col}, and can be run twice`,
       deptSql.includes(`ADD COLUMN IF NOT EXISTS "${col}"`), true);
  }

  /* -----------------------------------------------------
     The register's own audit counters.

     Off the same terminal report the departments are keyed from: no-sales,
     errors, voids, safe drops, the cash the register thinks it holds.

     Recorded, never reconciled. A void is a sale that did not happen and a
     no-sale is a drawer that opened; putting either in a column would put
     every day out by its own audit trail. This is the check that says so —
     the temptation to "make the voids balance" is exactly the mistake.
  ----------------------------------------------------- */
  const counterSql = readFileSync("prisma/migrations/20261223140000_register_counters/migration.sql", "utf8");
  const COUNTERS = ["noSaleCount", "errorCount", "errorAmount", "voidCount", "safeDropCount", "safeDropAmount", "registerCash", "reportNumber"];
  for (const col of COUNTERS) {
    eq(`a migration adds ${col}, and can be run twice`,
       counterSql.includes(`ADD COLUMN IF NOT EXISTS "${col}"`), true);
  }
  eq("every counter defaults to nothing, so no day already closed moves",
     (counterSql.match(/DEFAULT (0|'')/g) ?? []).length, COUNTERS.length);

  const sheetSrc = readFileSync("app/api/daysheet/route.ts", "utf8");
  for (const col of COUNTERS.filter((c) => c !== "reportNumber")) {
    eq(`${col} is a figure the sheet will accept`, sheetSrc.includes(`"${col}"`), true);
  }
  eq("a count is stored whole, because a register reports eleven voids and not eleven point four",
     /WHOLE_FIELDS[^]*?"voidCount"/.test(sheetSrc), true);
  eq("and the report number is text, trimmed and capped",
     /reportNumber === "string"[^]*?\.trim\(\)\.slice\(0, 24\)/.test(sheetSrc), true);

  const sheetUi = readFileSync("components/modules/DaySheet.tsx", "utf8");
  /* The whole point of the counters is that they are NOT in the day's
     arithmetic. daySheetTotals is handed the lines and the three extras and
     nothing else, so the way this breaks is somebody adding a counter to
     what came in or went out by hand. */
  const totalsCall = sheetUi.slice(sheetUi.indexOf("daySheetTotals(shown"), sheetUi.indexOf("const sumOf"));
  eq("the totals call was found to check", totalsCall.length > 80, true);
  for (const col of COUNTERS) {
    eq(`${col} is kept out of the day's arithmetic`, totalsCall.includes(col), false);
  }
  eq("the audit strip is quiet until a counter has a figure on it",
     /audit\.length > 0 && \(/.test(sheetUi), true);
  eq("and the register's cash is only read against a drawer that was counted",
     /sheet\.registerCash > 0 && cashLine && countedCash > 0/.test(sheetUi), true);
}

/* ---------------------------------------------------------
   The Columns / Rows / Grid control is gone.

   It sat in the side bar of every screen and rearranged the close-out for
   one device. The owner called it useless and it was taken out, whole: the
   control, the key it saved under, the page-load script that restored it
   and the stylesheet that acted on it. All four, because leaving any one
   strands somebody: a device that had saved Rows, with the script still
   restoring it and no control left, would be in Rows for good.
--------------------------------------------------------- */
section("No panel arrangement control");

{
  const shell = readFileSync("components/lottery/AppShell.tsx", "utf8");
  const layoutTsx = readFileSync("app/layout.tsx", "utf8");
  const css = readFileSync("app/globals.css", "utf8");

  eq("the side bar offers no Columns / Rows / Grid", /panelToggle|PANEL_MODES|aria-label="Panel arrangement"/.test(shell), false);
  eq("nothing saves an arrangement any more", /tl\.panels/.test(shell), false);
  eq("a device that had saved one is not put back in it at page load", /tl\.panels|data-panels/.test(layoutTsx), false);
  eq("and the stylesheet has no arrangement left to be stuck in", /data-panels|\.panel-toggle/.test(css), false);
  // Sidebar / Dashboard is a different control and stays.
  eq("the Sidebar / Dashboard switch is still there", /className="layout-toggle" role="group" aria-label="Layout"/.test(shell), true);
}

/* ---------------------------------------------------------
   Two windows in flight at once.

   Monthly moves the month itself on first load — it lands on the newest one
   that has figures — so every windowed screen under it mounts asking for one
   month and is told to show another a moment later. Both requests run, and
   whichever answers last wins.

   That is not theoretical: it shipped. A September with a full close-out in
   it displayed "nothing recorded" whenever the empty October's answer came
   back second, and one panel could be left marked as holding a month it was
   no longer showing, which renders as "building the month" forever.

   Every fetch keyed to a date window has to abort on a change AND apply its
   answer only if that answer is still the window being asked about.
--------------------------------------------------------- */
section("Stale answers");

{
  const windowed = [
    "components/modules/ReportModule.tsx",
    "components/modules/monthly/MonthlyModule.tsx",
    "components/modules/monthly/FuelPanel.tsx",
    "components/modules/monthly/LotteryPanel.tsx",
    "components/modules/DaySheet.tsx",
  ];

  for (const f of windowed) {
    const src = readFileSync(f, "utf8");
    eq(`${f} aborts a request it no longer wants`, src.includes("new AbortController()"), true);
    eq(`${f} tears the request down on change`, /return\s*\(\)\s*=>\s*ac\.abort\(\)/.test(src), true);
    // The signal has to actually reach fetch, or the controller is decoration.
    eq(`${f} passes the signal to fetch`, /signal:\s*ac\.signal/.test(src), true);
    // And the screen has to know which window it is holding, so a late
    // answer for another one cannot be mistaken for the current figures.
    eq(`${f} records which window it is showing`, /setLoaded(Range|Date)?\(/.test(src), true);
  }
}

/* ---------------------------------------------------------
   A book that went back is still a book.

   A returned book leaves the inventory walk, and it used to leave the
   screen with it: every list filtered it out and the only way to see one
   was a "show all" checkbox on another panel. Nothing was lost from the
   database — it was lost from view, which to the person looking for it is
   the same thing.
--------------------------------------------------------- */
section("Returned books");

{
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "B1", gameNumber: "3001", gameName: "Alpha", price: 10, ticketCount: 60,
      totalValue: 600, status: "counter", vendingMachine: null, slot: 1,
      dateReceived: "2026-08-01", dateActivated: "2026-08-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, returnType: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const data = {
    commissionRate: 0.05,
    books: [
      // Part-sold, then what was left went back: 20 of 60 at $10 sold, $400 back.
      bk({ bookNumber: "P1", status: "returned", returnType: "partial", returnValue: 400,
           dateReturned: "2026-09-20", readings: { "2026-09-10": 20 } }),
      // Never activated, whole book back.
      bk({ bookNumber: "F1", gameNumber: "3002", gameName: "Bravo", price: 20, ticketCount: 30, totalValue: 600,
           status: "returned", returnType: "full", returnValue: null, dateActivated: null,
           dateReturned: "2026-09-25" }),
      // Still selling. Must not appear.
      bk({ bookNumber: "A1", readings: { "2026-09-15": 5 } }),
      // Sold out. Gone, but not returned.
      bk({ bookNumber: "S1", status: "sold", dateSoldOut: "2026-09-18" }),
    ],
    reportsByDate: {},
    settlements: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  /* -----------------------------------------------------
     A returned book belongs to the day it went back.

     Same rule the sold-out books already follow: from the next day it is
     off the shelf and has no business in the list, but on the day itself
     it is the row that explains why the inventory dropped. Without it the
     book simply stopped appearing and the only account of where it went
     was a figure in the Return Part line with nothing attached to it.
  ----------------------------------------------------- */
  const onCounter = counterBooks(data, "2026-09-20").map((b) => b.bookNumber);
  eq("the book that went back today is in today's list", onCounter.includes("P1"), true);
  eq("beside the ones still selling", onCounter.includes("A1"), true);
  const nextDay = counterBooks(data, "2026-09-21").map((b) => b.bookNumber);
  eq("and is gone again the next day", nextDay.includes("P1"), false);
  eq("while the live book stays", nextDay.includes("A1"), true);

  // One list, not two. A returned book keeps the place it was returned
  // from, the same way a sold-out one does.
  /* -----------------------------------------------------
     Exactly one list, never two.

     Nothing records where a book was returned FROM, so it is derived — and
     on real data the first attempt put one book on the counter AND in the
     safe on the same day, which is the same book counted twice on one
     screen and twice in any total built from them.
  ----------------------------------------------------- */
  const placesFor = (d: LotteryData, book: string, on: string) =>
    [
      counterBooks(d, on).some((b) => b.bookNumber === book) && "counter",
      vendingBooks(d, undefined, on).some((b) => b.bookNumber === book) && "vending",
      safeBooks(d, on).some((b) => b.bookNumber === book) && "safe",
    ].filter(Boolean);

  eq("a book that was selling goes back from the counter", placesFor(data, "P1", "2026-09-20"), ["counter"]);
  eq("and appears in nothing else", placesFor(data, "P1", "2026-09-20").length, 1);

  const fromMachine = {
    ...data,
    books: [bk({ bookNumber: "V1", status: "returned", returnType: "full", vendingMachine: 2,
                 dateReturned: "2026-09-22" })],
  } as unknown as LotteryData;
  eq("a book out of a machine goes back from vending", placesFor(fromMachine, "V1", "2026-09-22"), ["vending"]);

  // A book sent back straight out of the safe never reached a counter, so
  // the safe list is the only place its last day could appear.
  const fromSafe = {
    ...data,
    books: [bk({ bookNumber: "SF1", status: "returned", returnType: "full", dateActivated: null,
                 dateReturned: "2026-09-25" })],
  } as unknown as LotteryData;
  eq("a book never activated goes back from the safe", placesFor(fromSafe, "SF1", "2026-09-25"), ["safe"]);
  eq("and not on another day", safeBooks(fromSafe, "2026-09-26").length, 0);
  eq("asked without a date, the safe holds only what is in it", safeBooks(fromSafe).length, 0);

  /* -----------------------------------------------------
     Any day it was selling, not only the day it left.

     The old rule was "the day it was marked gone", which covered the last
     day and lost every other one: a book read on the 6th but not marked
     sold out until the 8th fell out of the 6th's list while those same
     sales still counted on the Report panel. Two screens, one day, two
     answers. On the real store that was $221 missing from one day's
     counter total, across four days of a single month.
  ----------------------------------------------------- */
  const lateMarked = {
    ...data,
    books: [bk({ bookNumber: "LM1", status: "sold", dateSoldOut: "2026-09-08",
                 readings: { "2026-09-06": 10, "2026-09-07": 25 } })],
  } as unknown as LotteryData;
  eq("a day it sold on lists it", counterBooks(lateMarked, "2026-09-06").length, 1);
  eq("so does the next one", counterBooks(lateMarked, "2026-09-07").length, 1);
  eq("and the day it was marked gone", counterBooks(lateMarked, "2026-09-08").length, 1);
  eq("a day it did nothing does not", counterBooks(lateMarked, "2026-09-09").length, 0);
  // The whole point: the list's total now equals what the Report panel says
  // about the same day, which is what it had stopped doing.
  eq("the list's takings equal the day's instant sales",
     totalDollarsForBooks(counterBooks(lateMarked, "2026-09-07"), "2026-09-07"),
     instantSalesTodayTotal(lateMarked, "2026-09-07"));

  // Returns are the same shape of thing, so they follow the same rule.
  eq("a returned book lists on a day it sold", counterBooks(data, "2026-09-10").some((b) => b.bookNumber === "P1"), true);

  /* -----------------------------------------------------
     Searching finds every book, whatever happened to it.

     The lists are deliberately scoped to a day; search must not be. Being
     told "not found" about a book sitting in the database is the worst
     possible answer, and it is the one somebody gets precisely when they
     are trying to work out where a book went.
  ----------------------------------------------------- */
  const panel = readFileSync("components/lottery/DailyPanels.tsx", "utf8");
  // Only the `?` arm — the `:` arm is the day's own list and is supposed to
  // be narrowed by location.
  const from = panel.indexOf("let b = searching");
  const searchBranch = panel.slice(from, panel.indexOf(": view ===", from));
  eq("the search branch was found to check", searchBranch.length > 40, true);
  eq("search reads every book", searchBranch.includes("data.books"), true);
  for (const scoped of ["counterBooks(", "vendingBooks(", "safeBooks("]) {
    eq(`and is not narrowed by ${scoped})`, searchBranch.includes(scoped), false);
  }

  const rows = returnedBooks(data);
  eq("only the books that went back are listed", rows.length, 2);
  eq("newest first", rows[0].bookNumber, "F1");
  eq("a book still selling is not a return", rows.some((r) => r.bookNumber === "A1"), false);
  eq("and neither is one that sold out", rows.some((r) => r.bookNumber === "S1"), false);

  const part = rows.find((r) => r.bookNumber === "P1")!;
  eq("a part return says it was partial", part.full, false);
  eq("it keeps what sold before it went", part.sold, 20);
  eq("and what that came to", part.soldValue, 200);
  eq("the credit is what was counted back", part.credit, 400);
  // Sold plus returned is the whole book, which is the arithmetic a manager
  // checks the paperwork against.
  eq("sold and returned account for the book", part.soldValue + part.credit, part.totalValue);

  const whole = rows.find((r) => r.bookNumber === "F1")!;
  eq("a whole-book return says so", whole.full, true);
  eq("nothing sold out of it", whole.sold, 0);
  // Nobody typed a credit, so the whole book is what went back — not zero,
  // which would read as a book that vanished for nothing.
  eq("an unstated credit is the whole book", whole.credit, 600);

  /* -----------------------------------------------------
     A book marked returned with no date still shows.

     A row with a missing date is a problem somebody can fix. A row that is
     silently not there is a book nobody can account for, which is exactly
     the complaint this screen exists to answer.
  ----------------------------------------------------- */
  const undated = {
    ...data,
    books: [bk({ bookNumber: "U1", status: "returned", returnType: "full", dateReturned: null })],
  } as unknown as LotteryData;
  eq("a return with no date is still listed", returnedBooks(undated).length, 1);
  eq("with its date left blank rather than guessed", returnedBooks(undated)[0].dateReturned, "");

  // And the other way: a date but no status is still a return.
  const datedOnly = {
    ...data,
    books: [bk({ bookNumber: "D1", status: "counter", dateReturned: "2026-09-01" })],
  } as unknown as LotteryData;
  eq("a date without the status is still a return", returnedBooks(datedOnly).length, 1);

  eq("no books at all is an empty list, not a crash",
     returnedBooks({ ...data, books: [] } as unknown as LotteryData).length, 0);
}

/* ---------------------------------------------------------
   Closing a day, as a sequence.

   Every piece of this existed already, as panels you could wander between
   in any order with nothing to say what was next or when you were done. A
   close-out is a procedure, not a dashboard.
--------------------------------------------------------- */
section("The close-out procedure");

{
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "C1", gameNumber: "4001", gameName: "Alpha", price: 10, ticketCount: 60,
      totalValue: 600, status: "counter", vendingMachine: null, slot: 1,
      dateReceived: "2026-10-01", dateActivated: "2026-10-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, returnType: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const rep = (date: string, over: Record<string, number | string | boolean | null> = {}) =>
    ({ date, grossSales: 0, cancels: 0, debits: 0, paysOnline: 0, paysInstant: 0,
       couponCash: 0, discounts: 0, beginOverride: null, dayStarted: false,
       closedAt: null,
       receivedReported: null, activatedReported: null,
       partialReturnReported: null, fullReturnReported: null, ...over });

  const base = {
    commissionRate: 0.05,
    vendingMachines: 1,
    books: [bk({ readings: { "2026-10-20": 12 } })],
    reportsByDate: { "2026-10-20": rep("2026-10-20") },
    settlements: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  /* -----------------------------------------------------
     A shop with no vending machine should not be walked through a vending
     step every night to confirm it still has no vending machine.
  ----------------------------------------------------- */
  eq("a counter-only store skips vending", stepsFor(base).map((s) => s.id).includes("vending"), false);
  eq("and still gets the rest", stepsFor(base).length, 4);
  eq("it starts at the report", stepsFor(base)[0].id, "report");
  eq("and finishes on the close", stepsFor(base)[stepsFor(base).length - 1].id, "close");

  const withMachine = { ...base, vendingMachines: 2 } as unknown as LotteryData;
  eq("a second machine brings the step back", stepsFor(withMachine).map((s) => s.id).includes("vending"), true);
  const withVendingBook = {
    ...base,
    books: [...base.books, bk({ bookNumber: "V1", status: "vending", vendingMachine: 1 })],
  } as unknown as LotteryData;
  eq("so does a book sitting in one", stepsFor(withVendingBook).map((s) => s.id).includes("vending"), true);

  // Every step says what it wants. A step that does not is a step somebody
  // has to work out, which is the thing the sequence exists to stop.
  for (const s of CLOSE_STEPS) {
    eq(`${s.id} says what to do`, s.instruction.length > 10, true);
    eq(`${s.id} has a label`, s.label.length > 0, true);
  }

  // Asking for a step that isn't there lands somewhere real rather than -1.
  eq("a dropped step resolves to the start", stepIndex(stepsFor(base), "vending"), 0);
  eq("and a present one resolves to itself", stepIndex(stepsFor(base), "counter"), 2);

  /* -----------------------------------------------------
     "Start End of Day" means a day with nothing on it.

     The flag alone was never enough to tell. A day can carry readings,
     typed report figures or books received without anybody having pressed
     the button, and offering to START a day with an afternoon's work in it
     reads as an app that has not been paying attention.
  ----------------------------------------------------- */
  const empty = {
    ...base,
    books: [bk({ readings: {} })],
    reportsByDate: {},
  } as unknown as LotteryData;
  eq("a day with nothing on it is new", dayHasWork(empty, "2026-10-20"), false);
  eq("and so is one whose report row is all zeroes",
     dayHasWork({ ...empty, reportsByDate: { "2026-10-20": rep("2026-10-20") } } as unknown as LotteryData, "2026-10-20"),
     false);

  // A reading is work.
  eq("a reading filed that day is work", dayHasWork(base, "2026-10-20"), true);
  eq("but not on a different day", dayHasWork(base, "2026-10-19"), false);

  // So is anything typed off the terminal report.
  const withFigure = { ...empty, reportsByDate: { "2026-10-20": rep("2026-10-20", { grossSales: 40 }) } } as unknown as LotteryData;
  eq("a figure typed off the report is work", dayHasWork(withFigure, "2026-10-20"), true);

  // A typed zero is somebody saying "none", which is still somebody having
  // looked — different from a box nobody has touched.
  const typedNone = { ...empty, reportsByDate: { "2026-10-20": rep("2026-10-20", { receivedReported: 0 }) } } as unknown as LotteryData;
  eq("a typed zero count is work", dayHasWork(typedNone, "2026-10-20"), true);
  const countedBegin = { ...empty, reportsByDate: { "2026-10-20": rep("2026-10-20", { beginOverride: 0 }) } } as unknown as LotteryData;
  eq("and so is a counted begin of zero", dayHasWork(countedBegin, "2026-10-20"), true);

  // And so is anything that happened to a book.
  for (const field of ["dateReceived", "dateActivated", "dateReturned", "dateSoldOut"] as const) {
    const moved = {
      ...empty,
      books: [bk({ readings: {}, dateReceived: null, dateActivated: null, [field]: "2026-10-20" } as unknown as Partial<LotteryBook>)],
    } as unknown as LotteryData;
    eq(`a book with ${field} on that day is work`, dayHasWork(moved, "2026-10-20"), true);
  }

  // The flag still counts on its own, for a day somebody opened and left.
  const opened = {
    ...empty,
    reportsByDate: { "2026-10-20": rep("2026-10-20", { dayStarted: true }) },
  } as unknown as LotteryData;
  eq("a day somebody opened and left is work", dayHasWork(opened, "2026-10-20"), true);

  /* -----------------------------------------------------
     A closed day is the most finished a day gets.

     Offering to START it is the one thing the screen must never do, and
     "started" alone could not tell: a day keyed, closed and reloaded came
     back looking new unless the flag happened to be set.
  ----------------------------------------------------- */
  const shut = {
    ...empty,
    reportsByDate: { "2026-10-20": rep("2026-10-20", { closedAt: "2026-10-20T21:06:00.000Z" }) },
  } as unknown as LotteryData;
  eq("a closed day is never new", dayHasWork(shut, "2026-10-20"), true);
  eq("closing one day does not touch the next", dayHasWork(shut, "2026-10-21"), false);

  // The close has to survive the round trip, or the band never shows again.
  {
    const ser = readFileSync(join(findRoot(), "lib/lottery/serialize.ts"), "utf8");
    eq("the report row carries closedAt out of the database",
       /closedAt:\s*r\.closedAt/.test(ser), true);

    const route = readFileSync(join(findRoot(), "app/api/lottery/report/route.ts"), "utf8");
    eq("closing stamps a time", /closed === true/.test(route), true);
    eq("and re-opening clears it", /closed === false/.test(route), true);

    const store = readFileSync(join(findRoot(), "lib/lottery/store.ts"), "utf8");
    eq("the store sends the close to the server", /saveReport\(date, \{\}, true, closed\)/.test(store), true);
    eq("and hands closeDay to the screen", /\n    closeDay,/.test(store), true);

    const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");
    eq("the close step records the close rather than only toasting",
       /actions\.closeDay\(selectedDate\)/.test(app), true);
    eq("and a closed day says so", /day-closed/.test(app), true);
  }

  /* -----------------------------------------------------
     What the close step has to say.

     A book nobody counted is indistinguishable from a book that sold
     nothing, and the difference is real money. That is the whole reason
     this check exists.
  ----------------------------------------------------- */
  const counted = closeDayCheck(base, "2026-10-20");
  eq("a counted day is clean", counted.clean, true);
  eq("with nothing outstanding", counted.missingReadings.length, 0);

  const uncounted = {
    ...base,
    books: [bk({ readings: {} })],
  } as unknown as LotteryData;
  eq("a book nobody counted is named", closeDayCheck(uncounted, "2026-10-20").missingReadings.length, 1);
  eq("and the day is not clean", closeDayCheck(uncounted, "2026-10-20").clean, false);

  /* -----------------------------------------------------
     A blank box is not a disagreement.

     Somebody who has not got to a figure yet is in a different position
     from somebody whose figure disagrees with the scan, and dressing the
     first up as the second is how a warning stops being worth reading.
  ----------------------------------------------------- */
  eq("an untyped count raises nothing", closeDayCheck(base, "2026-10-20").mismatches.length, 0);

  const saysTwo = {
    ...base,
    reportsByDate: { "2026-10-20": rep("2026-10-20", { receivedReported: 2 }) },
  } as unknown as LotteryData;
  const m = closeDayCheck(saysTwo, "2026-10-20").mismatches;
  eq("a figure that disagrees is raised", m.length, 1);
  eq("naming what disagrees", m[0].what, "Books received");
  eq("what the paper says", m[0].reported, 2);
  eq("and what was actually scanned", m[0].counted, 0);

  // Agreeing is not a mismatch, and zero typed against zero counted agrees.
  const saysZero = {
    ...base,
    reportsByDate: { "2026-10-20": rep("2026-10-20", { receivedReported: 0 }) },
  } as unknown as LotteryData;
  eq("a typed zero against nothing scanned agrees", closeDayCheck(saysZero, "2026-10-20").mismatches.length, 0);
  eq("so that day is clean", closeDayCheck(saysZero, "2026-10-20").clean, true);
}

/* ---------------------------------------------------------
   The sequence belongs to closing a day, not to looking at one.

   It shipped defaulting to the wizard with nothing resetting it on a date
   change, so every started day opened as a close-out procedure — including
   one from weeks ago somebody only wanted to read, parked on whichever
   step they last touched. Three source facts, each of which on its own
   brings that back.
--------------------------------------------------------- */
section("Sequence scope");

{
  const app = readFileSync("components/lottery/LotteryApp.tsx", "utf8");

  // Review is the default. The wizard is something you enter on purpose.
  eq("the day opens in review, not the wizard", /useState<"steps" \| "all">\("all"\)/.test(app), true);

  // Changing the date drops out of it, and back to the first step — a
  // half-walked close-out must not follow you to another day.
  const dateChange = app.slice(app.indexOf("const setSelectedDate"), app.indexOf("const setSelectedDate") + 900);
  eq("the date change was found to check", dateChange.length > 200, true);
  eq("moving day leaves the sequence", dateChange.includes('setDayMode("all")'), true);
  eq("and resets it to the first step", dateChange.includes('setStepId("report")'), true);

  // Start End of Day is what enters it. If nothing calls this, the button
  // stops meaning what it says.
  eq("there is a way to enter the sequence", app.includes("const enterSequence"), true);
  // Both ways into a day enter it — with a scanner, and by hand. If
  // neither did, the button would stop meaning what it says.
  const onStart = app.slice(app.indexOf("onStart={() =>"), app.indexOf("onReceive={() =>"));
  eq("the start handlers were found to check", onStart.length > 100, true);
  eq("starting the day enters the sequence", onStart.includes('enterSequence("report")'), true);
  // Leaving the landing is part of entering. Without it, Back then "Carry
  // on with the day" was a dead button on an already-started day, because
  // startDay is a no-op there and nothing else moved.
  const enter = app.slice(app.indexOf("const enterSequence"), app.indexOf("const goToStep"));
  eq("entering the sequence leaves the landing", enter.includes("setForceLanding(false)"), true);
  /* Entering by hand leaves the landing too — but it does NOT enter the
     sequence. Manual is its own mode: the sequence exists to order a scan,
     and somebody typing End numbers off a rack wants the report, the books
     and the safe in front of them at once. */
  eq("entering by hand leaves the landing too", onStart.includes("setForceLanding(false)"), true);
  eq("but it does not start the guided walk", onStart.includes('enterSequence("counter")'), false);
  eq("it opens the day whole instead", /onStartManual=\{\(\) => \{[^]*?setDayMode\("all"\)/.test(onStart), true);
}

/* ---------------------------------------------------------
   Keying an invoice.

   Almost nothing on a purchase form should have to be typed twice: cost and
   the department's margin give the shelf price, the lines give the invoice
   total, and the total gives the payment. The figures below are a real
   invoice — $299.98 of taxable stock at 30%, settled $125 cash and $174.98
   by check.
--------------------------------------------------------- */
section("Invoices");

{
  /* -----------------------------------------------------
     Margin, not markup.

     The trade quotes the share of the SELLING price it keeps, so cost is
     divided by what is left rather than multiplied by the margin. Getting
     it backwards misprices every shelf in the store by a fifth, and both
     answers look plausible on their own.
  ----------------------------------------------------- */
  eq("cost at a margin gives the shelf price", retailFromCost(299.98, 0.3), 428.54);
  eq("which is not the markup answer", retailFromCost(299.98, 0.3) === round2(299.98 * 1.3), false);
  eq("no margin is no mark-on", retailFromCost(299.98, 0), 299.98);
  eq("nothing bought has no shelf price", retailFromCost(0, 0.3), 0);
  // A margin of 1 would be a divide by zero; 99% is as far as it goes.
  eq("an impossible margin does not divide by zero", Number.isFinite(retailFromCost(100, 1)), true);

  // And back the other way, for a line somebody prices by hand.
  const m = marginFromRetail(299.98, 428.54);
  eq("a hand-priced line reports its own margin", m !== null && Math.round(m * 1000) / 1000, 0.3);
  eq("selling at cost is no margin", marginFromRetail(100, 100), 0);
  // A shelf price under cost is a loss, and is reported as one rather than
  // clamped to zero — that is a figure somebody needs to see.
  eq("selling under cost reports a loss", marginFromRetail(100, 80), -0.25);
  eq("and nothing to sell has no margin at all", marginFromRetail(100, 0), null);

  // The invoice adds up, and reports what the whole of it makes.
  const lines = [
    { cost: 299.98, retail: 428.54 },
    { cost: 100, retail: 125 },
  ];
  const t = purchaseTotals(lines);
  eq("the invoice totals its lines at cost", t.cost, 399.98);
  eq("and at retail", t.retail, 553.54);
  eq("with a blended margin across the lot",
     t.margin !== null && Math.round(t.margin * 10000) / 10000, Math.round(((553.54 - 399.98) / 553.54) * 10000) / 10000);

  /* -----------------------------------------------------
     What is still owed.

     An invoice is routinely part cash and part check. Nothing is refused
     on the strength of the figure — leaving it on account is a real thing
     — but an invoice quietly settled for the wrong amount only surfaces
     against a vendor statement months later.
  ----------------------------------------------------- */
  const none = { paidCash: 0, paidCard: 0, paidCheck: 0, paidEft: 0 };
  eq("the whole invoice in cash settles it", owing(299.98, { ...none, paidCash: 299.98 }), 0);
  eq("split two ways it still settles", owing(299.98, { ...none, paidCash: 125, paidCheck: 174.98 }), 0);
  eq("and the split adds to the invoice", paidTotal({ ...none, paidCash: 125, paidCheck: 174.98 }), 299.98);
  eq("left on account, the whole of it is owed", owing(299.98, none), 299.98);
  eq("part paid leaves the rest owed", owing(299.98, { ...none, paidCash: 100 }), 199.98);
  eq("overpaying reads as negative", owing(100, { ...none, paidCard: 120 }), -20);
  eq("a rounding difference is not a debt", owing(299.98, { ...none, paidCash: 299.984 }), 0);
  eq("all four tenders count", paidTotal({ paidCash: 1, paidCard: 2, paidCheck: 3, paidEft: 4 }), 10);
}

/* ---------------------------------------------------------
   The way out of a started day.

   There has always been a back button — inside the tab row, which is
   display:none above 1100px. So on every desktop, starting a day was a
   one-way door, and the control that was supposed to prevent that was
   sitting in markup nobody could see.
--------------------------------------------------------- */
section("Getting back out");

{
  const css = readFileSync("app/globals.css", "utf8");
  const app = readFileSync("components/lottery/LotteryApp.tsx", "utf8");
  const shell = readFileSync("components/lottery/Shell.tsx", "utf8");

  // The narrow-screen one still exists.
  eq("the tab row still carries a back button", shell.includes('className="tab-back-btn"'), true);
  // And the wide screen has its own, outside the row that gets hidden.
  eq("the desktop toolbar carries one too", app.includes("daybar-back"), true);
  eq("and the stylesheet knows about it", css.includes(".daybar-back"), true);

  // Both have to actually do something. The flag was read in one place and
  // set in another, and a grep that missed the capital letter nearly had me
  // report it as dead.
  eq("the back control sets the flag", (app.match(/setForceLanding\(true\)/g) ?? []).length >= 2, true);
  eq("and the flag is what decides the view", app.includes("!forceLanding"), true);
  // Changing day has to clear it, or every later day opens on the landing.
  eq("picking another day clears it", app.includes("setForceLanding(false)"), true);

  // Having gone back, the screen must not claim the day never started.
  eq("the landing knows whether the day is open", shell.includes("started ?"), true);
}

/* ---------------------------------------------------------
   A fuel delivery, grade by grade.

   The numbers below are a real bill of lading, keyed off the paper: 7,600
   gross of regular correcting to 7,483 net at $29,072.95, and 1,000 gross
   of diesel correcting to 989 net at $5,513.71 with $142.35 of tax and
   freight on it. If the arithmetic here does not reproduce the figures the
   jobber printed, it is wrong — whatever it looks like on screen.
--------------------------------------------------------- */
section("Fuel deliveries");

{
  const reg = { grade: "REG", grossGallons: 7600, netGallons: 7483, amount: 29072.95, taxFreight: 0 };
  const dsl = { grade: "DSL", grossGallons: 1000, netGallons: 989, amount: 5513.71, taxFreight: 142.35 };

  const r = lineFigures(reg);
  const d = lineFigures(dsl);
  const to6 = (n: number | null) => (n === null ? null : Math.round(n * 1_000_000) / 1_000_000);

  eq("regular prices to the bill's per-gallon", to6(r.perGallon), 3.8852);
  eq("and carries nothing on top of it", r.taxFreight, 0);
  eq("so its landed cost is the same figure", to6(r.totalPerGallon), 3.8852);

  eq("diesel's fuel alone prices to the bill", to6(d.perGallon), 5.575035);
  eq("the tax and freight on it price out too", to6(d.taxPerGallon), 0.143933);
  eq("and the landed gallon is the two together", to6(d.totalPerGallon), 5.718969);
  eq("diesel totals what the bill says", Math.round(d.total * 100) / 100, 5656.06);

  /* -----------------------------------------------------
     Per NET, never per gross.

     The jobber prices temperature-corrected gallons and bills for those.
     Dividing by gross would understate the cost of every gallon the store
     actually paid for — on this diesel line, by a cent and a half.
  ----------------------------------------------------- */
  eq("gross less net is the temperature correction", d.shrink, 11);
  eq("dividing by gross would read lower", 5513.71 / 1000 < (d.perGallon ?? 0), true);

  const load = deliveryTotals([reg, dsl]);
  eq("the load's gross is both lines", load.grossGallons, 8600);
  eq("its net is both lines", load.netGallons, 8472);
  eq("and it totals what the bill totals", Math.round(load.total * 100) / 100, 34729.01);
  eq("the load's landed cost is its total over its net", to6(load.perGallon), to6(34729.01 / 8472));

  // Nothing to divide by is not a gallon that cost nothing.
  const empty = lineFigures({ grade: "REG", grossGallons: 0, netGallons: 0, amount: 0, taxFreight: 0 });
  eq("a line with no gallons has no price per gallon", empty.perGallon, null);
  eq("rather than a price of zero", empty.perGallon === 0, false);
  eq("and an empty load has none either", deliveryTotals([]).perGallon, null);

  // A payment that does not cover the load is only ever found months later
  // against a jobber statement, so it is said on the day.
  eq("a payment that matches leaves no gap", paymentGap(34729.01, 34729.01), 0);
  eq("a rounding difference is not a gap", paymentGap(34729.01, 34729.014), 0);
  eq("underpaying shows as short", Math.round(paymentGap(34729.01, 30000) * 100) / 100, -4729.01);
  eq("overpaying shows as over", Math.round(paymentGap(100, 120) * 100) / 100, 20);

  /* -----------------------------------------------------
     What the last gallon in cost.

     The latest delivery of that grade, not an average of the tank: an
     average needs an opening cost this app has never had, and inventing one
     would be inventing the most important figure on the screen.
  ----------------------------------------------------- */
  const history = [
    { date: "2026-09-10", lines: [{ grade: "REG", grossGallons: 5000, netGallons: 5000, amount: 19000, taxFreight: 0 }] },
    { date: "2026-09-30", lines: [reg, dsl] },
    { date: "2026-09-20", lines: [{ grade: "REG", grossGallons: 4000, netGallons: 4000, amount: 15000, taxFreight: 0 }] },
  ];
  eq("the newest drop sets the cost, whatever order the rows arrive in",
     to6(lastCostPerGallon(history, "REG")?.perGallon ?? null), 3.8852);
  eq("and it says which day that was", lastCostPerGallon(history, "REG")?.date, "2026-09-30");
  eq("diesel reads off its own line", to6(lastCostPerGallon(history, "DSL")?.perGallon ?? null), 5.718969);
  eq("a grade that has never been delivered has no cost", lastCostPerGallon(history, "MID"), null);

  // Two compartments of one grade on one truck is one price, not two.
  const split = [
    { date: "2026-09-30", lines: [
      { grade: "REG", grossGallons: 4000, netGallons: 4000, amount: 16000, taxFreight: 0 },
      { grade: "REG", grossGallons: 2000, netGallons: 2000, amount: 9000, taxFreight: 0 },
    ] },
  ];
  eq("two compartments of a grade average into one landed cost",
     to6(lastCostPerGallon(split, "REG")?.perGallon ?? null), to6(25000 / 6000));

  // A delivery with no gallons of that grade is not the latest delivery of it.
  const zero = [
    { date: "2026-09-30", lines: [{ grade: "REG", grossGallons: 0, netGallons: 0, amount: 0, taxFreight: 0 }] },
    { date: "2026-09-10", lines: [{ grade: "REG", grossGallons: 5000, netGallons: 5000, amount: 19000, taxFreight: 0 }] },
  ];
  eq("an empty line does not become the latest price", lastCostPerGallon(zero, "REG")?.date, "2026-09-10");

  /* -----------------------------------------------------
     Mid grade comes out of a dispenser, not out of the ground.

     It is blended at the pump from the regular and premium tanks, so a
     forecourt selling three gasolines still holds two. Offering a mid-grade
     tank to stick, or a mid-grade line on a bill of lading, is offering to
     record a figure that cannot be true. The pump still sells it, which is
     why only the buy side is cut back.
  ----------------------------------------------------- */
  eq("mid grade is still something you can sell", FUEL_GRADES.some(([g]) => g === "MID"), true);
  eq("but never something you can stock", TANK_GRADES.some(([g]) => g === "MID"), false);
  eq("the tanks are regular, premium and diesel", TANK_GRADES.map(([g]) => g), ["REG", "PRE", "DSL"]);

  // 87 / 89 / 93 blends straight: (89 - 87) / (93 - 87).
  /* The blend is the store's, not a constant.
     Mid grade is not a product anybody buys — there is no mid tank and no
     mid delivery. It is regular and premium mixed at the pump, so every
     gallon of it drains two tanks and costs what those two cost, and which
     two-thirds depends on the octanes a forecourt posts and on its
     jobber's recipe. A real Florida station runs 65 regular to 35 premium;
     87/89/93 blends a third. Hard-coding either is right for one store. */
  eq("a store's own blend is used", to6(midDraw(100, 0.35).PRE), 35);
  eq("and the rest comes out of regular", to6(midDraw(100, 0.35).REG), 65);
  eq("a blended gallon costs what that store's parts cost",
     to6(midCostPerGallon(3, 4, 0.35) ?? 0), to6(3 * 0.65 + 4 * 0.35));

  /* Neither end of the range is a blend, and a mid tank drawing nothing
     from premium would cost the store the whole difference between the two
     on every gallon — quietly, for as long as nobody noticed. So an
     impossible figure falls back to the octane one rather than being used. */
  eq("a share of nothing is not a blend", to6(midPremiumShare(0)), to6(1 / 3));
  eq("nor is a share of everything", to6(midPremiumShare(1)), to6(1 / 3));
  eq("nor is a negative one", to6(midPremiumShare(-0.2)), to6(1 / 3));
  eq("nor a missing one", to6(midPremiumShare(null)), to6(1 / 3));
  eq("nor a nonsense one", to6(midPremiumShare(Number.NaN)), to6(1 / 3));
  eq("a real one is kept", to6(midPremiumShare(0.35)), 0.35);

  // The two halves a screen shows, which must add to the whole.
  eq("the two halves are shown as percents", midBlendPercents(0.35), { regular: 65, premium: 35 });
  eq("and they add up", midBlendPercents(0.333333).regular + midBlendPercents(0.333333).premium, 100);

  // Unasked, nothing changes: the default is still the 87/89/93 figure.
  eq("a mid gallon is a third premium", to6(MID_PREMIUM_SHARE), to6(1 / 3));
  eq("so 300 mid gallons came out of regular", to6(midDraw(300).REG), 200);
  eq("and out of premium", to6(midDraw(300).PRE), 100);
  eq("and the two halves put the gallons back", to6(midDraw(417.5).REG + midDraw(417.5).PRE), 417.5);

  // $3.00 regular and $3.60 premium make a $3.20 mid.
  eq("a blended gallon costs what its parts cost", to6(midCostPerGallon(3, 3.6)), 3.2);
  eq("half a blend priced is not a price", midCostPerGallon(3, null), null);
  eq("either half", midCostPerGallon(null, 3.6), null);

  /* -----------------------------------------------------
     Gallons are not a cost.

     Onestop's 8 Oct drop was keyed as 8,500 gallons with no dollars on it,
     which is what happens while the bill of lading is still in the truck.
     Dividing that out gave $0.00 a gallon — not "unknown", a real zero —
     and $0.00 a gallon turned every dollar of fuel on the forecourt into
     gross profit. $121,673.51 of it, on one store, in one month.
  ----------------------------------------------------- */
  eq("a priced delivery has a cost per gallon", to6(costPerGallonDelivered(34000, 8500)), 4);
  eq("gallons with no dollars on them have none", costPerGallonDelivered(0, 8500), null);
  eq("and neither do dollars with no gallons", costPerGallonDelivered(34000, 0), null);
  eq("nor a credit note", costPerGallonDelivered(-100, 8500), null);

  // The month costs the gallons it pumped, and a store with no register
  // feed pumps them onto the close-out sheet.
  {
    const summary = readFileSync(join(findRoot(), "app/api/reports/summary/route.ts"), "utf8");
    eq("fuel gallons sold count the close-out sheet, not just the register",
       /fuelGallonsSold = sum\(daily\.map\(\(d\) => d\.fuelGallons\)\)/.test(summary), true);
    eq("and the sheet's gallons win the same way its money does",
       /entered\(sheetFuelGalByDate\.get\(date\), posGallons\)/.test(summary), true);
    eq("the cost basis asks what the fuel cost, not whether it arrived",
       /costPerGallonDelivered\(fuelCost, fuelGallonsIn\)/.test(summary), true);

    const month = readFileSync(join(findRoot(), "app/api/reports/fuel-month/route.ts"), "utf8");
    eq("a delivered grade with no tank still carries its cost",
       /for \(const grade of buyByGrade\.keys\(\)\)/.test(month), true);

    const form = readFileSync(join(findRoot(), "components/modules/FuelDelivery.tsx"), "utf8");
    eq("the delivery form offers tank grades only", /TANK_GRADES\.map/.test(form), true);
    eq("and keeps a saved grade it no longer offers", /else lines\.push\(l\)/.test(form), true);

    const setup = readFileSync(join(findRoot(), "components/modules/ShiftModule.tsx"), "utf8");
    eq("the tank picker offers tank grades only", /TANK_GRADES\.map/.test(setup), true);
  }

  /* -----------------------------------------------------
     The header roll-up is derived, never accepted.

     Every report in the app already totals fuel off the FuelPurchase
     header. If the route took those totals from the request instead of
     recomputing them from the lines, a delivery could be saved whose
     header said one thing and whose lines said another — and the two
     screens reading them would disagree with no way to tell which was
     right.
  ----------------------------------------------------- */
  const fuelRoute = readFileSync("app/api/daily/fuel-purchases/route.ts", "utf8");
  eq("the route derives the header from the lines", /\.\.\.header\(lines\)/.test(fuelRoute), true);
  for (const f of ["grossGallons", "netGallons", "amount"]) {
    eq(`and never takes ${f} off the request`, new RegExp(`${f}:\\s*num\\(b\\.`).test(fuelRoute), false);
  }
  // Writes are scoped to the session's store, so an id from elsewhere finds
  // nothing rather than being edited.
  eq("edits are scoped to the store", (fuelRoute.match(/storeId: session\.storeId/g) ?? []).length >= 4, true);

  eq("a grade's name is spelled out", gradeName("DSL"), "Diesel");
  eq("and one nobody mapped is left as it came", gradeName("E85"), "E85");
}

/* ---------------------------------------------------------
   Chart colours.

   A series colour only has one job: to be told apart from the one next to
   it. Chosen for a white page they go muddy on navy, and two muddy colours
   stop being two colours — which is a fault nobody notices until somebody
   cannot read their own fuel chart at night.
--------------------------------------------------------- */
section("Chart colours");

{
  const css = readFileSync("app/globals.css", "utf8");
  const night = css.slice(css.indexOf("   NIGHT THEME"));
  eq("the night theme was found to check", night.length > 1000, true);

  const dayTokens = [...css.slice(0, css.indexOf("   NIGHT THEME")).matchAll(/--chart-(\d):\s*(#[0-9A-Fa-f]{6})/g)];
  eq("the day theme defines a set of series colours", dayTokens.length >= 4, true);

  for (const [, n] of dayTokens) {
    eq(`the night theme defines --chart-${n} too`, new RegExp(`--chart-${n}:`).test(night), true);
  }

  // Every one of them has to differ from every other, in both themes. Two
  // tokens that happen to hold the same value are one colour wearing two
  // names, and a stacked bar drawn in it has a band nobody can see.
  const distinct = (block: string, label: string) => {
    const vals = [...block.matchAll(/--chart-\d:\s*(#[0-9A-Fa-f]{6})/g)].map((m) => m[1].toLowerCase());
    eq(`${label} series colours are all different`, new Set(vals).size, vals.length);
  };
  distinct(css.slice(0, css.indexOf("   NIGHT THEME")), "day");
  distinct(night, "night");

  // The panels name tokens rather than hard-coded colours, or a theme would
  // only reach half of them.
  for (const f of ["components/modules/monthly/FuelPanel.tsx", "components/modules/monthly/LotteryPanel.tsx", "components/modules/monthly/panels.tsx"]) {
    const src = readFileSync(f, "utf8");
    const literals = [...src.matchAll(/colour:\s*"(#[0-9A-Fa-f]{3,8})"/g)];
    eq(`${f} uses tokens, not literal colours`, literals.length, 0);
  }
}

/* ---------------------------------------------------------
   Counting the safe, the change and the check drawer.
--------------------------------------------------------- */
section("What the store is holding");

{
  // A real till float: two hundreds, a fifty, six twenties, four tens, five
  // fives, a two and eleven ones.
  const bills = { bill100: 2, bill50: 1, bill20: 6, bill10: 4, bill5: 5, bill2: 1, bill1: 11 };
  eq("bills add up to their face value", billTotal(bills), 200 + 50 + 120 + 40 + 25 + 2 + 11);
  eq("an uncounted safe is nothing", billTotal({}), 0);
  eq("and a denomination nobody has is nothing", billTotal({ bill100: 0 }), 0);

  /* -----------------------------------------------------
     The reason coins are summed in cents.

     Seven quarters, three dimes, five nickels and eleven pennies is $2.41.
     Added up as dollars in binary floating point it comes to
     2.4099999999999997 — a drawer three ten-thousandths of a cent short,
     which is a discrepancy somebody goes looking for and never finds.
     Multiplying in whole cents and dividing once at the end is exact.
  ----------------------------------------------------- */
  const awkward = { coin25: 7, coin10: 3, coin5: 5, coin1: 11 };
  const naive = awkward.coin25 * 0.25 + awkward.coin10 * 0.1 + awkward.coin5 * 0.05 + awkward.coin1 * 0.01;
  eq("added up in dollars, that drawer does not come out right", naive === 2.41, false);
  eq("counted in cents, it does", coinTotal(awkward), 2.41);
  eq("a dime is ten cents, not nine and a bit", coinTotal({ coin10: 3 }), 0.3);
  eq("and a drawer of everything is exact", coinTotal({ coin100: 3, coin50: 2, coin25: 7, coin10: 9, coin5: 6, coin1: 43 }),
     3 + 1 + 1.75 + 0.9 + 0.3 + 0.43);

  // Bills and coins never share a key, so one cannot leak into the other.
  eq("a bill count is not a coin count", coinTotal(bills), 0);
  eq("and a coin count is not a bill count", billTotal({ coin25: 40 }), 0);

  /* -----------------------------------------------------
     The check drawer holds CHECKS, not cash.

     Cashing a check for a customer puts paper IN the drawer; taking them
     to the bank takes paper OUT. The first cut recorded only one direction
     and subtracted it, so the balance could only ever fall — on a real
     store's own figures (6,428 counted, then 2,413 and 10,394 cashed) it
     read MINUS $6,379 after two days, and nothing in the code complained.
     The numbers below are those figures.
  ----------------------------------------------------- */
  const cd = (
    date: string,
    checksIn: number,
    checksBanked = 0,
    override: number | null = null,
    checkCommission = 0
  ) => ({ date, checkOpeningOverride: override, checksIn, checksBanked, checkCommission });

  const real = [
    cd("2026-09-28", 0, 0, 6428),
    cd("2026-09-30", 2413, 0, null, 81),
    cd("2026-10-01", 10394, 0, null, 365),
  ];

  eq("the first day opens on what was counted", checkDrawer(real, "2026-09-28").opening, 6428);
  eq("and is not carried from anywhere", checkDrawer(real, "2026-09-28").carried, false);
  eq("cashing a check puts it in the drawer", checkDrawer(real, "2026-09-30").remaining, 6428 + 2413);
  eq("the next day opens on that", checkDrawer(real, "2026-10-01").opening, 8841);
  eq("and it keeps filling", checkDrawer(real, "2026-10-01").remaining, 8841 + 10394);
  eq("which is never a negative drawer", checkDrawer(real, "2026-10-01").impossible, false);

  // The fee is income. The paper in the drawer is worth its face value, so
  // netting the fee off the balance would understate what is in it.
  eq("the fee is carried", checkDrawer(real, "2026-10-01").commission, 365);
  eq("but it does not move the drawer", checkDrawer(real, "2026-10-01").remaining, 19235);

  // Banking them is the other direction, and the only thing that empties it.
  const banked = [...real, cd("2026-10-02", 0, 19235)];
  eq("banking the checks takes them out", checkDrawer(banked, "2026-10-02").remaining, 0);
  eq("and a part deposit leaves the rest",
     checkDrawer([...real, cd("2026-10-02", 0, 9235)], "2026-10-02").remaining, 10000);
  eq("a day can cash some and bank some", checkDrawer([cd("2026-10-01", 500, 200, 1000)], "2026-10-01").remaining, 1300);

  /* -----------------------------------------------------
     A drawer cannot hold less than no checks.

     Whatever the figures say, a negative balance means something went in
     the wrong box — worth saying on the screen rather than printing an
     impossible number, which is how the original fault survived until
     somebody happened to look at it.
  ----------------------------------------------------- */
  const overBanked = [cd("2026-10-01", 100, 900, 0)];
  eq("banking more than the drawer holds is flagged", checkDrawer(overBanked, "2026-10-01").impossible, true);
  eq("and the figure is still shown rather than hidden", checkDrawer(overBanked, "2026-10-01").remaining, -800);
  eq("an ordinary day is not flagged", checkDrawer(real, "2026-09-30").impossible, false);
  eq("and neither is an exactly empty one", checkDrawer(banked, "2026-10-02").impossible, false);

  // A day with no sheet yet still knows what it inherits.
  const unopened = checkDrawer(real, "2026-10-09");
  eq("a day with no sheet opens on the last balance", unopened.opening, 19235);
  eq("with nothing against it", unopened.checksIn, 0);
  eq("and nothing taken out", unopened.checksBanked, 0);
  eq("and says the figure was carried", unopened.carried, true);

  // A recount mid-stream takes over, and the days after it follow.
  const recounted = [...real, cd("2026-10-02", 0, 0, 20000)];
  eq("a recount overrides what was carried", checkDrawer(recounted, "2026-10-02").opening, 20000);
  eq("and is not marked as carried", checkDrawer(recounted, "2026-10-02").carried, false);
  eq("the days after it follow the new balance",
     checkDrawer([...recounted, cd("2026-10-03", 500)], "2026-10-03").opening, 20000);

  // Rows out of order in the database must not change the answer, and
  // tomorrow cannot reach back into today.
  eq("the walk sorts by date rather than trusting the row order",
     checkDrawer([...real].reverse(), "2026-10-01").opening, 8841);
  eq("tomorrow does not affect today", checkDrawer(real, "2026-09-30").remaining, 8841);

  eq("an empty drawer history opens on nothing", checkDrawer([], "2026-10-01").opening, 0);
  eq("and is not carried from anywhere", checkDrawer([], "2026-10-01").carried, false);
}

/* ---------------------------------------------------------
   1a20c2. Closing the day: what happened to the uncounted books
--------------------------------------------------------- */
section("Close of day");

{
  // A book nobody counted and a book that sold nothing are identical in the
  // data — both have no reading — and the difference is real money. The
  // close-of-day check now asks, and the two answers have to land as
  // genuinely different numbers or asking was pointless.
  const bk = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "B1", gameNumber: "1001", gameName: "Test", price: 10, ticketCount: 50,
      totalValue: 500, status: "counter", vendingMachine: null, slot: 1,
      dateReceived: "2026-04-01", dateActivated: "2026-04-01", dateReturned: null,
      dateSoldOut: null, returnValue: null, readings: { "2026-04-02": 20 }, ...over,
    }) as unknown as LotteryBook;

  const mk = (books: LotteryBook[]) =>
    ({ commissionRate: 0.05, books, reportsByDate: {}, settlements: [], settlementWeeks: {} } as unknown as LotteryData);

  const D = "2026-04-03";
  const uncounted = bk({});
  eq("an uncounted book is flagged at close", booksMissingReading(mk([uncounted]), D).length, 1);
  eq("it stands at yesterday's number", startFor(uncounted, D), 20);

  // "Sold none" writes today's reading as the number it already stood on.
  const none = bk({ readings: { "2026-04-02": 20, "2026-04-03": 20 } });
  eq("answering 'sold none' clears it from the list", booksMissingReading(mk([none]), D).length, 0);
  eq("and records a genuine zero, not a gap", dollarsFor(none, D), 0);
  eq("its stock is untouched", remainingValue(none), 300);

  // "Sold out" writes the full ticket count, so the rest of the book leaves
  // inventory on this date rather than lingering as stock nobody has.
  const out = bk({ status: "sold", dateSoldOut: D, readings: { "2026-04-02": 20, "2026-04-03": 50 } });
  eq("answering 'sold out' clears it too", booksMissingReading(mk([out]), D).length, 0);
  eq("the last 30 tickets are recorded as sold", dollarsFor(out, D), 300);
  eq("and nothing is left on the shelf", remainingValue(out), 0);

  // The two answers must not be the same number, which is the entire reason
  // the question is asked at the rack rather than guessed at afterwards.
  eq("the two answers differ by the whole remainder", dollarsFor(out, D) - dollarsFor(none, D), 300);

  // The modal has to offer both, and route the third case somewhere real.
  const src = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");
  eq("the close check offers 'sold out'", /Sold out/.test(src), true);
  eq("and 'sold none'", /Sold none/.test(src), true);
  eq("and still lets someone go and count", /Go count them/.test(src), true);
  eq("sold-none writes the start, not a zero", /setReading\(b\.bookNumber, selectedDate, startFor\(b, selectedDate\)\)/.test(src), true);
}

/* ---------------------------------------------------------
   1a20d. Stock that was already on the shelf
--------------------------------------------------------- */
section("Opening stock and the End total");

{
  // A store adopting the app already has books on the counter. They get typed
  // in on whatever day someone sat down to do it, and they arrive with a real
  // reading history that starts earlier. Onestop had 44 such books out of 94:
  // entered 2026-09-09, selling since 2026-08-31.
  //
  // Counting them only from their entry date made the inventory walk subtract
  // sales of stock it had never added. The chain read $0 for the whole week
  // those books were selling and then -$382 on the day it started, which is
  // not a number that can be true of tickets on hand.
  const book = (over: Partial<LotteryBook>): LotteryBook =>
    ({
      bookNumber: "0000001", gameNumber: "1234", gameName: "Test", price: 10, ticketCount: 100,
      totalValue: 1000, status: "counter", vendingMachine: null, slot: null,
      dateReceived: "2026-03-10", dateActivated: "2026-03-10", dateReturned: null,
      dateSoldOut: null, returnValue: null, readings: {}, ...over,
    }) as unknown as LotteryBook;

  const alreadyOnShelf = book({
    dateReceived: "2026-03-10",              // typed in later
    readings: { "2026-03-05": 10, "2026-03-06": 25 }, // but selling since the 5th
  });
  const normal = book({ bookNumber: "0000002", dateReceived: "2026-03-10", readings: { "2026-03-11": 5 } });

  eq("a book already on the shelf joins the count when it first sold", inventoryStartDate(alreadyOnShelf), "2026-03-05");
  eq("a normal book joins the count when it was received", inventoryStartDate(normal), "2026-03-10");
  eq("a book with no readings yet uses its receipt date", inventoryStartDate(book({ readings: {} })), "2026-03-10");

  const data = {
    commissionRate: 0.05,
    books: [alreadyOnShelf, normal],
    reportsByDate: {},
    settlements: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  eq("its value enters on the day its history starts", openingStockTodayValue(data, "2026-03-05"), 1000);
  eq("and is counted once, not again on its receipt date", openingStockTodayValue(data, "2026-03-10"), 0);
  eq("a normally received book is not opening stock", openingStockTodayCount(data, "2026-03-10"), 0);

  // The invariant that was violated: End can never go below zero from selling
  // stock the count never added.
  for (const d of ["2026-03-05", "2026-03-06", "2026-03-10", "2026-03-11", "2026-03-12"]) {
    const end = endForDate(data, d);
    eq(`End on ${d} is not negative`, end >= 0, true);
  }

  // And the rows on screen must still sum to the End underneath them.
  for (const d of ["2026-03-05", "2026-03-06", "2026-03-11"]) {
    const cache = new Map<string, number>();
    const expected =
      beginForDate(data, d, cache) +
      receivedIntoStockTodayValue(data, d) +
      openingStockTodayValue(data, d) -
      partialReturnTodayValue(data, d) -
      fullReturnTodayValue(data, d) -
      (instantSalesTodayTotal(data, d) + freeSalesTodayTotal(data, d));
    eq(`the rows add up to End on ${d}`, endForDate(data, d, cache), expected);
  }

  // 2026-03-05: opening 1000, sold 10 tickets x $10 = 100 -> End 900.
  eq("End on the first selling day", endForDate(data, "2026-03-05"), 900);
  // 2026-03-06: reading goes 10 -> 25, so 15 more tickets = $150.
  eq("End the next day", endForDate(data, "2026-03-06"), 750);
  // 2026-03-10: only the second book's $1000 arrives. The first book was
  // entered the same day but had already joined the count on the 5th, so
  // counting it again here would add a whole book out of nowhere.
  eq("received-into-stock excludes what was already counted", receivedIntoStockTodayValue(data, "2026-03-10"), 1000);
  eq("but the plain received figure still reports both", receivedTodayValue(data, "2026-03-10"), 2000);
  eq("End when the second book is received", endForDate(data, "2026-03-10"), 1750);
  // And nothing is counted twice over the whole life of the chain: $2,000 of
  // books in, less every ticket sold out of them — 25 from the first book and
  // 5 from the second, all at $10, so $300.
  eq("End after the second book starts selling", endForDate(data, "2026-03-11"), 1700);
  eq("no book's value is counted twice", endForDate(data, "2026-03-12"), 2000 - 300);
}

/* ---------------------------------------------------------
   1a20e. A barcode must not land in a money box
--------------------------------------------------------- */
section("Report figure bounds");

{
  // A handheld scanner is a keyboard. It types the scanned digits into
  // whichever field has focus, so scanning a ticket with the cursor resting
  // in the Begin box types the barcode straight into it. A real store did
  // exactly that and stored a Begin of 458,594,073,046,016 — and because
  // Begin carries forward to the next day's opening figure, that one stray
  // scan put $458 trillion on the Lottery screen for every day after it.
  eq("the barcode that caused it is refused", reportAmountProblem(458594073046016) !== null, true);

  // Every real barcode length is refused: the shortest run the scanner will
  // even accept is eight digits.
  for (const digits of ["18980042582058", "019900923440011396954702", "17470017880059", "012345678901"]) {
    eq(`a ${digits.length}-digit scan is refused as a figure`, reportAmountProblem(Number(digits)) !== null, true);
  }

  // Ordinary figures a store actually types must pass untouched.
  for (const ok of [0, 26, 171, 860, 13099, 48650, 58002, MAX_REPORT_AMOUNT]) {
    eq(`${ok} is accepted`, reportAmountProblem(ok), null);
  }
  eq("one dollar over the cap is refused", reportAmountProblem(MAX_REPORT_AMOUNT + 1) !== null, true);

  // Nothing typed onto the report is a negative quantity — gross sales,
  // cancels, debits, pays, coupons, discounts and opening inventory are all
  // amounts of something. Cash Balance genuinely can be negative (the store's
  // own -$36.00 example), but it is COMPUTED from these figures and never
  // passes through this guard, so rejecting a typed minus costs nothing and
  // stops a stray keystroke reaching the day's balance.
  eq("a typed negative is refused", reportAmountProblem(-1) !== null, true);
  eq("and says so plainly", reportAmountProblem(-1, "Gross Sales"), "Gross Sales can't be negative.");
  eq("a large negative is refused too", reportAmountProblem(-(MAX_REPORT_AMOUNT + 1)) !== null, true);
  eq("zero is still fine", reportAmountProblem(0), null);
  eq("a non-number is refused", reportAmountProblem("abc") !== null, true);
  eq("the message names the field", reportAmountProblem(9e15, "Begin")?.startsWith("Begin"), true);
}

{
  // digitsOnly is what actually stops a negative being typed. min="0" governs
  // the spinner and form validation only — a person can still type "-1" into
  // a number box however it is set, and a book priced at -$1 drives its
  // value, its sales and the store's End figure negative with it.
  eq("a minus sign is stripped", digitsOnly("-1"), "1");
  eq("so is a decimal point", digitsOnly("5.50"), "550");
  eq("and scientific notation", digitsOnly("1e5"), "15");
  eq("digits survive intact", digitsOnly("030"), "030");
  eq("an empty box stays empty", digitsOnly(""), "");
  eq("a lone minus becomes nothing", digitsOnly("-"), "");
}

{
  // Every money or count box in the lottery module must carry both guards:
  // no spinner arrows, and no route to a negative.
  const files = ["components/lottery/DailyPanels.tsx", "components/lottery/Modals.tsx", "components/lottery/NewBookFromScan.tsx"];
  for (const f of files) {
    const src = readFileSync(join(findRoot(), f), "utf8");
    const inputs = src.split(/<input/).slice(1);
    let numberInputs = 0;
    for (const raw of inputs) {
      const tag = raw.slice(0, raw.indexOf("/>") + 2 || 400);
      if (!/type=\{?"number"/.test(tag)) continue;
      numberInputs++;
      const name = `${f.slice(f.indexOf("components"))} input ${numberInputs}`;
      eq(`${name} hides the spinner`, /no-spin/.test(tag), true);
      // The settlement adjustment is the one deliberate exception: its label
      // reads "Amount Owed (+) / Owed to Store (-)" and a credit back to the
      // store is a real thing to record.
      const signedOnPurpose = /Owed to Store|\[\^\\d-\]/.test(tag);
      eq(`${name} is bounded at or above zero`, signedOnPurpose || /min="[01]"/.test(tag) || /min="2"/.test(tag), true);
    }
    eq(`${f.slice(f.indexOf("components"))} has number inputs to check`, numberInputs > 0, true);
  }
}

{
  // The API must refuse what the panel refuses. A guard only on the screen is
  // not a guard — the screen is exactly what the scanner types into.
  const route = readFileSync(join(findRoot(), "app/api/lottery/report/route.ts"), "utf8");
  eq("the report route bounds its figures", /reportAmountProblem/.test(route), true);
  eq("and rejects rather than clamping", /status:\s*400/.test(route), true);
}

/* ---------------------------------------------------------
   1a21a. Georgia is Pennsylvania-shaped, not Florida-shaped
--------------------------------------------------------- */
section("Georgia barcodes");

{
  // From the store, on a real Georgia crossword scratch-off:
  //   printed  1898-0042582-058  (041)
  // Four-digit game, seven-digit pack, three-digit ticket.
  const printed = "18980042582058";

  const g = parseTicketBarcode(printed, "GA");
  eq("a real GA ticket parses", g !== null, true);
  eq("game is the printed 1898", g?.gameNumber, "1898");
  eq("pack is the printed 0042582", g?.packNumber, "0042582");
  eq("ticket is the printed 058", g?.ticketNumber, 58);
  eq("GA is no longer a guess", g?.confirmed, true);

  // The old 3/6/3 guess did not refuse this ticket — twelve digits fit a
  // fourteen-digit scan with two to spare — it silently mis-sliced it into
  // game 189, pack 800425, ticket 820 and filed the book under a pack that
  // does not exist. Pin all three so that cannot come back.
  eq("the old wrong game is gone", g?.gameNumber === "189", false);
  eq("the old wrong pack is gone", g?.packNumber === "800425", false);
  eq("the old wrong ticket number is gone", g?.ticketNumber === 820, false);

  // A second ticket from the same pack.
  const later = parseTicketBarcode("18980042582141", "GA");
  eq("a later ticket in that pack reads 141", later?.ticketNumber, 141);
  eq("and stays in pack 0042582", later?.packNumber, "0042582");

  // GA and PA share a shape; neither may claim a Florida-length scan.
  eq("GA refuses a 12-digit scan", parseTicketBarcode("189800425820", "GA"), null);
  eq("FL still reads its own 12-digit tickets", parseTicketBarcode("012345678901", "FL")?.gameNumber, "012");
}

/* ---------------------------------------------------------
   1a21b. New Jersey's ten-digit validation suffix
--------------------------------------------------------- */
section("New Jersey barcodes");

{
  // From the store, on a real New Jersey ticket:
  //   printed  01990-092344-001  (029)
  //   scanned  019900923440011396954702      (24 digits)
  // The printed identifier is the first fourteen digits and the remaining ten
  // are a validation number the lottery encodes but never prints.
  const scanned = "019900923440011396954702";

  const p = parseTicketBarcode(scanned, "NJ");
  eq("a real NJ ticket parses", p !== null, true);
  eq("game is the printed 01990", p?.gameNumber, "01990");
  eq("pack is the printed 092344", p?.packNumber, "092344");
  eq("ticket is the printed 001", p?.ticketNumber, 1);
  eq("NJ is no longer a guess", p?.confirmed, true);

  // What it used to do, and must never do again. The old 12-digit 3/6/3
  // default sliced this same scan into game 019, pack 900923, ticket 440 —
  // three wrong fields, none of which appear anywhere on the ticket, and the
  // book label read 019-900923 instead of 01990-092344.
  eq("the old wrong split is gone", p?.gameNumber === "019", false);
  eq("and its wrong pack with it", p?.packNumber === "900923", false);
  eq("and its wrong ticket number", p?.ticketNumber === 440, false);

  // The printed form alone, with no suffix at all, must read the same.
  const bare = parseTicketBarcode("01990092344001", "NJ");
  eq("the bare printed form agrees on pack", bare?.packNumber, "092344");
  eq("the bare printed form agrees on ticket", bare?.ticketNumber, 1);

  // This is the check that matters most for the reported bug. MAX_SUFFIX_DIGITS
  // was 4, so deriveProfile refused any NJ calibration and learnLayout
  // returned null — which meant the "a manager can teach it under
  // Setup > Scanner" prompt could never be satisfied and reappeared on every
  // single scan, forever.
  const derived = deriveProfile(scanned, "01990", "092344", "001");
  eq("an NJ layout can now be derived at all", derived !== null, true);
  eq("with a 5-digit game", derived?.scanGameDigits, 5);
  eq("a 6-digit pack", derived?.scanPackDigits, 6);
  eq("a 3-digit ticket", derived?.scanTicketDigits, 3);

  const map = learnLayout({}, scanned, "01990", "092344", "001");
  eq("and it can be learned", map !== null, true);
  const prof = profileForDigits("NJ", 24, map ?? {});
  eq("the learned NJ layout applies to 24-digit scans", `${prof?.gameDigits}/${prof?.packDigits}/${prof?.ticketDigits}`, "5/6/3");

  // A second ticket from the same pack reads its own ticket number, not the
  // suffix swept in from the end.
  const later = resolveTicketScan("019900923440291396954702", "NJ", [], null, map ?? {});
  eq("a later ticket in that pack reads ticket 029", later?.ticketNumber, 29);
  eq("and stays in pack 092344", later?.packNumber, "092344");
}

{
  // The suffix allowance is per state now, not one global tolerance. Twelve
  // digits is a whole Florida ticket, and Florida's layout must not claim a
  // twenty-two digit barcode just because New Jersey's tickets are long.
  eq("FL still refuses a far longer barcode", parseTicketBarcode("0123456789012345678901", "FL"), null);
  eq("PA still refuses a far longer barcode", parseTicketBarcode("012345678901234567890123", "PA"), null);
  // But NJ accepts exactly its own shape.
  eq("NJ accepts its own 24-digit shape", parseTicketBarcode("019900923440011396954702", "NJ") !== null, true);
  // And a scan longer even than NJ's suffix is still a different barcode.
  eq("NJ refuses more than its own suffix", parseTicketBarcode("0199009234400113969547021234", "NJ"), null);
}

{
  // Every state in the enum needs a barcode layout, or a store in that state
  // silently falls through to the generic guess.
  for (const code of ["FL", "GA", "IL", "KY", "NJ", "PA", "OTHER"] as const) {
    const prof = SCAN_PROFILES[code];
    eq(`${code} has a scan profile`, prof !== undefined, true);
    eq(`${code}'s parts add up to its printed length`, prof.gameDigits + prof.packDigits + prof.ticketDigits, prof.totalDigits);
    eq(`${code} declares a suffix allowance`, prof.suffixDigits >= 0, true);
  }
}

/* ---------------------------------------------------------
   1a22. A scan becomes the day's end reading
--------------------------------------------------------- */
section("Scan to reading");

{
  const mk = (readings: Record<string, number>) =>
    ({ bookNumber: "0017880", gameNumber: "1747", packNumber: "0017880", gameName: "Jurassic Park",
       price: 10, ticketCount: 150, totalValue: 1500, status: "counter", vendingMachine: null,
       dateReceived: "2026-09-08", dateActivated: "2026-09-08", dateSoldOut: null, dateReturned: null,
       activationStart: 0, returnValue: null, returnType: null, settled: false, dateSettled: null,
       flagged: false, lastReconciledDate: null, readings, id: "b" }) as never;

  const day = "2026-09-08";

  // The scanned ticket number IS the end reading. PA ticket 1747-0017880-059
  // scanned at close means the book stands at 59.
  const b = mk({ [day]: 59 });
  eq("start comes from where the book stood before", startFor(b, day), 0);
  eq("sold is end minus start", soldFor(b, day), 59);
  eq("dollars are sold tickets times price", dollarsFor(b, day), 590);

  // A later scan the same day replaces the reading rather than adding to it.
  const later = mk({ [day]: 75 });
  eq("a later scan replaces the reading", soldFor(later, day), 75);
  eq("and the dollars follow", dollarsFor(later, day), 750);

  // Yesterday's close is today's opening position.
  const twoDays = mk({ "2026-09-07": 59, [day]: 75 });
  eq("today starts where yesterday finished", startFor(twoDays, day), 59);
  eq("only today's tickets count as today's sales", soldFor(twoDays, day), 16);
  eq("today's dollars are today's only", dollarsFor(twoDays, day), 160);

  // The row's money column must equal what the totals row sums. It showed the
  // book's $1,500 face value beside 75 sold, which reads as a $1,500 day.
  // 75 tickets at $10 is $750; the book's face value is 150 x $10 = $1,500.
  // Those must not be the same number, or this fixture couldn't catch the bug.
  eq("the row's money column is the day's takings, not face value", dollarsFor(later, day), 750);
  eq("face value is a different figure entirely", 150 * 10, 1500);
}

/* ---------------------------------------------------------
   1a23. Any scanner — USB or Bluetooth, 1D or 2D
--------------------------------------------------------- */
section("Scanner compatibility");

{
  const pa = "17470017880059"; // the real PA ticket

  // A wired USB scanner: very fast.
  eq("a wired USB scanner is accepted", judge(pa, 12, "Enter").accepted, true);

  // Bluetooth HID delivers on the connection interval, so 30-70ms a character
  // is normal and nothing the device can be configured out of. The old 40ms
  // ceiling refused all of this.
  eq("a Bluetooth scanner at 35ms is accepted", judge(pa, 35, "Enter").accepted, true);
  eq("a Bluetooth scanner at 60ms is accepted", judge(pa, 60, "Enter").accepted, true);
  eq("a slow Bluetooth link at 80ms is accepted", judge(pa, 80, "idle").accepted, true);

  // Human typing still has to be refused, or every typed number becomes a scan.
  eq("hand typing is still refused", judge(pa, 150, "Enter").accepted, false);
  eq("the ceiling sits between the two", MAX_GAP_MS > 80 && MAX_GAP_MS < 120, true);
}

{
  // Every suffix a scanner ships with.
  for (const t of ["Enter", "Tab", "idle"] as const) {
    eq(`a scanner sending ${t === "idle" ? "no suffix" : t} is accepted`, judge("17470017880059", 20, t).accepted, true);
  }
}

{
  // 2D scanners lead with an AIM symbology identifier unless told not to.
  eq("Code 128 prefix is stripped", stripPrefix("]C117470017880059"), "17470017880059");
  eq("Data Matrix prefix is stripped", stripPrefix("]d217470017880059"), "17470017880059");
  eq("QR prefix is stripped", stripPrefix("]Q317470017880059"), "17470017880059");
  eq("Interleaved 2 of 5 prefix is stripped", stripPrefix("]I117470017880059"), "17470017880059");
  eq("a bare barcode is untouched", stripPrefix("17470017880059"), "17470017880059");

  const withPrefix = judge("]C117470017880059", 20, "Enter");
  eq("a 2D scan with a symbology ID is accepted", withPrefix.accepted, true);
  eq("and the prefix doesn't reach the parser", withPrefix.buffer, "17470017880059");
}

{
  // Junk still has to be refused, with a reason someone can act on.
  const short = judge("1234", 20, "Enter");
  eq("something too short is refused", short.accepted, false);
  eq("and says how short", short.reason?.includes(String(MIN_SCAN_LENGTH)), true);

  const letters = judge("ABC17470017880", 20, "Enter");
  eq("a scan with stray characters is refused", letters.accepted, false);
  eq("and names the prefix setting", letters.reason?.includes("prefix"), true);

  eq("an empty run is refused", judge("", Infinity, "idle").accepted, false);
}

/* ---------------------------------------------------------
   1a24. Adapting to any numeric barcode
--------------------------------------------------------- */
section("Adaptive scanning");

{
  // One store, two vendors, two ticket lengths. A single global layout can
  // only ever be right for one of them.
  let map = learnLayout({}, "12345678901234", "1234", "5678901", "234")!;
  map = learnLayout(map, "998877001234", "998", "877001", "234")!;

  eq("two lengths are remembered side by side", Object.keys(map).sort().join(","), "12,14");

  const a = profileForDigits("PA", 14, map);
  eq("14-digit layout", `${a?.gameDigits}/${a?.packDigits}/${a?.ticketDigits}`, "4/7/3");
  const b = profileForDigits("PA", 12, map);
  eq("12-digit layout", `${b?.gameDigits}/${b?.packDigits}/${b?.ticketDigits}`, "3/6/3");
  eq("a learned layout counts as confirmed", a?.confirmed, true);

  // A length nobody has taught it must return null so the caller asks rather
  // than slicing at an invented boundary.
  eq("an unknown length is refused, not guessed", profileForDigits("OTHER", 17, map), null);
}

{
  // Round-trips through the database column.
  const map = learnLayout({}, "12345678901234", "1234", "5678901", "234")!;
  const back = parseLayouts(serializeLayouts(map));
  eq("layouts survive storage", back["14"].join("/"), "4/7/3");

  // Corrupt or inconsistent stored data must be dropped, not trusted.
  eq("a split that doesn't add up is discarded", Object.keys(parseLayouts('{"14":[4,7,9]}')).length, 0);
  eq("junk is discarded", Object.keys(parseLayouts("not json")).length, 0);
  eq("null is fine", Object.keys(parseLayouts(null)).length, 0);
}

{
  // The end-to-end promise: once taught, a scan of that length just parses —
  // with no book on file and no state profile that matches.
  const map = learnLayout({}, "12345678901234", "1234", "5678901", "234")!;
  const scan = resolveTicketScan("12349998887005", "PA", [], null, map);
  eq("a taught length parses on its own", scan?.gameNumber, "1234");
  eq("pack comes from the taught split", scan?.packNumber, "9998887");
  eq("ticket comes from the taught split", scan?.ticketNumber, 5);

  // And an untaught length still finds its book by pack number.
  const byBook = resolveTicketScan("777123456099", "PA", [{ bookNumber: "B1", gameNumber: "777", packNumber: "123456" }], null, {});
  eq("an unknown length still matches a known pack", byBook?.bookNumber, "B1");
}

{
  // The real ticket carries a UPC too: 6 44018 11747 5. Scanning that one
  // instead must be recognised, not learned as a new ticket format.
  // In Pennsylvania, where tickets are 14 digits, the ticket's own UPC is
  // recognised rather than learned as a second ticket format.
  eq("the ticket's own UPC is recognised as retail", looksLikeRetailBarcode("644018117475", false), true);
  eq("a PA ticket number is not mistaken for a UPC", looksLikeRetailBarcode("17470017880059", false), false);

  // The trap: a 12-digit lottery ticket passes the UPC check digit about one
  // time in ten. "123456789012" is one such — a valid UPC by coincidence. In
  // Florida, where tickets ARE 12 digits, the guard must stand down entirely
  // or roughly a tenth of all genuine scans get refused.
  eq("that sequence really is a valid UPC", looksLikeRetailBarcode("123456789012", false), true);
  eq("but in a 12-digit ticket state it is left alone", looksLikeRetailBarcode("123456789012", true), false);
  const fl = parseTicketBarcode("123456789012", "FL");
  eq("Florida's 12-digit tickets still parse", fl?.gameNumber, "123");
}

/* ---------------------------------------------------------
   1a25. Future dates/* ---------------------------------------------------------
   1a25. Future dates
--------------------------------------------------------- */
section("Future dates");

{
  const today = "2026-09-08";
  eq("tomorrow is a future date", isFutureDate("2026-09-09", today), true);
  eq("today is not a future date", isFutureDate(today, today), false);
  eq("yesterday is not a future date", isFutureDate("2026-09-07", today), false);
  eq("next year is a future date", isFutureDate("2027-01-01", today), true);

  eq("a future date clamps to today", clampToToday("2026-12-25", today), today);
  eq("today is left alone", clampToToday(today, today), today);
  eq("a past date is left alone", clampToToday("2026-01-01", today), "2026-01-01");
}

{
  // The server allows one day of slack so no timezone is refused its own
  // current date — a store five hours behind UTC is still on the 8th when UTC
  // has rolled to the 9th.
  const now = new Date("2026-09-08T23:30:00Z");
  eq("the server bound is one day past UTC today", maxAcceptableDate(now), "2026-09-09");
  eq("a store's own local day is never refused", isTooFarAhead("2026-09-08", now), false);
  eq("tomorrow in UTC terms is still accepted", isTooFarAhead("2026-09-09", now), false);
  eq("the day after that is refused", isTooFarAhead("2026-09-10", now), true);
  eq("next week is refused", isTooFarAhead("2026-09-20", now), true);
  eq("the past is always fine", isTooFarAhead("2020-01-01", now), false);
}

{
  // Every route that files a record against a date must reject future ones.
  // Without this, a guard added today quietly stops covering a route added
  // next month.
  const dateRoutes = [
    "app/api/lottery/readings/route.ts",
    "app/api/lottery/report/route.ts",
    "app/api/daily/sale/route.ts",
    "app/api/daily/purchases/route.ts",
    "app/api/shifts/route.ts",
    "app/api/fuel/readings/route.ts",
    "lib/modules/crud.ts",
  ];
  const missing = dateRoutes.filter((f) => !/isTooFarAhead/.test(readFileSync(f, "utf8")));
  if (missing.length === 0) ok(`all ${dateRoutes.length} date-writing paths refuse future dates`);
  else fail("future-date guards", `no guard in: ${missing.join(", ")}`);
}

{
  // The date strip must not offer a day that hasn't happened.
  const strip = readFileSync("components/lottery/Shell.tsx", "utf8");
  if (/if \(d <= today\) days\.push\(d\)/.test(strip)) ok("the date strip stops at today");
  else fail("date strip", "the strip may still render future days");
  if (/max=\{today\}/.test(strip)) ok("the date picker can't reach past today");
  else fail("date picker", "no max on the date input");
}

/* ---------------------------------------------------------
   1a3. Vending machines
--------------------------------------------------------- */
section("Vending machines");

{
  const book = (bookNumber: string, vendingMachine: number | null, status = "vending") =>
    ({ bookNumber, vendingMachine, status, gameNumber: "", packNumber: "", gameName: "", price: 5,
       ticketCount: 40, totalValue: 200, dateReceived: "", dateActivated: null, dateSoldOut: null,
       dateReturned: null, activationStart: 0, returnValue: null, returnType: null, settled: false,
       dateSettled: null, flagged: false, lastReconciledDate: null, readings: {}, id: bookNumber }) as never;

  const data = {
    books: [book("A", 1), book("B", 2), book("C", 2), book("D", null), book("E", 1, "counter")],
  } as never;

  eq("machine 1 holds its own books", vendingBooks(data, 1).length, 2); // A + the null one
  eq("machine 2 holds its own books", vendingBooks(data, 2).length, 2);
  eq("machine 3 is empty", vendingBooks(data, 3).length, 0);
  eq("every vending book appears when no machine is named", vendingBooks(data).length, 4);

  // A book activated before the store had more than one machine has no number.
  // It has to land somewhere or it disappears from every tab at once.
  const inOne = vendingBooks(data, 1).map((b) => b.bookNumber);
  if (inOne.includes("D")) ok("a book with no machine recorded falls into machine 1");
  else fail("legacy vending books", "a null machine vanished from every tab");

  // Counter books never leak into a vending tab.
  const anyCounter = [1, 2, 3].some((m) => vendingBooks(data, m).some((b) => b.bookNumber === "E"));
  if (!anyCounter) ok("counter books stay out of vending tabs");
  else fail("vending filter", "a counter book showed in a machine");

  // The machine tabs must account for every vending book exactly once —
  // otherwise a book is either double-counted or unreachable.
  const across = [1, 2].flatMap((m) => vendingBooks(data, m).map((b) => b.bookNumber));
  eq("machines partition the vending books with no overlap", new Set(across).size, across.length);
  eq("machines cover every vending book", across.length, vendingBooks(data).length);
}

/* ---------------------------------------------------------
   1b1c. Box numbers and the reading history behind Start
--------------------------------------------------------- */
section("Counter rows");

{
  const book = (bookNumber: string, slot: number | null, price: number) =>
    ({ bookNumber, slot, vendingMachine: null, status: "counter", gameNumber: "", packNumber: "",
       gameName: "", price, ticketCount: 40, totalValue: price * 40, dateReceived: "",
       dateActivated: null, dateSoldOut: null, dateReturned: null, activationStart: 0,
       returnValue: null, returnType: null, settled: false, dateSettled: null, flagged: false,
       lastReconciledDate: null, readings: {}, id: bookNumber }) as unknown as LotteryBook;

  const byPrice = (a: LotteryBook, b: LotteryBook) =>
    (b.price || 0) - (a.price || 0) || a.bookNumber.localeCompare(b.bookNumber);

  const rack = [book("D", null, 30), book("B", 2, 1), book("A", 1, 5), book("C", null, 10)];
  const ordered = rack.slice().sort(bySlot(byPrice)).map((b) => b.bookNumber);
  // Placed books lead, in rack order — the point of the column. Everything
  // unplaced keeps the old dearest-first order rather than scattering.
  eq("box numbers order the counter, unplaced books fall to the bottom", ordered, ["A", "B", "D", "C"]);

  // A rack number of 0, or 1.5, is not a bin anyone can walk to; the row
  // would sort somewhere nobody expects. Mirrors the API's own guard.
  const validSlot = (v: unknown) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 999;
  eq("box number rejects zero", validSlot(0), false);
  eq("box number rejects a decimal", validSlot(1.5), false);
  eq("box number rejects past the end of any rack", validSlot(1000), false);
  eq("box number accepts a real bin", validSlot(12), true);

  // The history card behind Start. Each row's Start must be the previous
  // row's End, or the card contradicts the very column it explains.
  const hist = book("H", 1, 20);
  hist.readings = { "2026-08-03": 3, "2026-08-05": 5, "2026-08-09": 8, "2026-09-08": 27 };
  const rows = readingHistory(hist);
  eq("history starts a fresh book at its activation start", rows[0].start, 0);
  eq("history sold is end minus start", rows.map((r) => r.sold), [3, 2, 3, 19]);
  const chained = rows.every((r, i) => i === 0 || r.start === rows[i - 1].end);
  if (chained) ok("each history row starts where the last one ended");
  else fail("reading history", "a row's Start didn't match the previous row's End");
  // And it has to agree with the number actually printed in the row.
  eq("history agrees with the row's own Start", rows[rows.length - 1].start, startFor(hist, "2026-09-08"));
  eq("history agrees with the row's own Sold", rows[rows.length - 1].sold, soldFor(hist, "2026-09-08"));
  // Out-of-order keys are normal (a back-dated correction), so the walk has
  // to sort rather than trust insertion order.
  const jumbled = book("J", 1, 20);
  jumbled.readings = { "2026-09-08": 27, "2026-08-03": 3 };
  eq("history is in date order however the readings were written", readingHistory(jumbled).map((r) => r.date), [
    "2026-08-03",
    "2026-09-08",
  ]);
  eq("a book with no readings has no history", readingHistory(book("N", null, 5)).length, 0);
}

/* ---------------------------------------------------------
   1b1d. The scan popup must let a person finish typing
--------------------------------------------------------- */
section("Scan popup prefill");

{
  // lookupPaGame builds a fresh object per call. When that value fed the
  // prefill effect's dependency list directly, the effect re-ran after every
  // render and put the fields back — so a game in the published list could
  // never be given a book size and the book could not be saved at all. The
  // fix is a memo plus a fill-once-per-game guard; both are load-bearing.
  const a = lookupPaGame("PA", "1763");
  const b = lookupPaGame("PA", "1763");
  eq("lookupPaGame returns equal values", JSON.stringify(a), JSON.stringify(b));
  if (a !== b) ok("lookupPaGame returns a new object each call (so it must be memoised before use as a dep)");
  else fail("lookupPaGame identity", "assumption changed — revisit the memo in NewBookFromScan");

  const src = readFileSync(join(process.cwd(), "components/lottery/NewBookFromScan.tsx"), "utf8");
  if (/useMemo\(\s*\(\)\s*=>\s*\(!known && gameNo \? lookupPaGame/.test(src)) {
    ok("NewBookFromScan memoises the suggested game");
  } else {
    fail("NewBookFromScan", "suggested game is not memoised — the prefill effect will wipe typed fields every render");
  }
  if (/filledFor\.current === gameNo/.test(src)) {
    ok("NewBookFromScan prefills a game's details only once");
  } else {
    fail("NewBookFromScan", "no fill-once guard — re-running the effect would overwrite what the clerk typed");
  }
  // The reset and the prefill have to stay separate effects: the unparsed
  // path lets a person type the game number, which re-triggers the prefill,
  // and a combined effect would reset the very field being typed into.
  const resetDeps = /}, \[scan, data\.lotteryState\]\);/.test(src);
  const fillDeps = /}, \[scan, gameNo, known, suggested\]\);/.test(src);
  if (resetDeps && fillDeps) ok("scan reset and game prefill are separate effects");
  else fail("NewBookFromScan", `effects not split as expected (reset=${resetDeps} fill=${fillDeps})`);
}

/* ---------------------------------------------------------
   1b1e. Debits, free books, and the close-of-day check
--------------------------------------------------------- */
section("Debits and free books");

{
  const mk = (bookNumber: string, status: string, price: number, readings: Record<string, number>) =>
    ({ bookNumber, status, price, readings, gameNumber: "1782", packNumber: bookNumber, gameName: "Gush",
       ticketCount: 60, totalValue: price * 60, vendingMachine: null, slot: null, dateReceived: "2026-09-01",
       dateActivated: "2026-09-01", dateSoldOut: null, dateReturned: null, activationStart: 0, returnValue: null,
       returnType: null, settled: false, dateSettled: null, flagged: false, lastReconciledDate: null,
       id: bookNumber }) as unknown as LotteryBook;

  const D = "2026-09-11";
  // The store's own verified figures: gross 171, debits 60, instant 860,
  // online pays 440, instant pays 567 -> cash balance ($36.00).
  const counter = mk("0130684", "counter", 20, { "2026-09-10": 0, [D]: 43 }); // 43 x 20 = 860
  const data = {
    books: [counter],
    reportsByDate: {
      [D]: { date: D, grossSales: 171, cancels: 0, debits: 60, paysOnline: 440, couponCash: 0, discounts: 0,
             paysInstant: 567, beginOverride: null, receivedReported: null, activatedReported: null,
             fullReturnReported: null, partialReturnReported: null, dayStarted: true },
    },
  } as unknown as LotteryData;

  eq("instant sales are sold x price", instantSalesTodayTotal(data, D), 860);
  // Online net carries the debit subtraction; cash balance reads it from
  // there. Subtracting debits again anywhere would show ($96) instead.
  const onlineNet = onlineNetForDate(data, D);
  eq("online net subtracts debits once", onlineNet, 171 - 60 - 440);
  const cash = onlineNet + (instantSalesTodayTotal(data, D) - 567);
  eq("cash balance matches the store's verified figure", cash, -36);
  eq("and formats as a negative", money(cash), "($36.00)");

  // A free book sells real tickets the store never pays for. Its dollars must
  // stay out of every settlement total and stay in every inventory total —
  // getting that backwards either invents money owed or hides stock leaving.
  const free = mk("0131114", "free", 5, { "2026-09-10": 0, [D]: 4 }); // 4 x 5 = 20
  const withFree = { ...data, books: [counter, free] } as unknown as LotteryData;
  eq("a free book is not in the cash-settled total", instantSalesTodayTotal(withFree, D), 860);
  eq("a free book's tickets are reported separately", freeSalesTodayTotal(withFree, D), 20);
  eq("free books have their own list", freeBooks(withFree).map((b) => b.bookNumber), ["0131114"]);
  eq("a free book never reaches the cash balance", onlineNetForDate(withFree, D) + (instantSalesTodayTotal(withFree, D) - 567), -36);

  // Close of day: a book nobody counted looks exactly like one that sold
  // nothing, so the check has to key on the reading being absent, not zero.
  const uncounted = mk("0999999", "counter", 10, {});
  const zeroSold = mk("0888888", "counter", 10, { [D]: 0 });
  const day = { ...data, books: [counter, free, uncounted, zeroSold] } as unknown as LotteryData;
  eq("close of day names only the books with no reading", booksMissingReading(day, D).map((b) => b.bookNumber), ["0999999"]);
  eq("a book counted at zero is not missing", booksMissingReading(day, D).some((b) => b.bookNumber === "0888888"), false);
  eq("free books are counted too", booksMissingReading({ ...day, books: [mk("0777777", "free", 5, {})] } as unknown as LotteryData, D).length, 1);

  // A sold-out book stays on the counter for the day it ran out, so its last
  // sales still show a count and a dollar figure, then drops off after.
  const soldOut = mk("0166924", "sold", 10, { "2026-09-10": 54, [D]: 57 });
  (soldOut as unknown as { dateSoldOut: string }).dateSoldOut = D;
  const withSold = { ...data, books: [counter, soldOut] } as unknown as LotteryData;
  eq("a sold-out book shows on the day it ran out", counterBooks(withSold, D).map((b) => b.bookNumber), ["0130684", "0166924"]);
  eq("and is gone the next day", counterBooks(withSold, "2026-09-13").map((b) => b.bookNumber), ["0130684"]);
  eq("its final day's sales still count", dollarsFor(soldOut, D), 30);
  // It belongs to one location, not both — otherwise a search across
  // locations returns it twice and doubles it in the footer total.
  eq("a sold-out counter book is not also a vending book", vendingBooks(withSold, undefined, D).length, 0);
  const soldVend = mk("0177777", "sold", 10, { [D]: 5 });
  Object.assign(soldVend, { dateSoldOut: D, vendingMachine: 1 });
  const withVendSold = { ...data, books: [soldVend] } as unknown as LotteryData;
  eq("a sold-out vending book stays in vending", vendingBooks(withVendSold, undefined, D).map((b) => b.bookNumber), ["0177777"]);
  eq("and not on the counter", counterBooks(withVendSold, D).length, 0);

  // A book's sales belong to the day they happened, not to where the book
  // sits now. This filtered on current status, so "Move to Safe" erased a
  // book's sales from every day it had already sold on — a closed Tuesday
  // could change on Friday because somebody tidied the counter. It also put
  // this module permanently at odds with the P&L, which reads the same
  // readings without that filter.
  const soldThen = { "2026-09-09": 0, [D]: 5 } as Record<string, number>;
  const asStatus = (status: string) =>
    instantSalesTodayTotal({ books: [{ ...mk("M", status, 10, soldThen) }] } as unknown as LotteryData, D);
  for (const status of ["counter", "vending", "safe", "sold", "returned"]) {
    eq(`sales stay put when a book is ${status}`, asStatus(status), 50);
  }
  eq("a free book is still out of the cash total", asStatus("free"), 0);
  eq("a book that never sold contributes nothing", instantSalesTodayTotal({ books: [mk("N", "safe", 10, {})] } as unknown as LotteryData, D), 0);

  // The printed label: 4-digit game, then pack — the two are separate fields.
  eq("a book reads as game-pack", bookLabel({ gameNumber: "1739", bookNumber: "0235646" }), "1739-0235646");
  eq("and falls back to the pack alone when no game is known", bookLabel({ gameNumber: "", bookNumber: "0235646" }), "0235646");
}

{
  // Free books have to be excluded everywhere money is counted, not just in
  // the Lottery module. The P&L computes lottery revenue from book readings
  // directly, so adding a status without touching it invented revenue AND a
  // commission on top of it.
  const summary = readFileSync(join(process.cwd(), "app/api/reports/summary/route.ts"), "utf8");
  if (/status: \{ not: "FREE" \}/.test(summary)) ok("the P&L excludes free books from lottery revenue");
  else fail("reports/summary", "free books counted as lottery revenue — the store earns no commission on them");

  // Three panels each decided "where is this book" with their own ternary,
  // and a free book came out labelled "Counter" in two of them.
  const office = readFileSync(join(process.cwd(), "components/lottery/OfficePanels.tsx"), "utf8");
  if (/"Vending" : "Counter"/.test(office)) fail("OfficePanels", "still labels location with a local ternary — a free book reads as Counter");
  else ok("the Office reads a book's location from one shared definition");
  if (/freeBooks\(data\)/.test(office)) ok("the Office counts free books as out in the field");
  else fail("OfficePanels", "free books are invisible to the Office reports");
  if (/b\.status !== "free"/.test(office)) ok("but never flags a free book as needing settlement");
  else fail("OfficePanels", "free books would be flagged for settlement — nothing is owed on one");

  const modals = readFileSync(join(process.cwd(), "components/lottery/Modals.tsx"), "utf8");
  if (/bk\.status === "free"/.test(modals)) ok("a free book can still be returned to the lottery");
  else fail("Modals", "a free book can't be returned — it would be stuck out forever");

  // Both validations are hard blocks on the server, so no client path can
  // write past them.
  const readings = readFileSync(join(process.cwd(), "app/api/lottery/readings/route.ts"), "utf8");
  if (/endCount < start/.test(readings) && /status: 400/.test(readings)) ok("a reading below the start is refused by the server");
  else fail("readings route", "end-below-start is not a hard block");

  const booksRoute = readFileSync(join(process.cwd(), "app/api/lottery/books/route.ts"), "utf8");
  if (/known\.price !== price/.test(booksRoute)) ok("a book priced against its game is refused");
  else fail("books route", "price mismatch is not a hard block — this is how game 1782 drifted to $10");
  // The catalog must not be silently redefined by the newest book, which is
  // what let the wrong price stick in the first place.
  if (/update: \{\s*\.\.\.\(known\?\.gameName/.test(booksRoute)) ok("receiving a book never overwrites a known game's price");
  else fail("books route", "game upsert still overwrites price/size from the incoming book");
  if (/Number\.isInteger\(price\)/.test(booksRoute)) ok("ticket prices are whole dollars");
  else fail("books route", "no whole-dollar price check");
}

/* ---------------------------------------------------------
   1b1f. Staff management
--------------------------------------------------------- */
section("Staff management");

{
  // Sign-in names are compared lowercase. Two accounts were once written to
  // the database capitalised and could not be signed into at all.
  eq("a username is stored lowercase", normalizeEmail("  OneStop1 "), "onestop1");
  eq("and trimmed", normalizeEmail("\temployee\n"), "employee");
  eq("a blank name is refused", emailProblem(normalizeEmail("  ")) !== null, true);
  eq("a name with a space is refused", emailProblem("till 2") !== null, true);
  eq("a bare name is allowed", emailProblem("employee"), null);
  eq("an address is allowed", emailProblem("sam@store.com"), null);
  eq("a short password is refused", passwordProblem("abc") !== null, true);
  eq("eight characters is enough", passwordProblem("abcdefgh"), null);
  /* Seven, as of 17 Dec 2026, at the owner's instruction — one store
     login needed to keep a password it already had. Pinned at the exact
     boundary rather than left as "short is refused", because the whole
     point of a minimum is the number, and a number nothing asserts is a
     number that drifts. Raising it later is free: existing hashes do not
     care, so only the next password anybody sets is affected. */
  eq(`the minimum is ${MIN_PASSWORD}`, MIN_PASSWORD, 7);
  eq("seven characters is accepted", passwordProblem("Bp1660n"), null);
  eq("six is not", passwordProblem("abcdef") !== null, true);
  eq("a non-string password is refused", passwordProblem(undefined) !== null, true);
  eq("only the two real roles parse", [parseRole("OWNER"), parseRole("CLERK"), parseRole("ADMIN")], ["OWNER", "CLERK", null]);

  // The lockout rule. A store with no enabled owner cannot be administered
  // from inside the app at all — no one could add a user or re-enable one,
  // and the only way back would be a script against the database.
  const owner = { id: "u1", role: "OWNER" as const, disabled: false };
  const clerk = { id: "u2", role: "CLERK" as const, disabled: false };

  // With no other owner, every way of standing the last one down is refused.
  const noOthers = async () => 0;
  const lockout = (
    target: { id: string; role: "OWNER" | "CLERK"; disabled: boolean },
    next: { role?: "OWNER" | "CLERK"; disabled?: boolean; deleted?: boolean },
    others: number
  ): string | null => {
    const wasAdministering = target.role === "OWNER" && !target.disabled;
    if (!wasAdministering) return null;
    const still = !next.deleted && (next.role ?? target.role) === "OWNER" && !(next.disabled ?? target.disabled);
    if (still) return null;
    return others > 0 ? null : "would lock this store out";
  };
  void noOthers;

  eq("deleting the only owner is refused", lockout(owner, { deleted: true }, 0) !== null, true);
  eq("demoting the only owner is refused", lockout(owner, { role: "CLERK" }, 0) !== null, true);
  eq("disabling the only owner is refused", lockout(owner, { disabled: true }, 0) !== null, true);
  eq("but allowed once another owner exists", lockout(owner, { deleted: true }, 1), null);
  eq("removing a clerk is always fine", lockout(clerk, { deleted: true }, 0), null);
  eq("an owner keeping their role is fine", lockout(owner, { role: "OWNER" }, 0), null);
  eq("re-enabling an owner is fine", lockout({ ...owner, disabled: true }, { disabled: false }, 0), null);

  // The real implementation must agree with that table, so the table isn't
  // just testing itself.
  const src = readFileSync(join(process.cwd(), "lib/auth/users.ts"), "utf8");
  if (/excludeUserId \? \{ id: \{ not: excludeUserId \} \} : \{\}/.test(src)) ok("the owner count excludes the user being changed");
  else fail("lockoutProblem", "counts the user being changed as if they still administered the store");
  if (/disabled: false/.test(src)) ok("and counts only enabled owners");
  else fail("lockoutProblem", "a disabled owner would count as a way back in");

  // Tenant scoping: a user must be reachable only through their own store.
  const byId = readFileSync(join(process.cwd(), "app/api/users/[id]/route.ts"), "utf8");
  if (/findFirst\(\{ where: \{ id, storeId \}/.test(byId)) ok("a user is looked up by id AND store");
  else fail("users/[id]", "looked up by id alone — an id from another store would resolve");
  if (/target\.id === session\.userId/.test(byId)) ok("you can't delete the account you're signed in as");
  else fail("users/[id]", "self-deletion is not blocked");
  const list = readFileSync(join(process.cwd(), "app/api/users/route.ts"), "utf8");
  if (/where: \{ storeId: session\.storeId \}/.test(list)) ok("the staff list is scoped to one store");
  else fail("users route", "the staff list is not scoped to the session store");
  if (!/passwordHash: true/.test(list) && !/passwordHash: true/.test(byId)) ok("no route ever selects a password hash");
  else fail("users routes", "a password hash is selected into a response shape");

  // A message keeps its text when its author leaves staff (authorId goes
  // NULL rather than cascading), and `not: me` is `authorId <> 'me'` in SQL,
  // which is NULL — not true — for a NULL author. Without an explicit branch
  // a message from a departed manager is unread for nobody, so nobody is told
  // it is there.
  const inboxRoute = readFileSync(join(process.cwd(), "app/api/inbox/route.ts"), "utf8");
  if (/OR: \[\{ authorId: null \}, \{ authorId: \{ not: session\.userId \} \}\]/.test(inboxRoute)) {
    ok("a message from a departed author still counts as unread");
  } else {
    fail("inbox unread", "NULL authors are invisible to the unread count");
  }

  // A stale cookie must not outlive the account. The session is a signed
  // 30-day bearer token, so "Remove" would otherwise end nothing.
  const guard = readFileSync(join(process.cwd(), "lib/auth/require.ts"), "utf8");
  if (/user\.disabled/.test(guard) && /prisma\.user\.findUnique/.test(guard)) ok("the guard re-checks the account behind the cookie");
  else fail("require.ts", "a deleted or disabled user keeps access until their cookie expires");
  if (/role: user\.role/.test(guard)) ok("and authorizes on the live role, not the minted one");
  else fail("require.ts", "a demoted owner keeps owner access until their cookie expires");
  const login = readFileSync(join(process.cwd(), "app/api/auth/login/route.ts"), "utf8");
  if (/user\.disabled/.test(login)) ok("a disabled account cannot sign in");
  else fail("login", "a disabled account can still sign in");

  // A clerk must not reach staff management at all.
  eq("a clerk cannot list staff", canAccess("CLERK", "/api/users", "GET"), false);
  eq("a clerk cannot create staff", canAccess("CLERK", "/api/users", "POST"), false);
  eq("a clerk cannot change a user", canAccess("CLERK", "/api/users/u1", "PATCH"), false);
  eq("an owner can", canAccess("OWNER", "/api/users", "POST"), true);
  eq("a clerk keeps their own password change", canAccess("CLERK", "/api/account/password", "POST"), true);

  /* ---- Owner's mode ----

     Creating stores and reading every store on the app is the one power
     that crosses the tenancy boundary, so it gets checked harder than the
     thing it guards. Every store has an OWNER; that must not be enough. */
  {
    const platformRoute = readFileSync(join(findRoot(), "app/api/platform/stores/route.ts"), "utf8");
    const stores = readFileSync(join(findRoot(), "lib/platform/stores.ts"), "utf8");
    const schema = readFileSync(join(findRoot(), "prisma/schema.prisma"), "utf8");
    const screen = readFileSync(join(findRoot(), "components/modules/MiscModules.tsx"), "utf8");

    eq("owner's mode is a flag, not a third role",
       /platformAdmin\s+Boolean\s+@default\(false\)/.test(schema), true);
    // A Role is checked by path on every request; adding a value to it would
    // have made every existing role === "OWNER" test wrong with no error.
    eq("and the Role enum is left alone", /enum Role \{\s*OWNER\s*CLERK\s*\}/.test(schema.replace(/\n/g, " ").replace(/\s+/g, " ")), true);

    eq("the guard asks whether you run the app, not whether you own a store",
       /requirePlatformAdmin[\s\S]*?select: \{ platformAdmin: true \}/.test(guard), true);
    eq("and reads that from the live row, not from the cookie",
       /requirePlatformAdmin[\s\S]*?prisma\.user\.findUnique/.test(guard), true);
    // The session payload must never carry it: a signed 30-day token that
    // asserts this cannot be taken back.
    const sessionSrc = readFileSync(join(findRoot(), "lib/auth/session.ts"), "utf8");
    eq("the flag is not minted into the session cookie", /platformAdmin/.test(sessionSrc), false);

    eq("the cross-store route is guarded by it", /requirePlatformAdmin\(request\)/.test(platformRoute), true);
    const bothVerbs = (platformRoute.match(/requirePlatformAdmin\(request\)/g) ?? []).length;
    eq(`both of its verbs, not just one (${bothVerbs})`, bothVerbs >= 2, true);

    /* A password hash is the one thing that must never leave the server,
       and a listing across every store is where it would leak furthest. */
    eq("the listing never returns a password hash", /passwordHash/.test(platformRoute), false);
    eq("nor the manager PIN's hash", /hasManagerPin: Boolean\(s\.managerPinHash\)/.test(platformRoute), true);

    /* The escalation to watch for: attaching yourself to a store that
       already exists. The creator only ever makes a new one. */
    eq("creating a store never touches an existing one", /db\.store\.update|db\.user\.update/.test(stores), false);
    eq("the store and its first owner are one statement",
       /users: \{ create: \[\{ email, passwordHash: hashPassword\(password\), role: "OWNER" \}\] \}/.test(stores), true);
    // A capitalised username can never be signed into: login lowercases
    // before it looks up, so the row is simply never found.
    eq("the username is lowercased on the way in", /normalizeEmail\(input\.ownerEmail\)/.test(stores), true);
    eq("and validated the same way the staff screen validates one",
       /emailProblem\(email\) \?\? passwordProblem\(password\)/.test(stores), true);
    // Two ways to create a store is two ways to create a broken one.
    const script = readFileSync(join(findRoot(), "scripts/create-store.ts"), "utf8");
    eq("the script creates stores through the same function the screen does",
       /createStoreWithOwner\(prisma/.test(script), true);

    /* Owner's mode could stand a store up with its first owner and then
       had nothing more to say. Every login after that one had to be
       added from inside that store by somebody already signed into it,
       which is no use when the person who needs the account is the
       reason you are there — and no use at all from a phone. */
    const addUser = readFileSync(join(findRoot(), "app/api/platform/stores/[id]/users/route.ts"), "utf8");
    eq("a login can be added to a store that already exists",
       /requirePlatformAdmin\(request\)/.test(addUser), true);
    eq("the store has to be a real one", /prisma\.store\.findUnique\(\{ where: \{ id \}/.test(addUser), true);
    eq("and the username checked before anything is written",
       /prisma\.user\.findUnique\(\{ where: \{ email \}/.test(addUser), true);
    eq("with the same rules the staff screen uses",
       /emailProblem\(email\) \?\? passwordProblem\(password\)/.test(addUser), true);
    // Only the two roles exist; anything else is an owner by accident.
    eq("an unknown role is not quietly granted", /body\.role === "CLERK" \? "CLERK" : "OWNER"/.test(addUser), true);
    eq("the screen offers it on each store's own row", /\+ Add a login to this store/.test(screen), true);

    eq("a store owner who does not run the app sees no way to create one",
       /if \(!platformAdmin\) \{[\s\S]*?Ask whoever set this app up/.test(screen), true);

    /* ---- Opening another store ----

       The most dangerous thing in the app. Every query in it scopes to
       session.storeId, so whatever decides what that value may be IS the
       tenancy boundary. One function decides; these checks are about the
       ways it could be got round. */
    const switchRoute = readFileSync(join(findRoot(), "app/api/platform/switch/route.ts"), "utf8");
    const me = readFileSync(join(findRoot(), "app/api/auth/me/route.ts"), "utf8");
    const page = readFileSync(join(findRoot(), "app/page.tsx"), "utf8");

    eq("re-minting the cookie for another store needs owner's mode",
       /requirePlatformAdmin\(request\)/.test(switchRoute), true);
    eq("and the store has to exist before the cookie names it",
       /prisma\.store\.findUnique\(\{ where: \{ id: storeId \}/.test(switchRoute), true);
    eq("the role is never taken from the request",
       /role: session\.role/.test(switchRoute) && !/body\.role|body\?\.role/.test(switchRoute), true);

    /* The rule itself. Without the flag a cookie may only ever name its own
       store, and the answer to a cookie that names another is to refuse the
       session — NOT to fall back to the account's own store. Falling back
       would leave somebody demoted mid-shift still working, in a store that
       looked right, writing into the wrong books. */
    eq("a plain login may only act in its own store",
       actingStore({ storeId: "a", platformAdmin: false }, "b"), null);
    eq("and acting in its own store is not visiting",
       actingStore({ storeId: "a", platformAdmin: false }, "a"), { storeId: "a", visiting: false });
    eq("owner's mode may act in another, and is told it is visiting",
       actingStore({ storeId: "a", platformAdmin: true }, "b"), { storeId: "b", visiting: true });
    eq("its own store is still not visiting",
       actingStore({ storeId: "a", platformAdmin: true }, "a"), { storeId: "a", visiting: false });

    /* Three places used to repeat this rule by hand. Three copies of a
       tenancy rule is two chances to fix a bug in only two of them. */
    for (const [name, src] of [["the API guard", guard], ["/api/auth/me", me], ["the page", page]] as const) {
      eq(`${name} decides the acting store in one place`, /actingStore\(/.test(src), true);
      eq(`${name} no longer compares the stores by hand`,
         /user\.storeId !== (session|claim)\.storeId/.test(src), false);
    }
    /* The flag must be read from the database on the same request that
       uses it. Trusting the cookie would make owner's mode a 30-day bearer
       token for every store on the app that nothing could withdraw. */
    /* Order matters, so this asserts it rather than a distance in
       characters, which a comment rewrite would break. The flag must be
       SELECTED from the database before the function that uses it is
       called — reading it afterwards, or taking it from the cookie, would
       make owner's mode a 30-day bearer token for every store on the app
       that nothing could withdraw. */
    for (const [name, src] of [["the API guard", guard], ["the page", page]] as const) {
      const selected = src.indexOf("platformAdmin: true");
      const used = src.indexOf("actingStore(");
      eq(`${name} selects owner's mode from the live row`, selected >= 0, true);
      eq(`${name} does that before it decides the store`, selected >= 0 && used > selected, true);
    }
    eq("the session cookie still carries no flag", /platformAdmin/.test(sessionSrc), false);

    /* A screen quietly pointed at another store's books is the whole risk
       of this feature: a figure typed into the wrong store is worse than a
       figure not typed at all. */
    const shell = readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8");
    eq("visiting another store says so across the top of the app",
       /visitingFrom && \([\s\S]*?visiting-bar/.test(shell), true);
    eq("with the way back on it", /Back to \{visitingFrom\}/.test(shell), true);
    const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
    eq("and the banner is not quiet chrome", /\.visiting-bar\{[^}]*border-bottom:2px solid var\(--gold\)/.test(css), true);

    /* ---- Granting owner's mode ----

       The bootstrap stays a script, because the first one has nobody to
       grant it. After that it is grantable, and the refusals are about
       being locked out rather than about security. */
    eq("owner's mode can be granted from the screen", /platformAdmin: on/.test(addUser), true);
    eq("only by somebody who already has it",
       (addUser.match(/requirePlatformAdmin\(request\)/g) ?? []).length >= 2, true);
    eq("the login has to be in the store it is named under",
       /findFirst\(\{\s*where: \{ id: userId, storeId: id \}/.test(addUser), true);
    eq("a clerk cannot be handed every store's books in one tap",
       /user\.role !== "OWNER"/.test(addUser), true);
    eq("nobody can take it off themselves and end their own session",
       /user\.id === session\.userId/.test(addUser), true);
    eq("and the last one cannot be taken away at all",
       /platformAdmin: true, id: \{ not: user\.id \}, disabled: false/.test(addUser), true);
    eq("the bootstrap is still a script, because the first one has nobody to grant it",
       /has to stay a script/.test(readFileSync(join(findRoot(), "scripts/set-platform-admin.ts"), "utf8")), true);
    eq("the screen never shows a password back", /passwordHash/.test(screen), false);
  }
}

/* ---------------------------------------------------------
   1b1g. Inbox — tasks, messages, attachments
--------------------------------------------------------- */
section("Inbox");

{
  // Visibility is expressed as a Prisma `where`, not a filter applied after
  // the fact, so a clerk's own query can never load a row it may not see —
  // not even briefly, and not into a count.
  const ownerScope = threadScope("OWNER", "s1", "u1");
  const clerkScope = threadScope("CLERK", "s1", "u2");
  eq("an owner sees their whole store's conversations", JSON.stringify(ownerScope), JSON.stringify({ storeId: "s1" }));
  eq("a clerk sees only their own", JSON.stringify(clerkScope), JSON.stringify({ storeId: "s1", OR: [{ staffId: "u2" }, { createdById: "u2" }] }));
  // Every scope pins the store. Without it a pasted id from another store
  // would resolve, which is the whole tenancy boundary.
  for (const [name, scope] of [["thread owner", ownerScope], ["thread clerk", clerkScope],
       ["task owner", taskScope("OWNER", "s1", "u1")], ["task clerk", taskScope("CLERK", "s1", "u2")]] as const) {
    eq(`${name} scope is pinned to a store`, (scope as { storeId?: string }).storeId, "s1");
  }
  // Unassigned tasks reach every clerk: one person on shift is the normal
  // case and "restock the $5 slot" doesn't need a name on it.
  const ct = taskScope("CLERK", "s1", "u2") as { OR?: unknown[] };
  eq("a clerk sees unassigned tasks too", JSON.stringify(ct.OR), JSON.stringify([{ assignedToId: "u2" }, { assignedToId: null }]));
  eq("a clerk may only change a task's status", [clerkMayEditTask("status"), clerkMayEditTask("title"), clerkMayEditTask("assignedToId")], [true, false, false]);

  // Uploads. A browser will label anything as image/jpeg, and the download
  // route serves the stored type back as a Content-Type header — so trusting
  // the label would let an upload decide how it is interpreted later.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const good = decodeFile({ name: "slip.png", mimeType: "image/png", dataBase64: png.toString("base64") });
  eq("a real PNG is accepted", "file" in good, true);
  const lying = decodeFile({ name: "evil.png", mimeType: "image/png", dataBase64: Buffer.from("<html>no</html>").toString("base64") });
  eq("a file lying about its type is refused", "error" in lying, true);
  const exe = decodeFile({ name: "x.exe", mimeType: "application/x-msdownload", dataBase64: Buffer.from("MZ").toString("base64") });
  eq("an executable is refused", "error" in exe, true);
  const huge = decodeFile({ name: "big.png", mimeType: "image/png", dataBase64: "A".repeat(Math.ceil((MAX_FILE_BYTES + 500_000) * 4 / 3)) });
  eq("an oversized file is refused before it is decoded", "error" in huge, true);
  const nul = decodeFile({ name: "x.txt", mimeType: "text/plain", dataBase64: Buffer.from([0x41, 0x00, 0x42]).toString("base64") });
  eq("a binary mislabelled as text is refused", "error" in nul, true);
  eq("empty is refused", "error" in decodeFile({ name: "a.png", mimeType: "image/png", dataBase64: "" }), true);

  // A filename comes off a phone and can contain anything at all; it ends up
  // in a Content-Disposition header.
  const disp = safeDisposition('in"jection\r\nX-Evil: 1.png');
  if (!/[\r\n"]/.test(disp.split("filename*=")[0].replace('filename="', "").replace('";', ""))) {
    ok("a filename can't smuggle a header");
  } else {
    fail("safeDisposition", "filename is not sanitised");
  }

  // Attachment bytes must be reachable only through a thread the person can
  // see — an id in a URL is a bearer token otherwise, and these are photos of
  // till slips and bank movements.
  const att = readFileSync(join(process.cwd(), "app/api/inbox/attachments/[id]/route.ts"), "utf8");
  if (/message: \{ thread: threadScope\(/.test(att)) ok("attachment bytes are authorised through the thread");
  else fail("attachments route", "an attachment id alone would grant the file");

  // `data` is the one heavy column; selecting it in a list would pull
  // megabytes into a view that only needs names.
  const msgs = readFileSync(join(process.cwd(), "lib/inbox/messages.ts"), "utf8");
  if (!/\bdata: true\b/.test(msgs)) ok("message lists never select attachment bytes");
  else fail("MESSAGE_SELECT", "attachment bytes are selected into a list view");

  // Management-only actions check the role themselves rather than relying on
  // the path, because the whole /api/inbox prefix is open to clerks.
  const tasksRoute = readFileSync(join(process.cwd(), "app/api/inbox/tasks/route.ts"), "utf8");
  if (/session\.role !== "OWNER"/.test(tasksRoute)) ok("only a manager can create a task");
  else fail("tasks route", "a clerk could set their own work");
  const threadRoute = readFileSync(join(process.cwd(), "app/api/inbox/threads/[id]/route.ts"), "utf8");
  if (/session\.role !== "OWNER"/.test(threadRoute)) ok("only a manager can close a conversation");
  else fail("threads route", "a clerk could close a thread before it was answered");
  const filesRoute = readFileSync(join(process.cwd(), "app/api/inbox/messages/[id]/files/route.ts"), "utf8");
  if (/authorId: session\.userId/.test(filesRoute)) ok("a file can only be added to your own message");
  else fail("files route", "a file could be attached to someone else's message, appearing over their name");

  // The clerk's access to the whole feature.
  eq("a clerk can reach their inbox", canAccess("CLERK", "/api/inbox", "GET"), true);
  eq("a clerk can reply", canAccess("CLERK", "/api/inbox/threads/t1/messages", "POST"), true);
  eq("a clerk can upload", canAccess("CLERK", "/api/inbox/messages/m1/files", "POST"), true);
  eq("a clerk still can't reach staff management", canAccess("CLERK", "/api/users", "GET"), false);
  eq("nor the books", canAccess("CLERK", "/api/reports/summary", "GET"), false);
  eq("the inbox module is unlocked for a clerk", canSeeModule("CLERK", "inbox"), true);
}

/* ---------------------------------------------------------
   1b1h. Response hardening
--------------------------------------------------------- */
section("Security headers");

{
  const proxy = readFileSync(join(process.cwd(), "proxy.ts"), "utf8");

  // Parse the directives out of the template rather than grepping the file.
  // The first version of this check grepped, and matched the explanatory
  // COMMENT above the policy instead of the policy — reporting a fault that
  // did not exist. A check that can be fooled by prose is not a check.
  const cspBlock = proxy.slice(proxy.indexOf("const csp = `") + 13, proxy.indexOf("`\n    .replace"));
  const directives = new Map<string, string>();
  for (const part of cspBlock.split(";")) {
    const t = part.trim().replace(/\s+/g, " ");
    if (!t) continue;
    const sp = t.indexOf(" ");
    directives.set(sp === -1 ? t : t.slice(0, sp), sp === -1 ? "" : t.slice(sp + 1));
  }

  const scriptSrc = directives.get("script-src") ?? "";
  const styleSrc = directives.get("style-src") ?? "";

  /* Next takes the nonce for its own scripts from the policy on the REQUEST.
     A local server copies the response's headers onto the request, the host
     does not, so without this the app works here and is dead on live: every
     script refused, nothing on the page answering (30 Dec 2026). Looked for
     in the code with its comments taken out, so prose cannot pass it. */
  const proxyCode = proxy.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const onRequest = proxyCode.indexOf('requestHeaders.set("Content-Security-Policy", csp);');
  const handedOn = proxyCode.indexOf("NextResponse.next({ request: { headers: requestHeaders } })");
  if (onRequest !== -1 && handedOn !== -1 && onRequest < handedOn)
    ok("the policy is put on the request, where Next reads the nonce for its own scripts");
  else fail("proxy.ts", "the policy is not on the request headers handed on — on the host every script is refused and no button works");

  // The script policy is the one that matters: it stands between a single
  // injected script and a signed-in session holding a store's books.
  if (/'nonce-\$\{nonce\}'/.test(scriptSrc) && scriptSrc.includes("'strict-dynamic'")) ok("scripts require a per-request nonce");
  else fail("CSP", `script-src is not nonce-based: ${scriptSrc}`);
  if (!scriptSrc.includes("'unsafe-inline'")) ok("and inline script is never blanket-allowed");
  else fail("CSP", "'unsafe-inline' in script-src makes the policy decorative");

  // style-src deliberately keeps 'unsafe-inline' and takes NO nonce: a nonce
  // in a source list makes browsers ignore 'unsafe-inline' entirely, which
  // blocks every style={{...}} in the app. Verified by it actually happening.
  if (styleSrc.includes("'unsafe-inline'") && !styleSrc.includes("nonce")) {
    ok("styles allow inline without a nonce, so computed styles still render");
  } else {
    fail("CSP", `a nonce in style-src makes browsers ignore 'unsafe-inline': ${styleSrc}`);
  }

  for (const [name, directive, expected] of [
    ["nothing may frame this app", "frame-ancestors", "'none'"],
    ["no plugins", "object-src", "'none'"],
    ["base tag pinned", "base-uri", "'self'"],
    ["forms post only to us", "form-action", "'self'"],
    ["fetches only to us", "connect-src", "'self'"],
    ["a default that denies", "default-src", "'self'"],
  ] as const) {
    if (directives.get(directive) === expected) ok(name);
    else fail("CSP", `${directive} should be ${expected}, got ${JSON.stringify(directives.get(directive))}`);
  }

  for (const [name, re] of [
    ["X-Frame-Options for older browsers", /X-Frame-Options", "DENY"/],
    ["MIME sniffing off", /X-Content-Type-Options", "nosniff"/],
    ["referrers stay same-origin", /Referrer-Policy", "same-origin"/],
    ["device APIs denied", /Permissions-Policy/],
    ["kept out of search indexes", /X-Robots-Tag", "noindex/],
  ] as const) {
    if (re.test(proxy)) ok(name);
    else fail("headers", `missing: ${name}`);
  }

  // This file may run at the CDN edge, so it must never be where access is
  // decided — that belongs on the server, against the database.
  if (!/requireSession|requireOwner|prisma|storeId/.test(proxy)) ok("the proxy makes no authorization decisions");
  else fail("proxy.ts", "authorization logic in an edge-run file — it belongs in lib/auth/require.ts");
}

/* ---------------------------------------------------------
   1b1i. The public front page

   One deployment answers on more than one address. On the company's own
   domain somebody who is not signed in gets a public page; on the address
   the stores have bookmarked they get the sign-in form, as they always
   have. The ways this goes wrong are all quiet: a store opens its bookmark
   to "coming soon"; the public page waits on the database and tells a
   stranger it "needs a database update"; a look-alike host is treated as
   the company's; the sign-in form turns up in a search engine.
--------------------------------------------------------- */
section("Public front page");

{
  const P = true, D = false; // production, development

  eq("the company's domain is the public site, however it is typed",
     ["dawnpos.com", "www.dawnpos.com", "DawnPOS.com", "dawnpos.com:443", "dawnpos.com."].map((h) => isPublicHost(h, P)),
     [true, true, true, true, true]);
  eq("the stores' address, previews and this machine are not",
     ["ticketledger-five.vercel.app", "ticketledger-git-dev-bizzee.vercel.app", "localhost:3000", "127.0.0.1:3000"].map((h) => isPublicHost(h, P)),
     [false, false, false, false]);
  eq("a name that merely contains the domain is somebody else's",
     ["dawnpos.com.example.com", "notdawnpos.com", "app.dawnpos.com", "dawnpos.co", "dawnpos.com@example.com"].map((h) => isPublicHost(h, P)),
     [false, false, false, false, false]);
  eq("no host at all is not the public site", [isPublicHost(null, P), isPublicHost(undefined, P), isPublicHost("", P)], [false, false, false]);
  eq("the look-at-it-locally name works on this machine and never in production",
     [isPublicHost("dawnpos.localhost:3000", D), isPublicHost("dawnpos.localhost:3000", P), isPublicHost("dawnpos.localhost", P)],
     [true, false, false]);
  eq("only the front page itself may be listed by a search engine",
     ["/", "/login", "/register", "/board", "/api/auth/me", "//"].map((path) => isPublicFrontPage("dawnpos.com", path, P)),
     [true, false, false, false, false, false]);
  eq("and on no other address", [isPublicFrontPage("ticketledger-five.vercel.app", "/", P), isPublicFrontPage(null, "/", P)], [false, false]);

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const page = read("app/page.tsx");
  const hosts = read("lib/site/hosts.ts");
  const front = read("components/site/Landing.tsx");
  const motion = read("components/site/LandingMotion.tsx");
  const frontCss = read("components/site/Landing.module.css");
  const login = read("app/login/page.tsx");
  const px = read("proxy.ts");

  /* The order is the point: a stranger is answered before the database is
     asked anything, so the public page cannot be taken down by a migration
     that has not been run. */
  const shown = page.indexOf("return <Landing />");
  eq("a stranger gets the public page before the database is asked anything",
     shown > 0 && shown < page.indexOf("databaseReady()") && shown < page.indexOf("getSession()"), true);
  eq("and only on the public site, and only with no session cookie at all",
     /const publicSite = isPublicHost\(\(await headers\(\)\)\.get\("host"\)\);\s*if \(publicSite && !\(await hasSessionCookie\(\)\)\) return <Landing \/>;/.test(page), true);
  eq("every other address still opens on the sign-in form",
     /const signedOut = publicSite \? <Landing \/> : <LoginForm \/>;/.test(page) && !/return <LoginForm \/>/.test(page) && (page.match(/return signedOut;/g) ?? []).length, 4);
  /* A cookie being present proves nothing. It may only ever choose between
     two screens for somebody signed out; the app is still handed over on
     the live row further down. */
  eq("the cookie's presence opens nothing: the app is still rendered from the live row",
     page.indexOf("prisma.user.findUnique") > shown && page.indexOf("actingStore(") < page.indexOf("<AppShell") && page.indexOf("<AppShell") > page.indexOf("getSession()"), true);

  eq("the public page is rendered on the server, with no database and no session",
     !/"use client"/.test(front) && !/prisma|lib\/auth|lib\/db|node:/.test(front), true);
  eq("it links to the sign-in form", /href="\/login"/.test(front), true);
  /* The page moves as it is scrolled, and the script that moves it is the
     only code a stranger's browser is handed. It may reach for nothing of
     the app's. */
  const reaches = [...motion.matchAll(/\bfrom\s+"([^"]+)"|\bimport\s+"([^"]+)"|\bimport\(\s*"([^"]+)"|\brequire\(\s*"([^"]+)"/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
  eq("the script that moves it imports React and nothing of the app's", reaches, ["react"]);
  eq("and talks to no server", /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|document\.cookie/.test(motion), false);
  /* Readable with the script missing: anything the stylesheet hides, dims,
     pins or leaves undrawn must be under the attribute only the script
     sets. Otherwise a blocked or failed script leaves a stranger looking
     at a page with its words at 14% and its sections a screen and a half
     tall. */
  const rules = frontCss.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((r) => r.split("{")).filter((r) => r.length >= 2)
    .map((r) => ({ sel: r[r.length - 2].trim(), body: r[r.length - 1] }));
  const waits = (body: string) => /opacity:\s*(0|0?\.[01]\d*)\s*(;|$)|scale\(0\)|stroke-dashoffset:\s*1\b|position:\s*sticky|height:\s*[2-9]\d\dvh/.test(body);
  eq("the stylesheet has states that wait for the script, so this check is looking at something", rules.filter((r) => waits(r.body)).length > 5, true);
  eq("nothing is hidden, dimmed or pinned unless the script that undoes it is running",
     rules.filter((r) => waits(r.body) && !r.sel.includes(".root[data-motion]")).map((r) => r.sel), []);
  /* globals.css gives the app's <main> a 640px column. The first build of
     this page sat inside it: a third of the window, with the sun cut off at
     both sides. */
  const mainClass = /<main\b[^>]*className=\{styles\.(\w+)\}/.exec(front)?.[1] ?? "";
  eq("the page is the width of the window, not the app's column",
     rules.some((r) => r.sel === `.${mainClass}` && /max-width:\s*none/.test(r.body) && /padding:\s*0\s*(;|$)/.test(r.body)), true);
  /* The cards' text was the app's navy instead of this page's brown: the
     stylesheet read `--ink` with a fallback, and the app's theme defines
     `--ink`, so the fallback never applied. In the night theme it would
     have been white on yellow. A name this page reads must not be one the
     app's themes set. */
  const appVars = new Set([...read("app/globals.css").matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const frontVars = [...new Set([...frontCss.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))];
  eq("the page reads colours of its own, so this check is looking at something", frontVars.length > 1, true);
  eq("the app's themes cannot recolour the public page", frontVars.filter((v) => appVars.has(v)), []);
  eq("only the script turns the motion on, and never for somebody who asked for less of it",
     !/data-motion/.test(front) && motion.indexOf("prefers-reduced-motion: reduce") > 0 && motion.indexOf("prefers-reduced-motion: reduce") < motion.indexOf('root.dataset.motion = "on"'), true);
  /* It imports nothing at all, which is the whole guarantee: proxy.ts pulls
     it in and may run at the edge, where a database client or a node:
     builtin does not exist. */
  eq("the rule about hosts imports nothing, so the edge can run it", /^\s*(import\b|.*\brequire\()/m.test(hosts), false);

  eq("the sign-in address asks whether the database is ready first",
     login.indexOf("databaseReady()") > 0 && login.indexOf("databaseReady()") < login.indexOf("getSession()"), true);
  /* Redirecting on the cookie alone traps an account that was switched
     off: the front page shows it the public page, whose link leads back. */
  eq("and sends on only an account the live row still vouches for",
     login.indexOf("prisma.user.findUnique") < login.indexOf('redirect("/")') && login.indexOf("user.disabled") < login.indexOf('redirect("/")') && login.indexOf("actingStore(") < login.indexOf('redirect("/")') && (login.match(/redirect\(/g) ?? []).length, 1);

  eq("the search-index header is withheld by that one rule and nothing else",
     /if \(!isPublicFrontPage\(request\.headers\.get\("host"\), request\.nextUrl\.pathname\)\) \{\s*response\.headers\.set\("X-Robots-Tag", "noindex, nofollow, noarchive"\);\s*\}/.test(px) && (px.match(/X-Robots-Tag/g) ?? []).length, 1);
}

/* ---------------------------------------------------------
   1b2. Profit — purchases are not cost of goods sold
--------------------------------------------------------- */
section("Profit and COGS");

// Mirrors the arithmetic in app/api/reports/summary. Kept as a pure function
// so the relationships can be asserted without a database.
function pnl(i: {
  insideSales: number;
  fuelSales: number;
  purchaseCost: number;
  purchaseRetail: number;
  fuelCost: number;
  fuelGallonsIn: number;
  fuelGallonsSold: number;
  lotterySales: number;
  commissionRate: number;
  expenses: number;
}) {
  const costToRetail = i.purchaseRetail > 0 ? i.purchaseCost / i.purchaseRetail : null;
  const insideCogs = costToRetail !== null ? i.insideSales * costToRetail : 0;
  const insideGP = i.insideSales - insideCogs;
  const fuelCpg = i.fuelGallonsIn > 0 ? i.fuelCost / i.fuelGallonsIn : null;
  const fuelCogs = fuelCpg !== null ? i.fuelGallonsSold * fuelCpg : 0;
  const fuelGP = fuelCpg !== null ? i.fuelSales - fuelCogs : 0;
  const lotteryCommission = i.lotterySales * i.commissionRate;
  const grossProfit = insideGP + fuelGP + lotteryCommission;
  return { costToRetail, insideCogs, insideGP, fuelCogs, fuelGP, lotteryCommission, grossProfit, netProfit: grossProfit - i.expenses };
}

const BASE = {
  insideSales: 100000,
  fuelSales: 0,
  purchaseCost: 0,
  purchaseRetail: 0,
  fuelCost: 0,
  fuelGallonsIn: 0,
  fuelGallonsSold: 0,
  lotterySales: 0,
  commissionRate: 0.05,
  expenses: 0,
};

{
  // A stock-up month. $70k bought at a 70% cost ratio, but only $100k sold.
  // The old formula (sales - purchases) gave $30k of profit on $100k of sales
  // in a month where you bought heavily; the retail method gives the real 30%.
  const r = pnl({ ...BASE, purchaseCost: 70000, purchaseRetail: 100000 });
  eq("cost-to-retail ratio", r.costToRetail, 0.7);
  eq("COGS follows what sold, not what was bought", r.insideCogs, 70000);
  eq("inside gross profit", r.insideGP, 30000);
}

{
  // The same 70% ratio, but a month of heavy buying: $200k purchased against
  // $100k sold. COGS must stay at $70k. Subtracting purchases would report a
  // $100k LOSS on a profitable month — the bug this replaced.
  const r = pnl({ ...BASE, purchaseCost: 140000, purchaseRetail: 200000 });
  eq("stocking up does not create a fake loss", r.insideGP, 30000);
  if (100000 - 140000 < 0 && r.insideGP > 0) ok("purchases-as-COGS would have shown a loss here; it doesn't");
  else fail("stock-up month", "expected the naive formula to differ");
}

{
  // A draw-down month: sell $100k, buy almost nothing. Profit must not spike.
  const r = pnl({ ...BASE, purchaseCost: 7000, purchaseRetail: 10000 });
  eq("drawing down inventory does not create a fake windfall", r.insideGP, 30000);
}

{
  // Fuel: 10,000 gal delivered at $30,000 = $3.00/gal. 8,000 gal pumped for
  // $27,200 ($3.40). Profit is on gallons SOLD, not the whole delivery.
  const r = pnl({ ...BASE, insideSales: 0, fuelSales: 27200, fuelCost: 30000, fuelGallonsIn: 10000, fuelGallonsSold: 8000 });
  eq("fuel COGS uses gallons pumped", r.fuelCogs, 24000);
  eq("fuel gross profit", r.fuelGP, 3200);
  if (r.fuelGP > 0) ok("a big delivery doesn't book as a loss on the day it lands");
  else fail("fuel delivery", "delivery cost swamped the day");
}

{
  // Lottery earns commission, not face value. $50k of tickets at 5% is $2,500
  // of revenue — not $50,000.
  const r = pnl({ ...BASE, insideSales: 0, lotterySales: 50000 });
  eq("lottery contributes commission only", r.lotteryCommission, 2500);
  eq("lottery face value is not booked as profit", r.grossProfit, 2500);
}

{
  // No purchases recorded: there is no cost basis, so no margin may be claimed.
  const r = pnl({ ...BASE });
  eq("no purchase basis means no invented COGS", r.insideCogs, 0);
  eq("no fuel basis means no invented fuel profit", r.fuelGP, 0);
}

{
  // Fuel sales with no delivery recorded must not book as 100% profit.
  const r = pnl({ ...BASE, insideSales: 0, fuelSales: 27200 });
  eq("fuel with no cost basis is not pure profit", r.fuelGP, 0);
}

{
  const r = pnl({ ...BASE, purchaseCost: 70000, purchaseRetail: 100000, expenses: 12000 });
  eq("net profit subtracts expenses", r.netProfit, 18000);
  eq("gross profit is unaffected by expenses", r.grossProfit, 30000);
}

{
  // The whole P&L must reconcile: sales - COGS - expenses = net.
  const r = pnl({
    ...BASE,
    fuelSales: 27200,
    purchaseCost: 70000,
    purchaseRetail: 100000,
    fuelCost: 30000,
    fuelGallonsIn: 10000,
    fuelGallonsSold: 8000,
    lotterySales: 50000,
    expenses: 12000,
  });
  const sales = 100000 + 27200;
  const reconciled = sales - (r.insideCogs + r.fuelCogs) + r.lotteryCommission - 12000;
  eq("the statement reconciles end to end", Math.round(r.netProfit * 100) / 100, Math.round(reconciled * 100) / 100);
}

{
  // A by-day table must add up to its own footer. Rows are keyed on every date
  // with activity — sales, purchases, or expenses — so a delivery on a day
  // with no sales still appears instead of only landing in the total.
  const dates = (sales: string[], purchases: string[], expenses: string[]) =>
    [...new Set([...sales, ...purchases, ...expenses])].sort();

  const rows = dates(["2026-08-15"], ["2026-08-10"], ["2026-08-12"]);
  eq("delivery- and expense-only days still get a row", rows.length, 3);
  eq("rows are in date order", rows[0], "2026-08-10");

  // And a selling-day count must not be inflated by those extra rows.
  const daily = [
    { date: "2026-08-10", insideSales: 0, fuelSales: 0 },
    { date: "2026-08-12", insideSales: 0, fuelSales: 0 },
    { date: "2026-08-15", insideSales: 100000, fuelSales: 0 },
    { date: "2026-08-16", insideSales: 0, fuelSales: 27200 },
  ];
  eq("only trading days count as days", daily.filter((d) => d.insideSales !== 0 || d.fuelSales !== 0).length, 2);
  eq("every activity day still has a row", daily.length, 4);
}

{
  // A half-filled close-out must not erase real register data. Saving a daily
  // record with 0 inside sales while the register reported $8,000 used to make
  // the day read as zero everywhere downstream.
  const entered = <T,>(v: T | undefined, fallback: T): T => (v === undefined || v === 0 ? fallback : v);
  eq("a zero close-out falls back to the register", entered(0, 8000), 8000);
  eq("a real close-out still wins", entered(7950, 8000), 7950);
  eq("a missing close-out falls back", entered(undefined, 8000), 8000);
}

/* ---------------------------------------------------------
   1c. Sales tax — wrong here means a wrong return
--------------------------------------------------------- */
section("Sales tax");

{
  const codes = Object.keys(STATE_TAX);
  eq("all 50 states plus DC are present", codes.length, 51);

  const bad = codes.filter((c) => {
    const s = STATE_TAX[c];
    return s.stateRate < 0 || s.stateRate > 12 || s.groceryRate < 0 || s.groceryRate > s.stateRate + 0.001;
  });
  if (bad.length === 0) ok("every rate is in range and grocery never exceeds the general rate");
  else fail("rate sanity", `out of range: ${bad.join(", ")}`);

  // The five states with no general sales tax. If one of these ever picks up
  // a nonzero rate by a bad edit, every store there starts over-collecting.
  const noTax = ["AK", "DE", "MT", "NH", "OR"];
  const wrong = noTax.filter((c) => STATE_TAX[c].stateRate !== 0);
  if (wrong.length === 0) ok("the five no-sales-tax states are still at 0%");
  else fail("no-tax states", `nonzero: ${wrong.join(", ")}`);

  /* Grocery rates move more often than general ones, and two sat here out
     of date: Mississippi cut groceries from 7% to 5% on 1 July 2025, and
     Arkansas ended its 0.125% on 1 January 2026. A store there was being
     told it owed tax it does not. */
  eq("Mississippi taxes groceries at 5%, not the full 7%", [STATE_TAX.MS.stateRate, STATE_TAX.MS.groceryRate], [7, 5]);
  eq("Arkansas no longer has a state tax on groceries", [STATE_TAX.AR.stateRate, STATE_TAX.AR.groceryRate], [6.5, 0]);
  eq("so a Mississippi store's food is worked out at 5% plus its local rate", resolveRates({ taxState: "MS", stateRateOverride: null, localRate: 1, localFoodRate: null }).food, 6);
  /* Florida's own rate is 6%. The 7% most stores there collect is the
     county's surtax on top, which is the store's local rate — the table
     must not swallow it, or a 6.5% county is over-collected. */
  eq("Florida is 6% before the county's surtax, and 7% with a 1% county", [STATE_TAX.FL.stateRate, resolveRates({ taxState: "FL", stateRateOverride: null, localRate: 1, localFoodRate: null }).standard, resolveRates({ taxState: "FL", stateRateOverride: null, localRate: 0.5, localFoodRate: 0 }).standard], [6, 7, 6.5]);
  eq("and Florida's note tells the owner where the other 1% goes", /county/i.test(STATE_TAX.FL.note ?? "") && /local rate/i.test(STATE_TAX.FL.note ?? ""), true);
}

{
  // Texas: 6.25% state + 2% local = 8.25%, the statutory cap.
  const r = resolveRates({ taxState: "TX", stateRateOverride: null, localRate: 2, localFoodRate: null });
  eq("TX combined standard rate", r.standard, 8.25);
  eq("TX groceries are exempt from the state portion", r.food, 2);
}

{
  // Georgia exempts groceries from the 4% state rate but not from local tax.
  const r = resolveRates({ taxState: "GA", stateRateOverride: null, localRate: 4, localFoodRate: null });
  eq("GA standard", r.standard, 8);
  eq("GA food keeps the local portion", r.food, 4);
}

{
  // Tennessee's reduced grocery rate is a real 4%, not an exemption.
  const r = resolveRates({ taxState: "TN", stateRateOverride: null, localRate: 2.75, localFoodRate: null });
  eq("TN standard", r.standard, 9.75);
  eq("TN reduced grocery rate survives", r.food, 6.75);
}

{
  // An override must not silently un-exempt food. GA groceries are 0% at the
  // state level; overriding the general rate has to keep them there.
  const r = resolveRates({ taxState: "GA", stateRateOverride: 5, localRate: 1, localFoodRate: null });
  eq("override applies to the standard rate", r.standard, 6);
  eq("override does not un-exempt groceries", r.food, 1);
}

{
  const r = resolveRates({ taxState: "FL", stateRateOverride: null, localRate: 1, localFoodRate: null });
  eq("fuel is outside the sales tax base", rateForClass("FUEL", r), 0);
  eq("exempt items owe nothing", rateForClass("EXEMPT", r), 0);
  eq("standard class uses the combined rate", rateForClass("STANDARD", r), 7);
}

{
  eq("tax rounds to the cent", taxOn(19.99, 7), 1.4);
  eq("tax on zero is zero", taxOn(0, 8.25), 0);
  eq("a 0% rate owes nothing", taxOn(500, 0), 0);
}

{
  // Backing tax out of a tax-inclusive total has to reconstruct the original.
  const gross = 108.25;
  const { base, tax } = backOutTax(gross, 8.25);
  eq("backed-out base", base, 100);
  eq("backed-out tax", tax, 8.25);
  eq("base plus tax returns the gross", Math.round((base + tax) * 100) / 100, gross);
}

{
  // At a 0% rate the whole amount is base — not an accidental divide-by-zero.
  const { base, tax } = backOutTax(50, 0);
  eq("0% leaves the amount alone", base, 50);
  eq("0% owes no tax", tax, 0);
}

{
  const r = resolveRates({ taxState: "", stateRateOverride: null, localRate: 0, localFoodRate: null });
  eq("an unset state yields a 0% rate rather than throwing", r.standard, 0);
}

/* ---------------------------------------------------------
   2. Lottery math — the formulas money depends on
--------------------------------------------------------- */
section("Lottery math");

function book(over: Partial<LotteryBook> = {}): LotteryBook {
  return {
    bookNumber: "T-1",
    gameNumber: "100",
    packNumber: "",
    gameName: "Test",
    price: 5,
    ticketCount: 100,
    totalValue: 500,
    status: "counter",
    dateReceived: "2026-09-01",
    dateActivated: "2026-09-01",
    dateSoldOut: null,
    dateReturned: null,
    activationStart: 0,
    returnValue: null,
    returnType: null,
    settled: false,
    dateSettled: null,
    flagged: false,
    lastReconciledDate: null,
    readings: {},
    ...over,
  } as LotteryBook;
}

eq("sold = end - start", soldFor(book({ readings: { "2026-09-02": 10 } }), "2026-09-02"), 10);
eq("dollars = sold x price", dollarsFor(book({ readings: { "2026-09-02": 10 } }), "2026-09-02"), 50);
eq("no reading means nothing sold", soldFor(book(), "2026-09-02"), 0);
eq(
  "sold uses the prior day's reading as start",
  soldFor(book({ readings: { "2026-09-02": 10, "2026-09-03": 25 } }), "2026-09-03"),
  15
);
eq(
  "a backwards reading never sells negative tickets",
  soldFor(book({ readings: { "2026-09-02": 30, "2026-09-03": 10 } }), "2026-09-03"),
  0
);
eq("position is the latest reading", currentPosition(book({ readings: { "2026-09-02": 10, "2026-09-05": 42 } })), 42);
eq(
  "return credit counts only unsold tickets",
  remainingValue(book({ ticketCount: 100, price: 5, readings: { "2026-09-02": 40 } })),
  300
);
eq("a fully sold book credits nothing", remainingValue(book({ readings: { "2026-09-02": 100 } })), 0);
eq(
  "an over-count can't credit a negative",
  remainingValue(book({ ticketCount: 100, readings: { "2026-09-02": 150 } })),
  0
);

{
  const data: LotteryData = {
    storeName: "T",
    legalEntity: "",
    lotteryState: "FL",
    commissionRate: 0.05,
    books: [book({ readings: { "2026-08-31": 10 } })],
    reportsByDate: {
      "2026-08-31": {
        date: "2026-08-31",
        grossSales: 1000,
        cancels: 0,
        paysOnline: 0,
        couponCash: 0,
        discounts: 0,
        paysInstant: 0,
        beginOverride: null,
        receivedReported: null,
        activatedReported: null,
        fullReturnReported: null,
        partialReturnReported: null,
        dayStarted: true,
      },
    },
    settlementAdjustments: [],
    settlementWeeks: {},
  } as unknown as LotteryData;

  const w = computeWeekTotals(data, "2026-08-30");
  eq("week gross = online + instant", w.gross, 1050);
  // Lottery is a whole-dollar business, so the commission is rounded at the
  // source rather than on the way to the screen. 5% of 1050 is 52.50, which
  // rounds to 53 — and the settlement row prints "Online + Instant - Comm."
  // beside the amount owed, so the two must be consistent with each other,
  // not merely each correct to the cent.
  eq("commission is 5% of gross, rounded to whole dollars", w.commission, 53);
  eq("owed = gross - rounded commission", w.amountOwed, 997);
  eq("the settlement line adds up as displayed", w.online + w.instant - w.commission, w.amountOwed);
  eq("commission carries no cents", w.commission, Math.round(w.commission));
  eq("owed carries no cents", w.amountOwed, Math.round(w.amountOwed));
}

eq("money formats negatives in parentheses", money(-30.5), "($30.50)");
eq("money formats positives plainly", money(1500), "$1,500.00");

// The Lottery module has its own formatter. Tickets are priced in whole
// dollars and the paper report prints whole dollars, so ".00" on every
// figure was noise on the busiest screen in the app — and that is still
// true of nearly every figure, so a whole number still prints whole.
//
// What changed is what happens when a figure ISN'T whole. It used to round,
// which was fine while the boxes could not hold cents and wrong the moment
// they could: each row would drop its cents and the rows would stop adding
// up to the total printed under them. A figure with cents now shows them.
// Everywhere else keeps money() — fuel is priced to the tenth of a cent and
// a P&L that hid cents would be wrong — so these checks exist to stop the
// two from being confused for one another.
eq("lottoMoney drops the cents on a whole figure", lottoMoney(1500), "$1,500");
eq("lottoMoney keeps thousands separators", lottoMoney(13099), "$13,099");
eq("lottoMoney parenthesises negatives", lottoMoney(-36), "($36)");
eq("but a figure with cents keeps them", lottoMoney(52.5), "$52.50");
eq("including one that would have rounded down", lottoMoney(171.4), "$171.40");
eq("and a negative one", lottoMoney(-36.25), "($36.25)");
eq("thousands and cents together", lottoMoney(13099.05), "$13,099.05");
// Which is what makes a column add up to its own total.
eq("rows and their total agree", lottoMoney(0.5) + " + " + lottoMoney(0.25) + " = " + lottoMoney(0.75),
   "$0.50 + $0.25 = $0.75");
eq("lottoMoney treats null as zero", lottoMoney(null), "$0");
eq("money still shows cents, so the two are not interchangeable", money(52.5), "$52.50");

/* ---------------------------------------------------------
   2b. Whole dollars — the Lottery module must never print cents
--------------------------------------------------------- */
section("Lottery shows whole dollars");

// Lottery does not deal in change, so every figure on that module is whole
// dollars. The rule is easy to break by accident: money() is the app-wide
// formatter and the obvious one to reach for, and a new money input copied
// from any other module arrives with step="0.01" attached. Rather than trust
// that, read the Lottery sources and prove no route to a decimal exists.
//
// Scoped to components/lottery on purpose. The rest of the app must keep
// cents — fuel is priced to the tenth of a cent, and a P&L that hid cents
// would be wrong — so this is a check about one directory, not a global rule.
{
  function lotteryFiles(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir)) {
      const fp = join(dir, e);
      if (statSync(fp).isDirectory()) lotteryFiles(fp, out);
      else if (/\.(ts|tsx)$/.test(e)) out.push(fp);
    }
    return out;
  }

  const files = lotteryFiles(join(findRoot(), "components/lottery"));
  eq("found the lottery component sources", files.length > 5, true);

  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const name = f.slice(f.indexOf("components/lottery"));

    // money() renders "$1,500.00". Only lottoMoney() belongs here.
    const callsMoney = /(?<![A-Za-z0-9_])money\(/.test(src);
    eq(`${name} does not call money()`, callsMoney, false);

    // step="0.01" used to be banned outright here, because cents went into
    // a figure the screen then rounded and the total stopped agreeing with
    // the rows above it. lottoMoney shows cents now, so the ban is lifted
    // for money — but a COUNT of books is still a whole thing, and the way
    // this goes wrong from here is a cent step landing on one of those.
    const centStep = /step=["']0?\.\d+["']/.test(src);
    if (centStep) {
      eq(`${name} only allows cents where the figure is money`,
         /half a book is not a thing|Cents are allowed/.test(src), true);
    }

    // toFixed(1|2|3) is the other way a decimal reaches the screen.
    // useScannerCapture measures milliseconds, not money, so toFixed(0) there
    // is fine — only fractional digits are the problem.
    const toFixedFrac = /toFixed\(\s*[1-9]/.test(src);
    eq(`${name} has no fractional toFixed`, toFixedFrac, false);
  }
}

/* ---------------------------------------------------------
   2c. JSX attribute strings do not process escapes
--------------------------------------------------------- */
section("No escape sequences in JSX attributes");

// title="a \u2014 b" renders the six characters backslash-u-2-0-1-4, not an
// em dash. A plain JSX attribute string is not a JavaScript string literal,
// so the escape is never interpreted — it just shows up on screen. This has
// already shipped to a real store's counter once, as a placeholder that read
// "\u2013" instead of a dash, and it is invisible in review because the code
// looks exactly like working code.
//
// Either write the character itself or wrap it in braces: title={"a \u2014 b"}.
{
  function tsxFiles(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir)) {
      const fp = join(dir, e);
      if (statSync(fp).isDirectory()) tsxFiles(fp, out);
      else if (e.endsWith(".tsx")) out.push(fp);
    }
    return out;
  }
  const root = findRoot();
  const files = [...tsxFiles(join(root, "components")), ...tsxFiles(join(root, "app"))];
  eq("found the component sources", files.length > 20, true);

  // attr="...\u...." or attr='...\x..' — a backslash escape inside a quoted
  // JSX attribute value on the same line as the attribute name.
  const bad = /\s[a-zA-Z-]+=(?:"[^"\n]*\\[unx][^"\n]*"|'[^'\n]*\\[unx][^'\n]*')/;
  const offenders = files.filter((f) => bad.test(readFileSync(f, "utf8")));
  eq(
    "no JSX attribute contains a backslash escape" +
      (offenders.length ? ` (${offenders.map((f) => f.slice(f.indexOf("components"))).join(", ")})` : ""),
    offenders.length,
    0
  );
}

/* ---------------------------------------------------------
   3. Route scoping — every API route must bind to a store
--------------------------------------------------------- */
section("API route scoping");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (e === "route.ts") out.push(p);
  }
  return out;
}

// Resolve the project root by walking up until app/api appears, so this works
// whether it's invoked directly, via npm run, or from a CI working directory.
function findRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    try {
      if (statSync(join(dir, "app/api")).isDirectory()) return dir;
    } catch {
      /* keep climbing */
    }
    dir = join(dir, "..");
  }
  throw new Error("Could not locate app/api from " + process.cwd());
}

const routes = walk(join(findRoot(), "app/api"));
// Auth routes establish identity rather than consuming it; ingest authenticates
// by connection token. Everything else must prove which store it's acting on.
const exempt = /app\/api\/auth\/(login|logout|me)\/route\.ts$|app\/api\/pos\/ingest\/route\.ts$/;

// Routes may delegate scoping to the shared CRUD factory instead of doing it
// inline. That's only acceptable if the factory itself is airtight, so verify
// it once here rather than trusting each caller.
{
  const crudSrc = readFileSync(join(findRoot(), "lib/modules/crud.ts"), "utf8");
  const factoryGuards = /requireSession/.test(crudSrc);
  const factoryScopesReads = /where:\s*\{\s*storeId:\s*session\.storeId/.test(crudSrc);
  const factoryStampsWrites = /storeId:\s*session\.storeId\s*\}/.test(crudSrc);
  const factoryChecksOwnership = /existing\.storeId\s*!==\s*session\.storeId/.test(crudSrc);

  // The factory serves ~10 routes. Because those route files only re-export
  // its handlers, the per-file scan can't see whether the guard gets the
  // request — so a bare requireSession() here silently skipped the role
  // policy on every one of them at once. It shipped exactly that way.
  if (/requireSession\(\s*\)/.test(crudSrc)) {
    fail("lib/modules/crud.ts authorizes with the request", "bare requireSession() skips the role policy on every route the factory serves");
  } else if (/requireSession\(\s*request\s*\)/.test(crudSrc)) {
    ok("lib/modules/crud.ts passes the request to its guard");
  }
  if (factoryGuards && factoryScopesReads && factoryStampsWrites && factoryChecksOwnership) {
    ok("lib/modules/crud.ts scopes reads, writes, and ownership to the session store");
  } else {
    fail(
      "lib/modules/crud.ts",
      `factory scoping incomplete (guards=${factoryGuards} reads=${factoryScopesReads} writes=${factoryStampsWrites} ownership=${factoryChecksOwnership})`
    );
  }
}

for (const r of routes) {
  const rel = r.slice(r.indexOf("app/api"));
  if (exempt.test(r)) {
    ok(`${rel} (exempt, authenticates differently)`);
    continue;
  }
  const src = readFileSync(r, "utf8");
  const viaFactory = /crudHandlers\(/.test(src);
  // An OAuth callback can't require a session — the browser returning from
  // the provider may not carry the app cookie. It proves the tenant with a
  // signed state parameter instead. Accepted only if it actually verifies
  // that signature and takes the store id from the verified payload.
  const viaSignedState = /verifyState\(/.test(src) && /verified\.storeId/.test(src);
  // requireOwner counts: it calls requireSession internally and then narrows
  // to owners. Leaving it out of this list made an owner-only route read as
  // completely unguarded, which is the opposite of the truth.
  /* Owner's mode is the one thing in the app that is meant to read across
     stores, so a route guarded by it cannot also be scoped to one. That is
     a real hole if it is ever granted loosely, so the exemption is narrow:
     the guard must be requirePlatformAdmin by name, and requirePlatformAdmin
     itself is checked below for reading the flag out of the live row rather
     than trusting the thirty-day cookie. */
  const viaPlatform = /requirePlatformAdmin\(/.test(src);
  const guarded = /requireSession|requireOwner|getSession/.test(src) || viaFactory || viaSignedState || viaPlatform;

  // The policy only applies when the request reaches the guard. A bare
  // requireSession() still authenticates, so this failure is invisible at
  // runtime — a clerk would simply be allowed everywhere.
  if (/requireSession\(\s*\)/.test(src) || /requireOwner\(\s*\)/.test(src) || /requirePlatformAdmin\(\s*\)/.test(src)) {
    fail(`${rel} passes the request to its guard`, "called requireSession()/requireOwner() with no request, so the role policy is skipped");
  } else if (/require(Session|Owner|PlatformAdmin)\(/.test(src)) {
    ok(`${rel} authorizes with the request`);
  }
  // Store-scoped is the norm; a route acting on the signed-in person only
  // (changing your own password) is correctly scoped by userId instead.
  const scoped = /session\.storeId/.test(src) || /session\.userId/.test(src) || viaFactory || viaSignedState || viaPlatform;

  if (!guarded) fail(rel, "no session check");
  else if (!scoped) fail(rel, "session checked but never scoped to a store or user");
  else
    ok(
      `${rel}${viaFactory ? " (via crudHandlers)" : viaSignedState ? " (via signed OAuth state)" : viaPlatform ? " (owner's mode — cross-store on purpose)" : ""}`
    );
}

/* ---------------------------------------------------------
   Ten stores, and no way for one to touch another.

   The stores on this deployment are permanent now, so tenancy stops being
   a thing that is roughly right and starts being the thing that must not
   break. Postgres will not help: every reference between rows is a plain
   foreign key to a primary key, so the database is perfectly willing to
   let one store's purchase be billed to another store's vendor. Only this
   code keeps them apart.

   The failure that matters is not a crash. It is a row id from somewhere
   else being accepted — a figure that is quietly wrong in two stores at
   once, which nobody notices until they are reconciling against a bank
   statement. So every mutation that takes an id from the request has to
   prove the row is this store's before it touches it.

   scripts/tenant-audit.ts asks the same question of the live data.
--------------------------------------------------------- */
{
  const MUTATE = /prisma\.(\w+)\.(update|delete|updateMany|deleteMany)\(\s*\{\s*where:\s*\{([^}]*)\}/g;
  const unproven: string[] = [];

  for (const r of routes) {
    const rel = r.slice(r.indexOf("app/api"));
    const src = readFileSync(r, "utf8");
    if (!/session/.test(src)) continue; // unguarded routes are caught above
    // Authenticates by connection token rather than by session: the store
    // comes from the token, so there is no session store to compare to.
    if (/app\/api\/pos\/ingest\//.test(r)) continue;

    for (const m of src.matchAll(MUTATE)) {
      const [, model, verb, where] = m;

      // Scoped in the where clause itself — nothing more to prove.
      if (/storeId/.test(where)) continue;
      // A compound key that starts with the store, e.g. storeId_bookNumber.
      if (/storeId_\w+/.test(where)) continue;
      // Keyed off a row already fetched in this handler: `{ id: book.id }`.
      const byFetchedRow = /\bid:\s*\w+\.\w+/.test(where);

      /* Child rows, swept by their parent's id — `{ purchaseId: id }`,
         `{ bookId: book.id }`. These are the cascade half of "replace a
         purchase's lines", and what has to be proven is the PARENT, which
         the handler did a few lines up. Proving it again here would mean
         proving a purchase line belongs to a store it has no column for.
         So the rule is softer but not absent: the handler must still have
         established ownership of something. */
      const byParentId = /\b\w+Id:\s/.test(where) && !/\bid:\s/.test(where);
      const provesSomething =
        /storeId:\s*session\.storeId/.test(src) || /!==\s*session\.storeId/.test(src);
      if (byParentId && provesSomething) continue;

      /* The two idioms this codebase uses to prove ownership, both of
         which must name the SAME model as the mutation — proving a
         purchase belongs to you says nothing about a vendor. */
      const scopedLookup = new RegExp(
        `prisma\\.${model}\\.(findFirst|findUnique)\\([^;]{0,220}storeId`
      ).test(src);
      const comparedAfterwards =
        new RegExp(`prisma\\.${model}\\.(findFirst|findUnique)`).test(src) &&
        /!==\s*session\.storeId/.test(src);

      if (scopedLookup || comparedAfterwards || byFetchedRow) continue;
      unproven.push(`${rel}  prisma.${model}.${verb}({ where: {${where.trim()}} })`);
    }
  }

  if (unproven.length === 0) {
    ok("every mutation by id proves the row belongs to the signed-in store");
  } else {
    fail(
      "tenancy",
      `a row id from the request is acted on without checking whose it is:\n    ${unproven.join("\n    ")}`
    );
  }

  /* A unique that does not lead with the store is a collision between
     stores waiting to happen: two shops cannot both have book 0163235,
     tank 1, or game 5421. */
  const schemaSrc = readFileSync(join(findRoot(), "prisma/schema.prisma"), "utf8");
  const models = schemaSrc.split(/^model /m).slice(1);
  const unscopedUniques: string[] = [];
  for (const block of models) {
    const name = block.slice(0, block.indexOf(" ")).trim();
    if (!/^\s+storeId\s+String/m.test(block)) continue; // not store-scoped
    for (const u of block.matchAll(/@@unique\(\[([^\]]+)\]\)/g)) {
      const fields = u[1].split(",").map((f) => f.trim());
      if (fields[0] === "storeId") continue;
      /* Leading with a foreign key is equally safe when the row it points
         at belongs to one store — (lineId, date) cannot collide between
         stores, because a line is already one store's. */
      const rel = new RegExp(`\\s(\\w+)\\s+@relation\\(fields: \\[${fields[0]}\\]`).exec(block);
      const parent = rel?.[1];
      const parentScoped =
        parent !== undefined &&
        new RegExp(`^model ${parent} \\{[\\s\\S]*?^\\}`, "m").exec(schemaSrc)?.[0].includes("storeId String");
      if (parentScoped) continue;
      unscopedUniques.push(`${name}: @@unique([${u[1]}])`);
    }
  }
  if (unscopedUniques.length === 0) ok("every per-store unique leads with the store");
  else fail("tenancy", `two stores would collide on:\n    ${unscopedUniques.join("\n    ")}`);

  /* Three uniques are global on purpose. Sign-in has no store picker, so a
     username identifies a person across the whole app; the other two are
     secrets that identify a store to something outside it. Listed by name
     so a fourth one has to be thought about rather than just added. */
  const globalUniques = [...schemaSrc.matchAll(/^\s+(\w+)\s+\S+[^\n]*?(?<!@)@unique/gm)]
    .map((m) => m[1])
    .sort();
  eq(`only the intended uniques are global (${globalUniques.join(", ")})`,
     globalUniques.join(","), "email,ingestToken,shareKey");
}

/* ---------------------------------------------------------
   The server must not leak into the browser bundle.

   This is not a tidiness rule. A "use client" file that imports — even
   indirectly, even for one constant — a module which reaches Prisma or a
   node: builtin does not produce a warning or a slightly larger bundle.
   Turbopack panics and the page returns 500, with an error that names the
   builtin and nothing about the import chain that pulled it in.

   It happened by importing one list of state codes from the module that
   creates stores. The list moved to lib/lottery/types.ts, which imports
   nothing; this is what stops it coming back.
--------------------------------------------------------- */
{
  const SERVER_ONLY = /from "(@\/lib\/prisma|node:[a-z/]+)"|require\("node:/;

  // What a lib module drags in with it, following @/lib imports.
  const taint = new Map<string, boolean>();
  function serverTainted(rel: string, seen = new Set<string>()): boolean {
    const cached = taint.get(rel);
    if (cached !== undefined) return cached;
    if (seen.has(rel)) return false;
    seen.add(rel);

    let src: string;
    try {
      src = readFileSync(join(findRoot(), rel + ".ts"), "utf8");
    } catch {
      try {
        src = readFileSync(join(findRoot(), rel + ".tsx"), "utf8");
      } catch {
        return false; // not a file we can see; nothing to say about it
      }
    }

    let bad = SERVER_ONLY.test(src);
    if (!bad) {
      for (const m of src.matchAll(/from "(@\/lib\/[^"]+)"/g)) {
        // `import type` is erased before the bundler ever sees it.
        const line = src.slice(src.lastIndexOf("\n", m.index) + 1, m.index);
        if (/^import\s+type\b/.test(line)) continue;
        if (serverTainted(m[1].replace(/^@\//, ""), seen)) {
          bad = true;
          break;
        }
      }
    }
    taint.set(rel, bad);
    return bad;
  }

  const clientFiles: string[] = [];
  (function walkTsx(dir: string) {
    for (const e of readdirSync(dir)) {
      if (e === "node_modules" || e === ".next" || e === "generated") continue;
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walkTsx(full);
      else if (e.endsWith(".tsx") || e.endsWith(".ts")) clientFiles.push(full);
    }
  })(join(findRoot(), "components"));

  const offenders: string[] = [];
  for (const f of clientFiles) {
    const src = readFileSync(f, "utf8");
    if (!/^["']use client["']/m.test(src)) continue;
    for (const m of src.matchAll(/from "(@\/lib\/[^"]+)"/g)) {
      const line = src.slice(src.lastIndexOf("\n", m.index) + 1, m.index);
      if (/^import\s+type\b/.test(line)) continue;
      if (serverTainted(m[1].replace(/^@\//, ""))) {
        offenders.push(`${f.slice(f.indexOf("components"))} -> ${m[1]}`);
      }
    }
  }
  if (offenders.length === 0) ok("no client component reaches Prisma or a node: builtin");
  else fail("client bundle", `server-only code pulled into the browser:\n    ${offenders.join("\n    ")}`);

  // And the specific escape hatch that caused it stays shut.
  const storesSrc = readFileSync(join(findRoot(), "lib/platform/stores.ts"), "utf8");
  eq("the store creator does not re-export the state list for clients to grab",
     /^export \{ LOTTERY_STATES \}/m.test(storesSrc), false);
  const typesSrc = readFileSync(join(findRoot(), "lib/lottery/types.ts"), "utf8");
  eq("and the file that does hold it still imports nothing", /^import /m.test(typesSrc), false);
}

/* ---------------------------------------------------------
   Local work does not happen on the live database.

   Until 21 Dec 2026 .env pointed local development at neondb — the
   database Vercel serves. Everything run from this checkout, by a person
   or by a coding agent asked to tidy up some test data, reached a real
   store's books, and Onestop has 365 of them in there.

   The sandbox fixes that, and these keep it fixed, because the way it
   comes back is somebody repointing one variable to make something work.
--------------------------------------------------------- */
section("Where this checkout is pointed");

{
  /* .env is not committed and is absent on the build machine, so its
     absence is not a failure — there is nothing to point wrongly. */
  let env: string | null = null;
  try {
    env = readFileSync(join(findRoot(), ".env"), "utf8");
  } catch {
    ok(".env is not present here, so nothing is pointed anywhere");
  }

  if (env !== null) {
    const pick = (key: string) => new RegExp(`^${key}=(.*)$`, "m").exec(env!)?.[1]?.trim() ?? "";
    const dbOf = (url: string) => /\/\/[^/]+\/([^?]+)/.exec(url)?.[1] ?? "";

    const local = dbOf(pick("DATABASE_URL"));
    const prod = dbOf(pick("PROD_DATABASE_URL"));

    eq(`local development has a database (${local || "none"})`, local.length > 0, true);
    /* The invariant, stated against PROD_DATABASE_URL rather than against
       the name "neondb", so it still holds the day production moves. */
    if (prod) {
      eq(`and it is not the live one (${local} vs ${prod})`, local !== prod, true);
    } else {
      ok("and production is not reachable from here at all, which is also fine");
    }
  }

  /* The sandbox fixes local work. It does not fix a preview deployment:
     a branch pushed to GitHub builds on Vercel by itself, and a variable
     set for "all environments" — the usual way they get set — points that
     preview at the live database. Somebody then has a link that looks
     like a safe place to try something and is not.

     Getting a setting right once is not the same as it being right, so
     the guard is in the code path instead. Tested as a table, because
     what matters is which combinations are refused, not how. */
  {
    /* No user:password@ in these. They are invented, but the credential
       scanner in CI greps for the SHAPE of a connection string and cannot
       tell an invented one from a real one — nor should it try, since the
       day it starts making exceptions is the day a real one gets through.
       The guard only reads the database name, so the host is enough. */
    const PROD = "postgresql://ep-x.aws.neon.tech/neondb?sslmode=require";
    const DEV = "postgresql://ep-x.aws.neon.tech/ticketledger_dev?sslmode=require";
    const refused = (url: string, vercelEnv?: string, allow?: string) => {
      const saved = { VERCEL_ENV: process.env.VERCEL_ENV, A: process.env.ALLOW_PROD_DB_OUTSIDE_PRODUCTION };
      process.env.VERCEL_ENV = vercelEnv;
      process.env.ALLOW_PROD_DB_OUTSIDE_PRODUCTION = allow;
      let out = false;
      try { assertSafeDatabase(url); } catch { out = true; }
      process.env.VERCEL_ENV = saved.VERCEL_ENV;
      process.env.ALLOW_PROD_DB_OUTSIDE_PRODUCTION = saved.A;
      return out;
    };

    eq("the name is read out of a connection string", databaseOf(PROD), "neondb");
    eq("and out of a sandbox one", databaseOf(DEV), "ticketledger_dev");
    eq("a connection string with no database names none", databaseOf(undefined), "");

    eq("production serves the live database", refused(PROD, "production"), false);
    eq("a PREVIEW deployment may not", refused(PROD, "preview"), true);
    eq("a preview on the sandbox is fine", refused(DEV, "preview"), false);
    eq("nor may a laptop", refused(PROD, undefined), true);
    eq("a laptop on the sandbox is fine", refused(DEV, undefined), false);
    eq("and with-prod.ts may, because it says so out loud",
       refused(PROD, undefined, "yes"), false);

    /* The build is exempt, and only the build. lib/prisma.ts builds its
       client on first import and `next build` imports everything, so
       throwing during the build failed the build instead of the request
       — and a preview that cannot build is a preview that does not
       exist. Every request afterwards is still checked. */
    const inBuild = (url: string, vercelEnv?: string) => {
      const saved = { V: process.env.VERCEL_ENV, P: process.env.NEXT_PHASE };
      process.env.VERCEL_ENV = vercelEnv;
      process.env.NEXT_PHASE = "phase-production-build";
      let out = false;
      try { assertSafeDatabase(url); } catch { out = true; }
      process.env.VERCEL_ENV = saved.V;
      process.env.NEXT_PHASE = saved.P;
      return out;
    };
    eq("a preview still builds", inBuild(PROD, "preview"), false);
    eq("but serving from it is still refused", refused(PROD, "preview"), true);

    // The guard is no use sitting in a file nobody calls.
    const client = readFileSync(join(findRoot(), "lib/prisma.ts"), "utf8");
    eq("every client goes through it", /assertSafeDatabase\(process\.env\.DATABASE_URL\)/.test(client), true);
  }

  /* Reaching production stays possible and stops being easy. */
  const wp = readFileSync(join(findRoot(), "scripts/with-prod.ts"), "utf8");
  eq("a writing run against production has to say so out loud",
     /process\.env\.I_MEAN_PROD !== "yes"/.test(wp), true);
  eq("and it names the database before it runs anything",
     /\(LIVE\)/.test(wp), true);
  eq("the read-only list is a list, not a guess",
     /const READ_ONLY = new Set\(/.test(wp), true);

  /* A fresh clone must install without credentials.

     prisma.config.ts is loaded by `prisma generate`, which postinstall
     runs. It resolved DIRECT_DATABASE_URL strictly, so `npm install`
     failed on any machine that had not been handed credentials yet —
     every new clone, every cloud agent, and CI, which worked around it
     by inventing a placeholder of its own. Generate reads the schema and
     never connects, so the placeholder belongs in the config. */
  const pcfg = readFileSync(join(findRoot(), "prisma.config.ts"), "utf8");
  eq("installing needs no credentials", /env\("DIRECT_DATABASE_URL"\)/.test(pcfg), false);
  eq("and the fallback is a dead address, not a real one",
     /127\.0\.0\.1:1\/prisma-generate-only/.test(pcfg), true);

  /* The sandbox builder must never be talked into running against
     anything else — it applies migrations, which is the one thing you
     cannot undo by reloading. */
  const dev = readFileSync(join(findRoot(), "scripts/dev-db.ts"), "utf8");
  eq("the sandbox builder refuses to migrate anything but the sandbox",
     /refusing to migrate anything but/.test(dev), true);

  /* One splitter, used by both runners. Two copies of something this
     fiddly is two chances to get dollar-quoting wrong, and the error it
     gives back does not mention the splitter. */
  /* Tested, not pattern-matched. The bug this exists to prevent is a
     split through the middle of a DO $$ ... $$ block, which Postgres
     reports as "unterminated dollar-quoted string" — an error that says
     nothing about the splitter that caused it. */
  const block = `ALTER TABLE "A" ADD COLUMN "b" TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'FREE') THEN
    ALTER TYPE "BookStatus" ADD VALUE 'FREE';
  END IF;
END $$;
-- a trailing comment, which is not a statement
CREATE INDEX "i" ON "A"("b");`;
  const split = sqlStatements(block);
  eq(`a dollar-quoted block stays in one piece (${split.length} statements)`, split.length, 3);
  eq("and keeps the semicolons inside it", (split[1].match(/;/g) ?? []).length, 2);
  eq("a comment on its own is not a statement", split.some((x) => x.startsWith("--")), false);
  const am = readFileSync(join(findRoot(), "scripts/apply-migration.ts"), "utf8");
  for (const [name, src] of [["dev-db", dev], ["apply-migration", am]] as const) {
    eq(`${name} uses the shared one`, /from "\.\.\/lib\/db\/statements"/.test(src), true);
  }
}

/* ---------------------------------------------------------
   The app refuses to serve a database it is ahead of.

   On 23 Dec 2026 Daily was down for every store, for hours, because code
   that needed a new column deployed before the migration that adds it was
   run. Nothing failed loudly: a 500 about a column, and a spinner. Deploys
   here do not run migrations and the direct endpoint is unreachable from
   the build, so the gap is a human remembering. This is the net under that.
--------------------------------------------------------- */
section("Migration readiness");

{
  /* The manifest IS the folder. A serverless bundle carries only traced
     files, so the running app reads a generated module instead of
     prisma/migrations/ — and a module that drifts from the folder is a
     guard that waves through the one migration it was written to catch.
     This is the check that makes forgetting to regenerate it fail the
     build, which is the moment to find out. */
  const dir = join(findRoot(), "prisma/migrations");
  const onDisk = readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort();
  eq(`lib/db/expectedMigrations.ts lists every migration on disk (${onDisk.length}) — if not: npx tsx scripts/migration-manifest.ts`,
     [...EXPECTED_MIGRATIONS], onDisk);
  eq("and in order, so the message names them the way the folder does",
     [...EXPECTED_MIGRATIONS].every((m, i) => i === 0 || m > EXPECTED_MIGRATIONS[i - 1]), true);
  eq("the manifest says it is generated", /GENERATED by scripts\/migration-manifest\.ts/.test(readFileSync(join(findRoot(), "lib/db/expectedMigrations.ts"), "utf8")), true);

  /* The comparison, without a database. */
  eq("nothing missing when everything is applied", missingMigrations(["a", "b"], ["a", "b"]), []);
  eq("the ones the database lacks, in code order", missingMigrations(["a", "b", "c"], ["a"]), ["b", "c"]);
  // A database AHEAD of the code — rolled back, or a hotfix run early — is
  // the safe direction for additive migrations and must not block.
  eq("a database ahead of the code is not a problem", missingMigrations(["a"], ["a", "b", "zzz"]), []);
  eq("an empty database is missing everything", missingMigrations(["a", "b"], []), ["a", "b"]);

  /* The sentence has to be enough to act on from a screenshot. */
  const msg = readinessMessage({ ok: false, kind: "unmigrated", missing: ["20261223130000_department_code_and_groups"] });
  eq("the 503 names the migration", /20261223130000_department_code_and_groups/.test(msg), true);
  eq("and the command that applies it", msg.includes(APPLY_COMMAND), true);
  eq("the command is the production one", /with-prod\.ts scripts\/apply-migration\.ts/.test(APPLY_COMMAND) && /I_MEAN_PROD=yes/.test(APPLY_COMMAND), true);
  eq("two missing reads as two", /2 database updates/.test(readinessMessage({ ok: false, kind: "unmigrated", missing: ["a", "b"] })), true);
  eq("an unreachable database is a different sentence, not a false 'unmigrated'",
     /can't be reached/.test(readinessMessage({ ok: false, kind: "unreachable", detail: "ECONNREFUSED" })), true);

  const ready = readFileSync(join(findRoot(), "lib/db/ready.ts"), "utf8");
  /* It checks. It never fixes. Applying schema changes from a request
     handler, on whichever instance woke first, unwatched, is how a
     half-applied migration ends up in production. */
  eq("the guard only ever SELECTs", /\b(ALTER|CREATE|INSERT|UPDATE|DELETE|DROP)\b/.test(ready.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), false);
  eq("a migration that started and never finished does not count as applied",
     /finished_at IS NOT NULL AND rolled_back_at IS NULL/.test(ready), true);
  eq("a success is remembered for the life of the process", /verdict\.value\.ok \|\|/.test(ready), true);
  eq("but a failure is retried, so the fix is seen without a redeploy", /RETRY_AFTER_MS/.test(ready), true);
  eq("and it never runs during the build, where there is no database",
     /NEXT_PHASE === "phase-production-build"\) return \{ ok: true \}/.test(ready), true);

  /* Wired where every path in enters. Miss one and that path is the old
     behaviour: a 500 about a column. */
  const guardSrc = readFileSync(join(findRoot(), "lib/auth/require.ts"), "utf8");
  const loginSrc = readFileSync(join(findRoot(), "app/api/auth/login/route.ts"), "utf8");
  const pageSrc = readFileSync(join(findRoot(), "app/page.tsx"), "utf8");
  for (const [name, src] of [["the API guard", guardSrc], ["login", loginSrc], ["the page", pageSrc]] as const) {
    eq(`${name} asks whether the database is ready`, /databaseReady\(\)/.test(src), true);
    eq(`${name} answers with the migration's name when it is not`, /readinessMessage\(/.test(src), true);
  }
  eq("the guard asks before it reads the cookie", guardSrc.indexOf("databaseReady()") < guardSrc.indexOf("getSession()"), true);
  eq("the page asks before it shows the sign-in form", pageSrc.indexOf("databaseReady()") < pageSrc.indexOf("getSession()"), true);
  eq("the API answers 503, not 500", /status: 503/.test(guardSrc) && /status: 503/.test(loginSrc), true);
  eq("the page shows a screen that needs no client code to render",
     /NeedsDatabaseUpdate/.test(pageSrc) && !/"use client"/.test(readFileSync(join(findRoot(), "components/NeedsDatabaseUpdate.tsx"), "utf8")), true);
}

/* ---------------------------------------------------------
   Five things asked for on 25 Dec.
--------------------------------------------------------- */
section("Reload keeps your place; departments are picked; checks have numbers");

{
  /* 1. A reload used to put everybody back on the lottery screen: module,
     tab and day were React state and nothing else. On a phone that is not
     only the reload button — the browser drops a background tab to save
     memory, so glancing at a text lost the close-out being keyed. */
  eq("a place is written into the address bar", formatRoute("daily", { tab: "purchase", date: "2026-12-25" }), "#daily?tab=purchase&date=2026-12-25");
  eq("and read back the same", parseRoute("#daily?tab=purchase&date=2026-12-25"), { module: "daily", params: { tab: "purchase", date: "2026-12-25" } });
  eq("a module alone is a place", parseRoute("#setup"), { module: "setup", params: {} });
  eq("nothing in the bar is nowhere, not a crash", parseRoute(""), null);
  // The hash is typeable, so it is input: nothing in it is trusted.
  eq("a script in the bar is not a place", parseRoute("#<script>"), null);
  eq("and a hostile value is dropped, not carried", parseRoute("#daily?tab=<img onerror=x>")?.params.tab, undefined);
  eq("an empty parameter is left out rather than written as blank", formatRoute("daily", { tab: "sale", date: undefined }), "#daily?tab=sale");
  eq("a real day is a day", isRouteDate("2026-12-25"), true);
  eq("and a made-up one is not", [isRouteDate("tomorrow"), isRouteDate(undefined), isRouteDate("2026-13-45")], [false, false, false]);
  const hr = readFileSync(join(findRoot(), "lib/hashRoute.ts"), "utf8");
  /* replaceState, never pushState: the back button has to leave the app,
     not walk back through every tab somebody tapped today. */
  eq("the bar is replaced, never pushed onto", /replaceState/.test(hr) && !/pushState\(/.test(hr), true);
  const shellSrc = readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8");
  eq("the shell comes back to the module in the bar", /readRoute\(\)/.test(shellSrc) && /writeRoute\(id\)/.test(shellSrc), true);
  /* "Reload" on a phone is very often tapping the bookmark or the
     home-screen icon again, which opens the bare address with no hash at
     all. Reported as "it takes me back to Lottery" the day the hash
     shipped. So the place is also kept on the device, and read when the
     bar has nothing to say. */
  eq("the place is also written down on the device", /localStorage\.setItem\(PLACE_KEY, next\)/.test(hr), true);
  eq("and read when the address bar says nothing", /parseRoute\(window\.location\.hash\) \?\? parseRoute\(remembered\(\)\)/.test(hr), true);
  eq("the bar wins when it does say something", hr.indexOf("parseRoute(window.location.hash)") < hr.indexOf("parseRoute(remembered())"), true);
  eq("storage that is switched off is survived, not thrown", (hr.match(/catch \{/g) ?? []).length >= 3, true);
  /* Kept per device, not per person. On a shared machine an owner's last
     screen must not be the first thing a clerk sees, locked — and signing
     out has to forget it, or the next person starts in the middle of
     whatever the last one was doing. */
  eq("only a place this login can go is restored", /if \(!canSeeModule\(role, r\.module\)\) return;/.test(shellSrc), true);
  eq("signing out forgets the place, everywhere there is a way to sign out",
     (shellSrc.match(/clearRoute\(\);/g) ?? []).length, (shellSrc.match(/logout\(\)\.then/g) ?? []).length);
  eq("and there is at least one way to sign out", (shellSrc.match(/logout\(\)\.then/g) ?? []).length >= 1, true);
  eq("forgetting clears the device and the bar both", /removeItem\(PLACE_KEY\)/.test(hr) && /location\.pathname \+ window\.location\.search/.test(hr), true);
  eq("only a module that exists", /MODULES\.some\(\(m\) => m\.id === r\.module\)/.test(shellSrc), true);
  const dailySrc = readFileSync(join(findRoot(), "components/modules/DailyModule.tsx"), "utf8");
  eq("Daily comes back to its tab and its day", /writeRoute\("daily", \{ tab, date \}\)/.test(dailySrc), true);
  eq("and only to a tab it has", /TABS as readonly string\[\]\)\.includes\(t\)/.test(dailySrc), true);

  /* 2 and 3. Departments: a fixed list, ticked, and taxed or not. */
  const keys = DEPARTMENT_CATALOG.map((c) => c.key);
  eq(`the standard list has no key twice (${keys.length})`, new Set(keys).size, keys.length);
  /* Every name a department answers to — its own and the ones stores
     already use — must lead to one department. Two entries claiming
     "Paidout" would mean which one a store gets depends on list order. */
  const claimed = new Map<string, string>();
  const clashes: string[] = [];
  for (const { name, key } of catalogNames()) {
    const k = departmentKey(name);
    const was = claimed.get(k);
    if (was && was !== key) clashes.push(`${name} (${was} and ${key})`);
    claimed.set(k, key);
  }
  eq(`no name or alias is claimed by two departments${clashes.length ? ": " + clashes.join(", ") : ""}`, clashes, []);
  /* The names real stores already have on their charts must be found, or
     every existing store's list shows up as "store's own". */
  eq("the names stores already use are recognised",
     ["Tobacco", "Fountain/Coffee", "Snacks", "Beverage", "Beer & Wine", "Food (non-taxable)", "Sandwich", "Wireless", "Incense", "Scratch Off", "Lottery Paidout"]
       .map((n) => catalogFor(n) !== null), Array(11).fill(true));
  eq("an old spelling finds the same department as the new one", catalogFor("Snacks and Chips")?.key, catalogFor("Snacks")?.key);
  eq("every one is in a group the screen draws", DEPARTMENT_CATALOG.every((c) => (CATALOG_GROUPS as readonly string[]).includes(c.group)), true);
  eq("and every group has something in it", CATALOG_GROUPS.every((g) => DEPARTMENT_CATALOG.some((c) => c.group === g)), true);
  /* The defaults that would cost money if wrong. */
  eq("fuel and lottery start out counted elsewhere, or the day reads over by the forecourt",
     ["fuel", "lottery", "scratch"].map((k) => catalogByKey(k)?.countsToDay), [false, false, false]);
  eq("the paidouts subtract", ["lottopaid", "scratchpaid", "otherpaid", "refunds"].map((k) => catalogByKey(k)?.negative), [true, true, true, true]);
  eq("nothing else does", DEPARTMENT_CATALOG.filter((c) => c.negative).length, 4);
  eq("a store's own spelling finds the standard one", [catalogFor("CIGARETTES")?.key, catalogFor("cigs")?.key], ["cigarettes", "cigarettes"]);
  eq("a name the list does not have is nobody", catalogFor("Fireworks"), null);
  eq("and a key it does not have is nobody", catalogByKey("fireworks"), null);
  /* Kratom. A Georgia store's terminal report prints it as a department of
     its own, at the full rate, and it had nowhere to go but General
     Merchandise. */
  const kratom = catalogFor("KRATOM");
  eq("Kratom is on the list, however the register spells it", kratom?.key, "kratom");
  eq("taxed, and part of the day like anything else sold", [kratom?.taxed, kratom?.countsToDay, kratom?.negative], [true, true, false]);
  /* Who has to show ID is a fact about the list, so it is asked of the
     list. Georgia law is 21 for kratom, and it is not in the Tobacco group
     that gives everything else behind the counter its 21. */
  eq("kratom needs ID at 21, like tobacco and beer", ["Kratom", "Cigarettes", "Vape", "Beer", "Liquor"].map(catalogMinAge), [21, 21, 21, 21, 21]);
  eq("lottery at 18", ["Lottery", "Scratch Off"].map(catalogMinAge), [18, 18]);
  eq("and nothing else asks: not the goods filed beside kratom, not a store's own department",
     ["Incense", "General Merchandise", "Candy", "Soda", "Grocery", "Fuel", "Fireworks", "Pet", "Pizza"].map(catalogMinAge), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  /* The whole of one Georgia store's terminal report, spelled the way its
     register prints it, misspelling included. Every line has to have
     somewhere to go, or the day is keyed with a figure left over. */
  eq("every department on a real terminal report is on the list",
     ["BEER", "CANDY", "CHIPS", "CIGERETTES", "DOG FOOD", "GAS", "GENERAL MERCHANDISE", "GROCERY", "KRATOM", "Lottery", "PIZZA", "PRE ROLL", "SNUFF", "SODA", "TOBACCO", "VAPE"]
       .map((n) => catalogFor(n)?.key ?? null),
     ["beer", "candy", "snacks", "cigarettes", "pet", "fuel", "genmerch", "grocery", "kratom", "lottery", "pizza", "prerolls", "otp", "soda", "tobacco", "vape"]);
  eq("pre-rolls come from behind the counter, so they need ID at 21", catalogMinAge("PRE ROLL"), 21);
  eq("the new ones are sold and taxed like anything else",
     ["pet", "pizza", "prerolls"].map((k) => { const c = catalogByKey(k); return [c?.taxed, c?.countsToDay, c?.negative]; }),
     [[true, true, false], [true, true, false], [true, true, false]]);

  /* Taxed or not is the only question. The four classes stay in the
     column — the tax engine reads them and a grocery-rate state still
     needs FOOD — but the answer must not throw away a finer class that
     already agrees with it. */
  eq("ticked taxed is the standard rate", classFromTaxed({ taxable: true }).taxClass, "STANDARD");
  eq("unticked is exempt", classFromTaxed({ taxable: false }).taxClass, "EXEMPT");
  eq("a grocery department ticked taxed stays grocery", classFromTaxed({ taxable: true, taxClass: "FOOD" }).taxClass, "FOOD");
  eq("fuel unticked stays fuel", classFromTaxed({ taxable: false, taxClass: "FUEL" }).taxClass, "FUEL");
  eq("a taxed class unticked is no longer taxed", classFromTaxed({ taxable: false, taxClass: "STANDARD" }).taxClass, "EXEMPT");
  eq("an edit that does not mention tax leaves it alone", classFromTaxed({ code: "104" }), { code: "104" });

  /* Two rates. That Georgia report has two tax lines — 8% on most of the
     shop, 4% on candy, chips and grocery — and taxed-or-not cannot say
     which a department is on. One more tick, and only for a store that
     charges two rates; everybody else's screen is as it was. */
  const twoRates = resolveRates({ taxState: "GA", stateRateOverride: null, localRate: 4, localFoodRate: 4 });
  const oneRate = resolveRates({ taxState: "PA", stateRateOverride: null, localRate: 0, localFoodRate: null });
  const sameRate = resolveRates({ taxState: "SD", stateRateOverride: null, localRate: 0, localFoodRate: null });
  eq("a Georgia store with a county rate charges 8% and 4%", [twoRates.standard, twoRates.food], [8, 4]);
  eq("a store with two rates is asked which one", groceryRateChoice({ taxable: true, taxClass: "STANDARD" }, twoRates), { offered: true, on: false });
  eq("and shown which departments are already on the grocery rate", groceryRateChoice({ taxable: true, taxClass: "FOOD" }, twoRates), { offered: true, on: true });
  eq("a department that is not taxed is not asked at what rate", groceryRateChoice({ taxable: false, taxClass: "EXEMPT" }, twoRates), { offered: false, on: false });
  eq("a store whose grocery food is simply not taxed is never asked", groceryRateChoice({ taxable: true, taxClass: "STANDARD" }, oneRate), { offered: false, on: false });
  eq("nor one where grocery is the full rate", groceryRateChoice({ taxable: true, taxClass: "STANDARD" }, sameRate), { offered: false, on: false });
  eq("nor anybody before the rates are known", groceryRateChoice({ taxable: true, taxClass: "STANDARD" }, null), { offered: false, on: false });
  eq("but a department left on the grocery rate can always be seen and taken off", groceryRateChoice({ taxable: true, taxClass: "FOOD" }, oneRate), { offered: true, on: true });
  eq("Setup's own hint goes by the same rule, and no longer asks for a tax class nobody can pick",
     [/hasGroceryRate\(tax\.rates\)/.test(readFileSync(join(findRoot(), "components/modules/StorePanel.tsx"), "utf8")), /Assign a tax class/.test(readFileSync(join(findRoot(), "components/modules/StorePanel.tsx"), "utf8"))], [true, false]);
  /* Asked of the tick itself as well as of what the server makes of it:
     the server would quietly mend an "untaxed" into the full rate, and a
     check that only looked there passed with the tick sending the wrong thing. */
  eq("the tick sends taxed at one rate or the other, never untaxed", [withGroceryRate(true), withGroceryRate(false)],
     [{ taxable: true, taxClass: "FOOD" }, { taxable: true, taxClass: "STANDARD" }]);
  eq("ticking it is the grocery rate, and still taxed", classFromTaxed(withGroceryRate(true)), { taxable: true, taxClass: "FOOD" });
  eq("unticking it is the full rate again, not untaxed", classFromTaxed(withGroceryRate(false)), { taxable: true, taxClass: "STANDARD" });
  /* The report itself: $49.76 at 4% and $713.06 at 8%. The register printed
     $59.08 because it rounds each sale; the sheet works it on the day's
     totals and a figure somebody typed off the report still wins. */
  const gaLine = (id: string, taxClass: "FOOD" | "STANDARD"): SheetLine => ({ id, section: "SALES", taxable: true, taxClass, negative: false, active: true });
  const gaDay = (typed: number | null) =>
    daySheetTotals([gaLine("food", "FOOD"), gaLine("rest", "STANDARD")], { food: 49.76, rest: 713.06 },
      { salesTax: { rates: twoRates, inclusive: false, typed } }).tax;
  eq("that day's tax is worked at both rates", gaDay(null)?.worked, 59.03);
  eq("where one rate on everything would have said", daySheetTotals([gaLine("food", "STANDARD"), gaLine("rest", "STANDARD")], { food: 49.76, rest: 713.06 }, { salesTax: { rates: twoRates, inclusive: false, typed: null } }).tax?.worked, 61.03);
  eq("and the register's own figure is used when it is typed", gaDay(59.08)?.used, 59.08);

  const setupRoute = readFileSync(join(findRoot(), "app/api/setup/departments/route.ts"), "utf8");
  const sheetDeptRoute = readFileSync(join(findRoot(), "app/api/daysheet/departments/route.ts"), "utf8");
  /* No typed names, on either door. A fixed list with one side door
     through the API is not a fixed list. */
  eq("Setup cannot be sent a name", /fields: \[[^\]]*"name"/.test(setupRoute), false);
  eq("Setup adds by the list's key", /catalogByKey\(body\?\.catalog\)/.test(setupRoute), true);
  eq("the close-out adds by the list's key too", /catalogByKey\(body\?\.catalog\)/.test(sheetDeptRoute), true);
  eq("and refuses a typed name", /Names aren't typed in any more/.test(sheetDeptRoute), true);
  eq("and a rename", /aren't changed here/.test(sheetDeptRoute), true);
  eq("both go through one function, so a new department starts the same from either",
     /ensureCatalogDepartment\(/.test(setupRoute) && /ensureCatalogDepartment\(/.test(sheetDeptRoute), true);
  const panel = readFileSync(join(findRoot(), "components/modules/DepartmentCatalogPanel.tsx"), "utf8");
  eq("Setup has no box to type a department's name into", /placeholder="Tobacco"|label: "Name"/.test(panel), false);
  eq("nobody is shown the tax classes to pick from", /TAX_CLASSES|Grocery food|Motor fuel/.test(panel + readFileSync(join(findRoot(), "components/modules/DepartmentsPanel.tsx"), "utf8")), false);
  eq("the grocery tick is drawn only when the rule offers it", /\{grocery\.offered && \(/.test(panel) && /const grocery = groceryRateChoice\(d, rates\)/.test(panel), true);
  eq("and it sends what the rule says, not a class of its own choosing", /onSave\(withGroceryRate\(e\.target\.checked\)\)/.test(panel), true);
  eq("the rates it goes by are the store's own", /fetch\("\/api\/tax\/settings"/.test(panel), true);
  /* 5. The Order number has to be seen to work on the screen it is typed
     on: the store's departments are listed by it, lowest first. */
  eq("Setup lists the store's departments in Order, top to bottom",
     /depts\.filter\(\(d\) => d\.active\)\.sort\(compareDepartments\)/.test(panel), true);
  eq("a lower Order number comes first, whatever the register number says",
     orderDepartments([{ code: "1", name: "Fuel", sortOrder: 3 }, { code: "201", name: "Vape", sortOrder: 1 }, { code: "104", name: "Tobacco", sortOrder: 2 }]).map((d) => d.name),
     ["Vape", "Tobacco", "Fuel"]);

  /* 4. A check has a number and an EFT has a date. */
  eq("a check with no number is refused", settlementProblem({ paidCheck: 50, checkNo: " ", paidEft: 0, eftDate: null }) !== null, true);
  eq("with its number it is fine", settlementProblem({ paidCheck: 50, checkNo: "1042", paidEft: 0, eftDate: null }), null);
  eq("an EFT with no date is refused", settlementProblem({ paidCheck: 0, checkNo: "", paidEft: 300, eftDate: null }) !== null, true);
  eq("with its date it is fine", settlementProblem({ paidCheck: 0, checkNo: "", paidEft: 300, eftDate: "2026-12-28" }), null);
  eq("cash and card ask for neither", settlementProblem({ paidCheck: 0, checkNo: "", paidEft: 0, eftDate: null }), null);
  eq("an expense paid by check needs the number", expenseProblem({ tender: "check", reference: "" }) !== null, true);
  eq("an expense paid by EFT needs the date", expenseProblem({ tender: "eft", eftDate: null }) !== null, true);
  eq("an expense paid in cash needs neither", expenseProblem({ tender: "cash" }), null);
  eq("and with them they pass", [expenseProblem({ tender: "check", reference: "2210" }), expenseProblem({ tender: "eft", eftDate: "2026-12-28" })], [null, null]);
  const buyRoute = readFileSync(join(findRoot(), "app/api/daily/purchases/route.ts"), "utf8");
  const expRoute = readFileSync(join(findRoot(), "app/api/daily/expenses/route.ts"), "utf8");
  /* The server is the rule; the form only says it sooner. */
  eq("the purchases server enforces it", /settlementProblem\(head\)/.test(buyRoute), true);
  eq("the expenses server enforces it", /refuse: expenseProblem/.test(expRoute), true);
  eq("the purchase form says so before the save", /"the check number"/.test(dailySrc) && /"the EFT date"/.test(dailySrc), true);
  /* A route file may export only its handlers — an extra export is a
     build error on the deploy, not here. */
  for (const [name, src] of [["purchases", buyRoute], ["expenses", expRoute], ["setup departments", setupRoute]] as const) {
    eq(`the ${name} route exports only handlers`, /export (async )?function (?!GET|POST|PATCH|DELETE|PUT)\w+|export const (?!\{)/.test(src), false);
  }
  const crudSrc2 = readFileSync(join(findRoot(), "lib/modules/crud.ts"), "utf8");
  /* On a PATCH the body may carry only what changed. Judged against the
     fragment, "tender: eft" with the date already on file would be
     refused; judged against the row as it will be, it is not. */
  eq("an edit is judged against the whole row, not the fragment sent",
     /cfg\.refuse\?\.\(\{ \.\.\.\(existing as Record<string, unknown>\), \.\.\.fields \}\)/.test(crudSrc2), true);
}

/* ---------------------------------------------------------
   One barcode, written four ways.

   A shop's scanner does not emit one format, and the price book matched
   barcodes as plain strings. The same tin is a twelve-digit UPC-A on the
   packet, the same number with a leading zero as EAN-13 from a European
   vendor, eleven digits once a spreadsheet has eaten that zero, and eight
   digits as UPC-E on a small pack. All four are one product and none of
   them matched any other.

   Nothing is broken today because the price book holds one item. The cost
   arrives with the first real import, as invoice lines that say "not in
   the price book" for things that are.
--------------------------------------------------------- */
section("Barcodes that are the same product");

{
  /* The determinate case, and the common one: zero-padding. These three
     are provably the same number, so the key must be identical. */
  const a = gtin("012345678905");        // UPC-A as printed
  const b = gtin("0012345678905");       // EAN-13, same number
  const c = gtin("12345678905");         // after Excel ate the zero
  eq(`UPC-A and EAN-13 are one product (${a})`, a, b);
  eq("and so is the version a spreadsheet damaged", a, c);
  eq("the key is GTIN-14", a.length, 14);
  eq("spacing and hyphens are not part of a barcode", gtin(" 0123-4567-8905 "), a);
  eq("sameProduct says so directly", sameProduct("012345678905", "0012345678905"), true);
  eq("and says no to a different product", sameProduct("012345678905", "012345678912"), false);
  eq("two empties are not a match", sameProduct("", ""), false);

  /* Shorter codes are a store's own invention — a PLU, a till key. Padding
     those to fourteen would make 7 and 007 the same thing, so they are
     compared as themselves. */
  eq("a short internal code is left alone", gtin("7"), "7");
  eq("and does not collide with another", sameProduct("7", "007"), false);

  /* The check digit, computed rather than remembered: the last digit of a
     valid barcode is whatever makes the weighted sum reach a multiple of
     ten, so this is self-checking. */
  const body = "01234567890";
  const full = body + String(checkDigit(body));
  eq(`a computed check digit validates (${full})`, checkDigitOk(full), true);
  eq("and a wrong last digit does not",
     checkDigitOk(body + String((checkDigit(body) + 1) % 10)), false);
  eq("a known-good EAN-13 validates", checkDigitOk("0" + full), true);

  /* UPC-E is a compression with four different expansion rules chosen by
     its sixth data digit, so each branch gets exercised. Asserted
     structurally — twelve digits with a self-consistent check digit —
     because the expansion is the thing under test and quoting a
     remembered pair would only test my memory of it. */
  for (const tail of ["0", "1", "2", "3", "4", "5", "9"]) {
    const e = "0" + "12345".slice(0, 5) + tail + "0";
    const full12 = expandUpcE(e);
    eq(`UPC-E ending ${tail} expands to a valid UPC-A (${full12})`,
       full12 !== null && full12.length === 12 && checkDigitOk(full12), true);
  }
  eq("an expanded UPC-E keys the same as its UPC-A form",
     gtin("01234500"), gtin(expandUpcE("01234500")!));
  eq("a nine-digit code is not UPC-E", expandUpcE("012345000"), null);
  eq("and neither is one starting 2", expandUpcE("21234500"), null);

  // Junk in, nothing out — never a key that could collide with a product.
  eq("letters are not a barcode", gtin("abc"), "");
  eq("nor is nothing", gtin(""), "");
  eq("nor is null", gtin(null), "");

  /* Scanning a shelf, which is the other half of the price book. The
     barcode in your hand and the one in the book are written differently
     as often as not, so both the lookup and the save compare canonical
     forms — otherwise this flow creates a second row for a product the
     book already has, which is worse than not finding it. */
  {
    const scan = readFileSync(join(findRoot(), "app/api/pricebook/scan/route.ts"), "utf8");
    eq("the lookup matches on the canonical barcode", /gtin\(i\.upc\) === key/.test(scan), true);
    eq("and tries the indexed renderings first", /upcVariants\(raw\)/.test(scan), true);
    eq("saving looks the item up the same way", /findByBarcode\(session\.storeId, raw\)/.test(scan), true);

    /* Stored as scanned. The canonical form is a comparison key, not a
       replacement for what the packet says. */
    eq("the barcode is stored as it was scanned", /upc: raw\.replace/.test(scan), true);

    // A price is money. Anything else is a typo or an attack.
    eq("a price must be a number and not negative",
       /Number\.isFinite\(price\) \|\| price < 0/.test(scan), true);
    eq("and is rounded to the penny", /Math\.round\(price \* 100\) \/ 100/.test(scan), true);

    /* A department id arriving in the body is the one thing here that
       could reach across stores, so it is looked up inside this one. */
    eq("a department has to belong to this store",
       /department\.findFirst\(\{[\s\S]{0,120}storeId: session\.storeId/.test(scan), true);

    // Every price that moves leaves a dated row, the same table an
    // invoice writes to, so one history covers both.
    eq("a price that changes is recorded", /priceChange\.create/.test(scan), true);
    eq("with what it was before", /oldPrice: existing \? existing\.retailPrice : null/.test(scan), true);
    eq("and nothing is recorded when nothing moved", /if \(priceMoved \|\| costMoved\)/.test(scan), true);

    /* The counter scanner is a keyboard. Supporting one is entirely a
       matter of acting on Enter in the barcode box. */
    const ui = readFileSync(join(findRoot(), "components/modules/ScanPrice.tsx"), "utf8");
    eq("a counter scanner needs no setup", /e\.key === "Enter"/.test(ui), true);
    eq("and the camera is the same reader the lottery uses",
       /import\("\.\.\/lottery\/CameraScanner"\)/.test(ui), true);
    eq("told which lengths are a retail barcode",
       /digits\.length >= 11 && digits\.length <= 14/.test(ui), true);
  }

  /* There are two mod-10 implementations in this codebase — the one above
     and the inline loop in looksLikeRetailBarcode, which decides whether a
     scan is a till UPC rather than a lottery ticket. Both are right today.
     Consolidating them would mean reaching into a well-tested lottery path
     for tidiness, so instead they are made to agree: if anybody ever
     "fixes" one, this says so. */
  {
    let compared = 0;
    const disagreed: string[] = [];
    for (let n = 0; n < 400; n++) {
      // Spread across the space rather than counting from zero, so the
      // sample is not all leading zeros.
      const body = String(n * 2_750_019 + 7).padStart(11, "0").slice(-11);
      for (const last of [checkDigit(body), (checkDigit(body) + 3) % 10]) {
        const code = body + String(last);
        compared++;
        if (looksLikeRetailBarcode(code, false) !== checkDigitOk(code)) disagreed.push(code);
      }
    }
    eq(`both check-digit implementations agree (${compared} codes)`, disagreed.slice(0, 3), []);
  }

  /* And the place it actually matters: invoice ingest matches vendor lines
     against the price book, and that is what tells an owner their margins
     cannot be tracked. */
  const ingest = readFileSync(join(findRoot(), "app/api/invoices/ingest/route.ts"), "utf8");
  eq("invoice matching compares the canonical form", /gtin\(/.test(ingest), true);
  eq("and no longer matches on the raw string", /byUpc\.get\(l\.upc\)/.test(ingest), false);
}

/* ---------------------------------------------------------
   Scanning a book onto the counter, and into a box.

   Tapping a destination saves the book outright when the game is already
   known. On a store whose catalogue is empty — a new one — it did
   nothing at all and said nothing: the tap set the destination, the
   confirm button stayed disabled, and its label still read "Add to
   counter". The missing piece is almost always the book size, which
   Pennsylvania does not publish and nothing can fill in for you.
--------------------------------------------------------- */
section("Scanning a book onto the rack");

{
  const nb = readFileSync(join(findRoot(), "components/lottery/NewBookFromScan.tsx"), "utf8");

  /* The button has to name what it is waiting for. Every reason it can
     be disabled needs a label, or it is a dead end again. */
  for (const [what, label] of [
    ["a missing price", "Enter what a ticket costs"],
    ["a missing book size", "Enter how many tickets are in the book"],
    ["an unidentified barcode", "Enter the game and pack numbers"],
  ] as const) {
    eq(`the button says so on ${what}`, nb.includes(label), true);
  }

  /* And the eye has to land on it. A greyed-out button at the bottom of a
     scrolling sheet is not where somebody is looking when the thing they
     just tapped did nothing. */
  eq("the field in the way is marked", /blockedBy === "count" \? " needs" : ""/.test(nb), true);
  eq("but only once a destination has been chosen",
     /dest === null \? null : priceNum <= 0 \? "price" : countNum <= 0 \? "count" : null/.test(nb), true);

  /* "050" as a placeholder invites a padded number, and "00" came back —
     which is zero, which blocks the book. */
  eq("the book-size placeholder does not look like a padded number",
     /placeholder="050"/.test(nb), false);

  /* The box. A book on the counter sits in a numbered box, and setting it
     afterwards from another screen is the step nobody takes. */
  eq("a destination with boxes asks for one", /const wantsBox = dest === "counter" \|\| dest === "vending"/.test(nb), true);
  eq("prefilled with the first free box in that place", /setSlot\(String\(nextFreeSlot\(data\.books, d, d === "vending" \? 1 : null\)\)\)/.test(nb), true);
  eq("and the box is saved once the book exists", /actions\.setBookSlot\(bookNumber, slotNum\)/.test(nb), true);

  /* One tap still works where there is no box to pick; counter and
     vending stop so the number can be seen before it is committed. */
  eq("the safe keeps its single tap", /if \(canSaveWith\(d\)\) void save\(d\)/.test(nb), true);
  eq("counter and vending stop to show the box",
     /if \(d === "counter" \|\| d === "vending"\)[\s\S]{0,160}return;/.test(nb), true);

  /* nextFreeSlot is the whole convenience: the common case is filling the
     hole a sold-out book left, which should need no typing. */
  const books = (slots: (number | null)[], status = "counter", vendingMachine: number | null = null) =>
    slots.map((slot, i) => ({ bookNumber: `b${i}`, slot, status, vendingMachine })) as never[];
  eq("an empty rack starts at box 1", nextFreeSlot([]), 1);
  eq("a full run carries on past the end", nextFreeSlot(books([1, 2, 3])), 4);
  eq("a gap is offered before the end", nextFreeSlot(books([1, 2, 4, 5])), 3);
  eq("an unnumbered book holds no box", nextFreeSlot(books([null, null])), 1);
  // A book in the safe has no box and must not reserve one.
  eq("and nor does one in the safe", nextFreeSlot(books([1, 2], "safe")), 1);

  /* Box 1 on the counter and box 1 in a machine are two different places,
     and two machines have a box 1 each. Pooling them — which the first
     version of this did — offers box 2 in an empty machine because the
     counter has a book in box 1, a number matching nothing on the rack.
     Caught by putting a book on the counter and another in vending and
     watching both be offered box 1. */
  eq("a full counter does not use up the machine's boxes",
     nextFreeSlot(books([1, 2], "counter"), "vending", 1), 1);
  eq("nor the machine the counter's",
     nextFreeSlot(books([1, 2], "vending", 1), "counter"), 1);
  eq("a second machine numbers from one again",
     nextFreeSlot(books([1, 2], "vending", 1), "vending", 2), 1);
  eq("but the same machine carries on",
     nextFreeSlot(books([1, 2], "vending", 1), "vending", 1), 3);
}

/* ---------------------------------------------------------
   The employee centre.

   A clerk sees three screens, and this is the one that tells them what
   to do and lets them say something back. It showed four tasks as four
   identical rows, so one that was two days overdue looked exactly like
   one due next week, and the only ranking was the order they happened
   to be created in.
--------------------------------------------------------- */
{
  const ec = readFileSync(join(findRoot(), "components/modules/InboxModule.tsx"), "utf8");

  /* Late first, then today, then dated, then undated. The date is the
     only urgent thing on the screen and it was the one thing not shown
     as urgent. */
  eq("tasks are ranked by how late they are",
     /const RANK = \{ late: 0, today: 1, soon: 2, none: 3 \}/.test(ec), true);
  eq("and overdue is counted where somebody will see it", /const late = sorted\.filter/.test(ec), true);
  eq("a due date is said in words, not as a date",
     /return days === 1 \? "tomorrow" : `in \$\{days\} days`/.test(ec), true);

  /* Colour is reserved for it. A screen where everything is coloured
     ranks nothing. */
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  eq("overdue gets the only red on the screen", /\.ec-task\.u-late\{border-left-color:var\(--red\)/.test(css), true);
  eq("and today the only gold", /\.ec-task\.u-today\{border-left-color:var\(--gold\)/.test(css), true);

  /* Ticking something off is a tick, and opening a conversation is the
     whole row — both are what the thing already looks like. */
  eq("a task is ticked off, not submitted", /className="ec-tick"/.test(ec), true);
  eq("and a conversation opens by its own row", /<button className=\{`ec-thread/.test(ec), true);
  eq("an unread one says so without being read",
     /\.ec-thread\.unread \.ec-dot\{background:var\(--gold\)/.test(css), true);

  /* Two questions, two columns, and on a phone one under the other. */
  eq("the two halves sit side by side where there is room",
     /\.ec-cols\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(330px,1fr\)\)/.test(css), true);

  // Messages read as a conversation, which is what they are.
  eq("messages are bubbles", /\.msg\{[\s\S]{0,200}border-radius:14px 14px 14px 4px/.test(css), true);
  eq("and your own are on the other side", /\.msg-mine\{[\s\S]{0,120}margin-left:auto/.test(css), true);
}

/* ---------------------------------------------------------
   The headers must not forbid what the app does.

   Permissions-Policy read `camera=()` — the camera forbidden outright —
   written when that was true, and never revisited when the ticket
   scanner was built. A header telling the browser to refuse the one
   device feature this app has, which Chromium honours strictly on a
   top-level document; Safari's looser enforcement is the only reason it
   ever appeared to work.

   Nothing failed loudly. getUserMedia simply rejects, the scanner shows
   "Camera access was refused", and it reads as the phone's permission
   prompt having been declined.
--------------------------------------------------------- */
{
  const px = readFileSync(join(findRoot(), "proxy.ts"), "utf8");
  const policy = /Permissions-Policy"[^)]*?"([^"]+)"/.exec(px.replace(/\n/g, " "))?.[1] ?? "";
  const directive = (name: string) => new RegExp(`${name}=\\(([^)]*)\\)`).exec(policy)?.[1];

  const camera = directive("camera");
  eq(`the camera is allowed to this origin (camera=(${camera ?? "absent"}))`, camera, "self");

  /* Everything the app genuinely does not use stays shut, because the
     value of this header is what it refuses. */
  for (const off of ["microphone", "geolocation", "payment", "usb"]) {
    eq(`${off} stays forbidden`, directive(off), "");
  }

  // And the component really does ask for the camera, or the above is
  // permission granted for nothing.
  const cam = readFileSync(join(findRoot(), "components/lottery/CameraScanner.tsx"), "utf8");
  const receive = readFileSync(join(findRoot(), "components/lottery/Modals.tsx"), "utf8");
  eq("receiving offers the camera", /Scan with the camera/.test(receive) && /onScan=\{scanBook\}/.test(receive), true);
  eq("a scanned book is reviewed before saving", /setReviewingScan\(true\)/.test(receive) && /Review scanned book/.test(receive), true);
  eq("saving a scanned book resumes the same camera", /if \(cameraOpen\) setReviewingScan\(false\)/.test(receive) && /paused=\{reviewingScan\}/.test(receive), true);
  eq("the camera keeps its stream while review pauses decoding", /pausedRef\.current/.test(cam) && /hidden \? \{ display: "none" \}/.test(cam), true);
  eq("because the scanner asks for it", /getUserMedia\(/.test(cam), true);
}

/* ---------------------------------------------------------
   Summary
--------------------------------------------------------- */
/* ---------------------------------------------------------
   The phone.

   A back office gets used standing at a counter as often as sitting at a
   desk, and on a phone what decides whether the app is usable is how much
   screen is left once the chrome has had its share. Signed in on an 812px
   phone there were 228 pixels of it before the first figure, and with the
   close-out sequence running, 309 — six stacked bars, 38% of the screen,
   to say where you are before saying anything you came for.

   Two of those bars were the same navigation twice. shows() ignores
   activeTab entirely while the sequence is running, so the tab row steered
   nothing: on a desktop the container query hid it anyway, and on a phone
   it sat above the step rail with its own separate back arrow.
--------------------------------------------------------- */
section("The phone");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");

  // One navigation at a time.
  eq("the tab row stands down while the sequence runs",
     /appMode === "daily" && started && dayMode !== "steps" && \(\s*<DailyTabs/.test(app), true);
  // And it must come back when the sequence is not running, or a phone has
  // no way between the panels at all.
  eq("but it is still there in review mode", /<DailyTabs/.test(app), true);

  // The phone's own measurements. Nothing is removed here — every control a
  // manager reaches on a desktop is in the same place doing the same job —
  // so each rule below is a size, not a display:none, with one exception
  // that is called out.
  const phone = css.slice(css.indexOf("@media (max-width:560px){"));
  eq("there is a phone breakpoint at all", css.includes("@media (max-width:560px){"), true);
  for (const sel of [".mobile-module-bar{", "header.app-head{", ".brand-row{", ".store-name{", ".date-chip{"]) {
    eq(`and it sizes ${sel.replace("{", "")} for a phone`, phone.includes(sel), true);
  }
  // The trading name is the one thing the phone drops: set once, never read,
  // and a whole line of a small screen every time.
  eq("the trading name is the only thing the phone hides",
     /\.legal-entity\{display:none;\}/.test(phone), true);
  eq("the store's own name is never hidden", /\.store-name\{display:none/.test(phone), false);
  eq("nor is anything you press", /\.icon-btn\{display:none/.test(phone), false);

  /* Five headline figures as five full-width cards is 550 pixels of
     scrolling to read five short numbers. Two across reads the same. */
  eq("the tiles pair up on a phone", /\.tiles\{grid-template-columns:repeat\(auto-fit,minmax\(142px,1fr\)\)/.test(phone), true);
  eq("but the headline keeps its own row", /\.tile\.hero\{grid-column:1 \/ -1;\}/.test(phone), true);

  /* A month grid is eleven columns and a phone is three of them wide. The
     date column already stays put; what was missing was any sign the other
     eight existed, since a table clipped exactly at the screen edge looks
     finished. The shade is painted on the scrolling box with local
     attachment, so it takes itself away at the end of the scroll rather
     than needing a listener to do it. */
  eq("a phone says there is more table to the right",
     /\.table-scroll\{[^}]*radial-gradient\(farthest-side at 100% 50%/.test(phone), true);
  eq("and the hint removes itself at the end of the scroll", /no-repeat local,/.test(phone), true);
  eq("the grid tightens so more columns fit", /table\.grid-table\{font-size:11px;\}/.test(phone), true);

  /* None of it may reach the desktop, which is sized for a desktop. */
  const beforePhone = css.slice(0, css.indexOf("@media (max-width:560px){"));
  eq("the desktop table keeps its own size", /table\.grid-table\{font-size:11\.5px;\}/.test(beforePhone), true);
  eq("and the desktop has no scroll shade", /radial-gradient\(farthest-side at 100% 50%/.test(beforePhone), false);

  /* ---- A named area that does not exist is not ignored ----

     The panels name grid areas. Below 760px no areas are defined for them
     to land in — and an undefined named area is not dropped, it becomes an
     implicit named line, and the browser grows implicit TRACKS to satisfy
     it. Four panels naming four areas that did not exist gave a phone a
     silent two-column grid, and whichever panel was showing sat in one of
     those columns at half the width of the screen with the rest left blank
     beside it. Selling was unusable.

     So the names belong to the widths that define areas for them, and the
     base says one column out loud. */
  // From the base block to the next container query AFTER it — the tabs
  // switch uses the same query and comes earlier in the file.
  const dailyStart = css.indexOf("#dailyMain{");
  const dailyBase = css.slice(dailyStart, css.indexOf("@container mainarea (min-width:760px)", dailyStart));
  eq("a phone's daily grid is one column, said out loud",
     /grid-template-columns:1fr;/.test(dailyBase), true);
  for (const id of ["report", "counter", "receive", "return"]) {
    eq(`and nothing claims the ${id} area before there is one`,
       new RegExp(`#dailyMain #panel-${id}\\{grid-area:${id};\\}`).test(dailyBase), false);
  }
  const twoCol = css.slice(css.indexOf("@container mainarea (min-width:760px)", dailyStart));
  eq("the names start where the areas do",
     /#dailyMain #panel-report\{grid-area:report;\}/.test(twoCol), true);

  /* ---- Typing on a phone ----

     Mobile Safari zooms the page in whenever it focuses a field whose text
     is under 16px, and does not zoom back out. Every input here was 12.5 or
     13px, so closing out a day — twenty-odd number fields tapped one after
     another — meant the page jumping to a zoomed view on the first tap and
     staying there. 16px is not a style choice, it is the number that stops
     the zoom, so a smaller one on a phone is a bug however it reads. */
  const phoneInputs = phone.slice(phone.indexOf("Typing on a phone"));
  eq("phone fields are the size that stops iOS zooming", /font-size:16px;/.test(phoneInputs), true);
  eq("and the ones you type figures into are tappable",
     /\.form-field input,\.form-field select\{min-height:40px;\}/.test(phoneInputs), true);
  eq("including the ones inside a table", /table\.data-table td input\[type=number\]\{min-height:34px/.test(phoneInputs), true);
  // Desktop keeps the dense sizes it was designed around.
  eq("the desktop field is still a desktop field",
     /\.field-row input\[type=number\], \.field-row input\[type=text\]\{[^}]*font-size:14px;/.test(beforePhone), true);
}

/* ---------------------------------------------------------
   Two money fields may not share one key.

   The date in a close-out field's key is deliberate: it remounts every
   field when the day changes, which is what clears a half-typed figure
   from yesterday. But these are SIBLINGS, and React matches children by
   key — two siblings sharing one key let it reuse the wrong instance.
   On "Totalizer begin" and "Totalizer end", or "Opening money" and
   "Closing money", that is a figure landing in the wrong box. It showed
   up as 26 duplicate-key warnings on every load of the close-out.
--------------------------------------------------------- */
section("Close-out field keys");

{
  const sheet = readFileSync(join(findRoot(), "components/modules/DaySheet.tsx"), "utf8");

  // Nothing is keyed on the bare date any more.
  eq("no sibling is keyed on the date alone", /key=\{date\}/.test(sheet), false);

  // The remount-on-date-change is kept — the date is still in every key.
  const keys = sheet.match(/key=\{`[^`]+`\}/g) ?? [];
  eq("the close-out still keys its fields", keys.length >= 10, true);

  // And every one of them is distinct.
  const fieldKeys = keys.filter((k) => k.includes("${date}"));
  eq("every dated field key is unique", new Set(fieldKeys).size, fieldKeys.length);
  eq("and the date is still in them", fieldKeys.length >= 10, true);
}

/* ---------------------------------------------------------
   The Daily toolbar, the fuel row, and the navy column.

   Four complaints from one screen, and three of them were the same kind of
   mistake: a box sized in fixed pixels for numbers that are wider than
   that, and a colour asked to cover a page while being told it was one
   screen tall.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   The lottery screen, minus the lecture.

   Three panels each opened with a paragraph of prose — four lines above
   the Counter alone — and every book in a list that runs to fifty on a
   real counter took two rows because its name sat under its number. Both
   are rent the screen pays every day for something read twice.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   A hue a price.

   The tiers were one espresso colour in eight shades. Tidier, and harder
   to use: $30 against $20 against $10 is three browns a step apart, so
   telling them apart meant reading the number — at which point the badge
   was doing nothing the text was not already doing. Somebody scanning a
   rack of fifty books is matching colour, not reading.

   Distinct hues cost nothing as long as every one stays readable, and
   that is the part worth holding: these are tokens, two themes, sixteen
   combinations, and a single hand-picked colour can quietly drop one of
   them below legible.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   Setup, as a list of places.

   Eight pills across the top told you the names and nothing else. A rail
   down the side says the same names, keeps them in view while you work
   inside one, and has room for the number beside each — which is most of
   what you want to know about a setup list before you open it. Fifty-nine
   vendors is a different screen from none.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   Reading a counter list the way a rack is read.

   Fifty rows, each repeating its own price chip and each printing "0  $0"
   for the forty-seven books that did not sell today. A clerk standing at
   the rack is looking for two things: which price band they are in, and
   which books moved. Everything else on those rows is in the way of both.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   Typing a figure with cents in it.

   The report boxes ran every keystroke through digitsOnly, which strips
   every non-digit. That was written as a whole-dollar policy — the paper
   report prints whole dollars, so cents could only be a typo — but what
   it actually did was DELETE the decimal point and close the digits up.
   171.50 was stored as 17150. A hundred times the figure, with no
   warning, in a box that feeds the day's cash balance and the week's
   settlement. Refusing cents and multiplying by a hundred are not the
   same refusal, and only one of them is safe.
--------------------------------------------------------- */
section("Money typed into a report box");

{
  // The bug, as it was: the point is kept and the figure is the figure.
  eq("a figure with cents survives", moneyFromInput("171.50"), 171.5);
  eq("and is not multiplied by a hundred", moneyFromInput("171.50") === 17150, false);
  eq("whole dollars still work", moneyFromInput("456"), 456);

  // What people actually type into a money box.
  eq("a currency symbol is ignored", moneyFromInput("$45.25"), 45.25);
  eq("so are thousands commas", moneyFromInput("1,234.56"), 1234.56);
  eq("and stray spaces", moneyFromInput("  89.10  "), 89.1);

  // A stutter on the point must not become a different number.
  eq("a second point is dropped, not obeyed", moneyFromInput("171.5.5"), 171.55);
  eq("a leading point reads as cents", moneyFromInput(".75"), 0.75);
  eq("a trailing point is just the whole", moneyFromInput("45."), 45);

  // Nothing typed is nothing, not zero — the Begin box needs to tell the
  // difference between "somebody counted nought" and "nobody has said".
  eq("an empty box is nothing", moneyFromInput(""), null);
  eq("and so is a lone point", moneyFromInput("."), null);
  eq("and so is text", moneyFromInput("abc"), null);
  // But a typed zero IS a figure.
  eq("a typed zero is a figure", moneyFromInput("0"), 0);

  // Money is rounded to the cent; a third decimal is a slip.
  eq("a third decimal rounds to the cent", moneyFromInput("1.005"), 1.01);
  eq("and does not accumulate", moneyFromInput("19.999"), 20);

  // A minus is stripped rather than stored: the server refuses negatives on
  // these boxes, and a minus in one of them is a stray keystroke.
  eq("a minus sign does not make it through", moneyFromInput("-5"), 5);

  const panels = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");
  eq("no money box strips the point any more", /digitsOnly\(e\.target\.value\)/.test(panels), false);
  eq("the boxes accept cents", (panels.match(/step="0\.01"/g) ?? []).length >= 3, true);
  // A book is a whole thing: "2.5 books received" is not a figure.
  eq("but a count of books stays whole", /half a book is not a thing/.test(panels), true);
}

/* ---------------------------------------------------------
   Bringing a rack over from another app.

   A store switching does not start with an empty rack: it has a hundred
   books out, part-sold, and the money in them is the Begin figure every
   later day is measured from. The file comes from Elistars, or the next
   app, or somebody's spreadsheet — so columns are matched by meaning, the
   way the POS adapters do it, and nothing is written until a plan has been
   read back.
--------------------------------------------------------- */
/* ---------------------------------------------------------
   A day brought over from another app.

   This app DERIVES scratch-off sales from book readings, which is right
   for a day run here and impossible for a day run somewhere else: there
   are no readings behind it. Left alone, importing a store's history
   would reproduce its online sales and silently recompute every month of
   scratch-off to nothing — at Onestop that is $18,076 of October becoming
   $0, which is the biggest number on the screen.

   So an imported day carries its own figure and is shown as given. The
   part that matters is the OTHER half: a day this app ran must be
   completely untouched by any of it.
--------------------------------------------------------- */
section("Imported lottery days");

{
  const book = (price: number, readings: Record<string, number>) =>
    ({ bookNumber: "1", gameNumber: "1", price, ticketCount: 100, status: "counter",
       activationStart: 0, readings } as unknown as LotteryBook);

  const live = {
    books: [book(10, { "2026-03-04": 5 })],
    reportsByDate: { "2026-03-04": { date: "2026-03-04", paysInstant: 0 } },
  } as unknown as LotteryData;

  // A normal day: derived from the readings, exactly as before.
  eq("a day run here is derived from its readings", instantSalesTodayTotal(live, "2026-03-04"), 50);
  eq("and is not an imported day", isImportedDay(live, "2026-03-04"), false);

  const imported = {
    books: [],
    reportsByDate: {
      "2026-03-04": {
        date: "2026-03-04", paysInstant: 0,
        instantImported: 18076, importedAt: "2026-11-24T10:00:00.000Z", importedFrom: "Elistars",
      },
    },
  } as unknown as LotteryData;

  eq("an imported day uses the figure it came with", instantSalesTodayTotal(imported, "2026-03-04"), 18076);
  eq("and says that is what it is", isImportedDay(imported, "2026-03-04"), true);
  // Without the figure it is not an import — a timestamp alone must not make
  // a real day start reading zero.
  const stamped = {
    books: [book(10, { "2026-03-04": 5 })],
    reportsByDate: { "2026-03-04": { date: "2026-03-04", importedAt: "2026-11-24T10:00:00.000Z" } },
  } as unknown as LotteryData;
  eq("a timestamp with no figure does not hijack the day", instantSalesTodayTotal(stamped, "2026-03-04"), 50);
  eq("nor count as imported", isImportedDay(stamped, "2026-03-04"), false);
  // And a figure with no timestamp is not one either: both are set together,
  // so one alone is a half-written row rather than an import.
  const halfWritten = {
    books: [book(10, { "2026-03-04": 5 })],
    reportsByDate: { "2026-03-04": { date: "2026-03-04", instantImported: 99 } },
  } as unknown as LotteryData;
  eq("a figure with no timestamp does not either", instantSalesTodayTotal(halfWritten, "2026-03-04"), 50);

  // An imported day for ONE date must not change any other date.
  const mixed = {
    books: [book(10, { "2026-03-05": 5 })],
    reportsByDate: {
      "2026-03-04": { date: "2026-03-04", instantImported: 18076, importedAt: "2026-11-24T10:00:00.000Z" },
    },
  } as unknown as LotteryData;
  eq("the day beside an imported one is still derived", instantSalesTodayTotal(mixed, "2026-03-05"), 50);
  eq("and is not marked imported", isImportedDay(mixed, "2026-03-05"), false);

  // Prizes paid still come off, on an imported day as on any other.
  const withPays = {
    books: [],
    reportsByDate: {
      "2026-03-04": { date: "2026-03-04", paysInstant: 76,
        instantImported: 18076, importedAt: "2026-11-24T10:00:00.000Z" },
    },
  } as unknown as LotteryData;
  eq("pays come off an imported day too", instantNetForDate(withPays, "2026-03-04"), 18000);

  // An imported zero is a real figure, not a missing one.
  const zero = {
    books: [book(10, { "2026-03-04": 5 })],
    reportsByDate: {
      "2026-03-04": { date: "2026-03-04", instantImported: 0, importedAt: "2026-11-24T10:00:00.000Z" },
    },
  } as unknown as LotteryData;
  eq("an imported nought is a figure, not a gap", instantSalesTodayTotal(zero, "2026-03-04"), 0);

  // The columns have to survive the round trip or none of this reaches a screen.
  const ser = readFileSync(join(findRoot(), "lib/lottery/serialize.ts"), "utf8");
  for (const f of ["instantImported", "importedAt", "importedFrom"]) {
    eq(`${f} comes out of the database`, new RegExp(`${f}:`).test(ser), true);
  }
}

section("Importing a rack");

{
  /* The parser. The one thing it has to get right is the thing a split on
     commas gets wrong. */
  {
    const { headers, rows } = parseDelimited('Book,Game Name,Price\n1539-0847265,"CASH, MONEY",20');
    eq("a quoted comma does not split a row", rows[0]?.length, 3);
    eq("and the comma stays in the value", rows[0]?.[1], "CASH, MONEY");
    eq("headers come off the first line", headers, ["Book", "Game Name", "Price"]);
  }
  eq("an escaped quote survives", parseDelimited('A\n"say ""hi"""').rows[0]?.[0], 'say "hi"');
  // Excel writes tabs when you save as text, and a BOM in front of everything.
  eq("a tab file is read as a tab file", parseDelimited("Book\tPrice\n123\t20").rows[0], ["123", "20"]);
  eq("Excel's byte-order mark is not part of the first header",
     parseDelimited("\uFEFFBook,Price\n1,2").headers[0], "Book");
  eq("blank lines are not books", parseDelimited("Book\n1\n\n\n2").rows.length, 2);
  eq("an empty file is an empty file", parseDelimited("").headers.length, 0);

  /* Columns by meaning. */
  {
    const cols = matchColumns(["Book #", "Game #", "Game Name", "Price", "Tickets", "Rcvd", "Box #"]);
    eq("book and game are told apart", cols.bookNumber === 0 && cols.gameNumber === 1, true);
    eq("the name is not mistaken for the number", cols.gameName, 2);
    eq("Rcvd is a received date", cols.dateReceived, 5);
    eq("a box number is a slot", cols.slot, 6);
  }
  // Elistars prints its price column as "$$".
  eq("a dollar-sign header is a price", matchColumns(["Book", "$$"]).price, 1);

  /* The shapes other apps write dates and money in. */
  eq("a US date becomes ours", normalizeImportDate("7/24/2026"), "2026-07-24");
  eq("a two-digit year is this century", normalizeImportDate("11/6/26"), "2026-11-06");
  eq("one of ours is left alone", normalizeImportDate("2026-07-24"), "2026-07-24");
  eq("a 13th month is not a date", normalizeImportDate("13/1/2026"), null);
  eq("and neither is nothing", normalizeImportDate(""), null);
  eq("a dollar sign is not part of the number", importNumber("$1,500.00"), 1500);
  eq("an empty cell is not zero", importNumber(""), null);
  eq("and neither is a word", importNumber("n/a"), null);

  /* Where a book is. Anything unrecognised goes to the safe, because a book
     guessed onto the counter counts as selling and moves the day's money. */
  eq("counter is the counter", normalizeStatus("Counter"), "counter");
  eq("a machine is vending", normalizeStatus("Vending Machine 2"), "vending");
  eq("returned is returned", normalizeStatus("Returned to Lotto"), "returned");
  eq("a word nobody knows goes to the safe", normalizeStatus("¯\\_(ツ)_/¯"), "safe");
  eq("and so does an empty cell", normalizeStatus(""), "safe");

  /* The plan itself. */
  const file = [
    "Book #,Game #,Game Name,Price,Tickets,Rcvd,Status,End",
    "1539-0847265,1539,Cash Blitz,20,30,7/24/2026,Counter,12",
    "1555-1383502,1555,500x The Cash,50,20,7/24/2026,Safe,",
  ].join("\n");

  {
    const plan = planImport(file, [], {});
    eq("both books are ready", plan.ready.length, 2);
    eq("nothing was skipped", plan.skipped.length, 0);
    eq("the date came across", plan.ready[0].dateReceived, "2026-07-24");
    eq("so did where it is", plan.ready[0].status, "counter");
    eq("and the reading", plan.ready[0].endReading, 12);
    eq("an empty reading is nothing, not nought", plan.ready[1].endReading, null);
  }

  // A book already on file is left alone. An import brings history in; it
  // does not correct what is already counted.
  {
    const plan = planImport(file, ["1539-0847265"], {});
    eq("a book already on file is skipped", plan.ready.length, 1);
    eq("and says why", plan.skipped[0]?.reason, "already on file — left as it is");
    eq("by book number, whatever its case", planImport(file, ["1539-0847265".toLowerCase()], {}).ready.length, 1);
  }

  // The catalog decides a game's price. This is the rule that stops one
  // mistyped row redefining a game and doubling the money on every ticket.
  {
    const plan = planImport(file, [], { "1539": 10 });
    eq("a row that disagrees with the catalog is refused", plan.ready.length, 1);
    eq("and names both figures", plan.skipped[0]?.reason, "game 1539 is $10 on file, this row says $20");
    // A game priced at nothing yet is not a disagreement.
    eq("an unpriced game is not a conflict", planImport(file, [], { "1539": 0 }).ready.length, 2);
  }

  // The same book twice in one file is one book.
  eq("a file that repeats itself imports once",
     planImport([file, "1539-0847265,1539,Cash Blitz,20,30,7/24/2026,Counter,12"].join("\n"), [], {}).ready.length, 2);

  // Rows that cannot become books say so rather than becoming half a book.
  {
    const bad = [
      "Book #,Price,Tickets",
      ",20,30",
      "1111-1,0,30",
      "1111-2,5.5,30",
      "1111-3,20,0",
      "1111-4,20,30",
    ].join("\n");
    const plan = planImport(bad, [], {}, "2026-01-01");
    eq("only the good row is ready", plan.ready.length, 1);
    eq("four rows are explained", plan.skipped.length, 4);
    eq("a row with no book number says so", plan.skipped[0].reason, "no book number");
    eq("a free book is not a price", plan.skipped[1].reason, "price of 0 is not a whole dollar");
    eq("nor is half a dollar", plan.skipped[2].reason, "price of 5.5 is not a whole dollar");
    eq("an empty book is not a book", plan.skipped[3].reason, "ticket count of 0 is not a whole number");
    // The line number is the line in their file, counting the header as 1.
    eq("a skipped row names its line", plan.skipped[0].line, 2);
  }

  // A file missing a column nothing can be built without says so up front,
  // rather than skipping every row one at a time.
  {
    const plan = planImport("Game,Name\n1539,Cash Blitz", [], {});
    eq("a file with no book number is refused whole", plan.missing.includes("bookNumber"), true);
    eq("and nothing is planned from it", plan.ready.length, 0);
  }

  // Received date can come from the screen when the file has no column for
  // it, because some exports simply do not carry one.
  {
    const noDate = "Book,Price,Tickets\n2222-1,20,30";
    eq("a fallback date is used when the file has none",
       planImport(noDate, [], {}, "2026-03-04").ready[0]?.dateReceived, "2026-03-04");
    eq("and without one the row is skipped",
       planImport(noDate, [], {}, "").skipped[0]?.reason, "no received date, and no date given to fall back on");
  }
}

section("The counter list");

{
  const b = (price: number) => ({ price });

  // The rack runs in price order, so a chip marks a change of band.
  eq("the first row always starts a band", startsPriceBand([b(50), b(50)], 0), true);
  eq("a row under the same price does not", startsPriceBand([b(50), b(50)], 1), false);
  eq("a row under a different price does", startsPriceBand([b(50), b(30)], 1), true);
  eq("and back up again counts too", startsPriceBand([b(30), b(50), b(50), b(30)], 3), true);
  // A list that is NOT in price order gets a chip on every row rather than
  // banding books that are not actually together on the rack.
  eq("an unsorted list bands nothing",
     [0, 1, 2, 3].every((i) => startsPriceBand([b(50), b(30), b(50), b(30)], i)), true);
  // Nothing to read off the end of the list.
  eq("an empty list is safe", startsPriceBand([], 0), true);
  eq("and so is a single book", startsPriceBand([b(20)], 0), true);

  const panels = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  eq("the counter uses it", /const bandStart = startsPriceBand\(books, i\)/.test(panels), true);
  eq("and a row inside a band shows the stub instead", /className=\{`flag-tick \$\{tierClass\(b\.price\)\}`\}/.test(panels), true);
  // The safe is in book order, not price order — every row carries its own.
  eq("the safe keeps a price on every row",
     /are no bands to mark here/.test(panels), true);

  /* Forty-seven rows of "0  $0" is forty-seven rows to step over to find
     the three that sold. Blank is what a paper count sheet does. */
  eq("a book that sold nothing shows nothing", /\{sold \|\| ""\}/.test(panels), true);
  eq("and no dollars either", /\{sold \? lottoMoney\(dollarsFor\(b, selectedDate\)\) : ""\}/.test(panels), true);

  /* The answer goes where the eye starts, and stops being furniture. */
  eq("the cash balance is a line, not a block",
     /\.balance\{padding:0 0 8px;margin-bottom:8px;border-bottom:2px solid/.test(css), true);
  eq("negative is the one state worth a colour",
     /\.balance\.negative \.balance-sum \.v\{color:var\(--red\);\}/.test(css), true);
  /* Four bordered cards to say "these are the figures off the terminal". */
  eq("the report column reads as one list",
     /#panel-report \.tape\{border:none/.test(css), true);
  eq("with a rule between sections rather than a box around each",
     /#panel-report \.tape \+ \.tape\{padding-top:9px;border-top:1px solid/.test(css), true);
}

section("The setup rail");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const setup = readFileSync(join(findRoot(), "components/modules/SetupModule.tsx"), "utf8");
  const shell = readFileSync(join(findRoot(), "components/lottery/Shell.tsx"), "utf8");
  const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");

  eq("setup is a rail, not a row of pills", /className="setup-rail"/.test(setup), true);
  eq("and the pills are gone", /className="pill-tabs"/.test(setup), false);
  // The counts are the point of the rail, so they are read where the rail
  // is drawn rather than inside each panel — otherwise the number only
  // appears once you have already opened the thing it describes.
  for (const list of ["departments", "vendors", "accounts", "banks"]) {
    eq(`${list} is counted for the rail`,
       new RegExp(`useCollection\\("/api/setup/${list}"`).test(setup), true);
  }
  eq("a count of nothing is not shown", /s\.count !== undefined && s\.count > 0/.test(setup), true);
  // It has to stay legible on the selected row, which is the one place the
  // background changes underneath it.
  eq("the count survives selection", /\.setup-rail button\.on \.sr-count\{/.test(css), true);
  // One column on a phone: a 186px rail beside a form is not a phone layout.
  eq("the rail only sits beside the body when there is room",
     /@container mainarea \(min-width:820px\)\{\s*\.setup-shell\{grid-template-columns:186px/.test(css), true);

  /* The download button. A JSON dump of the whole store, top right of every
     lottery screen, next to the settings cog — one mis-click from a clerk
     and the store's books are in their Downloads folder. */
  eq("the header no longer offers a backup download", /aria-label="Export backup"/.test(shell), false);
  eq("and nothing is left wired to it", /onExport/.test(shell) || /onExport/.test(app), false);
  eq("the settings cog stays", /aria-label="Store settings"/.test(shell), true);
}

section("Price badges");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  const tiers = ["50", "30", "20", "10", "5", "3", "2", "1"];
  // Each theme's block, so the light and dark values are read apart.
  const lightBlock = css.slice(0, css.indexOf('[data-theme="dark"]'));
  const darkBlock = css.slice(css.indexOf('[data-theme="dark"]'));

  const tokenIn = (block: string, name: string) =>
    (block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) ?? [])[1] ?? null;

  const srgb = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgb(v / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  for (const [label, block] of [["light", lightBlock], ["dark", darkBlock]] as const) {
    const ink = tokenIn(block, "tier-label");
    eq(`the ${label} theme says what colour the type is`, typeof ink === "string", true);
    const seen = new Set<string>();
    for (const t of tiers) {
      const bg = tokenIn(block, `tier-${t}`);
      eq(`$${t} has a ${label} colour of its own`, typeof bg === "string", true);
      if (!bg || !ink) continue;
      seen.add(bg.toUpperCase());
      // AA for normal text. A badge nobody can read is worse than no badge.
      const c = contrast(bg, ink);
      eq(`and $${t} is legible on it in ${label} (${c.toFixed(2)}:1)`, c >= 4.5, true);
    }
    // Eight shades of one colour is what this replaced, so "all different"
    // is the whole point rather than a detail.
    eq(`no two ${label} prices share a colour`, seen.size, tiers.length);
  }

  // Wired through a token per tier, not eight hand-written pairs, so the
  // two themes cannot drift apart one tier at a time.
  eq("the badges read their colour from the tokens",
     /\.flag\.tier-50\{background:var\(--tier-50\);\}/.test(css), true);
  eq("and their type colour from one place",
     /\.flag\[class\*="tier-"\]\{color:var\(--tier-label\);\}/.test(css), true);
}

section("A quieter lottery screen");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const panels = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");

  // The explanation is kept, not deleted — somebody meets this screen once.
  // It is just folded behind an icon rather than printed across the top.
  eq("no panel opens with a paragraph any more", /className="helper-banner"/.test(panels), false);
  eq("the explanation is folded away instead",
     (panels.match(/className="helper-note"/g) ?? []).length, 2);
  // details/summary: no state, no JavaScript, remembers nothing — right for
  // something read twice and then never again.
  eq("and it costs nothing to carry", /<details className="helper-note">/.test(panels), true);
  eq("the icon is the whole of it when closed", /\.helper-note > summary\{/.test(css), true);

  /* A name under a number doubles the height of every row in the list. */
  eq("a book is one line", /\.book-cell \.book-line\{display:inline-flex/.test(css), true);
  eq("with its name beside the number", /\.book-cell \.book-game\{\s*display:inline-block/.test(css), true);
  // Both halves matter: an inline name under a block line still breaks.
  eq("and the name is still there to find a row by", /className="book-game"/.test(panels), true);

  /* The counter is a list, not a form. */
  eq("the counter's rows are tight",
     /#panel-counter table\.data-table th, #panel-counter table\.data-table td\{padding:3px 6px;\}/.test(css), true);

  /* The Return panel is gone. Every figure it showed was already on the
     report — the counts against the paper in BOOK COUNTS, the money as the
     two deductions on the inventory tape — and the one thing it uniquely
     did, returning a book, belongs on the book, not in a column of its
     own. "Return to Lotto" has been in the row menu the whole time. */
  eq("there is no return panel", /ReturnPanel/.test(panels), false);
  eq("nor a return panel to lay out", (PANEL_IDS as readonly string[]).includes("return"), false);
  eq("nor a return step to walk through",
     CLOSE_STEPS.map((x) => x.id).includes("return" as never), false);
  eq("returning a book is a row action",
     /label: "Return",/.test(readFileSync(join(findRoot(), "components/lottery/Modals.tsx"), "utf8")), true);
  // A saved arrangement naming the panel that went must not take the whole
  // layout down with it — the parser drops what it does not know.
  const repaired = parseLayout('[{"id":"return"},{"id":"counter"}]').map((b) => b.id);
  eq("a layout still naming it is repaired, not refused", repaired.includes("return" as never), false);
  eq("and keeps every panel that is left", new Set(repaired).size, PANEL_IDS.length);
  // The figures must stay where the arithmetic is, or removing the copy
  // would have removed the only statement of them.
  eq("the counts are still on the report", /label="Returned in part"/.test(panels), true);
  eq("and so is the credit", /label="Returned in full" display=\{lottoMoney/.test(panels), true);
}

section("Fitting the close-out on a screen");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const sheet = readFileSync(join(findRoot(), "components/modules/DaySheet.tsx"), "utf8");

  /* The sheet reads across — what came in, where it went. Each half used
     to pack itself into two sub-columns above 1040px, to use up the white
     space under the shorter side. It bought that at a price nobody had
     measured: four columns of figures across the screen, with nothing
     marking where IN stopped and OUT began, so the whole band read as one
     undifferentiated field of numbers.

     White space under the shorter half is not a problem. Not being able
     to tell the two answers apart is. One column each now, and each half
     is a panel carrying its own name and its own total. */
  eq("a half is one column of sections", /\.cs-col\{display:block;columns:2/.test(css), false);
  /* Marked out by colour rather than by a box. A blue heading and a red
     one are told apart from across the room; two identical grey boxes
     are not, and the boxes cost a border round everything. */
  eq("the halves are told apart by colour", /\.cs-in \.cs-colhead span\{color:var\(--money-in\)/.test(css), true);
  eq("and the other one by the other colour", /\.cs-out \.cs-colhead span\{color:var\(--money-out\)/.test(css), true);
  eq("with a rule between them, not a box", /\.cs-col \+ \.cs-col\{border-left:1px solid/.test(css), true);

  /* Section totals carry the direction too, because that is what a
     person reads from a distance. Line items do not: a column where
     every number is coloured is a column where none of them stands
     out. */
  eq("section totals carry the direction", /\.cs-in \.cs-grouphead \.a\{color:var\(--money-in\)/.test(css), true);
  eq("and the figures the app works out get their own colour",
     /\.cs-verdict\.short \.cs-gap \.v\{color:var\(--money-out\)/.test(css), true);
  // Both themes, or the colour is unreadable on one of them.
  eq("money colours are defined for the dark theme too",
     (css.match(/--money-in:/g) ?? []).length, 2);

  /* Keying the fuel rows by grade CODE — which is what every forecourt
     reads — is what let that section fit beside the others at all, and
     still keeps it narrow now the halves are single file. */
  eq("fuel rows are keyed by grade code",
     /<label title=\{gradeName\(grade\)\}>\{grade\}<\/label>/.test(sheet), true);
  eq("and nothing has to span its half any more", /className="cs-group cs-wide"/.test(sheet), false);

  /* A close-out is a ledger, not a form. 33px a row put the day over two
     screens; the input carries the height and the row adds almost nothing. */
  /* Asserted as a ceiling rather than one exact number. The first version
     of these pinned "padding:1px 0" and "width:92px", so tightening the
     sheet further broke the checks that exist to keep it tight — which is
     the wrong way round. What matters is that a row stays a ledger line
     and never drifts back to a form field. */
  // `padding:0` is written without a unit, so the unit is optional here.
  const pxIn = (re: RegExp) => Number(re.exec(css)?.[1] ?? 999);
  const rowPad = pxIn(/\.cs-group \.field-row\{padding:(\d+)(?:px)?/);
  eq(`the rows are tight (${rowPad}px)`, rowPad <= 1, true);
  /* The figures share one column rather than each sitting in a box, so
     the width is a variable now and the padding belongs to the column
     rule. Same two properties, read where they moved to: a figure cell
     stays tight, and the column stays no wider than the numbers need. */
  const boxPad = pxIn(/\.cs \.field-row input\[type=number\][\s\S]{0,700}?padding:(\d+)px/);
  eq(`and so are the figures in them (${boxPad}px)`, boxPad <= 4, true);
  const boxWide = pxIn(/--cs-numcol:(\d+)px/);
  eq(`the figure column is no wider than it needs (${boxWide}px)`, boxWide <= 112, true);

  /* And it is a column, which is the whole point: rows flush against one
     another, a hairline between them, and one unbroken rule down the left
     of the figures. A box per figure is what this replaced. */
  eq("the figures are a column, not a box each",
     /\.cs \.field-row input\[type=number\][\s\S]{0,400}?border-left:1px solid/.test(css), true);
  eq("and no figure draws its own outline",
     /\.cs \.field-row input\[type=number\][\s\S]{0,400}?border:0;/.test(css), true);
  // Still obviously typeable at the moment somebody goes to type.
  eq("a box appears under the cursor", /\.cs \.field-row input:hover\{background/.test(css), true);
  eq("and the caret never shifts the column",
     /\.cs \.field-row input:focus\{[^}]*box-shadow:inset/.test(css), true);
  const extraPad = pxIn(/\.cs-extras \.field-row\{padding:(\d+)(?:px)?/);
  eq(`the counted columns match (${extraPad}px)`, extraPad <= 1, true);

  /* The verdict is one strip, not a banner and a bar stacked on it. The two
     of them took the top third of the screen to say "balanced". */
  eq("the progress sits on the verdict strip",
     /<div className="cs-gap">[^]*?<div className="cs-bar">/.test(sheet), true);

  /* And the strip no longer repeats the two totals. Each half of the
     sheet carries its own name and figure across the top of it, so the
     strip's copy was the same number printed twice three inches higher
     — with the value between the two labels, where which one it
     belonged to was a guess. */
  eq("the totals are said once, by the half they belong to",
     /<div className="cs-sides">/.test(sheet), false);
  eq("and each half still says its own", (sheet.match(/className="cs-colhead"/g) ?? []).length, 2);
  const heroMax = Number(/\.cs-gap \.v\{[^}]*?font-size:clamp\([^,]+,[^,]+,(\d+)px\)/.exec(css)?.[1] ?? 99);
  eq(`the verdict figure is a figure, not a headline (${heroMax}px)`, heroMax <= 26, true);

  /* A close-out is a form, not a dashboard.
     Laid out to fill the monitor, it put five or six cards across the top,
     wrapped a second band underneath, and still scrolled on a 1900px
     screen — while the eye had to travel the width of the desk to read one
     column. Columns stay a column's width and the sheet sits at the left. */
  const sheetMax = Number(/\.cs\{[^}]*max-width:(\d+)px/.exec(css)?.[1] ?? 99999);
  eq(`the sheet has a form's width (${sheetMax}px)`, sheetMax <= 1300, true);

  /* The check that was here capped a COLUMN at 320px, and a column here is
     half the sheet — which splits into two cards of its own above 1040px.
     So it capped the cards at about 146px and every label in the sheet
     wrapped onto three lines. The check held the bug in place, which is
     worse than not having had one. What matters is the opposite: a half
     must stay wide enough for the two cards it is about to become. */
  /* Read off the sheet's own rule. These two used to match only the Grid
     arrangement's override, which happened to say the same thing: they
     passed whatever the sheet itself did, and failed the day Grid went. */
  const halfMin = Number(/\.cs-flow\{[^}]*?grid-template-columns:repeat\(auto-fit,minmax\((?:min\()?(\d+)px/.exec(css)?.[1] ?? 0);
  eq(`a half of the sheet fits the two cards it splits into (${halfMin}px)`, halfMin >= 400, true);
  eq("and it is allowed to grow into the room it has",
     /\.cs-flow\{[^}]*?grid-template-columns:repeat\(auto-fit,minmax\([^;]*,1fr\)\)/.test(css), true);
  /* A half used to split into two sub-columns of its own, which put four
     columns of figures across the screen with nothing marking where what
     came IN stopped and what went OUT began — four peers read as one
     undifferentiated field of numbers. One column each now, and the two
     halves are panels so they look like the two things they are. */
  eq("a half is no longer split into two more", /\.cs-col\{display:block;columns:2/.test(css), false);
  eq("with its name and its own total on one line",
     /\.cs-colhead\{[\s\S]{0,200}justify-content:space-between/.test(css), true);
  // The purchase form had the same problem: three number columns a foot
  // from the department they belong to.
  const buyMax = Number(/\.buy-card\{max-width:(\d+)px/.exec(css)?.[1] ?? 99999);
  eq(`the purchase form too (${buyMax}px)`, buyMax <= 800, true);

  /* Two things on that form that only showed themselves once somebody
     signed in as an owner, because the whole screen is owner-only.

     A label's hint belongs under the label. Every other .hint in the app
     is display:block; this one was not, so the Due date field read
     "Due dateBlank for paid on delivery" as a single run of small caps. */
  eq("a field's hint sits under its label, not welded to it",
     /\.form-field label \.hint\{display:block;/.test(css), true);

  /* And the reference box beside the amount — a check number on the Check
     row, a date on the EFT row — had a 44px column. The placeholder read
     "Che" and the date input was a bare calendar glyph. A date input is
     the wider of the two and sets the floor. */
  const refCol = Number(/\.pay-row\{display:grid;grid-template-columns:\d+px \d+px (\d+)px/.exec(css)?.[1] ?? 0);
  eq(`the check number and EFT date have room (${refCol}px)`, refCol >= 120, true);

  /* Setup -> Fuel, same story. The mid blend shows Regular and takes
     Premium, and the two rows had different shapes — so "65%" ended
     flush right while "35" sat in a box, and the digits of a split that
     has to add to a hundred did not line up with each other. The shown
     row borrows the typed row's footprint. */
  const blendW = /\.blend-v\{[^}]*width:(\d+)px/.exec(css)?.[1];
  const inputW = /\.blend-in input\{[^}]*width:(\d+)px/.exec(css)?.[1];
  eq(`the two halves of the blend share a digit column (${blendW ?? "none"}px)`, blendW, inputW);
  const panel = readFileSync(join(findRoot(), "components/modules/FuelSetupPanel.tsx"), "utf8");
  eq("and the per-cent sign belongs to the row, not the number",
     /blend-v">\{regular !== null \? regular :/.test(panel), true);

  /* And the prose. Every card carried a line explaining itself, and three
     of the explanations were paragraphs. The ones that were true but not
     needed twice are tooltips now; the one that says the lottery figure
     was TYPED rather than taken keeps a place on the screen, because that
     is the difference between a reconciled day and an asserted one. */
  eq("cards explain themselves on hover, not on every line",
     /className="cs-group" title=\{sec\.blurb\}/.test(sheet), true);
  eq("but a typed lottery figure still says so on the face of it",
     /cs-flagword/.test(sheet), true);
  const blurbs = (sheet.match(/className="cs-blurb"/g) ?? []).length;
  eq(`no standing blurb lines are left (${blurbs})`, blurbs, 0);

  /* Six bordered cards of six rows each is mostly border. The sheet this
     is modelled on draws no boxes at all — a bold heading, a hairline
     under it, then rows. The card is kept only where a thing genuinely is
     a separate object, which is the counting cards at the bottom. */
  eq("the groups are sections, not boxes",
     /\.cs-group\{background:transparent;border:0/.test(css), true);
  eq("with a rule under the heading instead",
     /\.cs-grouphead\{[^}]*border-bottom:1px solid var\(--line\)/.test(css), true);

  /* Counting the safe and the coin tray denomination by denomination is
     something some stores do nightly and most never do. Twenty-two empty
     boxes under the day's figures made the sheet look like far more work
     than it is. */
  eq("the safe is shown only if asked for", /\{extras\.includes\("safe"\) && \(/.test(sheet), true);
  eq("and so is the coin tray", /\{extras\.includes\("change"\) && \(/.test(sheet), true);
  eq("off unless the store turns them on", JSON.stringify(parseSheetExtras(null)), "[]");
  eq("turned on where the sheet's own lines are changed",
     /extras\.includes\(id\)/.test(readFileSync(join(findRoot(), "components/modules/DepartmentsPanel.tsx"), "utf8")), true);
  // An unknown id would be a card nothing can ever draw a button for, so
  // it could never be turned off again.
  eq("only cards this app knows about can be stored",
     /filter\(isSheetExtra\)/.test(readFileSync(join(findRoot(), "app/api/store/route.ts"), "utf8")), true);

  /* Six cards at a 236px floor fit five across, so the sixth wrapped and the
     band cost two rows — 495px of screen for about 250px of content. A
     ceiling rather than one exact number, for the same reason as the rows
     above: the check is here to stop the floor creeping back up, not to
     freeze it where it happened to be the day it was written. */
  const extraFloor = Number(/\.cs-extras\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\((\d+)px/.exec(css)?.[1] ?? 999);
  eq(`the counting cards fit on one row (${extraFloor}px floor)`, extraFloor <= 200, true);

  /* None of which may reach the phone: 16px is what stops Safari zooming,
     and 40px is what a thumb needs at a counter. Those rules live in the
     mobile block and must still be there to win. */
  eq("the phone keeps its touch targets",
     /\.field-row input\[type=number\],\.field-row input\[type=text\],\s*\.form-field input,\.form-field select\{min-height:40px;\}/.test(css), true);
}

section("Daily screen furniture");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const daily = readFileSync(join(findRoot(), "components/modules/DailyModule.tsx"), "utf8");
  const picker = readFileSync(join(findRoot(), "components/modules/DayPicker.tsx"), "utf8");

  /* Stepping back one day is the move somebody makes forty times an
     afternoon, and the native picker charges three gestures for it. */
  eq("Daily picks its day from a strip", /<DayPicker date=\{date\} onChange=\{setDate\}/.test(daily), true);
  eq("and not from a bare date box any more", /<input type="date" value=\{date\}/.test(daily), false);
  // A day that has not happened cannot have sales in it, and offering one
  // only invites a figure filed against the wrong date. Three ways in, three
  // guards: the strip, the arrow, and the calendar.
  eq("the strip stops at today", /if \(d <= today\) days\.push\(d\)/.test(picker), true);
  eq("the step arrow stops at today", /if \(next <= today\) onChange\(next\)/.test(picker), true);
  eq("and so does the calendar", /max=\{today\}/.test(picker), true);

  /* A grid item defaults to min-width:auto, so a value wider than its track
     grows the column and prints over the box beside it. Both fuel columns
     were fixed pixels narrower than the numbers they hold. */
  eq("the fuel columns can grow with their numbers",
     /\.cs-fuel\{display:grid;grid-template-columns:34px minmax\(62px,1fr\)/.test(css), true);
  eq("and an input cannot push past its own track", /\.cs-fuel input\{width:100%;min-width:0/.test(css), true);
  eq("amount gets more room than gallons, because the numbers are bigger",
     /minmax\(62px,1fr\) minmax\(74px,1\.1fr\)/.test(css), true);

  /* The navy was position:sticky with height:100vh, so the COLOUR was only
     ever one screen tall. Scrolling a long module ran it out partway down. */
  eq("the navy column is as tall as the page", /\.side-nav\{[^}]*align-self:stretch/.test(css), true);
  eq("and it is the links inside that stick", /\.side-nav-inner\{\s*position:sticky/.test(css), true);
  eq("with the markup to match",
     /className="side-nav-inner"/.test(readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8")), true);
  // Body padding sits OUTSIDE the shell, so it left a strip of page below
  // the nav that the navy could never reach.
  eq("the save-bar gap is on the content, not the body", /\.side-main\{padding-bottom:80px;\}/.test(css), true);
  eq("and the body no longer carries it", /body\{[^}]*padding-bottom:80px/.test(css), false);
}

/* ---------------------------------------------------------
   Reading a ticket barcode with a phone camera.

   A trigger-pull scanner fires once. A camera decodes the same barcode
   thirty times a second, and will decode a different one on the same
   shelf halfway through. The gate turns that stream back into the single
   clean scan the keyboard-wedge scanner would have produced.

   The double read is the part that matters. Lottery books are printed in
   Interleaved 2 of 5 — every digit count this app knows is even, which is
   ITF's defining constraint — and ITF carries no check digit, so a camera
   catching the edge of a barcode can decode a PREFIX of it as a complete,
   valid, shorter number. Length alone does not catch it: a short read of
   a 16-digit Pennsylvania barcode can land on 14, which Pennsylvania
   accepts. Two frames agreeing is what makes that unlikely.
--------------------------------------------------------- */
section("Scanning with a camera");

{
  // One frame is never a scan, however clean it looks.
  {
    const g = newGateState();
    eq("a single frame only starts a confirmation", offerFrame(g, "1801001076908012", 1000).accepted, null);
    eq("and says so", offerFrame(newGateState(), "1801001076908012", 1000).reason, "confirming");
  }

  // Two frames agreeing is a scan.
  {
    const g = newGateState();
    offerFrame(g, "1801001076908012", 1000);
    const second = offerFrame(g, "1801001076908012", 1040);
    eq("two frames agreeing is a scan", second.accepted, "1801001076908012");
    eq("with nothing left to explain", second.reason, null);
  }

  // A short read that disagrees with the frame beside it never gets out.
  // This is the ITF prefix case: 14 digits is a length PA accepts.
  {
    const g = newGateState();
    offerFrame(g, "1801001076908012", 1000);
    eq("a disagreeing frame is not a scan", offerFrame(g, "18010010769080", 1040).accepted, null);
    // and the short read is now itself only a candidate, not an answer
    eq("it only becomes the new candidate", offerFrame(g, "1801001076908012", 1080).accepted, null);
  }

  // Holding a book in front of the lens is one scan, not forty.
  {
    const g = newGateState();
    offerFrame(g, "1801001076908012", 1000);
    offerFrame(g, "1801001076908012", 1040);
    eq("the same code again is suppressed", offerFrame(g, "1801001076908012", 1200).accepted, null);
    eq("and the reason is given", offerFrame(g, "1801001076908012", 1300).reason, "repeat");
    // Deliberately scanning the same book again has to work once the
    // window passes, or a clerk cannot correct a mis-scan.
    const after = 1040 + REPEAT_MS + 1;
    offerFrame(g, "1801001076908012", after);
    eq("but the same book can be scanned again later",
       offerFrame(g, "1801001076908012", after + 40).accepted, "1801001076908012");
  }

  // A different book during the suppression window is still a scan.
  {
    const g = newGateState();
    offerFrame(g, "1801001076908012", 1000);
    offerFrame(g, "1801001076908012", 1040);
    offerFrame(g, "1801001076908099", 1100);
    eq("a different book is not suppressed", offerFrame(g, "1801001076908099", 1140).accepted, "1801001076908099");
  }

  // Everything downstream counts digits, so the gate does too.
  {
    const g = newGateState();
    offerFrame(g, "]I1801001076908012", 1000);
    eq("a symbology prefix is not part of the number",
       offerFrame(g, "1801-0010769-08012", 1040).accepted, "1801001076908012");
  }
  eq("a frame with no digits in it is nothing", offerFrame(newGateState(), "", 1000).reason, "empty");
  eq("nor is one that is all punctuation", offerFrame(newGateState(), "---", 1000).reason, "empty");

  /* Which decoder the browser can offer. */
  const media = { getUserMedia: () => {} };
  eq("a browser with BarcodeDetector uses it",
     scanSupport({ BarcodeDetector: function () {}, isSecureContext: true, navigator: { mediaDevices: media } }),
     "native");
  eq("Safari falls back rather than failing",
     scanSupport({ isSecureContext: true, navigator: { mediaDevices: media } }), "fallback");
  // http://<lan-ip> is exactly how somebody tests this from a phone on the
  // shop wifi, and the camera is simply absent there.
  eq("an insecure context has no camera at all",
     scanSupport({ BarcodeDetector: function () {}, isSecureContext: false, navigator: { mediaDevices: media } }), "none");
  eq("and neither does a browser without getUserMedia",
     scanSupport({ isSecureContext: true, navigator: { mediaDevices: {} } }), "none");

  /* The wiring. A book read off a phone and a book read off the trigger gun
     have to arrive at the same place, or there are two scan paths to keep
     right and only one of them is ever tested. */
  const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");
  eq("the camera feeds the same queue the counter scanner does",
     /onScan=\{\(raw\) => \{[^]*?setQueuedScan\(raw\)/.test(app), true);
  eq("and starts the day the same way a scan does",
     /onScan=\{\(raw\) => \{[^]*?actions\.startDay\(selectedDate\)/.test(app), true);
  eq("the button is only offered where a camera is reachable",
     (app.match(/onCamera=\{/g) ?? []).every((_, i) => /^onCamera=\{canCamera \? /.test(app.slice([...app.matchAll(/onCamera=\{/g)][i].index))), true);

  /* The end-of-day count. The camera was offered only on the screen before
     the day is opened and shut itself after one ticket, so in the one place
     somebody has forty tickets to read there was no camera at all. */
  const panels = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");
  const counting = panels.slice(panels.indexOf("export function CounterPanel"));
  const mounted = app.slice(app.indexOf("<CounterPanel"), app.indexOf("/>", app.indexOf("<CounterPanel")));
  eq("the camera can be opened from the count itself",
     /onClick=\{onCamera\}/.test(counting) && /onCamera=\{/.test(mounted), true);
  const afterScan = app.slice(app.indexOf("onScan={(raw)"), app.indexOf("/>", app.indexOf("onScan={(raw)")));
  eq("and stays open for the next ticket", /setCameraOpen\(false\)/.test(afterScan), false);
  eq("it says what became of each one, as it covers the toasts",
     /result=\{scanResult\}/.test(app) && /onResult=\{setScanResult\}/.test(mounted) &&
       (counting.slice(counting.indexOf("const handleScan"), counting.indexOf("useScannerCapture(handleScan")).match(/showToast\(/g) ?? []).length === 1, true);
  eq("and waits while a book it has not seen is added",
     /onReviewing=\{setReviewingScan\}/.test(mounted) && /paused=\{reviewingScan\}/.test(app), true);

  // Reading the browser through an effect would mean a first paint that does
  // not know whether it can offer a camera, and would add to a lint baseline
  // this project holds flat.
  const cam = readFileSync(join(findRoot(), "components/lottery/CameraScanner.tsx"), "utf8");
  // Safari has no BarcodeDetector on any iOS version, so a store whose
  // clerks carry iPhones needs the library — but only they should pay for
  // it, which is what makes the import dynamic rather than top of file.
  eq("iPhones get a decoder of their own", /await import\("@zxing\/library"\)/.test(cam), true);
  eq("and it is never statically imported",
     /^import .*@zxing\/library/m.test(cam), false);
  /* The dynamic import inside the component was NOT enough on its own: the
     bundler still grouped the decoder into a chunk the first page load
     pulls, so every clerk fetched 404KB of barcode library to look at a
     lottery report. Loading the whole camera screen lazily is what actually
     keeps it out, and a plain import here would quietly undo that. */
  eq("the camera screen itself is loaded on demand",
     /const CameraScanner = dynamic\(\(\) => import\("\.\/CameraScanner"\)/.test(app), true);
  eq("and never pulled in statically beside it",
     /^import \{ CameraScanner \}/m.test(app), false);
  eq("it does not render on the server either", /ssr: false/.test(app), true);
  // Both start from the same list; the native one then takes only what the
  // browser admits it can read, which is the check that stopped the camera
  // from running happily against a detector with no ITF in it.
  eq("both decoders start from the same symbologies",
     /BarcodeFormat\.ITF,/.test(cam) && /pickNativeFormats\(/.test(cam), true);
  eq("the native one is asked what it can read first",
     /getSupportedFormats\?\.\(\)/.test(cam), true);
  eq("and the library takes over when it cannot read books",
     cam.indexOf("pickNativeFormats(") < cam.indexOf('await import("@zxing/library")'), true);
  // One paced loop and one gate, whichever decoder is behind it.
  eq("one loop serves both", (cam.match(/const tick = async \(\) =>/g) ?? []).length, 1);
  eq("and one gate", (cam.match(/offerFrame\(/g) ?? []).length, 1);

  /* Not on a fixed interval. The library decode is entirely synchronous —
     createBinaryBitmap draws the frame and decodeBitmap reads it without
     ever yielding — so a hard frame holds the main thread for longer than
     the gap between attempts. A timer firing regardless stacks the next
     attempts behind it, and the queue is paid for by the thread that also
     paints the viewfinder: the picture stutters, the button stops
     answering, and it reads as a camera that cannot see a barcode. */
  eq("no timer fires while a decode is still running",
     /setInterval\(/.test(cam), false);
  eq("each attempt schedules the next one after it finishes",
     /timer = setTimeout\(\(\) => void tick\(\), 120\)/.test(cam), true);

  /* And the button does not race the loop. Both reach the same reader,
     which keeps one canvas and draws every frame onto it, so two decodes
     wanting it at once is twice the work for a worse picture. */
  eq("one decode at a time, shared by the loop and the button",
     (cam.match(/busyRef\.current = true/g) ?? []).length, 2);
  eq("and it is always handed back, including when a frame throws",
     (cam.match(/busyRef\.current = false/g) ?? []).length, 2);
  // The decoder is built before the lens is opened: on Safari that is a
  // network fetch, and the camera would otherwise run through it unread.
  eq("the decoder is ready before the camera starts",
     cam.indexOf("await makeDecoder(support)") < cam.indexOf("getUserMedia("), true);
  eq("capability is read without an effect", /useSyncExternalStore/.test(cam), true);
  eq("and the server's answer is that there is no camera", /\(\): ScanSupport => "none"/.test(cam), true);
  // iOS shows a black rectangle rather than throwing when these are missing.
  eq("the video plays inline and muted on iOS",
     /playsinline/.test(cam) && /video\.muted = true/.test(cam), true);
  // A decode every frame cooks a phone for nothing.
  eq("decoding is paced, not run every frame", /, 120\)/.test(cam), true);
  eq("and the stream is always handed back", /getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\)/.test(cam), true);

  /* A camera that was refused has no frames to offer, so the buttons go
     rather than dim. Left there, "Scan now" reads twelve empty frames and
     then tells somebody to move closer and try the light — aiming advice
     for a camera that never opened, which turns a dead end into one that
     looks like a hard one. */
  eq("nothing to press when the camera never opened", /\{!error && \(\s*<span className="cam-acts">/.test(cam), true);
  eq("and the burst says so rather than blaming the aim",
     /if \(!sawPicture\)/.test(cam) && /The camera isn't running/.test(cam), true);
}

/* ---------------------------------------------------------
   Arranging the daily panels.

   A manager sets this once, in Setup, and every clerk at the store lives
   with the result — so the one thing it must never do is lose a panel. The
   stored value is text in a column: a failed save can half-write it, a
   rename can leave it naming a panel that no longer exists, and a bad
   request can send the same panel twice. None of those may cost somebody
   the Return panel at eleven at night.
--------------------------------------------------------- */
section("Arranging the panels");

{
  const ids = (bs: { id: string }[]) => bs.map((b) => b.id);

  // Nothing saved is the layout the app ships with.
  eq("no saved layout is the standard one", ids(parseLayout(null)), ids(DEFAULT_LAYOUT));
  eq("and so is an empty string", ids(parseLayout("")), ids(DEFAULT_LAYOUT));
  eq("and so is text that is not JSON at all", ids(parseLayout("{oh dear")), ids(DEFAULT_LAYOUT));
  eq("and so is JSON that is not a list", ids(parseLayout('{"id":"report"}')), ids(DEFAULT_LAYOUT));
  eq("and so is an empty list", ids(parseLayout("[]")), ids(DEFAULT_LAYOUT));

  // A real arrangement is honoured, in order.
  const chosen = '[{"id":"receive","wide":false},{"id":"counter","wide":true},{"id":"report","wide":false}]';
  eq("a saved order is read back in order", ids(parseLayout(chosen)), ["receive", "counter", "report"]);
  eq("and the wide flag with it", parseLayout(chosen)[1].wide, true);
  eq("wide is only ever true where it was written", parseLayout(chosen)[0].wide, false);

  // Every repair below is "a panel nobody could reach", not tidiness.
  const partial = parseLayout('[{"id":"receive"},{"id":"report"}]');
  eq("a layout naming only two panels still lists them all", partial.length, PANEL_IDS.length);
  eq("with the named ones first", ids(partial).slice(0, 2), ["receive", "report"]);
  eq("and the rest put back on the end", new Set(ids(partial)).size, PANEL_IDS.length);

  eq("a panel named twice appears once",
     ids(parseLayout('[{"id":"report"},{"id":"report"},{"id":"counter"}]')).filter((x) => x === "report").length, 1);
  eq("a panel this app has never heard of is dropped",
     ids(parseLayout('[{"id":"wishlist"},{"id":"counter"}]')).includes("wishlist"), false);
  eq("but dropping it does not drop the real ones",
     new Set(ids(parseLayout('[{"id":"wishlist"},{"id":"counter"}]'))).size, PANEL_IDS.length);
  eq("junk entries do not survive either",
     new Set(ids(parseLayout('[null,7,"report",{"id":"counter"}]'))).size, PANEL_IDS.length);

  // Storing the standard order as nothing keeps a store that never arranged
  // anything following the default as the default changes.
  eq("the standard order is recognised as standard", isDefaultLayout(DEFAULT_LAYOUT), true);
  eq("a reordered one is not", isDefaultLayout(parseLayout(chosen)), false);
  eq("nor is one that only differs by a wide flag",
     isDefaultLayout(setWide(DEFAULT_LAYOUT, "report", true)), false);
  eq("a round trip changes nothing", ids(parseLayout(serializeLayout(parseLayout(chosen)))), ids(parseLayout(chosen)));

  // Moving. A drag that ends past the end of the list means "put it last".
  eq("a block moves where it was dropped", ids(moveBlock(DEFAULT_LAYOUT, 0, 2)), ["counter", "receive", "report"]);
  eq("and back again", ids(moveBlock(moveBlock(DEFAULT_LAYOUT, 0, 2), 2, 0)), ids(DEFAULT_LAYOUT));
  eq("a drop past the end lands last", ids(moveBlock(DEFAULT_LAYOUT, 0, 99)), ["counter", "receive", "report"]);
  eq("a drop before the start lands first", ids(moveBlock(DEFAULT_LAYOUT, 2, -5)), ["receive", "report", "counter"]);
  eq("moving a block onto itself changes nothing", ids(moveBlock(DEFAULT_LAYOUT, 1, 1)), ids(DEFAULT_LAYOUT));
  eq("and no move ever loses a panel", moveBlock(DEFAULT_LAYOUT, 0, 99).length, DEFAULT_LAYOUT.length);

  /* The wiring. */
  const route = readFileSync(join(findRoot(), "app/api/store/route.ts"), "utf8");
  eq("the layout is parsed before it is stored, not trusted as sent",
     /parseLayout\(/.test(route), true);
  eq("the standard order is stored as nothing at all",
     /isDefaultLayout\(blocks\) \? null/.test(route), true);
  eq("and a clerk cannot rearrange the store",
     /session\.role === "CLERK"[^]*?403/.test(route), true);

  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  // Two ids, because #dailyMain #panel-report would otherwise outrank it and
  // the arrangement would save, reload, and do nothing at all.
  eq("an arranged grid outranks the stock areas",
     /#dailyMain\.custom-order #panel-report,/.test(css), true);
  eq("and only an arranged store gets it", /#dailyMain\.custom-order\{grid-template-areas:none;\}/.test(css), true);
  eq("a wide block takes the roomy column", /#dailyMain\.custom-order \.panel\.wide\{grid-column:span 2;\}/.test(css), true);

  const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");
  eq("the flowing grid is only switched on for a store that arranged one",
     /slots \? " custom-order" : ""/.test(app), true);

  // On a phone there are no columns, so the tab row IS the arrangement. A
  // manager who put Receive first meant it on every screen, not only on the
  // ones wide enough to show the panels side by side.
  const shell = readFileSync(join(findRoot(), "components/lottery/Shell.tsx"), "utf8");
  eq("the tab row follows the arrangement too", /const tabs = order\?\.length \? order :/.test(shell), true);
  eq("and falls back to the stock order", /\["report", "receive", "counter"\]/.test(shell), true);
  eq("the app hands it the order", /order=\{tabOrder\}/.test(app), true);

  // Dragging belongs to Setup. Anywhere else and the app moves under a clerk
  // who is in the middle of counting money.
  const panel = readFileSync(join(findRoot(), "components/modules/LayoutPanel.tsx"), "utf8");
  eq("the arranger is draggable", /draggable/.test(panel), true);
  eq("and arrow keys do the same job", /ArrowUp/.test(panel) && /ArrowDown/.test(panel), true);
  for (const f of ["components/lottery/LotteryApp.tsx", "components/lottery/DailyPanels.tsx"]) {
    eq(`nothing in ${f.split("/").pop()} is draggable`,
       /draggable/.test(readFileSync(join(findRoot(), f), "utf8")), false);
  }
}

/* ---------------------------------------------------------
   The ledger.

   A month is thirty rows of fifteen figures, read across and down. What
   makes that readable is not decoration: the date and the column headings
   have to stay on screen while you look, the rows need banding so the eye
   does not slip a line, and the total has to be a different kind of row
   from the days above it.

   The two header rows were both pinned to top:0, so on every grouped table
   in the app the column names sat on top of the band they belong under the
   moment anybody scrolled.
--------------------------------------------------------- */
section("Reading a month");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  // Two header rows, two sticky positions, and the band is made to be the
  // height the second row is offset by.
  eq("the group band pins to the top", /thead tr\.group-row th\{top:0;z-index:3;height:21px/.test(css), true);
  eq("and the column names pin below it, not on it", /thead tr\.group-row \+ tr th\{top:21px;box-shadow:0 -2px 0 var\(--table-head-bg\);\}/.test(css), true);

  // The date travels with the figures. A month grid is wider than any
  // screen, and a figure with no date against it is a figure you cannot use.
  eq("the date column stays put while the figures scroll",
     /table\.grid-table tbody td:first-child,\s*table\.grid-table tfoot td:first-child\{\s*position:sticky;left:0/.test(css), true);
  for (const part of ["thead th:first-child{z-index:4", "tbody td:first-child{background:var(--card)"]) {
    eq(`and it is opaque where it has to be (${part.split("{")[0]})`, css.includes(`table.grid-table ${part}`), true);
  }

  // Banded rows and a total that reads as an answer rather than a 31st day.
  eq("the rows are banded", /table\.grid-table tbody tr:nth-child\(even\) td\{background/.test(css), true);
  eq("the total carries its own rule", /tfoot tr:first-child td\{\s*border-top:2px solid/.test(css), true);
  eq("and an average is quieter than a total", /tfoot tr\.avg td\{/.test(css), true);

  // The groups have an edge between them.
  eq("one band of columns is divided from the next", /\.group-row th \+ th\{border-left:1px solid/.test(css), true);

  // Both themes define the rule it is drawn with, or dark mode draws it in
  // whatever the browser falls back to.
  eq("the strong rule is defined once per look",
     (css.match(/--rule-strong:/g) ?? []).length, LOOKS.length);

  // The month grid shows what a day looks like, not only what the month did.
  const money = readFileSync(join(findRoot(), "components/modules/monthly/panels.tsx"), "utf8");
  eq("the month grid carries an average row", /<tr className="avg">/.test(money), true);
  eq("and it divides by the days it actually has", /\/ rows\.length/.test(money), true);

  // Day by day belongs to Report. It is the table somebody opens to answer
  // "how did we do", so it gets the same treatment as the month grids.
  const report = readFileSync(join(findRoot(), "components/modules/ReportModule.tsx"), "utf8");
  eq("Report's day table is a ledger, not a list", /<table className="data-table grid-table">/.test(report), true);
  eq("with its columns banded into sold and laid out", /<th colSpan=\{2\}>Laid out<\/th>/.test(report), true);
  eq("and an average beneath the total", /<tr className="avg">/.test(report), true);
  eq("divided by the days the report has, not the window",
     /\/ data\.daily\.length/.test(report), true);
}

/* ---------------------------------------------------------
   A window that isn't maximised is still a desktop.

   The daily grid was already clever about space — container queries on the
   area the panels actually get. The chrome around it was not: one viewport
   number at 1100px decided whether you saw columns or a row of tabs to
   click. A 1,000px window had room for two columns side by side and got the
   phone layout instead, with the toolbar that carries the way out of a
   started day hidden along with it.

   Both now key off the same container measurement the grid uses, so the
   tabs give way to columns exactly when there is somewhere to put them.
--------------------------------------------------------- */
section("Adapting to the window");

{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  // The switch itself.
  const switchBlock = /@container mainarea \(min-width:760px\)\{\s*nav\.tabs\{display:none/;
  eq("tabs give way to columns on the container, not the viewport", switchBlock.test(css), true);
  eq("and the panels come back with them", /@container mainarea \(min-width:760px\)\{[^]*?#dailyMain \.panel\{display:block/.test(css), true);

  // 760px is the grid's own two-column threshold. If these two numbers ever
  // drift apart you get columns with no panels in them, or panels with no
  // columns to sit in.
  eq("the grid becomes two columns at the same width",
     /@container mainarea \(min-width:760px\)\{[^]*?#dailyMain\{\s*grid-template-columns:minmax\(300px,1fr\) minmax\(300px,1fr\);/.test(css), true);

  // The way out of a started day travels with the columns. Hidden tabs plus
  // a hidden toolbar is a one-way door, which is exactly the bug this
  // stylesheet already carries a comment about.
  eq("the toolbar that holds Back appears with the columns",
     /@container mainarea \(min-width:760px\)\{[^]{0,400}?\.daybar\{/.test(css), true);

  // Nothing about the daily layout may go back to deciding on the viewport.
  const viewportRules = (css.match(/@media \(min-width:1100px\)\{[^}]*?(nav\.tabs|\.daybar|#dailyMain \.panel)/g) ?? []);
  eq("no viewport rule decides the daily layout any more", viewportRules.length, 0);
}


/* ---------------------------------------------------------
   Taking a book out of the system

   The one lottery action that destroys stock on purpose, and so the one an
   employee could use to cover a book that left in a pocket. Three things
   have to hold, and each is checked here because each has a failure mode
   that looks like nothing at all from the screen:

     - the PIN is checked on the SERVER, on the request that does the work;
     - the row survives the removal, with who did it on it;
     - and a removed book is invisible to every count, exactly as a deleted
       one was, so none of this changes a single figure.
--------------------------------------------------------- */
section("Taking a book out of the system");

{
  const removedBook = (over: Record<string, unknown> = {}) =>
    ({
      ...book({ bookNumber: "R-1", status: "safe", price: 10, ticketCount: 50, totalValue: 500 }),
      removedOn: "2026-11-30",
      removedAt: "2026-11-30T18:04:00.000Z",
      removedBy: "clerk@store",
      removedReason: "damaged",
      ...over,
    });

  const data = {
    books: [
      book({ bookNumber: "L-1", status: "returned", dateReturned: "2026-12-01", returnValue: 240, returnType: "full" }),
      book({ bookNumber: "ON-SHELF", status: "counter" }),
    ],
    removedBooks: [removedBook()],
  } as unknown as LotteryData;

  const gone = goneBooks(data);

  eq("both ways out land in one list", gone.length, 2);
  eq("a book still on the shelf is in neither", gone.some((g) => g.bookNumber === "ON-SHELF"), false);

  const l = gone.find((g) => g.bookNumber === "L-1")!;
  const r = gone.find((g) => g.bookNumber === "R-1")!;

  eq("a book that went back to the lottery is marked L", goneMark(l), "L");
  eq("a book taken out here is marked R", goneMark(r), "R");
  eq("the lottery credits what was unsold", l.credit, 240);
  // The whole difference between the two marks. A removal brings nothing
  // back; showing a credit against one would read as money recovered.
  eq("a removal credits nothing at all", r.credit, 0);

  eq("the account that removed it rides on the row", r.removedBy, "clerk@store");
  eq("so does the reason they gave", r.removedReason, "damaged");
  eq("and when they did it", r.removedAt, "2026-11-30T18:04:00.000Z");
  eq("an L row has nobody to blame", l.removedBy, null);

  // Newest first — the list is read from the top for "what went lately".
  eq("the most recent departure is first", gone[0].bookNumber, "L-1");

  // A missing date is a thing to fix, not the latest news.
  const undated = goneBooks({
    books: [],
    removedBooks: [removedBook({ bookNumber: "NO-DATE", removedOn: null, removedAt: "" }), removedBook()],
  } as unknown as LotteryData);
  eq("a departure with no date sorts to the bottom", undated[undated.length - 1].bookNumber, "NO-DATE");

  // A removed book with no business date still has the timestamp to fall
  // back on, rather than showing as undated.
  const noOn = goneBooks({
    books: [],
    removedBooks: [removedBook({ removedOn: null })],
  } as unknown as LotteryData);
  eq("the timestamp stands in for a missing business date", noOn[0].on, "2026-11-30");

  // An older store's payload has no removedBooks at all.
  eq("a payload without the field is not a crash", goneBooks({ books: [] } as unknown as LotteryData).length, 0);
}

/* ---- The PIN itself ---- */
{
  eq("a PIN is digits", normalizePin("1357"), "1357");
  eq("spaces around it do not count", normalizePin("  1357  "), "1357");
  eq("letters are not a PIN", normalizePin("12a4"), null);
  eq("nor is an empty box", normalizePin(""), null);
  eq("nor nothing at all", normalizePin(undefined), null);
  eq(`shorter than ${PIN_MIN} is refused`, normalizePin("123"), null);
  eq(`longer than ${PIN_MAX} is refused`, normalizePin("1".repeat(PIN_MAX + 1)), null);
  eq("the longest allowed is allowed", normalizePin("1".repeat(PIN_MAX)), "1".repeat(PIN_MAX));

  // A manager who picks 1234 has set the gate to "open" while believing
  // they locked it, which is the exact failure this whole thing exists to
  // avoid — so it is refused rather than discouraged.
  eq("1234 is not a PIN anybody may set", pinIsTooObvious("1234"), true);
  eq("neither is 0000", pinIsTooObvious("0000"), true);
  eq("an ordinary one is fine", pinIsTooObvious("4702"), false);
}

/* ---- Where the checking actually happens ---- */
{
  const root = findRoot();
  const bookRoute = readFileSync(join(root, "app/api/lottery/books/[bookNumber]/route.ts"), "utf8");
  const restoreRoute = readFileSync(join(root, "app/api/lottery/books/[bookNumber]/restore/route.ts"), "utf8");
  const purgeRoute = readFileSync(join(root, "app/api/lottery/books/[bookNumber]/purge/route.ts"), "utf8");
  const pinRoute = readFileSync(join(root, "app/api/lottery/manager-pin/route.ts"), "utf8");
  const pinLib = readFileSync(join(root, "lib/auth/managerPin.ts"), "utf8");
  const getData = readFileSync(join(root, "lib/lottery/getData.ts"), "utf8");

  /* Where the gate is, and — just as importantly — where it is not.

     Marking a book removed is free: it is reversible, and it prints itself
     on the day's own report under the stock balance, so it cannot be done
     quietly. Putting one back is free for the same reason. Asking a clerk
     to fetch a manager before they can mark a damaged book is how you get
     clerks who stop marking damaged books.

     The PIN is on the one step that destroys the record — after which
     nothing is left to say a $600 book was ever in the building. And it is
     checked on the SERVER, on the request that does the work: a prompt in
     front of a button is a question somebody can decline to answer by not
     using the button. */
  eq("deleting a book for good checks the PIN on the server", /checkManagerPin\(\s*session\.storeId/.test(purgeRoute), true);
  eq("marking one removed does not ask for it", /checkManagerPin/.test(bookRoute), false);
  eq("nor does putting one back", /checkManagerPin/.test(restoreRoute), false);
  // Only a book already marked removed can be purged, so the step always
  // passes in front of a manager's report before anyone can erase it.
  eq("a book on the shelf cannot be deleted outright", /if \(!book\.removedAt\)[^]*?409/.test(purgeRoute), true);
  eq("and that check comes before the PIN is even read",
     purgeRoute.indexOf("!book.removedAt") < purgeRoute.indexOf("await checkManagerPin"), true);

  // The row has to survive. A deleted book leaves nothing to investigate.
  eq("removal no longer deletes the row", /prisma\.book\.delete/.test(bookRoute), false);
  eq("it writes who, when and why instead", /removedAt:\s*new Date\(\)/.test(bookRoute) && /removedBy:/.test(bookRoute), true);

  // Editing a removed book through the generic PATCH would be a way back
  // into play that never passes the PIN.
  eq("the generic patch refuses a removed book", /if \(book\.removedAt\)[^]*?409/.test(bookRoute), true);

  // Everything under /api/lottery/ is open to a clerk by design, so this
  // route has to say no for itself. A clerk who could set the PIN could set
  // it to one they know, which is the same as there being no PIN.
  eq("only an owner may set the PIN", /requireOwner\(request\)/.test(pinRoute), true);
  eq("changing it needs the old one or a password", /provePermission\(/.test(pinRoute), true);

  // The route took a password from the start and the screen never offered it,
  // so a store that forgot its PIN was locked out of changing it by a form.
  {
    const modals = readFileSync(join(root, "components/lottery/Modals.tsx"), "utf8");
    const settings = modals.slice(modals.indexOf("function ManagerPinSettings"), modals.indexOf("export function StoreSettingsModal"));
    const sent = settings.match(/const proof = ([^;]+);/)?.[1] ?? "";
    const proofFor = (hasManagerPin: boolean, forgot: boolean): string =>
      sent ? JSON.stringify(new Function("data", "forgot", "password", "currentPin", `return (${sent});`)({ hasManagerPin }, forgot, "pw", "9")) : "nothing";
    eq("a forgotten PIN can be replaced with the owner's password", proofFor(true, true), '{"password":"pw"}');
    eq("a remembered one still goes as the PIN", proofFor(true, false), '{"currentPin":"9"}');
    eq("a first PIN needs neither", proofFor(false, false), "{}");
    eq("and the proof is what is actually sent", /setManagerPin\(pin, proof\)/.test(settings), true);
    eq("the screen has a way to say it was forgotten", /setForgot\(\(?\w+\)? => !\w+\)/.test(settings), true);
    const box = settings.match(/<input[^>]*?value=\{password\}/)?.[0] ?? "";
    eq("a saved login is not filled in as the proof", /type="password"/.test(box) && /autoComplete="new-password"/.test(box), true);
  }

  // Stored the way a password is stored. Nothing in the database, a backup
  // or a response can be read back into the digits somebody types.
  eq("the PIN is hashed, not kept", /hashPassword\(pin\)/.test(pinLib), true);
  eq("and compared with the hashing verifier", /verifyPassword\(pin, store\.managerPinHash\)/.test(pinLib), true);
  eq("no PIN set means nothing can be removed", /if \(!store\.managerPinHash\)[^]*?409/.test(pinLib), true);

  // The hash must never leave the server. Only whether one exists.
  eq("only the fact of a PIN reaches the client", /hasManagerPin:\s*Boolean\(store\.managerPinHash\)/.test(getData), true);
  eq("never the hash itself", /managerPinHash:\s*store\.managerPinHash/.test(getData), false);

  // The one line that keeps every count, total and settlement behaving
  // exactly as it did when a removed book was really gone.
  eq("removed books never reach the app's own book list",
     /prisma\.book\.findMany\(\{ where: \{ storeId, removedAt: null \}/.test(getData), true);
  eq("and the removed ones come back separately",
     /removedAt: \{ not: null \}/.test(getData), true);
}

/* ---------------------------------------------------------
   A day in the past is what the rack WAS

   The lists asked "is this book on the counter" in the present tense, so a
   book activated on the 7th appeared on the 6th's counter and was missing
   from the 6th's safe. On one real store that put 53 books on a rack that
   had 49, with the safe beneath it four light — which is exactly the gap
   somebody notices when they hold this app next to the one they are
   leaving.
--------------------------------------------------------- */
section("The rack as it was on the day");

{
  const later = book({
    bookNumber: "LATE-1",
    status: "counter",
    dateReceived: "2026-12-01",
    dateActivated: "2026-12-07",
  });
  const already = book({
    bookNumber: "EARLY-1",
    status: "counter",
    dateReceived: "2026-12-01",
    dateActivated: "2026-12-05",
  });
  const arrivedLater = book({
    bookNumber: "NEW-1",
    status: "safe",
    dateReceived: "2026-12-07",
    dateActivated: null,
  });
  const data = { books: [later, already, arrivedLater], removedBooks: [] } as unknown as LotteryData;

  eq("a book put out later is not on an earlier day's counter",
     counterBooks(data, "2026-12-06").map((b) => b.bookNumber), ["EARLY-1"]);
  eq("it is in that day's safe instead",
     safeBooks(data, "2026-12-06").map((b) => b.bookNumber), ["LATE-1"]);
  eq("and it is on the counter from the day it went out",
     counterBooks(data, "2026-12-07").map((b) => b.bookNumber).sort(), ["EARLY-1", "LATE-1"]);
  eq("by then it has left the safe", safeBooks(data, "2026-12-07").map((b) => b.bookNumber), ["NEW-1"]);

  // A book the store did not have yet is in no list at all.
  eq("a book not received yet is not in the safe",
     safeBooks(data, "2026-12-06").some((b) => b.bookNumber === "NEW-1"), false);

  // Vending answers the same question.
  const vend = {
    books: [
      book({ bookNumber: "V-LATE", status: "vending", vendingMachine: 1, dateActivated: "2026-12-07" }),
      book({ bookNumber: "V-EARLY", status: "vending", vendingMachine: 1, dateActivated: "2026-12-01" }),
    ],
    removedBooks: [],
  } as unknown as LotteryData;
  eq("a machine loaded later is not in an earlier day's machine",
     vendingBooks(vend, 1, "2026-12-06").map((b) => b.bookNumber), ["V-EARLY"]);

  // Asked without a date the question really is "right now", and the answer
  // must not change — every total built on the live rack depends on it.
  eq("asked about now, nothing is filtered out", counterBooks(data).length, 2);
  eq("and the safe is the safe", safeBooks(data).map((b) => b.bookNumber), ["NEW-1"]);
}

/* ---------------------------------------------------------
   The board shows the tickets
--------------------------------------------------------- */
section("The customer board");

{
  const data = {
    books: [
      book({ bookNumber: "C-1", status: "counter", gameNumber: "1807", slot: 1 }),
      book({ bookNumber: "S-1", status: "safe", gameNumber: "1808", dateActivated: null }),
      book({ bookNumber: "V-1", status: "vending", gameNumber: "1809", vendingMachine: 1 }),
      book({ bookNumber: "N-1", status: "counter", gameNumber: "9999", slot: 2 }),
    ],
    removedBooks: [],
    games: {
      "1807": { gameNumber: "1807", gameName: "Festive", price: 5, ticketCount: 100, imageUrl: "https://x/1807.jpg" },
      "1808": { gameNumber: "1808", gameName: "Snow", price: 5, ticketCount: 100, imageUrl: "https://x/1808.jpg" },
      "1809": { gameNumber: "1809", gameName: "Bright", price: 5, ticketCount: 100, imageUrl: null },
    },
  } as unknown as LotteryData;

  const base = { includeVending: false, hideSoldOut: true };
  const on = (o: object) => displayTiles(data, { ...base, ...o } as never, "2026-12-08").map((t) => t.bookNumber).sort();

  eq("the counter is always on the board", on({}), ["C-1", "N-1"]);
  eq("the safe is off by default", on({}).includes("S-1"), false);
  eq("and on when the store wants to advertise it", on({ includeSafe: true }).includes("S-1"), true);
  eq("vending is still its own switch", on({ includeVending: true }).includes("V-1"), true);

  // The artwork is the point of the redraw: a rack of dispensers shows the
  // tickets, so a board standing in for one has to as well.
  const tiles = displayTiles(data, { ...base, includeSafe: true } as never, "2026-12-08");
  eq("a tile carries its ticket's artwork",
     tiles.find((t) => t.bookNumber === "C-1")?.imageUrl, "https://x/1807.jpg");
  eq("a game with no picture says so rather than guessing",
     tiles.find((t) => t.bookNumber === "N-1")?.imageUrl, null);
  eq("a safe book knows it is in the safe",
     tiles.find((t) => t.bookNumber === "S-1")?.where, "safe");

  // Picking narrows what the sources allow; it must never widen it, or
  // switching vending off would leave yesterday's picks on the wall.
  eq("picking nothing means everything", on({ picked: [] }), ["C-1", "N-1"]);
  eq("picking narrows to the picks", on({ picked: ["C-1"] }), ["C-1"]);
  eq("a pick cannot put back a book the sources exclude",
     on({ picked: ["V-1", "C-1"] }), ["C-1"]);
  eq("and it can once the source is on",
     on({ includeVending: true, picked: ["V-1", "C-1"] }), ["C-1", "V-1"]);
}

{
  // Pennsylvania names its artwork after the game number printed on the
  // ticket, which is the same number the barcode carries — so the join
  // needs no name matching and cannot be wrong.
  eq("a Pennsylvania game finds its own ticket", paArtworkSource("1807")?.includes("PA-1807_"), true);
  eq("the bytes come from the Lottery's own site",
     paArtworkSource("1807")?.startsWith("https://www.palottery.pa.gov/"), true);
  /* But the page asks this app for them. The board's CSP is img-src 'self',
     and widening a real control so a tile can have a picture on it is a bad
     trade — so the indirection is the point, not an implementation detail. */
  eq("and the board loads them from this app, not from there",
     paArtwork("1807"), "/api/lottery/art/1807");
  eq("nothing on a customer screen points off-site",
     paArtwork("1807")?.startsWith("http"), false);
  eq("a game it does not publish gets nothing rather than a guess", paArtwork("9999"), null);
  eq("and so does no game at all", paArtwork(""), null);
  eq("every entry is a game number and a URL",
     Object.entries(PA_ARTWORK).every(([g, u]) => /^\d{4}$/.test(g) && u.includes(`PA-${g}_`)), true);
}

{
  const root = findRoot();
  const storeRoute = readFileSync(join(root, "app/api/store/route.ts"), "utf8");
  const setup = readFileSync(join(root, "components/modules/SetupModule.tsx"), "utf8");
  const panel = readFileSync(join(root, "components/modules/FuelSetupPanel.tsx"), "utf8");

  eq("the blend is a store setting", /midPremiumShare: true/.test(storeRoute), true);
  eq("and neither end of the range is accepted",
     /!\(body\.midPremiumShare > 0\) \|\| !\(body\.midPremiumShare < 1\)/.test(storeRoute), true);
  // A clerk changing the fuel recipe changes every fuel margin in the app.
  eq("only a manager can change it", /Only a manager can change the fuel blend/.test(storeRoute), true);

  eq("Setup has somewhere to put it", /id: "fuel", label: "Fuel"/.test(setup), true);
  /* There is no mid tank to add, so the grade list for a tank must not
     offer one — a store that adds it would be counting gallons twice. */
  eq("no mid tank can be added", /TANK_GRADES\.map/.test(panel), true);
  eq("only one of the two numbers is typed", /aria-label="Premium share of a mid-grade gallon"/.test(panel), true);
}

/* ---------------------------------------------------------
   The purchase grid
--------------------------------------------------------- */
section("Entering a delivery");

{
  const mod = readFileSync(join(findRoot(), "components/modules/DailyModule.tsx"), "utf8");
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  /* The whole chart of departments, not a list you add to. Which
     departments a delivery hits is not a decision anybody should make
     twice — once by picking it and again by remembering to add a row. */
  eq("every department is a row", /departments\.map\(\(d\) => \{/.test(mod), true);
  eq("nothing is added by hand any more", /Add line/.test(mod), false);
  eq("and the department dropdown is gone with it", /<option value="">—<\/option>\s*\{departments\.map/.test(mod), false);

  /* The boxes hide, the numbers never do. Thirteen departments drawn as
     thirteen pairs of input boxes is a wall, and most invoices touch two. */
  eq("the input chrome is invisible at rest",
     /\.dept-row input\{[^}]*border:1px solid transparent;background:transparent/.test(css), true);
  eq("and comes back under the cursor",
     /\.dept-row:hover input,[^{]*\{border-color:var\(--line\)/.test(css), true);
  eq("and for the keyboard, which has no cursor",
     /\.dept-row input:focus\{/.test(css), true);
  // A touch screen has nothing to hover with, so there the boxes just are.
  eq("a phone simply shows them", /@media \(max-width: 560px\)\{[^]*?\.dept-row input\{border-color:var\(--line\)/.test(css), true);

  /* A chart of thirteen must not save thirteen empty lines against an
     invoice that touched two. */
  eq("only the departments typed into are saved",
     /\.filter\(\(l\) => l\.cost !== 0 \|\| l\.retail !== 0\)/.test(mod), true);
  /* Cost, shelf price and margin are three views of two numbers, and a
     buyer thinks in whichever two they happen to know. All three are
     typeable; whichever was touched last stands. The margin being a
     readout was the gap — "what do I charge to make thirty on this?" is
     the question asked at the counter and it was the one view you could
     not drive from. */
  eq("the margin is typed, not only reported", /aria-label=\{`Margin for/.test(mod), true);
  eq("typing a cost works the shelf price out", /from === "retail"/.test(mod), true);
  eq("typing a shelf price works the margin out", /marginFromRetail\(cost, Number\(merged\.retail\)/.test(mod), true);
  eq("and typing a margin works the shelf price out", /retailFromCost\(cost, pct \/ 100\)/.test(mod), true);
  eq("a row nobody has given one falls back to the department's",
     /marginOf\(departmentId\) \* 100/.test(mod), true);
  // A margin of 100% would divide by zero on the way to a shelf price.
  eq("an impossible margin is refused rather than dividing by zero",
     /n > 0 && n < 100/.test(mod), true);
  // A blank box is somebody mid-edit. Refilling it from the department's
  // default the instant it is cleared makes a field nobody can empty.
  eq("clearing the margin leaves it cleared",
     /if \(usable\(asked\) && cost > 0\) merged\.retail/.test(mod), true);

  /* Reaching for a tender box means "this is where the rest of it went". */
  eq("a tender box fills with what is still owed", /onFocus=\{\(e\) => \{/.test(mod), true);
  eq("but never over a figure already in it", /const made = tenderOffer\(totals\.cost, pay, key\);\s*if \(!made\) return;/.test(mod), true);
  eq("and the rest buttons it replaces are gone", /pay-fill/.test(mod), false);

  // One number does not need a tile the height of six rows.
  eq("the day's total sits on the heading", /className="head-total"/.test(mod), true);
  eq("not in a hero tile", /hero: true/.test(mod), false);
  // An invoice on terms needs a date, or "unpaid" has nothing to sort by.
  eq("an invoice can carry a due date", /dueDate: f\.dueDate \|\| null/.test(mod), true);
}

/* ---------------------------------------------------------
   A fuel day, one grade at a time

   Begin, sold, delivered, end — the walk a forecourt is read by. Every
   number for it was already in the app, scattered across the tanks, the
   readings, the day sheet and the deliveries; what was missing was the one
   place they sit next to each other.
--------------------------------------------------------- */
section("A fuel day, by grade");

{
  const tank = (over: Partial<TankDay> = {}): TankDay => ({
    grade: "REG",
    capacity: 16000,
    openGallons: 0,
    deliveredGallons: 0,
    soldGallons: 0,
    actualGallons: 0,
    ...over,
  });

  // The figures off one real day at a Pennsylvania store.
  const one = gradeDay("REG", [tank({ openGallons: 2645, soldGallons: 892, deliveredGallons: 8082, actualGallons: 9835 })], 3388.9, 3.691);
  eq("begin is what was in the tank", one.begin, 2645);
  eq("delivered is what came off the truck", one.delivered, 8082);
  eq("sold is what went through the pump", one.sold, 892);
  eq("end is what was sticked", one.end, 9835);
  eq("and it says it was sticked", one.endMeasured, true);
  // 2645 + 8082 - 892 = 9835. Dead on, so the variance is zero rather than
  // absent: nobody measuring is a different thing from measuring square.
  eq("a tank that ties out has no variance", one.variance, 0);
  // 3388.90 over 892 gallons is 3.799 a gallon, which is what the pump
  // sign said that day. Fuel is priced to a tenth of a cent and the tenth
  // is most of the margin, so it is not rounded to two.
  eq("the pump price is the money over the gallons", one.soldPerGallon, 3.799);
  eq("and the cost is what the last gallon in cost", one.costPerGallon, 3.691);

  /* Measured and computed are two different claims, and a screen that
     shows the second while implying the first is how a leak goes unnoticed
     for a month. */
  const unsticked = gradeDay("REG", [tank({ openGallons: 1000, soldGallons: 200, deliveredGallons: 0 })], null, null);
  eq("an unsticked tank still has an end", unsticked.end, 800);
  eq("but does not claim to have been measured", unsticked.endMeasured, false);
  eq("and offers no variance to read into", unsticked.variance, null);

  // Short by a hundred gallons is the thing this screen exists to catch.
  const short = gradeDay("REG", [tank({ openGallons: 1000, soldGallons: 200, actualGallons: 700 })], null, null);
  eq("a tank short against the book says so", short.variance, -100);

  /* A grade is the unit, not a tank: two tanks of regular are one number
     to everybody except the person sticking them. */
  const twin = gradeDay("REG", [
    tank({ capacity: 10000, openGallons: 1000, soldGallons: 100, actualGallons: 900 }),
    tank({ capacity: 6000, openGallons: 500, soldGallons: 50, actualGallons: 450 }),
  ], null, null);
  eq("two tanks of one grade add up", twin.begin, 1500);
  eq("including their size", twin.capacity, 16000);
  eq("and their reading", twin.end, 1350);

  // Half-read is not read. One tank sticked and one not cannot be summed
  // into a measured total without inventing the half nobody looked at.
  const half = gradeDay("REG", [tank({ actualGallons: 900 }), tank({ actualGallons: 0 })], null, null);
  eq("half a grade sticked is not a measured grade", half.endMeasured, false);

  // Nothing sold means no price to report — not a price of zero.
  const quiet = gradeDay("REG", [tank({ openGallons: 500 })], 0, null);
  eq("a grade that sold nothing quotes no price", quiet.soldPerGallon, null);
  eq("a grade with no tanks is empty, not broken", gradeDay("DSL", [tank()], null, null).capacity, 0);
}

/* ---------------------------------------------------------
   The board fits the screen it is mirrored onto
--------------------------------------------------------- */
section("The board on a television");

{
  /* A television above a counter is never scrolled, so a row below the
     fold is a row that does not exist. The arrangement is solved against
     the space available rather than stored as a number: seven across is
     right for forty games and absurd for eight. */
  const wide = (n: number) => fitColumns(n, 1920, 1080);
  eq("eight tickets on a 16:9 screen go four across", wide(8), 4);
  eq("one ticket does not get a grid", wide(1), 1);
  eq("more tickets means more columns", wide(50) > wide(8), true);

  // Whatever it picks has to actually fit, which is the only promise the
  // board makes: every row on the screen, nothing below the fold.
  for (const n of [1, 2, 5, 8, 13, 24, 40, 63, 120]) {
    const cols = fitColumns(n, 1920, 1080);
    const rows = Math.ceil(n / cols);
    const size = Math.min(1920 / cols, 1080 / rows / 1.18);
    eq(`${n} tickets fit in one screen (${cols} across, ${rows} down)`, rows * size * 1.18 <= 1081, true);
  }

  // A tall screen takes fewer across than a wide one with the same count.
  eq("a portrait screen stacks rather than spreads", fitColumns(12, 1080, 1920) < fitColumns(12, 1920, 1080), true);

  // Before the first measurement there is nothing to solve against, and a
  // board that renders one tile per row until the observer fires would be
  // a visible lurch on every load.
  eq("an unmeasured board still guesses squarely", fitColumns(16, 0, 0), 4);
  eq("and an empty one asks for nothing", fitColumns(0, 1920, 1080), 1);
}

{
  /* The number on the board IS the box number off the counter, straight
     through, with nothing in between to fall out of step. A board that
     keeps its own copy of where a book sits is a second set of numbers to
     maintain, and the first time they disagree the screen is sending
     customers to the wrong bin. */
  const data = {
    books: [
      book({ bookNumber: "A", status: "counter", slot: 4, gameNumber: "1807" }),
      book({ bookNumber: "B", status: "counter", slot: null, gameNumber: "1807" }),
    ],
    removedBooks: [],
    games: {},
  } as unknown as LotteryData;

  const got = displayTiles(data, { includeVending: false, hideSoldOut: true }, "2026-12-09");
  eq("the board's number is the counter's box", got.find((t) => t.bookNumber === "A")?.bin, 4);
  eq("a book with no box number claims none", got.find((t) => t.bookNumber === "B")?.bin, null);

  // Typing a box number is the only thing that moves a tile, so changing it
  // has to move the tile and nothing else.
  const moved = displayTiles(
    { ...data, books: data.books.map((b) => (b.bookNumber === "A" ? { ...b, slot: 9 } : b)) } as LotteryData,
    { includeVending: false, hideSoldOut: true },
    "2026-12-09"
  );
  eq("changing the box moves the tile", moved.find((t) => t.bookNumber === "A")?.bin, 9);
  eq("and moves it in the rack", rackSlots(moved).findIndex((x) => x.tile?.bookNumber === "A"), 8);
  eq("where it was before", rackSlots(got).findIndex((x) => x.tile?.bookNumber === "A"), 3);
}

{
  // The television cannot be reloaded by hand, so it reloads itself often
  // enough that a clerk who types a box number and turns round finds the
  // wall already agreeing with them.
  const refresh = readFileSync(join(findRoot(), "app/board/[id]/BoardRefresh.tsx"), "utf8");
  const every = Number(/EVERY_MS = ([\d_]+)/.exec(refresh)?.[1]?.replace(/_/g, "") ?? 0);
  eq("the board refreshes itself", every > 0, true);
  eq(`and does it within a minute (every ${every / 1000}s)`, every <= 60_000, true);
  // A screen that was switched off comes back stale and should not sit out
  // the rest of its interval showing yesterday.
  eq("it also catches up when the screen comes back", /visibilitychange/.test(refresh), true);
  // Every refresh must actually re-read, or it would serve its own cache.
  const page = readFileSync(join(findRoot(), "app/board/[id]/page.tsx"), "utf8");
  eq("and each refresh really re-reads the books", /dynamic = "force-dynamic"/.test(page), true);
}

{
  /* The board is the rack, so position on screen is box number — not
     "however many books happen to come before this one". */
  const tile = (bin: number | null, bookNumber = `B${bin}`) =>
    ({ bookNumber, bin, gameName: "G", price: 5, endNumber: 0, remaining: 10, soldOut: false, where: "counter", gameNumber: "1", imageUrl: null }) as never;

  const gappy = rackSlots([tile(17), tile(19), tile(20)]);
  eq("the rack runs from box one", gappy.length, 20);
  eq("box 19 is in the nineteenth place", gappy[18]?.tile?.bookNumber, "B19");
  // The bug this fixes: packed, box 19 landed eighteenth and a customer
  // told "19" was looking at 20.
  eq("not the eighteenth, where packing put it", gappy[17]?.tile, null);
  eq("an empty box is still a box", gappy[17]?.bin, 18);
  // And it says what it is. A grey square says something is missing; it
  // does not say the game that was there has run out.
  eq("an empty box says ticket out",
     /Ticket out/.test(readFileSync(join(findRoot(), "components/lottery/Board.tsx"), "utf8")), true);
  eq("and boxes below the first book are empty too", gappy[0]?.tile, null);

  // Stock with no box is real stock; it goes on the end rather than away.
  const loose = rackSlots([tile(2), tile(null, "NOBOX")]);
  eq("a book with no box still appears", loose.some((x) => x.tile?.bookNumber === "NOBOX"), true);
  eq("after the numbered ones", loose[loose.length - 1]?.tile?.bookNumber, "NOBOX");
  // Two books in one box is somebody mid-swap, not a thing to hide.
  const shared = rackSlots([tile(1, "FIRST"), tile(1, "SECOND")]);
  eq("two books in one box both show", shared.filter((x) => x.tile).length, 2);

  // A board with no box numbers at all is a list, not a rack.
  const unnumbered = rackSlots([tile(null, "A"), tile(null, "B")]);
  eq("no box numbers means no empty boxes invented", unnumbered.length, 2);

  /* One finger slip in a field that takes 999 would otherwise turn a rack
     of forty into a grid of four hundred, nearly all of it empty. */
  const typo = rackSlots([tile(1), tile(2), tile(3), tile(400)]);
  eq("a mistyped box number does not empty the screen", typo.length, 4);
  eq("and the books are all still on it", typo.filter((x) => x.tile).length, 4);
}

{
  const root = findRoot();
  const page = readFileSync(join(root, "app/board/[id]/page.tsx"), "utf8");
  const share = readFileSync(join(root, "app/api/lottery/displays/[id]/share/route.ts"), "utf8");
  const board = readFileSync(join(root, "components/lottery/Board.tsx"), "utf8");
  const css = readFileSync(join(root, "app/globals.css"), "utf8");

  /* The television page takes a key instead of a session, because a TV has
     a remote rather than a keyboard. That makes the key the whole of the
     authorization, so it has to be compared properly and lead nowhere
     else. */
  eq("the board page checks the key", /sameKey\(k, board\.shareKey\)/.test(page), true);
  eq("and compares it without leaking where it differs", /timingSafeEqual/.test(page), true);
  eq("a board nobody shared is not readable", /!board\?\.shareKey/.test(page), true);
  // The store comes from the board, never from the request: there is no
  // parameter on this page that could point it at another store or day.
  eq("the store comes from the board, not the caller", /getLotteryData\(board\.storeId\)/.test(page), true);
  eq("and the day is today, not whatever was asked for", /const date = todayStr\(\)/.test(page), true);

  // Minting a URL that needs no sign-in is a disclosure, and disclosures
  // are the owner's to make — everything under /api/lottery/ is otherwise
  // open to a clerk by design.
  eq("only an owner can mint the link", /requireOwner\(request\)/.test(share), true);
  eq("a board from another store cannot be shared", /board\.storeId !== session\.storeId/.test(share), true);
  eq("the key is random, not derived", /randomBytes\(32\)/.test(share), true);
  eq("and it can be turned off again", /export async function DELETE/.test(share), true);
  // Asking twice must not break a television already showing the first one.
  eq("minting twice keeps the same key", /board\.shareKey \?\? randomBytes/.test(share), true);

  /* One board component, two pages. A board that previews differently from
     the thing on the wall is worse than having no preview. */
  eq("the panel and the television render the same board", /from "@\/components\/lottery\/Board"/.test(page), true);
  eq("its handlers are optional, since a server page has none",
     /onPriceFilter\?: /.test(board) && /onExit\?: /.test(board), true);

  // The price moved onto the ticket; the lanes that wasted most of a
  // television on empty rail are gone.
  eq("no price lanes remain", /lotto-lane/.test(css) || /lotto-lane/.test(board), false);
  eq("the price is a circle on the ticket", /\.lotto-price\{[^}]*border-radius:50%/.test(css), true);
  eq("and the board does not scroll", /\.lotto-board\.full\{[^}]*overflow:hidden/.test(css), true);
}

/* ---------------------------------------------------------
   A barcode in the viewfinder comes back out of it

   The camera itself cannot be tested without a camera, but the thing
   underneath it can, and that is where the bug was. Build a real
   Interleaved 2 of 5 barcode, lay it into a frame the size of a phone's
   picture, crop that frame exactly the way the scanner crops it, and hand
   the result to the same reader the scanner uses.
--------------------------------------------------------- */
section("Reading a barcode out of a frame");

{
  // Five elements a digit, two of them wide. This is the symbology every
  // lottery book in the app is printed in.
  const ITF: Record<string, string> = {
    "0": "nnwwn", "1": "wnnnw", "2": "nwnnw", "3": "wwnnn", "4": "nnwnw",
    "5": "wnwnn", "6": "nwwnn", "7": "nnnww", "8": "wnnwn", "9": "nwnwn",
  };
  const NARROW = 3;
  const WIDE = 9;

  const encode = (digits: string): boolean[] => {
    const out: boolean[] = [];
    const run = (black: boolean, n: number) => { for (let i = 0; i < n; i++) out.push(black); };
    run(true, NARROW); run(false, NARROW); run(true, NARROW); run(false, NARROW);
    for (let i = 0; i < digits.length; i += 2) {
      const bars = ITF[digits[i]];
      const spaces = ITF[digits[i + 1]];
      for (let k = 0; k < 5; k++) {
        run(true, bars[k] === "w" ? WIDE : NARROW);
        run(false, spaces[k] === "w" ? WIDE : NARROW);
      }
    }
    run(true, WIDE); run(false, NARROW); run(true, NARROW);
    return out;
  };

  const frame = (w: number, h: number, bars: boolean[], centreY: number, barHeight: number) => {
    const px = new Int32Array(w * h).fill(0xffffffff);
    const left = Math.round((w - bars.length) / 2);
    const top = Math.round(centreY - barHeight / 2);
    for (let y = Math.max(0, top); y < Math.min(h, top + barHeight); y++) {
      for (let i = 0; i < bars.length; i++) {
        const x = left + i;
        if (bars[i] && x >= 0 && x < w) px[y * w + x] = 0xff000000;
      }
    }
    return px;
  };

  /* A quarter turn, so a barcode can be laid on its side the way a ticket
     on a counter is when the phone is held in portrait. */
  const rotate = (px: Int32Array, w: number, h: number): Int32Array => {
    const out = new Int32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // (x,y) in a w x h picture becomes (h-1-y, x) in an h x w one.
        out[x * h + (h - 1 - y)] = px[y * w + x];
      }
    }
    return out;
  };

  const read = (
    px: Int32Array,
    w: number,
    h: number,
    crop: { left: number; top: number; width: number; height: number } | null
  ): string | null => {
    let bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, w, h)));
    if (crop) bitmap = bitmap.crop(crop.left, crop.top, crop.width, crop.height);
    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.ITF]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    try {
      /* The hints go to decode(), not to setHints() beforehand.
         MultiFormatReader.decode(image, hints) begins by calling
         setHints(hints) — so calling it with one argument sets them to
         undefined and throws away everything configured earlier. Doing
         that here cost an hour: TRY_HARDER was silently dropped, which
         drops the row sweep from the whole frame to fifteen lines around
         the middle, and the harness reported that barcodes near the top
         and bottom of a frame could not be read. They can. The scanner
         itself passes its hints the same way, through decodeBitmap. */
      return new MultiFormatReader().decode(bitmap, hints as never).getText();
    } catch {
      return null;
    }
  };

  const W = 1920;
  const H = 1080;
  const DIGITS = "18070005993500";
  const bars = encode(DIGITS);

  /* No crop. The scanner reads the whole frame, so these read the whole
     frame too — and the cases that matter are the ones a person actually
     produces when they point a phone at a ticket, not the one where they
     have carefully lined it up. */

  // Lined up in the middle: the easy case, and still the common one.
  eq("a barcode in the middle reads back", read(frame(W, H, bars, H / 2, 220), W, H, null), DIGITS);

  /* Nowhere near the middle. Under the old band crop this frame was
     sliced away before the reader saw it and came back as "no barcode",
     which is what "fill the box" was papering over. */
  eq("one near the top reads", read(frame(W, H, bars, 150, 180), W, H, null), DIGITS);
  eq("and one near the bottom", read(frame(W, H, bars, H - 150, 180), W, H, null), DIGITS);

  /* On its side. A ticket on a counter and a phone held in portrait
     disagree about which way is up more often than not, and a 1-D reader
     sweeping rows finds nothing in a vertical barcode unless it is asked
     to try the rotation.

     ZXing does try it, once, when TRY_HARDER is set AND the image says
     it can be rotated — and that second condition is the one worth
     pinning, because it is a property of the source the scanner hands
     over rather than of anything written here. The canvas-backed source
     a video frame becomes says yes. The plain pixel source used in this
     harness says no, which is why the frame is turned the right way up
     here before reading: what is being proven is that a sideways ticket
     is readable at all, with the library's own retry asserted
     separately rather than simulated. */
  eq("the frame a camera hands over can be turned round",
     HTMLCanvasElementLuminanceSource.prototype.isRotateSupported.call({}), true);
  const sideways = rotate(frame(W, H, bars, H / 2, 220), W, H);
  eq("and a sideways ticket is readable once it is", read(rotate(rotate(rotate(sideways, H, W), W, H), H, W), W, H, null), DIGITS);

  // Portrait, which is how a phone is actually held at a counter.
  eq("a portrait frame reads too", read(frame(1080, 1920, bars, 1920 / 2, 260), 1080, 1920, null), DIGITS);

  /* Small, and off in a corner — a ticket on a shelf with the phone a
     foot away, rather than a barcode presented to the lens. This is the
     case the band crop could never have read, and the one that makes the
     difference between pointing a camera and lining one up. */
  const corner = (() => {
    const px = new Int32Array(W * H).fill(0xffffffff);
    const left = 120;
    const top = 110;
    for (let y = top; y < top + 90; y++) {
      for (let i = 0; i < bars.length; i++) {
        if (bars[i]) px[y * W + (left + i)] = 0xff000000;
      }
    }
    return px;
  })();
  eq("a small one off in a corner reads", read(corner, W, H, null), DIGITS);

  /* ---- Any angle, which is the whole of the complaint ----

     A QR code carries finder patterns, so a decoder locates it and works
     out which way up it is before reading anything. A 1-D barcode has
     none: it is read by sweeping straight rows and hoping one crosses
     every bar in order. A row through a tilted barcode still gets the
     bars in the right order and relative widths, so a little tilt is
     free — but the row leaves through the long edge before the end once
     the tilt passes about height-over-length, which for a lottery book
     is roughly twelve degrees.

     Measured against this library: good to 10 degrees, 20 for a taller
     symbol, then nothing. So the scanner turns the frame instead. What
     follows is that sweep, run over every angle a ticket can actually
     lie at, with the frame rotated by nearest neighbour — rougher than
     the browser's own drawImage, so passing here is the harder case. */
  {
    const turn = (px: Int32Array, w: number, h: number, deg: number) => {
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const cw = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin));
      const ch = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));
      const out = new Int32Array(cw * ch).fill(0xffffffff);
      /* Sampled smoothly, because that is what the browser does.

         Nearest neighbour was the first attempt and it failed at angles
         the scanner hits exactly. The reason is not the geometry: a
         narrow bar on a lottery book is about three pixels, and snapping
         each one to the closest source pixel turns a run of three into a
         run of two or four at random, which wrecks the wide-to-narrow
         ratio the symbology is read by. Canvas drawImage interpolates,
         so the real pipeline hands the binarizer grey edges and keeps
         the widths honest. Modelling it any other way tests a renderer
         this app does not use. */
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const dx = x - cw / 2;
          const dy = y - ch / 2;
          const fx = dx * cos + dy * sin + w / 2;
          const fy = -dx * sin + dy * cos + h / 2;
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
          const tx = fx - x0;
          const ty = fy - y0;
          // Only the blue channel is needed: these frames are greyscale.
          const lum = (i: number) => px[i] & 0xff;
          const top = lum(y0 * w + x0) * (1 - tx) + lum(y0 * w + x0 + 1) * tx;
          const bot = lum((y0 + 1) * w + x0) * (1 - tx) + lum((y0 + 1) * w + x0 + 1) * tx;
          const v = Math.round(top * (1 - ty) + bot * ty);
          out[y * cw + x] = (0xff << 24) | (v << 16) | (v << 8) | v;
        }
      }
      return { px: out, w: cw, h: ch };
    };

    // A ticket lying at `deg`, in a frame, exactly as a camera would see it.
    const lying = (deg: number, barH: number) => {
      const px = new Int32Array(W * H).fill(0xffffffff);
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const L = bars.length;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const dx = x - W / 2;
          const dy = y - H / 2;
          const along = dx * cos + dy * sin;
          const across = -dx * sin + dy * cos;
          if (Math.abs(across) <= barH / 2) {
            const i = Math.round(along + L / 2);
            if (i >= 0 && i < L && bars[i]) px[y * W + x] = 0xff000000;
          }
        }
      }
      return px;
    };

    /* THE one that matters.

       A row crossing a tilted barcode leaves through the long edge before
       reaching the end, and ITF has no check digit, so the reader returns
       the part it saw as a complete, valid, shorter number. Taking the
       first angle that reads would therefore file a book under a prefix
       of its real number — and the ticket is lying still, so every frame
       agrees and the two-frames rule confirms the mistake instead of
       catching it. Reading nothing is a nuisance; reading the wrong book
       number is wrong inventory nobody will trace back to the camera. */
    const firstHit = (px: Int32Array) => {
      for (const a of SCAN_ANGLES) {
        const t = a === 0 ? { px, w: W, h: H } : turn(px, W, H, a);
        const got = read(t.px, t.w, t.h, null);
        if (got) return got;
      }
      return null;
    };
    const tilted = lying(20, 150);
    const naive = firstHit(tilted);
    eq(`taking the first angle that reads gives a wrong number (${naive ?? "nothing"})`,
       naive !== null && naive !== DIGITS, true);
    eq("and it is a prefix of the real one, which is why nothing looks wrong",
       naive !== null && DIGITS.startsWith(naive), true);

    /* What the scanner does instead: every angle, best answer wins — a
       length the store uses if one turns up, otherwise the longest, since
       a truncated read is by definition shorter than the whole. */
    const storeUses = (d: string) => d.length === DIGITS.length;
    const sweep = (px: Int32Array) => {
      const seen = new Map<string, number>();
      for (const a of SCAN_ANGLES) {
        const t = a === 0 ? { px, w: W, h: H } : turn(px, W, H, a);
        const got = read(t.px, t.w, t.h, null);
        if (!got) continue;
        seen.set(got, (seen.get(got) ?? 0) + 1);
        if (storeUses(got)) return got;
      }
      const best = [...seen.entries()]
        .sort((x, y) => y[0].length - x[0].length || y[1] - x[1])
        .find(([d]) => d.length >= MIN_GUESS_DIGITS);
      return best ? best[0] : null;
    };

    /* Never wrong is the requirement. Reading nothing at some angle is a
       nuisance somebody fixes by turning the ticket; reading a different
       number is a book filed against a pack that does not exist. */
    const wrong: string[] = [];
    const quiet: number[] = [];
    for (let deg = 0; deg < 180; deg += 10) {
      const got = sweep(lying(deg, 150));
      if (got === null) quiet.push(deg);
      else if (got !== DIGITS) wrong.push(`${deg}\u00b0 -> ${got}`);
    }
    eq(`no angle ever reads as a different number (${wrong.length ? wrong.join(", ") : "none"})`,
       wrong.length, 0);

    // And it should still read most of them, or it is safe and useless.
    eq(`and most angles do read (${18 - quiet.length} of 18${quiet.length ? ", quiet at " + quiet.join(", ") : ""})`,
       quiet.length <= 4, true);

    /* Without turning the frame there is nothing to choose between, which
       is what the sweep exists to provide. */
    const straightOnly: number[] = [];
    for (let deg = 0; deg < 180; deg += 10) {
      if (read(lying(deg, 150), W, H, null) !== DIGITS) straightOnly.push(deg);
    }
    eq(`one angle alone reads almost none of them (${straightOnly.length} of 18 missed)`,
       straightOnly.length >= 10, true);

    eq("the sweep leads with the two a ticket usually lies at",
       [SCAN_ANGLES[0], SCAN_ANGLES[1]].join(","), "0,90");
    // Gaps wider than the reader's tolerance either side would leave holes.
    const sorted = [...SCAN_ANGLES].sort((a, b) => a - b);
    const widest = Math.max(...sorted.map((a, i) => (i === 0 ? a + 180 - sorted[sorted.length - 1] : a - sorted[i - 1])));
    eq(`and no gap wider than the reader tolerates (${widest}\u00b0)`, widest <= 30, true);
  }

  /* ---- Which of a phone's cameras ----

     It worked on a Mac and not on a phone, and the reason is that a
     laptop has one camera. A phone has three or four, and facingMode
     does not choose between them: it hands back a virtual device that
     starts on the ultra-wide and switches lens as the subject moves.
     The ultra-wide cannot focus as close as anybody holds a ticket, and
     every switch refocuses, so the frames around it are soft.

     Labels are all there is to go on, they differ by platform, and they
     are empty until permission is granted. Real label sets below. */
  {
    const dev = (label: string, deviceId = label) => ({ deviceId, kind: "videoinput", label });

    // iPhone. "Back Camera" is the single wide lens and is the answer;
    // the dual and triple devices are the ones that switch.
    const iphone = [
      dev("Front Camera"),
      dev("Back Dual Wide Camera"),
      dev("Back Camera"),
      dev("Back Ultra Wide Camera"),
      dev("Back Telephoto Camera"),
    ];
    eq("an iPhone gets the plain back camera", pickCamera(iphone), "Back Camera");

    // Named lenses, no plain one: anything but the wrong lens.
    const named = [dev("Front Camera"), dev("Back Ultra Wide Camera"), dev("Back Wide Camera")];
    eq("a wide lens is right; only ULTRA wide is not", pickCamera(named), "Back Wide Camera");

    /* Android names them by index and tells us nothing about the lens.
       Zero is the main sensor by convention, and a convention beats
       whatever order enumerateDevices happened to return. */
    const android = [
      dev("camera2 2, facing back"),
      dev("camera2 1, facing front"),
      dev("camera2 0, facing back"),
    ];
    eq("an Android falls back to the main sensor", pickCamera(android), "camera2 0, facing back");

    // A laptop: one camera, nothing to choose, say so rather than
    // forcing a deviceId that would pin the wrong one.
    eq("a laptop is left alone", pickCamera([dev("FaceTime HD Camera")]), null);
    eq("and so is a machine with no camera at all", pickCamera([]), null);
    /* A phone that only offers an ultra-wide still gets a camera. The
       filter drops lenses we distrust; it must not drop all of them. */
    eq("an ultra-wide alone is better than nothing",
       pickCamera([dev("Front Camera"), dev("Back Ultra Wide Camera")]), "Back Ultra Wide Camera");

    // Microphones are not cameras.
    eq("audio devices are ignored",
       pickCamera([{ deviceId: "m", kind: "audioinput", label: "Back Camera mic" }]), null);

    /* The switching devices must never be chosen while a real one is
       there, because choosing one is the whole bug. */
    for (const bad of ["Back Dual Wide Camera", "Back Triple Camera", "Back Ultra Wide Camera", "Back Telephoto Camera"]) {
      eq(`${bad} loses to the plain one`,
         pickCamera([dev(bad), dev("Back Camera")]), "Back Camera");
    }

    // And the scanner has to actually ask, after permission, since the
    // labels are empty before it.
    const cam = readFileSync(join(findRoot(), "components/lottery/CameraScanner.tsx"), "utf8");
    eq("the scanner picks a lens once it may read the labels",
       /enumerateDevices\(\)[\s\S]{0,200}pickCamera\(/.test(cam), true);
    eq("and pins it, rather than asking for a facing direction again",
       /deviceId: \{ exact: wanted \}/.test(cam), true);
    /* A refusal must leave the working camera running. Swapping first
       and opening second would leave a phone with no camera at all. */
    eq("the old stream is only dropped once the new one is open",
       /const better = await navigator\.mediaDevices\.getUserMedia[\s\S]{0,200}stream\.getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\);[\s\S]{0,40}stream = better/.test(cam), true);
  }

  /* ---- A tin of beans is not a lottery book ----

     The price book's camera was handed the lottery's symbology list —
     ITF and the code_* family — and a shelf barcode is UPC-A or EAN-13,
     which are not on it. A reader told to look for ITF cannot read a UPC
     however well the phone is held, so that camera could never have read
     a single product. Proven both ways below: the same picture decodes
     with the product list and does not with the lottery's. */
  {
    // UPC-A: guard, six L-coded digits, centre guard, six R-coded, guard.
    const L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
    const upcaModules = (digits: string): boolean[] => {
      const bits: string[] = ["101"];
      for (let i = 0; i < 6; i++) bits.push(L[Number(digits[i])]);
      bits.push("01010");
      // The right half is the complement of the left codes.
      for (let i = 6; i < 12; i++) bits.push([...L[Number(digits[i])]].map((c) => (c === "1" ? "0" : "1")).join(""));
      bits.push("101");
      return [...bits.join("")].map((c) => c === "1");
    };

    const UPC = "012345678905";
    const mods = upcaModules(UPC);
    const SCALE = 3;
    const bars: boolean[] = [];
    for (const m of mods) for (let i = 0; i < SCALE; i++) bars.push(m);

    const pic = frame(W, H, bars, H / 2, 220);
    const withProduct = (px: Int32Array) => {
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.UPC_A, BarcodeFormat.EAN_13]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      try {
        return new MultiFormatReader()
          .decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, W, H))), hints as never)
          .getText();
      } catch {
        return null;
      }
    };

    eq(`a real UPC-A decodes (${withProduct(pic)})`, withProduct(pic), UPC);
    // The lottery's own list, on the same picture. This is the bug.
    eq("and the lottery's symbologies cannot read it at all", read(pic, W, H, null), null);

    /* So the two screens are given different lists, and each one's
       must-have is its own. */
    eq("the price book looks for shelf barcodes",
       formatsFor("product").all.includes("ean_13") && formatsFor("product").all.includes("upc_a"), true);
    eq("the lottery looks for Interleaved 2 of 5", formatsFor("lottery").required, "itf");
    eq("and the price book does not demand ITF of a phone", formatsFor("product").required, "ean_13");
    /* Everything a shop actually has on its shelves, not just the two
       obvious ones. DataBar is the one people forget: it is on loose
       produce, on small packs with no room for a full barcode, and on
       coupons, and a reader not told about it walks past a whole aisle. */
    for (const f of ["ean_13", "upc_a", "upc_e", "ean_8", "databar", "databar_expanded", "itf", "code_128", "code_39"]) {
      eq(`retail reads ${f}`, formatsFor("product").all.includes(f), true);
    }

    /* The browser's own detector has no DataBar format, so those drop
       out of the native set by themselves and are read by the library.
       Nothing has to special-case it — but if the filter ever stopped
       dropping unknown names, a phone would be handed a format string
       it does not know. */
    eq("an unknown format is not asked of the native detector",
       pickNativeFormats(["ean_13", "upc_a"], "product"), ["ean_13", "upc_a"]);

    /* And the lottery is untouched by all of it. Adding retail formats
       to the wrong list would slow every ticket scan down hunting for
       barcodes a lottery book never carries. */
    eq("the lottery is not asked to look for groceries",
       formatsFor("lottery").all.some((f) => ["ean_13", "upc_a", "databar"].includes(f)), false);
    eq("and still leads with its own", formatsFor("lottery").all[0], "itf");

    /* The native detector is gated on the format that screen needs, not
       on the other screen's. */
    eq("a phone that reads EAN-13 but not ITF still scans products",
       pickNativeFormats(["ean_13", "upc_a"], "product") !== null, true);
    eq("and is not used for the lottery", pickNativeFormats(["ean_13", "upc_a"], "lottery"), null);
    eq("a phone that reads only ITF is right for the lottery",
       pickNativeFormats(["itf"], "lottery"), ["itf"]);
    eq("and not for products", pickNativeFormats(["itf"], "product"), null);

    // And the price book actually asks for the product list.
    const sp = readFileSync(join(findRoot(), "components/modules/ScanPrice.tsx"), "utf8");
    eq("the price book's camera is told it is reading products", /kind="product"/.test(sp), true);
  }

  /* ---- The board's pictures have to appear by themselves ----

     Game.imageUrl was written by exactly one thing: a backfill script
     somebody had to remember to run. So the only store with artwork was
     the one it had been run against, and even there every game learned
     afterwards came up blank. A picture that depends on a script being
     re-run is a picture that is wrong by default. */
  {
    const route = readFileSync(join(findRoot(), "app/api/lottery/books/route.ts"), "utf8");
    eq("a game learns its own picture when it is first seen",
       /create: \{ storeId: session\.storeId, gameNumber, gameName, price, ticketCount, \.\.\.\(art \? \{ imageUrl: art \} : \{\}\) \}/.test(route), true);
    eq("and a game already on file has the gap filled",
       /\.\.\.\(known\?\.imageUrl \|\| !art \? \{\} : \{ imageUrl: art \}\)/.test(route), true);

    /* Only Pennsylvania has a published list here, and the route that
       serves the picture refuses every other state — so filing a URL for
       one of those would hang a broken image on a screen a customer is
       standing in front of. */
    eq("only a Pennsylvania store gets one",
       /store\?\.lotteryState === "PA" \? paArtwork\(gameNumber\) : null/.test(route), true);

    // And the thing it files is this app's own address, not the lottery's,
    // because img-src is 'self' and a shop network may not reach them.
    eq("the picture is served from this app", paArtwork("1807"), "/api/lottery/art/1807");
    eq("a game with no artwork files nothing", paArtwork("0000"), null);
    eq("and neither does an empty game number", paArtwork(""), null);
  }

  /* And the screen no longer claims otherwise. The dark surround round a
     box said, truthfully at the time, that only what was inside it was
     read; keeping it while reading everything would be the same lie the
     other way round. */
  const camCss = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  eq("nothing outside the aim marks is dimmed", /\.cam-aim\{[^}]*100vmax/.test(camCss), false);
  eq("and the guide is corner marks, not a border to fit inside",
     /\.cam-aim\{[^}]*background-repeat:no-repeat/.test(camCss), true);
  /* People fit the barcode between the marks. Narrow marks made a long
     barcode, like Georgia's, be held too far back for its bars to read. */
  const aim = /\.cam-aim\{[^}]*?width:min\((\d+)%,(\d+)px\);aspect-ratio:(\d+)\/(\d+);/.exec(camCss);
  eq("the aim marks run nearly the width of the picture, for a long barcode", aim ? [Number(aim[1]) >= 92, Number(aim[2]) >= 600] : null, [true, true]);
  /* 390px wide phone: 78% at 5/2 was 122px tall; no taller than that now. */
  eq("and are no taller than they were", aim ? Math.round((390 * Number(aim[1])) / 100 / (Number(aim[3]) / Number(aim[4]))) <= 125 : null, true);
  const camSrc = readFileSync(join(findRoot(), "components/lottery/CameraScanner.tsx"), "utf8");
  /* The whole frame, drawn at each angle onto a canvas of its own —
     never a crop, which is what asked people to line a ticket up. */
  eq("the decoder is given the whole frame",
     /ctx\.drawImage\(video, -w \/ 2, -h \/ 2, w, h\)/.test(camSrc), true);
  eq("and nothing in it is cropped away", /\.crop\(/.test(camSrc), false);
  eq("every angle is tried, not the first that answers",
     /for \(const angle of SCAN_ANGLES\)/.test(camSrc), true);
  /* The one that stops a tilted ticket being filed under a prefix of its
     own number: a read the store does not recognise has to be at least
     the size of a ticket before it is handed on at all. */
  eq("a short fragment is never handed on",
     /digits\.length >= MIN_GUESS_DIGITS/.test(camSrc), true);
  eq("and a length the store knows is what stops the sweep early",
     /if \(accepts\(digits\)\) return \[digits\];/.test(camSrc), true);
  eq("and nothing tells anybody to fill a box", /fill the box/i.test(camSrc), false);
}


{
  const cam = readFileSync(join(findRoot(), "components/lottery/CameraScanner.tsx"), "utf8");

  /* The bug this replaces: on the library path "no barcode in this frame"
     arrives as a thrown exception, which is the normal case on most
     frames. The loop counted those as faults, decided after ten seconds
     that the browser could not read lottery books, and CLEARED ITS OWN
     INTERVAL — so the camera switched itself off, on exactly the phones
     that have no native reader and need the library most. */
  eq("not finding a barcode is not a fault", /Not found at this angle, which is the normal/.test(cam), true);
  eq("and the scanner never switches itself off", /clearInterval\(timer\);\s*\n\s*return;/.test(cam), false);
  eq("a long hunt is a hint, not a verdict", /Still looking/.test(cam), true);

  /* A button, because hunting automatically is the fast path when it works
     and nothing at all when it does not. */
  eq("there is a scan button", /Scan now/.test(cam), true);
  /* It raises the effort rather than lowering the bar. ITF carries no
     check digit and a camera catching the edge of a barcode decodes a
     PREFIX of it as a valid shorter number, so one read is never enough —
     a press means more attempts, not less certainty. */
  eq("a press still needs two frames to agree", /if \(n >= 2\)/.test(cam), true);
  eq("and says so rather than guessing when they do not", /Nearly \u2014 hold it still/.test(cam), true);

  // A barcode held a hand's width away is a blur without this.
  eq("the lens is asked to keep focusing", /focusMode: \{ ideal: "continuous" \}/.test(cam), true);
}


{
  // Chrome on Android. ITF is there, so the native detector does the work.
  eq("a detector that reads ITF is used",
     pickNativeFormats(["itf", "code_128", "qr_code", "ean_13"]), ["itf", "code_128"]);
  // Chrome on macOS. The object exists; Apple's Vision backend has no ITF,
  // so every frame rejected and the camera silently never read anything.
  eq("one that cannot is refused outright",
     pickNativeFormats(["code_128", "qr_code", "ean_13", "pdf417"]), null);
  eq("and so is a detector that reads nothing", pickNativeFormats([]), null);
  // The rest of the list is a bonus; ITF alone is still worth having.
  eq("ITF on its own is enough", pickNativeFormats(["itf"]), ["itf"]);
}

/* ---------------------------------------------------------
   Walking the day is not a view of it

   The toolbar offered four choices: the sequence or everything at once,
   then fit or side by side. Two of those were a question the state of the
   day already answers — you are either closing it or looking at a closed
   one — and asking it as a setting put the answer somewhere people then had
   to go and change. The other two offered a layout that crops a panel
   behind a scrollbar as an equal alternative to one that does not.
--------------------------------------------------------- */
section("One way through the day");

{
  const app = readFileSync(join(findRoot(), "components/lottery/LotteryApp.tsx"), "utf8");
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  eq("no button offers the sequence as a view", /Step by step/.test(app), false);
  // Scan mode is an action, not a view: it starts the same guided walk that
  // Start End of Day does, from a day that is already open.
  eq("but there is a way into the walk from an open day", /daybar-scan/.test(app), true);
  eq("nor everything at once as the other one", /All at once/.test(app), false);
  eq("side by side is gone", /Side by side/.test(app) || /spread-wide/.test(css), false);
  eq("and fit to screen is not a choice either", /Fit to screen/.test(app), false);
  eq("nothing remembers a layout preference", /tl\.daily\.spread/.test(app), false);

  // The sequence is still a sequence: entered by starting the day, left by
  // closing it or by moving to another date. None of that is a setting.
  eq("starting the day enters the sequence", /enterSequence\("report"\)/.test(app), true);
  eq("closing it leaves the sequence", /setDayMode\("all"\)/.test(app), true);
  // One back arrow, not two: while the rail is up it carries its own.
  eq("the back bar waits until the sequence is done",
     /dayMode === "all" && \(\s*<DayBackBar/.test(app), true);
}

{
  const modals = readFileSync(join(findRoot(), "components/lottery/Modals.tsx"), "utf8");
  /* A book can be taken out of the day wherever it is standing.
     This was offered only for the safe, sold and returned, which left the
     counter — the one place a book is most likely to go missing from — with
     no way to say so at all. A clerk with a torn book on the rack had to
     move it to the safe first, so the record then said it was in the safe
     when it was in a bin. */
  const sheet = modals.slice(modals.indexOf("export function BookActionsSheet"));
  const removeAt = sheet.indexOf('label: "Remove",');
  eq("a book can be removed", removeAt > -1, true);
  // The menu is already open on one book, so the labels say what the button
  // does rather than where you already are.
  eq("the labels do not repeat where you are",
     /Remove from the day|Return to Lotto/.test(sheet), false);
  eq("wherever it is standing",
     /if \(book\.status === "safe" \|\| book\.status === "sold" \|\| book\.status === "returned"\) \{\s*actionsList\.push\(\{\s*label: "Remove"/.test(sheet),
     false);
}

/* ---- Today's removals, on today's report ---- */
{
  const tsx = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");

  // This placement is what makes an un-gated removal safe: the book that
  // left is printed directly under the balance it moved, on the screen
  // somebody has open at the end of a shift. Between the stock tape and
  // the save bar, in that order.
  const after = tsx.indexOf("<RemovedToday />");
  eq("the day's report shows what left the rack", after > -1, true);
  eq("directly under the stock balance", tsx.lastIndexOf('<TapeTotal label="End"', after) > -1, true);
  eq("and above the save bar", tsx.indexOf('className={`save-bar', after) > after, true);
  eq("it reads the selected day, not all of history", /goneOnDate\(data, selectedDate\)/.test(tsx), true);
  /* It stays on a quiet day. A section that is only there when it has
     something to say is one nobody knows exists — the first person to go
     looking for it concluded the app could not do it at all. */
  eq("a quiet day still shows the section", /if \(rows\.length === 0\) return null;/.test(tsx), false);
  eq("and says so rather than sitting blank", /rt-empty/.test(tsx), true);
  eq("each row wears the same L or R mark", /goneMark\(g\)/.test(tsx), true);
}

{
  const data = {
    books: [book({ bookNumber: "L-1", status: "returned", dateReturned: "2026-12-03", returnValue: 100 })],
    removedBooks: [
      { ...book({ bookNumber: "R-TODAY" }), removedOn: "2026-12-03", removedAt: "2026-12-03T10:00:00.000Z", removedBy: "x", removedReason: null },
      { ...book({ bookNumber: "R-YESTERDAY" }), removedOn: "2026-12-02", removedAt: "2026-12-02T10:00:00.000Z", removedBy: "x", removedReason: null },
    ],
  } as unknown as LotteryData;

  const today = goneOnDate(data, "2026-12-03");
  eq("a day shows what went on that day", today.map((g) => g.bookNumber).sort(), ["L-1", "R-TODAY"]);
  eq("and not what went on another", goneOnDate(data, "2026-12-02").map((g) => g.bookNumber), ["R-YESTERDAY"]);
  eq("a quiet day is empty", goneOnDate(data, "2026-12-01").length, 0);
}

/* ---- The counter table at a narrow window ---- */
{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const tsx = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");

  // Sold and the money beside it were the first columns off the edge of a
  // half-width window, taking the row menu with them — so a book on a
  // narrow screen could not even be returned. The book column is the one
  // that gives, because it is the only one that can lose characters and
  // still say which book the row is.
  eq("the book column is the one that absorbs the slack",
     /#panel-counter table\.data-table th\.book-col,\s*#panel-counter table\.data-table td\.book-cell\{max-width:0;width:100%;\}/.test(css), true);
  eq("the header is marked as that column", /<th className="left book-col">Book #<\/th>/.test(tsx), true);
  eq("the cell clips rather than spilling over the figures", /\.book-cell\{overflow:hidden;\}/.test(css), true);
  eq("its contents are allowed to shrink below their text", /\.book-wrap\{display:flex;[^}]*min-width:0/.test(css), true);
  eq("the number truncates with an ellipsis", /\.book-no\{[^}]*text-overflow:ellipsis/.test(css), true);
  eq("and it is the name that gives way first", /flex:0 12 auto;min-width:0;/.test(css), true);

  // The placeholder used to run off the end of its own box mid-sentence.
  const placeholder = tsx.match(/placeholder="(Search[^"]*)"/)?.[1] ?? "";
  eq("the search box asks something short enough to read", placeholder.length <= 24, true);
  eq("and says the rest where there is room for it", /title="Type a game number\. Finds every book of that game, wherever it is/.test(tsx), true);
  eq("a search shows game names whole", /table\.data-table\.searching \.book-cell \.book-game\{max-width:none/.test(css), true);
}

/* ---- The marks, where somebody reads them ---- */
{
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const office = readFileSync(join(findRoot(), "components/lottery/OfficePanels.tsx"), "utf8");

  eq("Recently Removed is a tab of its own", /\["gone", "Recently Removed"\]/.test(office), true);
  eq("the mark on each row comes from one place", /goneMark\(g\)/.test(office), true);
  eq("L and R are told apart by colour as well as letter",
     /\.gone-lotto\{background:var\(--green\)/.test(css) && /\.gone-removed\{background:var\(--red-soft\)/.test(css), true);
  eq("a removed book can be put back in one tap", /actions\.restoreBook\(g\.bookNumber\)/.test(office), true);
  eq("and deleted for good behind the PIN", /actions\.purgeBook\(target\.bookNumber, pin\)/.test(office), true);
}

/* ---- Two games, one pack number ---- */
{
  const root = findRoot();
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const other = { bookNumber: "0010769", gameNumber: "1796", packNumber: "0010769" };
  const ticket = "1801001076900753"; // game 1801, pack 0010769, ticket 007

  const fresh = resolveTicketScan(ticket, "PA", [other], null, {});
  eq("a new book is not taken for another game's with the same pack", fresh?.bookNumber, null);
  eq("it keeps its own game", fresh?.gameNumber, "1801");
  eq("and its own ticket number", fresh?.ticketNumber, 7);

  const mine = { bookNumber: "1801-0010769", gameNumber: "1801", packNumber: "0010769" };
  eq("with both on file each scan finds its own book",
     resolveTicketScan(ticket, "PA", [other, mine], null, {})?.bookNumber, "1801-0010769");
  eq("a book with no game on file is still found by its pack",
     resolveTicketScan(ticket, "PA", [{ ...other, gameNumber: "" }], null, {})?.bookNumber, "0010769");
  eq("and its ticket number stops before the validation digits",
     resolveTicketScan(ticket, "PA", [{ ...other, gameNumber: "" }], null, {})?.ticketNumber, 7);
  eq("a game typed without its leading zero is the same game",
     resolveTicketScan("019900923440011396954702", "NJ", [{ bookNumber: "B", gameNumber: "1990", packNumber: "092344" }], null, {})?.bookNumber, "B");

  eq("a book is filed under its pack number", bookNumberForScan([], "1801", "0010769"), "0010769");
  eq("unless another game has it", bookNumberForScan([other], "1801", "0010769"), "1801-0010769");
  eq("the same game's pack is still a duplicate", bookNumberForScan([other], "1796", "0010769"), "0010769");
  eq("the game is not written twice", bookLabel(mine), "1801-0010769");

  for (const f of ["components/lottery/Modals.tsx", "components/lottery/NewBookFromScan.tsx"]) {
    eq(`${f} counts removed books as holding their numbers`,
       /bookNumberForScan\(\[\.\.\.data\.books, \.\.\.data\.removedBooks\]/.test(read(f)), true);
  }
  const add = read("app/api/lottery/books/route.ts");
  eq("a removed book says where it went", /existing\?\.removedAt[^]{0,200}Recently Removed/.test(add), true);
  const ms = read("components/lottery/AppShell.tsx").match(/setToast\(null\), ([^;]+)\);/)?.[1] ?? "0";
  const shown = (n: number): number => new Function("msg", `return (${ms});`)({ length: n });
  eq("a long refusal stays up long enough to read", shown(100) >= 6000, true);
  eq("a short one still gets out of the way", shown(20) <= 3000, true);
}
/* ---- Tab goes down the End numbers ---- */
{
  eq("Tab goes to the End box below", tabTarget("12", 0, 3, false), 1);
  eq("from an empty one as well", tabTarget("", 1, 3, false), 2);
  eq("Shift+Tab goes back up", tabTarget("12", 2, 3, true), 1);
  eq("Tab can still leave the list at the bottom", tabTarget("12", 2, 3, false), null);
  eq("and at the top", tabTarget("12", 0, 3, true), null);
  eq("a scanner's own Tab does not move off the row it was aimed at", tabTarget("18010018294101234", 0, 3, false), null);
  eq("a Tab after a typed count is not taken for a scan", couldBeScan("120"), false);
  eq("a Tab after a barcode is", couldBeScan("18010018294101"), true);
  const src = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");
  eq("storing an End number does not rebuild its box under the cursor",
     /<EndBox/.test(src) && !/key=\{`[^`]*\$\{endVal\}/.test(src), true);
}

/* ---- A ticket on file at the wrong price ---- */
{
  type B = Parameters<typeof planCorrection>[0][number];
  const book = (over: Partial<B>): B =>
    ({ bookNumber: "0182941", gameNumber: "1763", gameName: "", price: 30, ticketCount: 20, totalValue: 600,
       status: "counter", activationStart: 0, returnValue: null, readings: {}, ...over }) as B;
  const to = { gameName: "A Year for Life", price: 20, ticketCount: 30 };
  const fix = (books: B[], at: Parameters<typeof planCorrection>[1], t = to) => {
    const p = planCorrection(books, at, 20, t);
    return p.ok ? p.books : p.error;
  };
  const shelf = [
    book({ readings: { "2026-12-22": 5 } }),
    book({ bookNumber: "2", status: "safe" }),
    book({ bookNumber: "3", status: "sold" }),
    book({ bookNumber: "4", gameNumber: "1801" }),
    book({ bookNumber: "5", ticketCount: 25 }),
  ];
  const got = fix(shelf, { gameNumber: "1763", bookNumber: "0182941" });
  eq("correcting a book corrects its game's books in the store, and no others",
     Array.isArray(got) && got.map((b) => b.bookNumber).join(), "0182941,2,5");
  eq("its value follows its price", Array.isArray(got) && got[0].totalValue, 600);
  eq("a book given a size of its own keeps it", Array.isArray(got) && got[2].ticketCount, 25);
  eq("a finished book is changed only when it is the one asked for",
     JSON.stringify((fix(shelf, { gameNumber: "1763", bookNumber: "3" }) as { bookNumber: string }[]).map((b) => b.bookNumber)),
     '["0182941","2","3","5"]');
  eq("a book cannot be made smaller than it has been counted to",
     typeof fix(shelf, { gameNumber: "1763", bookNumber: "0182941" }, { ...to, ticketCount: 4 }), "string");
  const back = (returnValue: number) =>
    (fix([book({ status: "returned", readings: { "2026-12-22": 5 }, returnValue })], { gameNumber: "1763", bookNumber: "0182941" }) as { returnValue: number }[])[0].returnValue;
  eq("credit worked out from the wrong price is worked out again", back(15 * 30), 25 * 20);
  eq("credit the lottery actually paid is left alone", back(123), 123);
  eq("a book with no game number changes alone",
     (fix([book({ gameNumber: "" }), book({ bookNumber: "2", gameNumber: "" })], { gameNumber: "", bookNumber: "2" }) as unknown[]).length, 1);
  for (const price of [0, -5, 5.5, NaN]) {
    eq(`a ticket cannot be $${price}`, correctionProblem({ ...to, price }) === null, false);
  }

  const read = (p: string) => readFileSync(join(findRoot(), p), "utf8");
  eq("only the owner can change a price that is already on file",
     /requireOwner\(request\)/.test(read("app/api/lottery/games/correct/route.ts")) &&
       !/_FIELDS = \[[^\]]*"(price|ticketCount|totalValue)"/.test(read("app/api/lottery/books/[bookNumber]/route.ts")), true);
  eq("the game catalog keeps no copy of the prices", /useState\(\(\) => Object\.values\(data\.games\)\)/.test(read("components/lottery/OfficePanels.tsx")), false);
}

/* ---- Saving without a Save button ---- */
async function autosaveChecks() {
  const sent: [string, number][][] = [];
  let answer: SendResult = "ok";
  let release: (() => void) | null = null;
  let hold = false;
  const saver = createAutosaver<number>({
    delay: 60_000,
    retryDelay: 60_000,
    groupOf: (k) => k.split("|")[0],
    send: async (entries) => {
      sent.push(entries);
      if (hold) await new Promise<void>((r) => (release = r));
      return answer;
    },
  });

  saver.set("mon|gross", 1);
  saver.set("mon|gross", 17);
  saver.set("mon|cancels", 2);
  saver.set("tue|gross", 5);
  eq("nothing goes while somebody is still typing", sent.length, 0);
  await saver.flush();
  eq("a day's figures go together, and only as finished", JSON.stringify(sent[0]), '[["mon|gross",17],["mon|cancels",2]]');
  eq("another day's go to their own day", JSON.stringify(sent[1]), '[["tue|gross",5]]');
  eq("and then it is saved", saver.state().status, "saved");

  hold = true;
  saver.set("mon|gross", 20);
  const going = saver.flush();
  await Promise.resolve();
  saver.set("mon|gross", 21);
  hold = false;
  (release as (() => void) | null)?.();
  await going;
  eq("a figure changed while it was being saved is saved again", JSON.stringify(sent.at(-1)), '[["mon|gross",21]]');

  answer = "retry";
  saver.set("mon|gross", 30);
  await saver.flush();
  eq("with no connection the figure is kept", saver.state().held["mon|gross"], 30);
  eq("and the screen can say so", saver.state().status, "offline");
  answer = "ok";
  await saver.flush();
  eq("it goes when the connection is back", saver.state().status, "saved");

  answer = { refused: "Gross Sales is too big" };
  saver.set("mon|gross", 999);
  await saver.flush();
  const tries = sent.length;
  await saver.flush();
  eq("a refused figure is not sent over and over", sent.length, tries);
  eq("and says why", saver.state().problem, "Gross Sales is too big");
  answer = "ok";
  saver.set("mon|gross", 9);
  await saver.flush();
  eq("correcting it saves it", saver.state().status, "saved");

  eq("a refusal is not a lost connection", worthRetrying(new ApiError("no", 400)), false);
  eq("a dropped one is", worthRetrying(new TypeError("Failed to fetch")), true);
  eq("and so is a server that fell over", worthRetrying(new ApiError("x", 503)), true);

  const kept = new Map<string, string>();
  const box = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  const mine = draftKey("s1.ann", "shift", "2026-12-22");
  writeDraft(box, mine, { cash: "40" }, 0);
  eq("a half-filled form comes back", readDraft<{ cash: string }>(box, mine, 1000)?.cash, "40");
  eq("not to somebody else on the same till", readDraft(box, draftKey("s1.bob", "shift", "2026-12-22"), 1000), null);
  eq("nor on another day", readDraft(box, draftKey("s1.ann", "shift", "2026-12-23"), 1000), null);
  eq("and not for ever", readDraft(box, mine, (DRAFT_DAYS + 1) * 86_400_000), null);

  /* A refresh straight after typing. The next page may have been read
     before the figure was stored, whether or not this one heard back. */
  let now = 0;
  const outbox = () => createOutbox<number>(() => box, "tl.unsent.report.s1", () => now);
  const left = () => JSON.stringify(outbox().take());
  const before = outbox();
  before.mirror({ "mon|gross": 17 });
  before.hold("mon|0182941", 12);
  eq("a refresh finds what was still on its way", left(), '[["mon|gross",17],["mon|0182941",12]]');
  before.mirror({});
  before.release("mon|0182941", 12, true);
  eq("and what was stored too late for the next page to have read", left(), '[["mon|gross",17],["mon|0182941",12]]');
  now = OUTBOX_STORED_MS + 1;
  eq("but not for long, as somebody may correct it", left(), "[]");
  before.hold("mon|0182941", 13);
  before.release("mon|0182941", 12, true);
  now += OUTBOX_STORED_MS + 1;
  eq("an answer about an older value does not settle the newer", left(), '[["mon|0182941",13]]');
  before.mirror({ "mon|0182941": 13 });
  before.release("mon|0182941", 13, false);
  eq("one handed on to be retried stays noted", left(), '[["mon|0182941",13]]');
  before.hold("mon|7", 1);
  before.release("mon|7", 1, false);
  eq("a refused one is not brought back", left(), '[["mon|0182941",13]]');
  now += OUTBOX_MS + 1;
  eq("nothing is brought back long afterwards", left(), "[]");

  const read = (p: string) => readFileSync(join(findRoot(), p), "utf8");
  const lotteryStore = read("lib/lottery/store.ts");
  eq("the lottery picks up what the last page left unanswered",
     /reportOutbox\.mirror/.test(lotteryStore) && /readingOutbox\.hold/.test(lotteryStore) && /outbox\.take\(\)/.test(lotteryStore), true);
  const shell = read("components/lottery/AppShell.tsx");
  const report = read("components/lottery/DailyPanels.tsx");
  eq("the lottery report has no Save button to forget", /Save changes|onClick=\{save\}/.test(report), false);
  eq("changing the date does not throw figures away", /setDraft\(\{\}\)/.test(report), false);
  eq("the lottery's data outlives a visit to another module",
     /useLotteryStore\(initialData/.test(read("components/lottery/AppShell.tsx")) &&
       !/= useLotteryStore\(/.test(read("components/lottery/LotteryApp.tsx")), true);
  eq("a box nobody left is still saved when the page goes",
     /useSettleFields\(\)/.test(read("components/lottery/AppShell.tsx")) && /pagehide/.test(read("components/useSettleFields.ts")), true);
  /* ---- Records that file themselves ---- */
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  let reply: SendResult = "ok";
  now = 0;
  kept.clear();
  const page = (n: number, left: string[] = []) =>
    createRecordQueue({
      storage: () => box,
      key: `q.${n}`,
      left,
      delay: 60_000,
      retryDelay: 60_000,
      clock: () => now,
      send: async (method, body) => {
        calls.push({ method, body });
        return reply;
      },
    });
  const said = () => calls.splice(0).map((c) => `${c.method} ${String(c.body.id)} ${String(c.body.cost)}`).join(", ");
  const one = page(1);
  one.offer("a", { cost: 1 });
  one.offer("a", { cost: 17 });
  eq("a record waits for the typing to stop", said(), "");
  await one.flush();
  eq("it is filed once, as finished", said(), "POST a 17");
  one.offer("a", { cost: 17 });
  await one.flush();
  eq("and not again for saying the same thing", said(), "");
  one.offer("a", { cost: 175 });
  await one.flush();
  eq("typing on corrects the one on file", said(), "PATCH a 175");

  reply = "retry";
  one.offer("b", { cost: 5 });
  await one.flush();
  one.offer("b", { cost: 6 });
  one.offer("c", { cost: 7 });
  reply = "ok";
  await one.flush();
  eq("an answer that never came does not make two of it", said(), "POST b 5, POST b 6, POST c 7");

  one.offer("d", { cost: 1 });
  one.withdraw("d");
  await one.flush();
  eq("one that stopped being a record is not sent", said(), "");
  one.opened("e", { cost: 9 });
  one.offer("e", { cost: 9 });
  await one.flush();
  eq("opening one to look at it changes nothing", said(), "");

  reply = { refused: "Shift 1 is already on this day" };
  const told: unknown[] = [];
  one.onRefused((id, why, keep) => told.push(id, why, keep));
  one.offer("f", { cost: 1 }, "as typed");
  await one.flush();
  await one.flush();
  eq("a refused one is sent once and says why", said() + told.join("; "), "POST f 1f; Shift 1 is already on this day; as typed");
  eq("and does not hold up the rest", one.of("b").status, "saved");

  reply = "retry";
  one.offer("g", { cost: 1 });
  one.offer("e", { cost: 10 });
  one.offer("h", { cost: 1 });
  one.forget("h");
  await one.flush();
  said();
  reply = "ok";
  now += OUTBOX_MS + 1;
  await page(2, ["q.1"]).flush();
  eq("a record never filed still goes the next day; an old correction, a refused one and a deleted one do not", said(), "POST g 1");
  await page(3, ["q.1"]).flush();
  eq("and is taken over by one page only", said(), "");

  const made = newRecordId();
  eq("a form's id is one the server will take", recordId(made), made);
  eq("each its own", newRecordId() === made, false);
  eq("and nothing else is", [recordId("cmb1x9"), recordId(""), recordId(undefined), recordId(`${made}0`)].join(), ",,,");
  eq("a number already taken is a no, not a failure to try again for ever", refusal({ code: "P2002" })?.status, 409);
  eq("a real failure is still one", refusal(new Error("x")), null);

  for (const f of ["lib/modules/crud.ts", "app/api/shifts/route.ts", "app/api/fuel/readings/route.ts", "app/api/daily/purchases/route.ts", "app/api/daily/fuel-purchases/route.ts", "app/api/jobber/efts/route.ts"]) {
    const src = read(f);
    eq(`${f}: the same record twice is one record`, /recordId\(/.test(src) && /refusal\(e\)/.test(src), true);
  }
  for (const f of ["app/api/shifts/route.ts", "app/api/fuel/readings/route.ts"]) {
    eq(`${f}: never lands on somebody else's`, /holder && holder\.id !== id/.test(read(f)), true);
  }
  for (const [f, forms] of [["ShiftModule", 2], ["DailyModule", 1], ["JobberModule", 1], ["FuelDelivery", 1], ["MiscModules", 1], ["common", 1]] as const) {
    const src = read(`components/modules/${f}.tsx`);
    eq(`${f}: every form files itself and says where it stands`,
       (src.match(/useRecordForm</g) ?? []).length === forms && (src.match(/<RecordBar/g) ?? []).length === forms, true);
  }
  for (const f of ["LayoutPanel", "FuelSetupPanel"]) {
    const src = read(`components/modules/${f}.tsx`);
    eq(`${f}: a setting saves itself`, /createAutosaver/.test(src) && !/onClick=\{(save|\(\) => void save\(\))\}/.test(src), true);
  }
  eq("a price is saved by leaving it", /onBlur=\{settled\}/.test(read("components/modules/ScanPrice.tsx")), true);
  eq("an expense goes under the day on screen", /date=\{date\}/.test(read("components/modules/DailyModule.tsx").split("function ExpensePanel")[1].split("function ")[0]), true);
  eq("what the last visit could not send goes on the next", /useResumeRecords\(/.test(shell), true);
}

/* ---------------------------------------------------------
   WB — a whole book sold in one go
--------------------------------------------------------- */
section("Whole books");

{
  const D = "2026-12-20";
  const bk = (over: Record<string, unknown>) =>
    ({
      id: "b", bookNumber: "0500001", gameNumber: "1763", packNumber: "0500001", gameName: "Whole",
      price: 20, ticketCount: 30, totalValue: 600, status: "safe", vendingMachine: null, slot: null,
      dateReceived: "2026-12-10", dateActivated: null, dateSoldOut: null, dateReturned: null,
      activationStart: 0, returnValue: null, returnType: null, settled: false, dateSettled: null,
      flagged: false, lastReconciledDate: null, readings: {}, ...over,
    }) as unknown as LotteryBook;
  const world = (books: LotteryBook[]) =>
    ({ commissionRate: 0.05, books, reportsByDate: {}, settlements: [], settlementWeeks: {}, games: {} }) as unknown as LotteryData;

  // What the WB route leaves behind.
  const whole = bk({ status: "sold", dateActivated: D, dateSoldOut: D, readings: { [D]: 30 } });
  const onRack = bk({ bookNumber: "0500002", status: "counter", dateActivated: "2026-12-12", slot: 1, readings: { "2026-12-19": 4 } });
  const inSafe = bk({ bookNumber: "0500003" });

  // The theft this exists to close: sold out, straight from the safe, with
  // the book never having appeared on a counter.
  eq("a book in the safe cannot be marked sold out", typeof soldOutProblem("safe"), "string");
  eq("and the refusal says what to do instead", /WB/.test(soldOutProblem("safe") ?? ""), true);
  eq("a book on the counter still can", soldOutProblem("counter"), null);
  eq("so can one in a machine", soldOutProblem("vending"), null);
  eq("and a free book", soldOutProblem("free"), null);

  eq("a safe book can be sold whole", wholeBookProblem(inSafe, D), null);
  eq("a book on the rack cannot", typeof wholeBookProblem(bk({ status: "counter", dateActivated: "2026-12-12" }), D), "string");
  eq("nor before it was received", typeof wholeBookProblem(inSafe, "2026-12-09"), "string");
  eq("nor one that already sold tickets and went back",
     typeof wholeBookProblem(bk({ readings: { "2026-12-15": 6 } }), D), "string");
  eq("nor one with no tickets to count", typeof wholeBookProblem(bk({ ticketCount: 0 }), D), "string");
  eq("nor on a day that is not a day", typeof wholeBookProblem(inSafe, ""), "string");

  eq("a whole book is recognised by what it is", isWholeBook(whole), true);
  eq("a book sold out over two days is not one",
     isWholeBook(bk({ status: "sold", dateActivated: "2026-12-19", dateSoldOut: D, readings: { "2026-12-19": 12, [D]: 30 } })), false);
  eq("nor one that sat in a box", isWholeBook(bk({ status: "sold", dateActivated: D, dateSoldOut: D, slot: 4, readings: { [D]: 30 } })), false);
  eq("nor one out of a machine",
     isWholeBook(bk({ status: "sold", dateActivated: D, dateSoldOut: D, vendingMachine: 1, readings: { [D]: 30 } })), false);
  eq("nor a book still in the safe", isWholeBook(inSafe), false);

  // It is activated in the process: it stands on the counter's list for its
  // day, not the safe's, and every ticket in it is that day's sales.
  const data = world([whole, onRack, inSafe]);
  eq("it shows on the counter the day it sold", counterBooks(data, D).map((b) => b.bookNumber), ["0500001", "0500002"]);
  eq("and not in the safe that day", safeBooks(data, D).map((b) => b.bookNumber), ["0500003"]);
  eq("it was still in the safe the day before", safeBooks(data, "2026-12-19").map((b) => b.bookNumber).includes("0500001"), true);
  eq("the whole book is that day's sales", dollarsFor(whole, D), 600);
  eq("and they reach the day's total", instantSalesTodayTotal(data, D), 600);
  eq("it is gone from the counter the next day", counterBooks(data, "2026-12-21").map((b) => b.bookNumber), ["0500002"]);

  // Not mixed up with the boxes.
  eq("it holds no box against the rack", nextFreeSlot(data.books), 2);
  eq("and is not a gap on the board",
     displayTiles(data, { includeVending: false, hideSoldOut: false }, D).map((t) => t.bookNumber), ["0500002"]);

  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const src = (f: string) => strip(readFileSync(join(findRoot(), f), "utf8"));
  const patchRoute = src("app/api/lottery/books/[bookNumber]/route.ts");
  const wholeRoute = src("app/api/lottery/books/[bookNumber]/whole/route.ts");
  const menu = src("components/lottery/Modals.tsx");
  const counter = src("components/lottery/DailyPanels.tsx");
  const picker = src("components/lottery/WholeBook.tsx");

  eq("the server refuses sold-out from the safe, whatever the screen offers",
     /data\.status === "SOLD"[\s\S]{0,200}soldOutProblem\(book\.status[\s\S]{0,160}status: 409/.test(patchRoute) &&
       patchRoute.indexOf("soldOutProblem(") < patchRoute.indexOf("prisma.book.update("), true);
  eq("the book menu offers Soldout only where the rule allows it",
     /soldOutProblem\(book\.status\) === null\) \{\s*actionsList\.push\(\{\s*label: "Soldout"/.test(menu), true);
  eq("a whole-book sale is one step, or none of it",
     /wholeBookProblem\(/.test(wholeRoute) && /prisma\.\$transaction\(\[\s*prisma\.reading\.upsert[\s\S]*prisma\.book\.update/.test(wholeRoute), true);
  eq("it activates the book on the way", /status: "SOLD",\s*dateActivated: date,\s*dateSoldOut: date/.test(wholeRoute), true);
  eq("and keeps no box number", /slot: null/.test(wholeRoute), true);
  eq("it reads the book's full count", /endCount: book\.ticketCount/.test(wholeRoute), true);
  eq("only this store's book", (wholeRoute.match(/storeId_bookNumber: \{ storeId: session\.storeId, bookNumber \}/g) ?? []).length, 2);
  eq("undo is only for a whole-book sale", /if \(!isWholeBook\(serializeBook\(book\)\)\)/.test(wholeRoute), true);
  eq("WB is on the Counter", /view === "counter" && !searching && \(\s*<button[\s\S]{0,260}setWholeBook\(true\)/.test(counter), true);
  eq("it picks from the safe", /safeBooks\(data\)\.filter\(\(b\) => wholeBookProblem\(b, selectedDate\) === null\)/.test(picker), true);
  eq("the amount is read back before it is counted", /Sell whole book — \$\{lottoMoney\(book\.totalValue\)\}/.test(picker), true);
  eq("the row is marked WB where the box would be",
     /slot-cell">\s*\{isWholeBook\(b\) \? \(\s*<span className="badge-wb"/.test(counter), true);
  eq("a whole book goes back by undoing the sale", /label: "Undo whole book"/.test(menu) && /if \(!whole && \(/.test(menu), true);
}

/* ---------------------------------------------------------
   Paste a list — a safe brought over from another app
--------------------------------------------------------- */
section("Paste a list");

{
  const D = "2026-12-20";
  // What copying a safe list off the old app's screen actually gives: the
  // book on one line, its money on the next, a blank between.
  const copied = " \n1539-0849643\n $20 $600\n \n1555-1390860\n $50 $1,500\n \n1605-0202216\n $3 $300\n \n1583-0168317\n $1 $300";
  const found = readCopiedList(copied);
  eq("every book in a copied list is found", found.length, 4);
  eq("game and pack are told apart", [found[0]?.gameNumber, found[0]?.packNumber], ["1539", "0849643"]);
  eq("a value with a comma in it is one number", found[1]?.value, 1500);

  // Out of a browser's inspector the breaks are spelled out, and the list is
  // in there twice — once as innerText and once as outerText.
  const spelled = copied.replace(/\n/g, "\\n");
  const inspector = `9. childElementCount: 4\n10. childNodes: NodeList(9) [text, li#5490323.book.insafe.inact]\n35. innerText: "${spelled}"\n54. outerText: "${spelled}"`;
  eq("spelled-out line breaks read the same", readCopiedList(inspector).length, 4);
  eq("a list that is in there twice is one list", readCopiedList(copied + "\n" + copied).length, 4);
  eq("an id on the page is not a book", readCopiedList("li#5490323.book.insafe 2026-12-20 $20 $600").length, 0);
  eq("nothing to read is nothing found", readCopiedList("hello").length, 0);

  // Copied the ordinary way, off the old app's own safe screen, every book
  // has the day it was received between its number and its money. The first
  // version read such a list as no books at all.
  const screen2 = "*  \n1539-0849643\n11/20/26\n$20\n$600\n* 1555-1390860\n12/4/26\n$50\n$1,500\n* 1636-0007348\n6/25/26\n$1\n$300\n\n$2,400Total";
  const dated = readCopiedList(screen2);
  eq("a received date between a book and its money is stepped over", dated.length, 3);
  eq("the money after it is still that book's", dated.map((b) => [b.price, b.value]), [[20, 600], [50, 1500], [1, 300]]);
  eq("a date written the other way round is stepped over too", readCopiedList("1539-0849643 2026-11-20 $20 $600").length, 1);
  eq("the total line at the foot is not a book", dated.some((b) => b.value === 2400), false);
  eq("the books are filed on the day asked for, not the list's own",
     planPaste(screen2, [], {}, D).ready.map((b) => b.dateReceived), [D, D, D]);
  eq("something else between them is not a book", readCopiedList("1539-0849643 sold out $20 $600").length, 0);

  const plan = planPaste(inspector, [], {}, D);
  eq("each becomes a book for the safe", plan.ready.map((b) => b.status), ["safe", "safe", "safe", "safe"]);
  eq("filed under its pack number, as a scanned book is", plan.ready[0]?.bookNumber, "0849643");
  eq("the ticket count is the value over the price", plan.ready.map((b) => b.ticketCount), [30, 30, 100, 300]);
  eq("so the value on file is the value on the old screen",
     plan.ready.reduce((s, b) => s + b.price * b.ticketCount, 0), 600 + 1500 + 300 + 300);
  eq("received on the day given", plan.ready.every((b) => b.dateReceived === D), true);
  eq("none is activated or read", plan.ready.every((b) => b.dateActivated === null && b.endReading === null && b.slot === null), true);
  eq("with no day, nothing is ready", planPaste(copied, [], {}, "").ready.length, 0);

  // Pasting the same list twice must not double the safe.
  const again = planPaste(copied, plan.ready.map((b) => ({ bookNumber: b.bookNumber, gameNumber: b.gameNumber })), {}, D);
  eq("a book already on file is left as it is", [again.ready.length, again.skipped.length], [0, 4]);
  eq("and says so", /already on file/.test(again.skipped[0]?.reason ?? ""), true);

  // Packs are numbered per game.
  const clash = planPaste("1601-0849643\n $10 $600", [{ bookNumber: "0849643", gameNumber: "1539" }], {}, D);
  eq("the same pack under another game is another book", clash.ready.map((b) => b.bookNumber), ["1601-0849643"]);
  eq("its barcode still carries the bare pack", clash.ready[0] ? packNumberOf(clash.ready[0]) : "", "0849643");
  eq("and a second paste of it is still recognised",
     planPaste("1601-0849643\n $10 $600", [{ bookNumber: "0849643", gameNumber: "1539" }, { bookNumber: "1601-0849643", gameNumber: "1601" }], {}, D).ready.length, 0);

  // The catalog decides a game's price; a list does not get to redefine it.
  const wrong = planPaste(copied, [], { "1539": 10 }, D);
  eq("a price that disagrees with the catalog is refused", wrong.ready.some((b) => b.gameNumber === "1539"), false);
  eq("the rest still go in", wrong.ready.length, 3);
  eq("a value that is not a whole number of tickets is refused",
     planPaste("1539-0849643\n $20 $610", [], {}, D).skipped.length, 1);

  // A real file still goes the way it always did.
  const file = planPaste("Book #,Game #,Price,Tickets\n0849643,1539,20,30", [], {}, D);
  eq("a file with a header row is read as a file", [file.headers.length, file.ready.length], [4, 1]);

  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const src = (f: string) => strip(readFileSync(join(findRoot(), f), "utf8"));
  const route = src("app/api/lottery/import/route.ts");
  const safePanel = src("components/lottery/DailyPanels.tsx");
  const screen = src("components/lottery/ImportList.tsx");

  eq("bringing a safe in is the owner's", /await requireOwner\(request\)/.test(route) && !/requireSession/.test(route), true);
  eq("checking the list writes nothing",
     route.indexOf("if (!commit)") > -1 && route.indexOf("if (!commit)") < route.indexOf("prisma.$transaction("), true);
  eq("only this store's books and games", (route.match(/where: \{ storeId[,} ]/g) ?? []).length >= 4, true);
  eq("every book goes in for this store, in the safe", /data: books\.map\(\(b\) => \(\{ \.\.\.b, storeId, status: "SAFE"/.test(route), true);
  eq("all of them or none", /prisma\.\$transaction\(\[\s*prisma\.book\.createMany/.test(route), true);
  eq("a game on file is not rewritten", /gameByNumber\.has\(b\.gameNumber\)/.test(route) && !/game\.(update|upsert)/.test(route), true);
  eq("a day that has not happened is refused", /isTooFarAhead\(date\)/.test(route), true);
  eq("the button is the owner's too", /role === "OWNER" && \(\s*<button[\s\S]{0,200}setPasting\(true\)/.test(safePanel), true);
  eq("the count and the total are read before anything is added",
     /Add \$\{plan\.ready\.length\}[\s\S]{0,80}to the Safe — \$\{lottoMoney\(plan\.total\)\}/.test(screen), true);
  eq("a changed list has to be checked again",
     /setText\(e\.target\.value\);\s*setPlan\(null\);/.test(screen) && /setDate\(e\.target\.value\);\s*setPlan\(null\);/.test(screen), true);
}

/* ---------------------------------------------------------
   Scanning invoices.

   A photograph becomes a purchase, stock and a cost, with nobody typing
   the figures. So the checks are about the ways that goes wrong quietly:
   a line skipped, a case taken for a can, an old invoice moving today's
   cost, and the same paper paid for twice.
--------------------------------------------------------- */
section("Scanning invoices");

{
  const ourDepartments = ["Taxable Sales", "Non-Tax Sales", "Fountain/Coffee", "Tobacco", "Beer", "Deli", "Soda", "Sandwich", "Vape", "Incense", "Store Supply"]
    .map((name) => ({ id: name, name }));
  const goesTo = (name: string, over: { section?: string; pack?: string } = {}, vendor = "") => departmentFor({ name, ...over }, vendor, ourDepartments);
  eq("each thing goes to its own department",
     [goesTo("COCA COLA 12OZ"), goesTo("BUD LIGHT 18/12 CAN"), goesTo("MARLBORO GOLD KING", { pack: "CTN" }), goesTo("DORITOS NACHO"), goesTo("SNICKERS KING"), goesTo("MONSTER ENERGY 16OZ")],
     ["Soda", "Beer", "Tobacco", "Non-Tax Sales", "Taxable Sales", "Soda"]);
  eq("root beer is a soda", goesTo("A&W ROOT BEER 20OZ"), "Soda");
  eq("candy goes to Candy in a store that has one", departmentFor({ name: "SNICKERS KING" }, "", [...ourDepartments, { id: "Candy", name: "Candy" }]), "Candy");
  eq("and something unknown is left for a person, not guessed", goesTo("ZXQV 44"), null);
  /* Kratom on a delivery. It is neither tobacco nor vape, so a store with
     no Kratom department gets it under its general taxable goods. */
  const withKratom = [...ourDepartments, { id: "Kratom", name: "Kratom" }];
  eq("kratom goes to Kratom in a store that has one",
     ["OPMS KRATOM GOLD 2CT", "MIT 45 GOLD LIQUID 15ML", "O.P.M.S. SILVER MAENG DA", "7-OH TABLETS 3CT"].map((name) => departmentFor({ name }, "", withKratom)),
     ["Kratom", "Kratom", "Kratom", "Kratom"]);
  eq("even under a tobacco heading on the invoice", departmentFor({ name: "KRATOM CAPSULES 30CT", section: "tobacco" }, "", withKratom), "Kratom");
  eq("and to taxable goods, never to Tobacco or Vape, in a store that has none", goesTo("OPMS KRATOM GOLD 2CT"), "Taxable Sales");
  eq("what was tobacco or vape before is still tobacco or vape",
     [departmentFor({ name: "MARLBORO GOLD KING", pack: "CTN" }, "", withKratom), departmentFor({ name: "GEEK BAR PULSE" }, "", withKratom), departmentFor({ name: "GRIZZLY WINTERGREEN" }, "", withKratom)],
     ["Tobacco", "Vape", "Tobacco"]);

  const coke = "049000028904";
  const item = (over: Partial<KnownItem> = {}): KnownItem => ({
    itemId: "i", description: "Coca Cola 12oz", departmentId: "Soda", unitsPerCase: 12, unitCost: 0.5, retailPrice: 1, forSale: true,
    deliveries: [{ date: "2026-11-01", vendor: "Bottler", unitCost: 0.5 }], ...over,
  });
  const cased = (caseCost: number) => ({ caseCost, unitsPerCase: 12 });
  const rise = costMove(cased(8), item(), "2026-12-01");
  eq("a case that went from $6 to $8 is noticed", [rise?.oldCase, rise?.newCase, rise?.percent], [6, 8, 33.3]);
  eq("and one that did not move is not", costMove(cased(6), item(), "2026-12-01"), null);
  /* 24 at $21.50 is $0.895833 each. Typed into the price book as $0.90 it
     is ten cents a case away from itself, which would read as a price cut. */
  eq("a cost typed to the cent is not a price change",
     costMove({ caseCost: 21.5, unitsPerCase: 24 }, item({ unitCost: 0.9, deliveries: [] }), "2026-12-01"), null);
  eq("an invoice found late is not today's price", costMove(cased(4), item({ deliveries: [{ date: "2026-12-05", vendor: "", unitCost: 0.5 }] }), "2026-11-01"), null);
  eq("a cost is kept finer than a cent", costEach({ caseCost: 21.5, unitsPerCase: 24 }), 0.8958);

  eq("a file that counts in singles does not forget the case size",
     [learnedCase(12, 1), learnedCase(12, 24), learnedCase(null, 12), learnedCase(12, 12)], [null, 24, 12, null]);
  eq("and recording an invoice goes by that", /const size = learnedCase\(/.test(readFileSync(join(findRoot(), "lib/invoices/server.ts"), "utf8")), true);

  const spent = departmentCosts(
    [{ departmentId: "Soda", cases: 2, caseCost: 6 }, { departmentId: "Soda", cases: 1, caseCost: 3 }, { departmentId: null, cases: 1, caseCost: 5 }],
    (id) => (id === "Soda" ? 0.25 : 0));
  eq("cost by department, and what it sells for", spent, [{ departmentId: "Soda", cost: 15, retail: 20 }, { departmentId: null, cost: 5, retail: 0 }]);

  /* The list of price updates. */
  const row = (over: Partial<ChangeRow>): ChangeRow => ({
    itemId: "i", oldCost: 0.5, newCost: 0.75, newPrice: 1, reason: "vendor_invoice:b", effectiveOn: "2026-12-01",
    item: { upc: coke, description: "Coca Cola 12oz", unitCost: 0.75, retailPrice: 1, packSize: 12, department: { name: "Soda", margin: 0.25 } }, ...over,
  });
  eq("a cost that moved waits for an answer", openPriceUpdates([row({})]).map((u) => [u.oldCost, u.newCost, u.percent]), [[0.5, 0.75, 50]]);
  eq("two rises are one, from the price last agreed",
     openPriceUpdates([row({ oldCost: 0.6 }), row({ newCost: 0.6, reason: "vendor_invoice:a" }), row({ reason: "price_kept", oldCost: 0.4, newCost: 0.5 })]).map((u) => u.oldCost), [0.5]);
  eq("keeping the price is an answer", openPriceUpdates([row({ reason: "price_kept", oldCost: 0.75 }), row({})]), []);
  eq("and so is changing it in the items list", openPriceUpdates([row({ item: { ...row({}).item, retailPrice: 1.25 } })]), []);

  /* What stands between a reading and the books. */
  const scanned = (upc: string, over: Partial<ScannedItem> = {}): ScannedItem => ({
    upc, itemNumber: "", name: `Item ${upc}`, section: "", pack: "", unitsPerCase: 12, qty: 1, unitCost: 10, lineTotal: 10, status: "ok", issues: [], unread: false, ...over,
  });
  const page = (over: Partial<ScannedPage> = {}): ScannedPage => ({
    vendor: "Bottler", invoiceNumber: "7", invoiceDate: "2026-12-01", dueDate: "", pageNumber: null, printedTotal: 30, printedCases: null, hardToRead: false,
    items: [scanned("1"), scanned("2"), scanned("3")], notDelivered: [], rawText: "", photos: [], ...over,
  });
  const about: DraftContext = { known: {}, vendors: [], departments: ourDepartments, today: "2026-12-25" };
  const read = (...pages: ScannedPage[]) => pages.reduce<Draft[]>((d, p) => addPage(d, p, "photo.jpg", about), []);
  const [whole] = read(page());
  eq("an invoice that adds up can be recorded", [blocker(whole), doubts(whole), proof(whole) !== null], [null, [], true]);
  const [short] = read(page({ printedTotal: 40 }));
  eq("a printed total the lines do not reach stops it", [doubts(short).length, blocker(short) !== null, proof(short)], [1, true, null]);
  eq("until somebody has compared it with the paper", blocker({ ...short, accepted: doubts(short).join() }), null);
  eq("and agreeing once does not cover what changes after", blocker({ ...short, accepted: doubts(short).join(), lines: short.lines.slice(1) }) !== null, true);
  eq("a line the reader was unsure of stops it", blocker(read(page({ items: [scanned("1", { status: "check", issues: ["?"] }), scanned("2"), scanned("3")] }))[0]) !== null, true);
  eq("a case with no size stops it, or a case is stocked as a can", blocker(read(page({ items: [scanned("1", { unitsPerCase: null }), scanned("2"), scanned("3")] }))[0]) !== null, true);
  eq("a page that was never photographed is named", doubts(read(page({ pageNumber: 1 }), page({ pageNumber: 3, items: [scanned("8"), scanned("9"), scanned("7")], printedTotal: null }))[0]).some((w) => /Page 2/.test(w)), true);
  const twice = read(page(), page());
  eq("the same page twice is held back, not added up twice", [twice.length, twice[0].lines.length, twice[0].repeats.length], [1, 3, 1]);
  const joined = read(page({ pageNumber: 1, printedTotal: null }), page({ pageNumber: 2, printedTotal: 60, items: [scanned("4"), scanned("5"), scanned("6")] }));
  eq("two pages of one invoice are one invoice", [joined.length, joined[0].lines.length, blocker(joined[0])], [1, 6, null]);
  const doubtful = { ...whole.lines[0], upc: coke, status: "check" as const, caseCost: 8, unitsPerCase: 12 };
  eq("a line in doubt raises no price alarm", [moveOn(doubtful, { [coke]: item() }, "2026-12-01"), moveOn({ ...doubtful, status: "ok" }, { [coke]: item() }, "2026-12-01")?.newCase], [null, 8]);

  const [bare] = read(page({ printedTotal: null }));
  eq("with nothing printed to add up to, somebody has to count the lines", [doubts(bare).length, blocker(bare) !== null, blocker({ ...bare, accepted: doubts(bare).join() })], [1, true, null]);
  eq("a page the paper says exists is asked for", doubts(read(page({ pageNumber: 1, pageOf: 3 }))[0]).some((w) => /Page 2, 3/.test(w)), true);
  const plain = (...names: string[]) => names.map((name) => scanned("", { name }));
  eq("things with no barcode at one price are not the same thing", read(page({ items: plain("Tape", "Bags", "Cups") }), page({ items: plain("Lids", "Forks", "Soap"), printedTotal: 60 }))[0].repeats.length, 0);

  /* Reading a page. Each of these went wrong on a real invoice. A line is
     its words, each with where it ends across the page. */
  const print = (y: number, text: string): ReadLine => ({
    y, h: 30, words: text.split(" ").map((w) => { const [t, x] = w.split("@"); return { text: t, conf: 90, x0: Number(x) - t.length * 16, x1: Number(x), y0: y - 15, y1: y + 15 }; }),
  });
  type Paper = [number, string][];
  const seen = (...readings: Paper[]) => buildResult(assemble(readings.map((r) => r.map(([y, t]) => print(y, t))), 30), [""]);
  const brief = (items: ScannedItem[]) => items.map((i) => [i.upc, i.qty, i.unitCost, i.status]);
  const swap = (rows: Paper, y: number, from: string, to: string): Paper => rows.map(([at, t]) => [at, at === y ? t.replace(from, to) : t]);

  /* A supplier nobody has seen: case size, code, retail and margin all look
     like quantities and prices. Only the arithmetic says which is which. */
  const psm: Paper = [
    [100, "1@100 Case@250 12@350 Ghost@500 Raspberry@700 810169603314@1200 2.99@1350 30.35@1500 23.00@1650 23.00@1850"],
    [150, "2@100 Case@250 24@350 Monster@500 Java@700 070847831068@1200 2.99@1350 6.62@1500 32.99@1650 65.98@1850"],
    [200, "4@100 Piece@250 4@350 Body@500 Spray@700 719410744120@1200 6.99@1350 49.93@1500 3.50@1650 14.00@1850"],
    [250, "1@100 Box@250 12@350 Hour@500 Licorice@700 719410737122@1200 29.99@1350 93.47@1500 22.50@1650 22.50@1850"],
  ];
  eq("a supplier's columns are found by what multiplies out", brief(seen(psm, psm).items),
     [["810169603314", 1, 23, "ok"], ["070847831068", 2, 32.99, "ok"], ["719410744120", 4, 3.5, "ok"], ["719410737122", 1, 22.5, "ok"]]);

  /* Red Bull prints the code under the item, beside its bars. It was paired
     with the item after, and items went missing. */
  const bull: Paper = [
    [100, "RB1718@200 2@300 48@400 RED@500 BULL@600 42.00@900 0.00@1000 5.75@1100 0.00@1200 72.50@1400"], [145, "611269991000@800 30.00@1300"],
    [200, "RB36463@200 1@300 12@400 RED@500 LARGE@620 43.23@900 0.00@1000 1.00@1100 0.00@1200 42.23@1400"], [245, "611269133448@800"],
    [300, "RB203753@200 1@300 24@400 YELLOW@560 54.70@900 0.00@1000 5.75@1100 0.00@1200 48.95@1400"], [345, "611269113570@800 0.00@1300"],
    [400, "RB242816@200 2@300 48@400 WINTER@560 54.70@900 0.00@1000 5.75@1100 0.00@1200 97.90@1400"], [445, "611269001846@800"],
  ];
  eq("a code under its item belongs to that item, and a discount comes off", brief(seen(bull, bull).items),
     [["611269991000", 2, 36.25, "ok"], ["611269133448", 1, 42.23, "ok"], ["611269113570", 1, 48.95, "ok"], ["611269001846", 2, 48.95, "ok"]]);

  const long = swap(psm, 100, "810169603314", "10853195000464");
  eq("a fourteen digit code is not cut to twelve that happen to pass", seen(long, long).items[0].upc, "10853195000464");
  const stuck = swap(psm, 150, "2@100 Case@250 24@350 Monster@500 Java@700 070847831068@1200", "Monster@500 Java@700 2070847831068@1200");
  eq("a quantity printed against the code is not one of its digits", seen(stuck, stuck).items[1].upc, "070847831068");
  eq("figures read in different tries still prove a line", brief(seen(swap(psm, 150, "65.98", "~~"), swap(psm, 150, "32.99", "~~")).items)[1], ["070847831068", 2, 32.99, "ok"]);
  const lost = swap(swap(psm, 150, "2@100", "~@100"), 150, "65.98", "~~");
  eq("a quantity nobody could read is not taken for one", seen(lost, lost).items[1].status, "check");
  const smudge = swap(psm, 200, psm[2][1], "#@100 6.99@1300 49.93@1450");
  eq("a line that would not read is owned up to", [seen(smudge, smudge).items.length, seen(smudge, smudge).items[2].status], [4, "check"]);
  const nil = swap(swap(psm, 200, "4@100", "0@100"), 200, "14.00", "0.00");
  eq("a delivery one reading saw is not filed as nothing", [seen(nil, nil, nil, psm).notDelivered.length, seen(nil, nil).notDelivered.length], [0, 1]);

  /* A soda receipt prints the code over the figures. Short names ("RC") made
     each code look like the last line of the item above. */
  const soda: Paper = [
    [100, "20z24@100 RC@250 078000041408/10001111@900"], [130, "54.00@120 1@400 24@550 21.50@750 0.00@950 21.50@1300"],
    [160, "20z24@100 SK@250 078000113402/10001130@900"], [190, "54.00@120 2@400 48@550 21.50@750 0.00@950 43.00@1300"],
    [220, "20z24@100 AW@250 078000054408/10001109@900"], [250, "54.00@120 1@400 24@550 21.50@750 0.00@950 21.50@1300"],
    [280, "16z24@100 VN@250 078000023749/10146508@900"], [310, "36.00@120 6@400 144@550 14.50@750 0.00@950 87.00@1300"],
  ];
  eq("a code over its item belongs to that item, name and all", [brief(seen(soda, soda).items), seen(soda, soda).items.every((i) => i.name)],
    [[["078000041408", 1, 21.5, "ok"], ["078000113402", 2, 21.5, "ok"], ["078000054408", 1, 21.5, "ok"], ["078000023749", 6, 14.5, "ok"]], true]);

  /* A photo that lost its last column shows the cost twice, and "1 x 2.68 =
     2.68" is true of every row of it. Three had come. The page's own total
     is what can prove the ones. */
  const ones: Paper = psm.map(([y, l]) => [y, l.replace(/^\d+@100/, "1@100").replace(/([\d.]+)@1650 [\d.]+@1850$/, "$1@1650 $1@1850")]);
  const allOnes = (heading: string) => buildResult(assemble([ones, ones].map((r) => r.map(([y, l]) => print(y, l))), 30), [heading]).items.filter((i) => i.status === "ok").length;
  eq("a cost printed twice does not prove that one came, a total does", [allOnes(""), allOnes("INVOICE TOTAL 81.99")], [0, 4]);

  /* 312546627529 was read twice with a digit too many, which happens to pass
     its check digit. */
  const long13 = swap(psm, 150, "070847831068", "3125846627529"), short12 = swap(psm, 150, "070847831068", "312586627529");
  eq("a digit too many is not agreed with by a code without it", seen(long13, long13, short12).items[1].status, "check");
  /* "Beverages 8" under eight cases is their subtotal and not another item. */
  const group: Paper = [...psm, [300, "Cat0019@300 Beverages@500 8@600 125.48@1850"]];
  eq("a group's subtotal is not an item", seen(group, group).items.length, 4);
  /* "PKG 5 60 110.00", its label misread, on a receipt whose earlier
     subtotals were known for what they were. */
  const pkg: Paper = [...soda, [340, "YRG@200 7@400 168@550 108.50@1300"]], tail: Paper = [...soda, [340, "YRG@200 7@400 168@550 109.50@1300"]];
  eq("a subtotal is known by its sum, and a line that is not one is kept", [pkg, tail].map((p) => seen(p, p).items.filter((i) => !i.upc).length), [0, 1]);

  /* $2,592.86 was on all four readings of a heading, each beside a different
     misreading, and $2.92 was taken. The number was read once, wrongly. */
  const headed = (...h: string[]) => { const r = buildResult(assemble([psm, psm].map((p) => p.map(([y, l]) => print(y, l))), 30), h); return [r.printedTotal, r.invoiceNumber, r.numberUnsure]; };
  eq("the heading is what most readings of it say, and is doubted when they do not agree", [
    headed("INVOICE NO: 806964\nTOTAL DUE 82.86\nTOTAL DUE 2592.86", "TOTAL DUE 2582.86\nTOTAL DUE 2592.86", "TOTAL DUE 2.92\nTOTAL DUE 2592.86"),
    headed("INVOICE NO: 806966\nTOTAL DUE 125.48", "INVOICE NO: 806966\nTOTAL DUE 125.48", "TOTAL DUE 125.48"),
  ], [[2592.86, "806964", true], [125.48, "806966", false]]);
  const [vague] = read(page({ invoiceNumber: "806964", numberUnsure: true }));
  eq("a number read two ways is asked about, until it is changed", [vague, { ...vague, number: "806966" }].map((d) => doubts(d).some((w) => /invoice number/.test(w))), [true, false]);

  /* iPhone photos were refused by every browser but Safari, and a HEIC sent as
     "photo.jpeg" was too, wherever it was opened. */
  const starts = (hex: string, text = "") => pictureKind(new Uint8Array([...(hex.match(/../g) ?? []).map((h) => parseInt(h, 16)), ...[...text].map((c) => c.charCodeAt(0))]));
  eq("a picture is known by what is in it", [
    starts("ffd8ffe1"), starts("89504e470d0a1a0a"), starts("00000024", "ftypheic\0\0\0\0mif1heic"), starts("00000018", "ftypmif1\0\0\0\0mif1heic"), starts("0000001c", "ftypavif\0\0\0\0mif1avif"),
    starts("49492a0008000000"), starts("4d4d002a00000008"), starts("", "RIFF\0\0\0\0WEBP"), starts("", "GIF89a"), starts("424d8a7bf9010000000036"), starts("", "%PDF-1.7"),
  ], ["jpeg", "png", "heif", "heif", "avif", "tiff", "tiff", "webp", "gif", "bmp", "pdf"]);
  eq("and a file of text, or a video, is not one", [starts("", "upc,description,qty"), starts("", "BM Wholesale,Invoice 12"), starts("", "{\"lines\":[]}"), starts("00000018", "ftypmp42\0\0\0\0isommp42"), starts("")], [null, null, null, null, null]);

  /* The reader stands alone: no service to be switched on, billed or down. */
  const reader = readFileSync(join(findRoot(), "lib/invoices/scan/reader.js"), "utf8");
  eq("the reader calls nobody", /https?:\/\/|\/api\//.test(reader), false);
  const engine = ["tesseract.min.js", "worker.min.js", "tesseract-core-lstm.js", "tesseract-core-lstm.wasm", "tesseract-core-simd-lstm.js", "tesseract-core-simd-lstm.wasm", "eng.traineddata.gz", "pdf.min.js", "pdf.worker.min.js", "picture-worker.js", "libheif.js", "libheif.wasm", "UTIF.js", "pako_inflate.min.js"];
  eq("and everything it loads ships with the app", engine.filter((f) => !existsSync(join(findRoot(), "public/invoice-reader", f))), []);
  /* While one store tries this screen, the others keep the old one, and the
     old one still has its model reader and the package it needs. So for now
     the promise is kept where it can be: nothing the scanning screen is
     built from may reach that reader or any such package. When the trial
     ends and the old screen goes, this becomes "no such package at all". */
  const scanningFiles = [
    "components/modules/invoices/InvoiceModule.tsx", "components/modules/invoices/ScanInvoices.tsx", "components/modules/invoices/DraftInvoice.tsx",
    "components/modules/invoices/PriceUpdates.tsx", "components/modules/invoices/PriceBox.tsx", "lib/invoices/draft.ts", "lib/invoices/receiving.ts", "lib/invoices/server.ts",
    "lib/invoices/scan/departments.ts", "lib/invoices/scan/reader.js", "app/api/invoices/route.ts", "app/api/invoices/match/route.ts",
    "app/api/invoices/prices/route.ts", "app/api/invoices/received/route.ts",
  ];
  eq("nothing the scanning screen is built from reaches an AI service",
     scanningFiles.filter((f) => /anthropic|openai|generative-ai|insights\/read/.test(readFileSync(join(findRoot(), f), "utf8"))), []);

  /* The trial. One deployment serves every store, so which store sees the
     new screen is asked on the screen, by name. */
  /* The owner asked for it in every store. */
  eq("every store has the scanning screen, however it is named and even with no name",
     [EVERY_STORE, ...["Star Food Mart", "Punxstore", "One Stop", "Altoona 7th Street", "Sandbox", "", null, undefined].map((n) => invoiceScanningOn(n))],
     [true, true, true, true, true, true, true, true, true]);
  /* The way back, kept until the new screen has settled: one line, and
     every store but the first is on the screen it knew. */
  eq("switched back, the store that tried it is still found however its name is typed",
     ["Star Food Mart", "Starfoodmart", "STAR FOOD MART #2", " star-food mart "].map((n) => invoiceScanningOn(n, false)), [true, true, true, true]);
  eq("and no other store is, nor one with no name",
     ["Punxstore", "One Stop", "Altoona 7th Street", "Sandbox", "Food Mart", "North Star Food Mart", "", null, undefined].map((n) => invoiceScanningOn(n, false)),
     [false, false, false, false, false, false, false, false, false]);
  const shell = readFileSync(join(findRoot(), "components/lottery/AppShell.tsx"), "utf8");
  const picked = shell.slice(shell.indexOf('case "invoices":'), shell.indexOf('case "bank":'));
  eq("the screen still asks which Invoices a store gets, so the way back works",
     [/const scanning = invoiceScanningOn\(initialData\.storeName\);/.test(shell),
      /return scanning\s*\? <ScanningInvoices [^>]*\/>\s*: <InvoiceModule onToast=\{showToast\} \/>;/.test(picked),
      /import \{ JobberModule, InvoiceModule \} from "\.\.\/modules\/JobberModule";/.test(shell),
      /import \{ InvoiceModule as ScanningInvoices \} from "\.\.\/modules\/invoices\/InvoiceModule";/.test(shell)],
     [true, true, true, true]);
  const asked = shell.slice(shell.indexOf("const refreshInbox"), shell.indexOf("useEffect(", shell.indexOf("const refreshInbox")));
  eq("and is not asked about price updates it has no screen for",
     [asked.indexOf("if (!scanning ||") > 0 && asked.indexOf("if (!scanning ||") < asked.indexOf('fetch("/api/invoices/prices")'), (shell.match(/\/api\/invoices\/prices/g) ?? []).length],
     [true, 1]);
  /* The old screen is kept by not touching it. If these go, a store that is
     not in the trial opens Invoices and finds half of it missing. */
  eq("the old screen and what it reads with are still there",
     ["lib/insights/read.ts", "app/api/invoices/ingest/route.ts"].filter((f) => !existsSync(join(findRoot(), f)))
       .concat(/export function InvoiceModule\(/.test(readFileSync(join(findRoot(), "components/modules/JobberModule.tsx"), "utf8")) ? [] : ["InvoiceModule"]),
     []);
  const guard = readFileSync(join(findRoot(), "proxy.ts"), "utf8");
  eq("only the reader's own files may start compiled code",
     [/\$\{isReader \? " 'wasm-unsafe-eval'" : ""\}/.test(guard), (guard.match(/'wasm-unsafe-eval'/g) ?? []).length, /isReader = request\.nextUrl\.pathname\.startsWith\("\/invoice-reader\/"\)/.test(guard)],
     [true, 1, true]);

  /* A PDF comes from outside the store. This version of the PDF engine can
     be made to run code a file carries unless it is told not to build any. */
  eq("a PDF is opened without letting it run anything of its own",
     [(reader.match(/getDocument\(/g) ?? []).length, /getDocument\(\{[^}]*isEvalSupported: false/.test(reader), /isEvalSupported: true/.test(reader)],
     [1, true, false]);

  /* Ids that arrive in a request. Each of these was found by taking the
     store out of the lookup and seeing that nothing failed: a price set on
     another store's item left a row in this store pointing at it, and an
     invoice id that another store holds answered with that store's total. */
  const pricing = readFileSync(join(findRoot(), "app/api/invoices/prices/route.ts"), "utf8");
  const priced = pricing.slice(pricing.indexOf("export async function POST"));
  eq("a price is only ever set on an item of the signed-in store",
     [/prisma\.item\.findFirst\(\{ where: \{ id: itemId, storeId: session\.storeId \}/.test(priced),
      (priced.match(/prisma\.item\.find/g) ?? []).length,
      priced.indexOf("prisma.item.findFirst") < priced.indexOf("prisma.$transaction"),
      /prisma\.item\.updateMany\(\{ where: \{ id: item\.id, storeId: session\.storeId \}/.test(priced)],
     [true, 1, true, true]);
  const taking = readFileSync(join(findRoot(), "app/api/invoices/route.ts"), "utf8");
  const held = taking.slice(taking.indexOf("const held ="), taking.indexOf("await recordInvoice("));
  eq("an invoice id another store holds is not found, and says nothing about theirs",
     [/if \(held\.storeId !== session\.storeId\) return NextResponse\.json\(\{ error: "Not found" \}, \{ status: 404 \}\);/.test(held),
      held.indexOf("held.storeId !== session.storeId") > 0 && held.indexOf("held.storeId !== session.storeId") < held.indexOf("held.total"),
      (held.match(/held\.total/g) ?? []).length],
     [true, true, 1]);

  /* Recording. */
  const recording = readFileSync(join(findRoot(), "lib/invoices/server.ts"), "utf8");
  const write = recording.slice(recording.indexOf("prisma.$transaction([", recording.indexOf("export async function recordInvoice")));
  eq("the invoice, its purchase and its costs are written together or not at all",
     ["vendorInvoice.create", "purchase.create", "purchaseLine.createMany", "priceChange.createMany"].filter((w) => !write.slice(0, write.indexOf("]);")).includes(w)), []);
  eq("a purchase carries its invoice's id, so deleting one takes the other",
     /prisma\.purchase\.create\(\{\s*data: \{ id: inv\.id/.test(recording) && /prisma\.purchase\.deleteMany\(\{ where: \{ id, storeId \} \}\)/.test(recording), true);
  eq("an invoice already keyed by hand under Daily is not paid for twice", /prisma\.purchase\.findFirst\(\{ where: same/.test(recording), true);
  eq("a department from another store is refused", /l\.departmentId && !deptById\.has\(l\.departmentId\)/.test(recording), true);
}

function finish() {
console.log(
  failures === 0
    ? `\n\x1b[32m${checks} checks passed.\x1b[0m\n`
    : `\n\x1b[31m${failures} of ${checks} checks FAILED.\x1b[0m\n`
);
process.exit(failures === 0 ? 0 : 1);
}

autosaveChecks().then(finish, (e) => {
  console.error(e);
  process.exit(1);
});

/* ---------------------------------------------------------
   The register.

   Sales rung in the app itself. Until now every figure here was typed off
   somebody else's report; this is the app taking money, so the arithmetic
   is held to a register's standard: whole cents, tax rounded once per
   class, and nothing the browser says about a total is believed.
--------------------------------------------------------- */
section("The register");

{
  const L = (over: Partial<CartLine> = {}): CartLine => ({
    key: "k", description: "x", departmentId: "d", itemId: null, upc: "", qty: 1, unitCents: 100,
    taxClass: "STANDARD", negative: false, restricted: false, ...over,
  });
  const PA = { standard: 6, food: 0 };

  /* Whole cents. 0.1 + 0.2 is 0.30000000000000004 as dollars, and on a
     register that becomes a penny on a receipt somebody is holding. */
  eq("19.99 is 1999 cents, not 1998", toCents(19.99), 1999);
  eq("and comes back as 19.99", toDollars(1999), 19.99);
  eq("three at $0.10 is thirty cents exactly", lineCents(L({ qty: 3, unitCents: 10 })), 30);
  eq("a weighed item rounds to the cent once", lineCents(L({ qty: 0.333, unitCents: 599 })), 199);
  eq("a paidout comes off the sale", lineCents(L({ unitCents: 2000, negative: true })), -2000);

  const sale = [L({ unitCents: 925 }), L({ unitCents: 199, taxClass: "EXEMPT" }), L({ qty: 2, unitCents: 150 })];
  const t = cartTotals(sale, PA, false);
  eq("the subtotal is every line", t.subtotalCents, 925 + 199 + 300);
  eq("tax is charged on what is taxed and nothing else", t.taxCents, Math.round((1225 * 6) / 100));
  eq("and the total is the two together", t.totalCents, t.subtotalCents + t.taxCents);
  /* Rounded once per class, not per line. Ten lines at $0.99 and 6% are
     $0.59 of tax together; rounded line by line they are $0.60, and the
     drawer is a cent out against the register's own report every time. */
  const ten = Array.from({ length: 10 }, () => L({ unitCents: 99 }));
  eq("tax is rounded once for the sale, not once per line", cartTotals(ten, PA, false).taxCents, 59);
  eq("which is not what rounding each line gives", ten.reduce((s) => s + Math.round((99 * 6) / 100), 0), 60);
  eq("food is taxed at the food rate", cartTotals([L({ unitCents: 1000, taxClass: "FOOD" })], { standard: 7, food: 4 }, false).taxCents, 40);
  eq("fuel and exempt are never taxed", cartTotals([L({ taxClass: "FUEL" }), L({ taxClass: "EXEMPT" })], PA, false).taxCents, 0);
  /* A store whose shelf prices already include the tax: it is reported
     and NOT added to what the customer pays. */
  const inc = cartTotals([L({ unitCents: 1060 })], PA, true);
  eq("tax inside the price is backed out for the report", inc.taxCents, 60);
  eq("and not charged a second time", inc.totalCents, 1060);
  eq("a refund takes its tax back with it", cartTotals([L({ unitCents: 1000 }), L({ unitCents: 400, negative: true })], PA, false).taxCents, 36);
  eq("an empty sale comes to nothing", cartTotals([], PA, false), { subtotalCents: 0, taxCents: 0, totalCents: 0, discountCents: 0, dealCents: 0 });

  /* Paying. */
  eq("twenty for $12.40 is $7.60 change", changeCents(1240, [{ kind: "cash", cents: 2000 }]), 760);
  eq("exact money is no change", changeCents(1240, [{ kind: "cash", cents: 1240 }]), 0);
  eq("part paid still owes the rest", dueCents(1240, [{ kind: "card", cents: 1000 }]), 240);
  eq("overpaid owes nothing, not a negative", dueCents(1240, [{ kind: "cash", cents: 2000 }]), 0);
  eq("not enough is refused", tenderProblem(1240, [{ kind: "cash", cents: 1000 }]) !== null, true);
  eq("enough is fine", tenderProblem(1240, [{ kind: "cash", cents: 2000 }]), null);
  /* Only cash makes change. A card for more than the sale would be cash
     handed over the counter out of a card. */
  eq("a card for more than the sale is refused", tenderProblem(1240, [{ kind: "card", cents: 2000 }]) !== null, true);
  eq("and so is EBT or a check", [tenderProblem(500, [{ kind: "ebt", cents: 600 }]), tenderProblem(500, [{ kind: "check", cents: 600 }])].every((x) => x !== null), true);
  eq("a split is fine when the cash covers the rest", tenderProblem(1240, [{ kind: "card", cents: 1000 }, { kind: "cash", cents: 500 }]), null);
  eq("a tender of nothing is refused", tenderProblem(100, [{ kind: "cash", cents: 0 }]) !== null, true);
  /* What the drawer and the close-out count is what each tender PAID, not
     what was handed over: twenty for a $12.40 sale is $12.40 of cash. */
  eq("cash counts for what it paid, not what was handed over",
     settle(1240, [{ kind: "cash", cents: 2000 }]), [{ kind: "cash", amountCents: 1240, tenderedCents: 2000 }]);
  eq("on a split the card pays its face and the cash pays the rest",
     settle(1240, [{ kind: "cash", cents: 500 }, { kind: "card", cents: 1000 }]).map((x) => [x.kind, x.amountCents]),
     [["card", 1000], ["cash", 240]]);
  eq("what the tenders paid always adds up to the sale",
     settle(1240, [{ kind: "card", cents: 1000 }, { kind: "cash", cents: 2000 }]).reduce((s, x) => s + x.amountCents, 0), 1240);

  /* The buttons worth having: exact, then the next note up. */
  eq("$12.40 offers exact, $13, $15, $20, $50", quickCash(1240), [1240, 1300, 1500, 2000, 5000]);
  eq("an even $20 does not offer $20 three times", quickCash(2000), [2000, 5000, 10000]);
  eq("nothing owed offers nothing", quickCash(0), []);
  eq("never more than five", quickCash(1234).length <= 5, true);
  eq("and never less than is owed", quickCash(1234).every((c) => c >= 1234), true);

  /* The pad, the way a till takes a price: 1 2 5 is $1.25. */
  eq("1 2 5 is $1.25", [padCents("125"), fmt(padCents("125"))], [125, "$1.25"]);
  eq("nothing typed is nothing", padCents(""), 0);
  eq("a stray character is ignored", padCents("1a2"), 12);
  eq("it cannot be run up past a sane price", padCents("99999999999") <= 9_999_999, true);
  eq("money reads as money", [fmt(0), fmt(5), fmt(123456), fmt(-2000)], ["$0.00", "$0.05", "$1,234.56", "-$20.00"]);
  eq("old enough today is born on or before this day that many years ago",
     bornOnOrBefore(new Date(2026, 11, 25), 21), "Dec 25, 2005");

  /* The server half. */
  const srv = readFileSync(join(findRoot(), "lib/register/server.ts"), "utf8");
  const cart = readFileSync(join(findRoot(), "lib/register/cart.ts"), "utf8");
  /* The screen and the server price a sale with one piece of code, so the
     total a cashier reads out is the total that is stored. */
  eq("the cart arithmetic reaches no database, so the screen can use it", /from "@\/lib\/prisma"|node:/.test(cart), false);
  eq("the server prices the sale itself", /cartTotals\(lines, store\.rates, store\.inclusive\)/.test(srv), true);
  /* What a thing is taxed as, and which way it goes, are the store's
     settings. Taken from the browser they could be edited with the
     developer tools: ring tobacco as exempt, or a paidout as a sale. */
  /* Judged on the loop that reads what the browser sent, and nothing
     after it: once a line has been built from the store's own settings it
     is the server's, and reading ITS class is the point. */
  const reads = srv.slice(srv.indexOf("for (const [i, l] of rawLines.entries())"), srv.indexOf("if (lines.some((l) => l.restricted && !l.refund)"));
  eq("the loop over what the browser sent was found", reads.length > 400, true);
  eq("what a line is taxed as comes from the department, not the browser", /const lineClass = \(\(dept \? asTaxClass\(dept\.taxClass\)/.test(reads) && /taxClass: lineClass,/.test(reads) && !/l\.taxClass/.test(reads), true);
  eq("and so does which way it goes", /negative: Boolean\(dept\?\.negative\)/.test(reads) && !/l\.negative/.test(reads), true);
  eq("a total sent by the browser is never read", /body\??\.(total|subtotal|tax)\b/.test(srv), false);
  eq("a department from another store is not found", /if \(departmentId && !dept\) return refuse/.test(srv), true);
  eq("nor an item", /items\.length !== itemIds\.length/.test(srv), true);
  /* Named before it is sent, so a retry after a dropped connection is the
     same sale. Without this a bad wifi day rings every sale twice. */
  eq("the same sale sent twice is one sale", /const existing = await prisma\.registerSale\.findUnique\(\{ where: \{ id \}/.test(srv), true);
  eq("but somebody else's sale id is not 'already saved'", /existing\.storeId !== storeId\) return refuse\("Not found", 404\)/.test(srv), true);
  eq("receipt numbers are handed out one at a time per store", /FOR UPDATE[\s\S]{0,200}_max: \{ number: true \}/.test(srv), true);
  eq("tobacco, alcohol and lottery are refused without an ID check", /ageChecked !== true/.test(srv), true);
  eq("the age the till asks for is the standard list's, not a rule of its own", /export function minAgeFor\(name: string\): number \{\s*return catalogMinAge\(name\);\s*\}/.test(srv), true);

  /* Voids. Ring it, take the cash, void it: a register that lets whoever
     is on it un-ring a sale can be emptied honestly. */
  const voidRoute = readFileSync(join(findRoot(), "app/api/register/sales/[id]/void/route.ts"), "utf8");
  eq("a void is kept, never deleted", /status: "VOID"/.test(voidRoute) && !/registerSale\.delete/.test(voidRoute), true);
  eq("a clerk needs the manager PIN to void", /session\.role !== "OWNER"[\s\S]{0,200}checkManagerPin/.test(voidRoute), true);
  eq("and only this store's sale", /findFirst\(\{ where: \{ id, storeId: session\.storeId \}/.test(voidRoute), true);
  eq("a voided sale is in no money figure", /const done = sales\.filter\(\(s\) => s\.status === "DONE"\)/.test(srv), true);

  /* Who may do what. A path rule cannot tell a sale from a void, so the
     two things a clerk may not do alone are checked inside. */
  eq("a clerk may ring sales", canAccess("CLERK", "/api/register/sales", "POST"), true);
  eq("and look up a barcode", canAccess("CLERK", "/api/register/lookup", "GET"), true);
  const dayRoute = readFileSync(join(findRoot(), "app/api/register/day/route.ts"), "utf8");
  eq("but putting the day on the close-out is the owner's", /export async function POST[\s\S]{0,160}requireOwner\(request\)/.test(dayRoute), true);
  eq("a clerk still cannot read the price book or the close-out", [canAccess("CLERK", "/api/pricebook/search", "GET"), canAccess("CLERK", "/api/daysheet", "GET")], [false, false]);

  /* The close-out. Only ever when asked, and only what the register knows. */
  eq("the close-out is filled in when somebody presses the button, never on a read",
     /applyToCloseOut/.test(dayRoute) && !/export async function GET[\s\S]*applyToCloseOut[\s\S]*export async function POST/.test(dayRoute), true);
  eq("a paidout goes onto the sheet the way the sheet keeps it", /line\.department\?\.negative \? -d\.cents : d\.cents/.test(srv), true);
  eq("a tender with no line of its own is said, not dropped or invented", /skipped\.push\(label\)/.test(srv), true);
  eq("fuel and lottery are not touched", /fuel|lotteryOverride/i.test(srv.slice(srv.indexOf("export async function applyToCloseOut"))) , false);

  /* For now the register and Daily are kept apart, on the owner's word. One
     switch; the screen and the route both read it, because a page left open
     from before still has the button. */
  {
    const link = readFileSync(join(findRoot(), "lib/register/dailyLink.ts"), "utf8");
    const daily = readFileSync(join(findRoot(), "components/modules/DailyModule.tsx"), "utf8");
    eq("the register is switched off from filling Daily", REGISTER_FILLS_DAILY, false);
    eq("the switch reaches no database, so the Daily screen may import it", /^import /m.test(link), false);
    eq("Daily shows the register's strip only behind the switch",
       (daily.match(/<RegisterFigures\b/g) ?? []).length === 1 && /\{REGISTER_FILLS_DAILY && <RegisterFigures\b/.test(daily), true);
    const post = dayRoute.slice(dayRoute.indexOf("export async function POST"));
    const refuse = post.indexOf("if (!REGISTER_FILLS_DAILY) return NextResponse.json(");
    eq("and the route that fills the sheet refuses before it fills anything",
       refuse > 0 && refuse < post.indexOf("applyToCloseOut(") && /status: 409/.test(post.slice(refuse, refuse + 160)), true);
    eq("it still asks for the owner first, so a clerk learns nothing from the refusal", post.indexOf("requireOwner(request)") < refuse, true);
  }

  /* ---------------------------------------------------------
     The function bar: discounts, returns, the drawer, a shift.
  --------------------------------------------------------- */

  /* A discount comes off the line before the tax is worked out: the
     customer is taxed on what they paid. */
  const off = cartTotals([L({ unitCents: 1000, discountCents: 200 })], PA, false);
  eq("a discount comes off before the tax", [off.subtotalCents, off.taxCents, off.totalCents, off.discountCents], [800, 48, 848, 200]);
  eq("a discount can never be more than the line", lineDiscountCents(L({ unitCents: 500, discountCents: 9000 })), 500);
  eq("nor less than nothing", lineDiscountCents(L({ unitCents: 500, discountCents: -300 })), 0);
  /* A return is the line going the other way, at what was PAID for it —
     a thing bought at 20% off is not refunded at full price. */
  eq("a return gives back what was paid, discount and all", lineCents(L({ unitCents: 1000, discountCents: 200, refund: true })), -800);
  eq("and takes its tax back with it", cartTotals([L({ unitCents: 1000, refund: true })], PA, false), { subtotalCents: -1000, taxCents: -60, totalCents: -1060, discountCents: 0, dealCents: 0 });
  eq("an even exchange comes to nothing", cartTotals([L({ unitCents: 1000 }), L({ unitCents: 1000, refund: true })], PA, false).totalCents, 0);

  /* An amount off the whole sale is shared out so the shares add up to
     exactly the amount. Rounding each share on its own loses or invents a
     cent: three equal lines and $1.00 off is 33 + 33 + 33 = 99. */
  const three = [L({ key: "a", unitCents: 100 }), L({ key: "b", unitCents: 100 }), L({ key: "c", unitCents: 100 })];
  const shared = spreadDiscount(three, 100).map((l) => l.discountCents);
  eq("an amount off is shared out to the cent", shared.reduce((x, y) => (x ?? 0) + (y ?? 0), 0), 100);
  eq("the odd cent goes to one line, not to none", shared, [34, 33, 33]);
  const uneven = spreadDiscount([L({ key: "a", unitCents: 1999 }), L({ key: "b", unitCents: 349 }), L({ key: "c", unitCents: 75, qty: 3 })], 777);
  eq("and on lines of any size", uneven.reduce((x, l) => x + lineDiscountCents(l), 0), 777);
  eq("more off than the sale is worth takes the sale to nothing, not below", cartTotals(spreadDiscount(three, 99999), PA, false).totalCents, 0);
  /* A paidout and a return are money going out. Taking a discount off
     one would be paying the customer extra. */
  const mixed = spreadDiscount([L({ key: "a", unitCents: 1000 }), L({ key: "b", unitCents: 500, negative: true }), L({ key: "c", unitCents: 300, refund: true })], 100);
  eq("a paidout and a return get no discount", mixed.map((l) => l.discountCents ?? 0), [100, 0, 0]);
  eq("ten percent of $19.99 is $2.00", percentOff([L({ unitCents: 1999 })], 10)[0].discountCents, 200);

  /* What a cashier may not do alone. A return is cash out of the drawer
     for goods nobody may have brought back; a deep discount is the same
     thing done slowly. */
  eq("a return takes a manager", needsManager([L({ unitCents: 500, refund: true })]), "return");
  eq("an ordinary sale does not", needsManager([L({ unitCents: 500 })]), null);
  eq(`${CLERK_DISCOUNT_PCT}% off is the cashier's to give`, needsManager(percentOff([L({ unitCents: 1000 })], CLERK_DISCOUNT_PCT)), null);
  eq("a cent more than that takes a manager", needsManager([L({ unitCents: 1000, discountCents: 201 })]), "discount");
  eq("and it cannot be hidden by splitting it across lines",
     needsManager([L({ key: "a", unitCents: 1000, discountCents: 150 }), L({ key: "b", unitCents: 1000, discountCents: 300 })]), "discount");
  eq("the limit is a real one", CLERK_DISCOUNT_PCT > 0 && CLERK_DISCOUNT_PCT <= 25, true);

  /* The drawer at the end of a shift. */
  eq("the drawer should hold what it opened with, plus cash sales and pay ins, less pay outs and drops",
     expectedDrawerCents({ openingCents: 10000, cashSalesCents: 5000, payInCents: 2000, payOutCents: 1500, dropCents: 3000 }), 12500);
  eq("a drop is not a loss: it leaves the drawer and nothing else",
     expectedDrawerCents({ openingCents: 10000, cashSalesCents: 0, payInCents: 0, payOutCents: 0, dropCents: 4000 }), 6000);

  /* Reading a birth date: typed off the card, or out of the barcode on
     the back of a licence. */
  const born = (x: string) => { const d = parseBirthDate(x); return d ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : null; };
  eq("MMDDYYYY, the way it is printed", born("12251990"), [1990, 12, 25]);
  eq("with slashes", born("3/7/1988"), [1988, 3, 7]);
  eq("year first, the way some states encode it", born("19901225"), [1990, 12, 25]);
  eq("out of a licence barcode", born("@\nANSI 636000090002DL00410278\nDCSSAMPLE\nDBB06151985\nDBA06152030"), [1985, 6, 15]);
  eq("a thirteenth month is not a date", born("13251990"), null);
  eq("nor is the 30th of February", born("02301990"), null);
  eq("nor is nothing", [born(""), born("abc"), born("1225")], [null, null, null]);
  /* The day before a 21st birthday is 20. A register that rounds the
     year sells a day early. */
  eq("21 on the birthday", ageOn(new Date(2005, 11, 25), new Date(2026, 11, 25)), 21);
  eq("20 the day before", ageOn(new Date(2005, 11, 26), new Date(2026, 11, 25)), 20);

  /* The server half of all that. The screen asking for a PIN is a
     courtesy; these are the locks. */
  const saleFn = srv.slice(srv.indexOf("export async function saveSale"), srv.indexOf("export async function logEvent"));
  eq("saveSale was found", saleFn.length > 2000, true);
  eq("a discount from the browser is held to its line", /Math\.min\(Math\.max\(asked, 0\), grossCents\(\{ qty, unitCents \}\)\)/.test(saleFn), true);
  eq("the manager lock is decided from the lines the server built", /const gate = needsManager\(lines, store\.rates\)[;\s]/.test(saleFn), true);
  eq("an owner or the manager PIN, nothing else",
     /if \(gate\) \{\s*if \(who\.role === "OWNER"\) approvedBy = who\.cashier;\s*else \{\s*const pin = await checkManagerPin\(storeId, body\?\.pin\);\s*if \(!pin\.ok\) return/.test(saleFn), true);
  eq("and it is decided before anything is stored", saleFn.indexOf("needsManager(lines, store.rates)") > 0 && saleFn.indexOf("needsManager(lines, store.rates)") < saleFn.indexOf("tx.registerSale.create"), true);
  eq("who approved it is kept on the sale", /approvedBy,/.test(saleFn), true);
  eq("whether a line is a return is the only direction the browser may give", /refund: l\.refund === true/.test(saleFn), true);
  eq("taking tobacco back needs no ID; selling it does", /lines\.some\(\(l\) => l\.restricted && !l\.refund\) && body\?\.ageChecked !== true/.test(saleFn), true);
  /* A sale is filed against the drawer of whoever rang it. Taken from
     the browser, a cashier could file a return against somebody else's. */
  eq("the shift is looked up, never sent", /body\??\.shiftId/.test(srv), false);
  eq("and it is this cashier's own open shift", /findFirst\(\{ where: \{ storeId, userId, closedAt: null \}/.test(srv), true);

  eq("money out of the drawer says who it went to", /kind === "PAY_OUT" && !note\) return/.test(srv), true);
  eq("a drawer move is a real amount", /kind !== "NO_SALE" && \(!Number\.isFinite\(cents\) \|\| cents <= 0 \|\| cents > MAX_MOVE_CENTS\)/.test(srv), true);

  const holdFn = srv.slice(srv.indexOf("export async function takeHold"), srv.indexOf("The day, and a shift."));
  eq("a held sale is this store's", /registerHold\.findFirst\(\{ where: \{ id, storeId \} \}\)/.test(holdFn), true);
  eq("and is handed to one till only", /deleteMany\(\{ where: \{ id, storeId \} \}\);\s*if \(gone\.count === 0\) return null/.test(holdFn), true);

  const itemFn = srv.slice(srv.indexOf("export async function updateItem"), srv.indexOf("export type SaleResult"));
  eq("a price is changed on this store's item only", /item\.findFirst\(\{ where: \{ id: itemId, storeId \}/.test(itemFn), true);
  eq("and leaves a dated row behind, like the price book's own", /priceChange\.create\(/.test(itemFn) && /reason: "register"/.test(itemFn), true);
  const itemsRoute = readFileSync(join(findRoot(), "app/api/register/items/route.ts"), "utf8");
  /* Everything under /api/register is open to a clerk, so the one route
     that changes what things cost has to say owner itself. */
  eq("only an owner changes a price or hands out a button", /requireOwner\(request\)/.test(itemsRoute) && !/requireSession/.test(itemsRoute), true);

  const closeFn = srv.slice(srv.indexOf("export async function closeShift"), srv.indexOf("Put the register's day onto the close-out."));
  eq("closeShift was found", closeFn.length > 800, true);
  /* A cashier who types a total has not counted. And a typed total is a
     total that can be typed to match. */
  eq("the drawer is counted by denomination, never typed as a total", /countValue\(BILLS, counts\) \+ countValue\(COINS, counts\)/.test(closeFn) && !/body\??\.(counted|countedCents|total|expected)/.test(closeFn), true);
  eq("what it should hold is worked out by the server", /expectedDrawerCents\(\{/.test(srv) && /report\.expectedCents/.test(closeFn), true);
  eq("a shift ends once, however many times the button is pressed", /updateMany\(\{\s*where: \{ id: report\.shift\.id, storeId, closedAt: null \}/.test(closeFn) && /if \(closed\.count === 0\) return;/.test(closeFn), true);
  eq("and lands in the back office's Shifts list", /tx\.shift\.create\(/.test(closeFn), true);

  /* A cashier who is shown what the drawer should hold types that number
     and keeps the difference. A clerk counts blind. */
  const shiftRoute = readFileSync(join(findRoot(), "app/api/register/shift/route.ts"), "utf8");
  eq("a clerk is not told what the drawer should hold before counting it",
     /if \(report && session\.role !== "OWNER"\) return NextResponse\.json\(\{ report: null, blind: true/.test(shiftRoute), true);

  /* On the close-out, cash is what the sales took less what was paid out
     of the drawer; the pay outs go on their own line. Leave that out and
     the day shows cash the drawer does not have. */
  eq("cash on the close-out is net of what was paid out of the drawer", /const cashCents = day\.tenders\.cash - day\.payOutCents;/.test(srv), true);
  eq("a day and a shift are added up by the same code", (srv.match(/summarize\(sales, events, departments, onAccount, giftLoads\)/g) ?? []).length, 2);

  /* The screen. */
  const reg = readFileSync(join(findRoot(), "components/register/RegisterApp.tsx"), "utf8");
  /* No change is shown for a sale the books do not have: money must not
     leave the drawer on the strength of a request that failed. */
  eq("a sale that did not save stays on the screen", /setUnsaved\(paid\)/.test(reg) && /the sale is NOT saved yet/.test(reg), true);
  eq("and goes again under the same id", /id: saleId/.test(reg) && /setSaleId\(newRecordId\(\)\)/.test(reg), true);
  eq("a scanner lands in the barcode box without a keyboard popping up", /inputMode="none"/.test(reg), true);
  eq("the ID check comes before the line goes on, not at the end", /if \(l\.minAge > 0 && !ageOk && returning === "off"\) return setDialog\(\{ kind: "age"/.test(reg), true);
  /* A shift starts with a counted drawer, or it cannot be counted out. */
  eq("nothing is rung before the drawer is counted in", /if \(!boot\.shift\) \{\s*return \(\s*<StartShift/.test(reg), true);
  eq("the discount on screen is the one that is sent", /discountCents: lineDiscountCents\(l\)/.test(reg), true);
  eq("the screen never sends a shift, a total or who approved it", /shiftId|approvedBy|totalCents: totals/.test(reg.slice(reg.indexOf("async function complete"), reg.indexOf("function tender("))), false);
  const regCss = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const fnRule = /\n\.reg-fn\{[^}]*\}/.exec(regCss)?.[0] ?? "";
  eq("a function key is big enough for a finger", Number(/min-height:(\d+)px/.exec(fnRule)?.[1] ?? 0) >= 44, true);
  const keyRule = /\n\.reg-key\{[^}]*\}/.exec(regCss)?.[0] ?? "";
  eq("a key is big enough for a finger", Number(/min-height:(\d+)px/.exec(keyRule)?.[1] ?? 0) >= 48, true);
  eq("the receipt is printed and never shown", /\.reg-receipt\{display:none;\}/.test(regCss) && /@media print\{[\s\S]*\.reg-receipt\{display:block/.test(regCss), true);
  const regPage = readFileSync(join(findRoot(), "app/register/page.tsx"), "utf8");
  eq("the register page is held to the same rules as the rest", /databaseReady\(\)/.test(regPage) && /actingStore\(/.test(regPage), true);
}

section("The register: no tax, a new item, the journal, this till");

{
  const L = (over: Partial<CartLine> = {}): CartLine => ({
    key: "k", description: "x", departmentId: "d", itemId: null, upc: "", qty: 1, unitCents: 1000,
    taxClass: "STANDARD", negative: false, restricted: false, ...over,
  });
  const PA = { standard: 6, food: 0 };
  const srv = readFileSync(join(findRoot(), "lib/register/server.ts"), "utf8");
  const reg = readFileSync(join(findRoot(), "components/register/RegisterApp.tsx"), "utf8");
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");

  /* ---- No tax: a customer who is exempt. ---- */

  eq("a line rung without tax is not taxed", cartTotals([L({ noTax: true })], PA, false), { subtotalCents: 1000, taxCents: 0, totalCents: 1000, discountCents: 0, dealCents: 0 });
  eq("and the line beside it still is", cartTotals([L({ noTax: true }), L({ unitCents: 500 })], PA, false).taxCents, 30);
  eq("its price does not move, only its tax", lineCents(L({ noTax: true })), 1000);
  eq("it is taxed as exempt, whatever its department says", [taxedAs(L({ noTax: true })), taxedAs(L())], ["EXEMPT", "STANDARD"]);
  /* The store still owes the state that tax unless the customer really is
     exempt. Left to whoever is on the till, "no tax" is a 6% discount for
     friends that no discount limit ever sees. */
  eq("taking the tax off takes a manager", needsManager([L({ noTax: true })], PA), "notax");
  eq("and without the rates to hand it still asks", needsManager([L({ noTax: true })]), "notax");
  eq("an ordinary taxed sale still does not", needsManager([L()], PA), null);
  /* Marking something that was never taxed changes nothing, and must not
     send a cashier to find a manager for it. */
  eq("no tax on lottery gives nothing away", needsManager([L({ taxClass: "EXEMPT", noTax: true })], PA), null);
  eq("nor on fuel", needsManager([L({ taxClass: "FUEL", noTax: true })], PA), null);
  eq("nor on grocery food where food is not taxed", needsManager([L({ taxClass: "FOOD", noTax: true })], PA), null);
  eq("but it does where food is taxed", needsManager([L({ taxClass: "FOOD", noTax: true })], { standard: 7, food: 4 }), "notax");
  eq("one waived line among many is enough", needsManager([L(), L({ key: "b", noTax: true }), L({ key: "c" })], PA), "notax");
  eq("a return still says it is a return first", needsManager([L({ refund: true, noTax: true })], PA), "return");
  eq("waivesTax is only for a line that would have been taxed",
     [waivesTax(L({ noTax: true }), PA), waivesTax(L(), PA), waivesTax(L({ taxClass: "EXEMPT", noTax: true }), PA)], [true, false, false]);

  /* Nothing extra is stored to say a line was waived: it is stored as it
     was taxed, and its department says what it would have been. */
  eq("stored exempt in a taxed department was waived", taxWasWaived("EXEMPT", "STANDARD"), true);
  eq("and in a food department", taxWasWaived("EXEMPT", "FOOD"), true);
  eq("lottery stored exempt was never taxed, so nothing was waived", taxWasWaived("EXEMPT", "EXEMPT"), false);
  eq("nor fuel", taxWasWaived("EXEMPT", "FUEL"), false);
  eq("a taxed line was not waived", taxWasWaived("STANDARD", "STANDARD"), false);
  eq("a line with no department is not guessed at", [taxWasWaived("EXEMPT", null), taxWasWaived("EXEMPT", undefined)], [false, false]);

  const saleFn = srv.slice(srv.indexOf("export async function saveSale"), srv.indexOf("export async function logEvent"));
  const reads = saleFn.slice(saleFn.indexOf("for (const [i, l] of rawLines.entries())"), saleFn.indexOf("if (lines.some((l) => l.restricted && !l.refund)"));
  eq("the server reads 'no tax' as a flag beside the department's class", /noTax: waivesTax\(\{ taxClass: lineClass, noTax: l\.noTax === true \}, store\.rates\)/.test(reads) && !/l\.taxClass/.test(reads), true);
  /* Milk on a no-tax sale, where milk is not taxed, was not waived. Kept
     as waived it was stored exempt and counted in the shift's "no tax". */
  eq("and keeps it only where it takes tax off", waivesTax(L({ taxClass: "FOOD", noTax: true }), PA), false);
  eq("the lock on it is worked out with the store's own rates", /const gate = needsManager\(lines, store\.rates\)[;\s]/.test(saleFn), true);
  eq("a waived line is stored as it was actually taxed", /taxClass: taxedAs\(l\)/.test(saleFn), true);
  eq("where prices already include the tax it is refused, not half done",
     /if \(store\.inclusive && lines\.some\(\(l\) => l\.noTax\)\) \{\s*return refuse\(/.test(saleFn) &&
     saleFn.indexOf("store.inclusive && lines.some((l) => l.noTax)") < saleFn.indexOf("tx.registerSale.create"), true);
  eq("the cashier is told it was the tax that needed a manager", /notax: "Taking the tax off takes a manager\."/.test(srv), true);
  eq("tax taken off is counted where the owner reads it", /taxWasWaived\(l\.taxClass, named\.get\(l\.departmentId \?\? ""\)\?\.taxClass\)/.test(srv) && /noTaxSales,\s*noTaxCents,/.test(srv), true);
  eq("a held sale keeps it", /noTax: l\.noTax === true,\s*\}\];/.test(srv), true);

  eq("the screen sends it with the line", /noTax: Boolean\(l\.noTax\)/.test(reg.slice(reg.indexOf("async function complete"), reg.indexOf("function tender("))), true);
  eq("it is not offered where prices already include the tax", /\{!boot\.inclusive && \(\s*<button className=\{`reg-fn/.test(reg), true);
  eq("it comes off when the sale is finished or cleared, so the next customer is taxed",
     (reg.match(/setNoTaxAll\(false\);/g) ?? []).length >= 3, true);
  eq("the same item with and without tax are two lines, not one", /Boolean\(x\.noTax\) === Boolean\(line\.noTax\)/.test(reg), true);
  eq("a receipt brought back as a return gives back no tax that was never taken",
     /noTax: taxWasWaived\(l\.taxClass, l\.departmentId \? deptClass\.get\(l\.departmentId\) : null\)/.test(reg), true);
  eq("the shift report says how much went out without tax", /\["No tax", `\$\{report\.noTaxSales\} · \$\{fmt\(report\.noTaxCents\)\}`\]/.test(reg), true);
  eq("and the receipt says so", /Tax exempt sale/.test(reg), true);

  /* ---- Adding what the scanner did not know. ---- */

  const addFn = srv.slice(srv.indexOf("export async function addItem"), srv.indexOf("/** Which receipts the journal is asking for. */"));
  eq("addItem was found", addFn.length > 1500, true);
  /* A barcode and a price together are the shelf price from then on. A
     clerk who could add a carton at a dollar would have made every later
     scan of it ring a dollar. */
  eq("an owner's login or the manager PIN, checked on the server",
     /if \(who\.role !== "OWNER"\) \{\s*const pin = await checkManagerPin\(storeId, body\?\.pin\);\s*if \(!pin\.ok\) return/.test(addFn), true);
  eq("and before anything is written", addFn.indexOf("checkManagerPin(") > 0 && addFn.indexOf("checkManagerPin(") < addFn.indexOf("tx.item.create("), true);
  eq("the department has to be this store's own, and in use", /department\.findFirst\(\{ where: \{ id: departmentId, storeId, active: true \} \}\)/.test(addFn), true);
  /* It only ever adds. A barcode already on file is refused, so this is
     not a second way to change a price past the owner. */
  eq("a barcode already in the price book is refused, under any spelling", /mine\.find\(\(i\) => gtin\(i\.upc\) === key\)/.test(addFn) && /if \(there\) return bad\(/.test(addFn), true);
  eq("it never updates an item", /item\.update|item\.upsert/.test(addFn), false);
  eq("the item is made in this store", /tx\.item\.create\(\{[\s\S]{0,260}data: \{ storeId, upc: code/.test(addFn), true);
  eq("its first price leaves a dated row, like any other", /tx\.priceChange\.create\(/.test(addFn) && /reason: "register"/.test(addFn), true);
  eq("a name and a real price are needed", /if \(!description\) return bad\(/.test(addFn) && /cents <= 0 \|\| cents > MAX_UNIT_CENTS\) return bad\(/.test(addFn), true);
  const newRoute = readFileSync(join(findRoot(), "app/api/register/items/new/route.ts"), "utf8");
  eq("the route hands the whole decision to addItem", /addItem\(session\.storeId, await whoIs\(session\), body\)/.test(newRoute), true);
  eq("a clerk can reach it, because the PIN is checked inside", canAccess("CLERK", "/api/register/items/new", "POST"), true);
  const itemsRoute = readFileSync(join(findRoot(), "app/api/register/items/route.ts"), "utf8");
  eq("changing a price is still the owner's alone", /requireOwner\(request\)/.test(itemsRoute) && !/requireSession|addItem/.test(itemsRoute), true);
  eq("an unknown barcode can still be sold by hand; adding it is offered, not forced",
     /isn't in the price book\. Type the price and tap its department\.`, true, c\)/.test(reg) && /Add it to the price book/.test(reg), true);
  eq("a paidout is not offered as a product's department", /departments\.filter\(\(d\) => !d\.negative\)/.test(reg), true);

  /* ---- The journal: any day's receipts. ---- */

  const journalFn = srv.slice(srv.indexOf("export async function journal"), srv.indexOf("export type SaleResult"));
  eq("journal was found", journalFn.length > 400, true);
  eq("receipts are this store's, whatever is asked for", /where: \{\s*storeId,/.test(journalFn), true);
  eq("a day that is not a day is not a filter", /\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$/.test(journalFn), true);
  eq("returns, discounts and voids are each one question",
     /kind === "returns" \? \{ lines: \{ some: \{ refund: true \} \} \}/.test(journalFn) &&
     /kind === "discounts" \? \{ discount: \{ gt: 0 \} \}/.test(journalFn) &&
     /kind === "voids" \? \{ status: "VOID" \}/.test(journalFn), true);
  eq("never more than a screenful at once", Number(/take: (\d+)/.exec(journalFn)?.[1] ?? 0) > 0 && Number(/take: (\d+)/.exec(journalFn)?.[1] ?? 9999) <= 200, true);
  const salesRoute = readFileSync(join(findRoot(), "app/api/register/sales/route.ts"), "utf8");
  eq("the route reads receipts through it", /journal\(session\.storeId, \{/.test(salesRoute) && !/registerSale\.findMany/.test(salesRoute), true);
  eq("what the journal shows survives the PIN box a void puts in front of it", /const \[journalQ, setJournalQ\] = useState<JournalQuery>/.test(reg), true);
  eq("an answer to a question that has since changed is not shown", /if \(stale\) return;/.test(reg), true);

  /* ---- This till. ---- */

  eq("how a till is set up is kept on the device, not sent anywhere", /window\.localStorage\.setItem\(TILL_KEY/.test(reg) && !/api\/register\/till/.test(reg), true);
  eq("a till that has never been set up prints only when asked, with the pad showing", /const TILL_DEFAULT: TillSettings = \{ autoPrint: false, hidePad: false \};/.test(reg), true);
  eq("a stored setting that is not plainly 'on' is off", /autoPrint: raw\.autoPrint === true, hidePad: raw\.hidePad === true/.test(reg), true);
  /* With the pad off, a few digits and Enter is a price. Six or more are
     still a barcode, tested first, or a scanner would type prices. */
  const findFn = reg.slice(reg.indexOf("async function find(raw: string)"), reg.indexOf("const bump ="));
  eq("six or more digits are a barcode before anything else", findFn.indexOf("/^\\d{6,}$/") > 0 && findFn.indexOf("/^\\d{6,}$/") < findFn.indexOf("till.hidePad"), true);
  eq("fewer are a price only on a till with the pad off", /if \(till\.hidePad && \/\^\\d\{1,5\}\$\/\.test\(c\)\)/.test(findFn), true);
  eq("the keys that are not digits stay when the pad goes", /\{!till\.hidePad &&\s*\["7", "8", "9"/.test(reg) && /× Qty/.test(reg) && /Void sale/.test(reg), true);
  eq("a till set to print every receipt does", /if \(till\.autoPrint\) setTimeout\(\(\) => window\.print\(\), 80\);/.test(reg), true);
  const switchRule = /\n\.reg-switch\{[^}]*\}/.exec(css)?.[0] ?? "";
  eq("a switch has a rule of its own", switchRule.length > 20, true);
  /* A dialog squeezes its children before it scrolls. In the add-item
     form, which is long, the name box was drawn at half its height. */
  eq("a box that is typed into is not squeezed by a long dialog", /\.reg-card > \.reg-text,\.reg-card > \.reg-pin\{flex:none;\}/.test(css), true);
}

section("The register: deals");

{
  const L = (over: Partial<CartLine> = {}): CartLine => ({
    key: "k", description: "x", departmentId: "d", itemId: null, upc: "", qty: 1, unitCents: 1000,
    taxClass: "STANDARD", negative: false, restricted: false, ...over,
  });
  /** One thing from the price book: its id is its name here. */
  const I = (id: string, cents: number, over: Partial<CartLine> = {}): CartLine => L({ key: id + cents + (over.key ?? ""), itemId: id, unitCents: cents, ...over });
  const PA = { standard: 6, food: 0 };
  const D = (over: Partial<Deal> = {}): Deal => ({
    id: "deal", name: "", kind: "PRICE", buyQty: 2, priceCents: 500, getQty: 1, percentOff: 100, startDate: "", endDate: "", itemIds: ["a", "b"], ...over,
  });
  const DAY = "2026-12-26";
  const off = (lines: CartLine[], deals: Deal[], day = DAY) => applyDeals(lines, deals, day).map((l) => l.dealCents ?? 0);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

  /* ---- "2 for $5": so many for a price. ---- */

  eq("two at $3 on a 2-for-$5 lose a dollar between them", sum(off([I("a", 300, { qty: 2 })], [D()])), 100);
  eq("and the sale comes to the deal's price", cartTotals(applyDeals([I("a", 300, { qty: 2 })], [D()], DAY), PA, false), { subtotalCents: 500, taxCents: 30, totalCents: 530, discountCents: 0, dealCents: 100 });
  eq("one alone is at its shelf price", off([I("a", 300)], [D()]), [0]);
  eq("three is one pair and one at shelf price", sum(off([I("a", 300, { qty: 3 })], [D()])), 100);
  eq("four is two pairs", sum(off([I("a", 300, { qty: 4 })], [D()])), 200);
  eq("two different things on the deal make a pair", sum(off([I("a", 300), I("b", 259)], [D()])), 59);
  /* Shared by price, in whole cents that add up to exactly the saving. */
  const mixed = off([I("a", 399), I("b", 329)], [D({ priceCents: 600 })]);
  eq("what comes off is shared over the pair by price, to the cent", [sum(mixed), mixed[0] > mixed[1], mixed.every(Number.isInteger)], [128, true, true]);
  eq("the dearest make up the pairs", sum(off([I("b", 329, { qty: 3 }), I("a", 399)], [D({ priceCents: 600 })])), 128 + 58);
  /* A deal never raises a price. Two $2 drinks on a "2 for $5" stay $4. */
  eq("a pair that already costs less than the deal is left alone", off([I("a", 200, { qty: 2 })], [D()]), [0]);
  eq("and one such pair does not spoil a dearer one", sum(off([I("a", 400, { qty: 2 }), I("b", 200, { qty: 2 })], [D()])), 300);
  eq("something not on the deal is not touched", off([I("a", 300), I("zzz", 300)], [D()]), [0, 0]);
  eq("a line with no item is not on any deal", off([L({ qty: 2, unitCents: 300 })], [D()]), [0]);
  eq("the deal's name goes on the line", applyDeals([I("a", 300, { qty: 2 })], [D()], DAY)[0].dealName, "2 for $5.00");
  eq("or the owner's name for it", applyDeals([I("a", 300, { qty: 2 })], [D({ name: "Soda special" })], DAY)[0].dealName, "Soda special");

  /* ---- What a deal is never on. ---- */

  eq("a return is not given a deal", off([I("a", 300, { qty: 2, refund: true })], [D()]), [0]);
  eq("nor a paidout", off([I("a", 300, { qty: 2, negative: true })], [D()]), [0]);
  eq("nor something sold by weight", off([I("a", 300, { qty: 2.5 })], [D()]), [0]);
  eq("a return beside a sale does not count toward the sale's pair", off([I("a", 300), I("a", 300, { refund: true, key: "r" })], [D()]), [0, 0]);
  /* The figure is written afresh every time. Whatever a line arrived
     carrying — from a browser, or from before a quantity dropped — is
     gone. This is what stops a deal being typed into a request. */
  eq("a deal figure a line arrives with counts for nothing", applyDeals([I("a", 300, { dealCents: 299, dealName: "free" })], [D()], DAY).map((l) => [l.dealCents, l.dealName]), [[undefined, undefined]]);
  eq("nor with no deals at all", applyDeals([I("a", 300, { qty: 2, dealCents: 600 })], [], DAY)[0].dealCents, undefined);
  eq("lineDealCents is never more than the line", lineDealCents(I("a", 300, { dealCents: 999 })), 300);
  eq("and never on a return, whatever it carries", lineDealCents(I("a", 300, { dealCents: 100, refund: true })), 0);

  /* ---- When it runs. ---- */

  const dated = D({ startDate: "2026-12-20", endDate: "2026-12-26" });
  eq("not before its first day", off([I("a", 300, { qty: 2 })], [dated], "2026-12-19"), [0]);
  eq("on its first day", sum(off([I("a", 300, { qty: 2 })], [dated], "2026-12-20")), 100);
  eq("on its last day", sum(off([I("a", 300, { qty: 2 })], [dated], "2026-12-26")), 100);
  eq("not the day after", off([I("a", 300, { qty: 2 })], [dated], "2026-12-27"), [0]);
  eq("no dates is until it is switched off", dealRunsOn(D(), "2031-01-01"), true);

  /* ---- "Buy 2 get 1 free": buy some, get some. ---- */

  const bogo = D({ kind: "FREE", buyQty: 1, getQty: 1, percentOff: 100 });
  eq("buy one get one free: the second is free", sum(off([I("a", 300, { qty: 2 })], [bogo])), 300);
  eq("one alone gets nothing", off([I("a", 300)], [bogo]), [0]);
  eq("three is one free, not two", sum(off([I("a", 300, { qty: 3 })], [bogo])), 300);
  eq("the cheaper one is the free one", off([I("a", 500), I("b", 300)], [bogo]), [0, 300]);
  eq("with four, the two cheapest come off", sum(off([I("a", 500, { qty: 2 }), I("b", 300, { qty: 2 })], [bogo])), 600);
  eq("buy two get one free takes three to earn", [sum(off([I("a", 400, { qty: 2 })], [D({ kind: "FREE", buyQty: 2 })])), sum(off([I("a", 400, { qty: 3 })], [D({ kind: "FREE", buyQty: 2 })]))], [0, 400]);
  eq("half off is half off", sum(off([I("a", 399, { qty: 2 })], [D({ kind: "FREE", buyQty: 1, percentOff: 50 })])), 200);

  /* ---- With the rest of the till. ---- */

  /* Tax is on what was paid. Two things taxed differently each lose
     their own share, so the tax is right for both. */
  const twoClasses = applyDeals([I("a", 300), I("b", 300, { taxClass: "FOOD" })], [D()], DAY);
  eq("a deal comes off the tax too, class by class", cartTotals(twoClasses, PA, false), { subtotalCents: 500, taxCents: 15, totalCents: 515, discountCents: 0, dealCents: 100 });
  /* A deal is the owner's price. It is not a discount the cashier gave,
     so it is not counted against what a clerk may give — and the limit
     is a share of the price after it. */
  const dealt = applyDeals([I("a", 1000, { qty: 2 })], [D({ priceCents: 1000 })], DAY);
  eq("a deal, however deep, needs no manager", needsManager(dealt, PA), null);
  eq("a clerk's limit is a share of the price after the deal", [needsManager(dealt.map((l) => ({ ...l, discountCents: 200 })), PA), needsManager(dealt.map((l) => ({ ...l, discountCents: 201 })), PA)], [null, "discount"]);
  eq("a discount is held to what is left after the deal", [lineDiscountCents({ ...dealt[0], discountCents: 5000 }), lineCents({ ...dealt[0], discountCents: 5000 })], [1000, 0]);
  eq("ten percent off a sale is ten percent of the deal price", cartTotals(percentOff(dealt, 10), PA, false).discountCents, 100);
  eq("an amount off the sale is shared over what is left", sum(spreadDiscount(dealt, 300).map((l) => lineDiscountCents(l))), 300);
  eq("afterDealCents is the shelf price less the deal", afterDealCents(dealt[0]), 1000);
  /* A return carries a "discount" so that what goes back is what was
     paid. That is not a discount given, and counting it as one put every
     returned deal on the cashier's discount total. */
  eq("what a return carries is not a discount given", cartTotals([L({ refund: true, discountCents: 100 })], PA, false), { subtotalCents: -900, taxCents: -54, totalCents: -954, discountCents: 0, dealCents: 0 });
  /* One thing, one deal. The server refuses a second running deal on an
     item; if two got through anyway, the first decides and the line is
     not discounted twice. */
  eq("a line is priced by one deal only", sum(off([I("a", 300, { qty: 2 })], [D(), D({ id: "second", priceCents: 400 })])), 100);
  eq("a deal that cannot be right is skipped, not run", [off([I("a", 300, { qty: 2 })], [D({ buyQty: 0 })]), off([I("a", 300, { qty: 2 })], [D({ priceCents: 0 })])], [[0], [0]]);

  /* ---- What may be saved. ---- */

  eq("a deal in the words on a shelf tag", [dealLabel(D()), dealLabel(bogo), dealLabel(D({ kind: "FREE", buyQty: 2, percentOff: 50 }))], ["2 for $5.00", "Buy 1 get 1 free", "Buy 2 get 1 50% off"]);
  eq("a good deal has no problem", [dealProblem(D()), dealProblem(bogo)], [null, null]);
  /* "24 for a cent" and "for nothing" are the same giveaway. */
  eq("a deal priced at nothing is refused", dealProblem(D({ priceCents: 0 })) !== null, true);
  eq("so is one on nothing", dealProblem(D({ itemIds: [] })) !== null, true);
  eq("so is half a thing", dealProblem(D({ buyQty: 1.5 })) !== null, true);
  eq("so is more than a case", dealProblem(D({ buyQty: 25 })) !== null, true);
  eq("so is more than free", dealProblem(D({ kind: "FREE", percentOff: 101 })) !== null, true);
  eq("so is one that ends before it starts", dealProblem(D({ startDate: "2027-02-01", endDate: "2027-01-01" })) !== null, true);
  eq("so is a day that is not a day", dealProblem(D({ startDate: "tomorrow" })) !== null, true);

  /* ---- The server prices it; the till is only shown it. ---- */

  const srv = readFileSync(join(findRoot(), "lib/register/server.ts"), "utf8");
  const admin = readFileSync(join(findRoot(), "lib/register/dealAdmin.ts"), "utf8");
  const pure = readFileSync(join(findRoot(), "lib/register/deals.ts"), "utf8");
  const route = readFileSync(join(findRoot(), "app/api/register/deals/route.ts"), "utf8");
  const salesRoute = readFileSync(join(findRoot(), "app/api/register/sales/route.ts"), "utf8");
  const reg = readFileSync(join(findRoot(), "components/register/RegisterApp.tsx"), "utf8");
  const screen = readFileSync(join(findRoot(), "components/register/Deals.tsx"), "utf8");
  const css = readFileSync(join(findRoot(), "app/globals.css"), "utf8");
  const sale = srv.slice(srv.indexOf("export async function saveSale"), srv.indexOf("export async function logEvent"));
  const built = sale.slice(sale.indexOf("const rung:"), sale.indexOf("const lines = applyDeals"));

  eq("a sale is priced with the store's own deals, on the sale's own day", /const lines = applyDeals\((rung|withTagAlongs\((rung|atLevel\(rung, level\)), tagLinks\)), deals, date\);/.test(sale) && /dealsFor\(storeId\)/.test(sale), true);
  /* Nothing about a deal is read from the request while the lines are
     built; the only deal figures are the ones applyDeals writes. */
  eq("nothing about a deal is read from the browser", built.length > 500 && !/deal/i.test(built.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), true);
  eq("deals are worked in before the manager lock is decided", sale.indexOf("const lines = applyDeals") > 0 && sale.indexOf("const lines = applyDeals") < sale.indexOf("const gate = needsManager(lines, store.rates)"), true);
  eq("what a deal took off is stored apart from what a cashier gave",
     /dealDiscount: toDollars\(totals\.dealCents\)/.test(sale) && /dealDiscount: toDollars\(lineDealCents\(l\)\)/.test(sale) && /discount: toDollars\(lineDiscountCents\(l\)\)/.test(sale), true);
  /* A till holding yesterday's deals has just taken the wrong money.
     Said before anything is stored, while the customer is at the counter. */
  const priceCheck = sale.indexOf('typeof body?.expectCents === "number" && Math.round(body.expectCents) !== totals.totalCents');
  eq("a till that charged a different total is told, and nothing is stored", priceCheck > 0 && priceCheck < sale.indexOf("prisma.$transaction") && /repriced: true/.test(sale), true);
  eq("the route passes that on to the till", /repriced: result\.repriced \?\? false/.test(salesRoute), true);
  eq("the shift report counts deals on their own line", /dealCents: done\.reduce\(\(t, s\) => t \+ toCents\(s\.dealDiscount\), 0\)/.test(srv), true);
  eq("the till is given only the deals switched on", /where: \{ storeId, active: true \}/.test(admin) && /dealsFor\(storeId\),/.test(srv.slice(srv.indexOf("export async function bootFor"), srv.indexOf("export async function lookupItem"))), true);

  /* Everything under /api/register/ is reachable by a clerk, so the lock
     has to be inside. A clerk who can make "24 for $0.01" has the shelf. */
  eq("a clerk can reach the deals route, which is why it locks itself", canAccess("CLERK", "/api/register/deals", "POST"), true);
  const verbs = route.match(/export async function (GET|POST|DELETE|PUT|PATCH)\b/g) ?? [];
  eq("every verb on it asks for the owner", [verbs.length, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [3, 3, false]);
  eq("a deal named by the request has to be this store's", /prisma\.deal\.findFirst\(\{ where: \{ id, storeId \} \}\)/.test(admin) && /prisma\.deal\.deleteMany\(\{ where: \{ id, storeId \} \}\)/.test(admin), true);
  eq("so does every item put on one", /prisma\.item\.count\(\{ where: \{ storeId, id: \{ in: itemIds \} \} \}\)/.test(admin) && /if \(mine !== itemIds\.length\) return bad\(/.test(admin), true);
  eq("the server uses the form's own rules", /const why = dealProblem\(draft\);\s*if \(why\) return bad\(why\);/.test(admin) && /dealProblem\(f\)/.test(screen), true);
  eq("one item is not put on two running deals", /if \(active\) \{\s*const taken = await clash\(storeId, id, itemIds, draft\);\s*if \(taken\) return bad\(taken, 409\);/.test(admin) && /if \(active\) \{\s*const taken = await clash\(storeId, deal\.id/.test(admin), true);
  eq("the arithmetic reaches no database", /from "\.\/cart"/.test(pure) && !/prisma|node:|dealAdmin|\.\/server/.test(pure), true);
  eq("nor does the owner's screen", !/dealAdmin|lib\/prisma|register\/server/.test(screen), true);

  /* ---- The screen. ---- */

  eq("the sale on screen is priced with the same code, afresh on every change", /const lines = useMemo\(\(\) => applyDeals\((rung|withTagAlongs\((rung|atLevel\(rung, level\)), tagLinks\)), deals \?\? \[\], date\), \[rung, (level, )?(tagLinks, )?deals, date\]\);/.test(reg), true);
  eq("the till says what it believes the sale comes to", /expectCents: totals\.totalCents,/.test(reg), true);
  eq("told the price changed, it fetches the deals again and keeps no tender", /if \(r\.body\?\.repriced\) \{\s*await loadBoot\(\);\s*setTenders\(\[\]\);/.test(reg), true);
  eq("Deals is offered to an owner only", /\{isOwner && \(\s*<button className="reg-link" onClick=\{\(\) => setDialog\(\{ kind: "deals" \}\)\}>/.test(reg), true);
  eq("after the owner changes a deal the till fetches them again", /<Deals\s*onClose=\{\(\) => \{[\s\S]{0,260}void loadBoot\(\);/.test(reg), true);
  /* Half of a "2 for $5" comes back at what it cost in the deal. */
  eq("a return gives back what was paid in the deal, not the shelf price", /discountCents: toCents\(l\.discount\) \+ toCents\(l\.dealDiscount\),/.test(reg), true);
  eq("the receipt says what the deal saved", /l\.dealCents > 0 \? ` \(\$\{l\.dealName \|\| "deal"\} −\$\{fmt\(l\.dealCents\)\}\)`/.test(reg) && /fmt\(r\.discountCents \+ r\.dealCents\)/.test(reg), true);
  eq("deleting a deal asks first", /sure \? \(/.test(screen) && /Yes, delete it/.test(screen), true);
  eq("lists inside the deal form keep a height of their own", /\.reg-dealfind,\.reg-dealitems\{flex:none;/.test(css), true);

  /* ---- The migration. ---- */

  const sql = readFileSync(join(findRoot(), "prisma/migrations/20261226180000_register_deals/migration.sql"), "utf8");
  eq("the deals migration can be run twice",
     /CREATE TABLE IF NOT EXISTS "Deal"/.test(sql) && /CREATE TABLE IF NOT EXISTS "DealItem"/.test(sql) &&
     (sql.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length === 3 && !/ADD COLUMN "/.test(sql) && !/CREATE (UNIQUE )?INDEX "/.test(sql) &&
     (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 3, true);
  eq("a sale already on file had no deal", (sql.match(/"dealDiscount" DOUBLE PRECISION NOT NULL DEFAULT 0/g) ?? []).length === 2 && /"dealName" TEXT NOT NULL DEFAULT ''/.test(sql), true);
}

/* ---------------------------------------------------------
   The register: sales reports.

   An owner's reading of what the till sold over a range of days. Nothing
   is stored and nothing is typed, so what can go wrong is what it SAYS:
   a void counted as money, a return counted as a sale, a closed day
   missing from the week, one store reading another's till, a cashier
   reading everybody's.
--------------------------------------------------------- */
section("The register: sales reports");

{
  const G = (over: Partial<{ status: string; count: number; subtotal: number; tax: number; total: number; discount: number; dealDiscount: number }> = {}) => ({
    status: "DONE", count: 1, subtotal: 0, tax: 0, total: 0, discount: 0, dealDiscount: 0, ...over,
  });
  const IN = (over: Partial<ReportInput> = {}): ReportInput => ({
    from: "2026-12-20", to: "2026-12-26", inclusive: false,
    days: [], cashiers: [], hours: [], departments: [], deptNames: [], items: [], refundsByCashier: [], tenders: [], events: [],
    previous: { count: 0, subtotal: 0 }, ...over,
  });

  /* ---- Which days. ---- */

  eq("a report needs both days", [rangeProblem(null, "2026-12-26"), rangeProblem("2026-12-26", ""), rangeProblem("yesterday", "2026-12-26")].every((w) => typeof w === "string"), true);
  eq("and they have to be in order", typeof rangeProblem("2026-12-26", "2026-12-25"), "string");
  eq("one day is a range", rangeProblem("2026-12-26", "2026-12-26"), null);
  eq("a quarter is the most one report covers", [rangeProblem("2026-09-26", "2026-12-26"), typeof rangeProblem("2026-09-25", "2026-12-26")], [null, "string"]);
  eq("days are counted with both ends", [daysIn("2026-12-26", "2026-12-26"), daysIn("2026-12-20", "2026-12-26"), daysIn("2026-12-01", "2027-01-01")], [1, 7, 32]);
  /* The night the clocks change is still one day on the calendar. */
  eq("a day on is a day on, across a month, a year and a clock change", [addDay("2026-12-31", 1), addDay("2026-03-01", -1), addDay("2026-03-07", 1), addDay("2026-03-08", 1), addDay("2026-11-01", 1)], ["2027-01-01", "2026-02-28", "2026-03-08", "2026-03-09", "2026-11-02"]);
  eq("it is compared with the same number of days just before", [previousRange("2026-12-20", "2026-12-26"), previousRange("2026-12-26", "2026-12-26")], [{ from: "2026-12-13", to: "2026-12-19" }, { from: "2026-12-25", to: "2026-12-25" }]);
  eq("a time zone that is not one never reaches the query", [safeZone("America/Chicago"), safeZone("UTC'; DROP TABLE x; --"), safeZone("Mars/Olympus"), safeZone(null), safeZone("")], ["America/Chicago", "America/New_York", "America/New_York", "America/New_York", "America/New_York"]);

  /* ---- What it says. ---- */

  const week = shapeReport(IN({
    days: [
      { date: "2026-12-20", ...G({ count: 3, subtotal: 30, tax: 1.8, total: 31.8, discount: 1, dealDiscount: 0.5 }) },
      { date: "2026-12-20", ...G({ status: "VOID", count: 2, subtotal: 100, tax: 6, total: 106 }) },
      { date: "2026-12-23", ...G({ count: 1, subtotal: 10.1, tax: 0.61, total: 10.71 }) },
    ],
    cashiers: [
      { cashier: "Sam", ...G({ count: 3, subtotal: 30, discount: 1 }) },
      { cashier: "Sam", ...G({ status: "VOID", count: 2, total: 106 }) },
      { cashier: "Dana", ...G({ count: 1, subtotal: 10.1 }) },
    ],
    hours: [{ hour: 7, count: 3, subtotal: 30 }, { hour: 19, count: 1, subtotal: 10.1 }],
    departments: [{ departmentId: "d1", amount: 55.1 }, { departmentId: "d2", amount: -15 }, { departmentId: null, amount: 0 }],
    deptNames: [{ id: "d1", name: "Grocery", code: "1" }, { id: "d2", name: "Lottery Paidout", code: "5" }],
    items: [
      { itemId: "pepsi", description: "Pepsi", refund: false, qty: 3, amount: 7.47 },
      { itemId: "pepsi", description: "Pepsi", refund: true, qty: 1, amount: -2.49 },
      { itemId: null, description: "Grocery", refund: false, qty: 2, amount: 50.12 },
      { itemId: null, description: "Lottery Paidout", refund: false, qty: 4, amount: -15 },
    ],
    refundsByCashier: [{ cashier: "Sam", sales: 1, amount: 2.49 }],
    tenders: [{ kind: "cash", amount: 30.01 }, { kind: "card", amount: 12.5 }, { kind: "bitcoin", amount: 999 }],
    events: [{ cashier: "Dana", kind: "NO_SALE", count: 4, amount: 0 }, { cashier: "Sam", kind: "DROP", count: 2, amount: 300 }, { cashier: "Sam", kind: "PAY_OUT", count: 1, amount: 35.5 }],
    previous: { count: 9, subtotal: 32.08 },
  }));
  const T = week.totals;

  /* A voided sale is counted, and is in no money figure: not the sales,
     not the tax, not the average. $100 of voids on a $40 week would
     otherwise read as a $140 week. */
  eq("a voided sale is counted and is in no money figure", [T.sales, T.salesCents, T.taxCents, T.rangCents, T.voids, T.voidCents], [4, 4010, 241, 4251, 2, 10600]);
  eq("the average sale is over the sales that stood", T.averageCents, 1003);
  eq("deals and discounts are told apart", [T.dealCents, T.discountCents], [50, 100]);
  /* A closed Sunday is part of the week. */
  eq("every day asked for is there, in order, sold or not", [week.days, week.byDay.map((d) => d.date.slice(8)).join(" "), week.byDay.map((d) => d.cents)], [7, "20 21 22 23 24 25 26", [3000, 0, 0, 1010, 0, 0, 0]]);
  eq("the days add up to the sales", week.byDay.reduce((n, d) => n + d.cents, 0), T.salesCents);
  eq("every hour of the clock is there", [week.byHour.length, week.byHour[7], week.byHour[19], week.byHour[3]], [24, { hour: 7, sales: 3, cents: 3000 }, { hour: 19, sales: 1, cents: 1010 }, { hour: 3, sales: 0, cents: 0 }]);
  /* Three sold and one brought back is two sold. */
  const pepsi = week.items.find((i) => i.key === "pepsi");
  eq("a return comes back out of what sold", [pepsi?.qty, pepsi?.cents], [2, 498]);
  eq("something rung under a department key says so", week.items.find((i) => i.description === "Grocery"), { key: "dept:Grocery", description: "Grocery", byDepartment: true, qty: 2, cents: 5012 });
  /* A lottery prize handed over is not a best seller. */
  eq("money paid out is not among what sold", [week.items.some((i) => /Paidout/.test(i.description)), T.units], [false, 4]);
  eq("but it is in the departments, where it nets", week.departments, [{ name: "Grocery", code: "1", cents: 5510 }, { name: "Lottery Paidout", code: "5", cents: -1500 }]);
  eq("the departments add up to the sales", week.departments.reduce((n, d) => n + d.cents, 0), T.salesCents);
  eq("each cashier's sales, returns, voids and drawer openings are their own", week.cashiers, [
    { cashier: "Sam", sales: 3, salesCents: 3000, discountCents: 100, refunds: 1, refundCents: 249, voids: 2, voidCents: 10600, noSales: 0 },
    { cashier: "Dana", sales: 1, salesCents: 1010, discountCents: 0, refunds: 0, refundCents: 0, voids: 0, voidCents: 0, noSales: 4 },
  ]);
  eq("and they add up to the store's", [T.refunds, T.refundCents, T.noSales, T.dropCents, T.payOutCents, T.payInCents], [1, 249, 4, 30000, 3550, 0]);
  eq("a way of paying the till does not have is not counted", week.tenders, { cash: 3001, card: 1250, ebt: 0, check: 0, account: 0, gift: 0 });
  eq("it is compared with the stretch before", week.previous, { from: "2026-12-13", to: "2026-12-19", sales: 9, salesCents: 3208, changePct: 25 });
  /* "Up 100%" from nothing reads like good news and means nothing. */
  eq("against nothing there is no percentage", shapeReport(IN({ days: [{ date: "2026-12-20", ...G({ subtotal: 50 }) }] })).previous.changePct, null);
  eq("a worse stretch is a fall", shapeReport(IN({ days: [{ date: "2026-12-20", ...G({ subtotal: 50 }) }], previous: { count: 3, subtotal: 80 } })).previous.changePct, -37.5);
  const empty = shapeReport(IN());
  eq("a range with nothing rung is all noughts, not an error", [empty.totals.sales, empty.totals.salesCents, empty.totals.averageCents, empty.byDay.length, empty.items, empty.cashiers, empty.departments], [0, 0, 0, 7, [], [], []]);
  /* The best by money and the best by how many are both carried: a
     store's top seller by count is rarely in its top by dollars. */
  const many = shapeReport(IN({ items: [
    ...Array.from({ length: TOP_ITEMS + 10 }, (_, i) => ({ itemId: `big${i}`, description: `Big ${i}`, refund: false, qty: 1, amount: 100 + i })),
    { itemId: "gum", description: "Gum", refund: false, qty: 500, amount: 5 },
  ] }));
  eq("the best by how many is there even when it is not among the best by money", [many.items.some((i) => i.key === "gum"), many.items.length <= TOP_ITEMS * 2, many.totals.units], [true, true, TOP_ITEMS + 10 + 500]);

  /* ---- Who may read it, and whose it is. ---- */

  const root = findRoot();
  const route = readFileSync(join(root, "app/api/register/report/route.ts"), "utf8");
  const queries = readFileSync(join(root, "lib/register/report.ts"), "utf8");
  const shape = readFileSync(join(root, "lib/register/reportShape.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/SalesReports.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const css = readFileSync(join(root, "app/globals.css"), "utf8");

  /* Everything under /api/register/ is reachable by a clerk. What every
     cashier rang, voided and gave away is the owner's to read. */
  eq("the report asks for the owner", [/const \{ session, response \} = await requireOwner\(request\);/.test(route), /requireSession/.test(route)], [true, false]);
  eq("the range is checked before anything is asked of the database", /const why = rangeProblem\(from, to\);\s*if \(why\) return NextResponse\.json\(\{ error: why \}, \{ status: 400 \}\);\s*return NextResponse\.json\(\{ report: await salesReport\(session\.storeId,/.test(route), true);
  eq("the time zone goes through the guard", /safeZone\(params\.get\("tz"\)\)/.test(route), true);
  /* Each question names the store: the typed ones in their `where`, the
     written-out ones in their WHERE. */
  const asked = queries.split(/(?=prisma\.\w+\.(?:groupBy|findMany|aggregate|findUniqueOrThrow)\(\{)/).slice(1);
  eq("every question it asks names the store", [asked.length >= 8, asked.filter((q) => !/^where: (\{ (id: )?storeId\b|ofSale\b)/.test(q.match(/where: [^\n]{0,24}/)?.[0] ?? "")).map((q) => q.slice(0, 40))], [true, []]);
  eq("a line or a tender is the store's own, of the store's own sale", /const ofSale = \{ storeId, sale: \{ storeId, date: days, status: "DONE" \} \};/.test(queries), true);
  const raw = queries.split("$queryRaw").slice(1).map((q) => q.slice(0, q.indexOf("`,")));
  eq("the questions written out by hand name it too", [raw.length >= 2, raw.every((q) => /"storeId" = \$\{storeId\}/.test(q)), /s\."storeId" = \$\{storeId\} AND l\."storeId" = \$\{storeId\}/.test(queries)], [true, true, true]);
  eq("and are never built from text", [/\$queryRawUnsafe|\$executeRaw|Prisma\.raw|Prisma\.sql/.test(queries), /\$queryRaw</.test(queries)], [false, true]);
  eq("a voided sale's hour is not a busy hour", raw.every((q) => /"status" = 'DONE'/.test(q)), true);
  /* A quarter of a busy till is tens of thousands of sales. */
  eq("the database does the adding up", /registerSale\.findMany|registerSaleLine\.findMany|registerTender\.findMany|registerEvent\.findMany/.test(queries), false);
  eq("the report's arithmetic reaches no database", [/from "\.\/cart"/.test(shape), /prisma|node:|\.\/server|\.\/report"/.test(shape)], [true, false]);
  eq("nor does its screen", /lib\/prisma|register\/server|register\/report"|dealAdmin/.test(screen), false);

  /* ---- The screen. ---- */

  eq("Reports is offered to an owner only, on the till", /\{isOwner && \(\s*<button className="reg-link" onClick=\{\(\) => setOffice\("reports"\)\}>/.test(reg), true);
  eq("and opens for an owner only", /if \(office === "reports" && boot\.role === "OWNER"\) \{/.test(reg), true);
  /* An owner reading last week's sales at home has no drawer to count. */
  const beforeShift = reg.indexOf('if (office === "reports" && boot.role === "OWNER")');
  eq("it opens without a shift being started", beforeShift > 0 && beforeShift < reg.indexOf("if (!boot.shift) {"), true);
  eq("a clerk starting a shift is offered neither reports nor deals", /office=\{boot\.role === "OWNER" \? setOffice : null\}/.test(reg) && /\{office && \(/.test(reg) && /office === "deals" && boot\.role === "OWNER" \?/.test(reg), true);
  /* On a slow line "Last month" can arrive after "Today" was tapped. */
  eq("an answer to a range since changed is dropped", /if \(stale\) return;/.test(screen) && /return \(\) => \{\s*stale = true;\s*\};/.test(screen), true);
  eq("and a report is shown only under the days it is for", /report && report\.from === range\.from && report\.to === range\.to && !problem \? report : null/.test(screen), true);
  eq("the screen uses the server's own rule for a range", /const problem = rangeProblem\(range\.from, range\.to\);/.test(screen) && /if \(problem\) return;/.test(screen), true);
  eq("it changes nothing: it only ever reads", /method:|"POST"|"DELETE"|"PUT"/.test(screen), false);
  /* Seven columns do not fit a phone: the table scrolls, the page does not. */
  eq("the cashier table scrolls inside its own card", /\.reg-repscroll\{[^}]*overflow-x:auto/.test(css) && /<div className="reg-repscroll">\s*<table className="[^"]*reg-repwho/.test(screen), true);
  eq("the report can be read and copied, unlike the till", /\.reg-rep\{[^}]*user-select:text/.test(css), true);
  eq("printed, the buttons are left off and the report is not hidden", /@media print\{\s*\.reg\.reg-rep > \*\{display:block !important;\}/.test(css) && /\.reg-rep \.reg-repranges,[^{]*\{display:none !important;\}/.test(css), true);
}

/* ---------------------------------------------------------
   The register: the time clock.

   Employees clock in and out with a PIN of their own; the owner reads
   the hours. A timesheet is money, so what matters is what it cannot be
   made to say: hours nobody worked, a shift paid twice, a break paid,
   one store's staff on another's clock, a clerk writing their own hours.
--------------------------------------------------------- */
section("The register: the time clock");

{
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 21, h, m)).toISOString();
  const P = (over: Partial<Punch> = {}): Punch => ({ clockIn: at(9), clockOut: at(17), missed: false, breaks: [], ...over });
  const NOW = at(23);

  /* ---- Where somebody stands, and what they may do. ---- */

  eq("with no shift open, somebody is out", [stateOf(null), stateOf(P()), stateOf(P({ clockOut: null, missed: true }))], ["out", "out", "out"]);
  eq("clocked in, and not on a break, is in", stateOf(P({ clockOut: null })), "in");
  eq("a break still running is on break", [stateOf(P({ clockOut: null, breaks: [{ start: at(12), end: null }] })), stateOf(P({ clockOut: null, breaks: [{ start: at(12), end: at(12, 30) }] }))], ["break", "in"]);
  eq("what may be done follows from where they stand", [actionsFor("out"), actionsFor("in"), actionsFor("break")], [["in"], ["break", "out"], ["resume", "out"]]);

  /* ---- What a shift comes to. ---- */

  eq("in at nine and out at five is eight hours", workedMinutes(P(), NOW), 480);
  /* Breaks are unpaid. */
  eq("a break comes off", [workedMinutes(P({ breaks: [{ start: at(12), end: at(12, 30) }] }), NOW), breakMinutes(P({ breaks: [{ start: at(12), end: at(12, 30) }] }), NOW)], [450, 30]);
  eq("two breaks both come off", workedMinutes(P({ breaks: [{ start: at(11), end: at(11, 15) }, { start: at(14), end: at(14, 45) }] }), NOW), 420);
  eq("a shift still running counts up to now", workedMinutes(P({ clockOut: null }), at(12)), 180);
  eq("and a break still running comes off up to now", workedMinutes(P({ clockOut: null, breaks: [{ start: at(11), end: null }] }), at(12)), 120);
  /* A break written in by hand cannot take off more than was worked. */
  eq("only the part of a break inside the shift counts", [breakMinutes(P({ breaks: [{ start: at(8), end: at(9, 30) }] }), NOW), workedMinutes(P({ breaks: [{ start: at(6), end: at(20) }] }), NOW)], [30, 0]);
  /* Every guess at when somebody left is wrong, and a guess of sixteen
     hours is wrong expensively. */
  eq("a shift nobody clocked out of counts nothing", [workedMinutes(P({ clockOut: null, missed: true }), NOW), breakMinutes(P({ clockOut: null, missed: true, breaks: [{ start: at(12), end: null }] }), NOW)], [0, 0]);
  eq("an open shift is stale once it is longer than anybody works", [isStale(P({ clockOut: null }), at(9 + STALE_HOURS)), isStale(P({ clockOut: null }), new Date(Date.parse(at(9 + STALE_HOURS)) + 60_000).toISOString()), isStale(P(), NOW), isStale(P({ clockOut: null, missed: true }), NOW)], [false, true, false, false]);
  eq("hours read as hours and minutes", [hoursText(0), hoursText(45), hoursText(60), hoursText(450), hoursText(-5)], ["0m", "45m", "1h 00m", "7h 30m", "0m"]);
  eq("and as the decimal payroll types", [decimalHours(450), decimalHours(2295), decimalHours(0)], ["7.50", "38.25", "0.00"]);

  /* ---- A PIN. ---- */

  eq("a clock-in PIN is four to six digits", [normalizeEmployeePin("4821"), normalizeEmployeePin(" 482193 "), normalizeEmployeePin("123"), normalizeEmployeePin("1234567"), normalizeEmployeePin("12a4"), normalizeEmployeePin(""), normalizeEmployeePin(null), normalizeEmployeePin(4821)], ["4821", "482193", null, null, null, null, null, "4821"]);
  eq("guessing one is a year's work", [PIN_TRIES <= 5, PIN_LOCK_MINUTES >= 10], [true, true]);

  /* ---- A shift written by hand. ---- */

  const why = (over: Partial<{ clockIn: string; clockOut: string | null; breaks: Break[] }>) => punchProblem({ clockIn: at(9), clockOut: at(17), breaks: [], ...over }, NOW);
  eq("a plain shift can be kept", why({}), null);
  eq("it needs an end", typeof why({ clockOut: null }), "string");
  eq("and the end after the start", [typeof why({ clockOut: at(9) }), typeof why({ clockOut: at(8) })], ["string", "string"]);
  eq("nobody is paid for a shift that has not happened", [typeof why({ clockIn: at(23, 30), clockOut: at(23, 59) }), typeof punchProblem({ clockIn: at(9), clockOut: at(17), breaks: [] }, at(12))], ["string", "string"]);
  eq("one shift is at most a day", [why({ clockIn: at(0), clockOut: at(22) }), typeof punchProblem({ clockIn: at(-10), clockOut: at(15), breaks: [] }, NOW)], [null, "string"]);
  eq("a break has to be inside the shift, and end after it starts", [why({ breaks: [{ start: at(12), end: at(12, 30) }] }), typeof why({ breaks: [{ start: at(8), end: at(9, 30) }] }), typeof why({ breaks: [{ start: at(16), end: at(18) }] }), typeof why({ breaks: [{ start: at(13), end: at(12) }] }), typeof why({ breaks: [{ start: at(13), end: null }] })], [null, "string", "string", "string", "string"]);
  eq("a time that is not one is refused, not stored", [typeof why({ clockIn: "yesterday" }), typeof why({ clockOut: "later" })], ["string", "string"]);
  /* Two shifts that share any time would both be paid. */
  eq("two shifts that share time overlap", [overlaps({ clockIn: at(9), clockOut: at(17) }, { clockIn: at(16), clockOut: at(20) }, NOW), overlaps({ clockIn: at(9), clockOut: at(17) }, { clockIn: at(10), clockOut: at(11) }, NOW), overlaps({ clockIn: at(9), clockOut: null }, { clockIn: at(20), clockOut: at(21) }, NOW)], [true, true, true]);
  eq("out at five and back in at five is two shifts", [overlaps({ clockIn: at(9), clockOut: at(17) }, { clockIn: at(17), clockOut: at(20) }, NOW), overlaps({ clockIn: at(9), clockOut: at(12) }, { clockIn: at(13), clockOut: at(17) }, NOW)], [false, false]);

  /* ---- The timesheet. ---- */

  const E = (id: string, cashierId: string, date: string, over: Partial<Punch> = {}): SheetEntry => ({ id, cashierId, date, note: "", editedBy: "", ...P(over) });
  const sheet = timesheet(
    [{ id: "b", name: "Bo" }, { id: "a", name: "Ana" }, { id: "c", name: "Cy" }],
    [
      E("2", "a", "2026-12-21", { clockIn: at(13), clockOut: at(17) }),
      E("1", "a", "2026-12-21", { clockIn: at(8), clockOut: at(12), breaks: [{ start: at(10), end: at(10, 15) }] }),
      E("3", "a", "2026-12-22", { clockIn: at(33), clockOut: at(41) }),
      E("4", "b", "2026-12-21", { clockIn: at(9), clockOut: null, missed: true }),
      E("5", "b", "2026-12-21", { clockIn: at(20), clockOut: null }),
    ],
    NOW
  );
  eq("everybody on the list is on the timesheet, by name, hours or not", sheet.map((p) => [p.name, p.minutes, p.toFix]), [["Ana", 225 + 240 + 480, 0], ["Bo", 180, 1], ["Cy", 0, 0]]);
  eq("a day's shifts are in the order they were worked, and add up", [sheet[0].days.map((d) => [d.date, d.minutes, d.entries.map((e) => e.id).join("")]), sheet[0].days[0].entries[0].breakMin], [[["2026-12-21", 465, "12"], ["2026-12-22", 480, "3"]], 15]);
  eq("a shift still running says so; one never ended is to fix", sheet[1].days[0].entries.map((e) => [e.id, e.minutes, e.running, e.missed]), [["4", 0, false, true], ["5", 180, true, false]]);
  eq("the people's hours add up to their days'", sheet.every((p) => p.minutes === p.days.reduce((t, d) => t + d.minutes, 0) && p.days.every((d) => d.minutes === d.entries.reduce((t, e) => t + e.minutes, 0))), true);

  /* ---- Who may do what, and whose it is. ---- */

  const root = findRoot();
  const till = readFileSync(join(root, "app/api/register/timeclock/route.ts"), "utf8");
  const manage = readFileSync(join(root, "app/api/register/timeclock/manage/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/timeclockAdmin.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/timeclock.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/TimeClock.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261227090000_register_timeclock/migration.sql"), "utf8");
  const fn = (name: string) => {
    const from = admin.indexOf(`export async function ${name}(`);
    const next = admin.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : admin.slice(from, next < 0 ? undefined : next);
  };

  /* A clerk who could write a shift could write their own pay. */
  const verbs = manage.match(/export async function (GET|POST|DELETE|PUT|PATCH)\b/g) ?? [];
  eq("hours, PINs and the employee list ask for the owner on every verb", [verbs.length, (manage.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(manage)], [3, 3, false]);
  eq("the clock itself is anybody's who is signed in", [(till.match(/await requireSession\(request\)/g) ?? []).length, /saveEmployee|saveEntry|removeEntry|sheet\(/.test(till)], [2, false]);
  eq("the board tells a clerk names and states, never hours", /minutes|workedMinutes|timesheet/.test(fn("board")), false);

  const punch = fn("punch");
  /* One clerk login is often shared by a whole shift: who is signed in
     to the till proves nothing about whose punch it is. */
  /* The PIN is tried in one place, provePin, which the clock and the
     sign-in to ring both call: one count of wrong tries, not two. */
  const prove = fn("provePin");
  eq("a punch is for one of this store's employees who still works here", /prisma\.cashier\.findFirst\(\{ where: \{ id: cashierId, storeId, active: true \}/.test(prove), true);
  eq("and is proved by their own PIN, before anything is read or written about their shift", [prove.indexOf("verifyPassword(pin, person.pinHash)") > 0, /const proved = await provePin\(storeId, body\?\.cashierId, body\?\.pin, now\);\s*if \(!proved\.ok\) return proved;/.test(punch), punch.indexOf("await provePin(") > 0 && punch.indexOf("await provePin(") < punch.indexOf("prisma.timeEntry."), /prisma\.cashier\.|verifyPassword/.test(punch)], [true, true, true, false]);
  eq("somebody with no PIN cannot be clocked in by anybody", prove.indexOf("if (!person.pinHash) return bad(") > 0 && prove.indexOf("if (!person.pinHash) return bad(") < prove.indexOf("verifyPassword("), true);
  /* Counted on the row: memory is forgotten whenever another process
     starts, which on this host is most of the time. */
  eq("wrong tries are counted where they survive, and lock the PIN", /const fails = person\.pinFails \+ 1;\s*const locked = fails >= PIN_TRIES;/.test(prove) && /pinLockedUntil: locked \? new Date\(now\.getTime\(\) \+ PIN_LOCK_MINUTES \* 60_000\) : null/.test(prove), true);
  eq("a locked PIN is refused before it is even compared", prove.indexOf("if (person.pinLockedUntil && person.pinLockedUntil > now)") > 0 && prove.indexOf("if (person.pinLockedUntil && person.pinLockedUntil > now)") < prove.indexOf("verifyPassword("), true);
  /* A till's clock is whatever somebody set it to. */
  eq("the time of a punch is the server's, never sent", [/const now = new Date\(\);/.test(punch), /body\?\.(at|time|clockIn|clockOut|now)\b/.test(punch)], [true, false]);
  eq("what state they are in is looked up, never sent", /const open = await prisma\.timeEntry\.findFirst\(\{ where: \{ storeId, cashierId: person\.id, clockOut: null, missed: false \}/.test(punch) && !/body\?\.state/.test(punch), true);
  /* Closing it at "now" would pay for the night. */
  eq("a shift open too long is set aside for the owner, not closed at now", /if \(current && isStale\(punchOf\(current\), at\)\) \{\s*await prisma\.timeEntry\.updateMany\(\{ where: \{ id: current\.id, storeId, clockOut: null \}, data: \{ missed: true \} \}\);/.test(punch), true);
  eq("every change to a shift names it as still open", [/const stillOpen = \{ id: current\.id, storeId, clockOut: null, missed: false \};/.test(punch), (punch.match(/updateMany\(\{ where: stillOpen,/g) ?? []).length], [true, 3]);
  eq("clocking out ends a break that is still running", /const breaks = mine\.breaks\.map\(\(b\) => \(b\.end === null \? \{ \.\.\.b, end: at \} : b\)\);\s*const n = await prisma\.timeEntry\.updateMany\(\{ where: stillOpen, data: \{ clockOut: now, breaks: stored\(breaks\) \} \}\);/.test(punch), true);
  /* Both tills read before either writes: only the database can say no. */
  eq("one person is clocked in once, and the database keeps it so", /CREATE UNIQUE INDEX IF NOT EXISTS "TimeEntry_storeId_cashierId_open_key" ON "TimeEntry"\("storeId", "cashierId"\) WHERE "clockOut" IS NULL AND "missed" = false;/.test(sql) && /code === "P2002"\) return bad\(/.test(punch), true);

  eq("an employee named by the request has to be this store's", /prisma\.cashier\.findFirst\(\{ where: \{ id, storeId \}/.test(fn("saveEmployee")) && /prisma\.cashier\.updateMany\(\{ where: \{ id, storeId \}/.test(fn("saveEmployee")) && /prisma\.cashier\.findFirst\(\{ where: \{ id: cashierId, storeId \}/.test(fn("saveEntry")), true);
  eq("so does a shift", /prisma\.timeEntry\.findFirst\(\{ where: \{ id, storeId \}/.test(fn("saveEntry")) && /prisma\.timeEntry\.updateMany\(\{ where: \{ id, storeId \}, data \}\)/.test(fn("saveEntry")) && /prisma\.timeEntry\.deleteMany\(\{ where: \{ id, storeId \} \}\)/.test(fn("removeEntry")), true);
  const asks = admin.match(/prisma\.(cashier|timeEntry)\.\w+\(\{[\s\S]{0,90}/g) ?? [];
  eq("every question the time clock asks names the store", [asks.length >= 14, asks.filter((q) => !/storeId|where: stillOpen/.test(q)).map((q) => q.slice(0, 50))], [true, []]);
  eq("a PIN is stored hashed and never sent back", [/pinHash: hashPassword\(pin\)/.test(admin), /hasPin: Boolean\(/.test(admin), /pinHash: (p|r|person|e)\.pinHash\b/.test(admin), /pin(Hash)?:/.test(fn("board").replace(/pinHash: true/g, "").replace(/hasPin: Boolean\(p\.pinHash\)/g, ""))], [true, true, false, false]);
  eq("a shift written by hand uses the form's own rules, and says who wrote it", /const why = punchProblem\(draft, now\);\s*if \(why\) return bad\(why\);/.test(fn("saveEntry")) && /editedBy: editor\.slice\(0, 80\)/.test(fn("saveEntry")) && /punchProblem\(/.test(screen), true);
  eq("and is refused if it shares time with another of theirs", /const clash = near\.find\(\(n\) => overlaps\(draft,/.test(fn("saveEntry")) && /if \(clash\) return bad\(/.test(fn("saveEntry")), true);
  eq("somebody clocked in is not taken off the list with their hours left open", /if \(id && !active\) \{\s*const working = await prisma\.timeEntry\.count\(\{ where: \{ storeId, cashierId: id, clockOut: null, missed: false \} \}\);\s*if \(working\) return bad\(/.test(fn("saveEmployee")), true);
  eq("the arithmetic reaches no database and reads no clock", [/prisma|node:|\.\/server|timeclockAdmin/.test(pure), /Date\.now\(\)|new Date\(\)/.test(pure)], [false, false]);
  eq("nor does the screen reach one", /lib\/prisma|register\/server|timeclockAdmin|lib\/auth/.test(screen), false);

  /* ---- The screen. ---- */

  /* Somebody clocks in when they walk in, not when they first ring a sale. */
  const clockAt = reg.indexOf('if (office === "clock") {');
  eq("the time clock opens for everybody, before a drawer is counted", [clockAt > 0 && clockAt < reg.indexOf("if (!boot.shift) {"), /onClock=\{\(\) => setOffice\("clock"\)\}/.test(reg), /<button className="reg-link" onClick=\{onClock\}>/.test(reg)], [true, true, true]);
  eq("the owner's tabs are offered to an owner only", /\{owner && \(\s*<div className="reg-tabs reg-repranges">/.test(screen) && /\{tab === "hours" && owner && <Hours/.test(screen) && /\{tab === "staff" && owner && <Staff/.test(screen) && /owner=\{boot\.role === "OWNER"\}/.test(reg), true);
  eq("the buttons offered are the ones the rules allow", /actionsFor\(person\.state\)\.map\(/.test(screen), true);
  eq("a PIN is typed hidden, and cleared after every press", /className="reg-pin"\s+type="password"/.test(screen) && /setBusy\(false\);\s*setPin\(""\);/.test(screen), true);
  eq("deleting a shift asks first", /sure === draft\.id \? \(/.test(screen) && /Yes, delete it/.test(screen), true);

  /* ---- The migration. ---- */

  eq("the time clock migration can be run twice", /CREATE TABLE IF NOT EXISTS "TimeEntry"/.test(sql) && (sql.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length === 3 && !/ADD COLUMN "/.test(sql) && !/CREATE (UNIQUE )?INDEX "/.test(sql) && (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 2, true);
  eq("it changes nothing that is already there", /DROP |ALTER COLUMN|DELETE FROM|UPDATE "/.test(sql), false);
  eq("an employee already on file has no PIN and no wrong tries", /"pinHash" TEXT;/.test(sql) && /"pinFails" INTEGER NOT NULL DEFAULT 0;/.test(sql), true);
}

/* ---------------------------------------------------------
   The register: house accounts.

   A customer buys now and pays later. That is the store lending money,
   so what matters is what cannot happen: owing past the limit, owing for
   a sale that was voided, a payment counted twice, cash paid on a tab
   that no drawer expects, one store's customers on another's books, a
   clerk raising a limit.
--------------------------------------------------------- */
section("The register: house accounts");

{
  const E = (kind: "CHARGE" | "PAYMENT", cents: number, voided = false) => ({ kind, cents, voided });

  /* ---- What somebody owes. ---- */

  eq("what is owed is what was charged less what was paid", balanceCents([E("CHARGE", 1000), E("CHARGE", 3000), E("PAYMENT", 1500)]), 2500);
  eq("an account nothing has gone on owes nothing", balanceCents([]), 0);
  /* A voided sale's charge stays on the statement and is owed by nobody. */
  eq("a voided charge, or a payment taken back, counts for nothing", [balanceCents([E("CHARGE", 1000, true), E("CHARGE", 400)]), balanceCents([E("CHARGE", 1000), E("PAYMENT", 600, true)])], [400, 1000]);

  /* ---- What may go on an account. ---- */

  const dave = { name: "Dave", active: true, limitCents: 5000, owedCents: 4000 };
  eq("there is room up to the limit", [availableCents(5000, 4000), availableCents(5000, 5000), availableCents(5000, 6000)], [1000, 0, 0]);
  eq("no limit set is no limit, not a limit of nothing", [availableCents(0, 999_999), chargeProblem({ ...dave, limitCents: 0, owedCents: 999_999 }, 50_000)], [null, null]);
  eq("a charge that fits is taken, to the cent", [chargeProblem(dave, 1000), chargeProblem(dave, 1)], [null, null]);
  eq("a cent past the limit is refused, and says what is left", [typeof chargeProblem(dave, 1001), /\$10\.00 left/.test(chargeProblem(dave, 1001) ?? "")], ["string", true]);
  eq("at the limit, nothing more goes on", /at their limit of \$50\.00/.test(chargeProblem({ ...dave, owedCents: 5000 }, 1) ?? ""), true);
  eq("a closed account takes nothing, however much room it has", typeof chargeProblem({ ...dave, active: false, owedCents: 0 }, 100), "string");
  eq("nothing, or less, is not a charge", [typeof chargeProblem(dave, 0), typeof chargeProblem(dave, -500), typeof chargeProblem(dave, NaN)], ["string", "string", "string"]);

  /* ---- A payment. ---- */

  eq("a payment up to what is owed is taken", [paymentProblem(2500, 2500), paymentProblem(2500, 1)], [null, null]);
  /* Below nothing is the store holding a customer's money with no record
     of why — and the usual cause is a payment keyed twice. */
  eq("never more than is owed", [typeof paymentProblem(2500, 2501), typeof paymentProblem(0, 100), typeof paymentProblem(-300, 100)], ["string", "string", "string"]);
  eq("nothing is not a payment", [typeof paymentProblem(2500, 0), typeof paymentProblem(2500, -100), typeof paymentProblem(2500, NaN)], ["string", "string", "string"]);
  eq("benefits do not pay a tab", [[...PAY_KINDS], (PAY_KINDS as readonly string[]).includes("ebt")], [["cash", "card", "check"], false]);

  /* ---- What the owner types. ---- */

  eq("a limit typed as dollars is kept in cents", [limitCentsOf("50"), limitCentsOf("50.5"), limitCentsOf("$1,250.00"), limitCentsOf(75)], [5000, 5050, 125_000, 7500]);
  eq("left empty, there is no limit", [limitCentsOf(""), limitCentsOf(null), limitCentsOf(undefined), limitCentsOf("0")], [0, 0, 0, 0]);
  eq("words, a negative, or a slipped digit are not a limit", [limitCentsOf("lots"), limitCentsOf("-5"), limitCentsOf(String(MAX_ACCOUNT_CENTS / 100 + 1))], [null, null, null]);
  eq("a name is kept tidy", [accountName("  Dave   Miller "), accountName(""), accountName(null), accountName("x".repeat(90)).length], ["Dave Miller", "", "", 60]);

  /* ---- The statement. ---- */

  const rows = statement([
    { ...E("PAYMENT", 1500), at: "2026-12-03T10:00:00.000Z" },
    { ...E("CHARGE", 1000), at: "2026-12-01T10:00:00.000Z" },
    { ...E("CHARGE", 700, true), at: "2026-12-02T09:00:00.000Z" },
    { ...E("CHARGE", 3000), at: "2026-12-02T10:00:00.000Z" },
  ]);
  eq("a statement runs oldest first, with what was owed after each line", rows.map((r) => [r.entry.cents, r.owedCents]), [[1000, 1000], [700, 1000], [3000, 4000], [1500, 2500]]);
  eq("and ends at what is owed", rows[rows.length - 1].owedCents, balanceCents(rows.map((r) => r.entry)));

  /* ---- The till's arithmetic. ---- */

  /* A charge is not money: it must never be what change is made from. */
  eq("an account pays its face toward the sale, and cash the rest", settle(4500, [{ kind: "cash", cents: 2000 }, { kind: "account", cents: 3000 }]), [{ kind: "account", amountCents: 3000, tenderedCents: 3000 }, { kind: "cash", amountCents: 1500, tenderedCents: 2000 }]);
  eq("an account cannot be for more than the sale", typeof tenderProblem(500, [{ kind: "account", cents: 900 }]), "string");
  const drawer = { openingCents: 10_000, cashSalesCents: 4000, payInCents: 500, payOutCents: 300, dropCents: 2000 };
  /* Left out, an honest drawer counts over by what the customer paid. */
  eq("cash paid on an account is in the drawer", [expectedDrawerCents({ ...drawer, onAccountCashCents: 2500 }), expectedDrawerCents(drawer)], [14_700, 12_200]);

  /* ---- Who may do what, and whose it is. ---- */

  const root = findRoot();
  const till = readFileSync(join(root, "app/api/register/accounts/route.ts"), "utf8");
  const manage = readFileSync(join(root, "app/api/register/accounts/manage/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/accountAdmin.ts"), "utf8");
  const books = readFileSync(join(root, "lib/register/accountBooks.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/accounts.ts"), "utf8");
  const server = readFileSync(join(root, "lib/register/server.ts"), "utf8");
  const voidRoute = readFileSync(join(root, "app/api/register/sales/[id]/void/route.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/Accounts.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261227150000_register_accounts/migration.sql"), "utf8");
  const fn = (src: string, name: string) => {
    const from = src.indexOf(`export async function ${name}(`);
    const next = src.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : src.slice(from, next < 0 ? undefined : next);
  };

  /* A clerk who could raise a limit could lend the store's money to a friend. */
  const verbs = manage.match(/export async function (GET|POST|DELETE|PUT|PATCH)\b/g) ?? [];
  eq("opening an account, its limit, its statement and taking a payment back ask for the owner on every verb", [verbs.length, (manage.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(manage)], [3, 3, false]);
  eq("the till's half can list and take a payment, and nothing else", [(till.match(/await requireSession\(request\)/g) ?? []).length, /saveAccount|voidPayment|statementFor/.test(till)], [2, false]);
  /* There is no route that makes somebody owe money: only a sale does. */
  eq("a charge is written by saving a sale, and nowhere else", [/kind: "CHARGE"/.test(admin), (server.match(/kind: "CHARGE"/g) ?? []).length], [false, 1]);

  const sale = fn(server, "saveSale");
  eq("whose account a sale goes on has to be this store's", /prisma\.houseAccount\.findFirst\(\{ where: \{ id: accountId, storeId \}/.test(sale) && /if \(!account\) return \{ ok: false, status: 400, error: "Pick whose account this goes on\.", accountRefused: true \};/.test(sale), true);
  /* Two tills charging one account at once each read that there is room. */
  const lock = sale.indexOf('await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`');
  const room = sale.indexOf("const owed = await owedCentsOf(tx, storeId, account.id);");
  eq("the room on an account is measured behind the store's lock, inside the sale's own transaction", lock > 0 && room > lock && room < sale.indexOf("await tx.registerSale.create("), true);
  eq("with the rule the till shows, from what is owed then", /const why = chargeProblem\(\{ name: account\.name, active: account\.active, limitCents: toCents\(account\.limit\), owedCents: owed \}, onAccountCents\);\s*if \(why\) throw new AccountRefusal\(why\);/.test(sale), true);
  eq("what goes on the account is what the account paid toward the sale, never a figure sent", /const onAccountCents = settled\.filter\(\(t\) => t\.kind === "account"\)\.reduce\(\(s, t\) => s \+ t\.amountCents, 0\);/.test(sale), true);
  eq("the charge is written with the sale or not at all", /await tx\.accountEntry\.create\(\{\s*data: \{ storeId, accountId: account\.id, date, kind: "CHARGE", amount: toDollars\(onAccountCents\), saleId: id,/.test(sale) && sale.indexOf("await tx.accountEntry.create(") > sale.indexOf("await tx.registerSale.create(") && sale.indexOf("await tx.accountEntry.create(") < sale.indexOf("return made;"), true);
  eq("a refused charge stores nothing, and the till is told why", /if \(e instanceof AccountRefusal\) return \{ ok: false, status: 409, error: e\.message, accountRefused: true \};/.test(sale), true);
  eq("one sale is owed once, and the database keeps it so", /CREATE UNIQUE INDEX IF NOT EXISTS "AccountEntry_storeId_saleId_key" ON "AccountEntry"\("storeId", "saleId"\);/.test(sql), true);
  /* Billed for goods that went back on the shelf. */
  eq("voiding a sale stops it being owed, in the same breath", /await prisma\.\$transaction\(\[\s*prisma\.registerSale\.update\(\{ where: \{ id: sale\.id \}, data: \{ status: "VOID", voidedAt, voidedBy \} \}\),\s*prisma\.accountEntry\.updateMany\(\{ where: \{ storeId: session\.storeId, saleId: sale\.id, voidedAt: null \}, data: \{ voidedAt, voidedBy \} \}\),[^;]*\]\);/.test(voidRoute), true);

  const pay = fn(admin, "takePayment");
  eq("a payment is for one of this store's accounts", /prisma\.houseAccount\.findFirst\(\{ where: \{ id: accountId, storeId \}/.test(pay), true);
  eq("it carries an id of the till's, so sent twice it is one payment", /const id = recordId\(body\?\.id\);\s*if \(!id\) return bad\(/.test(pay) && /const existing = await prisma\.accountEntry\.findUnique\(\{ where: \{ id \} \}\);/.test(pay) && /repeat: true/.test(pay), true);
  eq("an id that is another store's, or another account's, is not found", /if \(existing\.storeId !== storeId \|\| existing\.accountId !== account\.id\) return bad\("Not found", 404\);/.test(pay), true);
  const payLock = pay.indexOf('await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`');
  eq("what is owed is read behind the lock that writes the payment", payLock > 0 && pay.indexOf("const owed = await owedCentsOf(tx, storeId, account.id);") > payLock && /const why = paymentProblem\(owed, cents\);\s*if \(why\) throw new Refused\(why\);/.test(pay), true);
  eq("how it was paid is one of the three, never taken as sent", /const tender = PAY_KINDS\.find\(\(k\) => k === body\?\.tender\);\s*if \(!tender\) return bad\(/.test(pay), true);
  /* Whose drawer the cash went into is looked up, like a sale's. */
  eq("a cash payment is filed against the cashier's own open shift, and needs one", /const shift = await currentShift\(storeId, who\.userId\);/.test(pay) && /if \(tender === "cash" && !shift\) return bad\(/.test(pay) && /shiftId: shift\?\.id \?\? null/.test(pay) && !/body\?\.shiftId/.test(pay), true);
  eq("the drawer is expected to hold what was paid in cash on accounts", /onAccountCashCents: s\.onAccount\.cash,/.test(fn(server, "shiftReport")) && /paymentsTaken\(storeId, \{ shiftId: shift\.id \}\)/.test(fn(server, "shiftReport")), true);

  const back = fn(admin, "voidPayment");
  eq("a payment taken back is kept and stamped, once, and only this store's", /prisma\.accountEntry\.findFirst\(\{ where: \{ id, storeId \} \}\)/.test(back) && /updateMany\(\{ where: \{ id, storeId, kind: "PAYMENT", voidedAt: null \}, data: \{ voidedAt: new Date\(\), voidedBy:/.test(back) && !/delete/.test(back), true);
  eq("a charge is not taken back here — its sale is voided", /if \(entry\.kind !== "PAYMENT"\) return bad\(/.test(back), true);
  eq("an account named by the request has to be this store's", /prisma\.houseAccount\.findFirst\(\{ where: \{ id, storeId \}/.test(fn(admin, "saveAccount")) && /prisma\.houseAccount\.updateMany\(\{ where: \{ id, storeId \}, data \}\)/.test(fn(admin, "saveAccount")) && /prisma\.houseAccount\.findFirst\(\{ where: \{ id: accountId, storeId \} \}\)/.test(fn(admin, "statementFor")), true);
  eq("one customer has one account, whatever the capitals", /name: \{ equals: name, mode: "insensitive" \}/.test(fn(admin, "saveAccount")), true);
  const asks = [...admin.matchAll(/prisma\.(houseAccount|accountEntry|registerSale)\.(findFirst|findMany|updateMany|count|groupBy)\(\{[\s\S]{0,120}/g), ...books.matchAll(/\.accountEntry\.(groupBy|findMany)\(\{[\s\S]{0,120}/g)].map((m) => m[0]);
  eq("every question the accounts ask names the store", [asks.length >= 9, asks.filter((q) => !/storeId/.test(q)).map((q) => q.slice(0, 60))], [true, []]);
  eq("what is owed leaves out what was voided, wherever it is summed", (books.match(/voidedAt: null/g) ?? []).length, 3);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|accountAdmin|accountBooks/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|accountAdmin|accountBooks|lib\/auth/.test(screen), false);

  /* ---- The till. ---- */

  eq("a store with no accounts is not offered On account", /lines\.length > 0 && boot\.houseAccounts > 0 && \(/.test(reg) && /prisma\.houseAccount\.count\(\{ where: \{ storeId, active: true \} \}\)/.test(server), true);
  eq("the till says whose account only when something went on one", /accountId: paid\.some\(\(t\) => t\.kind === "account"\) \? to\?\.id : undefined,/.test(reg), true);
  /* Left as it was, the cashier could only press "Try again" for ever. */
  eq("a refused charge comes off the sale, and the rest is paid another way", /if \(r\.body\?\.accountRefused\) \{\s*setTenders\(paid\.filter\(\(t\) => t\.kind !== "account"\)\);\s*setChargeTo\(null\);\s*setUnsaved\(null\);/.test(reg), true);
  eq("the next sale does not go on the last customer's account", (reg.match(/setChargeTo\(null\);/g) ?? []).length >= 3, true);
  eq("the picker shows who cannot take it, with the server's own rule", /const no = chargeProblem\(\{ name: a\.name, active: a\.active, limitCents: a\.limitCents, owedCents: a\.owedCents \}, chargeCents\);/.test(screen) && /disabled=\{Boolean\(no\)\}/.test(screen), true);
  eq("a slip for a charge says whose, what they owe now, and has somewhere to sign", /\{r\.account && \(/.test(reg) && /Now owes \{fmt\(r\.account\.owedCents\)\}/.test(reg) && /reg-slipsign/.test(reg), true);
  eq("a payment keeps its id until the server has it", /const \[payId, setPayId\] = useState\(\(\) => newRecordId\(\)\);/.test(screen) && /if \(!r\.ok\) return setSaid\([^\n]*\n\s*setPayId\(newRecordId\(\)\);/.test(screen), true);
  eq("the owner's parts of the screen are offered to an owner only", /\{owner && \(\s*<button className="reg-key reg-go reg-newdeal"/.test(screen) && /\{owner && lines && \(/.test(screen) && /\{owner && \(\s*<button className="reg-key" onClick=\{onChange\}>/.test(screen), true);
  eq("taking a payment back asks first", /sure === l\.id \? \(/.test(screen) && /Yes, take it back/.test(screen), true);

  /* ---- The close-out and the reports. ---- */

  const apply = fn(server, "applyToCloseOut");
  eq("a sale on a tab is on the close-out with how the day was paid", /\[day\.tenders\.account, \/house\|on account\|receivable\|\\btabs\?\\b\/i, undefined, "House accounts"\]/.test(apply), true);
  /* On Cash it would make today look like it sold more than it did. */
  eq("money paid on accounts is said, not put on the cash line", /if \(day\.onAccount\.cash \+ day\.onAccount\.card \+ day\.onAccount\.check > 0\) skipped\.push\("Payments on account"\);/.test(apply) && /const cashCents = day\.tenders\.cash - day\.payOutCents;/.test(apply), true);
  const shaped = shapeReport({ from: "2026-12-01", to: "2026-12-01", inclusive: false, days: [], cashiers: [], hours: [], departments: [], deptNames: [], items: [], refundsByCashier: [], tenders: [{ kind: "account", amount: 12.5 }, { kind: "cash", amount: 3 }], events: [], previous: { count: 0, subtotal: 0 } } as ReportInput);
  eq("the sales report counts what went on accounts", [shaped.tenders.account, shaped.tenders.cash], [1250, 300]);

  /* ---- The migration. ---- */

  eq("the accounts migration can be run twice", (sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length === 2 && !/CREATE TABLE "/.test(sql) && !/CREATE (UNIQUE )?INDEX "/.test(sql) && (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 3, true);
  eq("it changes nothing that is already there", /DROP |ALTER COLUMN|DELETE FROM|UPDATE "|ALTER TABLE "(?!HouseAccount|AccountEntry)/.test(sql), false);
  eq("a store's accounts are unique by store first", /"HouseAccount_storeId_name_key" ON "HouseAccount"\("storeId", "name"\)/.test(sql), true);
}

/* ---------------------------------------------------------
   The register: gift cards.

   A customer pays now and spends later. That is the store holding
   somebody's money, so what matters is what cannot happen: a card spent
   for more than it holds, a card spent twice by two tills, money put on
   a card that no drawer expects, a voided sale that keeps the card's
   money, one store's cards spending in another, a clerk reading the list
   of every card number.
--------------------------------------------------------- */
section("The register: gift cards");

{
  const E = (kind: "LOAD" | "REDEEM", cents: number, voided = false) => ({ kind, cents, voided });

  /* ---- What a card holds. ---- */

  eq("a card holds what was put on it less what was spent", giftBalanceCents([E("LOAD", 2500), E("REDEEM", 1000), E("LOAD", 2000), E("REDEEM", 500)]), 3000);
  eq("a load or a spend that was taken back counts for nothing", giftBalanceCents([E("LOAD", 2500), E("LOAD", 5000, true), E("REDEEM", 1000, true)]), 2500);
  eq("a card nothing happened to holds nothing", giftBalanceCents([]), 0);

  /* ---- The number on the card. ---- */

  eq("the same card typed four ways is one card", ["7000 1234", "7000-1234", "70001234", " 7000.1234 "].map(cardCode), ["70001234", "70001234", "70001234", "70001234"]);
  eq("letters are kept, as capitals", cardCode("gift-ab12"), "GIFTAB12");
  /* Three digits is a thousand guesses, and one of them is somebody's card. */
  eq("too short or too long is not a card number", [cardCode("123"), cardCode("1 2 3"), cardCode("1".repeat(25)), cardCode(""), cardCode(null), cardCode({})], ["", "", "", "", "", ""]);
  eq("a receipt names a card by its last four only", [cardTail("70001234"), cardTail("70001234").includes("7000")], ["••1234", false]);

  /* ---- Putting money on. ---- */

  const fresh = { active: true, balanceCents: 0 };
  eq("an ordinary load is fine", [loadProblem(fresh, 2500), loadProblem(fresh, MIN_LOAD_CENTS), loadProblem(fresh, MAX_LOAD_CENTS)], [null, null, null]);
  eq("nothing, less than the least, or not a number is not a load", [0, -500, 99, NaN, Infinity].map((c) => typeof loadProblem(fresh, c)), ["string", "string", "string", "string", "string"]);
  /* A slipped digit: $250.00 keyed as $2,500.00. */
  eq("one load has a most", typeof loadProblem(fresh, MAX_LOAD_CENTS + 1), "string");
  eq("and so does a card", [loadProblem({ active: true, balanceCents: MAX_CARD_CENTS - 1000 }, 1000), typeof loadProblem({ active: true, balanceCents: MAX_CARD_CENTS - 1000 }, 1001)], [null, "string"]);
  eq("nothing goes on a card that is turned off", typeof loadProblem({ active: false, balanceCents: 500 }, 1000), "string");

  /* ---- Spending. ---- */

  const held = { active: true, balanceCents: 3500 };
  eq("a card covers up to what it holds", [redeemProblem(held, 1000), redeemProblem(held, 3500)], [null, null]);
  eq("and not a cent more", [typeof redeemProblem(held, 3501), /35\.00/.test(redeemProblem(held, 5000) ?? "")], ["string", true]);
  eq("an empty card, or one below nothing, spends nothing", [typeof redeemProblem({ active: true, balanceCents: 0 }, 1), typeof redeemProblem({ active: true, balanceCents: -200 }, 1)], ["string", "string"]);
  /* "That card has $0.00 on it. Take the rest another way" sends the cashier looking for a rest that is the whole sale. */
  eq("and says so plainly", [/nothing on it/.test(redeemProblem({ active: true, balanceCents: 0 }, 500) ?? ""), /nothing on it/.test(redeemProblem({ active: true, balanceCents: -200 }, 500) ?? "")], [true, true]);
  eq("a card that is turned off spends nothing, whatever it holds", typeof redeemProblem({ active: false, balanceCents: 5000 }, 100), "string");
  eq("nothing, or not a number, is not a spend", [0, -1, NaN].map((c) => typeof redeemProblem(held, c)), ["string", "string", "string"]);

  /* ---- Taking a load back. ---- */

  eq("a load still on the card can be taken back", [unloadProblem(2500, 2500), unloadProblem(4000, 2500)], [null, null]);
  /* Otherwise the card is left below nothing, and the till owes the shelf. */
  eq("one that has been partly spent cannot", typeof unloadProblem(1500, 2500), "string");

  eq("an amount is read the way it is typed", [giftCentsOf("25"), giftCentsOf("$1,000.50"), giftCentsOf(10.1), giftCentsOf(""), giftCentsOf("abc"), giftCentsOf("0"), giftCentsOf("-5")], [2500, 100050, 1010, null, null, null, null]);

  const H = (at: string, kind: "LOAD" | "REDEEM", cents: number, voided = false) => ({ at, kind, cents, voided });
  eq("a card's history runs oldest first, each line with what it held after",
     giftHistory([H("2026-12-03T10:00:00Z", "REDEEM", 1000), H("2026-12-01T10:00:00Z", "LOAD", 2500), H("2026-12-02T10:00:00Z", "LOAD", 5000, true)]).map((r) => [r.entry.kind, r.balanceCents]),
     [["LOAD", 2500], ["LOAD", 2500], ["REDEEM", 1500]]);

  /* ---- The till's arithmetic. ---- */

  /* A card is not cash: it must never be what change is made from. */
  eq("a gift card pays its face toward the sale, and cash the rest", settle(4500, [{ kind: "cash", cents: 2000 }, { kind: "gift", cents: 3000 }]), [{ kind: "gift", amountCents: 3000, tenderedCents: 3000 }, { kind: "cash", amountCents: 1500, tenderedCents: 2000 }]);
  eq("a gift card cannot be for more than the sale", typeof tenderProblem(500, [{ kind: "gift", cents: 900 }]), "string");
  const drawer = { openingCents: 10_000, cashSalesCents: 4000, payInCents: 500, payOutCents: 300, dropCents: 2000 };
  /* Left out, an honest drawer counts over by what the card cost. */
  eq("cash that bought a gift card is in the drawer", [expectedDrawerCents({ ...drawer, giftCashCents: 2500 }), expectedDrawerCents({ ...drawer, giftCashCents: 2500, onAccountCashCents: 1000 }), expectedDrawerCents(drawer)], [14_700, 15_700, 12_200]);

  /* ---- Who may do what, and whose it is. ---- */

  const root = findRoot();
  const till = readFileSync(join(root, "app/api/register/giftcards/route.ts"), "utf8");
  const manage = readFileSync(join(root, "app/api/register/giftcards/manage/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/giftAdmin.ts"), "utf8");
  const books = readFileSync(join(root, "lib/register/giftBooks.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/giftcards.ts"), "utf8");
  const server = readFileSync(join(root, "lib/register/server.ts"), "utf8");
  const voidRoute = readFileSync(join(root, "app/api/register/sales/[id]/void/route.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/GiftCards.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261228090000_register_giftcards/migration.sql"), "utf8");
  const fn = (src: string, name: string) => {
    const from = src.indexOf(`export async function ${name}(`);
    const next = src.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : src.slice(from, next < 0 ? undefined : next);
  };

  /* The list of cards is a list of numbers that spend like cash. */
  const verbs = manage.match(/export async function (GET|POST|DELETE|PUT|PATCH)\b/g) ?? [];
  eq("the list of cards, a card's history, taking a load back and turning a card off ask for the owner on every verb", [verbs.length, (manage.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(manage)], [3, 3, false]);
  eq("the till's half can look one card up and put money on one, and nothing else", [(till.match(/await requireSession\(request\)/g) ?? []).length, /\bcards\(|voidLoad|historyFor|setCardActive/.test(till)], [2, false]);
  /* A till that could list cards could be used to find one to spend. */
  eq("a card is only ever found by its whole number", /prisma\.giftCard\.findUnique\(\{ where: \{ storeId_code: \{ storeId, code \} \}/.test(fn(admin, "lookUp")) && !/findMany|contains|startsWith/.test(fn(admin, "lookUp")), true);
  /* There is no route that spends a card: only a sale does. */
  eq("a card is spent by saving a sale, and nowhere else", [/kind: "REDEEM"/.test(admin), (server.match(/kind: "REDEEM"/g) ?? []).length], [false, 1]);

  const sale = fn(server, "saveSale");
  eq("the card a sale is paid with has to be this store's", /const code = cardCode\(body\?\.giftCode\);\s*gift = code \? await prisma\.giftCard\.findUnique\(\{ where: \{ storeId_code: \{ storeId, code \} \}/.test(sale) && /if \(!gift\) return \{ ok: false, status: 400, error: "[^"]+", giftRefused: true \};/.test(sale), true);
  /* Two tills spending one card at once each read that the money is there. */
  const lock = sale.indexOf('await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`');
  const read = sale.indexOf("const held = await giftBalanceOf(tx, storeId, gift.id);");
  eq("what a card holds is read behind the store's lock, inside the sale's own transaction", lock > 0 && read > lock && read < sale.indexOf("await tx.registerSale.create("), true);
  eq("with the rule the till shows, from what it holds then", /const why = redeemProblem\(\{ active: gift\.active, balanceCents: held \}, giftCents\);\s*if \(why\) throw new GiftRefusal\(why\);/.test(sale), true);
  eq("what comes off the card is what the card paid toward the sale, never a figure sent", /const giftCents = settled\.filter\(\(t\) => t\.kind === "gift"\)\.reduce\(\(s, t\) => s \+ t\.amountCents, 0\);/.test(sale), true);
  eq("the spend is written with the sale or not at all", /await tx\.giftCardEntry\.create\(\{\s*data: \{ storeId, cardId: gift\.id, date, kind: "REDEEM", amount: toDollars\(giftCents\), saleId: id,/.test(sale) && sale.indexOf("await tx.giftCardEntry.create(") > sale.indexOf("await tx.registerSale.create(") && sale.indexOf("await tx.giftCardEntry.create(") < sale.indexOf("return made;"), true);
  eq("a card that will not cover it stores nothing, and the till is told why", /if \(e instanceof GiftRefusal\) return \{ ok: false, status: 409, error: e\.message, giftRefused: true \};/.test(sale), true);
  eq("one sale spends a card once, and the database keeps it so", /CREATE UNIQUE INDEX IF NOT EXISTS "GiftCardEntry_storeId_saleId_key" ON "GiftCardEntry"\("storeId", "saleId"\);/.test(sql), true);
  /* The goods went back on the shelf and the card stayed empty. */
  eq("voiding a sale puts its money back on the card, in the same breath", /await prisma\.\$transaction\(\[\s*prisma\.registerSale\.update\(\{ where: \{ id: sale\.id \}, data: \{ status: "VOID", voidedAt, voidedBy \} \}\),[\s\S]*?prisma\.giftCardEntry\.updateMany\(\{ where: \{ storeId: session\.storeId, saleId: sale\.id, voidedAt: null \}, data: \{ voidedAt, voidedBy \} \}\),\s*\]\);/.test(voidRoute), true);
  eq("the till can take a gift card at all", /const KINDS: TenderKind\[\] = \[[^\]]*"gift"[^\]]*\];/.test(server), true);

  const put = fn(admin, "loadCard");
  eq("a load carries an id of the till's, so sent twice it is one load", /const id = recordId\(body\?\.id\);\s*if \(!id\) return bad\(/.test(put) && /prisma\.giftCardEntry\.findUnique\(\{ where: \{ id \}/.test(put) && /repeat: true/.test(put), true);
  eq("an id that is another store's, or another card's, is not found", /if \(existing\.storeId !== storeId \|\| existing\.card\.code !== code \|\| existing\.kind !== "LOAD"\) return bad\("Not found", 404\);/.test(put), true);
  const putLock = put.indexOf('await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`');
  /* Two tills selling the same new card would each make one. */
  eq("the card is found or made, and what it holds read, behind the lock that writes the load", putLock > 0 && put.indexOf("await tx.giftCard.findUnique({ where: { storeId_code: { storeId, code } } })") > putLock && put.indexOf("const held = await giftBalanceOf(tx, storeId, card.id);") > putLock && /const why = loadProblem\(\{ active: card\.active, balanceCents: held \}, cents\);[\s\S]{0,140}if \(why\) throw new Refused\(why\);/.test(put), true);
  eq("a new card belongs to the store that sold it", /tx\.giftCard\.create\(\{ data: \{ storeId, code \} \}\)/.test(put), true);
  eq("how it was paid for is one of the three, never taken as sent", /const tender = LOAD_KINDS\.find\(\(k\) => k === body\?\.tender\);\s*if \(!tender\) return bad\(/.test(put), true);
  /* Not EBT, and not a gift card bought with a gift card or put on a tab. */
  eq("and the three are money", [...LOAD_KINDS], ["cash", "card", "check"]);
  /* Whose drawer the cash went into is looked up, like a sale's. */
  eq("cash for a card is filed against the cashier's own open shift, and needs one", /const shift = await currentShift\(storeId, who\.userId\);/.test(put) && /if \(tender === "cash" && !shift\) return bad\(/.test(put) && /shiftId: shift\?\.id \?\? null/.test(put), true);
  eq("the drawer is expected to hold the cash that bought gift cards", /giftCashCents: s\.giftLoads\.cash,/.test(fn(server, "shiftReport")) && /giftLoadsTaken\(storeId, \{ shiftId: shift\.id \}\)/.test(fn(server, "shiftReport")), true);
  eq("a day and a shift count the same loads the same way", (server.match(/summarize\(sales, events, departments, onAccount, giftLoads\)/g) ?? []).length, 2);

  const back = fn(admin, "voidLoad");
  eq("a load taken back is kept and stamped, once, and only this store's", /prisma\.giftCardEntry\.findFirst\(\{ where: \{ id, storeId \} \}\)/.test(back) && /updateMany\(\{ where: \{ id, storeId, kind: "LOAD", voidedAt: null \}, data: \{ voidedAt: new Date\(\), voidedBy:/.test(back) && /if \(entry\.voidedAt\) return bad\(/.test(back), true);
  eq("a spend is not taken back here — its sale is voided", /if \(entry\.kind !== "LOAD"\) return bad\(/.test(back), true);
  const backLock = back.indexOf('await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`');
  /* The card could be at a till this second. */
  eq("and only while the money is still on the card, read behind the lock", backLock > 0 && back.indexOf("unloadProblem(await giftBalanceOf(tx, storeId, entry.cardId), toCents(entry.amount))") > backLock && back.indexOf("tx.giftCardEntry.updateMany(") > back.indexOf("unloadProblem("), true);
  eq("turning a card off or on touches this store's card only", /prisma\.giftCard\.updateMany\(\{ where: \{ id, storeId \}, data: \{ active: body\.active \} \}\)/.test(fn(admin, "setCardActive")) && /if \(done\.count === 0\) return bad\(/.test(fn(admin, "setCardActive")), true);
  eq("a card's history is this store's card's", /prisma\.giftCard\.findFirst\(\{ where: \{ id: cardId, storeId \} \}\)/.test(fn(admin, "historyFor")), true);
  const asks = [...admin.matchAll(/(prisma|tx)\.(giftCard|giftCardEntry|registerSale)\.(findFirst|findMany|updateMany|count|groupBy|findUnique)\(\{[\s\S]{0,120}/g), ...books.matchAll(/\.giftCardEntry\.(groupBy|findMany)\(\{[\s\S]{0,120}/g)].map((m) => m[0]);
  /* The two that ask by a load's own id are followed by a storeId comparison, checked above. */
  eq("every question the gift cards ask names the store", [asks.length >= 10, asks.filter((q) => !/storeId/.test(q) && !/giftCardEntry\.findUnique\(\{ where: \{ id \}/.test(q)).map((q) => q.slice(0, 60))], [true, []]);
  eq("what a card holds leaves out what was voided, wherever it is summed", (books.match(/voidedAt: null/g) ?? []).length, 3);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|giftAdmin|giftBooks/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|giftAdmin|giftBooks|lib\/auth/.test(screen), false);

  /* ---- The till. ---- */

  eq("a store that has sold no gift cards is not offered Gift card", /lines\.length > 0 && boot\.giftCards > 0 && \(/.test(reg) && /prisma\.giftCard\.count\(\{ where: \{ storeId \} \}\)/.test(server), true);
  eq("the till names a card only when something was paid with one", /giftCode: paid\.some\(\(t\) => t\.kind === "gift"\) \? card\?\.code : undefined,/.test(reg), true);
  /* Left as it was, the cashier could only press "Try again" for ever. */
  eq("a card that will not cover it comes off the sale, and the rest is paid another way", /if \(r\.body\?\.giftRefused\) \{\s*setTenders\(paid\.filter\(\(t\) => t\.kind !== "gift"\)\);\s*setGiftCard\(null\);\s*setUnsaved\(null\);/.test(reg), true);
  eq("the next sale is not paid with the last customer's card", (reg.match(/setGiftCard\(null\);/g) ?? []).length >= 4, true);
  /* The server takes the whole gift part of a sale from one card. */
  eq("one gift card a sale", /disabled=\{busy \|\| tenders\.some\(\(t\) => t\.kind === "gift"\)\} onClick=\{\(\) => setDialog\(\{ kind: "gift" \}\)\}/.test(reg), true);
  eq("the till takes no more from a card than it holds or than is due", /const use = card \? Math\.min\(dueCents, card\.balanceCents\) : 0;/.test(screen) && /redeemProblem\(\{ active: card\.active, balanceCents: card\.balanceCents \}, use\)/.test(screen), true);
  eq("a slip says which card, by its last four, and what is left on it", /\{r\.gift && \(/.test(reg) && /from gift card \{r\.gift\.tail\}/.test(reg) && /left on the card`/.test(reg) && /"Nothing left on the card"/.test(reg), true);
  eq("a load keeps its id until the server has it", /const \[loadId, setLoadId\] = useState\(\(\) => newRecordId\(\)\);/.test(screen) && /id: loadId, code: card\.code, cents, tender, date/.test(screen) && /setLoadId\(newRecordId\(\)\);/.test(screen), true);
  eq("the list of cards is asked for by an owner only", /useEffect\(\(\) => \{\s*if \(!owner\) return;[\s\S]{0,200}\/api\/register\/giftcards\/manage/.test(screen) && /\{owner && list && list\.length > 0 && \(/.test(screen), true);
  eq("taking a load back asks first", /sure === l\.id \? \(/.test(screen) && /Yes, take it back/.test(screen), true);

  /* ---- The close-out and the reports. ---- */

  const apply = fn(server, "applyToCloseOut");
  eq("a sale paid with a gift card is on the close-out with how the day was paid", /\[day\.tenders\.gift, \/gift\/i, undefined, "Gift cards"\],/.test(apply), true);
  /* On Cash it would make today look like it sold more than it did. */
  eq("money put on gift cards is said, not put on the cash line", /if \(day\.giftLoads\.cash \+ day\.giftLoads\.card \+ day\.giftLoads\.check > 0\) skipped\.push\("Gift cards sold"\);/.test(apply), true);
  const shaped = shapeReport({ from: "2026-12-01", to: "2026-12-01", inclusive: false, days: [], cashiers: [], hours: [], departments: [], deptNames: [], items: [], refundsByCashier: [], tenders: [{ kind: "gift", amount: 12.5 }, { kind: "cash", amount: 3 }], events: [], previous: { count: 0, subtotal: 0 } } as ReportInput);
  eq("the sales report counts what gift cards paid", [shaped.tenders.gift, shaped.tenders.cash], [1250, 300]);

  /* ---- The migration. ---- */

  eq("the gift card migration can be run twice", (sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length === 2 && !/CREATE TABLE "/.test(sql) && (sql.match(/INDEX IF NOT EXISTS/g) ?? []).length === 5 && !/CREATE (UNIQUE )?INDEX "/.test(sql) && (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 3, true);
  eq("it changes nothing that is already there", /DROP |ALTER COLUMN|DELETE FROM|UPDATE "|ALTER TABLE "(?!GiftCard|GiftCardEntry)/.test(sql), false);
  eq("a store's card numbers are unique by store first", /"GiftCard_storeId_code_key" ON "GiftCard"\("storeId", "code"\)/.test(sql), true);
}

/* ---------------------------------------------------------
   The register: tag-alongs.

   A charge that rings with an item every time — a bottle deposit, a bag
   fee. It is money the store has to collect and often has to hand on,
   so what matters is what cannot happen: an item sold without it, one
   charged twice, a deposit kept when the bottle comes back, a discount
   taken off a deposit, one store's cola ringing another store's fee, a
   clerk deciding what carries one.
--------------------------------------------------------- */
section("The register: tag-alongs");

{
  const line = (key: string, itemId: string | null, extra: Partial<CartLine> = {}): CartLine => ({ key, description: key, departmentId: "d1", itemId, upc: "", qty: 1, unitCents: 249, taxClass: "STANDARD", negative: false, restricted: true, ...extra });
  const deposit: TagItem = { id: "dep", upc: "TAG-1", description: "Bottle deposit", unitCents: 5, departmentId: "d9", taxClass: "EXEMPT", negative: false };
  const links: TagLinks = { of: { cola: "dep", water: "dep", loop: "loop", ghost: "gone", free: "zero" }, items: { dep: deposit, loop: { ...deposit, id: "loop" }, zero: { ...deposit, id: "zero", unitCents: 0 } } };
  const built = withTagAlongs([line("a", "cola", { qty: 6 }), line("b", "milk"), line("c", null)], links);

  /* ---- What goes on the sale. ---- */

  eq("an item that carries a charge gets it, straight after itself", built.map((l) => l.key), ["a", "a+tag", "b", "c"]);
  eq("at the item's own quantity and the charge's own price", [built[1].qty, built[1].unitCents, built[1].itemId, built[1].description], [6, 5, "dep", "Bottle deposit"]);
  eq("filed and taxed as the charge is, not as the item", [built[1].departmentId, built[1].taxClass], ["d9", "EXEMPT"]);
  eq("and it says which line it rides on", built[1].tagOf, "a");
  eq("an item that carries none, and a line with no item, get none", built.filter((l) => l.tagOf).length, 1);
  /* The cola asked for ID if it had to; the deposit must not ask again, or the till has no way to answer. */
  eq("a tag line never asks for ID", [built[1].restricted, (built[1] as TagLine).minAge], [false, 0]);
  /* A till that held, resumed or made up a tag line. */
  eq("tag lines that came in are thrown away and built again", withTagAlongs([line("a", "cola"), line("x", "dep", { tagOf: "a", unitCents: 0, qty: 40 }), line("y", "dep", { tagOf: "nothing" })], links).map((l) => [l.key, l.qty, l.unitCents]), [["a", 1, 249], ["a+tag", 1, 5]]);
  eq("so running it twice is running it once", withTagAlongs(built, links), built);
  eq("the deposit rung by hand is an ordinary line and stays", withTagAlongs([line("h", "dep", { unitCents: 5 })], links).map((l) => [l.key, l.tagOf]), [["h", undefined]]);
  /* The bottle comes back, the deposit goes back. */
  eq("a returned item returns its charge", withTagAlongs([line("r", "cola", { refund: true })], links)[1].refund, true);
  eq("an item rung without tax takes its charge with it", [withTagAlongs([line("n", "cola", { noTax: true })], links)[1].noTax, built[1].noTax], [true, undefined]);
  /* Money off is off the goods. */
  eq("a discount or a deal on the item is not on its charge", (() => { const t = withTagAlongs([line("d", "cola", { discountCents: 100, dealCents: 50, dealName: "2 for $4" })], links)[1]; return [t.discountCents, t.dealCents, t.dealName]; })(), [undefined, undefined, undefined]);
  eq("a charge with no price, one that is gone, and one that points at itself ring nothing", withTagAlongs([line("f", "free"), line("g", "ghost"), line("l", "loop")], links).map((l) => l.key), ["f", "g", "l"]);
  eq("a store with no tag-alongs is left exactly as it was", [withTagAlongs([line("a", "cola")], NO_TAGS).length, withTagAlongs([line("a", "cola")], null).length, withTagAlongs([line("a", "cola")], undefined).length], [1, 1, 1]);
  eq("what the charges on a sale come to", [tagAlongCents(built), tagAlongCents(withTagAlongs([line("a", "cola", { qty: 2 }), line("r", "water", { refund: true })], links)), tagAlongCents([line("a", "cola")])], [30, 5, 0]);
  /* The whole point: priced with the same code as everything else. */
  eq("the deposit is in the total and, filed exempt, not in the tax", (() => { const t = cartTotals(built, { standard: 6, food: 0 }, false); return [t.subtotalCents, t.taxCents, t.totalCents]; })(), [6 * 249 + 249 + 249 + 30, Math.round((8 * 249 * 6) / 100), 8 * 249 + 30 + Math.round((8 * 249 * 6) / 100)]);

  /* ---- What may be a charge, and what may carry one. ---- */

  const fee: TagCandidate = { id: "dep", active: true, unitCents: 5, hasTag: false, isTag: false, negative: false, minAge: 0 };
  eq("an ordinary priced item can be a charge", [feeProblem(fee), feeProblem({ ...fee, unitCents: MAX_TAG_CENTS })], [null, null]);
  eq("not one switched off, with no price, or priced past the most", [typeof feeProblem({ ...fee, active: false }), typeof feeProblem({ ...fee, unitCents: 0 }), typeof feeProblem({ ...fee, unitCents: MAX_TAG_CENTS + 1 })], ["string", "string", "string"]);
  /* A deposit on a deposit: nobody could say where it stops. */
  eq("not one that carries a charge itself", typeof feeProblem({ ...fee, hasTag: true }), "string");
  /* Under Lottery Paidout it would come OFF every sale. */
  eq("not money going out, and not something that needs ID", [typeof feeProblem({ ...fee, negative: true }), typeof feeProblem({ ...fee, minAge: 21 })], ["string", "string"]);
  eq("an item can carry a good charge", linkProblem({ id: "cola", isTag: false }, fee), null);
  eq("not itself, and not if it is a charge on other things", [typeof linkProblem({ id: "dep", isTag: false }, fee), typeof linkProblem({ id: "bag", isTag: true }, fee)], ["string", "string"]);
  eq("and only a charge that is one", typeof linkProblem({ id: "cola", isTag: false }, { ...fee, active: false }), "string");
  eq("a name is one tidy line", [tagName("  Bottle   deposit \n"), tagName("x".repeat(90)).length, tagName(5), tagName(null)], ["Bottle deposit", 60, "", ""]);
  eq("an amount is read the way it is typed, up to the most", [tagCentsOf("0.05"), tagCentsOf("$1.50"), tagCentsOf(0.1), tagCentsOf("100"), tagCentsOf("100.01"), tagCentsOf("0"), tagCentsOf("-1"), tagCentsOf("five"), tagCentsOf("")], [5, 150, 10, 10_000, null, null, null, null, null]);

  /* ---- Who may do what, and whose it is. ---- */

  const root = findRoot();
  const route = readFileSync(join(root, "app/api/register/tagalongs/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/tagAdmin.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/tagalong.ts"), "utf8");
  const server = readFileSync(join(root, "lib/register/server.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/TagAlongs.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261228150000_register_tagalongs/migration.sql"), "utf8");
  const fn = (src: string, name: string) => {
    const from = src.search(new RegExp(`(export )?async function ${name}\\(`));
    const next = src.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : src.slice(from, next < 0 ? undefined : next);
  };

  /* A charge is a price, and which items carry it is the price book. */
  const verbs = route.match(/export async function (GET|POST|PUT|DELETE|PATCH)\b/g) ?? [];
  eq("making a charge, changing one, and saying what carries it ask for the owner on every verb", [verbs.length, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [4, 4, false]);

  const sale = fn(server, "saveSale");
  /* The lock. Everything on the screen is a courtesy; this is what puts the deposit on. */
  eq("the server puts the charges on itself, before the sale is priced", /const lines = applyDeals\(withTagAlongs\((rung|atLevel\(rung, level\)), tagLinks\), deals, date\);/.test(sale) && sale.search(/withTagAlongs\((rung|atLevel\(rung, level\)), tagLinks\)/) < sale.indexOf("const totals = cartTotals(lines"), true);
  eq("from the store's own links, for the items it has proved are the store's", /const tagLinks = await tagLinksFor\(storeId, itemIds\);/.test(sale) && sale.indexOf("await tagLinksFor(storeId, itemIds)") > sale.indexOf("if (items.length !== itemIds.length) return refuse("), true);
  /* Sent as well as built, the customer pays the deposit twice. */
  eq("a tag line that was sent is not read", /for \(const \[i, l\] of rawLines\.entries\(\)\) \{[\s\S]{0,260}if \(l\.tagOf\) continue;/.test(sale), true);
  eq("a sale of nothing but tag lines is no sale", /if \(rung\.length === 0\) return refuse\("Nothing has been rung\."\);/.test(sale), true);
  eq("a line that rode along is stored as one, so a return can tell", /tagAlong: Boolean\(l\.tagOf\),/.test(sale), true);

  const linksFor = fn(server, "tagLinksFor");
  /* The link is a plain foreign key: Postgres will point one store's cola at another's deposit. */
  eq("which items carry a charge is asked of this store", /prisma\.item\.findMany\(\{\s*where: \{ storeId, tagAlongId: \{ not: null \}/.test(linksFor), true);
  eq("and the charge itself has to be this store's, and switched on", /prisma\.item\.findMany\(\{ where: \{ storeId, id: \{ in: tagIds \}, active: true \}, select: ITEM \}\)/.test(linksFor), true);
  eq("an item whose charge was not found rings nothing", /if \(c\.tagAlongId && links\.items\[c\.tagAlongId\]\) links\.of\[c\.id\] = c\.tagAlongId;/.test(linksFor), true);
  eq("the charge is taxed by its department, in use or not, as a sale would", /prisma\.department\.findMany\(\{ where: \{ storeId, id: \{ in: deptIds \} \} \}\)/.test(linksFor), true);
  /* Two copies of the rule would drift, and the till would be refused its own total. */
  eq("the till is handed the same links the server prices with", (server.match(/tagLinksFor\(storeId(, itemIds)?\)/g) ?? []).length === 2 && /\n    tagLinksFor\(storeId\),\n/.test(fn(server, "bootFor")) && /\n    tagAlongs,\n/.test(fn(server, "bootFor")), true);

  const link = fn(admin, "linkItems");
  eq("a charge named by the request has to be this store's", /const charge = await candidate\(storeId, chargeId\);\s*if \(!charge\) return bad\("[^"]+", 404\);/.test(link) && /prisma\.item\.findFirst\(\{ where: \{ id, storeId \}, include: \{ department: true \} \}\)/.test(fn(admin, "candidate")), true);
  eq("and fit to be one, by the rule the screen shows", /const why = feeProblem\(charge\);\s*if \(why\) return bad\(why, 409\);/.test(link), true);
  eq("the items it goes on are looked up in this store", /prisma\.item\.findMany\(\{\s*where: \{ storeId, active: true, \.\.\.\(departmentId \? \{ departmentId \} : \{ id: \{ in: ids \} \}\) \},/.test(link), true);
  eq("a department named by the request has to be this store's", /prisma\.department\.findFirst\(\{ where: \{ id: departmentId, storeId \}, select: \{ id: true \} \}\);\s*if \(!dept\) return bad\(/.test(link), true);
  eq("an item that is a charge itself is left alone", /linkProblem\(\{ id: i\.id, isTag: chargeIds\.has\(i\.id\) \|\| i\.upc\.startsWith\(TAG_CODE\) \}, charge\) === null/.test(link) && /chargeIds\.add\(charge\.id\);/.test(link), true);
  eq("the write names the store again", /prisma\.item\.updateMany\(\{ where: \{ storeId, id: \{ in: can \} \}, data: \{ tagAlongId: charge\.id \} \}\)/.test(link), true);
  eq("one request tags so many items and no more", /if \(ids\.length > MAX_LINK_ITEMS\) return bad\(/.test(link) && Number(/export const MAX_LINK_ITEMS = (\d+);/.exec(admin)?.[1] ?? Infinity) <= 1000, true);
  eq("taking a charge off touches only this store's items that carry that charge", /prisma\.item\.updateMany\(\{\s*where: \{ storeId, tagAlongId: chargeId, \.\.\.\(body\?\.all === true \? \{\} : \{ id: \{ in: ids \} \}\) \},\s*data: \{ tagAlongId: null \},/.test(fn(admin, "unlinkItems")), true);

  const save = fn(admin, "saveCharge");
  eq("a charge that is changed has to be this store's", /prisma\.item\.findFirst\(\{ where: \{ id, storeId \} \}\);\s*if \(!item\) return bad\("[^"]+", 404\);/.test(save) && /prisma\.item\.updateMany\(\{ where: \{ id, storeId \}, data: \{ description: name, retailPrice: newPrice \} \}\)/.test(save), true);
  eq("a new one is filed under a department of this store that is in use", /prisma\.department\.findFirst\(\{ where: \{ id: departmentId, storeId, active: true \} \}\)/.test(save), true);
  eq("never one that takes money off a sale or asks for ID", /if \(dept\.negative\) return bad\(/.test(save) && /if \(minAgeFor\(dept\.name\) > 0\) return bad\(/.test(save), true);
  eq("its price is one a tag-along can be", /const cents = tagCentsOf\(body\?\.price\);/.test(save) && /if \(cents === null\) return bad\(/.test(save), true);
  /* "Since when is the deposit 10¢" has to be answerable, like any price. */
  eq("a new price leaves a dated row, like any other", (save.match(/priceChange\.create\(/g) ?? []).length, 2);
  eq("it is made with a code no scanner reads, in this store", /data: \{ storeId, upc: `\$\{TAG_CODE\}\$\{randomBytes\(5\)\.toString\("hex"\)\.toUpperCase\(\)\}`,/.test(save) && /export const TAG_CODE = "TAG-";/.test(admin), true);
  eq("switching one off or on touches this store's item only", /prisma\.item\.updateMany\(\{ where: \{ id, storeId \}, data: \{ active: body\.active \} \}\)/.test(fn(admin, "setChargeActive")) && /if \(done\.count === 0\) return bad\(/.test(fn(admin, "setChargeActive")), true);
  const asks = [...admin.matchAll(/(prisma|tx)\.(item|department|priceChange)\.(findFirst|findMany|updateMany|count|groupBy|create)\(\{(?=([^\n]{0,140}\n?[^\n]{0,90}))/g)].map((m) => m[0] + m[4]);
  eq("every question the tag-alongs ask names the store", [asks.length >= 14, asks.filter((q) => !/storeId/.test(q)).map((q) => q.slice(0, 60))], [true, []]);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|tagAdmin/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|tagAdmin|lib\/auth|node:/.test(screen), false);

  /* ---- The till. ---- */

  eq("the till builds the sale's charges the way the server does, from what was rung", /const lines = useMemo\(\(\) => applyDeals\(withTagAlongs\((rung|atLevel\(rung, level\)), tagLinks\), deals \?\? \[\], date\), \[rung, (level, )?tagLinks, deals, date\]\);/.test(reg), true);
  eq("it does not send them", /lines: lines\.filter\(\(l\) => !l\.tagOf\)\.map\(\(l\) => \(\{\s*description: l\.description,/.test(reg), true);
  eq("nor hold them", /totalCents: totals\.totalCents, lines: lines\.filter\(\(l\) => !l\.tagOf\) \}\)/.test(reg), true);
  /* A percentage off the sale would otherwise be worked on the deposits too, and then not given. */
  eq("money off is worked on the goods only", /<Discount[\s\S]{0,220}lines=\{lines\.filter\(\(l\) => !l\.tagOf\)\}/.test(reg), true);
  /* The receipt has the deposit as a line; the item brings its own back. Both would hand it back twice. */
  eq("a receipt brought back as a return does not bring its tag lines too", /\.filter\(\(l\) => !l\.refund && l\.amount > 0 && !l\.tagAlong\)/.test(reg), true);
  eq("a tag line cannot be tapped, so it cannot be removed or changed on its own", /onClick=\{l\.tagOf \? undefined : \(\) => setSelected\(selected === l\.key \? null : l\.key\)\}/.test(reg), true);
  eq("six bottles are six items, not twelve", /lines\.reduce\(\(n, l\) => \(l\.tagOf \? n : n \+ l\.qty\), 0\)/.test(reg), true);
  eq("the tag-alongs screen is the owner's, and the till fetches its links again after a change", /if \(office === "tags" && boot\.role === "OWNER"\) \{/.test(reg) && /onChanged=\{\(\) => void loadBoot\(\)\}/.test(reg.slice(reg.indexOf("<TagAlongs"), reg.indexOf("/>", reg.indexOf("<TagAlongs")))), true);
  eq("taking a charge off everything asks first", /sure \? \(/.test(screen) && /Yes, take it off all/.test(screen), true);

  /* ---- The migration. ---- */

  eq("the tag-along migration can be run twice", (sql.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length === 2 && !/ADD COLUMN "/.test(sql) && /CREATE INDEX IF NOT EXISTS/.test(sql) && !/CREATE (UNIQUE )?INDEX "/.test(sql) && (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 1, true);
  /* A default that is a constant does not rewrite a table the till is writing to. */
  eq("what it adds is empty or a constant, so nothing on file changes", /"tagAlongId" TEXT;/.test(sql) && /"tagAlong" BOOLEAN NOT NULL DEFAULT false;/.test(sql) && !/DROP |ALTER COLUMN|DELETE FROM|UPDATE "|CREATE TABLE/.test(sql), true);
  eq("removing a charge from the price book takes it off its items, not the items with it", /FOREIGN KEY \("tagAlongId"\) REFERENCES "Item"\("id"\) ON DELETE SET NULL/.test(sql), true);
}

/* ---------------------------------------------------------
   The register: price levels.

   A second price list — wholesale, staff. It is money off for whoever
   the cashier says is entitled to it, so what matters is what cannot
   happen: a price the store did not set, a level used without the
   manager it takes, a level's price kept by a sale that is no longer on
   the level, a deal stacked on a special price, one store's wholesale
   price ringing in another, a clerk writing a price list.
--------------------------------------------------------- */
section("The register: price levels");

{
  const line = (key: string, itemId: string | null, extra: Partial<CartLine> = {}): CartLine => ({ key, description: key, departmentId: "d1", itemId, upc: "", qty: 1, unitCents: 249, taxClass: "STANDARD", negative: false, restricted: false, ...extra });
  const ws: PriceLevel = { id: "ws", name: "Wholesale", clerkOk: false, prices: { cola: 195, crisps: 300, free: 0, half: 1.5, silly: MAX_LEVEL_CENTS + 1 } };
  const staff: PriceLevel = { ...ws, id: "st", name: "Staff", clerkOk: true };
  const rung = [line("a", "cola", { qty: 3 }), line("b", "milk"), line("c", null)];
  const on = atLevel(rung, ws);

  /* ---- What a level does to a sale. ---- */

  eq("an item the level prices rings at the level's price", [on[0].unitCents, on[0].levelName, on[0].shelfCents], [195, "Wholesale", 249]);
  eq("everything else is left exactly as it was rung", [on[1], on[2]], [rung[1], rung[2]]);
  eq("no level, and nothing changes", [atLevel(rung, null), atLevel(rung, undefined)], [rung, rung]);
  eq("a level can be dearer than the shelf", atLevel([line("d", "crisps")], ws)[0].unitCents, 300);
  /* A level's list is the store's; these would each be a price nobody meant. */
  eq("a price of nothing, a fraction of a cent or past the most is no price", atLevel([line("f", "free"), line("h", "half"), line("s", "silly")], ws).map((l) => [l.unitCents, l.levelName]), [[249, undefined], [249, undefined], [249, undefined]]);
  eq("a name that is only on the list's prototype is not an item", levelCents(ws, line("p", "toString")), null);
  /* What comes back is what was paid, and the receipt says what that was. */
  eq("a return is not re-priced", atLevel([line("r", "cola", { refund: true })], ws)[0], line("r", "cola", { refund: true }));
  eq("nor a paidout, nor a tag-along", atLevel([line("n", "cola", { negative: true }), line("t", "cola", { tagOf: "a" })], ws).map((l) => l.unitCents), [249, 249]);
  eq("the level is applied afresh: twice is once", atLevel(on, ws), on);
  eq("switching it off puts every price back", atLevel(on, null), rung);
  eq("changing level re-prices from the shelf, not from the last level", atLevel(on, { ...ws, name: "Other", prices: { cola: 220 } }).map((l) => [l.unitCents, l.shelfCents, l.levelName])[0], [220, 249, "Other"]);
  /* A line that arrives SAYING it is on a level. */
  eq("a level a line only claims counts for nothing", atLevel([line("x", "milk", { levelName: "Wholesale" })], ws)[0], line("x", "milk"));
  eq("a claimed level with a shelf price beside it goes back to that shelf price", atLevel([line("y", "milk", { levelName: "Wholesale", shelfCents: 419, unitCents: 1 })], null)[0].unitCents, 419);
  eq("a discount already on the line is held to what the line now comes to", [atLevel([line("z", "cola", { discountCents: 249 })], ws)[0].discountCents, atLevel([line("z", "cola", { discountCents: 20 })], ws)[0].discountCents], [195, 20]);
  eq("whether a level priced anything", [onLevel(on), onLevel(atLevel([line("b", "milk")], ws)), onLevel(rung)], [true, false, false]);
  eq("and what it took off the shelf prices", [levelSavingCents(on), levelSavingCents(atLevel([line("d", "crisps", { qty: 2 })], ws)), levelSavingCents(rung)], [3 * 54, -102, 0]);
  eq("the sale is totalled at the level's prices by the same code as any other", cartTotals(on, { standard: 6, food: 0 }, false).subtotalCents, 3 * 195 + 249 + 249);

  /* A special price is the whole of what that customer was promised. */
  const twoFor: Deal = { id: "d", name: "2 for $3", kind: "PRICE", buyQty: 2, priceCents: 300, getQty: 1, percentOff: 100, startDate: "2026-01-01", endDate: "2026-12-31", itemIds: ["cola"] };
  eq("a deal is not stacked on a level's price", [applyDeals(atLevel([line("a", "cola", { qty: 2 })], ws), [twoFor], "2026-06-01")[0].dealCents ?? 0, applyDeals([line("a", "cola", { qty: 2 })], [twoFor], "2026-06-01")[0].dealCents], [0, 198]);

  /* ---- Who may use one. ---- */

  eq("a level takes a manager unless the owner said cashiers may use it", [levelTakesManager(ws, on), levelTakesManager(staff, atLevel(rung, staff))], [true, false]);
  eq("but only when it priced something", [levelTakesManager(ws, atLevel([line("b", "milk")], ws)), levelTakesManager(null, rung), levelTakesManager(undefined, on)], [false, false, false]);

  /* ---- What can be on a list. ---- */

  eq("an ordinary item can be priced on a level", levelItemProblem({ active: true, isTag: false, negative: false }), null);
  eq("not one switched off, a tag-along, or money going out", [typeof levelItemProblem({ active: false, isTag: false, negative: false }), typeof levelItemProblem({ active: true, isTag: true, negative: false }), typeof levelItemProblem({ active: true, isTag: false, negative: true })], ["string", "string", "string"]);
  eq("a name is one short line", [levelNameOf("  Whole   sale \n"), levelNameOf("x".repeat(60)).length, levelNameOf(7), levelNameOf(null)], ["Whole sale", 24, "", ""]);
  eq("a price is read the way it is typed, up to the most", [levelCentsOf("21.50"), levelCentsOf("$1,021.50"), levelCentsOf(0.1), levelCentsOf("0"), levelCentsOf("-1"), levelCentsOf("five"), levelCentsOf(""), levelCentsOf(String(MAX_LEVEL_CENTS / 100)), levelCentsOf(String(MAX_LEVEL_CENTS / 100 + 0.01))], [2150, 102150, 10, null, null, null, null, MAX_LEVEL_CENTS, null]);
  eq("a store has a handful of levels and a level a bounded list", [MAX_LEVELS <= 6, MAX_LEVEL_ITEMS <= 1000], [true, true]);

  /* ---- The server. ---- */

  const root = findRoot();
  const route = readFileSync(join(root, "app/api/register/levels/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/levelAdmin.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/levels.ts"), "utf8");
  const server = readFileSync(join(root, "lib/register/server.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/PriceLevels.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261229090000_register_pricelevels/migration.sql"), "utf8");
  const fn = (src: string, name: string) => {
    const from = src.search(new RegExp(`(export )?async function ${name}\\(`));
    const next = src.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : src.slice(from, next < 0 ? undefined : next);
  };

  /* This is the price book. A clerk who could write a level could sell anything at any price. */
  const verbs = route.match(/export async function (GET|POST|PUT|DELETE|PATCH)\b/g) ?? [];
  eq("making a level, and pricing an item on one, ask for the owner on every verb", [verbs.length, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [4, 4, false]);

  const sale = fn(server, "saveSale");
  /* The lock: which level is all the till says. */
  eq("the server prices the sale on the level itself, before tag-alongs, deals and totals", /const lines = applyDeals\(withTagAlongs\(atLevel\(rung, level\), tagLinks\), deals, date\);/.test(sale) && sale.indexOf("atLevel(rung, level)") < sale.indexOf("const totals = cartTotals(lines"), true);
  eq("from the store's own levels, in use, for the items it has proved are the store's", /const level = levelId \? \(await levelsFor\(storeId, itemIds\)\)\.find\(\(l\) => l\.id === levelId\) \?\? null : null;/.test(sale) && sale.indexOf("await levelsFor(storeId, itemIds)") > sale.indexOf("if (items.length !== itemIds.length) return refuse("), true);
  /* Rung at shelf prices instead, the customer is charged more than the total they were just told. */
  eq("a level that is not there any more refuses the sale rather than ringing it some other way", /if \(levelId && !level\) \{\s*return \{ ok: false, status: 409, error: "[^"]+", repriced: true \};/.test(sale), true);
  eq("nothing a line says about a level is read from the request", /levelName: l\.|shelfCents: l\.|levelName: String|shelfCents: Number/.test(sale.slice(0, sale.indexOf("const lines = applyDeals("))), false);
  eq("a sale on a level takes a manager, decided from the lines the server built", /const gate = needsManager\(lines, store\.rates\) \?\? \(levelTakesManager\(level, lines\) \? \("level" as const\) : null\);/.test(sale) && /level: "That price level takes a manager\.",/.test(server), true);
  eq("the level is written on the sale by the name it had, only when it priced something", /priceLevel: level && onLevel\(lines\) \? level\.name : "",/.test(sale), true);
  eq("and what a line would have cost is taken from the price book, not from the till", /shelfPrice: l\.levelName \? toDollars\(toCents\(itemById\.get\(l\.itemId \?\? ""\)\?\.retailPrice \?\? 0\) \|\| \(l\.shelfCents \?\? l\.unitCents\)\) : null,/.test(sale), true);

  const lf = fn(server, "levelsFor");
  eq("the levels are asked of this store, and only the ones in use", /prisma\.priceLevel\.findMany\(\{ where: \{ storeId, active: true \}, orderBy: \{ createdAt: "asc" \} \}\)/.test(lf), true);
  /* A price row hangs off its level by a plain foreign key. */
  eq("their prices are asked of this store too, not only of the level", /where: \{ storeId, levelId: \{ in: levels\.map\(\(l\) => l\.id\) \}, \.\.\.\(itemIds \? \{ itemId: \{ in: itemIds \} \} : \{\}\) \},/.test(lf), true);
  /* Two copies of the rule would drift, and the till would be refused its own total. */
  eq("the till is handed the same levels the server prices with", (server.match(/levelsFor\(storeId(, itemIds)?\)/g) ?? []).length === 2 && /levelsFor\(storeId\),\n  \]\);/.test(fn(server, "bootFor")) && /\n    levels,\n/.test(fn(server, "bootFor")), true);

  /* Kept at the level's price, a held sale comes back cheap with nothing
     to say why, and is rung that way with no manager asked. */
  const hold = fn(server, "saveHold");
  eq("a held line that was on a level is parked at its shelf price, with the level's name", /unitCents: Math\.round\(Number\(typeof l\.levelName === "string" && l\.levelName && Number\.isFinite\(Number\(l\.shelfCents\)\) \? l\.shelfCents : l\.unitCents\)\) \|\| 0,/.test(hold) && /\.\.\.\(typeof l\.levelName === "string" && l\.levelName \? \{ levelName: l\.levelName\.slice\(0, 24\) \} : \{\}\),/.test(hold) && !/shelfCents:/.test(hold), true);

  /* ---- The owner's half. ---- */

  const setP = fn(admin, "setLevelPrice");
  eq("a level named by the request has to be this store's", /prisma\.priceLevel\.findFirst\(\{ where: \{ id: levelId, storeId \}, select: \{ id: true \} \}\)/.test(setP) && /if \(!level\) return bad\("[^"]+", 404\);/.test(setP), true);
  eq("and so does the item", /prisma\.item\.findFirst\(\{ where: \{ id: itemId, storeId \}, include: \{ department: true \} \}\)/.test(setP) && /if \(!item\) return bad\("[^"]+", 404\);/.test(setP), true);
  eq("what may be priced is decided by the rule the screen shows", /const why = levelItemProblem\(\{ active: item\.active, isTag: carried > 0 \|\| item\.upc\.startsWith\(TAG_CODE\), negative: Boolean\(item\.department\?\.negative\) \}\);\s*if \(why\) return bad\(why, 409\);/.test(setP), true);
  eq("the price has to be one a level can hold", /const cents = levelCentsOf\(body\?\.price\);\s*if \(cents === null\) return bad\(/.test(setP), true);
  eq("the row is written under the store's own key", /where: \{ storeId_levelId_itemId: \{ storeId, levelId: level\.id, itemId: item\.id \} \},/.test(setP) && /create: \{ storeId, levelId: level\.id, itemId: item\.id, price: toDollars\(cents\)/.test(setP), true);
  eq("a level's list is bounded", /if \(count >= MAX_LEVEL_ITEMS\) return bad\(/.test(setP), true);
  /* PriceChange is the SHELF price's history, and an invoice's cost change waits for as long as it is the item's newest row there. */
  eq("a level price writes nothing into the shelf price's history", /priceChange/.test(admin.replace(/\/\*[\s\S]*?\*\//g, "")), false);
  eq("taking a price off touches this store's row for that level and item only", /prisma\.itemLevelPrice\.deleteMany\(\{ where: \{ storeId, levelId, itemId \} \}\)/.test(fn(admin, "removeLevelPrice")), true);
  const saveL = fn(admin, "saveLevel");
  eq("a level that is changed has to be this store's", /prisma\.priceLevel\.updateMany\(\{ where: \{ id, storeId \}, data: \{ name,/.test(saveL) && /if \(done\.count === 0\) return bad\("[^"]+", 404\);/.test(saveL), true);
  eq("a store makes so many levels and no more", /const have = await prisma\.priceLevel\.count\(\{ where: \{ storeId \} \}\);\s*if \(have >= MAX_LEVELS\) return bad\(/.test(saveL), true);
  /* The safe side is the default: nobody ticked a box to make a price list a manager's. */
  eq("a new level takes a manager unless the owner says otherwise", /data: \{ storeId, name, clerkOk: body\?\.clerkOk === true \}/.test(saveL), true);
  eq("two levels in one store do not share a name", /prisma\.priceLevel\.findFirst\(\{ where: \{ storeId, name: \{ equals: name, mode: "insensitive" \}/.test(saveL), true);
  eq("switching one off or on touches this store's level only", /prisma\.priceLevel\.updateMany\(\{ where: \{ id, storeId \}, data: \{ active: body\.active \} \}\)/.test(fn(admin, "setLevelActive")) && /if \(done\.count === 0\) return bad\(/.test(fn(admin, "setLevelActive")), true);
  const asks = [...admin.matchAll(/prisma\.(item|priceLevel|itemLevelPrice)\.(findFirst|findMany|updateMany|deleteMany|count|groupBy|create|upsert)\(\{(?=([^\n]{0,140}\n?[^\n]{0,90}))/g)].map((m) => m[0] + m[3]);
  eq("every question the price levels ask names the store", [asks.length >= 13, asks.filter((q) => !/storeId/.test(q)).map((q) => q.slice(0, 60))], [true, []]);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|levelAdmin/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|levelAdmin|lib\/auth|node:/.test(screen), false);

  /* ---- The till. ---- */

  eq("the till prices the sale on its level the way the server does, from what was rung", /const lines = useMemo\(\(\) => applyDeals\(withTagAlongs\(atLevel\(rung, level\), tagLinks\), deals \?\? \[\], date\), \[rung, level, tagLinks, deals, date\]\);/.test(reg), true);
  /* Looked up every time, so one the owner switched off is simply gone. */
  eq("the level is looked up in the store's list, never kept as a copy", /const level = useMemo\(\(\) => boot\?\.levels\?\.find\(\(l\) => l\.id === levelId\) \?\? null, \[boot\?\.levels, levelId\]\);/.test(reg), true);
  eq("the till sends which level and the price that was rung, not what the level costs", /priceLevelId: level && onLevel\(lines\) \? level\.id : undefined,/.test(reg) && /unitCents: l\.shelfCents \?\? l\.unitCents,/.test(reg), true);
  /* Left on, the next customer gets the last one's prices. */
  eq("a level is for one sale: it is cleared wherever the sale is", (reg.match(/setNoTaxAll\(false\);\n\s*setLevelId\(null\);/g) ?? []).length, 2);
  eq("the till says a level takes a manager before the server has to", /const gate = needsManager\(lines, boot\.rates\) \?\? \(levelTakesManager\(level, lines\) \? "level" : null\);/.test(reg), true);
  eq("a sale resumed from hold goes back on its level by name", /const heldOn = r\.body\.lines\.find\(\(l\) => l\.levelName\)\?\.levelName;\s*const back = heldOn \? boot\?\.levels\?\.find\(\(l\) => l\.name === heldOn\) : undefined;\s*if \(back\) setLevelId\(back\.id\);/.test(reg), true);
  eq("the button is offered only in a store that has a level", /\{\(boot\.levels\?\.length \?\? 0\) > 0 && \(\s*<button className=\{`reg-fn/.test(reg), true);
  eq("the price levels screen is the owner's, and the till fetches its levels again after a change", /if \(office === "levels" && boot\.role === "OWNER"\) \{/.test(reg) && /onChanged=\{\(\) => void loadBoot\(\)\}/.test(reg.slice(reg.indexOf("<PriceLevels"), reg.indexOf("/>", reg.indexOf("<PriceLevels")))), true);
  eq("the receipt says which prices it was rung at", /\{r\.level && \(/.test(reg) && /\{r\.level\} prices/.test(reg) && /level: r\.priceLevel \|\| undefined,/.test(reg), true);

  /* ---- The migration. ---- */

  eq("the price level migration can be run twice", (sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length === 2 && !/CREATE TABLE "/.test(sql) && (sql.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length === 2 && !/ADD COLUMN "/.test(sql) && !/CREATE (UNIQUE )?INDEX "/.test(sql) && (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g) ?? []).length === 4, true);
  eq("what it adds to the sale tables is empty or a constant, so nothing on file changes", /"priceLevel" TEXT NOT NULL DEFAULT '';/.test(sql) && /"shelfPrice" DOUBLE PRECISION;/.test(sql) && !/DROP |ALTER COLUMN|DELETE FROM|UPDATE "/.test(sql), true);
  eq("a level's name and an item's price on a level are each the store's own", /UNIQUE INDEX IF NOT EXISTS "PriceLevel_storeId_name_key" ON "PriceLevel"\("storeId", "name"\)/.test(sql) && /UNIQUE INDEX IF NOT EXISTS "ItemLevelPrice_storeId_levelId_itemId_key" ON "ItemLevelPrice"\("storeId", "levelId", "itemId"\)/.test(sql), true);
  eq("removing an item or a level takes its prices with it", (sql.match(/REFERENCES "(Item|PriceLevel)"\("id"\) ON DELETE CASCADE/g) ?? []).length, 2);
}

/* ---------------------------------------------------------
   The register: price levels in the sales report.

   A second price is money off for whoever the cashier said was entitled
   to it. Without a place to read how much went out that way, and by
   whom, the one control on it is the owner's memory.
--------------------------------------------------------- */
section("The register: price levels in the sales report");

{
  const base = { from: "2026-12-01", to: "2026-12-01", inclusive: false, days: [], cashiers: [], hours: [], departments: [], deptNames: [], items: [], refundsByCashier: [], tenders: [], events: [], previous: { count: 0, subtotal: 0 } };
  const shaped = shapeReport({
    ...base,
    levels: [
      { level: "Staff", cashier: "sam", sales: 2, amount: 4.5, under: 0.48 },
      { level: "Wholesale", cashier: "sam", sales: 1, amount: 1.95, under: 0.54 },
      { level: "Wholesale", cashier: "maple", sales: 3, amount: 19.5, under: 5.4 },
      { level: "Wholesale", cashier: "", sales: 1, amount: 1.95, under: 0.54 },
      { level: "", cashier: "sam", sales: 9, amount: 99, under: 99 },
    ],
  });
  eq("a level is one row, however many people rang on it", shaped.levels.map((l) => l.name), ["Wholesale", "Staff"]);
  eq("with its sales, what its lines came to, and how far under the shelf that was", shaped.levels.map((l) => [l.sales, l.cents, l.underCents]), [[5, 2340, 648], [2, 450, 48]]);
  /* The level that took the most off is the one to look at, and under it the person who rang the most. */
  eq("and who rang it, the most first", shaped.levels[0].cashiers, [{ cashier: "maple", sales: 3, underCents: 540 }, { cashier: "(nobody)", sales: 1, underCents: 54 }, { cashier: "sam", sales: 1, underCents: 54 }]);
  eq("a sale with no level is in none of it", shaped.levels.reduce((n, l) => n + l.sales, 0), 7);
  eq("a store with no levels has an empty list, not a missing one", [shapeReport(base).levels, shapeReport({ ...base, levels: [] }).levels], [[], []]);

  const root = findRoot();
  const report = readFileSync(join(root, "lib/register/report.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/SalesReports.tsx"), "utf8");
  const q = report.slice(report.indexOf('s."priceLevel" AS level'), report.indexOf('GROUP BY s."priceLevel", s."cashier"') + 40);
  eq("the question is one GROUP BY, by level and by who rang it", /GROUP BY s\."priceLevel", s\."cashier"/.test(q) && /COUNT\(DISTINCT s\."id"\)::int AS sales/.test(q), true);
  /* The join is on a plain foreign key: the sale and the line are each named by store. */
  eq("it names the store on the sale and on the line", /WHERE s\."storeId" = \$\{storeId\} AND l\."storeId" = \$\{storeId\}/.test(q), true);
  eq("a voided sale is in none of it, and only the days asked for are", /s\."date" >= \$\{from\} AND s\."date" <= \$\{to\} AND s\."status" = 'DONE'/.test(q), true);
  eq("only the lines a level priced are counted", /AND l\."shelfPrice" IS NOT NULL AND s\."priceLevel" <> ''/.test(q), true);
  eq("what the level took off is shelf less sold, times how many", /SUM\(l\."qty" \* \(l\."shelfPrice" - l\."unitPrice"\)\)/.test(q), true);
  eq("the answer reaches the report", /\n    levels,\n  \}\);/.test(report), true);
  eq("the section is drawn only where there is something in it", /\{r\.levels\.length > 0 && \(\s*<section className="reg-repcard reg-replevels">/.test(screen), true);
}

/* ---------------------------------------------------------
   The register: one stretch of days beside another.

   "Is December better than last December" is the question a report is
   opened for. The danger in answering it is a confident wrong figure: a
   percentage measured from nothing, or a nought for something that sold.
--------------------------------------------------------- */
section("The register: comparing two periods");

{
  eq("a year ago is the same days, a year back", [yearBefore("2026-12-01", "2026-12-26"), yearBefore("2027-01-01", "2027-01-01")], [{ from: "2025-12-01", to: "2025-12-26" }, { from: "2026-01-01", to: "2026-01-01" }]);
  /* 2028 is a leap year and 2027 is not. Left alone, JavaScript reads 29 February 2027 as 1 March. */
  eq("29 February has no day a year back, so it is the 28th", [yearBefore("2028-02-29", "2028-02-29"), yearBefore("2028-02-01", "2028-02-29").to, yearBefore("2029-02-28", "2029-02-28").to], [{ from: "2027-02-28", to: "2027-02-28" }, "2027-02-28", "2028-02-28"]);
  eq("a change is in percent, to one decimal", [pctChange(150, 100), pctChange(50, 100), pctChange(100, 300), pctChange(0, 100)], [50, -50, -66.7, -100]);
  eq("and against nothing there is none", [pctChange(100, 0), pctChange(0, 0), pctChange(100, -5)], [null, null, null]);

  const base = { inclusive: false, cashiers: [], hours: [], refundsByCashier: [], tenders: [], events: [], previous: { count: 0, subtotal: 0 } };
  const names = [{ id: "s", name: "Soda", code: "6" }, { id: "m", name: "Milk", code: "3" }, { id: "c", name: "Candy", code: "7" }];
  const done = (date: string, count: number, subtotal: number, discount = 0, dealDiscount = 0) => ({ date, status: "DONE", count, subtotal, tax: 0, total: subtotal, discount, dealDiscount });
  const now = shapeReport({
    ...base, from: "2026-12-01", to: "2026-12-02", days: [done("2026-12-01", 3, 30, 1, 0.5), done("2026-12-02", 1, 10)], deptNames: names,
    departments: [{ departmentId: "s", amount: 25 }, { departmentId: "m", amount: 15 }],
    items: [{ itemId: "a", description: "Cola", refund: false, qty: 6, amount: 40 }],
  });
  const then = shapeReport({
    ...base, from: "2025-12-01", to: "2025-12-02", days: [done("2025-12-01", 2, 20)], deptNames: names,
    departments: [{ departmentId: "s", amount: 12.5 }, { departmentId: "c", amount: 7.5 }],
    items: [{ itemId: "a", description: "Cola", refund: false, qty: 3, amount: 20 }],
  });
  const both = compareReports(now, then);
  eq("the totals are side by side, with the change",
     both.totals.map((t) => [t.label, t.now, t.then, t.money, t.changePct]),
     [["Sales before tax", 4000, 2000, true, 100], ["Customers", 4, 2, false, 100], ["Average sale", 1000, 1000, true, 0], ["Items sold", 6, 3, false, 100], ["Deals and discounts", 150, 0, true, null], ["Returns", 0, 0, true, null]]);
  eq("a department that sold in only one of the two is still a row",
     both.departments.map((d) => [d.label, d.now, d.then, d.changePct]),
     [["Soda", 2500, 1250, 100], ["Milk", 1500, 0, null], ["Candy", 0, 750, -100]]);
  eq("where prices include the tax the first row says so", compareReports({ ...now, inclusive: true }, then).totals[0].label, "Sales");
  /* Each report's items are its own best sellers, not everything that sold. */
  eq("items are not compared: a best-seller list is not everything that sold", Object.keys(both).sort(), ["departments", "totals"]);
  eq("nothing against nothing is rows of noughts, not an error", compareReports(shapeReport({ ...base, from: "2026-12-01", to: "2026-12-01", days: [], departments: [], deptNames: [], items: [] }), shapeReport({ ...base, from: "2025-12-01", to: "2025-12-01", days: [], departments: [], deptNames: [], items: [] })).totals.map((t) => t.changePct), [null, null, null, null, null, null]);

  const screen = readFileSync(join(findRoot(), "components/register/SalesReports.tsx"), "utf8");
  eq("the days compared with are as many as the report's own", /\{ from: otherFrom, to: addDay\(otherFrom, span - 1\) \}/.test(screen) && /previousRange\(range\.from, range\.to\)/.test(screen) && /yearBefore\(range\.from, range\.to\)/.test(screen), true);
  eq("a second report is asked for only when a comparison is", /problem \|\| against === "off"\s*\? null/.test(screen) && /if \(!vFrom \|\| !vTo\) return;/.test(screen), true);
  eq("and is shown only for the days it is said to be for", /other && versus && other\.from === versus\.from && other\.to === versus\.to \? other : null/.test(screen), true);
  eq("the same route answers both, so the owner is asked for on both", (screen.match(/\/api\/register\/report\?/g) ?? []).length, 1);
  /* Two departments can share a name: the register's number is what tells
     them apart, and folding them together would report one department
     that sold what two did. */
  {
    const twin = (cents: number, code: string) => ({ ...now, departments: [{ name: "Grocery", code, cents }] });
    eq("two departments with one name and different numbers stay two rows", compareReports(twin(500, "1"), twin(300, "2")).departments.map((d) => [d.label, d.now, d.then]), [["Grocery", 500, 0], ["Grocery", 0, 300]]);
    eq("and the same department on both sides is one", compareReports(twin(500, "1"), twin(300, "1")).departments.map((d) => [d.label, d.now, d.then]), [["Grocery", 500, 300]]);
  }
  /* A printed report is read by somebody with no buttons to press. */
  eq("printed, the choosers are left off, and so is a comparison nobody asked for", /@media print\{\.reg-repvs \.reg-repranges,\.reg-repvsday,\.reg-repvs\.off\{display:none;\}\}/.test(readFileSync(join(findRoot(), "app/globals.css"), "utf8")), true);
  /* "Dec 26 against Dec 26" is what a year ago read as. */
  eq("two stretches in different years are told apart by the year", [acrossYears({ from: "2026-12-26", to: "2026-12-26" }, { from: "2025-12-26", to: "2025-12-26" }), acrossYears({ from: "2026-12-20", to: "2026-12-26" }, { from: "2026-12-13", to: "2026-12-19" }), acrossYears({ from: "2026-12-28", to: "2027-01-03" }, { from: "2026-12-21", to: "2026-12-27" })], [true, false, true]);
  eq("and the screen says the year on both sides only then", /\{span2\(r\.from, r\.to, acrossYears\(r, versus\)\)\} against \{span2\(versus\.from, versus\.to, acrossYears\(r, versus\)\)\}\./.test(readFileSync(join(findRoot(), "components/register/SalesReports.tsx"), "utf8")) && /const day = \(d: string\) => \(year \? `\$\{longDay\(d\)\}, \$\{d\.slice\(0, 4\)\}` : longDay\(d\)\);/.test(readFileSync(join(findRoot(), "components/register/SalesReports.tsx"), "utf8")), true);
}

/* ---------------------------------------------------------
   A deal is shown once on a cart line.

   Deals went to live and into the release candidate by two different
   routes, and bringing the two together left the line that draws a deal
   on the cart there twice, with nothing to say so: every discounted item
   would have shown its discount two times over. A merge that does it
   again fails here.
--------------------------------------------------------- */
section("The register: a deal is drawn once on a line");

{
  const screen = readFileSync(join(findRoot(), "components/register/RegisterApp.tsx"), "utf8");
  eq("the cart line draws its deal exactly once", [(screen.match(/<em className="reg-deal">/g) ?? []).length, (screen.match(/\{lineDealCents\(l\) > 0 && \(/g) ?? []).length], [1, 1]);
}

/* ---------------------------------------------------------
   Adding a vendor from the purchase being typed.

   The vendor list lives in Setup, and the moment a vendor is missing is
   the moment somebody is halfway through that vendor's invoice. The box
   that adds one in place must not make twins of a name already there, and
   must leave the new vendor picked on the form it was added from.
--------------------------------------------------------- */
section("Purchases: add a vendor in place");

{
  eq("a typed name is stored without its ends or runs of spaces", [cleanVendorName("  Core-Mark   Midwest "), cleanVendorName("\tPepsi\n"), cleanVendorName("   "), cleanVendorName(null), cleanVendorName(42)], ["Core-Mark Midwest", "Pepsi", "", "", ""]);
  /* A scanner types into whatever box has focus. */
  eq("and is never longer than a label", cleanVendorName("x".repeat(500)).length, MAX_VENDOR_NAME);

  const list = [{ id: "a", name: "Core-Mark" }, { id: "b", name: "Pepsi  Bottling" }, { id: "c", name: "" }, { id: "d" }];
  eq("a name already on the list is found however it is typed", ["core-mark", "  CORE-MARK ", "pepsi bottling", "Pepsi   Bottling"].map((n) => vendorNamed(list, n)?.id), ["a", "a", "b", "b"]);
  eq("a new name is not", ["Core Mark", "Coke", "Core-Mark 2"].map((n) => vendorNamed(list, n)), [null, null, null]);
  /* Or an empty box would "find" the vendor somebody saved with no name. */
  eq("and nothing typed matches nothing", ["", "   "].map((n) => vendorNamed(list, n)), [null, null]);

  const root = findRoot();
  const picker = readFileSync(join(root, "components/modules/VendorPicker.tsx"), "utf8");
  const daily = readFileSync(join(root, "components/modules/DailyModule.tsx"), "utf8");
  const add = picker.slice(picker.indexOf("const add = async"), picker.indexOf("if (adding)"));
  eq("the list ends with a way to add one", /<option value=\{ADD\}>\+ Add a vendor…<\/option>/.test(picker) && /e\.target\.value === ADD \? setAdding\(true\) : onChange\(e\.target\.value\)/.test(picker), true);
  eq("a name already there is picked, and nothing is written", add.indexOf("vendorNamed(vendors, clean)") > 0 && add.indexOf("vendorNamed(vendors, clean)") < add.indexOf("fetch(") && /if \(have\) \{\s*onChange\(String\(have\.id\)\);/.test(add), true);
  eq("nothing typed, or a second press while it saves, adds nothing", /if \(!clean \|\| busy\) return;/.test(add) && /disabled=\{!clean \|\| busy\}/.test(picker), true);
  eq("it is saved where Setup saves vendors, by name", /fetch\("\/api\/setup\/vendors", \{ method: "POST"/.test(add) && /body: JSON\.stringify\(\{ name: clean, active: true \}\)/.test(add), true);
  /* A pick the list does not hold yet shows as blank. */
  eq("the new vendor is picked only once the list holds it", add.indexOf("await reload();") > 0 && add.indexOf("await reload();") < add.indexOf("onChange(body.row.id)"), true);
  eq("a save that failed picks nothing and says so", /if \(!res\.ok \|\| !body\?\.row\?\.id\) return onToast\(/.test(add) && /catch \{\s*onToast\(/.test(add), true);
  eq("the purchase form uses it, and hands it the way to fetch the list again", /<VendorPicker vendors=\{vendors\} value=\{vendorId\} onChange=\{\(id\) => set\(\{ vendorId: id \}\)\} reload=\{reloadVendors\}/.test(daily) && /const \{ rows: vendors, reload: reloadVendors \} = useCollection\("\/api\/setup\/vendors", onToast\);/.test(daily), true);
  /* The route is the shared one: every row it reads or writes is the signed-in store's. */
  eq("vendors are still the signed-in store's own", /model: "vendor"/.test(readFileSync(join(root, "app/api/setup/vendors/route.ts"), "utf8")) && /where: \{ storeId: session\.storeId/.test(readFileSync(join(root, "lib/modules/crud.ts"), "utf8")), true);
}

/* ---------------------------------------------------------
   Purchases paid in cash, on the close-out.

   A vendor paid out of the till is cash that left the drawer. It is written
   down once, on the purchase, and the close-out reads it from there: typed
   a second time it was a second figure that could disagree, and not typed
   at all it left the day short by the invoice.

   Three ways this goes wrong, each pinned below: counting a check as if it
   had left the drawer, counting a store twice that keys its payouts by
   hand, and moving a day that was closed before the app knew any of this.
--------------------------------------------------------- */
section("Daily: purchases paid in cash");

{
  eq("only the cash part of a day's purchases left the till", cashPaid([{ paidCash: 184.95, paidCheck: 1049.1 }, { paidCash: 0, paidCheck: 500, paidCard: 20, paidEft: 9 }, { paidCash: 15.05 }]), 200);
  eq("and nothing that is not an amount is added", cashPaid([{ paidCash: -40 }, { paidCash: "abc" }, { paidCash: null }, {}, { paidCash: 0.1 }, { paidCash: 0.2 }]), 0.3);

  const mk = (id: string, section: "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME", name: string, active = true) =>
    ({ id, section, name, active, taxable: false }) as SheetLine & { name: string };
  const sale = mk("s", "SALES", "Grocery");
  const cash = mk("c", "MONEY_IN", "Cash");
  const buy = mk("p", "PAYOUT", "Purchase Payout");
  const exp = mk("e", "PAYOUT", "Expense Payout");

  eq("the sheet's own line for it is the one under Paid out that says purchase", [
    purchasePayoutLine([sale, cash, exp, buy])?.id,
    purchasePayoutLine([mk("x", "PAYOUT", "Cash purchases")])?.id,
    purchasePayoutLine([mk("x", "SALES", "Purchases"), mk("y", "MONEY_IN", "Purchase refund"), exp])?.id,
    purchasePayoutLine([mk("x", "PAYOUT", "Purchase Payout", false)])?.id,
  ], ["p", "x", undefined, undefined]);

  /* The day: $1,000 sold, $815.05 in the drawer, $184.95 paid to a vendor
     in cash. Balanced, once the vendor is counted. */
  const typed = { s: 1000, c: 815.05 };
  const without = daySheetTotals([sale, cash, buy, exp], typed);
  const withIt = daySheetTotals([sale, cash, buy, exp], typed, { purchaseCash: { amount: 184.95, lineId: "p" } });
  eq("without it the day reads short by the invoice", [without.paidOut, Math.round(without.gap * 100) / 100, without.purchaseCash], [0, -184.95, null]);
  eq("counted, the cash is on the paid-out side and the day balances", [withIt.paidOut, withIt.bySection.PAYOUT, withIt.wentOut, withIt.balanced, withIt.purchaseCash], [184.95, 184.95, 1000, true, { amount: 184.95, added: 184.95, typed: false }]);

  /* A store that has always keyed its payouts by hand. */
  const keyed = daySheetTotals([sale, cash, buy, exp], { ...typed, p: 184.95 }, { purchaseCash: { amount: 184.95, lineId: "p" } });
  eq("a figure typed on that line is used instead, never both", [keyed.paidOut, keyed.balanced, keyed.purchaseCash], [184.95, true, { amount: 184.95, added: 0, typed: true }]);
  const differs = daySheetTotals([sale, cash, buy, exp], { ...typed, p: 40 }, { purchaseCash: { amount: 184.95, lineId: "p" } });
  eq("even where the typed figure differs: somebody looked at it", [differs.paidOut, differs.purchaseCash?.added], [40, 0]);
  const other = daySheetTotals([sale, cash, buy, exp], { ...typed, e: 30 }, { purchaseCash: { amount: 184.95, lineId: "p" } });
  eq("a figure on another paid-out line does not switch it off", [Math.round(other.paidOut * 100) / 100, other.purchaseCash?.added], [214.95, 184.95]);
  const noLine = daySheetTotals([sale, cash, exp], typed, { purchaseCash: { amount: 184.95 } });
  eq("a sheet with no such line still paid the vendor", [noLine.paidOut, noLine.balanced], [184.95, true]);
  const hidden = daySheetTotals([sale, cash, { ...buy, active: false }, exp], { ...typed, p: 999 }, { purchaseCash: { amount: 184.95, lineId: "p" } });
  eq("an old figure on a line that was since removed does not hide it", [hidden.paidOut, hidden.purchaseCash?.typed], [184.95, false]);
  eq("and it never touches what came in", [withIt.cameIn, withIt.sales, withIt.accountedFor], [without.cameIn, without.sales, without.accountedFor]);

  /* Closed days must not move. */
  eq("it is counted from a fixed day for a store that has said nothing", [purchaseCashFrom([]), purchaseCashFrom(["safe", "tax:2026-12-01"])], [PURCHASE_CASH_FOR_ALL_FROM, PURCHASE_CASH_FOR_ALL_FROM]);
  eq("so a day before it is left exactly as it was", [purchaseCashFor([], "2026-12-26", 184.95, "p"), purchaseCashFor([], PURCHASE_CASH_FOR_ALL_FROM, 184.95, "p")], [null, { amount: 184.95, lineId: "p" }]);
  /* The day it went out. Set a day early, it would have reached back into
     a day the stores had already closed. */
  eq("and that day is the day it was published, not one before", [PURCHASE_CASH_FOR_ALL_FROM, purchaseCashFor([], "2026-12-27", 184.95, "p")], ["2026-12-28", null]);
  eq("a store can say an earlier day, or never", [purchaseCashFrom(["buy:2026-12-20"]), purchaseCashFor(["buy:2026-12-20"], "2026-12-22", 50), purchaseCashFor(["buy:2026-12-20"], "2026-12-19", 50), purchaseCashFrom(["buy:off"]), purchaseCashFor(["buy:off"], "2027-06-01", 50)], ["2026-12-20", { amount: 50 }, null, null, null]);
  eq("saying so replaces what was said before and leaves the rest alone", [withPurchaseCashFrom(["safe", "buy:2026-12-20", "tax:2026-12-01"], "2026-12-15"), withPurchaseCashFrom(["buy:2026-12-20"], null)], [["safe", "tax:2026-12-01", "buy:2026-12-15"], ["buy:off"]]);
  eq("only a day or off can be stored for it", ["buy:2026-12-20", "buy:off", "buy:yesterday", "buy:", "buy:2026-12-20; drop", "tax:2026-12-01"].map(isSheetExtra), [true, true, false, false, false, true]);
  eq("nothing bought in cash counts as nothing, not as a refusal", [purchaseCashFor(["buy:2026-12-20"], "2026-12-22", undefined), purchaseCashFor(["buy:2026-12-20"], "2026-12-22", -5), purchaseCashFor(["buy:2026-12-20"], "2026-12-22", NaN)], [{ amount: 0 }, { amount: 0 }, { amount: 0 }]);

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const route = read("app/api/daysheet/route.ts");
  const month = read("app/api/reports/summary/route.ts");
  const sheet = read("components/modules/DaySheet.tsx");
  const daily = read("components/modules/DailyModule.tsx");
  const setup = read("components/modules/DepartmentsPanel.tsx");
  eq("the close-out reads this store's purchases for this day, and only their cash", /prisma\.purchase\.findMany\(\{ where: \{ storeId, date \}, select: \{ paidCash: true \} \}\)/.test(route) && /purchaseCash: cashPaid\(cashBought\)/.test(route), true);
  eq("the screen counts it by the store's start day, against the sheet's own line", /purchaseCash: purchaseCashFor\(extras, date, cashBought, payoutLine\)/.test(sheet) && /const payoutLine = useMemo\(\(\) => purchasePayoutLine\(shown\)\?\.id, \[shown\]\);/.test(sheet), true);
  /* Or a day reads one way on the close-out and another on the month. */
  eq("and the month counts it the very same way", /purchaseCash: purchaseCashFor\(extras, date, cashBoughtByDate\.get\(date\), payoutLine\)/.test(month) && /const payoutLine = purchasePayoutLine\(sheetLines\)\?\.id;/.test(month) && /cashBoughtByDate\.set\(date, cashPaid\(purchases\.filter\(\(p\) => p\.date === date\)\)\)/.test(month), true);
  eq("the line says where its figure came from, and shows it in the empty box", /x\.typed \? `Typed in\. \$\{x\.from\} has \$\{money\(x\.amount\)\} paid in cash` : `From \$\{x\.from\}, paid in cash`/.test(sheet) && /placeholder=\{standingIn\(l\)\.some\(\(x\) => !x\.typed\) \? standingIn\(l\)\.reduce\(\(a, x\) => a \+ x\.added, 0\)\.toFixed\(2\) : "0\.00"\}/.test(sheet), true);
  eq("Purchases says on top how much of the day was cash", /const dayCash = useMemo\(\(\) => cashPaid\(rows\), \[rows\]\);/.test(daily) && /\{dayCash > 0 && <span className="head-cash">Cash: \{money\(dayCash\)\}<\/span>\}/.test(daily), true);
  eq("Setup is where the start day is changed or the counting stopped", /onSave\(withPurchaseCashFrom\(extras, boughtDay\)\)/.test(setup) && /onSave\(withPurchaseCashFrom\(extras, null\)\)/.test(setup), true);
}

/* ---------------------------------------------------------
   The strip of days shades the ones that have something on them.

   Ten identical chips said nothing about which days were done, and
   catching up on a week meant opening each one to find the gap. The
   shading is only dates, but the route that answers it is still a read
   of a store's records: it names the store, and it does not answer for
   a year at a time.
--------------------------------------------------------- */
section("Daily: days with something on them are shaded");

{
  eq("a day is a real calendar day, written one way", ["2026-12-26", "2024-02-29", "2026-02-29", "2026-02-30", "2026-13-01", "26-12-2026", "2026-12-26T00:00", "", null, 20261226].map(isIsoDay), [true, true, false, false, false, false, false, false, false, false]);
  eq("a window is two real days in order", [dayWindow("2026-12-19", "2026-12-28"), dayWindow("2026-12-26", "2026-12-26"), dayWindow("2026-12-28", "2026-12-19"), dayWindow("2026-12-19", null), dayWindow("x", "2026-12-19")], [{ from: "2026-12-19", to: "2026-12-28" }, { from: "2026-12-26", to: "2026-12-26" }, null, null, null]);
  /* One request must not be a way to read a store's whole history. */
  eq("and no wider than two months", [dayWindow("2026-11-01", "2027-01-01") !== null, dayWindow("2026-10-31", "2027-01-01"), dayWindow("2020-01-01", "2026-12-26"), MAX_DAY_WINDOW], [true, null, null, 62]);
  eq("each day is listed once, in order, across tables", daysOf([{ date: "2026-12-24" }, { date: "2026-12-22" }], [{ date: "2026-12-24" }, { date: "2026-12-20" }], []), ["2026-12-20", "2026-12-22", "2026-12-24"]);
  eq("an answer is trusted no further than its shape", [readDaysWith({ sale: ["2026-12-24", "junk", 7], purchase: "2026-12-24", fuel: ["2026-12-01"] }), readDaysWith(null), readDaysWith("nope")], [{ sale: ["2026-12-24"], purchase: [], expense: [], fuel: ["2026-12-01"] }, { sale: [], purchase: [], expense: [], fuel: [] }, { sale: [], purchase: [], expense: [], fuel: [] }]);

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const route = read("app/api/daily/days/route.ts");
  const picker = read("components/modules/DayPicker.tsx");
  const daily = read("components/modules/DailyModule.tsx");
  const css = read("app/globals.css");
  const asks = route.match(/prisma\.\w+\.findMany\(\{ where: \{[^\n]*/g) ?? [];
  eq("the route reads five tables", asks.length, 5);
  eq("and every one of them names the signed-in store and the window", asks.filter((q) => /where: \{ storeId, date[,} ]/.test(q)).length, 5);
  eq("the store is the session's, and nobody signed out is answered", /const storeId = session\.storeId;/.test(route) && /if \(!session\) return response;/.test(route) && !/searchParams\.get\("store/.test(route), true);
  eq("a window that is not one is refused before anything is read", route.indexOf("if (!window) return NextResponse.json(") > 0 && route.indexOf("if (!window) return NextResponse.json(") < route.indexOf("prisma."), true);
  /* A box somebody cleared is a zero, and a day of zeros has not been done. */
  eq("a close-out counts once a figure is on it, not for a cleared box", /daySheetEntry\.findMany\(\{ where: \{ storeId, date, amount: \{ not: 0 \} \}/.test(route), true);
  eq("it only ever answers with dates", (route.match(/select: \{ date: true \}/g) ?? []).length === 1 && !/include:/.test(route), true);
  eq("a filled day is marked on the strip, and said as well as shaded", /\$\{filled\?\.has\(d\) \? " has" : ""\}/.test(picker) && /title=\{filled \? \(filled\.has\(d\) \? "Something is recorded on this day" : "Nothing recorded on this day yet"\) : undefined\}/.test(picker), true);
  /* The day being looked at is dark whether or not it is filled. */
  eq("the shade never hides which day is open", css.indexOf(".dp-chip.has{") > 0 && css.indexOf(".dp-chip.has{") < css.indexOf(".dp-chip.on{"), true);
  eq("Daily shades by the tab in view", /const shaded = useMemo\(\(\) => new Set\(daysWith\[tab as DayKind\] \?\? \[\]\), \[daysWith, tab\]\);/.test(daily) && /<DayPicker date=\{date\} onChange=\{setDate\} filled=\{shaded\} \/>/.test(daily), true);
  eq("asks for the strip's own window", /const from = addDays\(date, -7\);\s*const to = addDays\(date, 2\);/.test(daily) && /fetch\(`\/api\/daily\/days\?from=\$\{from\}&to=\$\{to\}`\)/.test(daily), true);
  eq("and looks again once something on Daily has been typed and saved", /onChangeCapture=\{touched\} onClickCapture=\{touched\} onBlurCapture=\{touched\}/.test(daily) && /again\.current = setTimeout\(\(\) => setLook\(\(n\) => n \+ 1\), 2500\);/.test(daily) && /\}, \[from, to, look\]\);/.test(daily), true);
  /* A slower answer for a day already left must not repaint the strip. */
  eq("an answer that arrives late is dropped", /if \(live && body\) setDaysWith\(readDaysWith\(body\)\);/.test(daily) && /return \(\) => \{\s*live = false;\s*\};/.test(daily), true);
  eq("the wrapper that listens is not a box of its own", /\.daily-watch\{display:contents;\}/.test(css), true);
}

/* ---------------------------------------------------------
   The register: stock on hand.

   How many of an item the store has. It is never stored: it is the last
   count, plus deliveries, less write-offs, less what the register has
   sold since — so ringing a sale writes nothing to stock, and a void
   puts the items back by itself. A count is what a shortage is measured
   against, so only the owner writes one.
--------------------------------------------------------- */
section("The register: stock on hand");

{
  /* ---- The arithmetic. ---- */

  eq("a quantity is read the way it is typed", [qtyOf("12"), qtyOf("12.5"), qtyOf("1,200"), qtyOf(7), qtyOf("0"), qtyOf("-1"), qtyOf("ten"), qtyOf(""), qtyOf("12.555"), qtyOf(String(MAX_STOCK_QTY)), qtyOf(String(MAX_STOCK_QTY + 1)), qtyOf(null)], [12, 12.5, 1200, 7, 0, null, null, null, null, MAX_STOCK_QTY, null, null]);
  /* An empty shelf is a fair count; "0 came in" is a slip of the finger. */
  eq("nothing can be counted, but nothing cannot be moved", [qtyOf("0"), qtyOf("0", true), qtyOf("0.5", true)], [0, null, 0.5]);
  eq("low at is a quantity, or blank for never", [lowAtOf(""), lowAtOf("  "), lowAtOf(null), lowAtOf(undefined), lowAtOf("6"), lowAtOf("0"), lowAtOf("x"), lowAtOf("-2")], [{ ok: true, lowAt: null }, { ok: true, lowAt: null }, { ok: true, lowAt: null }, { ok: true, lowAt: null }, { ok: true, lowAt: 6 }, { ok: true, lowAt: 0 }, { ok: false }, { ok: false }]);
  eq("a write-off has a reason, and the usual one if none is given", [reasonOf(""), reasonOf(undefined), reasonOf("  Out   of date "), reasonOf("x".repeat(200)).length, OUT_REASONS[0]], ["Damaged", "Damaged", "Out of date", 60, "Damaged"]);

  eq("what is on the shelf is the count, plus what moved, less what sold", [onHand(24, 10, 5), onHand(24, -2, 0), onHand(0.1, 0.2, 0), onHand(27, 0, 1)], [29, 22, 0.3, 26]);
  /* Hidden at zero, a wrong count would look like an empty shelf. */
  eq("more rung than counted goes below nothing, and is shown as it is", onHand(0, 0, 2), -2);
  eq("low is at or below the owner's number, and never without one", [isLow(6, 6), isLow(7, 6), isLow(0, null), isLow(-2, 0), isLow(0, 0)], [true, false, false, true, true]);
  eq("days left is the shelf over the week's rate, or nothing where that says nothing", [daysLeft(38, 30), daysLeft(4, 25), daysLeft(2, 25), daysLeft(10, 0), daysLeft(0, 5), daysLeft(-2, 5), daysLeft(7, 7)], [8, 1, 0, null, null, null, 7]);
  eq("a count's gap is what was found less what the books said", [countGap(38, 40), countGap(40, 38), countGap(5, 5), countGap(0.3, 0.1)], [-2, 2, 0, 0.2]);
  eq("a quantity is whole where it is whole", [qtyText(12), qtyText(12.5), qtyText(12.25), qtyText(-2), qtyText(0)], ["12", "12.5", "12.25", "-2", "0"]);

  const rows = [
    { description: "Zebra gum", have: 50, lowAt: null },
    { description: "Coke", have: 38, lowAt: 40 },
    { description: "Milk", have: 4, lowAt: 6 },
    { description: "Apple", have: 9, lowAt: 2 },
  ];
  eq("the list is what is running low first, emptiest first, then by name", sortStock(rows).map((r) => r.description), ["Milk", "Coke", "Apple", "Zebra gum"]);
  eq("and sorting leaves the list it was given alone", rows.map((r) => r.description), ["Zebra gum", "Coke", "Milk", "Apple"]);

  const shelf = [{ have: 38, costCents: 110 }, { have: -2, costCents: 500 }, { have: 4, costCents: 0 }, { have: 0, costCents: 0 }];
  /* A wrong count must not make the shelf look cheaper than it is. */
  eq("the shelf's worth counts what is there at cost, and nothing for less than none", stockValue(shelf), { cents: 4180, noCost: 1 });
  eq("it says how many it could not price, so the total is not read as the whole shelf", stockValueText(shelf, fmt), "$41.80 on the shelf at cost, not counting 1 with no cost in the price book");
  eq("and says nothing at all where no cost is on file", [stockValueText([{ have: 4, costCents: 0 }], fmt), stockValueText([], fmt), stockValueText([{ have: 2, costCents: 250 }], fmt)], ["", "", "$5.00 on the shelf at cost"]);

  eq("what can be counted is a thing on a shelf", [stockItemProblem({ active: true, isTag: false, negative: false }), Boolean(stockItemProblem({ active: false, isTag: false, negative: false })), Boolean(stockItemProblem({ active: true, isTag: true, negative: false })), Boolean(stockItemProblem({ active: true, isTag: false, negative: true }))], [null, true, true, true]);
  eq("a past entry reads in words", [entryText({ kind: "IN", qty: 12, was: null, reason: "" }), entryText({ kind: "OUT", qty: 2, was: null, reason: "Out of date" }), entryText({ kind: "COUNT", qty: 30, was: null, reason: "" }), entryText({ kind: "COUNT", qty: 38, was: 40, reason: "" }), entryText({ kind: "COUNT", qty: 41, was: 40, reason: "" }), entryText({ kind: "COUNT", qty: 40, was: 40, reason: "" })], ["12 came in", "2 taken off · Out of date", "Counted 30 · first count", "Counted 38 · 2 short of the 40 the books said", "Counted 41 · 1 more than the 40 the books said", "Counted 40 · as the books said"]);
  eq("the list is one screen and an item's past a short one", [MAX_STOCK_ITEMS <= 2000, STOCK_HISTORY <= 50], [true, true]);

  /* ---- The server. ---- */

  const root = findRoot();
  const route = readFileSync(join(root, "app/api/register/stock/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/stockAdmin.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/stock.ts"), "utf8");
  const server = readFileSync(join(root, "lib/register/server.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/Stock.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const css = readFileSync(join(root, "app/globals.css"), "utf8");
  const schema = readFileSync(join(root, "prisma/schema.prisma"), "utf8");
  const sql = readFileSync(join(root, "prisma/migrations/20261229150000_register_stock/migration.sql"), "utf8");
  const fn = (src: string, name: string) => {
    const from = src.search(new RegExp(`(export )?async function ${name}\\(`));
    const next = src.indexOf("\n}\n", from);
    return from < 0 ? "" : src.slice(from, next < 0 ? undefined : next);
  };

  /* Whoever can write a count can make a missing carton disappear from the books. */
  const verbs = route.match(/export async function (GET|POST|PUT|DELETE|PATCH)\b/g) ?? [];
  eq("reading stock, counting it and moving it ask for the owner on every verb", [verbs.length, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [4, 4, false]);

  /* The promise the whole design rests on: the sale path is untouched. */
  eq("ringing a sale writes nothing to stock", /stockItem|stockMove|stockAdmin/i.test(server), false);

  const since = fn(admin, "sinceCount");
  eq("what sold since is asked of this store's counts, and of this store's sales", (since.match(/WHERE k\."storeId" = \$\{storeId\}/g) ?? []).length === 2 && /JOIN "RegisterSaleLine" l ON l\."storeId" = k\."storeId" AND l\."itemId" = k\."itemId"/.test(since) && /JOIN "RegisterSale" s ON s\."id" = l\."saleId" AND s\."storeId" = k\."storeId"/.test(since), true);
  eq("each item's sales count from that item's own count", /s\."createdAt" > k\."countedAt"/.test(since) && /m\."createdAt" > k\."countedAt"/.test(since), true);
  eq("a voided sale never happened", /s\."status" = 'DONE'/.test(since), true);
  eq("a return puts its item back", /SUM\(CASE WHEN l\."refund" THEN -l\."qty" ELSE l\."qty" END\)/.test(since), true);
  /* A deposit rides on an item; it is not one. */
  eq("a tag-along line is a charge, not stock", /l\."tagAlong" = false/.test(since), true);
  eq("a delivery adds, a write-off takes away, and a count's own record moves nothing", /SUM\(CASE WHEN m\."kind" = 'IN' THEN m\."qty" WHEN m\."kind" = 'OUT' THEN -m\."qty" ELSE 0 END\)/.test(since) && /JOIN "StockMove" m ON m\."storeId" = k\."storeId" AND m\."itemId" = k\."itemId"/.test(since), true);
  eq("the store is handed to the database as a value, never pasted into the question", /\$queryRawUnsafe|\$executeRaw/.test(admin), false);

  const list = fn(admin, "stock");
  eq("the list is this store's counts, with the sum the screen shows", /prisma\.stockItem\.findMany\(\{ where: \{ storeId \},/.test(list) && /have: onHand\(k\.counted, since\.moved\.get\(k\.itemId\) \?\? 0, since\.sold\.get\(k\.itemId\) \?\? 0\),/.test(list), true);
  eq("the week's sales are this store's, rung and not voided, returns and charges left out", /where: \{ storeId, itemId: \{ not: null \}, refund: false, tagAlong: false, sale: \{ storeId, status: "DONE", createdAt: \{ gte: new Date\(Date\.now\(\) - WEEK_MS\) \} \} \},/.test(list), true);

  const count = fn(admin, "countStock");
  eq("an item that is counted has to be this store's", /prisma\.item\.findFirst\(\{ where: \{ id: itemId, storeId \}, include: \{ department: true \} \}\)/.test(count) && /if \(!item\) return bad\("[^"]+", 404\);/.test(count), true);
  eq("the count has to be a quantity", /const qty = qtyOf\(body\?\.qty\);\s*if \(qty === null\) return bad\(/.test(count), true);
  eq("what may be counted is decided by the rule the screen reads", /const why = stockItemProblem\(\{ active: item\.active, isTag: carried > 0 \|\| item\.upc\.startsWith\(TAG_CODE\), negative: Boolean\(item\.department\?\.negative\) \}\);\s*if \(why\) return bad\(why, 409\);/.test(count), true);
  eq("a store keeps count of so many items and no more", /if \(count >= MAX_STOCK_ITEMS\) return bad\(/.test(count), true);
  eq("the count is written under the store's own key", /where: \{ storeId_itemId: \{ storeId, itemId: item\.id \} \},/.test(count) && /create: \{ storeId, itemId: item\.id, counted: qty, countedAt: now,/.test(count), true);
  /* The difference is the shortage, and this row is the only place it shows. */
  eq("a count leaves behind what the books said just before, written with it or not at all", /await prisma\.\$transaction\(\[\s*prisma\.stockItem\.upsert\(/.test(count) && /prisma\.stockMove\.create\(\{ data: \{ storeId, itemId: item\.id, kind: "COUNT", qty, was, by: who, createdAt: now \} \}\),\s*\]\);/.test(count) && /was = \(await stock\(storeId\)\)\.find\(\(r\) => r\.itemId === item\.id\)\?\.have \?\? null;/.test(count), true);
  eq("a count changes when an item is low only if it says so", /const low = body && "lowAt" in body \? lowAtOf\(body\.lowAt\) : null;/.test(count) && /update: \{ counted: qty, countedAt: now, countedBy: who, \.\.\.\(low\?\.ok \? \{ lowAt: low\.lowAt \} : \{\}\) \},/.test(count), true);

  const move = fn(admin, "moveStock");
  eq("stock is moved only on an item this store already counts", /prisma\.stockItem\.findFirst\(\{ where: \{ storeId, itemId \}, select: \{ itemId: true \} \}\)/.test(move) && /if \(!kept\) return bad\("[^"]+", 404\);/.test(move), true);
  eq("a move is in or out, of more than nothing", /const kind = body\?\.move === "in" \? "IN" : body\?\.move === "out" \? "OUT" : null;\s*if \(!kind\) return bad\(/.test(move) && /const qty = qtyOf\(body\?\.qty, true\);\s*if \(qty === null\) return bad\(/.test(move), true);
  eq("a write-off carries its reason and a delivery none", /data: \{ storeId, itemId: kept\.itemId, kind, qty, reason: kind === "OUT" \? reasonOf\(body\?\.reason\) : "", by: by\.slice\(0, 80\) \}/.test(move), true);
  eq("saying when an item is low touches this store's count only", /prisma\.stockItem\.updateMany\(\{ where: \{ storeId, itemId \}, data: \{ lowAt: low\.lowAt \} \}\)/.test(fn(admin, "setStockLow")) && /if \(done\.count === 0\) return bad\("[^"]+", 404\);/.test(fn(admin, "setStockLow")), true);
  eq("stopping touches this store's count only", /prisma\.stockItem\.deleteMany\(\{ where: \{ storeId, itemId \} \}\)/.test(fn(admin, "stopStock")), true);
  /* Counted again later, the old entries are still there to read. */
  eq("and leaves the item's past where it is", /stockMove\.(deleteMany|delete|updateMany|update)\(/.test(admin), false);
  eq("an item's past is asked for only once it is known to be this store's", /prisma\.stockItem\.findFirst\(\{ where: \{ storeId, itemId \}, select: \{ id: true \} \}\)/.test(fn(admin, "stockHistory")) && /prisma\.stockMove\.findMany\(\{ where: \{ storeId, itemId \}, orderBy: \{ createdAt: "desc" \}, take: STOCK_HISTORY \}\)/.test(fn(admin, "stockHistory")), true);
  const asks = [...admin.matchAll(/prisma\.(item|stockItem|stockMove|registerSaleLine)\.(findFirst|findMany|updateMany|deleteMany|count|groupBy|create|upsert)\(\{(?=([^\n]{0,160}\n?[^\n]{0,120}\n?[^\n]{0,120}))/g)].map((m) => m[0] + m[3]);
  eq("every question stock asks names the store", [asks.length >= 12, asks.filter((q) => !/storeId/.test(q)).map((q) => q.slice(0, 60))], [true, []]);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|stockAdmin/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|stockAdmin|lib\/auth|node:/.test(screen), false);

  /* ---- The till and the screen. ---- */

  eq("the stock screen is the owner's", /if \(office === "stock" && boot\.role === "OWNER"\) \{/.test(reg) && /\{isOwner && \(\s*<button className="reg-link" onClick=\{\(\) => setOffice\("stock"\)\}>/.test(reg), true);
  /* Started a second time, an item's count would be replaced without the shortage being said. */
  eq("an item already counted is opened, not started again", /if \(have\.has\(item\.id\)\) return onOpen\(item\.id\);/.test(screen), true);
  eq("counting again says what the books expected, short or over", /The books said \$\{qtyText\(r\.body\.was \?\? 0\)\}: \$\{qtyText\(-gap\)\} short\./.test(screen) && /more than expected\./.test(screen), true);
  eq("stopping asks twice", /\{sure \? \(/.test(screen) && /Yes, stop counting it/.test(screen), true);
  eq("the screen's buttons are shut until the number is one the server would take", /const okQty = doing === "low" \? lowAtOf\(qty\)\.ok : qtyOf\(qty, doing === "in" \|\| doing === "out"\) !== null;/.test(screen) && /disabled=\{n === null \|\| !low\.ok\}/.test(screen), true);
  /* A count sheet is read by somebody with a pen and no buttons. */
  eq("printed, the list is a count sheet with a box to write in", /\.reg-countbox\{display:none;\}/.test(css) && /\.reg-stock \.reg-countbox\{display:block;[^}]*border:1px solid #000;\}/.test(css) && /\.reg-stock \.reg-stocknew,\.reg-stock \.reg-stockonly,\.reg-stock \.reg-stockfind\{display:none !important;\}/.test(css), true);

  /* ---- The migration. ---- */

  eq("the stock migration can be run twice", [(sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length, /CREATE TABLE "/.test(sql), (sql.match(/CREATE (UNIQUE )?INDEX IF NOT EXISTS/g) ?? []).length, /CREATE (UNIQUE )?INDEX "/.test(sql), (sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conname = '/g) ?? []).length, (sql.match(/ADD CONSTRAINT/g) ?? []).length], [2, false, 3, false, 4, 4]);
  eq("it changes nothing that is on file", /DROP |ALTER COLUMN|ADD COLUMN|DELETE FROM|UPDATE "/.test(sql), false);
  eq("an item has one count in a store", /UNIQUE INDEX IF NOT EXISTS "StockItem_storeId_itemId_key" ON "StockItem"\("storeId", "itemId"\)/.test(sql) && /@@unique\(\[storeId, itemId\]\)/.test(schema.slice(schema.indexOf("model StockItem {"), schema.indexOf("model StockMove {"))), true);
  eq("what sold of an item can be found without reading every line", /INDEX IF NOT EXISTS "RegisterSaleLine_storeId_itemId_idx" ON "RegisterSaleLine"\("storeId", "itemId"\)/.test(sql) && /@@index\(\[storeId, itemId\]\)/.test(schema.slice(schema.indexOf("model RegisterSaleLine {"), schema.indexOf("model RegisterTender {"))), true);
  eq("removing an item or a store takes its stock with it", (sql.match(/REFERENCES "(Item|Store)"\("id"\) ON DELETE CASCADE/g) ?? []).length, 4);
  eq("the app waits for it", EXPECTED_MIGRATIONS.includes("20261229150000_register_stock"), true);
}

/* ---------------------------------------------------------
   The register: shelf labels.

   A sheet of price labels to cut up: the name, the price, and the
   barcode. A barcode that scans as some other number is worse than
   none, so every one drawn here is read back the way a scanner would.
--------------------------------------------------------- */
section("The register: shelf labels");

{
  /* Read a barcode back: the reverse of drawing it, written apart from
     it on purpose. Seven modules a digit; the left half's parity gives
     the first digit. */
  const LEFT = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const inv = (b: string) => [...b].map((c) => (c === "0" ? "1" : "0")).join("");
  const rev = (b: string) => [...b].reverse().join("");
  const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const scan = (bits: string | null): string | null => {
    if (!bits || bits.length !== 95 || bits.slice(0, 3) !== "101" || bits.slice(45, 50) !== "01010" || bits.slice(92) !== "101") return null;
    let parity = "";
    let out = "";
    for (let i = 0; i < 6; i++) {
      const seven = bits.slice(3 + i * 7, 10 + i * 7);
      const l = LEFT.indexOf(seven);
      const g = LEFT.map((x) => rev(inv(x))).indexOf(seven);
      if (l < 0 && g < 0) return null;
      parity += l >= 0 ? "L" : "G";
      out += String(l >= 0 ? l : g);
    }
    for (let i = 0; i < 6; i++) {
      const n = LEFT.map(inv).indexOf(bits.slice(50 + i * 7, 57 + i * 7));
      if (n < 0) return null;
      out += String(n);
    }
    const first = FIRST.indexOf(parity);
    return first < 0 ? null : `${first}${out}`;
  };
  const codes = ["049000028911", "012000001291", "070038000563", "036000291452", "4006381333931", "5901234123457", "9780201379624", "8901030865275", "611269991000"];
  eq("every barcode drawn reads back as the number it was drawn from", codes.map((c) => scan(barcodeBits(c))), codes.map((c) => c.padStart(13, "0")));
  /* The first digit is not drawn: it picks which of ten patterns the left
     half is drawn in. One code for each, with its check digit worked out
     here rather than by the code under test. */
  const withCheck = (twelve: string) => twelve + String((10 - ([...twelve].reduce((sum, c, i) => sum + Number(c) * (i % 2 === 0 ? 1 : 3), 0) % 10)) % 10);
  const tenFirsts = Array.from({ length: 10 }, (_, d) => withCheck(`${d}12345678901`.slice(0, 12)));
  eq("and so does one starting with each digit from 0 to 9", tenFirsts.map((c) => scan(barcodeBits(c))), tenFirsts);
  eq("a barcode is 95 modules between its guard bars", codes.map((c) => barcodeBits(c)?.length), codes.map(() => 95));
  /* Drawn anyway, it would scan as nothing or as some other item. */
  eq("a code with a wrong check digit, or that is not a whole UPC or EAN, gets no barcode", ["049000028912", "12345", "TAG-5692A0CA7C", "", "04900002891", "49000028911X", "00490000289110"].map(barcodeBits), [null, null, null, null, null, null, null]);
  eq("the check digit is the one the other digits call for", [upcCheckOk("036000291452"), upcCheckOk("036000291453"), upcCheckOk("4006381333931"), upcCheckOk("4006381333932"), upcCheckOk("999")], [true, false, true, false, false]);
  eq("the code is drawn with the spaces around it trimmed", scan(barcodeBits(" 049000028911 ")), "0049000028911");
  eq("the bars are runs of modules, in order, covering every bar and nothing else", [barRuns("1011001"), barRuns(""), barRuns("000"), barRuns(barcodeBits("049000028911") ?? "").reduce((n, r) => n + r.w, 0) === [...(barcodeBits("049000028911") ?? "")].filter((b) => b === "1").length], [[{ x: 0, w: 1 }, { x: 2, w: 2 }, { x: 6, w: 1 }], [], [], true]);

  eq("a price is printed as dollars and cents apart", [priceParts(259), priceParts(1025), priceParts(5), priceParts(100), priceParts(0), priceParts(-4), priceParts(199.6)], [{ dollars: "2", cents: "59" }, { dollars: "10", cents: "25" }, { dollars: "0", cents: "05" }, { dollars: "1", cents: "00" }, { dollars: "0", cents: "00" }, { dollars: "0", cents: "00" }, { dollars: "2", cents: "00" }]);
  eq("copies are a whole number from one to the most", [copiesOf("3"), copiesOf(0), copiesOf(-2), copiesOf("99"), copiesOf("x"), copiesOf(2.9), copiesOf("")], [3, 1, 1, MAX_COPIES, 1, 2, 1]);
  eq("how far back is a whole number of days, a week unless said, never past the most", [labelDaysOf("7"), labelDaysOf(null), labelDaysOf("0"), labelDaysOf("999"), labelDaysOf("x"), labelDaysOf(31)], [7, 7, 7, MAX_LABEL_DAYS, 7, 31]);
  /* A price of nothing means "ask" at the till, and a label cannot ask. */
  eq("an item with no price has no label", [labelProblem({ unitCents: 259 }), Boolean(labelProblem({ unitCents: 0 }))], [null, true]);

  const it = (id: string, unitCents = 100): LabelItem => ({ id, upc: "049000028911", description: id, unitCents });
  const first = addLabels([], [it("a"), it("b"), it("free", 0)]);
  eq("items go on the sheet once each, one copy, and an unpriced one is counted as left off", [first.lines.map((l) => [l.id, l.copies]), first.added, first.skipped], [[["a", 1], ["b", 1]], 2, 1]);
  const withCopies = setCopies(first.lines, "a", "5");
  const again = addLabels(withCopies, [it("a"), it("c")]);
  /* The copies are the owner's choice; adding it again must not reset them. */
  eq("one already on the sheet is left as it is", [again.lines.map((l) => [l.id, l.copies]), again.added, again.skipped], [[["a", 5], ["b", 1], ["c", 1]], 1, 0]);
  eq("adding leaves the list it was given alone", first.lines.map((l) => l.copies), [1, 1]);
  const many = Array.from({ length: MAX_LABELS + 25 }, (_, i) => it(`m${i}`));
  const filled = addLabels([], many);
  /* Said, not hidden: fewer labels than asked for is a shelf with wrong prices on it. */
  eq("the sheet stops at the most one printing holds and says how many did not go on", [labelCount(filled.lines), filled.added, filled.skipped], [MAX_LABELS, MAX_LABELS, 25]);
  eq("copies count toward the sheet being full", (() => { const base: LabelLine[] = [{ ...it("x"), copies: MAX_COPIES }]; const r = addLabels(base, Array.from({ length: MAX_LABELS }, (_, i) => it(`n${i}`))); return [labelCount(r.lines), r.added, r.skipped]; })(), [MAX_LABELS, MAX_LABELS - MAX_COPIES, MAX_COPIES]);
  eq("and copies cannot be raised past it", labelCount(setCopies(filled.lines, "m0", MAX_COPIES)), MAX_LABELS);
  eq("a label is printed once per copy, in the order chosen", printed(again.lines).map((l) => l.id), ["a", "a", "a", "a", "a", "b", "c"]);
  eq("the sizes are a few across, each named", LABEL_SIZES.map((s) => [s.id, s.across]), [["small", 3], ["large", 2]]);

  /* A row that records a new cost at the same price needs no new label. */
  eq("an item's price changed where the price itself moved, each item once", changedItems([{ itemId: "a", oldPrice: 3.79, newPrice: 3.99 }, { itemId: "b", oldPrice: 3.29, newPrice: 3.29 }, { itemId: "a", oldPrice: 3.59, newPrice: 3.79 }, { itemId: "c", oldPrice: null, newPrice: 1 }, { itemId: "d", oldPrice: 0.1 + 0.2, newPrice: 0.3 }]), ["a", "c"]);
  /* The price went up last week and an invoice changed the cost
     yesterday: the label on the shelf is still the old one. */
  eq("a cost change after it does not hide a price change", [changedItems([{ itemId: "a", oldPrice: 2, newPrice: 2 }, { itemId: "a", oldPrice: 1, newPrice: 2 }]), changedItems([{ itemId: "a", oldPrice: 1, newPrice: 2 }, { itemId: "a", oldPrice: 2, newPrice: 2 }]), changedItems([{ itemId: "a", oldPrice: 2, newPrice: 2 }])], [["a"], ["a"], []]);

  /* ---- The server and the screen. ---- */

  const root = findRoot();
  const route = readFileSync(join(root, "app/api/register/labels/route.ts"), "utf8");
  const admin = readFileSync(join(root, "lib/register/labelAdmin.ts"), "utf8");
  const pure = readFileSync(join(root, "lib/register/labels.ts"), "utf8");
  const screen = readFileSync(join(root, "components/register/ShelfLabels.tsx"), "utf8");
  const reg = readFileSync(join(root, "components/register/RegisterApp.tsx"), "utf8");
  const css = readFileSync(join(root, "app/globals.css"), "utf8");

  /* It is the price book's history, which a cashier has no screen for. */
  const verbs = route.match(/export async function (GET|POST|PUT|DELETE|PATCH)\b/g) ?? [];
  eq("which prices changed is asked by the owner, and the route only reads", [verbs, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [["export async function GET"], 1, false]);
  eq("nothing about labels is written anywhere", /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$queryRaw/.test(admin), false);
  eq("the price history is this store's, lately, newest first", /prisma\.priceChange\.findMany\(\{\s*where: \{ storeId, createdAt: \{ gte: new Date\(Date\.now\(\) - days \* DAY_MS\) \} \},\s*orderBy: \{ createdAt: "desc" \},/.test(admin) && /const days = labelDaysOf\(rawDays\);/.test(admin), true);
  /* An id is only this store's because the history row said so. */
  eq("the items are asked of this store again, priced and in use, charges left out", /prisma\.item\.findMany\(\{\s*where: \{ storeId, id: \{ in: ids \}, active: true, retailPrice: \{ gt: 0 \}, NOT: \{ upc: \{ startsWith: TAG_CODE \} \}, carriedBy: \{ none: \{\} \} \},/.test(admin) && /take: MAX_LABELS,/.test(admin), true);
  eq("which items changed is decided by the rule the checks above hold", /const ids = changedItems\(rows\);/.test(admin), true);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|labelAdmin/.test(pure), false);
  eq("nor does the screen", /lib\/prisma|register\/server|labelAdmin|lib\/auth|node:/.test(screen), false);

  eq("the labels screen is the owner's", /if \(office === "labels" && boot\.role === "OWNER"\) \{/.test(reg) && /\{isOwner && \(\s*<button className="reg-link" onClick=\{\(\) => setOffice\("labels"\)\}>/.test(reg), true);
  eq("the screen draws a barcode only from the bits the rule gives, and the digits alone otherwise", /const bits = barcodeBits\(code\);\s*if \(!bits\) return <span className="reg-labelcode">\{code\}<\/span>;/.test(screen) && /barRuns\(bits\)\.map\(\(r\) => \(\s*<rect key=\{r\.x\} x=\{r\.x\} y=\{0\} width=\{r\.w\} height=\{30\} \/>/.test(screen), true);
  /* A scanner needs clear space either side, or it reads nothing. */
  eq("each barcode has its quiet zone", /viewBox=\{`-9 0 \$\{bits\.length \+ 18\} 30`\}/.test(screen), true);
  eq("the sheet is what the list says, through the same rules", /const sheet = useMemo\(\(\) => printed\(lines\), \[lines\]\);/.test(screen) && /const r = addLabels\(lines, items\);/.test(screen) && /setLines\(setCopies\(lines, l\.id,/.test(screen), true);
  eq("an item with no price cannot be put on the sheet", /disabled=\{on\.has\(i\.id\) \|\| i\.unitCents <= 0\}/.test(screen), true);
  eq("what was left off is said", /left off: \$\{full\}\./.test(screen) && /const full = `the sheet is full at \$\{MAX_LABELS\} labels`;/.test(screen), true);
  /* Paper: only the labels, black on white, none cut in half by a page. */
  eq("printed, the sheet is all there is, and no label is split across pages", /\.reg\.reg-labels > \.reg-top,\.reg-labels \.reg-repcard\{display:none !important;\}/.test(css) && /\.reg-label\{[^}]*break-inside:avoid;page-break-inside:avoid;/.test(css) && /\.reg-labelsheet\{[^}]*background:#fff;color:#000;/.test(css) && /\.reg-labelbars svg\{[^}]*fill:#000;shape-rendering:crispEdges;\}/.test(css), true);
  eq("labels need no database update", EXPECTED_MIGRATIONS.some((m) => /label/i.test(m)), false);
}

/* ---------------------------------------------------------
   Invoices: what the store keeps for itself, the price book's
   list of new items, and store inventory.

   The person recording a delivery says which lines are the
   store's own (cups, bags, till rolls). Everything else that
   is new goes to the price book to be priced. Inventory lists
   what came in, by department.
--------------------------------------------------------- */
section("Invoices: not for sale, new items to price, store inventory");

{
  const known = (over: Partial<recv.KnownItem> = {}): recv.KnownItem => ({ itemId: "i", description: "Cups", departmentId: null, unitsPerCase: 50, unitCost: 0.4, retailPrice: 0, forSale: true, deliveries: [], ...over });
  const selling = known({ retailPrice: 2.59 });
  const ownUse = known({ forSale: false });

  eq("something new is for sale unless the line says it is the store's own", [recv.saleAfter(false, undefined), recv.saleAfter(true, undefined)], [true, false]);
  /* The wrong box ticked on a delivery must not take a selling item off the register. */
  eq("an item already selling at a price stays on sale, whatever the line says", [recv.saleAfter(true, selling), recv.saleAfter(false, selling), recv.sellingAt(selling)], [null, null, 2.59]);
  eq("one in the book with no price yet follows the line", [recv.saleAfter(true, known()), recv.saleAfter(false, known())], [false, null]);
  eq("one kept for the store goes back on sale when a delivery is left unticked", [recv.saleAfter(false, ownUse), recv.saleAfter(true, ownUse)], [true, null]);
  eq("only an item on sale at a price counts as selling", [recv.sellingAt(known()), recv.sellingAt(known({ forSale: false, retailPrice: 2 })), recv.sellingAt(undefined)], [null, null, null]);
  eq("a tick is taken at its word except on a selling item", [recv.keptForStore(true, undefined), recv.keptForStore(true, known()), recv.keptForStore(true, selling), recv.keptForStore(false, known()), recv.keptForStore(undefined, known())], [true, true, false, false, false]);

  /* Paid for, and sells for nothing: its cost is the store's, its retail is none. */
  eq("what the store keeps is costed and given no retail", recv.departmentCosts(
    [{ departmentId: "Soda", cases: 2, caseCost: 6 }, { departmentId: "Soda", cases: 1, caseCost: 3, notForSale: true }, { departmentId: "Paper", cases: 1, caseCost: 20, notForSale: true }],
    () => 0.25), [{ departmentId: "Soda", cost: 15, retail: 16 }, { departmentId: "Paper", cost: 20, retail: 0 }]);

  /* The list of price questions. */
  const change = (active: boolean | undefined): recv.ChangeRow => ({
    itemId: "i", oldCost: null, newCost: 0.4, newPrice: 0, reason: "vendor_invoice:a", effectiveOn: "2026-12-28",
    item: { upc: "071100000016", description: "Cups", unitCost: 0.4, retailPrice: 0, packSize: 50, active, department: null },
  });
  eq("nothing the store keeps for itself is asked for a price", [recv.openPriceUpdates([change(false)]).length, recv.openPriceUpdates([change(true)]).length, recv.openPriceUpdates([change(undefined)]).length], [0, 1, 1]);

  /* New from invoices. */
  const tp = (id: string, lastDate: string, description = id): recv.ToPrice => ({ id, upc: "", description, department: "", margin: 0, unitCost: 1, packSize: 1, lastDate, lastVendor: "" });
  eq("what is waiting for a price is listed newest delivery first, then by name", recv.sortToPrice([tp("b", "2026-12-01"), tp("z", "2026-12-28"), tp("a", "2026-12-28"), tp("n", "")]).map((r) => r.id), ["a", "z", "b", "n"]);
  eq("a first price is the cost at the department's margin, and nothing is made up without one", [recv.firstPrice({ unitCost: 0.75, margin: 0.25 }), recv.firstPrice({ unitCost: 0.75, margin: 0 }), recv.firstPrice({ unitCost: 0, margin: 0.25 }), recv.firstPrice({ unitCost: 0.75, margin: 0.25 }) === recv.suggestedPrice(null, 0.75, 0, 0.25)], [1.09, null, null, true]);

  /* The draft on screen. */
  const d = draftOf.blankDraft({ lines: [
    draftOf.blankLine({ key: "a", upc: "071100000016", name: "Cups" }), draftOf.blankLine({ key: "b", upc: "071100000016", name: "Cups again" }),
    draftOf.blankLine({ key: "c", upc: "049000028911", name: "Coke" }), draftOf.blankLine({ key: "d", upc: "", name: "No barcode" }), // A charge that somehow carries the cups' barcode is still a charge.
    draftOf.blankLine({ key: "e", charge: true, name: "Fee", upc: "071100000016" }),
    draftOf.blankLine({ key: "f", upc: "", name: "Another with none" }),
  ] });
  const book = { "049000028911": selling };
  const marked = draftOf.setNotForSale(d, "a", true, book);
  /* A second line of the same cups is the same cups. */
  eq("marking a line marks every line of the same product, and no other", marked.lines.map((l) => Boolean(l.notForSale)), [true, true, false, false, false, false]);
  eq("and unmarking it unmarks them", draftOf.setNotForSale(marked, "b", false, book).lines.map((l) => Boolean(l.notForSale)), [false, false, false, false, false, false]);
  eq("a selling item cannot be marked, and says why", [draftOf.setNotForSale(d, "c", true, book).lines[2].notForSale, draftOf.lockedOnSale(d.lines[2], book), draftOf.lockedOnSale(d.lines[0], book)], [false, "On sale at $2.59. To stop selling it, change it in Price book.", null]);
  /* It has no item in the price book to switch off, so the mark is not taken. */
  eq("a line with no barcode is not marked at all, and a charge is never marked", [draftOf.setNotForSale(d, "d", true, book).lines.map((l) => Boolean(l.notForSale)), draftOf.setNotForSale(d, "e", true, book) === d], [[false, false, false, false, false, false], true]);
  eq("the count of what is marked is over goods", draftOf.ownUseCount(marked), 2);
  eq("the mark is sent with the line, and never with a charge", [draftOf.asReceived(marked.lines[0]).notForSale, draftOf.asReceived(d.lines[0]).notForSale, draftOf.asReceived({ ...d.lines[4], notForSale: true }).notForSale], [true, false, false]);
  const ctx = (k: recv.KnownItem): draftOf.Context => ({ known: { "071100000016": k }, vendors: [], departments: [], today: "2026-12-29" });
  /* Marked once, remembered: nobody ticks the same cups on every delivery. */
  eq("a line of something the store keeps arrives already marked", [draftOf.applyKnown(d.lines[0], "", ctx(ownUse)).notForSale, draftOf.applyKnown(d.lines[0], "", ctx(known())).notForSale, draftOf.applyKnown({ ...d.lines[0], notForSale: true }, "", ctx(known())).notForSale, draftOf.applyKnown({ ...d.lines[0], notForSale: true }, "", ctx(selling)).notForSale], [true, false, true, false]);

  /* Store inventory. */
  const ln = (over: Partial<inv.InventoryLine>): inv.InventoryLine => ({ itemId: "coke", upc: "049000028911", description: "Coke 20oz", quantity: 24, unitCost: 1.25, date: "2026-12-10", vendor: "Bottler", department: "Soda", packSize: 24, retailPrice: 2.59, forSale: true, ...over });
  const got = inv.storeInventory([
    ln({}), ln({ quantity: 48, unitCost: 1.3, date: "2026-12-20", vendor: "Other" }), ln({ date: "2026-12-05", quantity: 12, unitCost: 1.2 }),
    ln({ itemId: "chips", upc: "1", description: "Chips", department: "Snacks", quantity: 10, unitCost: 0.5, retailPrice: 0, packSize: 1 }),
    ln({ itemId: "gum", upc: "2", description: "Gum", department: "", quantity: 20, unitCost: 0.25, retailPrice: 1, packSize: 20 }),
    // Switched off with the price it last sold at still on it.
    ln({ itemId: "cups", upc: "3", description: "Cups", department: "Soda", quantity: 100, unitCost: 0.4, retailPrice: 3, forSale: false, packSize: 50 }),
    ln({ itemId: null, upc: "", description: "Loose Bananas", department: "", quantity: 40, unitCost: 0.25, retailPrice: 0, packSize: 1 }),
    ln({ itemId: null, upc: "", description: " loose bananas ", department: "", quantity: 10, unitCost: 0.25, retailPrice: 0, packSize: 1, date: "2026-12-12" }),
    ln({ itemId: "fee", description: "Delivery", quantity: 0, unitCost: 0 }),
  ]);
  eq("inventory is by department, then what has none, what is not in the book, and what the store keeps", got.groups.map((g) => [g.key, g.name, g.items.map((i) => i.description)]), [["dept:Snacks", "Snacks", ["Chips"]], ["dept:Soda", "Soda", ["Coke 20oz"]], ["none", inv.NO_DEPARTMENT, ["Gum"]], ["nobook", inv.NOT_IN_BOOK, ["Loose Bananas"]], ["own", inv.OWN_USE, ["Cups"]]]);
  const coke = got.groups[1].items[0];
  /* Three deliveries of one item are one row: all of it, and the latest cost. */
  eq("an item is one row over every delivery, with its latest", [coke.units, coke.cost, coke.deliveries, coke.lastDate, coke.lastVendor, coke.lastCost], [84, 106.8, 3, "2026-12-20", "Other", 1.3]);
  eq("a line the price book could not take is listed under what it was called", got.groups[3].items[0], { id: "line:loose bananas", upc: "", description: "Loose Bananas", packSize: 1, units: 50, cost: 12.5, deliveries: 2, lastDate: "2026-12-12", lastVendor: "Bottler", lastCost: 0.25, retailPrice: 0, forSale: true });
  /* Under Not for sale whatever department its cost went to: nobody looks for cups under Soda. */
  eq("what the store keeps is its own group, and worth nothing at retail", [got.groups[4].units, got.groups[4].cost, got.groups[4].retail], [100, 40, 0]);
  eq("a group is totalled, and only what has a price is worth anything at retail", [got.groups[1].units, got.groups[1].cost, got.groups[1].retail, got.groups[0].retail, got.groups[2].retail], [84, 106.8, 217.56, 0, 20]);
  eq("the whole is the sum of the groups, and a charge is no stock", [got.items, got.units, got.cost, got.retail], [5, 264, 169.3, 237.56]);
  /* Chips: in the book, for sale, no price. Not the bananas, which the book never took. */
  eq("what is waiting for a price is counted", got.unpriced, 1);
  eq("nothing received is nothing listed", inv.storeInventory([]), { groups: [], items: 0, units: 0, cost: 0, retail: 0, unpriced: 0 });

  const found = inv.findInInventory(got.groups, " gum ");
  eq("a search keeps what matches, and totals what is shown", found.map((g) => [g.name, g.items.map((i) => i.description), g.units, g.cost, g.retail]), [[inv.NO_DEPARTMENT, ["Gum"], 20, 5, 20]]);
  eq("it finds by department, by barcode and by vendor, and nothing is everything", [inv.findInInventory(got.groups, "soda").map((g) => g.name), inv.findInInventory(got.groups, "049000").map((g) => g.name), inv.findInInventory(got.groups, "other").map((g) => g.name), inv.findInInventory(got.groups, "") === got.groups, inv.findInInventory(got.groups, "zzz")], [["Soda"], ["Soda"], ["Soda"], true, []]);
  eq("a count of singles reads in cases where the item comes by the case", [inv.inCases(84, 24), inv.inCases(48, 24), inv.inCases(24, 24), inv.inCases(10, 24), inv.inCases(10, 1), inv.inCases(2.5, 2), inv.inCases(0, 12)], ["3 cases + 12", "2 cases", "1 case", "", "", "", ""]);

  /* The price book's tiles. */
  eq("only what is for sale at a price has a margin", inv.bookFigures([{ unitCost: 1, retailPrice: 2, forSale: true }, { unitCost: 3, retailPrice: 2, forSale: true }, { unitCost: 1, retailPrice: 0, forSale: true }, { unitCost: 5, retailPrice: 0, forSale: false }, { unitCost: 5, retailPrice: 1, forSale: false }]), { forSale: 3, ownUse: 2, unpriced: 1, belowCost: 1, avgMargin: 0, noCost: 0 });
  eq("an empty book is all zeroes", inv.bookFigures([]), { forSale: 0, ownUse: 0, unpriced: 0, belowCost: 0, avgMargin: 0, noCost: 0 });

  /* ---- The server and the screens. ---- */

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const server = read("lib/invoices/server.ts");
  const record = server.slice(server.indexOf("export async function recordInvoice"), server.indexOf("export async function removeInvoice"));
  const pure = [read("lib/invoices/inventory.ts"), read("lib/invoices/receiving.ts")];

  eq("the arithmetic reaches no database", pure.map((t) => /lib\/prisma|node:|\.\/server/.test(t)), [false, false]);
  eq("recording goes by the rule the checks above hold", /const sale = saleAfter\(ownUse\.has\(key\), k\);/.test(record) && /active: sale !== false,/.test(record) && /\.\.\.\(sale === null \? \{\} : \{ active: sale \}\),/.test(record), true);
  eq("a product marked on one line is marked on all of its lines", /const ownUse = new Set\(lines\.filter\(\(x\) => x\.itemId && x\.l\.notForSale\)\.map\(\(x\) => x\.key\)\);/.test(record), true);
  /* The row is what puts it in front of the owner if it ever goes on sale. */
  eq("a new item leaves its row either way, and only what is for sale is counted as needing a price", /changes\.push\(\{ \.\.\.note, oldPrice: null, newPrice: 0, oldCost: null \}\);\s*if \(sale !== false\) toPrice\+\+;/.test(record) && /if \(sale === true && !\(k\.retailPrice > 0\)\) toPrice\+\+;/.test(record) && /added: toPrice \};/.test(record), true);
  eq("the purchase is costed with the mark, and a selling item's is not taken", /notForSale: keptForStore\(Boolean\(key\) && ownUse\.has\(key\), known\[l\.upc\]\)/.test(record), true);
  eq("what the store knows about a barcode says whether it is for sale", /forSale: i\.active,/.test(server) && /packSize: true, active: true \},\s*orderBy: \{ id: "asc" \}/.test(server), true);
  eq("the route takes the mark, and never on a charge", /notForSale: l\?\.charge !== true && l\?\.notForSale === true,/.test(read("app/api/invoices/route.ts")), true);
  eq("the screen sends it", /charge: l\.charge, notForSale: l\.notForSale === true,/.test(read("components/modules/invoices/ScanInvoices.tsx")), true);
  eq("the price questions are asked with the item's switch in hand", /packSize: true, active: true, department:/.test(read("app/api/invoices/prices/route.ts")), true);

  const toPrice = server.slice(server.indexOf("export async function toPrice"), server.indexOf("export type SaleSwitch"));
  eq("new from invoices is this store's, for sale, unpriced, and came in on one of its invoices", /where: \{ storeId, active: true, retailPrice: \{ lte: 0 \}, NOT: \{ upc: \{ startsWith: TAG_CODE \} \}, invoiceLines: \{ some: \{ invoice: \{ storeId \} \} \} \},/.test(toPrice) && /take: MAX_TO_PRICE,/.test(toPrice) && /invoice: \{ storeId \} \},\s*select: \{ itemId: true, invoiceId: true,/.test(toPrice), true);
  const sw = server.slice(server.indexOf("export async function setForSale"), server.indexOf("/* ---------------- Store inventory"));
  eq("the switch proves the item is the store's, and writes with the store named", /prisma\.item\.findFirst\(\{ where: \{ id: itemId, storeId \}/.test(sw) && /prisma\.item\.updateMany\(\{ where: \{ id: item\.id, storeId \}, data: \{ active: forSale \} \}\)/.test(sw), true);
  /* Tag-alongs switches those itself, and a charge "for sale" would ring alone. */
  eq("a charge that rides on other items is not switched here", /if \(item\.upc\.startsWith\(TAG_CODE\) \|\| item\._count\.carriedBy > 0\) \{\s*return \{ ok: false, status: 409,/.test(sw), true);
  const between = server.slice(server.indexOf("export async function receivedBetween"));
  eq("inventory reads this store's purchases, invoices and lines, held to the days asked", /prisma\.purchase\.findMany\(\{ where: \{ storeId, date: \{ gte: start, lte: end \} \}/.test(between) && /where: \{ storeId, OR: \[\{ id: \{ in: bought\.map\(\(p\) => p\.id\) \} \}, \{ invoiceDate: \{ gte: start, lte: end \} \}\] \},/.test(between) && /\.filter\(\(i\) => i\.date >= start && i\.date <= end\);/.test(between) && /quantity: \{ gt: 0 \}, invoice: \{ storeId \} \},/.test(between), true);
  eq("a line with no item is for sale, and an item says for itself", /forSale: l\.item\?\.active \?\? true,/.test(between), true);

  const routes = ["app/api/invoices/inventory/route.ts", "app/api/pricebook/unpriced/route.ts", "app/api/pricebook/forsale/route.ts"].map(read);
  eq("each new route asks who is signed in and works on their store", routes.map((r) => /const \{ session, response \} = await requireSession\(request\);\s*if \(!session\) return response;/.test(r) && /session\.storeId/.test(r) && !/storeId: (body|q)\b/.test(r)), [true, true, true]);
  eq("the inventory route refuses days that are not days", /if \(!isRouteDate\(start\) \|\| !isRouteDate\(end\) \|\| start > end\) return NextResponse\.json\(\{ error: "Check the dates\." \}, \{ status: 400 \}\);/.test(routes[0]), true);
  eq("the switch takes a yes or a no and nothing else", /typeof body\?\.itemId !== "string" \|\| typeof body\.forSale !== "boolean"/.test(routes[2]), true);
  /* Invoices, the price book and inventory are the owner's: a cashier has no screen for them. */
  eq("a cashier reaches none of it", [canAccess("CLERK", "/api/invoices/inventory", "GET"), canAccess("CLERK", "/api/pricebook/unpriced", "GET"), canAccess("CLERK", "/api/pricebook/forsale", "POST"), canAccess("OWNER", "/api/pricebook/forsale", "POST")], [false, false, false, true]);

  const draftScreen = read("components/modules/invoices/DraftInvoice.tsx");
  eq("the box on a line is the draft's rule, locked where an item is selling, and absent on a charge", /locked=\{lockedOnSale\(l, known\)\}/.test(draftScreen) && /onOwnUse=\{\(on\) => onChange\(\(x\) => setNotForSale\(x, l\.key, on, known\)\)\}/.test(draftScreen) && /\{!l\.charge && \(\s*<label\s+className=\{`inv-own/.test(draftScreen) && /checked=\{Boolean\(l\.notForSale\) && !out\} disabled=\{locked !== null \|\| out !== null\}/.test(draftScreen), true);
  const book2 = read("components/modules/ShiftModule.tsx");
  eq("the price book lists what is new from invoices, and lands there when there is some", /useCollection\("\/api\/pricebook\/unpriced", onToast\)/.test(book2) && /const tab = picked \?\? \(!fresh\.loading && waiting\.length > 0 \? "new" : "scan"\);/.test(book2) && /\{tab === "new" && <NewFromInvoices rows=\{waiting\}/.test(book2), true);
  eq("its tiles are the figures the checks above hold, and the list has the switch", /bookFigures\(items\.map\(\(i\) => \(\{ unitCost: Number\(i\.unitCost\), retailPrice: Number\(i\.retailPrice\), forSale: i\.active !== false, charge: isCharge\(String\(i\.upc\)\) \}\)\)\)/.test(book2) && /\{ key: "active", label: "For sale", type: "checkbox" \},/.test(book2), true);
  const fresh = read("components/modules/invoices/ToPrice.tsx");
  eq("pricing a new item goes to the route that leaves a dated row, and marking it to the switch", /send\("\/api\/invoices\/prices", \{ itemId: r\.id, price: asked \}/.test(fresh) && /send\("\/api\/pricebook\/forsale", \{ itemId: r\.id, forSale: false \}/.test(fresh) && /disabled=\{busy \|\| !\(asked > 0\)\}/.test(fresh), true);
  eq("a price under cost is said before it is saved", /\{asked > 0 && cost > 0 && asked < cost && <span className="badge-80">below cost<\/span>\}/.test(read("components/modules/invoices/PriceBox.tsx")), true);
  const invScreen = read("components/modules/StoreInventory.tsx");
  eq("the inventory screen shows the search through the rule, and reaches no database", /findInInventory\(data\.groups, find\)/.test(invScreen) && !/lib\/prisma|invoices\/server|node:/.test(invScreen + fresh) && /fetch\(`\/api\/invoices\/inventory\?start=\$\{start\}&end=\$\{end\}`, \{ signal: ac\.signal \}\)/.test(invScreen), true);
  /* A window asked for and then changed must not be answered by the other. */
  eq("an answer for other days is not shown", /const data = got\?\.range === range \? got\.data : null;/.test(invScreen), true);
  eq("Inventory shows it whether or not the day sheets have figures", /\{mode === "inventory" && <StoreInventory start=\{start\} end=\{end\} onToast=\{onToast\} \/>\}\s*\{loading \|\| !t \? \(/.test(read("components/modules/ReportModule.tsx")), true);
  eq("none of this needs a database update", EXPECTED_MIGRATIONS.length, 41);
}

/* ---------------------------------------------------------
   The register: bulk changes.

   One change made to many items at once, shown item by item before it
   is written. It rewrites prices by the hundred, so what matters is
   that the preview and the write are one rule, that nothing is changed
   that cannot sensibly be, and that only the owner can reach it.
--------------------------------------------------------- */
section("The register: bulk changes");

{
  const it = (over: Partial<bulk.BulkItem> = {}): bulk.BulkItem => ({ id: "a", upc: "1", description: "Cola", departmentId: "d1", priceCents: 259, cost: 1.25, quickKey: false, forSale: true, isTag: false, ...over });
  const pct = (percent: number, rounding: bulk.Rounding = "none"): bulk.BulkChange => ({ kind: "percent", percent, rounding });
  const cents = (c: bulk.BulkChange, i = it()) => { const r = bulk.bulkOn(i, c); return r.does === "change" ? r.cents : r.does; };

  eq("a price ending is the next one up, and a price already there stays", [bulk.rounded(285, "nine"), bulk.rounded(289, "nine"), bulk.rounded(290, "nine"), bulk.rounded(285, "ninetynine"), bulk.rounded(299, "ninetynine"), bulk.rounded(300, "ninetynine"), bulk.rounded(285, "none"), bulk.rounded(5, "nine"), bulk.rounded(5, "ninetynine")], [289, 289, 299, 299, 299, 399, 285, 9, 99]);
  eq("a percent moves the price up or down, to the cent", [cents(pct(10)), cents(pct(-10)), cents(pct(6)), cents(pct(10, "nine")), cents(pct(10, "ninetynine")), cents(pct(-50, "nine"))], [285, 233, 275, 289, 299, 139]);
  eq("an amount moves it by that much", [cents({ kind: "amount", cents: 25, rounding: "none" }), cents({ kind: "amount", cents: -25, rounding: "none" }), cents({ kind: "amount", cents: 25, rounding: "nine" })], [284, 234, 289]);
  /* Margin is the share of the PRICE that is profit: $0.70 at 30% is $1.00, not $0.91. */
  eq("a margin prices from what it costs", [cents({ kind: "margin", percent: 30, rounding: "none" }, it({ cost: 0.7 })), cents({ kind: "margin", percent: 50, rounding: "none" }), cents({ kind: "margin", percent: 50, rounding: "nine" }), cents({ kind: "margin", percent: 30, rounding: "none" }, it({ cost: 0.7, priceCents: 0 }))], [100, 250, "same", 100]);
  eq("a price that would not move is left alone", [bulk.bulkOn(it({ priceCents: 289 }), pct(0.1, "nine")), bulk.bulkOn(it(), { kind: "margin", percent: 50, rounding: "nine" })], [{ does: "same" }, { does: "same" }]);

  const why = (i: bulk.BulkItem, c: bulk.BulkChange) => { const r = bulk.bulkOn(i, c); return r.does === "skip" ? r.why : r.does; };
  /* A share of nothing is nothing, and an amount added to it would invent a price nobody chose. */
  eq("an item with no price is not given one by a percent or an amount", [why(it({ priceCents: 0 }), pct(10)), why(it({ priceCents: 0 }), { kind: "amount", cents: 100, rounding: "none" })], ["No price yet.", "No price yet."]);
  eq("nor is one with no cost priced from its cost", why(it({ cost: 0 }), { kind: "margin", percent: 30, rounding: "none" }), "No cost on file to price from.");
  eq("a price is never taken to nothing, nor past the most", [why(it({ priceCents: 20 }), { kind: "amount", cents: -20, rounding: "none" }), why(it({ priceCents: 20 }), { kind: "amount", cents: -50, rounding: "none" }), why(it({ priceCents: 90_000_00 }), pct(100)), cents({ kind: "amount", cents: -19, rounding: "none" }, it({ priceCents: 20 }))], ["That would take the price to nothing.", "That would take the price to nothing.", "That is more than any price.", 1]);
  /* A deposit is priced by law, and Tag-alongs switches it on and off itself. */
  const tag = it({ isTag: true });
  eq("a charge that rings with other items is never changed here", [pct(10), { kind: "department", departmentId: "d2" } as bulk.BulkChange, { kind: "quickKey", on: true } as bulk.BulkChange, { kind: "forSale", on: false } as bulk.BulkChange].map((c) => bulk.bulkOn(tag, c).does), ["skip", "skip", "skip", "skip"]);
  eq("what is not for sale is not repriced, nor given a button", [why(it({ forSale: false }), pct(10)), why(it({ forSale: false }), { kind: "margin", percent: 30, rounding: "none" }), why(it({ forSale: false }), { kind: "quickKey", on: true }), why(it({ forSale: false, quickKey: true }), { kind: "quickKey", on: false })], ["Not for sale.", "Not for sale.", "Not for sale.", "change"]);
  eq("a move, a button and the switch change only what is not already so", [why(it(), { kind: "department", departmentId: "d2" }), why(it(), { kind: "department", departmentId: "d1" }), why(it({ departmentId: null }), { kind: "department", departmentId: "d1" }), why(it(), { kind: "quickKey", on: true }), why(it(), { kind: "quickKey", on: false }), why(it(), { kind: "forSale", on: false }), why(it(), { kind: "forSale", on: true }), why(it({ forSale: false }), { kind: "forSale", on: true })], ["change", "same", "change", "change", "same", "change", "same", "change"]);

  const plan = bulk.bulkPlan([it(), it({ id: "b", priceCents: 0 }), it({ id: "c", isTag: true }), it({ id: "d", priceCents: 130, cost: 1.25 }), it({ id: "e", priceCents: 289 })], pct(-10, "nine"));
  /* d: $1.30 down 10% is $1.17, up to $1.19: under its cost of $1.25. */
  eq("a plan counts what changes, what stays, what cannot, and what would sell under cost", [plan.changing, plan.same, plan.skipped, plan.belowCost, plan.rows.map((r) => r.result.does)], [3, 0, 2, 1, ["change", "skip", "skip", "change", "change"]]);
  eq("under cost is under, not at, and never for an item with no cost", [bulk.underCost(it(), 124), bulk.underCost(it(), 125), bulk.underCost(it({ cost: 0 }), 1), bulk.bulkPlan([it({ cost: 0 })], pct(-90)).belowCost], [true, false, false, 0]);
  eq("the screen marks a price under cost by the same rule", /const under = r\?\.does === "change" && r\.cents !== undefined && underCost\(i, r\.cents\);/.test(readFileSync(join(findRoot(), "components/register/BulkChanges.tsx"), "utf8")), true);

  eq("the change is said in a few words", [bulk.bulkWords(pct(6)), bulk.bulkWords(pct(-6, "nine")), bulk.bulkWords({ kind: "amount", cents: -25, rounding: "ninetynine" }), bulk.bulkWords({ kind: "margin", percent: 30, rounding: "none" }), bulk.bulkWords({ kind: "department", departmentId: "x" }, "Soda"), bulk.bulkWords({ kind: "quickKey", on: false }), bulk.bulkWords({ kind: "forSale", on: false })], ["up 6%", "down 6%, ending in 9", "down $0.25, ending in .99", "priced from cost at a 30% margin", "moved to Soda", "taken off the register's buttons", "marked not for sale"]);

  /* What arrives from a form is not trusted to be a change. */
  const bad = (raw: unknown) => typeof bulk.bulkChangeOf(raw) === "string";
  eq("a change is read from what was sent", [bulk.bulkChangeOf({ kind: "percent", percent: "6", rounding: "nine" }), bulk.bulkChangeOf({ kind: "percent", percent: -12.5 }), bulk.bulkChangeOf({ kind: "amount", cents: 24.6, rounding: "x" }), bulk.bulkChangeOf({ kind: "margin", percent: 30, rounding: "ninetynine" }), bulk.bulkChangeOf({ kind: "department", departmentId: "d" }), bulk.bulkChangeOf({ kind: "forSale", on: false })], [{ kind: "percent", percent: 6, rounding: "nine" }, { kind: "percent", percent: -12.5, rounding: "none" }, { kind: "amount", cents: 25, rounding: "none" }, { kind: "margin", percent: 30, rounding: "ninetynine" }, { kind: "department", departmentId: "d" }, { kind: "forSale", on: false }]);
  eq("and one that makes no sense is refused", [{ kind: "percent", percent: 0 }, { kind: "percent", percent: -100 }, { kind: "percent", percent: 501 }, { kind: "percent", percent: "x" }, { kind: "amount", cents: 0 }, { kind: "amount", cents: 1e12 }, { kind: "margin", percent: 0 }, { kind: "margin", percent: 100 }, { kind: "department" }, { kind: "department", departmentId: "" }, { kind: "quickKey", on: "yes" }, { kind: "delete" }, null].map(bad), [true, true, true, true, true, true, true, true, true, true, true, true, true]);
  eq("the items are named once each, some and not too many", [bulk.bulkIdsOf(["a", "b", "a", 3, ""]), typeof bulk.bulkIdsOf([]), typeof bulk.bulkIdsOf("a"), typeof bulk.bulkIdsOf(Array.from({ length: bulk.MAX_BULK + 1 }, (_, i) => `i${i}`)), (bulk.bulkIdsOf(Array.from({ length: bulk.MAX_BULK }, (_, i) => `i${i}`)) as string[]).length], [["a", "b"], "string", "string", "string", bulk.MAX_BULK]);
  eq("what to choose from is a department and part of a name", [bulk.bulkFilterOf({ departmentId: "d1", q: "  cola " }), bulk.bulkFilterOf({ departmentId: 5, q: null })], [{ departmentId: "d1", q: "cola" }, { departmentId: "", q: "" }]);

  /* ---- The server and the screen. ---- */

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const route = read("app/api/register/bulk/route.ts");
  const admin = read("lib/register/bulkAdmin.ts");
  const screen = read("components/register/BulkChanges.tsx");
  const reg = read("components/register/RegisterApp.tsx");

  /* Everything under /api/register/ is reachable by a cashier. */
  eq("both verbs ask for the owner", [(route.match(/export async function (GET|POST)\b/g) ?? []).length, (route.match(/await requireOwner\(request\)/g) ?? []).length, /requireSession/.test(route)], [2, 2, false]);
  eq("the route reads the change and the ids through the rules, and refuses either", /const ids = bulkIdsOf\(body\?\.ids\);\s*if \(typeof ids === "string"\) return NextResponse\.json\(\{ error: ids \}, \{ status: 400 \}\);\s*const change = bulkChangeOf\(body\?\.change\);\s*if \(typeof change === "string"\) return NextResponse\.json\(\{ error: change \}, \{ status: 400 \}\);/.test(route), true);
  eq("the items to choose from are this store's", /const where: Prisma\.ItemWhereInput = \{\s*storeId,/.test(admin) && /prisma\.department\.findMany\(\{ where: \{ storeId, active: true \}/.test(admin), true);
  /* An id is only this store's once the store has said so. */
  eq("the ids are asked of the store again, and one that is not its own stops everything", /const rows = await prisma\.item\.findMany\(\{ where: \{ storeId, id: \{ in: ids \} \}, select: SELECT \}\);\s*(\/\/[^\n]*\n\s*)?if \(rows\.length !== ids\.length\) return bad\(/.test(admin), true);
  eq("a department moved to is this store's and in use", /prisma\.department\.findFirst\(\{ where: \{ id: change\.departmentId, storeId, active: true \}/.test(admin), true);
  eq("what is written is decided by the rule the preview used, on the item as it is now", /result: bulkOn\(shape\(r\), change\)/.test(admin) && /bulkPlan\(chosen, change\)/.test(screen), true);
  eq("the prices are written with the store named, and a dated row for each", /WHERE i\.id = v\.id AND i\."storeId" = \$\{storeId\}/.test(admin) && /prisma\.priceChange\.createMany\(\{\s*data: doing\.map\(\(p, n\) => \(\{ storeId, itemId: p\.item\.id, oldPrice: toDollars\(p\.item\.priceCents\), newPrice: prices\[n\], reason: "bulk", effectiveOn: today \}\)\),/.test(admin), true);
  /* All of it or none: half a price rise is worse than none. */
  eq("the prices and their history are one transaction", /await prisma\.\$transaction\(\[\s*(\/\*[\s\S]*?\*\/\s*)?prisma\.\$executeRaw`/.test(admin), true);
  eq("the other changes name the store too, and only what changes is written", /await prisma\.item\.updateMany\(\{ where: \{ storeId, id: \{ in: changing \} \}, data \}\);/.test(admin) && /if \(doing\.length === 0\) return \{ ok: true, \.\.\.counts \};/.test(admin), true);
  eq("a charge is known by its code or by being carried", /isTag: i\.upc\.startsWith\(TAG_CODE\) \|\| i\._count\.carriedBy > 0,/.test(admin), true);
  eq("the arithmetic reaches no database", /prisma|node:|\.\/server|bulkAdmin/.test(read("lib/register/bulk.ts")), false);
  eq("nor does the screen", /lib\/prisma|register\/server|bulkAdmin|lib\/auth|node:/.test(screen), false);

  eq("the screen is the owner's, opened from the prices menu", /if \(office === "bulk" && boot\.role === "OWNER"\) \{/.test(reg) && /onBulk=\{\(\) => \{\s*close\(\);\s*setOffice\("bulk"\);/.test(reg), true);
  /* Hundreds of prices on one press: it is asked twice. */
  eq("nothing is written on the first press", /if \(!sure\) return setSure\(true\);/.test(screen) && /disabled=\{busy \|\| plan\.changing === 0\}/.test(screen), true);
  eq("only the items still ticked are sent", /body: JSON\.stringify\(\{ ids: chosen\.map\(\(i\) => i\.id\), change \}\)/.test(screen) && /\.filter\(\(i\) => !off\.has\(i\.id\)\)/.test(screen), true);
  eq("a price under cost is said before it is written", /\{plan\.belowCost > 0 && <p className="reg-bad">/.test(screen), true);
  eq("the till fetches its prices again afterwards", /onChanged\(\);\s*\}/.test(screen) && /onChanged=\{\(\) => void loadBoot\(\)\}\s*\/>\s*\);\s*\}\s*if \(office === "labels"/.test(reg), true);
  eq("bulk changes need no database update", EXPECTED_MIGRATIONS.some((m) => /bulk/i.test(m)), false);
}

/* ---------------------------------------------------------
   The register: who is ringing.

   One clerk login is often the whole shift's. An employee signs in at
   the till with the PIN they clock in with, and what is rung there
   carries their name. The name has to be one the server put there after
   seeing a PIN, it must grant nothing, and it must stop standing when
   the PIN changes or the person leaves.
--------------------------------------------------------- */
section("The register: who is ringing");

{
  const now = 1_800_000_000;
  const r: ring.Ringing = { storeId: "s1", cashierId: "c1", pin: "mark", exp: now + 60 };

  eq("a sign-in is read only if it is the right shape", [ring.ringingOf(r), ring.ringingOf({ ...r, extra: 1 }), ring.ringingOf({ ...r, storeId: "" }), ring.ringingOf({ ...r, cashierId: 5 }), ring.ringingOf({ ...r, pin: undefined }), ring.ringingOf({ ...r, exp: "9" }), ring.ringingOf({ ...r, exp: NaN }), ring.ringingOf({ ...r, storeId: "x".repeat(101) }), ring.ringingOf(null), ring.ringingOf("x")], [r, r, null, null, null, null, null, null, null, null]);
  /* Longer than anybody works, shorter than a day: tomorrow's opener is asked again. */
  eq("a sign-in lasts a shift, not a week", [ring.ringingUntil(now) - now, ring.RINGING_HOURS >= 8 && ring.RINGING_HOURS < 24], [ring.RINGING_HOURS * 3600, true]);
  eq("it stands in its own store, until it runs out, while the PIN is the one it was made with", [ring.stillRinging(r, "s1", "mark", now), ring.stillRinging(r, "s2", "mark", now), ring.stillRinging(r, "s1", "mark", now + 60), ring.stillRinging(r, "s1", "mark", now + 59), ring.stillRinging(r, "s1", "other", now), ring.stillRinging(r, "s1", null, now)], [true, false, false, true, false, false]);
  eq("it is kept apart from the login, and sent only to the register", [readFileSync(join(findRoot(), "lib/auth/session.ts"), "utf8").includes(`"${ring.RINGING_COOKIE}"`), ring.RINGING_COOKIE.length > 0, ring.RINGING_PATH], [false, true, "/api/register"]);

  /* ---- The seal: a cookie is whatever the browser sends back. ---- */

  const had = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "check-secret-one-check-secret-one";
  const sealed = ringSeal.seal(r);
  const [json, sig] = sealed.split(".");
  const other = Buffer.from(JSON.stringify({ ...r, cashierId: "c2" })).toString("base64url");
  /* The login cookie is signed over its words alone. Were this one too,
     a value signed for one purpose could be offered for the other. */
  const asLogin = ringHmac("sha256", process.env.AUTH_SECRET).update(json).digest("base64url");
  eq("what the server sealed is read back", ringSeal.unseal(sealed), r);
  eq("a sign-in that was altered, or signed some other way, is not believed", [ringSeal.unseal(`${other}.${sig}`), ringSeal.unseal(`${json}.${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`), ringSeal.unseal(`${json}.${asLogin}`), ringSeal.unseal(json), ringSeal.unseal(`${json}.`), ringSeal.unseal(""), ringSeal.unseal("a.b"), ringSeal.unseal(`.${sig}`)], [null, null, null, null, null, null, null, null]);
  const junk = Buffer.from("not json").toString("base64url");
  const signed = (j: string) => `${j}.${ringHmac("sha256", process.env.AUTH_SECRET as string).update(`ringing.${j}`).digest("base64url")}`;
  eq("even rightly signed, nonsense is nobody", [ringSeal.unseal(signed(junk)), ringSeal.unseal(signed(Buffer.from(JSON.stringify({ storeId: "s1" })).toString("base64url")))], [null, null]);
  process.env.AUTH_SECRET = "check-secret-two-check-secret-two";
  eq("nor is one sealed with another secret", ringSeal.unseal(sealed), null);
  if (had === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = had;

  const hash = "scrypt$abc$0123456789abcdef";
  eq("the mark of a PIN says nothing of the PIN, and changes when the PIN does", [ringSeal.pinMark(hash) === ringSeal.pinMark(hash), ringSeal.pinMark(hash) === ringSeal.pinMark(`${hash}x`), ringSeal.pinMark(hash).length, hash.includes(ringSeal.pinMark(hash)) || ringSeal.pinMark(hash).includes("abc$")], [true, false, 16, false]);

  /* ---- The server and the screen. ---- */

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const admin = read("lib/register/personAdmin.ts");
  const sealSrc = read("lib/register/personSeal.ts");
  const who = read("lib/register/who.ts");
  const route = read("app/api/register/person/route.ts");
  const boot = read("app/api/register/boot/route.ts");
  const screen = read("components/register/WhoRings.tsx");
  const reg = read("components/register/RegisterApp.tsx");
  const fn = (name: string) => {
    const from = admin.indexOf(`export async function ${name}(`);
    const next = admin.indexOf("\nexport ", from + 10);
    return from < 0 ? "" : admin.slice(from, next < 0 ? undefined : next);
  };

  const signIn = fn("signIn");
  /* The name on a sale is the one a PIN proved, never one that was sent. */
  eq("signing in is proved by the employee's own PIN, before anything is remembered", [/const proved = await provePin\(storeId, body\?\.cashierId, body\?\.pin, new Date\(\)\);\s*if \(!proved\.ok\) return proved;/.test(signIn), signIn.indexOf("if (!proved.ok) return proved;") < signIn.indexOf(".set(RINGING_COOKIE"), /body\?\.name/.test(signIn + route)], [true, true, false]);
  eq("the sign-in is tied to this store and to the PIN on file", /seal\(\{ storeId, cashierId: id, pin: pinMark\(row\.pinHash\), exp: ringingUntil\(Math\.floor\(Date\.now\(\) \/ 1000\)\) \}\)/.test(signIn) && /prisma\.cashier\.findFirst\(\{ where: \{ id, storeId, active: true \}, select: \{ pinHash: true \} \}\)/.test(signIn), true);
  /* httpOnly: a script on the page can neither read it nor write one. */
  eq("it is kept where the page cannot touch it", /const cookie = \{ httpOnly: true, secure: process\.env\.NODE_ENV === "production", sameSite: "lax" as const, path: RINGING_PATH \};/.test(admin) && /\.set\(RINGING_COOKIE, sealed, \{ \.\.\.cookie, maxAge: RINGING_HOURS \* 3600 \}\)/.test(signIn), true);
  eq("signing off clears it on the path it was set on", /\.set\(RINGING_COOKIE, "", \{ \.\.\.cookie, maxAge: 0 \}\)/.test(fn("signOff")), true);

  const nowFn = fn("ringingNow");
  eq("who is ringing is read from the seal, then asked of this store", [/const r = raw \? unseal\(raw\) : null;\s*if \(!r\) return null;/.test(nowFn), /prisma\.cashier\.findFirst\(\{ where: \{ id: r\.cashierId, storeId, active: true \}/.test(nowFn)], [true, true]);
  eq("and stands only while the rules say so", /const pinNow = person\?\.pinHash \? pinMark\(person\.pinHash\) : null;\s*if \(!person \|\| !stillRinging\(r, storeId, pinNow, Math\.floor\(Date\.now\(\) \/ 1000\)\)\) return null;\s*return \{ id: person\.id, name: person\.name \};/.test(nowFn), true);
  eq("the seal is signed under its own label, with the app's secret", /createHmac\("sha256", secret\(\)\)\.update\(`ringing\.\$\{json\}`\)/.test(sealSrc) && /timingSafeEqual\(a, b\)/.test(sealSrc) && /process\.env\.AUTH_SECRET/.test(sealSrc), true);
  eq("whether anybody can sign in is this store's employees with a PIN", /prisma\.cashier\.count\(\{ where: \{ storeId, active: true, pinHash: \{ not: null \} \} \}\)/.test(fn("canSignIn")), true);

  /* A PIN names a person. What a till may do alone is the login's. */
  eq("the name is the employee's, the role is always the login's", [/ringingNow\(session\.storeId\)/.test(who), /cashier: person\?\.name \?\? login, role: session\.role,/.test(who), /person\.role|ringing\.role/.test(who + admin)], [true, true, false]);
  eq("the drawer is still the login's, whoever is ringing on it", (read("lib/register/server.ts").match(/currentShift\(storeId, who\.userId\)/g) ?? []).length >= 2, true);

  eq("the route is the cashiers' own: every verb asks only for a sign-in to the till", [(route.match(/export async function (GET|POST|DELETE)\b/g) ?? []).length, (route.match(/const \{ session, response \} = await requireSession\(request\);\s*if \(!session\) return response;/g) ?? []).length], [3, 3]);
  eq("the list is names and whether there is a PIN, and nothing of the clock", /people\.map\(\(p\) => \(\{ id: p\.id, name: p\.name, hasPin: p\.hasPin \}\)\)/.test(route) && !/state|since|pinHash/.test(route), true);
  eq("the till is told who is ringing by the server", /cashier: who\.cashier, role: who\.role, login: who\.login \?\? "", ringing: who\.ringing \?\? null, staffPins/.test(boot), true);

  eq("the screen sends who and the PIN, and never a name", [/send\("POST", \{ cashierId: person\.id, pin \}\)/.test(screen), (screen.match(/send\("POST"/g) ?? []).length, (screen.match(/JSON\.stringify\(/g) ?? []).length], [true, 1, 1]);
  eq("the PIN is typed unseen", /className="reg-pin"\s*type="password"\s*inputMode="numeric"\s*autoComplete="off"/.test(screen), true);
  eq("the till asks the server again once somebody signs in or off", /onChanged=\{\(said\) => \{\s*close\(\);\s*note\(said\);\s*(\/\/[^\n]*\n\s*)?void loadBoot\(\);/.test(reg), true);
  eq("the name is a button only where somebody has a PIN to sign in with", /\{boot\.staffPins \|\| boot\.ringing \? \(/.test(reg) && /<span className="reg-who">\{boot\.cashier\}<\/span>/.test(reg), true);
  eq("the rules reach no database and no secret", /prisma|node:|next\/headers|AUTH_SECRET|personAdmin/.test(read("lib/register/person.ts")), false);
  eq("nor does the seal reach the database", /prisma|next\/headers|personAdmin/.test(sealSrc), false);
  eq("nor does the screen reach the server's half", /lib\/prisma|personAdmin|personSeal|lib\/auth|node:/.test(screen), false);
  eq("signing in to ring needs no database update", EXPECTED_MIGRATIONS.some((m) => /ringing|person|signin/i.test(m)), false);
}

/* ------------------------------------------------------------------ */
section("Invoices: the margin beside the price");
{
  /* Where a price is set after a delivery — Price book → New from
     invoices, and Invoices → Price updates — the margin it makes is shown
     beside it, and a margin can be typed to set the price. */
  eq("a price says what margin it makes, to one place", [recv.marginPercent(1.37, 1.96), recv.marginPercent(2.25, 3), recv.marginPercent(0.7, 0.99), recv.marginPercent(2, 2)], [30.1, 25, 29.3, 0]);
  eq("below cost it is negative, and said as it is", recv.marginPercent(1.37, 1), -37);
  eq("with no price or no cost there is no margin to show", [recv.marginPercent(1.37, 0), recv.marginPercent(0, 2.49), recv.marginPercent(-1, 2.49)], [null, null, null]);
  eq("a margin sets the price that makes it, to the cent", [recv.priceAtMargin(1.37, 30), recv.priceAtMargin(2.25, 35), recv.priceAtMargin(0.7, 50), recv.priceAtMargin(1.37, 30.5)], [1.96, 3.46, 1.4, 1.97]);
  eq("it is margin, not markup: 30% on $100 is $142.86, not $130", recv.priceAtMargin(100, 30), 142.86);
  eq("no margin is the cost itself, and 99 is the most", [recv.priceAtMargin(1.37, 0), recv.priceAtMargin(1.37, 99)], [1.37, 137]);
  eq("a margin that is not one sets no price", [recv.priceAtMargin(1.37, 100), recv.priceAtMargin(1.37, 99.5), recv.priceAtMargin(1.37, -5), recv.priceAtMargin(1.37, NaN), recv.priceAtMargin(1.37, Infinity)], [null, null, null, null, null]);
  eq("nor does any margin with no cost to work from", [recv.priceAtMargin(0, 30), recv.priceAtMargin(-2, 30)], [null, null]);
  const drift: string[] = [];
  for (const cost of [1, 1.37, 2.25, 4.99, 12.5, 37.8]) for (const pct of [5, 20, 25, 30, 33.3, 40, 50, 65]) {
    const back = recv.marginPercent(cost, recv.priceAtMargin(cost, pct)!);
    if (back === null || Math.abs(back - pct) > 0.5) drift.push(`${cost}@${pct}=${back}`);
  }
  eq("the price a margin sets makes that margin, give or take the cent it was rounded to", drift, []);

  const read = (f: string) => readFileSync(join(findRoot(), f), "utf8");
  const box = read("components/modules/invoices/PriceBox.tsx");
  eq("a typed margin sets the price through the rule, and only where there is one", /const next = e\.target\.value\.trim\(\) === "" \? null : priceAtMargin\(cost, Number\(e\.target\.value\)\);\s*if \(next !== null\) onPrice\(next\.toFixed\(2\)\);/.test(box), true);
  eq("the margin shown is what was typed, or else what the price makes", /const made = marginPercent\(cost, asked\);\s*const margin = typed \?\? \(made === null \? "" : String\(made\)\);/.test(box), true);
  eq("typing a price lets go of the typed margin", /onChange=\{\(e\) => \{\s*setTyped\(null\);\s*onPrice\(e\.target\.value\);\s*\}\}/.test(box), true);
  eq("a margin that sets no price is said", /const noPrice = typed !== null && typed\.trim\(\) !== "" && priceAtMargin\(cost, Number\(typed\)\) === null;/.test(box) && /\{noPrice && <span className="badge-80">0 to 99<\/span>\}/.test(box), true);
  eq("with no cost on file there is no margin box", /\{cost > 0 && \(\s*<label className="inv-margin">/.test(box), true);
  eq("New from invoices prices against what the item costs", /<PriceBox cost=\{r\.unitCost\} price=\{price\} onPrice=\{setPrice\}/.test(read("components/modules/invoices/ToPrice.tsx")), true);
  eq("a cost change prices against what it costs now, not what it did", /<PriceBox cost=\{r\.newCost\} price=\{price\} onPrice=\{setPrice\}/.test(read("components/modules/invoices/PriceUpdates.tsx")), true);
  eq("the box reaches no database", /lib\/prisma|invoices\/server|node:/.test(box), false);
}

section("Fuel: a day starts from the books");
{
  /* Found by running a store's day through the screens: every reading
     started from an empty tank, a delivery had to be typed twice, and the
     delivery form offered the grocery vendors instead of the jobbers. */
  const gallons = (open: number, delivered: number, sold: number, actual: number) => ({ openGallons: open, deliveredGallons: delivered, soldGallons: sold, actualGallons: actual });
  eq("a tank ends on its stick when it was stuck", readingEnd(gallons(4000, 3000, 1250.5, 5740)), 5740);
  eq("and on the book figure when it was not", readingEnd(gallons(4000, 3000, 1250.5, 0)), 5749.5);

  const line = (grade: string, grossGallons: number, netGallons: number) => ({ grade, grossGallons, netGallons, amount: 0, taxFreight: 0 });
  eq("what went in the ground is gross, the fuel as it lies", gallonsIn([{ lines: [line("REG", 3010, 3000)] }]), { REG: 3010 });
  eq("net when gross was never keyed, rather than a tank that took nothing", gallonsIn([{ lines: [line("DSL", 0, 500)] }]), { DSL: 500 });
  eq("two drops of a grade on one day are one figure", gallonsIn([{ lines: [line("REG", 3010, 3000), line("DSL", 0, 500)] }, { lines: [line("REG", 1000.5, 990)] }]), { REG: 4010.5, DSL: 500 });
  eq("a line with no gallons puts nothing in", gallonsIn([{ lines: [line("PRE", 0, 0)] }]), {});

  const tanks = [{ id: "t1", grade: "REG" }, { id: "t2", grade: "DSL" }];
  const facts = tankFacts(tanks, { t1: 5740 }, { REG: 3010 });
  eq("a tank is known by its last reading and the day's delivery", facts.t1, { carried: 5740, delivered: 3010 });
  eq("a tank never read is unknown, which is not empty", facts.t2, { carried: null, delivered: null });
  const twin = tankFacts([{ id: "a", grade: "REG" }, { id: "b", grade: "REG" }, { id: "c", grade: "DSL" }], {}, { REG: 3010, DSL: 500 });
  eq("with two tanks of a grade the load is nobody's: not counted twice", [twin.a.delivered, twin.b.delivered, twin.c.delivered], [null, null, 500]);

  eq("an empty box says what the books say", [boxOr("", 5740), boxOr(undefined, 5740), boxOr("  ", 5740), boxOr(null, 3010)], [5740, 5740, 5740, 3010]);
  eq("anything typed is the person's, a zero included", [boxOr("0", 5740), boxOr("5700", 5740), boxOr("12.5", null)], [0, 5700, 12.5]);
  eq("with nothing typed and nothing known it is zero", [boxOr("", null), boxOr(undefined, undefined)], [0, 0]);

  const unread = { grade: "REG", capacity: 10000, openGallons: 0, deliveredGallons: 0, soldGallons: 0, actualGallons: 0, read: false };
  const stood = standingTank(unread, facts.t1);
  eq("a tank nobody read today still holds what it held, plus the load", [stood.openGallons, stood.deliveredGallons, stood.soldGallons, stood.actualGallons], [5740, 3010, 0, 0]);
  const day = gradeDay("REG", [stood], null, null);
  eq("so the day's card begins there and ends on the book figure", [day.begin, day.delivered, day.end, day.endMeasured], [5740, 3010, 8750, false]);
  const taken = { ...unread, read: true, openGallons: 100, actualGallons: 90 };
  eq("a reading is somebody's count and is never rewritten from the books", standingTank(taken, facts.t1), taken);
  eq("with nothing known a tank is left as it came", standingTank(unread, undefined), unread);

  eq("a delivery a reading left out is said", [uncounted({ deliveredGallons: 0 }, facts.t1), uncounted({ deliveredGallons: 3010 }, facts.t1), uncounted({ deliveredGallons: 0 }, facts.t2), uncounted({ deliveredGallons: 0 }, undefined)], [3010, 0, 0, 0]);

  const jobbers = [{ id: "j1", name: "Sunoco  LP", active: true }, { id: "j2", name: "Old Jobber", active: false }, { id: "j3", name: " " }];
  const vendors = [{ id: "v1", name: "Fresh Dairy Co" }, { id: "v2", name: "sunoco lp" }, { id: "v3", name: "Old Jobber" }];
  const who = deliveredByChoices(jobbers, vendors);
  eq("the delivery form offers the jobbers the store runs", who.jobbers, [{ value: `${JOBBER_PICK}j1`, name: "Sunoco LP" }]);
  eq("and a vendor with a jobber's name is that jobber, shown once", who.others.map((o) => o.value), ["v1", "v3"]);
  eq("a delivery on file against that vendor shows the jobber picked", [pickedFor("v2", jobbers, vendors), pickedFor("v1", jobbers, vendors), pickedFor("v3", jobbers, vendors), pickedFor("", jobbers, vendors), pickedFor(`${JOBBER_PICK}j1`, jobbers, vendors)], [`${JOBBER_PICK}j1`, "v1", "v3", "", `${JOBBER_PICK}j1`]);

  const read = (f: string) => readFileSync(join(findRoot(), f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const screen = read("components/modules/ShiftModule.tsx");
  eq("a reading is filed with the books' opening, delivery and sold where the box was left empty", /toBody: \(v\) => \(\{\s*\.\.\.v,\s*tankId: tank\.id,\s*openGallons: boxOr\(v\.openGallons, facts\?\.carried\),\s*deliveredGallons: boxOr\(v\.deliveredGallons, facts\?\.delivered\),\s*soldGallons: boxOr\(v\.soldGallons, facts\?\.sold\),\s*date,\s*\}\)/.test(screen), true);
  eq("the book figure on a card is worked out the same way", /const now = readingNow\(boxes, facts\);/.test(screen) && /<span className="val">\{gal\(now\.book\)\}<\/span>/.test(screen), true);
  eq("the figures are only used for the day they were asked for", /const ready = known\?\.date === date;\s*const facts = ready \? known\.facts : \{\};/.test(screen), true);
  eq("and no card is drawn, so no reading filed, before they are in", /const drawn = ready && !readingsLoading && !tanksLoading;/.test(screen) && /\{!drawn \? \(\s*<div className="empty-state">Loading…<\/div>/.test(screen), true);
  eq("with no answer, readings can still be taken", /\.catch\(\(\) => \{\s*if \(!ac\.signal\.aborted\) setKnown\(\{ date, facts: \{\}, pace: \{\} \}\);/.test(screen), true);
  eq("the box shows the figure it will count as", /placeholder=\{fromBooks\[k\] != null \? String\(fromBooks\[k\]\) : "0"\}/.test(screen), true);

  const dayRoute = read("app/api/fuel/day/route.ts");
  eq("the last reading is the tank's own, this store's, from before the day", /prisma\.tankReading\.findFirst\(\{\s*where: \{ storeId: session\.storeId, tankId: t\.id, date: \{ lt: date \} \},\s*orderBy: \{ date: "desc" \},/.test(dayRoute), true);
  eq("it is carried at what the tank ended on, or said to be unknown", /carried: before \? readingEnd\(before\) : null,/.test(dayRoute), true);
  eq("the day's deliveries are this store's and this day's", /prisma\.fuelPurchase\.findMany\(\{\s*where: \{ storeId: session\.storeId, date: \{ gt: from, lte: date \} \},/.test(dayRoute) && /const deliveries = loads\.filter\(\(d\) => d\.date === date\);/.test(dayRoute) && /delivered: gallonsIn\(deliveries\),/.test(dayRoute), true);

  const panel = read("components/modules/FuelDelivery.tsx");
  eq("Daily's fuel cards are drawn from the tanks as they stand", /const standing = day \? day\.tanks\.map\(\(t\) => standingTank\(t, facts\[t\.tankId\]\)\) : \[\];/.test(panel) && /return gradeDay\(grade, standing, /.test(panel) && !/gradeDay\(grade, day\.tanks/.test(panel), true);
  eq("the form's list is the jobbers, then everybody else", /const who = deliveredByChoices\(jobbers, vendors\);/.test(panel) && /<select value=\{pickedFor\(vendorId, jobbers, vendors\)\}/.test(panel) && /<optgroup label="Jobbers">\s*\{who\.jobbers\.map/.test(panel), true);

  const save = read("app/api/daily/fuel-purchases/route.ts");
  eq("a jobber named on a delivery has to be this store's", /prisma\.jobber\.findFirst\(\{\s*where: \{ id: raw\.slice\(JOBBER_PICK\.length\), storeId \},/.test(save) && /if \(!jobber\) return false;/.test(save), true);
  eq("the vendor of that name is found before one is made, so ten saves make one", /const vendors = await prisma\.vendor\.findMany\(\{ where: \{ storeId \}, select: \{ id: true, name: true \} \}\);\s*const known = vendorNamed\(vendors, name\);\s*if \(known\) return known\.id;\s*const made = await prisma\.vendor\.create\(\{ data: \{ storeId, name, accountNo: jobber\.accountNo \}/.test(save), true);
}

section("Lottery: sold out is said on the day it happened");
{
  /* Reported from the stores: books "randomly" showing TO on days they
     were still selling. A book that had since run out wore the mark on
     every earlier day it was listed, in place of the number it ended on. */
  const book = { status: "sold" as const, dateSoldOut: "2026-12-24" };
  eq("a book that ran out later was not sold out on an earlier day", [soldOutBy(book, "2026-12-22"), soldOutBy(book, "2026-12-23")], [false, false]);
  eq("it is sold out on the day it ran out, and after", [soldOutBy(book, "2026-12-24"), soldOutBy(book, "2026-12-25"), soldOutBy(book, "2027-01-02")], [true, true, true]);
  eq("a book still selling is never marked, whatever day is on file", [soldOutBy({ status: "counter", dateSoldOut: null }, "2026-12-22"), soldOutBy({ status: "counter", dateSoldOut: "2026-12-01" }, "2026-12-22"), soldOutBy({ status: "returned", dateSoldOut: "2026-12-01" }, "2026-12-22")], [false, false, false]);
  eq("with no day on file, or no day asked about, the mark stays", [soldOutBy({ status: "sold", dateSoldOut: null }, "2026-12-22"), soldOutBy(book)], [true, true]);

  const rows = readFileSync(join(findRoot(), "components/lottery/DailyPanels.tsx"), "utf8");
  eq("the counter asks about the day on screen, not about now", /const out = soldOutBy\(b, selectedDate\);/.test(rows), true);
  eq("so the TO mark and the greyed row follow that day", /<tr key=\{b\.bookNumber\} className=\{out \? "row-soldout" : ""\}>/.test(rows) && /\{out \? \(\s*\/\/ Sold out:/.test(rows), true);
  eq("and nothing in the row goes by the book's status alone", /b\.status === "sold" \?/.test(rows), false);
}

section("Daily: expenses paid in cash");
{
  /* Asked for off an Elistars close-out, which shows "Purchase Cash PO"
     and "Expense Cash PO" side by side. Purchases already reached the
     close-out; an expense paid out of the till did not, unless it was
     typed a second time. */
  eq("only the expenses paid in cash left the till", cashExpenses([{ amount: 42.5, tender: "cash" }, { amount: 900, tender: "check" }, { amount: 60, tender: "card" }, { amount: 310, tender: "eft" }, { amount: 7.25, tender: "cash" }]), 49.75);
  eq("and nothing that is not an amount is added", cashExpenses([{ amount: -40, tender: "cash" }, { amount: "abc", tender: "cash" }, { amount: null, tender: "cash" }, { tender: "cash" }, { amount: 5 }, { amount: 0.1, tender: "cash" }, { amount: 0.2, tender: "cash" }]), 0.3);

  const mk = (id: string, section: "SALES" | "MONEY_IN" | "PAYOUT" | "OTHER_INCOME", name: string, active = true) =>
    ({ id, section, name, active, taxable: false }) as SheetLine & { name: string };
  const sale = mk("s", "SALES", "Grocery");
  const cash = mk("c", "MONEY_IN", "Cash");
  const buy = mk("p", "PAYOUT", "Purchase Payout");
  const exp = mk("e", "PAYOUT", "Expense Payout");
  eq("it stands in the sheet's own expense line, whatever the store calls it", [
    expensePayoutLine([sale, cash, buy, exp])?.id,
    expensePayoutLine([mk("x", "PAYOUT", "Store expenses")])?.id,
    expensePayoutLine([mk("x", "SALES", "Expenses"), mk("y", "MONEY_IN", "Expense refund"), buy])?.id,
    expensePayoutLine([mk("x", "PAYOUT", "Expense Payout", false)])?.id,
  ], ["e", "x", undefined, undefined]);

  /* $1,000 sold, $773.55 in the drawer, a $184.95 invoice and a $41.50
     plumber both paid out of the till. */
  const typed = { s: 1000, c: 773.55 };
  const both = { purchaseCash: { amount: 184.95, lineId: "p" }, expenseCash: { amount: 41.5, lineId: "e" } };
  const before = daySheetTotals([sale, cash, buy, exp], typed, { purchaseCash: both.purchaseCash });
  const after = daySheetTotals([sale, cash, buy, exp], typed, both);
  eq("without it the day reads short by the expense", [before.paidOut, Math.round(before.gap * 100) / 100, before.expenseCash], [184.95, -41.5, null]);
  eq("counted, both are on the paid-out side and the day balances", [after.paidOut, after.bySection.PAYOUT, after.balanced, after.expenseCash], [226.45, 226.45, true, { amount: 41.5, added: 41.5, typed: false }]);
  const keyed = daySheetTotals([sale, cash, buy, exp], { ...typed, e: 41.5 }, both);
  eq("a figure typed on the expense line is used instead, never both", [keyed.paidOut, keyed.balanced, keyed.expenseCash, keyed.purchaseCash?.added], [226.45, true, { amount: 41.5, added: 0, typed: true }, 184.95]);
  const differs = daySheetTotals([sale, cash, buy, exp], { ...typed, e: 10 }, both);
  eq("even where the typed figure differs", [differs.paidOut, differs.expenseCash?.added], [194.95, 0]);
  const purchaseTyped = daySheetTotals([sale, cash, buy, exp], { ...typed, p: 184.95 }, both);
  eq("a figure on the purchase line does not switch the expenses off", [purchaseTyped.paidOut, purchaseTyped.expenseCash?.added, purchaseTyped.purchaseCash?.added], [226.45, 41.5, 0]);
  const noLine = daySheetTotals([sale, cash, buy], typed, { ...both, expenseCash: { amount: 41.5 } });
  eq("a sheet with no expense line still paid it out", [noLine.paidOut, noLine.expenseCash], [226.45, { amount: 41.5, added: 41.5, typed: false }]);
  const one = mk("b", "PAYOUT", "Purchases & expenses");
  const shared = { purchaseCash: { amount: 184.95, lineId: "b" }, expenseCash: { amount: 41.5, lineId: "b" } };
  eq("a store with one line for the two has both stand in it", [expensePayoutLine([one])?.id, daySheetTotals([sale, cash, one], typed, shared).paidOut], ["b", 226.45]);
  eq("and a figure typed there stands for both", [daySheetTotals([sale, cash, one], { ...typed, b: 200 }, shared).paidOut], [200]);
  eq("a day that does not count them has nothing to say", [daySheetTotals([sale, cash, buy, exp], typed).expenseCash, daySheetTotals([sale, cash, buy, exp], typed, { expenseCash: null }).paidOut], [null, 0]);

  eq("it is counted from a fixed day for a store that has said nothing", [expenseCashFrom([]), expenseCashFrom(["safe", "tax:2026-12-01", "buy:2026-12-20"])], [EXPENSE_CASH_FOR_ALL_FROM, EXPENSE_CASH_FOR_ALL_FROM]);
  eq("so a day closed before it is left exactly as it was", [expenseCashFor([], "2026-12-30", 41.5, "e"), expenseCashFor([], EXPENSE_CASH_FOR_ALL_FROM, 41.5, "e")], [null, { amount: 41.5, lineId: "e" }]);
  eq("that day is its own, not the day purchases began", [EXPENSE_CASH_FOR_ALL_FROM, EXPENSE_CASH_FOR_ALL_FROM > PURCHASE_CASH_FOR_ALL_FROM, expenseCashFor(["buy:2026-12-01"], "2026-12-29", 41.5, "e")], ["2026-12-31", true, null]);
  eq("a store can say an earlier day, or never", [expenseCashFrom(["exp:2026-12-20"]), expenseCashFor(["exp:2026-12-20"], "2026-12-22", 50), expenseCashFrom(["exp:off"]), expenseCashFor(["exp:off"], "2027-03-01", 50, "e")], ["2026-12-20", { amount: 50 }, null, null]);
  eq("saying so replaces what was said before and leaves the rest", [withExpenseCashFrom(["safe", "exp:2026-12-20", "buy:off"], "2027-01-05"), withExpenseCashFrom(["safe"], null)], [["safe", "buy:off", "exp:2027-01-05"], ["safe", "exp:off"]]);
  eq("off is written down, or the fixed day would count the store again", expenseCashFrom(withExpenseCashFrom([], null)), null);
  eq("the choice is one the store's settings will keep", [isSheetExtra("exp:2026-12-20"), isSheetExtra("exp:off"), isSheetExtra("exp:soon"), isSheetExtra("exp:")], [true, true, false, false]);
  eq("no cash expenses counts as nothing, not as a refusal", [expenseCashFor(["exp:2026-12-20"], "2026-12-22", undefined), expenseCashFor(["exp:2026-12-20"], "2026-12-22", -5)], [{ amount: 0 }, { amount: 0 }]);

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const route = read("app/api/daysheet/route.ts");
  const month = read("app/api/reports/summary/route.ts");
  const sheet = read("components/modules/DaySheet.tsx");
  const daily = read("components/modules/DailyModule.tsx");
  const setup = read("components/modules/DepartmentsPanel.tsx");
  eq("the close-out reads this store's expenses for this day", /prisma\.expense\.findMany\(\{ where: \{ storeId, date \}, select: \{ amount: true, tender: true \} \}\)/.test(route) && /expenseCash: cashExpenses\(spent\)/.test(route), true);
  eq("the screen counts it by the store's start day, against the sheet's own line", /expenseCash: expenseCashFor\(extras, date, cashSpent, expenseLine\)/.test(sheet) && /const expenseLine = useMemo\(\(\) => expensePayoutLine\(shown\)\?\.id, \[shown\]\);/.test(sheet) && (sheet.match(/setCashSpent\(Number\(body\.expenseCash\) \|\| 0\);/g) ?? []).length === 2, true);
  eq("and the month counts it the very same way", /expenseCash: expenseCashFor\(extras, date, cashSpentByDate\.get\(date\), expenseLine\)/.test(month) && /const expenseLine = expensePayoutLine\(sheetLines\)\?\.id;/.test(month) && /cashSpentByDate\.set\(date, cashExpenses\(expenses\.filter\(\(e\) => e\.date === date\)\)\)/.test(month), true);
  eq("the paid-out group is told of both, each against its own line", /\.\.\.\(t\.purchaseCash \? \[\{ \.\.\.t\.purchaseCash, from: "Purchases", lineId: payoutLine \}\] : \[\]\),\s*\.\.\.\(t\.expenseCash \? \[\{ \.\.\.t\.expenseCash, from: "Expenses", lineId: expenseLine \}\] : \[\]\),/.test(sheet), true);
  eq("a sheet with no line for it shows the figure on a row of its own", /\.filter\(\(x\) => !x\.lineId && x\.amount > 0\)\s*\.map\(\(x\) => \(\s*<div className="field-row readonly" key=\{x\.from\}>/.test(sheet), true);
  eq("Expenses says on top how much of the day was cash", /\{cashExpenses\(rows\) > 0 && <span className="head-cash">Cash: \{money\(cashExpenses\(rows\)\)\}<\/span>\}/.test(daily), true);
  eq("Setup is where the start day is changed or the counting stopped", /onSave\(withExpenseCashFrom\(extras, spentDay\)\)/.test(setup) && /onSave\(withExpenseCashFrom\(extras, null\)\)/.test(setup), true);
}

section("Three faults a full store day turned up");
{
  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");

  /* 1. The close-out. Leaving a check-drawer box re-read the whole day,
     which wiped whatever was half-typed in another box: 183.64 typed into
     Cash straight afterwards was saved as 183.6464. */
  eq("the check-drawer boxes are the three that change what the drawer holds", ["checksIn", "checksBanked", "checkOpeningOverride", "cashCounted", "salesTaxOverride", ""].map(isCheckDrawerField), [true, true, true, false, false, false]);
  const opened = { remaining: 0 };
  const later = { remaining: 380 };
  eq("the drawer read on its own is laid over the day it was read for", checkDrawerNow("2026-12-31", opened, { date: "2026-12-31", checks: later }), later);
  eq("and never over another day, or when nothing was read", [checkDrawerNow("2026-12-30", opened, { date: "2026-12-31", checks: later }), checkDrawerNow("2026-12-31", opened, null)], [opened, opened]);
  const sheet = read("components/modules/DaySheet.tsx");
  const narrow = sheet.slice(sheet.indexOf("const rereadChecks = useCallback"), sheet.indexOf("// Fetched in the effect"));
  eq("a check box that changes re-reads the check drawer, not the day", /if \(isCheckDrawerField\(String\(field\)\)\) void rereadChecks\(date\);/.test(sheet) && !/void load\(date\)/.test(sheet), true);
  eq("which touches nothing that is being typed", [/setReread\(\{ date: d, checks: body\.checks \}\)/.test(narrow), /setTyped|setAmounts|setSheet|setFuel|setLines/.test(narrow)], [true, false]);
  eq("a slow answer cannot land on top of a later one", /const mine = \+\+checksAsked\.current;/.test(narrow) && /if \(body\?\.checks && mine === checksAsked\.current\)/.test(narrow), true);
  eq("the screen shows the drawer through the rule", /const checks = checkDrawerNow\(date, loadedChecks, reread\);/.test(sheet), true);
  eq("and opening a day afresh drops what was read on its own", (sheet.match(/setChecks\(body\.checks \?\? \{[^\n]*\n(?:\s*checksAsked\.current\+\+;\n)?\s*setReread\(null\);/g) ?? []).length, 2);

  /* 2. Purchases. An empty payment box is offered the rest of the invoice
     when it is reached. Reached by Tab on the way to Check, Card kept the
     offer: a $384.95 invoice was saved as settled by $584.95. */
  const none = { paidCash: "", paidCard: "", paidCheck: "", paidEft: "" };
  eq("an empty box is offered what is still owed", [tenderOffer(384.95, { ...none, paidCash: "184.95" }, "paidCard"), tenderOffer(384.95, none, "paidCash")], [{ key: "paidCard", value: "200" }, { key: "paidCash", value: "384.95" }]);
  eq("a box with a figure in it, or an invoice already settled, is offered nothing", [tenderOffer(384.95, { ...none, paidCash: "184.95", paidCard: "50" }, "paidCard"), tenderOffer(384.95, { ...none, paidCash: "184.95", paidCard: "200" }, "paidCheck"), tenderOffer(0, none, "paidCash")], [null, null, null]);
  const passed = { ...none, paidCash: "184.95", paidCard: "200" };
  const offer = { key: "paidCard" as const, value: "200" };
  eq("an offer only passed over gives way when another box is typed in", tenderTyped(passed, "paidCheck", "200", offer), { patch: { paidCheck: "200", paidCard: "" }, offer: null });
  eq("so the invoice is settled for what it came to", paidTotal({ paidCash: 184.95, paidCard: 0, paidCheck: 200, paidEft: 0 }), 384.95);
  eq("typing in the offered box makes the figure the person's own", tenderTyped(passed, "paidCard", "150", offer), { patch: { paidCard: "150" }, offer: null });
  eq("an offer that was changed since is not taken back", tenderTyped({ ...passed, paidCard: "150" }, "paidCheck", "50", offer), { patch: { paidCheck: "50" }, offer: null });
  eq("clearing another box, or a zero in it, takes nothing back", [tenderTyped(passed, "paidCheck", "", offer), tenderTyped(passed, "paidEft", "0", offer)], [{ patch: { paidCheck: "" }, offer }, { patch: { paidEft: "0" }, offer }]);
  eq("with no offer standing, a box is only itself", tenderTyped(passed, "paidCheck", "200", null), { patch: { paidCheck: "200" }, offer: null });
  const daily = read("components/modules/DailyModule.tsx");
  eq("the boxes go by those rules", /const made = tenderOffer\(totals\.cost, pay, key\);/.test(daily) && /const next = tenderTyped\(pay, key, e\.target\.value, offer\);\s*setPayOffer\(next\.patch, next\.offer\);/.test(daily), true);
  eq("the offer is kept with the invoice on screen, so it cannot outlive it", /const offer = rec\.value\.offer \?\? null;/.test(daily) && /rec\.setValue\(\(f\) => \(\{ \.\.\.f, pay: \{ \.\.\.f\.pay, \.\.\.patch \}, offer: next \}\)\)/.test(daily), true);
  eq("and is never sent with it", /toBody: \(f\) => \(\{\s*date: f\.date,\s*vendorId: f\.vendorId,\s*invoiceNo: f\.invoiceNo,\s*dueDate: f\.dueDate \|\| null,\s*lines: purchaseLines\(f\),\s*\.\.\.f\.pay,\s*\}\)/.test(daily), true);

  /* 3. Invoices. A line with no barcode, or one that does not add up, was
     kept out of the price book without a word, and its Not for sale tick
     was taken and then dropped. */
  const carried: recv.KnownItem = { itemId: "i1", description: "Cups", departmentId: null, unitCost: 0.4, retailPrice: 0, forSale: true, unitsPerCase: null, deliveries: [] };
  eq("a barcode that adds up goes into the book", [recv.outOfBook({ upc: "041900076580" }, undefined), recv.outOfBook({ upc: "0 41900-07658 0" }, undefined)], [null, null]);
  eq("no barcode stays out, and says so", [recv.outOfBook({ upc: "" }, undefined), recv.outOfBook({ upc: "n/a" }, undefined)], [recv.NO_BARCODE, recv.NO_BARCODE]);
  eq("one that does not add up stays out, and says to check it", recv.outOfBook({ upc: "041900000019" }, undefined), recv.WRONG_BARCODE);
  eq("the two are told apart, and both name the price book", [/digit/.test(recv.NO_BARCODE), /Price book/.test(recv.NO_BARCODE), /Price book/.test(recv.WRONG_BARCODE), /digit/.test(recv.WRONG_BARCODE)], [false, true, true, true]);
  eq("a barcode the store already carries is not in doubt, and a charge was never going in", [recv.outOfBook({ upc: "041900000019" }, carried), recv.outOfBook({ upc: "", charge: true }, undefined)], [null, null]);
  const d = draftOf.blankDraft({ lines: [
    draftOf.blankLine({ key: "ok", upc: "041900076580", name: "Milk" }), draftOf.blankLine({ key: "bad", upc: "041900000019", name: "Crate" }),
    draftOf.blankLine({ key: "none", upc: "", name: "Lemons" }), draftOf.blankLine({ key: "new" }), draftOf.blankLine({ key: "fee", charge: true, name: "Fuel surcharge" }),
  ] });
  eq("each line on the screen says where it is going", d.lines.map((l) => draftOf.keptOut(l, {})), [null, recv.WRONG_BARCODE, recv.NO_BARCODE, null, null]);
  eq("a row nobody has started on is left alone until it has a name", [draftOf.keptOut(draftOf.blankLine({ key: "x" }), {}), draftOf.keptOut(draftOf.blankLine({ key: "x", name: "Lemons" }), {})], [null, recv.NO_BARCODE]);
  eq("they are counted for the note beside the button", [draftOf.keptOutCount(d, {}), draftOf.keptOutCount(d, { "041900000019": carried })], [2, 1]);
  eq("a line staying out cannot be marked not for sale", ["ok", "bad", "none"].map((k) => draftOf.setNotForSale(d, k, true, {}).lines.filter((l) => l.notForSale).map((l) => l.key)), [["ok"], [], []]);
  const spoiled = { ...d, lines: d.lines.map((l) => (l.key === "ok" || l.key === "bad" ? { ...l, notForSale: true } : l)) };
  eq("and a tick left on a barcode that was then spoiled is not counted", draftOf.ownUseCount(spoiled, {}), 1);
  const record = read("lib/invoices/server.ts");
  const screen = read("components/modules/invoices/DraftInvoice.tsx");
  eq("recording goes by the very rule the screen warned by", /const itemId = !key \|\| outOfBook\(l, known\[l\.upc\]\) \? null : known\[l\.upc\]\?\.itemId \?\? seen\?\.itemId \?\? newRecordId\(\);/.test(record) && !/checkDigitOk/.test(record), true);
  eq("the line says why, in the rule's own words", /out=\{keptOut\(l, known\)\}/.test(screen) && /\{out && <div className="inv-nobook">\{out\}<\/div>\}/.test(screen), true);
  eq("it is said again beside the button", /keptOutCount\(d, known\) > 0 && \(/.test(screen) && /no barcode that checks out and will not go into Price book\./.test(screen), true);
  eq("and the count of what is marked leaves those lines out", /ownUseCount\(d, known\) > 0 && ` \$\{ownUseCount\(d, known\)\} marked not for sale\.`/.test(screen), true);
  const stock = read("components/modules/StoreInventory.tsx");
  eq("Inventory gives them a heading that says what is wrong", /\{g\.key === "nobook" && ": no barcode that checks out on the invoice"\}/.test(stock), true);
}

section("Lottery search goes by game number");
{
  /* It looked for what was typed anywhere in the game, the pack and the
     name, so "17" found most of a store. */
  const shelf = [
    { gameNumber: "1763", bookNumber: "0182941", gameName: "$500,000 a Year for Life" },
    { gameNumber: "1774", bookNumber: "0062045", gameName: "$500 Blowout" },
    { gameNumber: "1774", bookNumber: "0062046", gameName: "$500 Blowout" },
    { gameNumber: "1790", bookNumber: "0017630", gameName: "Super Star" },
    // Filed with its game already on it, because another game had the same pack.
    { gameNumber: "1775", bookNumber: "1775-0077311", gameName: "Win It All" },
    { gameNumber: "", bookNumber: "0317740", gameName: "" },
  ];
  const found = (typed: string) => shelf.filter((b) => matchesGameSearch(b, typed)).map((b) => bookLabel(b));
  eq("a game number finds that game's books and no other", found("1774"), ["1774-0062045", "1774-0062046"]);
  eq("a pack that happens to hold the same digits is not found", [found("1763"), found("0062")], [["1763-0182941"], []]);
  eq("it is read from the first digit, so it narrows as it is typed", [found("1").length, found("17").length, found("177"), found("79")], [5, 5, ["1774-0062045", "1774-0062046", "1775-0077311"], []]);
  eq("a number is never looked for in a name", found("500"), []);
  eq("typed on past the game, the rest is the start of the pack", [found("1774-00620"), found("17740062046"), found("1774 0062046"), found("1774-9")], [["1774-0062045", "1774-0062046"], ["1774-0062046"], ["1774-0062046"], []]);
  eq("and the game still has to be the book's own", [found("1790-0062046"), found("1763-0062")], [[], []]);
  eq("a book filed with its game on it is found the same way", [found("1775"), found("1775-0077311"), found("17750077311")], [["1775-0077311"], ["1775-0077311"], ["1775-0077311"]]);
  eq("a book whose game nobody knows is found by the start of its own number", [found("0317"), found("1774").includes("0317740")], [["0317740"], false]);
  eq("words are a game's name", [found("blowout"), found("  Super "), found("$500 b")], [["1774-0062045", "1774-0062046"], ["1790-0017630"], ["1774-0062045", "1774-0062046"]]);
  eq("nothing typed is every book", found("  ").length, shelf.length);

  const root = findRoot();
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const panel = read("components/lottery/DailyPanels.tsx");
  const modals = read("components/lottery/Modals.tsx");
  const whole = read("components/lottery/WholeBook.tsx");
  eq("the lottery page searches by the rule", /if \(term\) b = b\.filter\(\(bk\) => matchesGameSearch\(bk, term\)\);/.test(panel), true);
  eq("and says so in the box", /placeholder="Search by game number"/.test(panel), true);
  eq("the safe and the return list go by it too", (modals.match(/if \(term\) b = b\.filter\(\(bk\) => matchesGameSearch\(bk, term\)\);/g) ?? []).length, 2);
  eq("and so does picking a whole book, after a scan has had its turn", /if \(hit\.length\) return hit;\s*\}\s*return here\.filter\(\(b\) => matchesGameSearch\(b, term\)\);/.test(whole), true);
  eq("no lottery day screen still looks inside the pack number", [panel, modals, whole].map((f) => /bookNumber\.toLowerCase\(\)\.includes\(term\)/.test(f)), [false, false, false]);
}

section("A closed lottery day opens on the whole page");
{
  /* Back, then "Carry on with the day", put a closed day back into the
     close-out steps, and the page offered to finish it again. */
  eq("a closed day is read on one page, whatever was asked for", [dayView("steps", "2026-12-25T20:12:00.000Z"), dayView("all", "2026-12-25T20:12:00.000Z")], ["all", "all"]);
  eq("a day still open is drawn the way it was asked for", [dayView("steps", null), dayView("all", null), dayView("steps", undefined), dayView("steps", "")], ["steps", "all", "steps", "steps"]);

  const root = findRoot();
  const app = readFileSync(join(root, "components/lottery/LotteryApp.tsx"), "utf8");
  const shell = readFileSync(join(root, "components/lottery/Shell.tsx"), "utf8");
  eq("the screen draws by that rule, not by what was last pressed", /const dayMode = dayView\(askedMode, closedAt\);/.test(app) && !/const \[dayMode, setDayMode\]/.test(app), true);
  eq("the starting screen's button opens a closed day, and does not start the steps", /onStart=\{\(\) => \{[^}]*?if \(closedAt\) \{\s*setForceLanding\(false\);\s*setDayMode\("all"\);\s*return;\s*\}/.test(app), true);
  eq("a closed day has no way into the steps", /onScanMode=\{\s*closedAt\s*\? undefined\s*:/.test(app) && /\{onScanMode && \(\s*<button className="daybar-scan"/.test(app), true);
  eq("and is not offered to be finished again", /dayMode === "all" && !closedAt && \(\s*<div className="finish-bar">/.test(app), true);
  eq("re-opening is still there to bring all of it back", /dayMode === "all" && closedAt && \(\s*<div className="day-closed">[\s\S]{0,400}?actions\.closeDay\(selectedDate, false\)/.test(app), true);
  eq("the starting screen is told the day is closed", /closed=\{Boolean\(closedAt\)\}/.test(app), true);
  eq("and says so, before it says a day is open", /\{closed\s*\? "This day is closed\.[^"]*"\s*: started/.test(shell), true);
  eq("its button says what it does", /\{closed \? "See the day \\u2192" : started \? "Carry on with the day \\u2192" : "Start End of Day \\u2192"\}/.test(shell), true);
}

section("The Fuel page: a card a tank");
{
  /* Every tank shared one form, picked from a list. Each now has a card of
     its own, and the arithmetic under it is one function. */
  const f = { carried: 5740, delivered: 3010 };
  eq("an untouched card counts what the books say", readingNow({}, f), { book: 8750, variance: null, holds: 8750 });
  eq("sold comes off the book figure", readingNow({ soldGallons: "900" }, f), { book: 7850, variance: null, holds: 7850 });
  eq("the stick is measured against it, and is what the tank holds", readingNow({ soldGallons: "900", actualGallons: "7845" }, f), { book: 7850, variance: -5, holds: 7845 });
  eq("a typed opening or delivery is the person's, a zero included", [readingNow({ openGallons: "5700", deliveredGallons: "0" }, f).book, readingNow({ openGallons: "0" }, f).book], [5700, 3010]);
  eq("nothing is over or short until the tank has been stuck", [readingNow({ soldGallons: "900" }, f).variance, readingNow({ actualGallons: "0" }, f).variance, readingNow({ actualGallons: " " }, f).variance], [null, -8750, null]);
  eq("a tank nothing is known of has no level, which is not an empty one", [readingNow({}, { carried: null, delivered: null }).holds, readingNow({}, undefined).holds, readingNow({}, { carried: 0, delivered: null }).holds], [null, null, 0]);
  eq("once anything is typed it has one", readingNow({ openGallons: "1200" }, undefined).holds, 1200);
  eq("a card nobody has typed in is blank, whatever the books put in it", [blankReading({}), blankReading({ openGallons: "", soldGallons: "  " }), blankReading({ soldGallons: "0" }), blankReading({ actualGallons: "7845" })], [true, true, false, false]);
  eq("the greyed figures are said in words, and only while the box is empty", [readingSaid({}, f).length, readingSaid({ openGallons: "5700" }, f), readingSaid({ openGallons: "1", deliveredGallons: "2" }, f), readingSaid({}, { carried: null, delivered: null })], [2, ["Delivered starts at 3,010, from the delivery recorded this day."], [], []]);
  eq("a reading on file fills its card's boxes", boxesOf({ id: "r1", tankId: "t1", openGallons: 5740, deliveredGallons: 3010, soldGallons: 900, actualGallons: 7845, variance: -5 }), { openGallons: "5740", deliveredGallons: "3010", soldGallons: "900", actualGallons: "7845" });
  eq("and read back it is the same reading", readingNow(boxesOf({ openGallons: 5740, deliveredGallons: 3010, soldGallons: 900, actualGallons: 7845 }), undefined), { book: 7850, variance: -5, holds: 7845 });

  const yard = [{ id: "t1", grade: "REG", capacity: 10000 }, { id: "t2", grade: "DSL", capacity: 8000 }, { id: "t3", grade: "REG", capacity: 6000 }, { id: "t4", grade: "PRE", capacity: 4000 }];
  const known = { t1: { carried: 5740, delivered: null }, t2: { carried: 1700, delivered: 500 }, t3: { carried: 2000, delivered: null }, t4: { carried: null, delivered: null } };
  const stuck = { t1: { openGallons: 5740, deliveredGallons: 3010, soldGallons: 900, actualGallons: 7845 } };
  eq("gallons on hand are by grade: a read tank at its reading, the rest at what they were carried at plus the load",
     gradesOnHand(yard, stuck, known),
     [{ grade: "REG", label: "Regular", gallons: 9845, capacity: 16000 }, { grade: "PRE", label: "Premium", gallons: null, capacity: 4000 }, { grade: "DSL", label: "Diesel", gallons: 2200, capacity: 8000 }]);
  eq("a grade the store has no tank of is not listed, and no tanks is no tiles", [gradesOnHand(yard.slice(0, 2), {}, known).map((g) => g.grade), gradesOnHand([], {}, {})], [["REG", "DSL"], []]);
  eq("a reading with no stick counts at its book figure", gradesOnHand(yard.slice(1, 2), { t2: { openGallons: 1700, deliveredGallons: 500, soldGallons: 150, actualGallons: 0 } }, known)[0].gallons, 2050);

  eq("with no tank read there is nothing to be over or short against", [dayVariance([], 2), dayVariance([], 0)], [{ label: "Over / short", value: "\u2014", sub: "No tank read yet" }, { label: "Over / short", value: "\u2014", sub: "No tanks set up" }]);
  eq("read tanks are totalled, and it says how many were read", [dayVariance([-5], 2), dayVariance([-5, 12.5], 2)], [{ label: "Gallons short", value: "5", sub: "1 of 2 tanks read" }, { label: "Gallons over", value: "7.5", sub: "2 of 2 tanks read" }]);
  eq("a day that comes out square says so", dayVariance([0, 0.02], 3), { label: "Gallons over", value: "0", sub: "Balanced \u00b7 2 of 3 tanks read" });

  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const page = read("components/modules/ShiftModule.tsx");
  const bar = read("components/useRecordForm.tsx");
  eq("every tank has a card, started afresh for each day", /<TankCard key=\{`\$\{t\.id\}:\$\{date\}`\} tank=\{t\} date=\{date\} facts=\{facts\[t\.id\]\} onFile=\{onFile\[t\.id\]\}/.test(page), true);
  eq("a card opens on the reading its tank already has", /initial: onFile \? \{ id: String\(onFile\.id\), value: boxesOf\(onFile\) \} : undefined,/.test(page), true);
  eq("what is half-typed is kept by tank", /form: `tank-reading:\$\{tank\.id\}`,/.test(page), true);
  eq("it still waits for the stick before it files", /isBlank: blankReading,\s*missing: \(v\) => \(!v\.actualGallons \? "the actual gallons" : null\),/.test(page), true);
  eq("the gauge is the tank as the card has it", /gallons=\{now\.holds\}\s*capacity=\{tank\.capacity\}\s*pct=\{now\.holds !== null && tank\.capacity > 0 \? \(now\.holds \/ tank\.capacity\) \* 100 : null\}/.test(page), true);
  eq("a delivery is said to be left out only where the box does not count it", /uncounted\(\{ deliveredGallons: boxOr\(boxes\.deliveredGallons, facts\?\.delivered\) \}, facts\)/.test(page), true);
  eq("the tiles are the rules above", /const over = dayVariance\(rows\.map\(\(r\) => Number\(r\.variance\)\), list\.length\);/.test(page) && /const onHand = gradesOnHand\(/.test(page), true);
  eq("the day is picked the way Daily picks it", /\{tab === "readings" && <DayPicker date=\{date\} onChange=\{setDate\} \/>\}/.test(page) && !/<input type="date" value=\{date\}/.test(page.slice(page.indexOf("export function FuelModule"), page.indexOf("function TankCard"))), true);
  eq("tanks are listed by grade name and capacity in gallons", /format: \(r\) => gradeName\(String\(r\.grade\)\)/.test(page) && /\? `\$\{gal\(Number\(r\.capacity\)\)\} gal` : "—"/.test(page), true);
  /* "Next reading" would leave an empty card over a reading still on file. */
  eq("a card's save bar offers no next one", /<RecordBar rec=\{rec\} what="reading" single \/>/.test(page), true);
  eq("which the bar leaves out when it is told there is only one", /\{single \? \(\s*editing && \(\s*<button type="button" className="btn btn-ghost btn-sm" onClick=\{\(\) => void rec\.discard\(\)\}>\s*Delete it/.test(bar), true);
}

section("The fuel book: a month of fuel, a day a row");
{
  /* Bought, sold, in the ground and what a gallon made were on four
     screens. The book lays them on one, and stores nothing. */
  const days = daysBetween("2026-12-01", "2026-12-05");
  const book = fuelBook({
    days,
    share: 0.35,
    tanks: [{ id: "t1", grade: "REG" }, { id: "t2", grade: "PRE" }, { id: "t3", grade: "DSL" }],
    carried: { t1: 5000, t2: 1000, t3: null },
    costBefore: { REG: 3.293, PRE: 4.317, DSL: null },
    sales: [
      { date: "2026-12-01", grade: "REG", gallons: 1000, amount: 3470 },
      { date: "2026-12-01", grade: "MID", gallons: 100, amount: 387 },
      { date: "2026-12-01", grade: "PRE", gallons: 50, amount: 222 },
      { date: "2026-12-01", grade: "DSL", gallons: 100, amount: 399 },
      { date: "2026-12-02", grade: "REG", gallons: 1000, amount: 3470 },
      { date: "2026-12-04", grade: "REG", gallons: 1000, amount: 3470 },
      { date: "2026-12-04", grade: "MID", gallons: 100, amount: 387 },
    ],
    deliveries: [
      { date: "2026-12-02", lines: [{ grade: "REG", grossGallons: 7800, netGallons: 7759, amount: 24000, taxFreight: 675.33 }] },
      { date: "2026-12-03", lines: [{ grade: "DSL", grossGallons: 500, netGallons: 500, amount: 0, taxFreight: 0 }] },
    ],
    readings: [
      { tankId: "t1", date: "2026-12-03", openGallons: 0, deliveredGallons: 0, soldGallons: 0, actualGallons: 10650 },
      { tankId: "t3", date: "2026-12-05", openGallons: 400, deliveredGallons: 0, soldGallons: 50, actualGallons: 0 },
    ],
  });
  const of = (g: string) => book.grades.find((x) => x.grade === g)!;
  const reg = of("REG"), mid = of("MID"), pre = of("PRE"), dsl = of("DSL");

  eq("every grade the store has, in the order the pump lists them", book.grades.map((g) => [g.grade, g.inGround]), [["REG", true], ["MID", false], ["PRE", true], ["DSL", true]]);
  eq("a day is a cell, for every grade", book.grades.map((g) => g.cells.length), [5, 5, 5, 5]);
  eq("a sale is priced at its money over its gallons", [reg.cells[0].sold, pre.cells[0].sold], [{ gallons: 1000, amount: 3470, price: 3.47 }, { gallons: 50, amount: 222, price: 4.44 }]);
  eq("a gallon costs what the last delivery came to, from before the month if need be", [reg.cells[0].cost, pre.cells[0].cost, pre.cells[4].cost], [3.293, 4.317, 4.317]);
  eq("a delivery is the gallons billed and the whole of what they cost", reg.cells[1].bought, { gallons: 7759, amount: 24675.33, price: 24675.33 / 7759 });
  eq("and re-prices its grade from the day it lands", [reg.cells[1].cost, reg.cells[2].cost, reg.cells[4].cost], [3.18, 3.18, 3.18]);
  eq("a load with no dollars on it yet is a delivery with no price", dsl.cells[2].bought, { gallons: 500, amount: 0, price: null });
  eq("and leaves the cost where it was, which for diesel is unknown", [dsl.cells[2].cost, dsl.cells[4].cost], [null, null]);
  eq("nor does it wipe a cost that was known: the last priced load still stands",
     fuelBook({ days, share: null, tanks: [{ id: "t1", grade: "REG" }], carried: {}, costBefore: { REG: 3.293 }, sales: [], readings: [],
       deliveries: [{ date: days[1], lines: [{ grade: "REG", grossGallons: 6200, netGallons: 6200, amount: 0, taxFreight: 0 }] }] }).grades[0].cells.map((c) => c.cost),
     [3.293, 3.293, 3.293, 3.293, 3.293]);
  eq("margin is the price less the cost, and the day's profit its gallons times that", [reg.cells[0].margin, reg.cells[0].profit, reg.cells[1].margin, reg.cells[1].profit], [0.177, 177, 0.29, 290]);
  eq("with no cost there is no margin: not a zero", [dsl.cells[0].margin, dsl.cells[0].profit, marginOf(3.5, null), marginOf(null, 3)], [null, null, null, null]);
  eq("mid grade is costed from the regular and premium it is blended from", [mid.cells[0].cost, mid.cells[3].cost], [3.651, 3.578]);
  eq("and makes what it sold for less that", [mid.cells[0].margin, mid.cells[0].profit, mid.cells[3].margin, mid.cells[3].profit], [0.219, 21.9, 0.292, 29.2]);
  eq("mid has no tank, so nothing in the ground and nothing bought", [mid.cells.map((c) => c.end), mid.cells.map((c) => c.bought)], [[null, null, null, null, null], [null, null, null, null, null]]);

  eq("the ground is walked from the last reading: less what sold and its share of every blended gallon", [reg.cells[0].end, pre.cells[0].end], [3935, 915]);
  eq("a delivery goes in at the gallons that came off the truck", reg.cells[1].end, 10735);
  eq("a stick replaces the arithmetic, and says it is a stick", [reg.cells[2].end, reg.cells[2].endMeasured, reg.cells[1].endMeasured], [10650, true, false]);
  eq("and the days after walk on from the stick", [reg.cells[3].end, reg.cells[4].end, pre.cells[3].end, pre.cells[4].end], [9585, 9585, 880, 880]);
  eq("a tank never read is unknown, not empty, until it is", dsl.cells.map((c) => c.end), [null, null, null, null, 350]);
  eq("a reading with no stick is the book figure, and does not claim to be one", dsl.cells[4].endMeasured, false);
  eq("where fuel was not keyed on the close-out the reading still knows the gallons", [dsl.cells[4].sold, dsl.cells[4].soldFromReadings, reg.cells[2].sold], [{ gallons: 50, amount: 0, price: null }, true, null]);

  eq("a grade's month: sold, and what it made over the gallons that could be costed", [reg.total.sold, reg.total.profit, reg.total.margin, reg.total.uncosted], [{ gallons: 3000, amount: 10410, price: 3.47 }, 757, 0.252, 0]);
  eq("gallons with no cost are counted apart, and in no margin", [dsl.total.sold.gallons, dsl.total.uncosted, dsl.total.margin, dsl.total.profit], [150, 150, null, 0]);
  eq("what was bought is priced over the gallons that came with a cost", [dsl.total.bought, book.total.bought.gallons, book.total.bought.amount, book.total.bought.price], [{ gallons: 500, amount: 0, price: null }, 8259, 24675.33, 24675.33 / 7759]);
  eq("the whole month", [book.total.sold.gallons, book.total.sold.amount, book.total.profit, book.total.uncosted], [3400, 11805, 814.25, 150]);
  eq("its margin is the profit over the costed gallons, not a mean of the grades'", book.total.margin, Math.round((814.25 / 3250) * 1000) / 1000);

  const all = bookDays(book);
  eq("the grades added together, one line a day", all[0], { date: "2026-12-01", sold: { gallons: 1250, amount: 4478 }, profit: 205.05, bought: null });
  eq("a delivery day says what the truck left", [all[1].bought, all[2].bought], [{ gallons: 7759, amount: 24675.33 }, { gallons: 500, amount: 0 }]);
  eq("a day nothing could be costed made an unknown amount, not nothing", [all[2].profit, all[4].profit], [null, null]);

  eq("a grade's card is where it stands on the last day looked at", gradeNow(book, reg, "2026-12-04"), { cost: 3.18, end: 9585, endMeasured: false, stuckOn: "2026-12-03" });
  eq("and says nothing before the window opens", gradeNow(book, reg, "2026-11-30"), { cost: null, end: null, endMeasured: false, stuckOn: null });

  eq("a store is only shown the grades it has", fuelBook({ days, share: null, tanks: [{ id: "t1", grade: "REG" }], carried: {}, costBefore: {}, sales: [], deliveries: [], readings: [] }).grades.map((g) => g.grade), ["REG"]);
  eq("a sale line keyed as nothing does not make a grade", fuelBook({ days, share: null, tanks: [], carried: {}, costBefore: {}, sales: [{ date: days[0], grade: "DSL", gallons: 0, amount: 0 }], deliveries: [], readings: [] }).grades.length, 0);

  const sheet = bookRows(book);
  eq("the spreadsheet has every column of every grade, and none mid grade cannot have", [sheet.columns.length, sheet.columns.filter((c) => c.key.startsWith("MID_")).map((c) => c.key)], [37, ["MID_sg", "MID_sp", "MID_sa", "MID_cost", "MID_margin", "MID_profit"]]);
  eq("blank where the page shows a dash, so a sum adds what is there", [sheet.rows[2].REG_sg, sheet.rows[2].REG_end, sheet.rows[2].DSL_bg, sheet.rows[2].DSL_bp, sheet.rows[4].DSL_sa, sheet.rows[0].DSL_margin], ["", 10650, 500, "", "", ""]);

  eq("every day of a window, across a year's end", daysBetween("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  eq("a window that is not two days is no days, and a huge one stops", [daysBetween("x", "2026-12-01"), daysBetween("2026-12-05", "2026-12-01"), daysBetween("2020-01-01", "2026-12-01").length], [[], [], 400]);
  eq("a month's first and last day, a leap year included", [monthDays("2027-02"), monthDays("2028-02").end, monthDays("2026-12")], [{ start: "2027-02-01", end: "2027-02-28" }, "2028-02-29", { start: "2026-12-01", end: "2026-12-31" }]);
  eq("stepping a month crosses the year", [monthStep("2027-01", -1), monthStep("2026-12", 1), monthName("2026-12")], ["2026-12", "2027-01", "December 2026"]);

  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const route = read("app/api/reports/fuel-book/route.ts");
  const screen = read("components/modules/monthly/FuelBook.tsx");
  eq("the route only reads", /\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\(/.test(route), false);
  eq("it asks for two real days, the right way round", /if \(!isDay\(start\) \|\| !isDay\(end\) \|\| end < start\)/.test(route), true);
  eq("what the window opens on is asked from before it", (route.match(/date: \{ lt: start \}/g) ?? []).length, 2);
  eq("the blend is the store's own", /share: store\?\.midPremiumShare \?\? null,/.test(route), true);
  eq("days that have not happened are not rows", /filter\(\(d\) => d\.date <= today\)/.test(screen), true);
  eq("a delivery is only given a column where a grade can have one", (screen.match(/\(!grade \|\| grade\.inGround\) &&/g) ?? []).length, 2);
  eq("a margin worked out on part of the gallons says so on its card", /g\.total\.uncosted > 0\.5\s*\? `made a gallon, on the/.test(screen), true);
  eq("the month report opens on it, with or without tanks", (read("components/modules/monthly/FuelPanel.tsx").match(/<FuelBookPanel start=\{start\} end=\{end\} onToast=\{onToast\} \/>/g) ?? []).length, 2);
  eq("and the Fuel page has it as a tab", /\{tab === "month" && <FuelBookPanel \{\.\.\.monthDays\(month\)\} onToast=\{onToast\} \/>\}/.test(read("components/modules/ShiftModule.tsx")), true);
}

section("Invoices by day, and a PDF said first");
{
  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const route = read("app/api/invoices/route.ts");
  const screen = read("components/modules/invoices/InvoiceModule.tsx");
  const scan = read("components/modules/invoices/ScanInvoices.tsx");
  /* Recorded invoices was the latest sixty and nothing else: the delivery
     of the third of last month could not be looked up at all. */
  eq("a day's invoices are asked for by that day, of the signed-in store", /where: oneDay \? \{ storeId: session\.storeId, invoiceDate: date \} : \{ storeId: session\.storeId \},/.test(route), true);
  eq("a day is only a day when it is written as one", /const oneDay = \/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(date\);/.test(route), true);
  eq("and all of that day's come back, not the latest sixty", /take: oneDay \? 300 : 60,/.test(route), true);
  eq("which days have an invoice is a count a day, of the signed-in store", /prisma\.vendorInvoice\.groupBy\(\{\s*by: \["invoiceDate"\],\s*where: \{ storeId: session\.storeId \},/.test(route), true);
  eq("the screen asks for the day it is open on", /useCollection\(filedDay \? `\/api\/invoices\?date=\$\{filedDay\}` : "\/api\/invoices", onToast\)/.test(screen), true);
  eq("the days are picked on the strip Daily uses, with the days that have one shaded", /<DayPicker date=\{picked\} onChange=\{onDay\} label="Invoice date" filled=\{filled\} \/>/.test(screen), true);
  eq("recording or deleting an invoice re-reads which days have one", /void filed\.reload\(\);\s*void filedDays\.reload\(\);/.test(screen), true);
  eq("an empty day says how to find one that is not", /No invoice is dated this day\. Shaded days on the strip have one\./.test(screen), true);
  eq("the scan screen says a PDF is read, before it says how to photograph paper", scan.indexOf("Have the invoice as a PDF?") > 0 && scan.indexOf("Have the invoice as a PDF?") < scan.indexOf("For paper, take one photo a page"), true);
  eq("and its button names the PDF", /Choose a PDF or photos/.test(scan) && /const ACCEPT = "image\/\*,application\/pdf,/.test(scan), true);
}

section("Appearance: the looks, chosen in Setup");
{
  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const css = read("app/globals.css");

  /* What a saved value means. */
  eq("a device that never chose wears the default", lookOf(null), "classic");
  eq("a device that was on Night stays dark, under the key the switch used", [LOOK_KEY, lookOf("dark")], ["theme", "dark"]);
  eq("Dawn is a look", lookOf("dawn"), "dawn");
  eq("a value nobody offers is the default, never an unstyled page", [lookOf("light"), lookOf("purple"), lookOf("")], ["classic", "classic", "classic"]);
  eq("what is saved for a look is what reads back as it", LOOKS.map((l) => lookOf(attrOf(l.id))), LOOKS.map((l) => l.id));
  eq("the default carries no attribute at all", attrOf("classic"), null);

  /* The page-load script is built from the list. Run it, against a browser
     that is two objects, for every look and for a value nobody offers. */
  const boot = (savedValue: string | null) => {
    let set: string | null = null;
    const d = { setAttribute: (_: string, v: unknown) => { set = String(v); } };
    const localStorage = { getItem: (k: string) => (k === LOOK_KEY ? savedValue : null) };
    new Function("d", "localStorage", BOOT_LOOK)(d, localStorage);
    return set;
  };
  eq("the first paint wears the saved look, whichever it is", LOOKS.map((l) => boot(l.attr)), LOOKS.map((l) => l.attr));
  eq("and a value nobody offers is not put on the page", [boot("light"), boot("zzz")], [null, null]);
  eq("the page itself runs that script", /\$\{BOOT_LOOK\}/.test(read("app/layout.tsx")), true);

  /* Every look offered is a block of the stylesheet, or choosing it changes
     nothing; and its little picture is in the block's own colours. */
  const blockOf = (attr: string | null) => {
    const sel = attr === null ? ":root{" : `:root[data-theme="${attr}"]{`;
    const at = css.indexOf(sel);
    return at < 0 ? null : css.slice(at, css.indexOf("\n}", at));
  };
  const tok = (block: string | null, name: string) => ((block ?? "").match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) ?? [])[1]?.toUpperCase() ?? null;
  eq("every look has its colours in the stylesheet", LOOKS.map((l) => blockOf(l.attr) !== null), LOOKS.map(() => true));
  for (const l of LOOKS) {
    const b = blockOf(l.attr);
    eq(`the picture of ${l.name} is drawn in its own colours`,
       [l.swatch.rail, l.swatch.page, l.swatch.accent, l.swatch.ink].map((c) => c.toUpperCase()),
       [tok(b, "green"), tok(b, "paper"), tok(b, "gold"), tok(b, "ink")]);
  }

  /* Dawn has to read. It is tokens only, so the figures that matter are
     the pairs the default's own rules put together. */
  const srgb = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgb(v / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const dawn = blockOf("dawn");
  const D = (name: string) => tok(dawn, name) ?? "#000000";
  const card = "#FFFFFF";
  const pairs: [string, string, string, number][] = [
    ["body text on a card", D("ink"), card, 7],
    ["body text on the page", D("ink"), D("paper"), 7],
    ["muted text on a card", D("ink-soft"), card, 4.5],
    ["muted text on a chip", D("ink-soft"), D("paper-dim"), 4.5],
    ["accent text on a card", D("gold-ink"), card, 4.5],
    ["accent text on a pale badge", D("gold-ink"), D("gold-bg"), 4.5],
    ["dark type on the accent fill", D("green"), D("gold"), 4.5],
    ["cream type on the side bar", D("gold-soft"), D("green"), 7],
    ["the accent on the side bar", D("gold"), D("green"), 4.5],
  ];
  for (const [what, a, b, min] of pairs) eq(`Dawn: ${what} reads (${contrast(a, b).toFixed(1)}:1, needs ${min})`, contrast(a, b) >= min, true);
  eq("Dawn is a light look to the browser's own controls", /data-theme="dawn"\]\{\s*color-scheme:\s*light\s*;/.test(css), true);
  eq("Dawn is tokens and nothing else: no rule is written for it alone", (css.match(/data-theme="dawn"/g) ?? []).length, 1);
  eq("Dawn is not the default wearing another name", [D("green"), D("gold")].some((c, i) => c !== [tok(blockOf(null), "green"), tok(blockOf(null), "gold")][i]), true);

  /* Where it is chosen. */
  const setup = read("components/modules/SetupModule.tsx");
  const shell = read("components/lottery/AppShell.tsx");
  const panel = read("components/modules/AppearancePanel.tsx");
  eq("Setup has an Appearance section", /\{ id: "appearance", label: "Appearance",/.test(setup) && /\{tab === "appearance" && <AppearancePanel \/>\}/.test(setup), true);
  eq("the Night switch is off every screen's side bar", /ThemeToggle|night-switch/.test(shell) || existsSync(join(root, "components/lottery/ThemeToggle.tsx")) || /\.night-switch/.test(css), false);
  eq("a clerk's device can still be changed, from Account", /<AppearancePanel \/>/.test(read("components/modules/MiscModules.tsx")), true);
  eq("the panel offers every look on the list", /\{LOOKS\.map\(\(l\) => \(/.test(panel), true);
  eq("choosing one puts it on the page and keeps it on this device",
     /if \(attr\) root\.setAttribute\("data-theme", attr\);\s*else root\.removeAttribute\("data-theme"\);/.test(panel) && /if \(attr\) localStorage\.setItem\(LOOK_KEY, attr\);\s*else localStorage\.removeItem\(LOOK_KEY\);/.test(panel), true);
  eq("nothing changes the look by itself", /prefers-color-scheme|matchMedia/.test(panel + read("lib/appearance.ts")), false);
}

section("The price book, sorted out");
{
  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");

  /* What may be kept. The list's form asked for a barcode and a name; the
     server took a blank row, and a price below zero, from anything else. */
  const good = { upc: "049000028911", description: "Coke 20oz", retailPrice: 2.59, unitCost: 1.25 };
  eq("an ordinary item is kept", itemProblem(good), null);
  eq("one with no barcode is not", typeof itemProblem({ ...good, upc: "  " }), "string");
  eq("nor one with no name", typeof itemProblem({ ...good, description: "" }), "string");
  eq("a price below zero is refused", itemProblem({ ...good, retailPrice: -5 }), "A price can't be below zero.");
  eq("and a cost below zero", itemProblem({ ...good, unitCost: -1 }), "A cost can't be below zero.");
  eq("no price yet is not a problem: the register asks", itemProblem({ ...good, retailPrice: 0 }), null);

  /* Every price that moves leaves a row of history, whichever screen moved
     it. An invoice's cost change waits for as long as it is the item's
     newest row, so a price changed in the list with no row left it asking. */
  eq("a save that moved nothing leaves no history", priceMove({ retailPrice: 2.59, unitCost: 1.25 }, { retailPrice: 2.59, unitCost: 1.25 }), null);
  eq("nor does a stray fraction of a cent", priceMove({ retailPrice: 2.59, unitCost: 1.25 }, { retailPrice: 2.5904, unitCost: 1.25 }), null);
  eq("a price that moved leaves what it was and what it is", priceMove({ retailPrice: 2.59, unitCost: 1.25 }, { retailPrice: 2.79, unitCost: 1.25 }), { oldPrice: 2.59, newPrice: 2.79, oldCost: 1.25, newCost: 1.25 });
  eq("a cost that moved alone leaves one too", priceMove({ retailPrice: 2.59, unitCost: 1.25 }, { retailPrice: 2.59, unitCost: 1.4 }), { oldPrice: 2.59, newPrice: 2.59, oldCost: 1.25, newCost: 1.4 });
  eq("a new item at a price starts its history, with nothing before", priceMove(null, { retailPrice: 1.99, unitCost: 0 }), { oldPrice: null, newPrice: 1.99, oldCost: null, newCost: 0 });
  eq("a new item with no price and no cost has none to start", priceMove(null, { retailPrice: 0, unitCost: 0 }), null);

  /* Deleting. One click took an item's history with it. */
  const unused = { invoices: 0, sales: 0, deals: 0, carriers: 0, stock: 0, levels: 0 };
  eq("an item never used can be deleted", deleteProblem("Typo", unused), null);
  for (const k of Object.keys(unused) as (keyof typeof unused)[]) {
    const why = deleteProblem("Coke 20oz", { ...unused, [k]: 1 });
    eq(`one with ${k} cannot, and is told what to do instead`, typeof why === "string" && why.startsWith("Coke 20oz ") && /Untick For sale instead/.test(why), true);
  }

  /* A margin needs a cost. */
  eq("a margin is said to the tenth", marginText(1.25, 2.5, true), "50.0%");
  eq("no cost on file is said, not shown as a hundred percent", marginText(0, 10.25, true), "No cost");
  eq("nothing for what is not for sale, or has no price", [marginText(1, 2, false), marginText(1, 0, true)], ["—", "—"]);
  eq("a charge is known by its code, the one the register files it under", [isCharge("TAG-5692A0CA7C"), isCharge("049000028911"), new RegExp(`export const TAG_CODE = "${CHARGE_CODE}";`).test(read("lib/register/tagAdmin.ts"))], [true, false, true]);

  /* The tiles. */
  const shelf = [
    { unitCost: 1, retailPrice: 2, forSale: true },                 // 50%
    { unitCost: 3, retailPrice: 4, forSale: true },                 // 25%
    { unitCost: 0, retailPrice: 10.25, forSale: true },             // no cost
    { unitCost: 3, retailPrice: 2, forSale: true },                 // below cost, -50%
    { unitCost: 3.5, retailPrice: 0, forSale: true },               // no price yet
    { unitCost: 0.4, retailPrice: 0, forSale: false },              // the store's own
    { unitCost: 0, retailPrice: 0.05, forSale: true, charge: true },// a bottle deposit
  ];
  const tiles = bookTiles(shelf);
  eq("an item with no cost is not a hundred percent margin: it is left out and counted", [Math.round(tiles.avgMargin * 10) / 10, tiles.noCost], [8.3, 1]);
  eq("a charge that rings with other items is not something for sale", [tiles.forSale, tiles.ownUse, tiles.unpriced, tiles.belowCost], [5, 1, 1, 1]);

  /* A tile opens Search on its own question. Answered here the way the
     search route answers it, the list is as long as the tile's figure. */
  const answers = (ask: BookQuestion) => {
    const f = QUESTIONS[ask].filters;
    const cmp = (op: string | undefined, v: string | undefined, actual: number) => (v === undefined ? true : op === "lt" ? actual < Number(v) : actual > Number(v));
    return shelf.filter((i) => {
      if (f.active === "yes" && !i.forSale) return false;
      if (f.charges === "no" && i.charge) return false;
      const margin = i.retailPrice > 0 ? ((i.retailPrice - i.unitCost) / i.retailPrice) * 100 : 0;
      return cmp(f.priceOp, f.price, i.retailPrice) && cmp(f.costOp, f.cost, i.unitCost) && cmp(f.marginOp, f.margin, margin);
    }).length;
  };
  eq("each tile's list is as long as its figure", [answers("unpriced"), answers("belowCost"), answers("noCost")], [tiles.unpriced, tiles.belowCost, tiles.noCost]);
  const search = read("app/api/pricebook/search/route.ts");
  eq("the search can leave the charges out, as the tiles do", /if \(q\.get\("charges"\) === "no"\) where\.NOT = \{ upc: \{ startsWith: CHARGE_CODE \} \};/.test(search), true);

  /* The list's own save and delete. */
  const route = read("app/api/pricebook/items/route.ts");
  eq("the list refuses what may not be kept", /refuse: itemProblem,/.test(route), true);
  eq("an edit looks at the item before and after, as the signed-in store's",
     /const before = id \? await prisma\.item\.findFirst\(\{ where: \{ id, storeId: session\.storeId \}, select: FIGURES \}\) : null;\s*const res = await h\.PATCH\(request\);\s*if \(!res\.ok \|\| !id \|\| !before\) return res;\s*const after = await prisma\.item\.findFirst\(\{ where: \{ id, storeId: session\.storeId \}, select: FIGURES \}\);\s*const move = after \? priceMove\(before, after\) : null;\s*if \(move\) await record\(session\.storeId, id, move\);/.test(route), true);
  eq("the history it leaves is the scan box's kind", /data: \{ storeId, itemId, \.\.\.move, reason: "manual", effectiveOn: todayStr\(\) \},/.test(route), true);
  eq("a new item's history starts once, even when the add is sent twice", /const move = item && has === 0 \? priceMove\(null, item\) : null;/.test(route), true);
  eq("a delete is asked about first, of the signed-in store, and refused before anything goes",
     /where: \{ id, storeId: session\.storeId \},\s*select: \{ description: true, _count:/.test(route) && /if \(why\) return NextResponse\.json\(\{ error: why \}, \{ status: 409 \}\);\s*\}\s*\}\s*return h\.DELETE\(request\);/.test(route), true);
  eq("sales count against a delete, of this store's sales", /prisma\.registerSaleLine\.count\(\{ where: \{ storeId: session\.storeId, itemId: id \} \}\)/.test(route), true);

  /* The screens. */
  const screen = read("components/modules/ShiftModule.tsx");
  const found = read("components/modules/PriceSearch.tsx");
  const scan = read("components/modules/ScanPrice.tsx");
  const common = read("components/modules/common.tsx");
  eq("a tile with something to show opens the list of it", /onClick: book\.unpriced \? \(\) => ask\("unpriced"\) : undefined/.test(screen) && /onClick: book\.belowCost \? \(\) => ask\("belowCost"\) : undefined/.test(screen) && /onClick: book\.noCost \? \(\) => ask\("noCost"\) : undefined/.test(screen), true);
  eq("and a tile that can be pressed is a button", /t\.onClick \? \(\s*<button key=\{i\} type="button" className=\{`tile tap/.test(common), true);
  eq("Search is opened on the tile's question and tells the screen when it saves", /<PriceSearch departments=\{depts\} onToast=\{onToast\} onChanged=\{changed\} preset=\{preset\} \/>/.test(screen), true);
  eq("the question goes in the boxes and is answered without a second press", /const filters = \{ \.\.\.BLANK, \.\.\.QUESTIONS\[presetAsk\]\.filters \};/.test(found) && /void ask\(filters\)\.then\(/.test(found), true);
  eq("a found line can be changed where it was found, through the list's own save", /<EditRow/.test(found) && /fetch\("\/api\/pricebook\/items", \{\s*method: "PATCH",/.test(found), true);
  eq("with the price and the margin it makes, each typed from the other", /<PriceBox cost=\{Number\(cost\) \|\| 0\} price=\{price\} onPrice=\{setPrice\} label="Price each" name=\{name\} \/>/.test(found), true);
  eq("a charge is not edited from Search", /\{!isCharge\(r\.upc\) && \(\s*<button className="btn btn-ghost btn-sm" onClick=\{\(\) => setEditing\(r\.id\)\}>/.test(found), true);
  eq("switched off is called not for sale, on every screen", /discontinued|Discontinued/.test(found), false);
  eq("the list says the department, and no margin without a cost", /\{ key: "department", label: "Department",/.test(screen) && /format: \(r\) => marginText\(Number\(r\.unitCost\), Number\(r\.retailPrice\), r\.active !== false\),/.test(screen), true);
  eq("Scan & price takes a margin and sets the price that makes it", /const next = e\.target\.value\.trim\(\) === "" \? null : priceAtMargin\(costNow, Number\(e\.target\.value\)\);\s*if \(next !== null\) setPrice\(next\.toFixed\(2\)\);/.test(scan), true);
  eq("and says a margin only where there is a cost", /const margin = costNow > 0 && Number\(price\) > 0 \?/.test(scan), true);
}

section("Fuel: a reading accounts for everything since the last one");
{
  const root = findRoot();
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const r3 = (n: number | null | undefined) => (n === null || n === undefined ? n : Math.round(n * 1000) / 1000);

  eq("a day is stepped across a month and a year", [dayShift("2027-01-01", -1), dayShift("2026-12-30", 3), dayShift("2027-03-01", -1)], ["2026-12-31", "2027-01-02", "2027-02-28"]);

  /* Mid grade has no tank. Left as MID it is taken off nothing, and the
     regular and premium tanks read short by it every day. */
  const third = { date: "2026-12-30", grade: "MID", gallons: 60 };
  eq("mid grade comes out of regular and premium, by the store's blend",
     drawnByTankGrade([third, { date: "2026-12-30", grade: "DSL", gallons: 90 }, { date: "2026-12-30", grade: "REG", gallons: 0 }], 1 / 3).map((r) => [r.grade, r3(r.gallons)]),
     [["REG", 40], ["PRE", 20], ["DSL", 90]]);
  eq("and by another store's blend when it has one", drawnByTankGrade([third], 0.5).map((r) => [r.grade, r3(r.gallons)]), [["REG", 30], ["PRE", 30]]);

  /* Three tanks on New Year's Eve: regular last read on the 28th, diesel
     yesterday, premium never. */
  const tanks = [
    { id: "t1", grade: "REG", carried: 5000, lastRead: "2026-12-28" },
    { id: "t2", grade: "DSL", carried: 1700, lastRead: "2026-12-30" },
    { id: "t3", grade: "PRE", carried: null, lastRead: null },
  ];
  const loads = [
    { date: "2026-12-28", grade: "REG", gallons: 999 },  // the day of the last reading: that reading's
    { date: "2026-12-29", grade: "REG", gallons: 3000 }, // a day nobody stuck the tank
    { date: "2026-12-31", grade: "DSL", gallons: 500 },
    { date: "2027-01-01", grade: "REG", gallons: 777 },  // tomorrow
    { date: "2026-12-30", grade: "PRE", gallons: 400 },  // before a tank that was never read
  ];
  const pumps = [
    { date: "2026-12-28", grade: "REG", gallons: 555 },
    { date: "2026-12-29", grade: "REG", gallons: 800 },
    { date: "2026-12-30", grade: "REG", gallons: 700 },
    { date: "2026-12-30", grade: "MID", gallons: 60 },
    { date: "2026-12-31", grade: "REG", gallons: 600 },
    { date: "2026-12-30", grade: "DSL", gallons: 80 },
    { date: "2026-12-31", grade: "DSL", gallons: 90 },
    { date: "2026-12-30", grade: "PRE", gallons: 70 },
    { date: "2026-12-31", grade: "PRE", gallons: 50 },
  ];
  const f = factsSince(tanks, "2026-12-31", loads, pumps, 1 / 3);
  eq("a load dropped on a day between readings is in the next reading", f.t1.delivered, 3000);
  eq("and so is everything the pumps sold since, mid grade's share with it", r3(f.t1.sold), 2140);
  eq("the reading is told which day it reaches back to", f.t1.since, "2026-12-28");
  eq("a tank read yesterday gets this day alone, and no date to name", [f.t2.delivered, f.t2.sold, f.t2.since], [500, 90, null]);
  eq("a tank never read gets this day alone too, and is still unknown", [f.t3.carried, f.t3.delivered, f.t3.sold, f.t3.since], [null, null, 50, null]);
  const twins = factsSince([{ id: "a", grade: "REG", carried: 1, lastRead: "2026-12-30" }, { id: "b", grade: "REG", carried: 2, lastRead: "2026-12-30" }], "2026-12-31", [...loads, { date: "2026-12-31", grade: "REG", gallons: 4000 }], pumps, 1 / 3);
  eq("two tanks of a grade are handed neither: a pump total names no tank", [twins.a.delivered, twins.a.sold, twins.b.delivered, twins.b.sold], [null, null, null, null]);
  eq("nothing on file is nothing known, not a zero", [factsSince(tanks, "2026-12-31", [], [], null).t1.delivered, factsSince(tanks, "2026-12-31", [], [], null).t1.sold], [null, null]);

  /* The card. One number typed: the stick. */
  const diesel = { carried: 1700, delivered: 500, sold: 222.316, since: "2026-12-29" };
  const stuck = readingNow({ actualGallons: "1960" }, diesel);
  eq("an empty Sold box counts what the close-outs say sold", [r3(stuck.book), r3(stuck.variance)], [1977.684, -17.684]);
  eq("a zero typed in it is the person's", readingNow({ soldGallons: "0", actualGallons: "1960" }, diesel).book, 2200);
  eq("the note names the day once", readingSaid({}, diesel), [
    "Opening starts at 1,700, where the last reading left this tank.",
    "Delivered starts at 500, what came in since the last reading on Tue, Dec 29.",
    "Sold starts at 222.3, what the close-outs say sold since then.",
  ]);
  eq("with no delivery, the sold sentence names it", readingSaid({}, { carried: 7845, delivered: null, sold: 512.345, since: "2026-12-30" })[1], "Sold starts at 512.3, what the close-outs say sold since the last reading on Wed, Dec 30.");
  eq("a one-day reading says this day", readingSaid({}, { carried: 100, delivered: 50, sold: 20, since: null }).slice(1), ["Delivered starts at 50, from the delivery recorded this day.", "Sold starts at 20, what this day's close-out says the pumps sold."]);
  eq("a typed box is not spoken for", readingSaid({ soldGallons: "10" }, { carried: 100, delivered: null, sold: 20 }).length, 1);

  /* A tank stuck before the day was closed. */
  eq("a reading filed with nothing sold is told what the close-out has", [unsold({ soldGallons: 0 }, diesel), unsold({ soldGallons: 200 }, diesel), unsold({ soldGallons: 0 }, { carried: 1, delivered: null, sold: null })], [222.316, 0, 0]);

  eq("a tank not read today holds what the books say: less what sold since",
     gradesOnHand([{ id: "t2", grade: "DSL", capacity: 8000 }], {}, { t2: diesel })[0].gallons, 1977.684);

  /* How fast it is selling. */
  const week = ["2026-12-24", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
  const sales = [
    ...week.map((date) => ({ date, grade: "REG", gallons: 700 })),
    { date: "2026-12-23", grade: "REG", gallons: 7000 }, // an eighth day: the week is the last seven
    { date: "2026-12-10", grade: "REG", gallons: 9000 }, // three weeks back
    { date: "2026-12-31", grade: "MID", gallons: 210 },
    { date: "2027-01-01", grade: "REG", gallons: 5000 }, // tomorrow
  ];
  eq("the pace is the last week of days that were closed", sellingPace(sales, "2026-12-31", 1 / 3), { REG: 720, PRE: 10 });
  eq("a day nobody closed is not averaged in as nothing sold", sellingPace([{ date: "2026-12-31", grade: "DSL", gallons: 100 }, { date: "2026-12-25", grade: "DSL", gallons: 300 }], "2026-12-31"), { DSL: 200 });
  eq("nothing closed in the fortnight is no pace", sellingPace([{ date: "2026-12-10", grade: "REG", gallons: 9000 }], "2026-12-31"), {});
  eq("the week and the fortnight are what they say", [PACE_DAYS, PACE_LOOK_BACK, LOW_DAYS], [7, 14, 3]);
  eq("days left is what is held over what sells a day", [fuelDaysLeft(7200, 720), fuelDaysLeft(-5, 720)], [10, 0]);
  eq("and unknown when either is: never a zero for a tank nobody read", [fuelDaysLeft(null, 720) === null, fuelDaysLeft(7200, 0) === null, fuelDaysLeft(7200, undefined) === null], [true, true, true]);
  eq("said in whole days, rounded down", [daysLeftText(8.9), daysLeftText(1.2), daysLeftText(0.4), daysLeftText(null)], ["about 8 days left", "about 1 day left", "under a day left", ""]);
  eq("room for a load is whole gallons, rounded down", [roomIn(8000, 1977.684), roomIn(8000, 9000), roomIn(0, 100), roomIn(8000, null)], [6022, 0, null, null]);

  /* The route and the screen. */
  const route = read("app/api/fuel/day/route.ts");
  const screen = read("components/modules/ShiftModule.tsx");
  const common = read("components/modules/common.tsx");
  eq("the day asked for is a day", /if \(!\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(date\)\) return NextResponse\.json\(\{ error: "date is required" \}, \{ status: 400 \}\);/.test(route), true);
  eq("loads and close-outs are read back to the oldest last reading, of this store",
     /const from = \[paceFrom, \.\.\.lastReads\]\.sort\(\)\[0\];/.test(route) &&
     /prisma\.daySheetFuel\.findMany\(\{\s*where: \{ storeId: session\.storeId, date: \{ gt: from, lte: date \} \},/.test(route), true);
  eq("each tank's last reading is its own, of this store", /where: \{ storeId: session\.storeId, tankId: t\.id, date: \{ lt: date \} \},\s*orderBy: \{ date: "desc" \},\s*select: \{ date: true,/.test(route), true);
  eq("the facts are worked out by the one rule, with the store's blend", /const facts = factsSince\(\s*tanks\.map\(\(t, i\) => \(\{ id: t\.id, grade: t\.grade, carried: earlier\[i\] \? readingEnd\(earlier\[i\]!\) : null, lastRead: earlier\[i\]\?\.date \?\? null \}\)\),\s*date,\s*cameIn,\s*closeOuts,\s*store\?\.midPremiumShare \?\? null\s*\);/.test(route), true);
  eq("and sent tank by tank, with the pace", /since: facts\[t\.id\]\?\.since \?\? null,\s*cameIn: facts\[t\.id\]\?\.delivered \?\? null,\s*pumped: facts\[t\.id\]\?\.sold \?\? null,/.test(route) && /pace: sellingPace\(closeOuts, date, store\?\.midPremiumShare \?\? null\),/.test(route), true);
  eq("the screen takes them as sent", /\{ carried: t\.carried \?\? null, delivered: t\.cameIn \?\? null, sold: t\.pumped \?\? null, since: t\.since \?\? null \}/.test(screen), true);
  eq("the Sold box shows greyed what it counts as", /soldGallons: facts\?\.sold \};/.test(screen), true);
  eq("a grade with under three days left is flagged", /const left = daysLeft\(g\.gallons, pace\[g\.grade\]\);\s*const low = left !== null && left < LOW_DAYS;/.test(screen) && /warn: low,/.test(screen), true);
  eq("and a flagged tile looks like one", /\$\{t\.warn \? " warn" : ""\}/.test(common) && /\.tile\.warn\{[^}]*border-color:var\(--red\)/.test(read("app/globals.css")), true);
  eq("the gauge says the room left", /sub=\{room === null \? undefined : `Room for \$\{gal\(room\)\} gal`\}/.test(screen), true);
  eq("a reading on file is told of sales it left out, and is not rewritten", /const notSold = rec\.state\.filed \? unsold\(\{ soldGallons: boxOr\(boxes\.soldGallons, facts\?\.sold\) \}, facts\) : 0;/.test(screen) && /\{notSold > 0 && \(/.test(screen), true);
}
