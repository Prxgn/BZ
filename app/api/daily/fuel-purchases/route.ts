import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { refusal } from "@/lib/modules/refusal";
import { deliveryTotals, FUEL_GRADES, type DeliveryLine } from "@/lib/modules/fuel";
import { JOBBER_PICK, cleanVendorName, vendorNamed } from "@/lib/modules/vendors";

// A fuel delivery, grade by grade.
//
// Not the CRUD factory: a delivery is a header with a line per grade and a
// payment against it, and the factory handles flat rows. The header totals
// are recomputed from the lines on every write rather than accepted from the
// client, so the roll-up every existing report reads can never disagree with
// the lines underneath it.

const MAX_GALLONS = 100_000;
const MAX_AMOUNT = 10_000_000;
const GRADES = new Set(FUEL_GRADES.map(([g]) => g as string));

const include = { lines: true, vendor: { select: { id: true, name: true } } } as const;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Only the grades that actually came off the truck. A row of zeroes is not
    a line on a bill of lading, and keeping them would put empty grades into
    every total and chart downstream. */
function cleanLines(raw: unknown): { lines: DeliveryLine[]; error?: string } {
  if (!Array.isArray(raw)) return { lines: [] };
  const lines: DeliveryLine[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const grade = String(r?.grade ?? "");
    if (!GRADES.has(grade)) return { lines: [], error: `${grade || "(blank)"} is not a fuel grade.` };
    const l: DeliveryLine = {
      grade,
      grossGallons: num(r.grossGallons),
      netGallons: num(r.netGallons),
      amount: num(r.amount),
      taxFreight: num(r.taxFreight),
    };
    if (l.grossGallons === 0 && l.netGallons === 0 && l.amount === 0 && l.taxFreight === 0) continue;
    if (l.grossGallons < 0 || l.netGallons < 0 || l.amount < 0 || l.taxFreight < 0) {
      return { lines: [], error: "A delivery can't be a negative quantity." };
    }
    if (l.grossGallons > MAX_GALLONS || l.netGallons > MAX_GALLONS) {
      return { lines: [], error: `A tanker doesn't hold ${MAX_GALLONS.toLocaleString()} gallons — check that figure.` };
    }
    if (l.amount > MAX_AMOUNT || l.taxFreight > MAX_AMOUNT) {
      return { lines: [], error: "That figure is too large to be real." };
    }
    lines.push(l);
  }
  return { lines };
}

/** Header totals, always derived. Taxes and freight arrive on the bill as one
    figure per grade, so they roll into `taxes` and `freight` stays zero —
    splitting a number nobody gave us would be inventing one. */
function header(lines: DeliveryLine[]) {
  const t = deliveryTotals(lines);
  return { grossGallons: t.grossGallons, netGallons: t.netGallons, amount: t.amount, taxes: t.taxFreight, freight: 0 };
}

async function body(request: Request) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return b ?? {};
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  const rows = await prisma.fuelPurchase.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    include,
    orderBy: [{ date: "desc" }, { createdAt: "asc" }],
    take: date ? undefined : 120,
  });
  return NextResponse.json({ rows });
}

async function save(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const b = await body(request);
  const date = typeof b.date === "string" ? b.date : "";
  if (date && isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  /* A form that saves itself names the delivery before sending it, so the
     same one arriving twice is a correction and not a second tanker. */
  const changing = request.method === "PATCH";
  const id = changing ? (typeof b.id === "string" ? b.id : null) : recordId(b.id);
  if (changing && !id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  // Scoped to this store, so an id from somewhere else finds nothing.
  const existing = id
    ? await prisma.fuelPurchase.findFirst({ where: { id, storeId: session.storeId }, select: { id: true } })
    : null;
  if (!existing && changing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!existing && !date) return NextResponse.json({ error: "date is required" }, { status: 400 });

  const { lines, error } = cleanLines(b.lines);
  if (error) return NextResponse.json({ error }, { status: 400 });

  const vendorId = await resolveVendor(b.vendorId, session.storeId);
  if (vendorId === false) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data = {
    invoiceNo: String(b.invoiceNo ?? "").slice(0, 60),
    deliveredAt: String(b.deliveredAt ?? "").slice(0, 20),
    vendorId,
    // Left alone when the form does not carry it. It has no box for notes,
    // and every edit used to wipe whatever was there.
    ...(typeof b.notes === "string" ? { notes: b.notes.slice(0, 2000) } : {}),
    paymentMethod: String(b.paymentMethod ?? "").slice(0, 20),
    paymentDate: typeof b.paymentDate === "string" && b.paymentDate ? b.paymentDate : null,
    paymentAmount: Math.min(num(b.paymentAmount), MAX_AMOUNT),
    ...header(lines),
    lines: { create: lines },
  };

  try {
    if (existing && id) {
      // The lines are replaced wholesale. A delivery is edited by re-reading
      // the bill of lading, not by patching one grade of it, and matching
      // rows up would be guesswork the moment a grade is added or dropped.
      const [, row] = await prisma.$transaction([
        prisma.fuelPurchaseLine.deleteMany({ where: { purchaseId: id } }),
        prisma.fuelPurchase.update({ where: { id }, data: { ...(date ? { date } : {}), ...data }, include }),
      ]);
      return NextResponse.json({ row });
    }
    const row = await prisma.fuelPurchase.create({
      data: { ...(id ? { id } : {}), storeId: session.storeId, date, ...data },
      include,
    });
    return NextResponse.json({ row });
  } catch (e) {
    const no = refusal(e);
    if (!no) throw e;
    return NextResponse.json({ error: no.error }, { status: no.status });
  }
}

export async function POST(request: Request) {
  return save(request);
}

export async function PATCH(request: Request) {
  return save(request);
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = await prisma.fuelPurchase.findFirst({ where: { id, storeId: session.storeId }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // The lines go with it, by the cascade on the relation.
  await prisma.fuelPurchase.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

/** `false` means "named something this store doesn't own" — not the same as
    "didn't name one", which is allowed.

    A jobber can be named instead of a vendor (`jobber:<id>`). The delivery
    is still filed against a vendor, because that is the column it has: the
    one with the jobber's name, made here the first time it is needed. Found
    by name on every later save, so a form that saves itself ten times makes
    one vendor and not ten. */
async function resolveVendor(raw: unknown, storeId: string): Promise<string | null | false> {
  if (typeof raw !== "string" || !raw) return null;
  if (raw.startsWith(JOBBER_PICK)) {
    const jobber = await prisma.jobber.findFirst({
      where: { id: raw.slice(JOBBER_PICK.length), storeId },
      select: { name: true, accountNo: true },
    });
    if (!jobber) return false;
    const name = cleanVendorName(jobber.name);
    // A jobber nobody named is nobody to file a delivery against.
    if (!name) return null;
    const vendors = await prisma.vendor.findMany({ where: { storeId }, select: { id: true, name: true } });
    const known = vendorNamed(vendors, name);
    if (known) return known.id;
    const made = await prisma.vendor.create({ data: { storeId, name, accountNo: jobber.accountNo }, select: { id: true } });
    return made.id;
  }
  const v = await prisma.vendor.findFirst({ where: { id: raw, storeId }, select: { id: true } });
  return v ? v.id : false;
}
