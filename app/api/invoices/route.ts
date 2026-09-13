import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const rows = await prisma.vendorInvoice.findMany({
    where: { storeId: session.storeId },
    include: { vendor: true, lines: true },
    orderBy: { invoiceDate: "desc" },
    take: 60,
  });
  return NextResponse.json({ rows });
}

export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const existing = await prisma.vendorInvoice.findUnique({ where: { id }, select: { storeId: true } });
  if (!existing || existing.storeId !== session.storeId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.vendorInvoice.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
