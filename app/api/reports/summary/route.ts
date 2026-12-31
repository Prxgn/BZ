import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { lotteryByDate } from "@/lib/modules/lotteryRange";
import { billTotal, cashExpenses, checkDrawer, coinTotal, daySheetTotals, expenseCashFor, expensePayoutLine, fuelSaleTotal, lotteryCountedHere, ownTaxLine, parseSheetExtras, purchaseCashFor, purchasePayoutLine, taxSetupFor } from "@/lib/modules/daySheet";
import { cashPaid } from "@/lib/modules/purchase";
import { sheetLinesFor } from "@/lib/modules/sheetLines";
import { resolveRates, taxStateOr } from "@/lib/tax/rates";
import { costPerGallonDelivered } from "@/lib/modules/fuel";

// Monthly, Report, and Inventory are all the same question asked over
// different windows — "what happened between these two dates" — so they share
// one endpoint rather than three near-identical aggregators that could drift
// apart and disagree with each other.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const p = new URL(request.url).searchParams;
  const start = p.get("start") || "";
  const end = p.get("end") || "";
  if (!start || !end) return NextResponse.json({ error: "start and end are required" }, { status: 400 });

  const storeId = session.storeId;
  const range = { gte: start, lte: end };

  const [store, sales, purchases, expenses, fuel, posDays, books, lottoReports, sheetLines, sheetEntries, sheets, sheetFuel] =
    await Promise.all([
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: {
        commissionRate: true, sheetExtras: true, lotteryState: true,
        taxState: true, stateRateOverride: true, localRate: true, localFoodRate: true, taxIncludedInSales: true,
      },
    }),
    prisma.dailySale.findMany({ where: { storeId, date: range }, orderBy: { date: "asc" } }),
    prisma.purchase.findMany({
      where: { storeId, date: range },
      include: { lines: { include: { department: true } }, vendor: true },
    }),
    prisma.expense.findMany({ where: { storeId, date: range }, include: { account: true } }),
    prisma.fuelPurchase.findMany({ where: { storeId, date: range } }),
    prisma.posDay.findMany({
      where: { storeId, businessDate: range },
      include: { departments: true, fuel: true },
      orderBy: { businessDate: "asc" },
    }),
    // FREE books are deliberately excluded. A free book sells real tickets,
    // but the store settles no cash for them and earns no commission on
    // them — counting their face value here would invent revenue and then
    // invent a commission on top of it.
    //
    // Readings are taken up to the end of the window rather than inside it. A
    // book activated in August and read through September has no reading
    // inside a September window to measure its first September sale against;
    // falling back to activationStart there would book August's tickets in
    // September. The reading immediately before the window is the only honest
    // baseline, so the walk below needs to see it.
    prisma.book.findMany({
      where: { storeId, status: { not: "FREE" } },
      include: { readings: { where: { date: { lte: end } }, orderBy: { date: "asc" } } },
    }),
    // Online lottery lives here, not on the register feed. A store running the
    // lottery module and nothing else still has a real month of money, and
    // leaving this out was why such a store saw "nothing recorded".
    prisma.dailyReport.findMany({ where: { storeId, date: range } }),
    // The close-out sheet. This is what the Daily module writes, and until now
    // nothing read it — a store could close out every day of the month by hand
    // and still be told it had sold nothing.
    sheetLinesFor(storeId),
    prisma.daySheetEntry.findMany({ where: { storeId, date: range } }),
    prisma.daySheet.findMany({ where: { storeId, date: range } }),
    // Fuel keyed on the close-out. The month's fuel sales come from here,
    // not from the register, for the same reason the day's do.
    prisma.daySheetFuel.findMany({ where: { storeId, date: range } }),
  ]);

  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

  const purchaseCost = sum(purchases.flatMap((p) => p.lines.map((l) => l.cost)));
  const purchaseRetail = sum(purchases.flatMap((p) => p.lines.map((l) => l.retail)));
  const expenseTotal = sum(expenses.map((e) => e.amount));
  const fuelCost = sum(fuel.map((f) => f.amount + f.taxes + f.freight));
  const fuelGallonsIn = sum(fuel.map((f) => f.netGallons));

  /* -------------------------------------------------------
     Lottery, by day.

     The arithmetic lives in lib/modules/lotteryRange so it can be tested,
     and so a report window and the Lottery module can never reach different
     answers about the same day. Both net the prizes off, because that is
     what the weekly settlement nets off and the three screens are read side
     by side.
  ------------------------------------------------------- */
  const lottoByDate = lotteryByDate(books, lottoReports, start, end);

  /* -------------------------------------------------------
     The close-out sheet, by day.

     Totalled by the same helper the sheet itself renders from, so what the
     closing manager signed off and what the month reports are the same
     arithmetic rather than two versions of it.
  ------------------------------------------------------- */
  const amountsByDate = new Map<string, Record<string, number>>();
  for (const e of sheetEntries) {
    const m = amountsByDate.get(e.date) ?? {};
    m[e.lineId] = e.amount;
    amountsByDate.set(e.date, m);
  }
  const sheetMetaByDate = new Map(sheets.map((x) => [x.date, x]));
  const extras = parseSheetExtras(store.sheetExtras);
  const rates = resolveRates({ ...store, taxState: taxStateOr(store.taxState, store.lotteryState) });
  // Decided the way the day's own screen decides it, or the month would
  // total days the sheet never showed.
  const ownLine = Boolean(ownTaxLine(sheetLines));
  // A store that keeps its lottery money in a drawer of its own: the figure
  // is still the month's, but no day's over and short may include it.
  const lotteryHere = lotteryCountedHere(extras);
  // Cash paid to vendors, by day: on the paid-out side of the day exactly
  // as the close-out counts it, or a day would read one way there and
  // another on the month.
  const cashBoughtByDate = new Map<string, number>();
  for (const date of new Set(purchases.map((p) => p.date))) cashBoughtByDate.set(date, cashPaid(purchases.filter((p) => p.date === date)));
  const payoutLine = purchasePayoutLine(sheetLines)?.id;
  // And cash paid for expenses, the same way.
  const cashSpentByDate = new Map<string, number>();
  for (const date of new Set(expenses.map((e) => e.date))) cashSpentByDate.set(date, cashExpenses(expenses.filter((e) => e.date === date)));
  const expenseLine = expensePayoutLine(sheetLines)?.id;
  const sheetTotals = (date: string, amounts: Record<string, number>) =>
    daySheetTotals(sheetLines, amounts, {
      salesTax: taxSetupFor(extras, date, rates, store.taxIncludedInSales, sheetMetaByDate.get(date)?.salesTaxOverride, ownLine),
      purchaseCash: purchaseCashFor(extras, date, cashBoughtByDate.get(date), payoutLine),
      expenseCash: expenseCashFor(extras, date, cashSpentByDate.get(date), expenseLine),
    });
  const sheetByDate = new Map(
    [...amountsByDate.entries()].map(([date, amounts]) => [
      date,
      sheetTotals(date, amounts),
    ])
  );

  // Fuel keyed on the close-out, by day — money and gallons both. The
  // gallons used to be thrown away here, which left every store that enters
  // fuel by hand with nothing to cost its fuel against.
  const sheetFuelByDate = new Map<string, number>();
  const sheetFuelGalByDate = new Map<string, number>();
  for (const f of sheetFuel) {
    sheetFuelByDate.set(f.date, (sheetFuelByDate.get(f.date) ?? 0) + fuelSaleTotal([f]));
    sheetFuelGalByDate.set(f.date, (sheetFuelGalByDate.get(f.date) ?? 0) + (Number(f.gallons) || 0));
  }

  /* -------------------------------------------------------
     The money side of the month, day by day.

     Monthly's Money and Dept screens read this rather than fetching the
     close-out sheet thirty times over, and it is the same helper the sheet
     itself renders from — so a figure on the month is the figure the manager
     signed off, not a second opinion about it.
  ------------------------------------------------------- */
  const lineById = new Map(sheetLines.map((l) => [l.id, l]));
  const byLine = new Map<string, { id: string; name: string; section: string; taxClass: string; amount: number }>();
  for (const e of sheetEntries) {
    const l = lineById.get(e.lineId);
    if (!l || !l.active) continue;
    const cur = byLine.get(l.id) ?? { id: l.id, name: l.name, section: l.section, taxClass: l.taxClass, amount: 0 };
    cur.amount += l.negative ? -e.amount : e.amount;
    byLine.set(l.id, cur);
  }

  const checkDays = sheets.map((x) => ({
    date: x.date,
    checkOpeningOverride: x.checkOpeningOverride,
    checksIn: x.checksIn,
    checksBanked: x.checksBanked,
    checkCommission: x.checkCommission,
  }));

  const money = [...new Set([...amountsByDate.keys(), ...sheets.map((x) => x.date)])]
    .sort()
    .map((date) => {
    const t = sheetByDate.get(date) ?? sheetTotals(date, {});
    const meta = sheetMetaByDate.get(date);
    const lotto = lottoByDate.get(date);
    // A typed lottery figure wins here for the same reason it wins on the
    // sheet: somebody looked at it. A day that read one way on the
    // close-out and another on the month would be worse than either.
    const lot = meta?.lotteryOverride ?? (lotto?.instant ?? 0) + (lotto?.online ?? 0);
    const drawer = checkDrawer(checkDays, date);
    return {
      date,
      sales: t.sales,
      salesTax: t.tax?.added ?? 0,
      otherIncome: t.otherIncome,
      lottery: lot,
      lotteryCounted: lotteryHere,
      fuel: sheetFuelByDate.get(date) ?? 0,
      accountedFor: t.accountedFor,
      paidOut: t.paidOut,
      // The gap as the sheet itself states it, including the lottery where
      // that screen counts it on the came-in side.
      gap:
        t.accountedFor +
        t.paidOut -
        (t.sales +
          (t.tax?.added ?? 0) +
          t.otherIncome +
          (lotteryHere ? lot : 0) +
          (sheetFuelByDate.get(date) ?? 0)),
      safe: meta ? billTotal(meta as unknown as Record<string, number>) : 0,
      change: meta ? coinTotal(meta as unknown as Record<string, number>) : 0,
      drawerOpen: meta?.openingMoney ?? 0,
      drawerClose: meta?.closingMoney ?? 0,
      checksIn: drawer.checksIn,
      checksBanked: drawer.checksBanked,
      checkCommission: drawer.commission,
      checkRemaining: drawer.remaining,
      customerCount: meta?.customerCount ?? 0,
    };
    })
    // A sheet row exists the moment anybody types a note or opens the day,
    // so a date on its own is not a day of trading. Without this the table
    // carried rows of nothing but dashes.
    .filter(
      (r) =>
        r.sales || r.salesTax || r.otherIncome || r.lottery || r.fuel || r.accountedFor || r.paidOut ||
        r.safe || r.change || r.drawerOpen || r.drawerClose || r.checksIn || r.checksBanked || r.checkCommission
    );

  const vendorMap = new Map<string, { name: string; cost: number; retail: number; invoices: number }>();
  for (const pu of purchases) {
    const name = pu.vendor?.name || "Unassigned";
    const cur = vendorMap.get(name) ?? { name, cost: 0, retail: 0, invoices: 0 };
    cur.cost += pu.lines.reduce((a, l) => a + l.cost, 0);
    cur.retail += pu.lines.reduce((a, l) => a + l.retail, 0);
    cur.invoices += 1;
    vendorMap.set(name, cur);
  }

  // Prefer the close-out a person entered; fall back to the register feed for
  // days nobody closed out by hand, so a partly-manual month still totals.
  const posByDate = new Map(posDays.map((d) => [d.businessDate, d]));
  // Every day with ANY activity gets a row, not just days that had sales. A
  // delivery on a Sunday or an expense posted mid-week otherwise vanished from
  // the rows while still counting toward the footer — a table that doesn't add
  // up to its own total is the fastest way to lose a reader's trust.
  const dates = new Set([
    ...sales.map((s) => s.date),
    ...posDays.map((d) => d.businessDate),
    ...purchases.map((p) => p.date),
    ...expenses.map((e) => e.date),
    // Days closed out on the sheet. Only those with a figure against them —
    // an untouched sheet is not a day of trading.
    ...[...sheetByDate.entries()].filter(([, t]) => !t.empty).map(([date]) => date),
    ...[...sheetFuelByDate.entries()].filter(([, v]) => v !== 0).map(([date]) => date),
    // A store that runs the lottery and nothing else has a full month of
    // takings. Without these dates it had no rows at all, and the module told
    // it nothing had been recorded.
    //
    // Only days that moved, though. A book counted and found not to have sold
    // leaves a reading behind, and a row of four zeroes in a sales table is
    // noise that makes the real days harder to find.
    ...[...lottoByDate.entries()].filter(([, d]) => d.instant !== 0 || d.online !== 0).map(([date]) => date),
  ]);

  const daily = [...dates]
    .sort()
    .map((date) => {
      const s = sales.find((x) => x.date === date);
      const pos = posByDate.get(date);
      const posFuel = pos ? pos.fuel.reduce((a, f) => a + f.amount, 0) : 0;
      const posInside = pos ? pos.netSales - posFuel : 0;

      // A hand-entered close-out wins over the register — but only where it
      // actually says something. `??` alone let a half-filled close-out (saved
      // with 0 in a field the manager hadn't got to) silently erase a real
      // register figure from every report that reads this.
      const entered = <T,>(v: T | undefined, fallback: T): T => (v === undefined || v === 0 ? fallback : v);

      // Three possible sources for one day, in order of how much a person had
      // to do with them: the close-out sheet somebody filled in, the older
      // DailySale row, then the register feed. A human's figure wins, which is
      // the rule this route already followed between the last two.
      //
      // The sheet has no fuel column of its own — a forecourt that rings fuel
      // on the sheet will have it under sales, and there is nothing here that
      // could honestly tell the two apart.
      const sheetT = sheetByDate.get(date);
      const sheetSales = sheetT && !sheetT.empty ? sheetT.sales : undefined;

      const inside = entered(sheetSales, entered(s?.insideSales, posInside));
      // The close-out's own fuel wins, for the same reason its sales do:
      // somebody read it off the pump report and signed for it.
      const fuelSale = entered(sheetFuelByDate.get(date), entered(s?.fuelSales, posFuel));
      // Gallons follow the money. Costing fuel needs both, and reading the
      // sale off the close-out while reading the gallons off a register feed
      // that isn't there is how a month of fuel ends up with no cost at all.
      const posGallons = pos ? pos.fuel.reduce((a, f) => a + f.gallons, 0) : 0;
      const fuelGallons = entered(sheetFuelGalByDate.get(date), posGallons);
      // A figure read off a register beats one worked out from rates.
      const sheetTax = sheetT?.tax;
      const tax = entered(
        sheetTax?.typed ? sheetTax.used : undefined,
        entered(s?.salesTax, entered(sheetTax?.used, pos?.taxTotal ?? 0))
      );
      const customers = sheetMetaByDate.get(date)?.customerCount || s?.customerCount || pos?.customerCount || 0;
      const dayPurchase = sum(
        purchases.filter((x) => x.date === date).flatMap((x) => x.lines.map((l) => l.cost))
      );
      const dayExpense = sum(expenses.filter((x) => x.date === date).map((x) => x.amount));
      return {
        date,
        insideSales: inside,
        fuelSales: fuelSale,
        fuelGallons,
        salesTax: tax,
        customerCount: customers,
        purchaseCost: dayPurchase,
        expenses: dayExpense,
        lotteryInstant: lottoByDate.get(date)?.instant ?? 0,
        lotteryOnline: entered(lottoByDate.get(date)?.online, pos?.lotteryOnline ?? 0),
        // Where the day's figures came from, so the table can say. A lottery
        // day has neither a close-out nor a register pull behind it, and
        // labelling it "register" claimed a feed that does not exist.
        source: sheetSales !== undefined ? "sheet" : s ? "entered" : pos ? "register" : "lottery",
      };
    });

  const insideTotal = sum(daily.map((d) => d.insideSales));
  const fuelTotal = sum(daily.map((d) => d.fuelSales));
  const taxTotal = sum(daily.map((d) => d.salesTax));

  // Department rollup, merging what was purchased against what the register
  // rang up, so a category's margin is visible in one row.
  const deptMap = new Map<string, { name: string; cost: number; retail: number; sales: number }>();
  for (const p of purchases) {
    for (const l of p.lines) {
      const name = l.department?.name || "Unassigned";
      const cur = deptMap.get(name) ?? { name, cost: 0, retail: 0, sales: 0 };
      cur.cost += l.cost;
      cur.retail += l.retail;
      deptMap.set(name, cur);
    }
  }
  for (const d of posDays) {
    for (const dep of d.departments) {
      const cur = deptMap.get(dep.name) ?? { name: dep.name, cost: 0, retail: 0, sales: 0 };
      cur.sales += dep.amount;
      deptMap.set(dep.name, cur);
    }
  }

  const expenseByAccount = new Map<string, number>();
  for (const e of expenses) {
    const k = e.account?.name || "Uncategorized";
    expenseByAccount.set(k, (expenseByAccount.get(k) ?? 0) + e.amount);
  }

  const lotteryInstant = sum(daily.map((d) => d.lotteryInstant));
  const lotteryOnline = sum(daily.map((d) => d.lotteryOnline));

  /* -------------------------------------------------------
     Cost of goods sold.

     Purchases are NOT cost of goods sold. Purchases are what you bought this
     period; COGS is what you sold. Subtracting purchases from sales reports a
     loss in any month you stock up and a windfall in any month you draw the
     shelves down — it tracks your buying schedule, not your business.

     Properly, COGS = opening inventory + purchases - closing inventory. With
     no physical counts, the standard retail method estimates it instead: apply
     the cost-to-retail ratio of what you bought to what you sold. That ratio
     is what the purchase lines already record (cost and retail per line), so
     it costs nothing to compute and is far closer to the truth.
  ------------------------------------------------------- */
  const costToRetail = purchaseRetail > 0 ? purchaseCost / purchaseRetail : null;
  // With no purchases recorded there's no ratio to apply, and inventing one
  // would be worse than saying so. The response flags this.
  const insideCogs = costToRetail !== null ? insideTotal * costToRetail : 0;
  // With no ratio to apply there is no cost, and `insideTotal - 0` would call
  // the whole of inside sales profit — a store that sold $1,000 of groceries
  // it plainly paid for reading as $1,000 of profit at a 100% margin. Fuel
  // below has always reported zero rather than tell that lie; inside now
  // matches it, and `basis` tells the UI to show nothing rather than a figure.
  const insideGrossProfit = costToRetail !== null ? insideTotal - insideCogs : 0;

  // Fuel is the same problem in gallons. Cost per gallon delivered, applied to
  // gallons actually pumped — not the whole cost of a 8,000-gallon drop landing
  // on the day it arrived.
  const fuelGallonsSold = sum(daily.map((d) => d.fuelGallons));
  const fuelCostPerGallon = costPerGallonDelivered(fuelCost, fuelGallonsIn);
  const fuelCogs = fuelCostPerGallon !== null ? fuelGallonsSold * fuelCostPerGallon : 0;
  // With no delivery recorded there's no cost basis, and calling the whole of
  // fuel sales profit would be a lie in the store's favour. Report zero and
  // flag the gap instead.
  const fuelGrossProfit = fuelCostPerGallon !== null ? fuelTotal - fuelCogs : 0;

  // Lottery earns commission, not the face value of the tickets. Booking the
  // sales as revenue would overstate the business several times over.
  //
  // Rounded to whole dollars the way computeWeekTotals rounds it. The weeks
  // inside a month and the month itself are read side by side, and a month
  // carrying cents where every week is whole would look like an error.
  const lotteryCommission = Math.round((lotteryInstant + lotteryOnline) * store.commissionRate);

  const grossProfit = insideGrossProfit + fuelGrossProfit + lotteryCommission;
  const revenueBase = insideTotal + fuelTotal + lotteryCommission;

  return NextResponse.json({
    range: { start, end },
    totals: {
      insideSales: insideTotal,
      fuelSales: fuelTotal,
      salesTax: taxTotal,
      totalSales: insideTotal + fuelTotal,
      purchaseCost,
      purchaseRetail,
      expenses: expenseTotal,
      fuelCost,
      fuelGallonsIn,
      lotteryInstant,
      lotteryOnline,
      lotteryCommission,
      insideCogs,
      insideGrossProfit,
      fuelCogs,
      fuelGrossProfit,
      fuelGallonsSold,
      grossProfit,
      netProfit: grossProfit - expenseTotal,
      // How the estimate was reached, so the UI can be honest about it rather
      // than presenting a modelled number as a counted one.
      costToRetail,
      fuelCostPerGallon,
      // Revenue the store actually earned: its own sales, plus the lottery
      // commission — NOT the face value of the tickets, which is the state's
      // money passing through a till.
      revenueBase,
      // Margin against the base the profit was built from. Dividing a gross
      // profit that includes lottery commission by a sales figure that
      // excludes lottery overstated every mixed store's margin.
      marginPct: revenueBase > 0 ? (grossProfit / revenueBase) * 100 : 0,
      basis: {
        cogsEstimated: true,
        hasPurchaseBasis: costToRetail !== null,
        hasFuelBasis: fuelCostPerGallon !== null,
      },
      customerCount: sum(daily.map((d) => d.customerCount)),
      // Days that actually traded. Rows exist for delivery- and expense-only
      // days so the table reconciles, but those aren't selling days and
      // counting them would understate every per-day average. A day that only
      // sold lottery is still a day the store traded.
      daysCounted: daily.filter(
        (d) => d.insideSales !== 0 || d.fuelSales !== 0 || d.lotteryInstant !== 0 || d.lotteryOnline !== 0
      ).length,
      rowCount: daily.length,
    },
    daily,
    departments: [...deptMap.values()].sort((a, b) => b.sales + b.cost - (a.sales + a.cost)),
    // What the store itself calls its sales lines. For a shop with no
    // register feed these ARE its departments, and they are the only
    // breakdown of a day it has.
    sheetLines: [...byLine.values()].sort((a, b) => b.amount - a.amount),
    money,
    vendors: [...vendorMap.values()].sort((a, b) => b.cost - a.cost),
    expensesByAccount: [...expenseByAccount.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
  });
}
