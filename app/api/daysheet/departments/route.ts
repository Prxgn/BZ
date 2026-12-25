import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { departmentKey } from "@/lib/modules/daySheet";
import { cleanDepartmentCode, orderDepartments } from "@/lib/modules/departments";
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

/* The three things a register prints beside a department name: its number,
   whether its money is this sheet's to count, and whether it subtracts.
   Only what the body actually carried — an edit that changes a name must
   not quietly reset the other two to their defaults. */
function extras(body: Record<string, unknown> | null) {
  const out: { code?: string; countsToDay?: boolean; negative?: boolean } = {};
  if (body && "code" in body) out.code = cleanDepartmentCode(body.code);
  if (body && "countsToDay" in body) out.countsToDay = Boolean(body.countsToDay);
  if (body && "negative" in body) out.negative = Boolean(body.negative);
  return out;
}

/* The line keeps a copy of which way it goes, for the same reason it keeps
   a copy of taxable: a reader that does not know about departments still
   has to add the sheet up correctly. */
function negativeOf(more: { negative?: boolean }, dept: { negative?: boolean } | null | undefined) {
  const v = more.negative ?? dept?.negative;
  return v === undefined ? {} : { negative: Boolean(v) };
}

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

/**
 * Make every sales line on the sheet a real department.
 *
 * Tax classes live in Setup now, and Setup only lists departments — so a
 * line that was never made one could not be given a class anywhere at all.
 * Most stores have six of them, seeded on their first day.
 *
 * A line whose name matches a department Setup already has is LINKED to
 * it rather than given a second one of its own: two departments called
 * Tobacco is exactly the drift this whole merge set out to end. The class
 * starts from the only thing the old line knew — whether it was taxed.
 *
 * Idempotent, and a POST rather than something that happens on a read: it
 * writes, and a request that changes a store because somebody looked at it
 * is the wrong shape however harmless it is.
 */
async function adoptLines(storeId: string) {
  return guarded(storeId, async (tx) => {
    const orphans = await tx.daySheetLine.findMany({
      where: { storeId, section: "SALES", active: true, departmentId: null },
      orderBy: { sortOrder: "asc" },
    });
    if (orphans.length === 0) return null;

    const departments = await tx.department.findMany({ where: { storeId } });
    const byKey = new Map(departments.map((d) => [departmentKey(d.name), d]));
    let next = Math.max(0, ...departments.map((d) => d.sortOrder));

    for (const line of orphans) {
      const key = departmentKey(line.name);
      // Already taken by an earlier orphan with the same name: that one is
      // the department now, and this row would be a duplicate of it.
      const existing = byKey.get(key);
      const taxClass: TaxClass = line.taxable ? "STANDARD" : "EXEMPT";
      const dept =
        existing ??
        (await tx.department.create({
          data: { storeId, name: line.name, ...flags(taxClass), sortOrder: (next += 1) },
        }));
      byKey.set(key, dept);
      /* A department is on a sheet once — the unique is (storeId,
         departmentId). Two lines of the same name would collide, so the
         second is left as it was rather than failing the whole adoption. */
      if (existing && orphans.some((o) => o.id !== line.id && departmentKey(o.name) === key)) continue;
      await tx.daySheetLine.update({ where: { id: line.id }, data: { departmentId: dept.id } });
    }
    return null;
  });
}

/** The close-out's lines and the store's departments, for Setup to list.
    The same answer every change here gives back, so the screen that edits
    them is drawn from one shape whether it has just loaded or just saved. */
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  return answer(session.storeId);
}

/** Put a department on the sheet: one Setup has, or a new one. */
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const storeId = session.storeId;

  const body = await request.json().catch(() => null);

  /* Opening the editor brings any line that was never a department into
     Setup, so that the one place tax classes are set can see it. */
  if (body?.adopt === true) return adoptLines(storeId);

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

    const more = extras(body);
    const departmentId =
      dept?.id ??
      (await tx.department.create({ data: { storeId, name, ...flags(taxClass), ...more, sortOrder: departments.length } }))
        .id;
    // Added from the list, with a number or a flag typed alongside it. The
    // department in Setup is the one place either lives, so it goes there.
    if (dept && Object.keys(more).length > 0) {
      await tx.department.update({ where: { id: dept.id }, data: more });
    }
    // A department taken off the sheet left its figures behind. Putting it
    // back brings them back, rather than starting a second line beside them.
    if (line) {
      await tx.daySheetLine.update({
        where: { id: line.id },
        data: { departmentId, active: true, name, ...lineFlag(taxClass), ...negativeOf(more, dept) },
      });
    } else {
      const last = Math.max(-1, ...lines.map((l) => l.sortOrder));
      await tx.daySheetLine.create({
        data: {
          storeId,
          section: "SALES",
          name,
          departmentId,
          sortOrder: last + 1,
          ...lineFlag(taxClass),
          ...negativeOf(more, dept),
        },
      });
    }
    return null;
  });
}

