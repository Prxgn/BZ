import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { gtin, upcVariants } from "@/lib/pricebook/upc";
import { todayStr } from "@/lib/lottery/logic";

/**
 * Scan a barcode, see what it costs, set what it sells for.
 *
 * The price book was a table you typed into. On the shop floor the
 * question is the other way round: something is in your hand, and you want
 * to know what it is priced at and change it. That is a scan, a figure and
 * a save, and it has to work for a barcode written in any of the forms a
 * scanner produces — which is why both halves of this match on the
 * canonical barcode rather than on the string that arrived.
 */

const SELECT = {
  id: true,
  upc: true,
  description: true,
  departmentId: true,
  unitCost: true,
  retailPrice: true,
  taxable: true,
  active: true,
} as const;

type Found = { id: string; upc: string; unitCost: number; retailPrice: number } & Record<string, unknown>;

/**
 * Find the item this barcode names, however either was written.
 *
 * The indexed lookup first, because a price check happens over and over
 * along a shelf. Only a miss pays for the canonical comparison, which
 * needs the store's items in hand and is the only thing that can match a
 * UPC-A against the UPC-E it was entered as.
 */
async function findByBarcode(storeId: string, raw: string): Promise<Found | null> {
  const key = gtin(raw);
  if (!key) return null;

  const quick = await prisma.item.findFirst({
    where: { storeId, upc: { in: upcVariants(raw) } },
    select: SELECT,
  });
  if (quick) return quick as Found;

  const all = await prisma.item.findMany({ where: { storeId }, select: SELECT });
  return (all.find((i) => gtin(i.upc) === key) as Found) ?? null;
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const raw = new URL(request.url).searchParams.get("code") ?? "";
  const key = gtin(raw);
  if (!key) return NextResponse.json({ error: "That is not a barcode" }, { status: 400 });

  const item = await findByBarcode(session.storeId, raw);
  return NextResponse.json({ code: raw, gtin: key, item });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Expected a price to set" }, { status: 400 });

  const raw = String(body.code ?? "");
  if (!gtin(raw)) return NextResponse.json({ error: "That is not a barcode" }, { status: 400 });

  const price = Number(body.retailPrice);
  if (!Number.isFinite(price) || price < 0) {
    return NextResponse.json({ error: "Give a price of zero or more" }, { status: 400 });
  }
  // A shelf price is pounds and pence, not an arbitrary float.
  const retailPrice = Math.round(price * 100) / 100;

  const costGiven = body.unitCost !== undefined && body.unitCost !== null && body.unitCost !== "";
  const cost = Number(body.unitCost);
  if (costGiven && (!Number.isFinite(cost) || cost < 0)) {
    return NextResponse.json({ error: "Give a cost of zero or more" }, { status: 400 });
  }
  const unitCost = costGiven ? Math.round(cost * 100) / 100 : null;

  const existing = await findByBarcode(session.storeId, raw);

  /* A department has to be this store's own. Taking the id from the body
     without checking would file an item under another shop's department
     — the kind of cross-store reference nothing else in the app allows. */
  let departmentId: string | null | undefined;
  if (typeof body.departmentId === "string" && body.departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: body.departmentId, storeId: session.storeId },
      select: { id: true },
    });
    if (!dept) return NextResponse.json({ error: "No such department in this store" }, { status: 404 });
    departmentId = dept.id;
  }

  const description = typeof body.description === "string" ? body.description.trim() : undefined;

  const item = existing
    ? await prisma.item.update({
        where: { id: existing.id },
        data: {
          retailPrice,
          ...(unitCost !== null ? { unitCost } : {}),
          ...(description ? { description } : {}),
          ...(departmentId !== undefined ? { departmentId } : {}),
        },
        select: SELECT,
      })
    : await prisma.item.create({
        data: {
          storeId: session.storeId,
          // Stored as scanned. The canonical form is for matching only —
          // what somebody reads back should be what the packet says.
          upc: raw.replace(/\s/g, ""),
          description: description ?? "",
          departmentId: departmentId ?? null,
          unitCost: unitCost ?? 0,
          retailPrice,
        },
        select: SELECT,
      });

  /* Every price that changes leaves a row behind. The same table invoice
     ingest writes to, so the history of a price reads the same whether a
     vendor moved it or somebody did it at the shelf. */
  const priceMoved = !existing || Math.abs(existing.retailPrice - retailPrice) > 0.001;
  const costMoved = unitCost !== null && (!existing || Math.abs(existing.unitCost - unitCost) > 0.001);
  if (priceMoved || costMoved) {
    await prisma.priceChange.create({
      data: {
        storeId: session.storeId,
        itemId: item.id,
        oldPrice: existing ? existing.retailPrice : null,
        newPrice: retailPrice,
        oldCost: existing ? existing.unitCost : null,
        newCost: unitCost ?? item.unitCost,
        reason: "manual",
        effectiveOn: todayStr(),
      },
    });
  }

  return NextResponse.json({ item, created: !existing, changed: priceMoved || costMoved });
}
