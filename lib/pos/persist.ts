import { prisma } from "@/lib/prisma";
import type { NormalizedDayReport } from "./types";

// One day, one row. Re-sending the same business date replaces it — registers
// commonly re-transmit a day after a late correction, and the second copy is
// the authoritative one.
export async function upsertPosDay(
  storeId: string,
  report: NormalizedDayReport,
  meta: { sourceAdapter: string; confidence: number; rawPayload?: string }
) {
  const existing = await prisma.posDay.findUnique({
    where: { storeId_businessDate: { storeId, businessDate: report.businessDate } },
    select: { id: true },
  });

  if (existing) {
    await prisma.$transaction([
      prisma.posDepartment.deleteMany({ where: { posDayId: existing.id } }),
      prisma.posFuel.deleteMany({ where: { posDayId: existing.id } }),
      prisma.posTender.deleteMany({ where: { posDayId: existing.id } }),
    ]);
  }

  return prisma.posDay.upsert({
    where: { storeId_businessDate: { storeId, businessDate: report.businessDate } },
    create: {
      storeId,
      businessDate: report.businessDate,
      grossSales: report.grossSales,
      netSales: report.netSales,
      taxTotal: report.taxTotal,
      customerCount: report.customerCount,
      lotteryOnline: report.lotteryOnlineSales,
      lotteryInstant: report.lotteryInstantSales,
      lotteryPaidOut: report.lotteryPaidOut,
      sourceAdapter: meta.sourceAdapter,
      confidence: meta.confidence,
      rawPayload: meta.rawPayload?.slice(0, 100_000),
      departments: { create: report.departments },
      fuel: { create: report.fuel },
      tenders: { create: report.tenders },
    },
    update: {
      grossSales: report.grossSales,
      netSales: report.netSales,
      taxTotal: report.taxTotal,
      customerCount: report.customerCount,
      lotteryOnline: report.lotteryOnlineSales,
      lotteryInstant: report.lotteryInstantSales,
      lotteryPaidOut: report.lotteryPaidOut,
      sourceAdapter: meta.sourceAdapter,
      confidence: meta.confidence,
      rawPayload: meta.rawPayload?.slice(0, 100_000),
      departments: { create: report.departments },
      fuel: { create: report.fuel },
      tenders: { create: report.tenders },
    },
    include: { departments: true, fuel: true, tenders: true },
  });
}

export type PosDayRow = Awaited<ReturnType<typeof upsertPosDay>>;

export function serializePosDay(d: PosDayRow) {
  return {
    id: d.id,
    businessDate: d.businessDate,
    grossSales: d.grossSales,
    netSales: d.netSales,
    taxTotal: d.taxTotal,
    customerCount: d.customerCount,
    lotteryOnline: d.lotteryOnline,
    lotteryInstant: d.lotteryInstant,
    lotteryPaidOut: d.lotteryPaidOut,
    sourceAdapter: d.sourceAdapter,
    confidence: d.confidence,
    importedAt: d.importedAt.toISOString(),
    departments: d.departments.map((x) => ({ code: x.code, name: x.name, amount: x.amount, count: x.count })),
    fuel: d.fuel.map((x) => ({ grade: x.grade, gallons: x.gallons, amount: x.amount, pricePerGallon: x.pricePerGallon })),
    tenders: d.tenders.map((x) => ({ type: x.type, amount: x.amount, count: x.count })),
  };
}

export type SerializedPosDay = ReturnType<typeof serializePosDay>;
