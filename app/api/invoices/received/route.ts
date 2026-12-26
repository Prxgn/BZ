import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { receivedDates } from "@/lib/invoices/server";
import { receivedItems } from "@/lib/invoices/receiving";

/** Every item that has come in on an invoice, how many, and when. In single
    units, which is what a shelf is counted in. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const lines = await prisma.vendorInvoiceLine.findMany({
    where: { quantity: { gt: 0 }, invoice: { storeId: session.storeId } },
    select: {
      itemId: true, upc: true, description: true, quantity: true, unitCost: true, invoiceId: true,
      invoice: { select: { invoiceNo: true, invoiceDate: true, vendor: { select: { name: true } } } },
      item: { select: { description: true, packSize: true, department: { select: { name: true } } } },
    },
    orderBy: { invoice: { invoiceDate: "desc" } },
    take: 10_000,
  });
  const dates = await receivedDates(session.storeId, lines.map((l) => l.invoiceId));
  const rows = receivedItems(
    lines.map((l) => ({
      itemId: l.itemId, upc: l.upc, description: l.item?.description || l.description, quantity: l.quantity, unitCost: l.unitCost,
      date: dates.get(l.invoiceId) ?? l.invoice.invoiceDate, vendor: l.invoice.vendor?.name ?? "", invoiceNo: l.invoice.invoiceNo,
      department: l.item?.department?.name ?? "", packSize: l.item?.packSize ?? 1,
    }))
  );
  return NextResponse.json({ rows });
}
