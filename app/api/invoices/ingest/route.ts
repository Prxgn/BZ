import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gtin } from "@/lib/pricebook/upc";
import { requireSession } from "@/lib/auth/require";
import { parseInvoice, type ParsedInvoice } from "@/lib/invoices/parse";
import { analyzeInvoice, summarize } from "@/lib/insights/analyze";
import { isConfigured, readDocument } from "@/lib/insights/read";

// Two ways in, one destination:
//   - text/csv, application/json  → deterministic parser (no API key needed)
//   - application/pdf, image/*    → model reads it, then the same analysis
//
// Whichever route the document takes, the numbers land in the same shape and
// go through the same deterministic analysis before a person sees them.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const url = new URL(request.url);
  const dryRun = url.searchParams.get("dryRun") === "1";
  const vendorId = url.searchParams.get("vendorId") || null;
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim();

  const MAX_BYTES = 12 * 1024 * 1024;
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    return NextResponse.json({ error: "That file is too large (12 MB limit)" }, { status: 413 });
  }

  const needsReader = contentType === "application/pdf" || contentType.startsWith("image/");

  let parsed: ParsedInvoice;
  let unreadable: string[] = [];
  let readBy: string | null = null;

  if (needsReader) {
    if (!isConfigured()) {
      return NextResponse.json(
        {
          error: "Reading PDFs and photos isn't switched on yet",
          detail:
            "It needs an ANTHROPIC_API_KEY set on the server. CSV and JSON invoices work without one.",
          needsApiKey: true,
        },
        { status: 503 }
      );
    }
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "That file is too large (12 MB limit)" }, { status: 413 });
    }
    try {
      const result = await readDocument(bytes.toString("base64"), contentType);
      parsed = result.invoice;
      unreadable = result.unreadable;
      readBy = result.model;
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not read that document" },
        { status: 422 }
      );
    }
  } else {
    const payload = await request.text();
    if (payload.length > MAX_BYTES) {
      return NextResponse.json({ error: "That file is too large (12 MB limit)" }, { status: 413 });
    }
    try {
      parsed = parseInvoice(payload);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not read that invoice" },
        { status: 422 }
      );
    }
  }

  /* --- Match against the price book -------------------------------------

     On the canonical barcode, not on the string the vendor sent. The same
     product reaches this code written four ways — twelve digits on the
     packet, thirteen from a European vendor, eleven once a spreadsheet has
     eaten the leading zero, eight as UPC-E on a small pack — and matching
     the raw strings finds none of them in the other's form. The owner then
     reads "not in the price book" about things that are, and the margin on
     them goes untracked.

     This reads the store's whole price book rather than querying the exact
     strings, because the item may be stored in a different form than the
     invoice uses, so there is nothing exact to query for. An invoice is
     ingested now and then and a price book is thousands of rows, not
     millions. */
  const known = await prisma.item.findMany({
    where: { storeId: session.storeId },
    select: { id: true, upc: true, unitCost: true, retailPrice: true },
  });
  const byUpc = new Map<string, (typeof known)[number]>();
  for (const i of known) {
    const key = gtin(i.upc);
    // First one wins, so a duplicate entered twice cannot shuffle between
    // ingests. scripts/upc-audit.ts reports any such pair.
    if (key && !byUpc.has(key)) byUpc.set(key, i);
  }

  const enriched = parsed.lines.map((l) => {
    const item = l.upc ? byUpc.get(gtin(l.upc)) : undefined;
    const costChanged = !!item && l.unitCost > 0 && Math.abs(item.unitCost - l.unitCost) > 0.001;
    return {
      ...l,
      itemId: item?.id ?? null,
      matched: !!item,
      previousCost: item?.unitCost ?? null,
      retailPrice: item?.retailPrice ?? null,
      costChanged,
    };
  });

  // --- Prior invoices, for duplicate and trend detection -----------------
  const priors = await prisma.vendorInvoice.findMany({
    where: { storeId: session.storeId, ...(vendorId ? { vendorId } : {}) },
    select: { invoiceNo: true, total: true, invoiceDate: true },
    orderBy: { invoiceDate: "desc" },
    take: 12,
  });

  const findings = analyzeInvoice({
    invoiceNo: parsed.invoiceNo,
    invoiceDate: parsed.invoiceDate,
    total: parsed.total,
    lines: enriched,
    priorInvoiceNumbers: priors.map((p) => p.invoiceNo).filter(Boolean),
    priorInvoiceTotals: priors.map((p) => ({ invoiceNo: p.invoiceNo, total: p.total, date: p.invoiceDate })),
  });

  const summary = {
    lines: enriched.length,
    matched: enriched.filter((l) => l.matched).length,
    unmatched: enriched.filter((l) => !l.matched).length,
    costChanges: enriched.filter((l) => l.costChanged).length,
    verdict: summarize(findings, enriched.length),
  };

  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      invoice: parsed,
      lines: enriched,
      summary,
      findings,
      unreadable,
      readBy,
    });
  }

  const invoice = await prisma.vendorInvoice.create({
    data: {
      storeId: session.storeId,
      vendorId,
      invoiceNo: parsed.invoiceNo,
      invoiceDate: parsed.invoiceDate,
      total: parsed.total,
      sourceFormat: parsed.format,
      status: "posted",
      lines: {
        create: enriched.map((l) => ({
          itemId: l.itemId,
          upc: l.upc,
          description: l.description,
          quantity: l.quantity,
          unitCost: l.unitCost,
          extended: l.extended,
          costChanged: l.costChanged,
        })),
      },
    },
    include: { lines: true, vendor: true },
  });

  const changes = enriched.filter((l) => l.costChanged && l.itemId);
  for (const c of changes) {
    const item = byUpc.get(gtin(c.upc))!;
    await prisma.$transaction([
      prisma.priceChange.create({
        data: {
          storeId: session.storeId,
          itemId: c.itemId!,
          oldPrice: item.retailPrice,
          newPrice: item.retailPrice,
          oldCost: item.unitCost,
          newCost: c.unitCost,
          reason: "vendor_invoice",
          effectiveOn: parsed.invoiceDate,
        },
      }),
      prisma.item.update({ where: { id: c.itemId! }, data: { unitCost: c.unitCost } }),
    ]);
  }

  return NextResponse.json({ ok: true, invoice, summary, findings });
}
