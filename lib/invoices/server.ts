import { prisma } from "@/lib/prisma";
import { newRecordId } from "@/lib/recordId";
import { checkDigitOk, gtin } from "@/lib/pricebook/upc";
import {
  INVOICE_REASON, costEach, costMove, departmentCosts, invoiceTotal, lastPaid, learnedCase, lineCost, unitsIn,
  type Delivery, type KnownItem, type ReceivedLine,
} from "./receiving";

/**
 * Recording a supplier's invoice.
 *
 * One press writes four things, together or not at all: the invoice with its
 * lines (what came in), the purchase under Daily (what it cost, by
 * department), anything new in the price book, and a price change for every
 * cost that moved.
 *
 * The purchase is given the invoice's own id. That is the whole link between
 * them, and it needs no column, so this shipped without a migration.
 */

/** What the store already knows, by barcode as it was asked for. */
export async function knownItems(storeId: string, upcs: string[]): Promise<Record<string, KnownItem>> {
  const wanted = new Set(upcs.map(gtin).filter(Boolean));
  if (wanted.size === 0) return {};
  /* The whole price book, because the same product is stored in several
     renderings and there is no exact string to query for. See
     lib/pricebook/upc.ts. */
  const book = await prisma.item.findMany({
    where: { storeId },
    select: { id: true, upc: true, description: true, departmentId: true, unitCost: true, retailPrice: true, packSize: true },
    orderBy: { id: "asc" },
  });
  const byKey = new Map<string, (typeof book)[number]>();
  for (const i of book) {
    const key = gtin(i.upc);
    // First one wins, so a barcode entered twice cannot shuffle between reads.
    if (wanted.has(key) && !byKey.has(key)) byKey.set(key, i);
  }

  const lines = await prisma.vendorInvoiceLine.findMany({
    where: { itemId: { in: [...byKey.values()].map((i) => i.id) }, quantity: { gt: 0 }, invoice: { storeId } },
    select: { itemId: true, unitCost: true, invoiceId: true, invoice: { select: { invoiceDate: true, vendor: { select: { name: true } } } } },
  });
  const dates = await receivedDates(storeId, lines.map((l) => l.invoiceId));
  const deliveries = new Map<string, Delivery[]>();
  for (const l of lines) {
    const d = { date: dates.get(l.invoiceId) ?? l.invoice.invoiceDate, vendor: l.invoice.vendor?.name ?? "", unitCost: l.unitCost };
    deliveries.set(l.itemId!, [...(deliveries.get(l.itemId!) ?? []), d]);
  }

  const out: Record<string, KnownItem> = {};
  for (const upc of upcs) {
    const i = byKey.get(gtin(upc));
    if (!i) continue;
    const had = (deliveries.get(i.id) ?? []).sort((a, b) => b.date.localeCompare(a.date));
    out[upc] = {
      itemId: i.id, description: i.description, departmentId: i.departmentId, unitCost: i.unitCost, retailPrice: i.retailPrice,
      // 1 is what the column says when nobody has said anything.
      unitsPerCase: i.packSize > 1 || had.length ? i.packSize : null,
      deliveries: had,
    };
  }
  return out;
}

/** The day each invoice's goods came in: its purchase's day, which somebody
    can correct in Daily. An invoice imported before purchases were made with
    it has none, and goes by its own date. */
export async function receivedDates(storeId: string, invoiceIds: string[]): Promise<Map<string, string>> {
  const rows = await prisma.purchase.findMany({ where: { storeId, id: { in: [...new Set(invoiceIds)] } }, select: { id: true, date: true } });
  return new Map(rows.map((p) => [p.id, p.date]));
}

export interface InvoiceToRecord {
  id: string;
  vendor: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string | null;
  receivedOn: string;
  lines: ReceivedLine[];
}

export type Recorded = { ok: true; id: string; total: number; moved: number; added: number } | { ok: false; status: number; error: string };

