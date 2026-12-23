import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { crudHandlers } from "@/lib/modules/crud";
import { cleanDepartmentCode, orderDepartments } from "@/lib/modules/departments";

const h = crudHandlers({
  model: "department",
  fields: ["name", "code", "taxable", "taxClass", "margin", "sortOrder", "active", "countsToDay", "negative"],
  numericFields: ["margin"],
  booleanFields: ["taxable", "active", "countsToDay", "negative"],
  intFields: ["sortOrder"],
  /* The register's number, as the till roll prints it. Kept as text because
     001 and 1 are two departments on a register that prints both, and an
     integer column would quietly make them the same one. */
  clean: (f) => ("code" in f ? { ...f, code: cleanDepartmentCode(f.code) } : f),
  orderBy: { sortOrder: "asc" },
});
export const { POST, PATCH } = h;

/* Ordered by the register's number, not by the database.
   Postgres sorts a text column as text, so a chart that runs 1, 11, 12,
   101, 201 comes back 1, 101, 11, 12, 201 — and the column has to stay
   text, because a register that prints 001 and 1 means two departments.
   So the ordering is done here, once, and every screen gets the same
   list: Setup, the close-out and Purchases are all read against the same
   printout. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const rows = await prisma.department.findMany({ where: { storeId: session.storeId } });
  return NextResponse.json({ rows: orderDepartments(rows) });
}

/* A department on the close-out holds the tax class of every day typed
   against it. Deleting it would change what those days owed, so it is
   refused while it has any, in words that say where it is. */
export async function DELETE(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const id = new URL(request.url).searchParams.get("id") ?? "";
  const line = await prisma.daySheetLine.findFirst({
    where: { departmentId: id, storeId: session.storeId },
    include: { department: { select: { name: true } }, _count: { select: { entries: { where: { amount: { not: 0 } } } } } },
  });
  if (line?.active) {
    return NextResponse.json(
      { error: `${line.department?.name} is on the Daily close-out. Remove it there first, under Edit departments.` },
      { status: 409 }
    );
  }
  if (line && line._count.entries > 0) {
    return NextResponse.json(
      { error: `${line.department?.name} has past sales on the Daily close-out, so it has to stay.` },
      { status: 409 }
    );
  }
  if (line) await prisma.daySheetLine.delete({ where: { id: line.id } });
  return h.DELETE(request);
}
