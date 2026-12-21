import "dotenv/config";
import { neon } from "@neondatabase/serverless";

/**
 * What shape are the barcodes in the price book?
 *
 * A convenience store's scanner does not emit one format. The same tin of
 * beans is a 12-digit UPC-A on one scanner, the same number with a leading
 * zero as a 13-digit EAN-13 on another, and an 8-digit UPC-E if the pack is
 * small. A vendor's spreadsheet opened once in Excel loses the leading zero
 * altogether. Matching those as plain strings means the same product fails
 * to find itself.
 *
 * Read-only. Run against the live data with:
 *   npx tsx scripts/with-prod.ts scripts/upc-audit.ts
 */

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const named = (process.env.DATABASE_URL || "").replace(/.*@[^/]+\/([^?]+).*/, "$1");

  const items = (await sql.query(
    `SELECT s.name AS store, i.upc, i.description
       FROM "Item" i JOIN "Store" s ON s.id = i."storeId" ORDER BY s.name, i.upc`
  )) as { store: string; upc: string; description: string }[];

  const lines = (await sql.query(
    `SELECT l.upc FROM "VendorInvoiceLine" l WHERE l.upc <> ''`
  )) as { upc: string }[];

  console.log(`\n"${named}": ${items.length} price-book items, ${lines.length} invoice lines with a barcode\n`);

  if (items.length === 0 && lines.length === 0) {
    console.log("  Nothing to measure yet. The shapes below are what to expect when there is.\n");
  }

  const byLength = new Map<number, number>();
  for (const i of items) byLength.set(i.upc.length, (byLength.get(i.upc.length) ?? 0) + 1);
  if (byLength.size) {
    console.log("  price-book barcode lengths:");
    for (const [len, n] of [...byLength].sort((a, b) => a[0] - b[0])) {
      const what = len === 12 ? "UPC-A" : len === 13 ? "EAN-13" : len === 8 ? "UPC-E" : len === 11 ? "UPC-A missing its leading zero" : "unusual";
      console.log(`    ${String(len).padStart(2)} digits  ${String(n).padStart(4)}  ${what}`);
    }
  }

  /* The thing that actually costs money: two rows that are the same
     product written two ways. Compared on the digits with leading zeros
     removed, which is what any sane normalisation would key on. */
  const core = (u: string) => u.replace(/\D/g, "").replace(/^0+/, "");
  const groups = new Map<string, { store: string; upc: string; description: string }[]>();
  for (const i of items) {
    const k = `${i.store}|${core(i.upc)}`;
    if (!core(i.upc)) continue;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(i);
  }
  const collisions = [...groups.values()].filter((g) => g.length > 1);
  console.log(`\n  same product entered under two barcodes: ${collisions.length}`);
  for (const g of collisions.slice(0, 10)) {
    console.log(`    ${g[0].store}: ${g.map((x) => `${x.upc} (${x.description || "no description"})`).join("  vs  ")}`);
  }

  // And invoice lines whose barcode would match an item only after
  // normalising — today those show up as "not in the price book".
  const itemCores = new Set(items.map((i) => core(i.upc)));
  const itemExact = new Set(items.map((i) => i.upc));
  const wouldMatch = lines.filter((l) => !itemExact.has(l.upc) && itemCores.has(core(l.upc)));
  console.log(`\n  invoice lines that would match an item once normalised: ${wouldMatch.length}`);
  for (const l of wouldMatch.slice(0, 10)) console.log(`    ${l.upc}`);
  console.log();
}

main().catch((e) => {
  console.error(`\n${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