export async function recordInvoice(storeId: string, inv: InvoiceToRecord): Promise<Recorded> {
  const [vendors, departments, known] = await Promise.all([
    prisma.vendor.findMany({ where: { storeId }, select: { id: true, name: true } }),
    prisma.department.findMany({ where: { storeId }, select: { id: true, margin: true, taxable: true } }),
    knownItems(storeId, inv.lines.filter((l) => !l.charge).map((l) => l.upc)),
  ]);
  const deptById = new Map(departments.map((d) => [d.id, d]));
  if (inv.lines.some((l) => l.departmentId && !deptById.has(l.departmentId))) {
    return { ok: false, status: 404, error: "A department picked here isn't in this store." };
  }

  const vendor = vendors.find((v) => v.name.trim().toLowerCase() === inv.vendor.toLowerCase());
  if (vendor) {
    /* Both places, because the same delivery may already have been keyed by
       hand under Daily, and recording it twice bills the store twice. */
    const same = { storeId, vendorId: vendor.id, invoiceNo: inv.invoiceNo };
    const [invoice, purchase] = await Promise.all([
      prisma.vendorInvoice.findFirst({ where: same, select: { invoiceDate: true } }),
      prisma.purchase.findFirst({ where: same, select: { date: true } }),
    ]);
    if (invoice) return { ok: false, status: 409, error: `${inv.vendor} invoice ${inv.invoiceNo} is already recorded.` };
    if (purchase) {
      return { ok: false, status: 409, error: `${inv.vendor} invoice ${inv.invoiceNo} is already under Daily, Purchases, on ${purchase.date}. Delete it there first if you want the scanned one.` };
    }
  }
  const vendorId = vendor?.id ?? newRecordId();

  /* One entry a product, however many lines it is on. A second line of the
     same thing is usually a different deal, and the last one is the cost
     that stands. */
  const products = new Map<string, { itemId: string; line: ReceivedLine; upc: string }>();
  const lines = inv.lines.map((l) => {
    const key = l.charge ? "" : gtin(l.upc);
    const seen = products.get(key);
    const itemId = !key ? null : known[l.upc]?.itemId ?? seen?.itemId ?? (checkDigitOk(l.upc) ? newRecordId() : null);
    if (itemId) products.set(key, { itemId, line: l, upc: seen?.upc ?? l.upc });
    return { l, itemId, key };
  });

  const created = [];
  const changes = [];
  const updates = [];
  const movedItems = new Set<string>();
  for (const { itemId, line, upc } of products.values()) {
    const k = known[line.upc];
    const each = costEach(line);
    const note = { storeId, itemId, reason: `${INVOICE_REASON}:${inv.id}`, effectiveOn: inv.receivedOn, newCost: each };
    if (!k) {
      /* In the book with no price. The register asks for one rather than
         ringing it free, and Price updates asks the owner. A price made up
         here would be charged to somebody. */
      created.push({
        id: itemId, storeId, upc, description: line.description, departmentId: line.departmentId, unitCost: each, retailPrice: 0,
        packSize: Math.max(1, Math.round(line.unitsPerCase)), taxable: line.departmentId ? deptById.get(line.departmentId)!.taxable : true,
      });
      changes.push({ ...note, oldPrice: null, newPrice: 0, oldCost: null });
      continue;
    }
    // A later delivery is already in, so its cost is today's, not this one's.
    const late = k.deliveries.some((d) => d.date > inv.receivedOn);
    const move = costMove(line, k, inv.receivedOn);
    if (move) {
      movedItems.add(itemId);
      changes.push({ ...note, oldPrice: k.retailPrice, newPrice: k.retailPrice, oldCost: lastPaid(k, inv.receivedOn)!.unitCost });
    }
    const size = learnedCase(k.unitsPerCase, line.unitsPerCase);
    const data = {
      ...(!late && each > 0 && (move || k.unitCost === 0) ? { unitCost: each } : {}),
      ...(size ? { packSize: size } : {}),
      // Filled in when empty and never moved: the department is what the
      // register taxes the item by.
      ...(!k.departmentId && line.departmentId ? { departmentId: line.departmentId } : {}),
    };
    if (Object.keys(data).length) updates.push(prisma.item.updateMany({ where: { id: itemId, storeId }, data }));
  }

  const total = invoiceTotal(inv.lines);
  /* A list rather than a callback: a sixty-line invoice is a round trip a
     line, and an interactive transaction gives up after five seconds. */
  await prisma.$transaction([
    ...(vendor ? [] : [prisma.vendor.create({ data: { id: vendorId, storeId, name: inv.vendor } })]),
    ...(created.length ? [prisma.item.createMany({ data: created })] : []),
    ...updates,
    prisma.vendorInvoice.create({
      data: { id: inv.id, storeId, vendorId, invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate, total, status: "posted", sourceFormat: "scan" },
    }),
    prisma.vendorInvoiceLine.createMany({
      data: lines.map(({ l, itemId }) => ({
        invoiceId: inv.id, itemId, upc: l.upc, description: l.description,
        // In singles. A charge is money and no stock, so its quantity is none.
        quantity: l.charge ? 0 : unitsIn(l), unitCost: l.charge ? 0 : costEach(l), extended: lineCost(l),
        costChanged: itemId !== null && movedItems.has(itemId),
      })),
    }),
    prisma.purchase.create({
      data: { id: inv.id, storeId, vendorId, date: inv.receivedOn, invoiceNo: inv.invoiceNo, dueDate: inv.dueDate },
    }),
    prisma.purchaseLine.createMany({
      data: departmentCosts(inv.lines, (id) => deptById.get(id)?.margin ?? 0).map((d) => ({ ...d, purchaseId: inv.id })),
    }),
    ...(changes.length ? [prisma.priceChange.createMany({ data: changes })] : []),
  ]);
  return { ok: true, id: inv.id, total, moved: movedItems.size, added: created.length };
}

/** Take an invoice back out, with the purchase it made and the cost changes
    it caused. What it added to the price book stays: it may be on sale. */
export async function removeInvoice(storeId: string, id: string): Promise<boolean> {
  const invoice = await prisma.vendorInvoice.findFirst({ where: { id, storeId }, select: { id: true } });
  if (!invoice) return false;
  const reason = `${INVOICE_REASON}:${id}`;
  const changes = await prisma.priceChange.findMany({
    where: { storeId, reason }, select: { itemId: true, oldCost: true, newCost: true, item: { select: { unitCost: true } } },
  });
  await prisma.$transaction([
    // Only a cost this invoice still accounts for. A later delivery's stands.
    ...changes
      .filter((c) => c.oldCost !== null && c.newCost !== null && Math.abs(c.item.unitCost - c.newCost) < 0.00005)
      .map((c) => prisma.item.updateMany({ where: { id: c.itemId, storeId }, data: { unitCost: c.oldCost! } })),
    prisma.priceChange.deleteMany({ where: { storeId, reason } }),
    prisma.purchase.deleteMany({ where: { id, storeId } }),
    prisma.vendorInvoice.deleteMany({ where: { id, storeId } }),
  ]);
  return true;
}
