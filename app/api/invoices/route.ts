import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { isRouteDate } from "@/lib/hashRoute";
import { recordId } from "@/lib/recordId";
import { refusal } from "@/lib/modules/refusal";
import { recordInvoice, removeInvoice } from "@/lib/invoices/server";
import type { ReceivedLine } from "@/lib/invoices/receiving";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const p = new URL(request.url).searchParams;

  /* Which days have an invoice, for the strip of days to shade. A count a
     day, asked of the database: a year of invoices is a few hundred rows
     here and thousands if the invoices themselves were fetched to count. */
  if (p.get("days")) {
    const days = await prisma.vendorInvoice.groupBy({
      by: ["invoiceDate"],
      where: { storeId: session.storeId },
      _count: { _all: true },
      orderBy: { invoiceDate: "desc" },
      take: 400,
    });
    return NextResponse.json({ rows: days.map((d) => ({ id: d.invoiceDate, date: d.invoiceDate, count: d._count._all })) });
  }

  /* One day's invoices, all of them. The list without a day is the latest
     sixty, which is the right first screen and the wrong place to look for
     the delivery of the third of last month. */
  const date = p.get("date") ?? "";
  const oneDay = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const rows = await prisma.vendorInvoice.findMany({
    where: oneDay ? { storeId: session.storeId, invoiceDate: date } : { storeId: session.storeId },
    include: { vendor: true, lines: true },
    orderBy: oneDay ? { createdAt: "asc" } : { invoiceDate: "desc" },
    take: oneDay ? 300 : 60,
  });
  return NextResponse.json({ rows });
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The lines as typed, or what is wrong with them. A figure out of range is
    refused rather than clamped: a clamped invoice is a wrong invoice. */
function cleanLines(raw: unknown): ReceivedLine[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "There are no lines on this invoice.";
  if (raw.length > 1000) return "That is more lines than one invoice can hold. Split it by page.";
  const out: ReceivedLine[] = [];
  for (const [i, l] of (raw as Record<string, unknown>[]).entries()) {
    const line: ReceivedLine = {
      upc: text(l?.upc, 20).replace(/\s/g, ""),
      description: text(l?.description, 200),
      departmentId: text(l?.departmentId, 60) || null,
      cases: Number(l?.cases),
      unitsPerCase: Number(l?.unitsPerCase),
      caseCost: Number(l?.caseCost),
      charge: l?.charge === true,
      notForSale: l?.charge !== true && l?.notForSale === true,
    };
    const what = line.description || `line ${i + 1}`;
    if (!(Math.abs(line.cases) <= 100_000) || !(Math.abs(line.caseCost) <= 1_000_000)) return `Check the quantity and cost of ${what}.`;
    if (!line.charge && !(line.unitsPerCase > 0 && line.unitsPerCase <= 10_000)) return `How many units are in a case of ${what}?`;
    out.push(line);
  }
  return out;
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const no = (error: string) => NextResponse.json({ error }, { status: 400 });

  const id = recordId(body?.id);
  if (!id) return no("id is required");
  const vendor = text(body?.vendor, 120);
  const invoiceNo = text(body?.invoiceNo, 60);
  if (!vendor) return no("Who is the invoice from?");
  if (!invoiceNo) return no("The invoice number is what stops it being recorded twice. Type it in.");
  const invoiceDate = text(body?.invoiceDate, 10);
  const receivedOn = text(body?.receivedOn, 10);
  const dueDate = text(body?.dueDate, 10) || null;
  if (!isRouteDate(invoiceDate) || !isRouteDate(receivedOn) || (dueDate && !isRouteDate(dueDate))) return no("Check the dates.");
  if (isTooFarAhead(receivedOn)) return no(`${receivedOn} hasn't happened yet — pick the day it came in.`);
  const lines = cleanLines(body?.lines);
  if (typeof lines === "string") return no(lines);

  /* The same invoice sent twice because the first answer never arrived is
     one invoice. */
  const held = await prisma.vendorInvoice.findUnique({ where: { id }, select: { storeId: true, total: true } });
  if (held) {
    if (held.storeId !== session.storeId) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true, id, total: held.total, moved: 0, added: 0, repeat: true });
  }
  try {
    const done = await recordInvoice(session.storeId, { id, vendor, invoiceNo, invoiceDate, dueDate, receivedOn, lines });
    if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
    return NextResponse.json(done);
  } catch (e) {
    const refused = refusal(e);
    if (!refused) throw e;
    return NextResponse.json({ error: refused.error }, { status: refused.status });
  }
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  if (!(await removeInvoice(session.storeId, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
