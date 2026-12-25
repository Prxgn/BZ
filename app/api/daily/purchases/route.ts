import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { ownedElsewhere, refusal } from "@/lib/modules/refusal";
import { settlementProblem } from "@/lib/modules/settlement";

// Purchases carry per-department cost/retail lines, so they don't fit the
// generic CRUD factory — the lines have to be replaced atomically with the
// parent or a half-edited invoice ends up in the ledger.

interface LineInput {
  departmentId?: string | null;
  cost?: number;
  retail?: number;
}

function cleanLines(raw: unknown): { departmentId: string | null; cost: number; retail: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l: LineInput) => ({
      departmentId: typeof l?.departmentId === "string" && l.departmentId ? l.departmentId : null,
      cost: Number(l?.cost) || 0,
      retail: Number(l?.retail) || 0,
    }))
    .filter((l) => l.departmentId || l.cost || l.retail);
}

const MAX_AMOUNT = 10_000_000;

/** How the invoice was settled. Bounded the same way every money field in
    the app is — a scanner typing into whatever box has focus once put a
    barcode into a store's opening figure. */
function payments(b: Record<string, unknown> | null) {
  const n = (k: string) => {
    const v = Number(b?.[k]) || 0;
    return Math.min(Math.max(v, 0), MAX_AMOUNT);
  };
  return {
    paidCash: n("paidCash"),
    paidCard: n("paidCard"),
    paidCheck: n("paidCheck"),
    paidEft: n("paidEft"),
    checkNo: String(b?.checkNo ?? "").slice(0, 40),
    eftDate: typeof b?.eftDate === "string" && b.eftDate ? b.eftDate : null,
    dueDate: typeof b?.dueDate === "string" && b.dueDate ? b.dueDate : null,
  };
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const date = new URL(request.url).searchParams.get("date");
  const rows = await prisma.purchase.findMany({
    where: { storeId: session.storeId, ...(date ? { date } : {}) },
    include: { vendor: true, lines: { include: { department: true } } },
    orderBy: { date: "desc" },
  });
  return NextResponse.json({ rows });
}

const include = { vendor: true, lines: { include: { department: true } } } as const;

/** Everything a purchase says about itself, bar its date and its lines.
    What the form does not carry is left as it stands: a note written
    somewhere else must not vanish because a cost was corrected here. */
function header(b: Record<string, unknown> | null) {
  return {
    vendorId: typeof b?.vendorId === "string" && b.vendorId ? b.vendorId : null,
    invoiceNo: String(b?.invoiceNo ?? "").trim(),
    ...(typeof b?.paidBy === "string" ? { paidBy: b.paidBy } : {}),
    ...(typeof b?.notes === "string" ? { notes: b.notes.trim() } : {}),
    ...payments(b),
  };
}

/** The vendor and every department named have to be this store's own. */
async function picksAreOurs(vendorId: string | null, lines: { departmentId: string | null }[], storeId: string) {
  if (vendorId && !(await prisma.vendor.findFirst({ where: { id: vendorId, storeId }, select: { id: true } }))) return false;
  const ids = [...new Set(lines.flatMap((l) => (l.departmentId ? [l.departmentId] : [])))];
  if (ids.length === 0) return true;
  return (await prisma.department.count({ where: { id: { in: ids }, storeId } })) === ids.length;
}

async function save(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const date = typeof body?.date === "string" ? body.date : "";
  if (date && isTooFarAhead(date)) {
    return NextResponse.json({ error: `${date} hasn't happened yet — pick a date up to today.` }, { status: 400 });
  }

  /* A form that saves itself names the purchase before sending it, so the
     same one arriving twice is a correction and not a second invoice. */
  const changing = request.method === "PATCH";
  const id = changing ? (typeof body?.id === "string" ? body.id : null) : recordId(body?.id);
  if (changing && !id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = id ? await prisma.purchase.findUnique({ where: { id }, select: { storeId: true } }) : null;
  if (existing ? existing.storeId !== session.storeId : changing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!existing && !date) return NextResponse.json({ error: "date is required" }, { status: 400 });

  const lines = cleanLines(body?.lines);
  const head = header(body);
  const unsettled = settlementProblem(head);
  if (unsettled) return NextResponse.json({ error: unsettled }, { status: 400 });
  if (!(await picksAreOurs(head.vendorId, lines, session.storeId))) {
    return NextResponse.json({ error: ownedElsewhere.error }, { status: ownedElsewhere.status });
  }

  try {
    if (existing && id) {
      const [, row] = await prisma.$transaction([
        prisma.purchaseLine.deleteMany({ where: { purchaseId: id } }),
        prisma.purchase.update({
          where: { id },
          data: { ...(date ? { date } : {}), ...head, lines: { create: lines } },
          include,
        }),
      ]);
      return NextResponse.json({ row });
    }
    const row = await prisma.purchase.create({
      data: { ...(id ? { id } : {}), storeId: session.storeId, date, ...head, lines: { create: lines } },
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

  const existing = await prisma.purchase.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.purchase.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
