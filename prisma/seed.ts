// Seeds one store, one owner login, and the same 14-day demo book/reading
// history ticketledger_1.html shipped as SEED_DATA — lets Phase 1 be
// verified against the original file's numbers for the same inputs.
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { hashPassword } from "../lib/auth/password";

const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const SEED_BOOKS: Record<
  string,
  {
    gameName: string;
    price: number;
    ticketCount: number;
    totalValue: number;
    status: "SAFE" | "COUNTER" | "SOLD" | "RETURNED";
    dateReceived: string;
    dateActivated: string | null;
    dateSoldOut: string | null;
    dateReturned: string | null;
    returnValue?: number;
    returnType?: "FULL" | "PARTIAL";
  }
> = {
  "DR-4471001": { gameName: "Diamond Riches", price: 50, ticketCount: 30, totalValue: 1500, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: null, dateReturned: null },
  "DR-4471002": { gameName: "Diamond Riches", price: 50, ticketCount: 30, totalValue: 1500, status: "SAFE", dateReceived: "2026-07-24", dateActivated: null, dateSoldOut: null, dateReturned: null },
  "CK-3392001": { gameName: "Cash King", price: 30, ticketCount: 30, totalValue: 900, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: null, dateReturned: null },
  "CK-3392002": { gameName: "Cash King", price: 30, ticketCount: 30, totalValue: 900, status: "RETURNED", dateReceived: "2026-07-24", dateActivated: null, dateSoldOut: null, dateReturned: "2026-07-27", returnValue: 900, returnType: "FULL" },
  "MM-2210001": { gameName: "Monopoly Millions", price: 20, ticketCount: 30, totalValue: 600, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: null, dateReturned: null },
  "MM-2210002": { gameName: "Monopoly Millions", price: 20, ticketCount: 30, totalValue: 600, status: "SOLD", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: "2026-08-02", dateReturned: null },
  "TP-1055001": { gameName: "Triple Play", price: 10, ticketCount: 60, totalValue: 600, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-25", dateSoldOut: null, dateReturned: null },
  "TP-1055002": { gameName: "Triple Play", price: 10, ticketCount: 60, totalValue: 600, status: "RETURNED", dateReceived: "2026-07-24", dateActivated: "2026-07-25", dateSoldOut: null, dateReturned: "2026-07-30", returnValue: 510, returnType: "PARTIAL" },
  "BB-0567001": { gameName: "Bonus Blowout", price: 5, ticketCount: 60, totalValue: 300, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: null, dateReturned: null },
  "BB-0567002": { gameName: "Bonus Blowout", price: 5, ticketCount: 60, totalValue: 300, status: "SAFE", dateReceived: "2026-07-24", dateActivated: null, dateSoldOut: null, dateReturned: null },
  "L7-0289001": { gameName: "Lucky 7s", price: 2, ticketCount: 150, totalValue: 300, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-26", dateSoldOut: null, dateReturned: null },
  "F1-0104001": { gameName: "Fast $50s", price: 1, ticketCount: 300, totalValue: 300, status: "COUNTER", dateReceived: "2026-07-24", dateActivated: "2026-07-24", dateSoldOut: null, dateReturned: null },
  "CK-3392003": { gameName: "Cash King", price: 30, ticketCount: 30, totalValue: 900, status: "SAFE", dateReceived: "2026-07-31", dateActivated: null, dateSoldOut: null, dateReturned: null },
  "MM-2210003": { gameName: "Monopoly Millions", price: 20, ticketCount: 30, totalValue: 600, status: "SAFE", dateReceived: "2026-07-31", dateActivated: null, dateSoldOut: null, dateReturned: null },
};

const SEED_READINGS: Record<string, Record<string, number>> = {
  "DR-4471001": { "2026-07-24": 3, "2026-07-25": 5, "2026-07-26": 8, "2026-07-27": 8, "2026-07-28": 11, "2026-07-29": 13, "2026-07-30": 15, "2026-07-31": 18, "2026-08-01": 20, "2026-08-02": 21, "2026-08-03": 24, "2026-08-04": 24, "2026-08-05": 24, "2026-08-06": 25 },
  "CK-3392001": { "2026-07-24": 0, "2026-07-25": 3, "2026-07-26": 4, "2026-07-27": 4, "2026-07-28": 7, "2026-07-29": 11, "2026-07-30": 14, "2026-07-31": 17, "2026-08-01": 17, "2026-08-02": 18, "2026-08-03": 22, "2026-08-04": 22, "2026-08-05": 26, "2026-08-06": 27 },
  "MM-2210001": { "2026-07-24": 4, "2026-07-25": 5, "2026-07-26": 7, "2026-07-27": 8, "2026-07-28": 10, "2026-07-29": 12, "2026-07-30": 12, "2026-07-31": 13, "2026-08-01": 15, "2026-08-02": 15, "2026-08-03": 15, "2026-08-04": 17, "2026-08-05": 21, "2026-08-06": 26 },
  "MM-2210002": { "2026-07-24": 3, "2026-07-25": 4, "2026-07-26": 9, "2026-07-27": 9, "2026-07-28": 12, "2026-07-29": 15, "2026-07-30": 16, "2026-07-31": 18, "2026-08-01": 26, "2026-08-02": 30 },
  "BB-0567001": { "2026-07-24": 6, "2026-07-25": 10, "2026-07-26": 11, "2026-07-27": 15, "2026-07-28": 17, "2026-07-29": 21, "2026-07-30": 21, "2026-07-31": 27, "2026-08-01": 28, "2026-08-02": 33, "2026-08-03": 38, "2026-08-04": 40, "2026-08-05": 42, "2026-08-06": 48 },
  "F1-0104001": { "2026-07-24": 2, "2026-07-25": 21, "2026-07-26": 44, "2026-07-27": 64, "2026-07-28": 78, "2026-07-29": 93, "2026-07-30": 111, "2026-07-31": 111, "2026-08-01": 115, "2026-08-02": 127, "2026-08-03": 134, "2026-08-04": 145, "2026-08-05": 170, "2026-08-06": 195 },
  "TP-1055001": { "2026-07-25": 3, "2026-07-26": 6, "2026-07-27": 6, "2026-07-28": 6, "2026-07-29": 8, "2026-07-30": 11, "2026-07-31": 14, "2026-08-01": 14, "2026-08-02": 18, "2026-08-03": 18, "2026-08-04": 21, "2026-08-05": 24, "2026-08-06": 25 },
  "TP-1055002": { "2026-07-25": 2, "2026-07-26": 6, "2026-07-27": 8, "2026-07-28": 8, "2026-07-29": 9 },
  "L7-0289001": { "2026-07-26": 4, "2026-07-27": 10, "2026-07-28": 13, "2026-07-29": 20, "2026-07-30": 25, "2026-07-31": 33, "2026-08-01": 37, "2026-08-02": 47, "2026-08-03": 50, "2026-08-04": 52, "2026-08-05": 62, "2026-08-06": 70 },
};

const SEED_REPORTS: Record<string, { grossSales: number; cancels: number; paysOnline: number; couponCash: number; discounts: number; paysInstant: number; beginOverride: number | null; receivedReported: number | null }> = {
  "2026-08-06": { grossSales: 166, cancels: 0, paysOnline: 1, couponCash: 0, discounts: 0, paysInstant: 176, beginOverride: null, receivedReported: null },
  "2026-07-24": { grossSales: 226, cancels: 0, paysOnline: 16, couponCash: 0, discounts: 0, paysInstant: 136, beginOverride: 15000, receivedReported: 0 },
  "2026-07-25": { grossSales: 249, cancels: 14, paysOnline: 8, couponCash: 0, discounts: 0, paysInstant: 217, beginOverride: null, receivedReported: null },
  "2026-07-26": { grossSales: 253, cancels: 0, paysOnline: 16, couponCash: 0, discounts: 0, paysInstant: 135, beginOverride: null, receivedReported: null },
  "2026-07-27": { grossSales: 176, cancels: 0, paysOnline: 16, couponCash: 0, discounts: 0, paysInstant: 117, beginOverride: null, receivedReported: null },
  "2026-07-28": { grossSales: 214, cancels: 0, paysOnline: 17, couponCash: 0, discounts: 0, paysInstant: 87, beginOverride: null, receivedReported: null },
  "2026-07-29": { grossSales: 156, cancels: 0, paysOnline: 24, couponCash: 0, discounts: 0, paysInstant: 211, beginOverride: null, receivedReported: null },
  "2026-07-30": { grossSales: 193, cancels: 0, paysOnline: 19, couponCash: 0, discounts: 0, paysInstant: 149, beginOverride: null, receivedReported: null },
  "2026-07-31": { grossSales: 260, cancels: 0, paysOnline: 19, couponCash: 0, discounts: 0, paysInstant: 143, beginOverride: null, receivedReported: 2 },
  "2026-08-01": { grossSales: 234, cancels: 0, paysOnline: 19, couponCash: 0, discounts: 0, paysInstant: 124, beginOverride: null, receivedReported: null },
  "2026-08-02": { grossSales: 160, cancels: 0, paysOnline: 21, couponCash: 0, discounts: 0, paysInstant: 218, beginOverride: null, receivedReported: null },
  "2026-08-03": { grossSales: 299, cancels: 0, paysOnline: 6, couponCash: 0, discounts: 0, paysInstant: 93, beginOverride: null, receivedReported: null },
  "2026-08-04": { grossSales: 176, cancels: 0, paysOnline: 9, couponCash: 0, discounts: 0, paysInstant: 131, beginOverride: null, receivedReported: null },
  "2026-08-05": { grossSales: 282, cancels: 0, paysOnline: 25, couponCash: 0, discounts: 0, paysInstant: 135, beginOverride: null, receivedReported: null },
};

const DAY_STARTED_DATES = [
  "2026-07-24", "2026-07-25", "2026-07-26", "2026-07-27", "2026-07-28", "2026-07-29", "2026-07-30",
  "2026-07-31", "2026-08-01", "2026-08-02", "2026-08-03", "2026-08-04", "2026-08-05", "2026-08-06",
];

async function main() {
  const existing = await prisma.store.findFirst();
  if (existing) {
    console.log("A store already exists — skipping seed. Delete dev.db to reseed from scratch.");
    return;
  }

  const store = await prisma.store.create({
    data: { name: "", legalEntity: "", lotteryState: "OTHER", commissionRate: 0.05 },
  });

  const email = "owner@ticketledger.local";
  const password = randomBytes(9).toString("base64url");
  await prisma.user.create({
    data: { email, passwordHash: hashPassword(password), role: "OWNER", storeId: store.id },
  });

  for (const [bookNumber, b] of Object.entries(SEED_BOOKS)) {
    const book = await prisma.book.create({
      data: {
        storeId: store.id,
        bookNumber,
        gameNumber: "",
        packNumber: "",
        gameName: b.gameName,
        price: b.price,
        ticketCount: b.ticketCount,
        totalValue: b.totalValue,
        status: b.status,
        dateReceived: b.dateReceived,
        dateActivated: b.dateActivated,
        dateSoldOut: b.dateSoldOut,
        dateReturned: b.dateReturned,
        returnValue: b.returnValue ?? null,
        returnType: b.returnType ?? null,
      },
    });
    const readings = SEED_READINGS[bookNumber];
    if (readings) {
      for (const [date, endCount] of Object.entries(readings)) {
        await prisma.reading.create({ data: { bookId: book.id, date, endCount } });
      }
    }
  }

  for (const [date, r] of Object.entries(SEED_REPORTS)) {
    await prisma.dailyReport.create({
      data: { storeId: store.id, date, dayStarted: true, ...r },
    });
  }
  for (const date of DAY_STARTED_DATES) {
    if (!SEED_REPORTS[date]) {
      await prisma.dailyReport.create({ data: { storeId: store.id, date, dayStarted: true } });
    }
  }

  console.log("Seeded store:", store.id);
  console.log("Owner login ->", email, "/", password);
  console.log("(Change this password once you're in — there's no reset flow yet.)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
