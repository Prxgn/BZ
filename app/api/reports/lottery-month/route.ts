import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require";
import { getLotteryData } from "@/lib/lottery/getData";
import { lotteryMonthReport, lotteryMonths } from "@/lib/lottery/logic";

// A month of lottery in the shape the paper report has: what sold, what was
// paid out, and the scratch-off inventory walking from Begin to End one day
// at a time.
//
// Built from lotteryMonthReport rather than its own arithmetic, so the grid
// and the Lottery screen's own monthly report cannot disagree about a day.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const month = new URL(request.url).searchParams.get("month") || "";
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "month must be YYYY-MM" }, { status: 400 });
  }

  const data = await getLotteryData(session.storeId);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const report = lotteryMonthReport(data, month);
  const rate = Number(data.commissionRate) || 0;

  // One rate, two lines. The store earns on both halves of the business and
  // the report asks for them apart, so they are split here rather than
  // leaving somebody to work out which part of one figure was which.
  const lottoCommission = Math.round(report.onlineNet * rate);
  const scratchoffCommission = report.commission - lottoCommission;

  return NextResponse.json({
    month,
    months: lotteryMonths(data),
    label: report.label,
    commissionRate: rate,
    report,
    commission: { lotto: lottoCommission, scratchoff: scratchoffCommission, total: report.commission },
  });
}
