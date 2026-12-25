import type { PrismaClient } from "@/generated/prisma/client";
import type { CatalogDepartment } from "./departmentCatalog";
import { departmentKey } from "./daySheet";

/**
 * Put a department from the standard list into a store.
 *
 * One place, used by Setup and by the close-out's editor, so that the two
 * cannot disagree about what a freshly picked department starts as. It is
 * matched by NAME against what the store already has: a store whose chart
 * already says "Tobacco" — typed in before the list existed — gets that
 * row back, not a second Tobacco beside it. Two departments with one name
 * is the drift the whole list is there to end.
 *
 * `tx` is the Prisma client or the transaction the caller is inside — a
 * type-only import, so nothing here runs at import time.
 */
export type DepartmentWriter = Pick<PrismaClient, "department">;

export async function ensureCatalogDepartment(tx: DepartmentWriter, storeId: string, entry: CatalogDepartment): Promise<{ id: string; created: boolean }> {
  const all = await tx.department.findMany({ where: { storeId } });
  const have = all.find((d) => departmentKey(d.name) === departmentKey(entry.name));
  if (have) {
    // Taken off the chart earlier and wanted back. Its figures were kept.
    if (!have.active) await tx.department.update({ where: { id: have.id }, data: { active: true } });
    return { id: have.id, created: false };
  }
  const last = all.reduce((m, d) => Math.max(m, d.sortOrder), 0);
  const made = await tx.department.create({
    data: {
      storeId,
      name: entry.name,
      taxable: entry.taxed,
      taxClass: entry.taxed ? "STANDARD" : "EXEMPT",
      countsToDay: entry.countsToDay,
      negative: entry.negative,
      margin: entry.margin,
      // After everything the store has: the next number down the list.
      sortOrder: last + 1,
    },
  });
  return { id: made.id, created: true };
}
