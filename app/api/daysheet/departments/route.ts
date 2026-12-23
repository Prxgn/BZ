import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { departmentKey } from "@/lib/modules/daySheet";
import { departmentsFor, sheetLinesFor } from "@/lib/modules/sheetLines";
import { refusal } from "@/lib/modules/refusal";
import { TAX_CLASSES, asTaxClass, type TaxClass } from "@/lib/tax/rates";

// The sales departments on the close-out.
//
// A department here IS the one in Setup: one name, one tax class, one row.
// They used to be two lists, and the class picked in Setup did nothing on
// the screen where the day's sales are typed.

const NAME_MAX = 60;

const no = (error: string, status = 409) => NextResponse.json({ error }, { status });
const label = (c: string) => TAX_CLASSES.find((t) => t.value === c)?.label ?? c;
const cleanName = (raw: unknown) => (typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "");

/* What a department carries as well as its class. The line keeps its own copy
   of both so that a version of the app from before departments still taxes it
   sensibly; it knows only taxed or not, and only the full rate. */
const flags = (taxClass: TaxClass) => ({ taxClass, taxable: taxClass === "STANDARD" || taxClass === "FOOD" });
const lineFlag = (taxClass: string) => ({ taxable: taxClass === "STANDARD" });

async function answer(storeId: string) {
  const [lines, departments] = await Promise.all([sheetLinesFor(storeId), departmentsFor(storeId)]);
  return NextResponse.json({ lines, departments });
}

/* One change to a store's departments at a time. Two taps on Add arrive
   together, each looks, each finds no such department, and each makes one.
   Holding the store's row makes the second look after the first is done. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
async function guarded(storeId: string, change: (tx: Tx) => Promise<NextResponse | null>) {
  try {
    const refused = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      return change(tx);
    });
    return refused ?? (await answer(storeId));
  } catch (e) {
    const r = refusal(e);
    if (!r) throw e;
    return no(r.error, r.status);
  }
}

/** Put a department on the sheet: one Setup has, or a new one. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const storeId = session.storeId;

  const body = await request.json().catch(() => null);
  const pickedId = typeof body?.departmentId === "string" ? body.departmentId : null;
  const typedName = cleanName(body?.name);
  const typedClass = asTaxClass(body?.taxClass);
  if (!pickedId) {
    if (!typedName || typedName.length > NAME_MAX) return no(`Give the department a name, up to ${NAME_MAX} letters.`, 400);
    if (!typedClass) return no("Pick a tax class.", 400);
  }

  return guarded(storeId, async (tx) => {
    const lines = await tx.daySheetLine.findMany({ where: { storeId, section: "SALES" }, include: { department: true } });
    const departments = await tx.department.findMany({ where: { storeId } });

    const dept = departments.find((d) => (pickedId ? d.id === pickedId : departmentKey(d.name) === departmentKey(typedName)));
    if (pickedId && !dept) return no("That department isn't in Setup any more.", 404);
    const name = pickedId && dept ? dept.name : typedName;
    const taxClass = (pickedId && dept ? asTaxClass(dept.taxClass) : typedClass) ?? "STANDARD";

    const already = lines.filter((l) =>
      l.departmentId ? l.departmentId === dept?.id : departmentKey(l.name) === departmentKey(name)
    );
    // Its own line if it has one; failing that, one that is showing.
    const line = already.find((l) => l.departmentId) ?? already.find((l) => l.active) ?? already[0];

    if (line?.active && (line.departmentId || !pickedId)) {
      return no(`${line.department?.name ?? line.name} is already on this sheet.`);
    }
    // Typed in by hand, but Setup knows it as something else. Taking the class
    // just typed would change the tax on everything else that uses it.
    if (!pickedId && dept && dept.taxClass !== taxClass) {
      return no(`Setup already has ${dept.name}, as ${label(dept.taxClass)}. Add it from the list instead.`);
    }

    const departmentId =
      dept?.id ??
      (await tx.department.create({ data: { storeId, name, ...flags(taxClass), sortOrder: departments.length } })).id;
    // A department taken off the sheet left its figures behind. Putting it
    // back brings them back, rather than starting a second line beside them.
    if (line) {
      await tx.daySheetLine.update({
        where: { id: line.id },
        data: { departmentId, active: true, name, ...lineFlag(taxClass) },
      });
    } else {
      const last = Math.max(-1, ...lines.map((l) => l.sortOrder));
      await tx.daySheetLine.create({
        data: { storeId, section: "SALES", name, departmentId, sortOrder: last + 1, ...lineFlag(taxClass) },
      });
    }
    return null;
  });
}

/** Rename one, or give it a tax class. */
export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const storeId = session.storeId;

  const body = await request.json().catch(() => null);
  const lineId = typeof body?.lineId === "string" ? body.lineId : "";
  const newName = body?.name === undefined ? null : cleanName(body.name);
  if (newName !== null && (!newName || newName.length > NAME_MAX)) {
    return no(`Give the department a name, up to ${NAME_MAX} letters.`, 400);
  }
  const asked = body?.taxClass === undefined ? null : asTaxClass(body.taxClass);
  if (body?.taxClass !== undefined && !asked) return no("Pick a tax class.", 400);

  return guarded(storeId, async (tx) => {
    const lines = await tx.daySheetLine.findMany({ where: { storeId, section: "SALES" }, include: { department: true } });
    const line = lines.find((l) => l.id === lineId);
    if (!line) return no("That department was removed on another device.", 404);

    const name = newName ?? line.department?.name ?? line.name;
    const key = departmentKey(name);
    const twin = lines.some(
      (l) => l.id !== line.id && (l.active || l.departmentId) && departmentKey(l.department?.name ?? l.name) === key
    );
    if (twin) return no(`This sheet already has a ${name}. Give one of them another name.`);
    const departments = await tx.department.findMany({ where: { storeId } });
    const namesake = departments.find((d) => d.id !== line.departmentId && departmentKey(d.name) === key);

    // A line from before the two lists were one. Renaming it changes nothing
    // about its tax; picking a class is what makes it a department.
    let departmentId = line.departmentId;
    if (departmentId) {
      if (namesake) return no(`Setup already has a department called ${namesake.name}.`);
      await tx.department.update({ where: { id: departmentId }, data: { name, ...(asked ? flags(asked) : {}) } });
    } else if (asked && namesake) {
      await tx.department.update({ where: { id: namesake.id }, data: flags(asked) });
      departmentId = namesake.id;
    } else if (asked) {
      const made = await tx.department.create({ data: { storeId, name, ...flags(asked), sortOrder: departments.length } });
      departmentId = made.id;
    }
    await tx.daySheetLine.update({
      where: { id: line.id },
      data: { name, departmentId, ...(asked ? lineFlag(asked) : {}) },
    });
    return null;
  });
}
