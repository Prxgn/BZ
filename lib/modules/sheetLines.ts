import { prisma } from "@/lib/prisma";
import { resolveSheetLine } from "./daySheet";
import { orderDepartments } from "./departments";

/** Everything the close-out reads off a department, in one place so no
    screen can be given half of it. */
const DEPARTMENT_ON_A_LINE = {
  name: true,
  taxClass: true,
  code: true,
  countsToDay: true,
  negative: true,
} as const;

/** A store's close-out lines, each with its department's name, number and
    tax class. The one way they are read, so no screen can miss the class.

    Sales lines come back in the register's own department order, because
    the person filling them in is going down a terminal report printed in
    that order. The other sections keep the order the store arranged them
    in — there is no printout behind them. */
export async function sheetLinesFor(storeId: string) {
  const rows = await prisma.daySheetLine.findMany({
    where: { storeId },
    orderBy: [{ section: "asc" }, { sortOrder: "asc" }],
    include: { department: { select: DEPARTMENT_ON_A_LINE } },
  });
  const lines = rows.map(resolveSheetLine);
  const sales = orderDepartments(lines.filter((l) => l.section === "SALES"));
  return [...sales, ...lines.filter((l) => l.section !== "SALES")];
}

/** The departments Setup has, for adding to the sheet with a tap. */
export async function departmentsFor(storeId: string) {
  const rows = await prisma.department.findMany({
    where: { storeId, active: true },
    select: { id: true, name: true, taxClass: true, code: true, countsToDay: true, negative: true, sortOrder: true },
  });
  return orderDepartments(rows);
}