/**
 * Put the departments in a new order.
 *
 * The whole list arrives, in the order it should be in, rather than "move
 * this one up". Dragging is a dozen small moves and a dropped one leaves
 * the list silently wrong; sending where everything ended up cannot half
 * apply. Written to the DEPARTMENT, which is the one thing the close-out,
 * Setup and Purchases all read, so they cannot end up in different orders.
 */
async function reorder(storeId: string, lineIds: string[]) {
  return guarded(storeId, async (tx) => {
    const lines = await tx.daySheetLine.findMany({
      where: { storeId, section: "SALES", active: true },
      select: { id: true, departmentId: true },
    });
    const known = new Map(lines.map((l) => [l.id, l.departmentId]));

    /* Every line, exactly once. A list that is missing one would leave it
       sitting at whatever number it had, which is how a row ends up
       jumping somewhere nobody put it — and an id from another store
       simply is not in this map. */
    const seen = new Set(lineIds);
    if (seen.size !== lineIds.length || lineIds.some((id) => !known.has(id)) || seen.size !== lines.length) {
      return no("That list is out of date — the departments changed on another device.", 409);
    }

    /* Every department gets a number, not just the ones on the sheet.

       Numbering only the sheet's left the rest sitting at whatever they
       had — usually 0 — so the moment somebody dragged one row on Daily,
       every department NOT on the close-out jumped to the top of
       Purchases. One chart, one order: the sheet's departments take the
       order they were just given, and the others keep their relative
       order and follow. Spaced by ten so a later drag has somewhere to
       land without renumbering the lot. */
    const onSheet: string[] = [];
    for (const [i, lineId] of lineIds.entries()) {
      const order = (i + 1) * 10;
      const departmentId = known.get(lineId);
      if (departmentId) {
        onSheet.push(departmentId);
        await tx.department.update({ where: { id: departmentId }, data: { sortOrder: order } });
      }
      await tx.daySheetLine.update({ where: { id: lineId }, data: { sortOrder: order } });
    }

    /* Ordered the way every screen orders them, not by name. Postgres can
       only sort the code column as text, and the rest of the chart coming
       back alphabetical is a second surprise on top of the one this is
       fixing — they were in register-number order a moment ago. */
    const rest = orderDepartments(
      await tx.department.findMany({
        where: { storeId, id: { notIn: onSheet } },
        select: { id: true, name: true, code: true, sortOrder: true },
      })
    );
    for (const [i, d] of rest.entries()) {
      await tx.department.update({ where: { id: d.id }, data: { sortOrder: (lineIds.length + i + 1) * 10 } });
    }
    return null;
  });
}

/** Rename one, give it a tax class, or put the list in a new order. */
export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const storeId = session.storeId;

  const body = await request.json().catch(() => null);

  // A whole new order, rather than a change to one department.
  if (Array.isArray(body?.order)) {
    const ids = body.order.filter((x: unknown): x is string => typeof x === "string");
    if (ids.length === 0) return no("Nothing to reorder.", 400);
    return reorder(storeId, ids);
  }

  const lineId = typeof body?.lineId === "string" ? body.lineId : "";
  const newName = body?.name === undefined ? null : cleanName(body.name);
  if (newName !== null && (!newName || newName.length > NAME_MAX)) {
    return no(`Give the department a name, up to ${NAME_MAX} letters.`, 400);
  }
  const asked = body?.taxClass === undefined ? null : asTaxClass(body.taxClass);
  if (body?.taxClass !== undefined && !asked) return no("Pick a tax class.", 400);
  const more = extras(body);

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
      await tx.department.update({ where: { id: departmentId }, data: { name, ...(asked ? flags(asked) : {}), ...more } });
    } else if (namesake && (asked || Object.keys(more).length > 0)) {
      await tx.department.update({ where: { id: namesake.id }, data: { ...(asked ? flags(asked) : {}), ...more } });
      departmentId = namesake.id;
    } else if (asked) {
      // A number or a flag is not enough on its own to turn a hand-typed
      // line into a department: without a class there is nothing to tax it
      // by, and a department with the wrong class is worse than none.
      const made = await tx.department.create({
        data: { storeId, name, ...flags(asked), ...more, sortOrder: departments.length },
      });
      departmentId = made.id;
    }
    await tx.daySheetLine.update({
      where: { id: line.id },
      data: {
        name,
        departmentId,
        ...(asked ? lineFlag(asked) : {}),
        ...(more.negative === undefined ? {} : { negative: more.negative }),
      },
    });
    return null;
  });
}
