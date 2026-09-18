import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { serializeBook, serializeReport } from "../lib/lottery/serialize";
import { endForDate, beginForDate, receivedIntoStockTodayValue, openingStockTodayValue,
         fullReturnTodayValue, partialReturnTodayValue, instantSalesTodayTotal,
         freeSalesTodayTotal, inventoryStartDate, lottoMoney } from "../lib/lottery/logic";
import type { LotteryData, LotteryBook } from "../lib/lottery/types";
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

async function load(name: string) {
  const store = (await prisma.store.findFirst({ where: { name } }))!;
  const [books, reports, adj, weeks] = await Promise.all([
    prisma.book.findMany({ where: { storeId: store.id }, include: { readings: true } }),
    prisma.dailyReport.findMany({ where: { storeId: store.id } }),
    prisma.settlementAdjustment.findMany({ where: { storeId: store.id } }),
    prisma.settlementWeek.findMany({ where: { storeId: store.id } }),
  ]);
  const reportsByDate: Record<string, unknown> = {};
  for (const r of reports) reportsByDate[r.date] = serializeReport(r);
  return { store, data: { commissionRate: store.commissionRate, books: books.map(serializeBook), reportsByDate,
    settlements: adj, settlementWeeks: Object.fromEntries(weeks.map((w) => [w.weekStart, w])) } as unknown as LotteryData };
}

// INDEPENDENT of endForDate: walk the books directly and add up the face
// value of tickets still physically in them on that date. If the running
// chain and a direct count of the shelf disagree, one of them is wrong.
function shelfValueOn(data: LotteryData, date: string): number {
  let total = 0;
  for (const b of data.books as LotteryBook[]) {
    const joined = inventoryStartDate(b);
    if (!joined || joined > date) continue;                 // not in stock yet
    if (b.dateReturned && b.dateReturned <= date) continue; // gone back to the lottery
    const reads = Object.entries(b.readings || {}).filter(([d]) => d <= date).sort(([a], [c]) => a.localeCompare(c));
    const pos = reads.length ? Number(reads[reads.length - 1][1]) : 0;
    total += Math.max(0, (b.ticketCount || 0) - pos) * (b.price || 0);
  }
  return total;
}

async function main() {
  const names = (await prisma.store.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((s) => s.name);
  let problems = 0, daysChecked = 0;

  for (const name of names) {
    const { data } = await load(name);
    const dates = Object.keys(data.reportsByDate).sort();
    if (!dates.length) continue;
    const cache = new Map<string, number>();
    console.log(`\n=== ${name} ===`);
    console.log("date          Begin   +Recv  +Shelf   -RetP   -RetF   -Sold  =     End |  on shelf   diff");
    let prev: number | null = null;
    for (const d of dates) {
      const b = beginForDate(data, d, cache);
      const r = receivedIntoStockTodayValue(data, d), op = openingStockTodayValue(data, d);
      const rp = partialReturnTodayValue(data, d), rf = fullReturnTodayValue(data, d);
      const sold = instantSalesTodayTotal(data, d) + freeSalesTodayTotal(data, d);
      const e = endForDate(data, d, cache);
      const shelf = shelfValueOn(data, d);

      const drift = e - (b + r + op - rp - rf - sold);
      const chainBad = prev !== null && Math.abs(b - prev) > 1e-9;
      const shelfDiff = e - shelf;
      const flags = [
        Math.abs(drift) > 1e-9 ? `ROWS DON'T ADD UP (${drift})` : "",
        chainBad ? "CHAIN BREAK" : "",
        e < 0 ? "NEGATIVE END" : "",
        Math.abs(shelfDiff) > 1e-9 ? "DISAGREES WITH SHELF" : "",
      ].filter(Boolean);
      if (flags.length) problems++;
      daysChecked++;
      console.log(
        `${d}  ${lottoMoney(b).padStart(8)} ${lottoMoney(r).padStart(7)} ${lottoMoney(op).padStart(7)} ` +
        `${lottoMoney(rp).padStart(7)} ${lottoMoney(rf).padStart(7)} ${lottoMoney(sold).padStart(7)} = ${lottoMoney(e).padStart(9)} | ` +
        `${lottoMoney(shelf).padStart(9)} ${lottoMoney(shelfDiff).padStart(7)}` + (flags.length ? "  " + flags.join(", ") : "")
      );
      prev = e;
    }
  }
  console.log(`\n${daysChecked} days checked across ${names.length} stores — ${problems} problem day(s).`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
