import { prisma } from "@/lib/prisma";
import { resolveSheetLine } from "./daySheet";

/** A store's close-out lines, each with its department's name and tax class.
    The one way they are read, so no screen can miss the class. */
export async function sheetLinesFor(storeId: string) {
  const rows = await prisma.daySheetLine.findMany({
    where: { storeId },
    orderBy: [{ section: "asc" }, { sortOrder: "asc" }],
    include: { department: { select: { name: true, taxClass: true } } },
  });
  return rows.map(resolveSheetLine);
}

/** The departments Setup has, for adding to the sheet with a tap. */
export function departmentsFor(storeId: string) {
  return prisma.department.findMany({
    where: { storeId, active: true },
    select: { id: true, name: true, taxClass: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}
