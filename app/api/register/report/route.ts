import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/require";
import { salesReport } from "@/lib/register/report";
import { rangeProblem, safeZone } from "@/lib/register/reportShape";

/* The register's sales report, for a range of days.
 *
 * Everything under /api/register/ is reachable by a clerk, so this asks for
 * the owner itself: what every cashier rang, voided and gave away is the
 * owner's to read, not the cashiers'. A clerk's own shift is on the shift
 * report, and that is all of it a clerk is shown. */
export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;
  const params = new URL(request.url).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const why = rangeProblem(from, to);
  if (why) return NextResponse.json({ error: why }, { status: 400 });
  return NextResponse.json({ report: await salesReport(session.storeId, from as string, to as string, safeZone(params.get("tz"))) });
}
