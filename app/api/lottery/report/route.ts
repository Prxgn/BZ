import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { serializeReport } from "@/lib/lottery/serialize";

const NUMERIC_FIELDS = ["grossSales", "cancels", "debits", "paysOnline", "couponCash", "discounts", "paysInstant"] as const;
const NULLABLE_NUMERIC_FIELDS = ["beginOverride", "receivedReported", "activatedReported", "fullReturnReported", "partialReturnReported"] as const;

// Upserts a single day's DailyReport row. `patch` may set any subset of the
// report fields, and/or `dayStarted: true` to gate the day open — mirrors
// getReport()/startDay() from ticketledger_1.html, now persisted server-side
// instead of localStorage.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : null;
  if (!date) return NextResponse.json({ error: "date is required" }, { status: 400 });
  if (isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  const patch = body?.patch && typeof body.patch === "object" ? body.patch : {};
  const data: Record<string, number | boolean> = {};

  for (const key of NUMERIC_FIELDS) {
    if (key in patch) data[key] = Number(patch[key]) || 0;
  }
  for (const key of NULLABLE_NUMERIC_FIELDS) {
    if (key in patch) {
      data[key] = patch[key] === null || patch[key] === "" ? (null as unknown as number) : Number(patch[key]);
    }
  }
  if (body?.dayStarted === true) data.dayStarted = true;

  const report = await prisma.dailyReport.upsert({
    where: { storeId_date: { storeId: session.storeId, date } },
    create: { storeId: session.storeId, date, ...data },
    update: data,
  });

  return NextResponse.json(serializeReport(report));
}
