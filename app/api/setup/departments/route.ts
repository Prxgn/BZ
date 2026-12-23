import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { crudHandlers } from "@/lib/modules/crud";

const h = crudHandlers({
  model: "department",
  fields: ["name", "taxable", "taxClass", "margin", "sortOrder", "active"],
  numericFields: ["margin"],
  booleanFields: ["taxable", "active"],
  intFields: ["sortOrder"],
  orderBy: { sortOrder: "asc" },
});
export const { GET, POST, PATCH } = h;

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
