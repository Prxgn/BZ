import { prisma } from "@/lib/prisma";
import { toCents } from "./cart";
import { MAX_LABELS, changedItems, labelDaysOf, type LabelItem } from "./labels";

/* ---------------------------------------------------------
   Shelf labels, the one thing the server is asked: which items had
   their shelf price changed lately, so the labels that are now wrong
   can be printed in one go.

   Read only. Nothing here writes, and every question names the store.
--------------------------------------------------------- */

const DAY_MS = 24 * 60 * 60 * 1000;
/** A charge made under Tag-alongs: the same code tagAdmin gives one. */
const TAG_CODE = "TAG-";
/** How many rows of price history are read to find them. */
const HISTORY_READ = 2000;

/** Items in the price book whose shelf price changed in the last `days` days, by name. */
export async function recentlyRepriced(storeId: string, rawDays: unknown): Promise<{ days: number; items: LabelItem[] }> {
  const days = labelDaysOf(rawDays);
  const rows = await prisma.priceChange.findMany({
    where: { storeId, createdAt: { gte: new Date(Date.now() - days * DAY_MS) } },
    orderBy: { createdAt: "desc" },
    select: { itemId: true, oldPrice: true, newPrice: true },
    take: HISTORY_READ,
  });
  const ids = changedItems(rows);
  if (ids.length === 0) return { days, items: [] };
  /* Asked of the store again, not only by id: an id is only this store's
     because the history row said so. Switched-off and unpriced items
     have no label to print, and neither has a charge that rides on
     other items (a bottle deposit): it is not on a shelf. */
  const items = await prisma.item.findMany({
    where: { storeId, id: { in: ids }, active: true, retailPrice: { gt: 0 }, NOT: { upc: { startsWith: TAG_CODE } }, carriedBy: { none: {} } },
    select: { id: true, upc: true, description: true, retailPrice: true },
    orderBy: { description: "asc" },
    take: MAX_LABELS,
  });
  return { days, items: items.map((i) => ({ id: i.id, upc: i.upc, description: i.description || i.upc, unitCents: toCents(i.retailPrice) })) };
}
