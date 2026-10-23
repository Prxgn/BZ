import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { serializeReport } from "@/lib/lottery/serialize";
import { reportAmountProblem } from "@/lib/lottery/logic";

const NUMERIC_FIELDS = ["grossSales", "cancels", "debits", "paysOnline", "couponCash", "discounts", "paysInstant"] as const;
const NULLABLE_NUMERIC_FIELDS = ["beginOverride", "receivedReported", "activatedReported", "fullReturnReported", "partialReturnReported"] as const;

// What each field is called on screen. A refusal that says "paysOnline can't
// be negative" reads like a bug report; the person holding the paper report
// is looking at a row labelled "Pays / Cashes".
const FIELD_LABELS: Record<string, string> = {
  grossSales: "Gross Sales",
  cancels: "Cancels",
  debits: "Debits",
  paysOnline: "Pays / Cashes",
  paysInstant: "Pays / Cashes (instant)",
  couponCash: "Coupon Cash",
  discounts: "Discounts",
  beginOverride: "Begin",
  receivedReported: "Received",
  activatedReported: "Activated",
  fullReturnReported: "Full Return",
  partialReturnReported: "Partial Return",
};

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

  // Bounded here as well as in the panel. The panel is where a person sees
  // the message, but the panel is also what a barcode scanner types into, and
  // a figure the screen refuses must not be storable by any other route —
  // a stray scan into the Begin box once wrote a Begin of 458 trillion, and
  // Begin carries forward, so it poisoned every day after it too.
  for (const key of NUMERIC_FIELDS) {
    if (key in patch) {
      const n = Number(patch[key]) || 0;
      const bad = reportAmountProblem(n, FIELD_LABELS[key] ?? key);
      if (bad) return NextResponse.json({ error: bad }, { status: 400 });
      data[key] = n;
    }
  }
  for (const key of NULLABLE_NUMERIC_FIELDS) {
    if (key in patch) {
      const blank = patch[key] === null || patch[key] === "";
      if (blank) {
        data[key] = null as unknown as number;
        continue;
      }
      const n = Number(patch[key]);
      const bad = reportAmountProblem(n, FIELD_LABELS[key] ?? key);
      if (bad) return NextResponse.json({ error: bad }, { status: 400 });
      data[key] = n;
    }
  }
  if (body?.dayStarted === true) data.dayStarted = true;
  // Closing records that somebody went through the day. It locks nothing,
  // and it can be undone — a day closed by mistake has to be re-openable.
  if (body?.closed === true) {
    data.closedAt = new Date() as unknown as number;
    data.dayStarted = true;
  }
  if (body?.closed === false) data.closedAt = null as unknown as number;

  const report = await prisma.dailyReport.upsert({
    where: { storeId_date: { storeId: session.storeId, date } },
    create: { storeId: session.storeId, date, ...data },
    update: data,
  });

  return NextResponse.json(serializeReport(report));
}
