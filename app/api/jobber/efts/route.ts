import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { recordId } from "@/lib/recordId";
import { ownedElsewhere, refusal } from "@/lib/modules/refusal";

interface LineIn { description?: string; amount?: number }

function cleanLines(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l: LineIn) => ({
      description: String(l?.description ?? "").trim(),
      amount: Number(l?.amount) || 0,
    }))
    .filter((l) => l.description || l.amount);
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const rows = await prisma.jobberEft.findMany({
    where: { storeId: session.storeId },
    include: { jobber: true, lines: true },
    orderBy: { draftDate: "desc" },
    take: 60,
  });
  return NextResponse.json({ rows });
}

const include = { jobber: true, lines: true } as const;

async function save(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const draftDate = typeof body?.draftDate === "string" ? body.draftDate : "";

  /* A form that saves itself names the draft before sending it, so the same
     one arriving twice is a correction and not a second withdrawal. */
  const changing = request.method === "PATCH";
  const id = changing ? (typeof body?.id === "string" ? body.id : null) : recordId(body?.id);
  if (changing && !id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const existing = id ? await prisma.jobberEft.findUnique({ where: { id }, select: { storeId: true } }) : null;
  if (existing ? existing.storeId !== session.storeId : changing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Ticking one off says nothing but that, and must not empty the rest.
  if (changing && id && !draftDate) {
    const row = await prisma.jobberEft.update({ where: { id }, data: { reconciled: Boolean(body?.reconciled) }, include });
    return NextResponse.json({ row });
  }
  if (!draftDate) return NextResponse.json({ error: "draftDate is required" }, { status: 400 });

  const jobberId = typeof body?.jobberId === "string" && body.jobberId ? body.jobberId : null;
  if (jobberId && !(await prisma.jobber.findFirst({ where: { id: jobberId, storeId: session.storeId }, select: { id: true } }))) {
    return NextResponse.json({ error: ownedElsewhere.error }, { status: ownedElsewhere.status });
  }

  const data = {
    jobberId,
    draftDate,
    refNumber: String(body?.refNumber ?? "").trim(),
    amount: Number(body?.amount) || 0,
    creditsApplied: Number(body?.creditsApplied) || 0,
    ...(typeof body?.notes === "string" ? { notes: body.notes.trim() } : {}),
    lines: { create: cleanLines(body?.lines) },
  };

  try {
    if (existing && id) {
      const [, row] = await prisma.$transaction([
        prisma.jobberEftLine.deleteMany({ where: { eftId: id } }),
        prisma.jobberEft.update({ where: { id }, data, include }),
      ]);
      return NextResponse.json({ row });
    }
    const row = await prisma.jobberEft.create({ data: { ...(id ? { id } : {}), storeId: session.storeId, ...data }, include });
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
  const existing = await prisma.jobberEft.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.jobberEft.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
