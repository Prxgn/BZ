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
export type DepartmentWriter = Pick<PrismaClient, "department" | "daySheetLine">;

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

/**
 * A department on the store's chart is on the close-out. One list.
 *
 * There used to be two states — "in Setup" and "on Daily" — and a
 * department could be in one and not the other, which is a question no
 * store owner has ever wanted to be asked. Ticking a department puts it
 * on the chart, the close-out and Purchases together; unticking takes it
 * off all three and keeps every figure typed against it.
 *
 * Putting one back finds the line it had, so its history comes back with
 * it rather than a second, empty line appearing beside the old one. A
 * hand-typed line of the same name from before departments existed is
 * taken over for the same reason.
 */
export async function putOnSheet(
  tx: DepartmentWriter,
  storeId: string,
  dept: { id: string; name: string; taxable: boolean; negative: boolean }
): Promise<void> {
  const lines = await tx.daySheetLine.findMany({ where: { storeId, section: "SALES" } });
  const own = lines.find((l) => l.departmentId === dept.id);
  if (own) {
    if (!own.active) await tx.daySheetLine.update({ where: { id: own.id }, data: { active: true } });
    return;
  }
  const orphan = lines.find((l) => !l.departmentId && departmentKey(l.name) === departmentKey(dept.name));
  if (orphan) {
    await tx.daySheetLine.update({ where: { id: orphan.id }, data: { departmentId: dept.id, active: true } });
    return;
  }
  const last = lines.reduce((m, l) => Math.max(m, l.sortOrder), 0);
  await tx.daySheetLine.create({
    data: {
      storeId,
      section: "SALES",
      name: dept.name,
      departmentId: dept.id,
      taxable: dept.taxable,
      negative: dept.negative,
      sortOrder: last + 1,
    },
  });
}

/** Off the close-out, with everything typed against it kept. */
export async function takeOffSheet(tx: DepartmentWriter, storeId: string, departmentId: string): Promise<void> {
  await tx.daySheetLine.updateMany({ where: { storeId, departmentId }, data: { active: false } });
}

/**
 * Bring a store whose chart and close-out had drifted apart back to one
 * list: every department on the chart gets its line. Idempotent, and it
 * only ever adds a line with nothing typed against it — no figure moves.
 */
export async function syncChartToSheet(tx: DepartmentWriter, storeId: string): Promise<number> {
  const depts = await tx.department.findMany({ where: { storeId, active: true } });
  const lines = await tx.daySheetLine.findMany({ where: { storeId, section: "SALES", active: true } });
  const have = new Set(lines.map((l) => l.departmentId));
  let added = 0;
  for (const d of depts) {
    if (have.has(d.id)) continue;
    await putOnSheet(tx, storeId, d);
    added++;
  }
  return added;
}
