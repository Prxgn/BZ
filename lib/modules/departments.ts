/**
 * The order a store's departments are read in, and how they are labelled.
 *
 * Four screens show the same list — Setup, the close-out, Purchases and the
 * Tax report — and they have to show it in the same order, because the
 * person reading it is holding a terminal report printed in that order and
 * going down the page. Two screens sorting differently turns keying a
 * printout into a search for every line.
 */

export interface OrderedDepartment {
  /** The register's own number. Blank where the store hasn't given one. */
  code?: string | null;
  sortOrder?: number | null;
  name: string;
}

/**
 * The store's own order first. The register's number only breaks ties.
 *
 * The first cut of this had it the other way round — number first, always —
 * on the reasoning that the close-out is keyed down a printout. That
 * reasoning is right about the DEFAULT and wrong as a rule: it made the
 * order unchangeable, and silently stopped Setup's Sort order field doing
 * anything to a department that had a number. A chart somebody has arranged
 * to suit their own counter beats a chart the till prints.
 *
 * So the number seeds the order (see `orderFromCodes`) and then gets out of
 * the way. It still decides between two departments nobody has arranged,
 * and it is still compared as a number: a chart that runs 1, 11, 12, 101,
 * 201 sorted as text reads 1, 101, 11, 12, 201. A code that is not a number
 * at all falls back to comparing the text, which keeps it stable.
 */
export function compareDepartments(a: OrderedDepartment, b: OrderedDepartment): number {
  const sa = a.sortOrder ?? 0;
  const sb = b.sortOrder ?? 0;
  if (sa !== sb) return sa - sb;

  const ca = (a.code ?? "").trim();
  const cb = (b.code ?? "").trim();
  if (ca && cb && ca !== cb) {
    const na = Number(ca);
    const nb = Number(cb);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return ca.localeCompare(cb);
  }
  // One has a number and the other does not. The numbered one is off the
  // printout and comes first; the rest are the store's own additions.
  if (Boolean(ca) !== Boolean(cb)) return ca ? -1 : 1;
  return a.name.localeCompare(b.name);
}

/**
 * The order a chart would be in if it followed the printout.
 *
 * Returned as a list rather than written anywhere, so the one button that
 * does this and the check that proves it agree by construction. Departments
 * with no number keep their relative order and go last — they are the
 * store's own additions, and the printout has nothing to say about them.
 */
export function orderFromCodes<T extends OrderedDepartment>(rows: readonly T[]): T[] {
  const numbered = (d: OrderedDepartment) => Boolean((d.code ?? "").trim());
  return [...rows].sort((a, b) => {
    if (numbered(a) !== numbered(b)) return numbered(a) ? -1 : 1;
    if (!numbered(a)) return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    const na = Number((a.code ?? "").trim());
    const nb = Number((b.code ?? "").trim());
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return (a.code ?? "").trim().localeCompare((b.code ?? "").trim());
  });
}

/**
 * Moving one row up or down by one place.
 *
 * Here rather than in the screen so that the arrows and the drag write the
 * same list, and so the awkward ends — first row up, last row down — are
 * answered once. Out of range is the list unchanged, not a crash.
 */
export function moveInOrder<T>(rows: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The list in the order every screen shows it. Does not touch the input. */
export function orderDepartments<T extends OrderedDepartment>(rows: readonly T[]): T[] {
  return [...rows].sort(compareDepartments);
}

/**
 * A department's number as it is written beside its name, or nothing.
 *
 * Trimmed, because a code typed with a trailing space would draw an empty
 * badge that looks like a rendering fault.
 */
export function departmentCode(code: string | null | undefined): string {
  return (code ?? "").trim();
}

/** How long a register number is allowed to be. Longer is a typo. */
export const CODE_MAX = 8;

/**
 * A number as it should be stored.
 *
 * Kept as text rather than an integer: registers print 0 and 001 as
 * different departments, and leading zeros are part of the number on every
 * till roll that has them. Anything that is not a digit, a letter or a dash
 * is somebody's stray keystroke.
 */
export function cleanDepartmentCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/[^A-Za-z0-9-]/g, "").slice(0, CODE_MAX);
}
