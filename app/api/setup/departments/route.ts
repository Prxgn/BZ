import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { crudHandlers } from "@/lib/modules/crud";
import { cleanDepartmentCode, orderDepartments } from "@/lib/modules/departments";
import { catalogByKey, classFromTaxed } from "@/lib/modules/departmentCatalog";
import { ensureCatalogDepartment, putOnSheet, syncChartToSheet, takeOffSheet } from "@/lib/modules/departmentStore";

const h = crudHandlers({
  model: "department",
  /* No `name`: departments come from the standard list and are not renamed
     — the point of a shared chart is that it is shared. Creating one is
     POST below, by catalog key. */
  fields: ["code", "taxable", "taxClass", "margin", "active", "countsToDay", "negative"],
  numericFields: ["margin"],
  booleanFields: ["taxable", "active", "countsToDay", "negative"],
  /* The register's number, as the till roll prints it. Kept as text because
     001 and 1 are two departments on a register that prints both, and an
     integer column would quietly make them the same one. */
  clean: (f) => classFromTaxed("code" in f ? { ...f, code: cleanDepartmentCode(f.code) } : f),
  orderBy: { sortOrder: "asc" },
});
/**
 * The Order number is a position, and the list is numbered 1, 2, 3.
 *
 * It used to be a raw sort key: type 3 against a list numbered 10, 20, 40
 * and the row jumped to the top; type 2 against two rows already at 2 and
 * nothing visibly happened. Now typing 3 makes it third. Everything is
 * renumbered in one go, so what the box shows is always where the row is —
 * here, on the close-out and in Purchases, which read the same number.
 */
async function moveTo(storeId: string, id: string, position: number) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
    const all = orderDepartments(await tx.department.findMany({ where: { storeId } }));
    const target = all.find((d) => d.id === id);
    if (!target) return;
    // Departments on the chart first, in order; ones taken off it follow.
    const shown = all.filter((d) => d.active && d.id !== id);
    const hidden = all.filter((d) => !d.active && d.id !== id);
    const at = Math.min(Math.max(Math.round(position) - 1, 0), shown.length);
    const next = target.active ? [...shown.slice(0, at), target, ...shown.slice(at), ...hidden] : [...shown, ...hidden, target];
    for (const [i, d] of next.entries()) {
      if (d.sortOrder !== i + 1) await tx.department.update({ where: { id: d.id }, data: { sortOrder: i + 1 } });
    }
  });
}

export async function PATCH(request: Request) {
  // Read from a copy: the factory below reads the body itself.
  const body = (await request.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.position === "number" && typeof body.id === "string") {
    const { session, response } = await requireSession(request);
    if (!session) return response;
    // Scoped by store inside moveTo: an id from elsewhere finds nothing.
    await moveTo(session.storeId, body.id, body.position);
    const row = await prisma.department.findFirst({ where: { id: body.id, storeId: session.storeId } });
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ row });
  }
  const res = await h.PATCH(request);
  /* On the chart is on the close-out. Ticking or unticking a department
     moves its line with it, so there is one list and not two that can
     disagree. Only after the factory has proved the row is this store's. */
  if (res.ok && typeof body?.active === "boolean" && typeof body.id === "string") {
    const { session } = await requireSession(request);
    if (session) {
      const dept = await prisma.department.findFirst({ where: { id: body.id, storeId: session.storeId } });
      if (dept) {
        if (body.active) await putOnSheet(prisma, session.storeId, dept);
        else await takeOffSheet(prisma, session.storeId, dept.id);
      }
    }
  }
  return res;
}

/** Add a department from the standard list. Not a typed name. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const storeId = session.storeId;

  /* A store whose chart and close-out drifted apart, brought back to one
     list. Asked for by the Departments screen when it opens; a POST
     because it writes, idempotent because it will be asked again. */
  if (body?.sync === true) {
    const added = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      return syncChartToSheet(tx, storeId);
    });
    return NextResponse.json({ added });
  }

  const entry = catalogByKey(body?.catalog);
  if (!entry) {
    return NextResponse.json({ error: "Pick a department from the list. Names aren't typed in any more." }, { status: 400 });
  }
  // On the chart and on the close-out in one go, under the store's lock so
  // two taps cannot make two.
  const id = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
    const made = await ensureCatalogDepartment(tx, storeId, entry);
    const dept = await tx.department.findUniqueOrThrow({ where: { id: made.id } });
    await putOnSheet(tx, storeId, dept);
    return made.id;
  });
  const row = await prisma.department.findUnique({ where: { id } });
  return NextResponse.json({ row });
}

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
      { error: `${line.department?.name} is on the Daily close-out. Take it off the close-out first.` },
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
