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
 * Numbers first, in numeric order, then everything else by its sort order.
 *
 * Compared as numbers where both are numbers: a register's chart runs 1, 11,
 * 12, 101, 201, and sorted as text that reads 1, 101, 11, 12, 201. Codes that
 * are not numbers (a store that uses "A3") fall back to comparing the text,
 * which at least keeps them together and stable.
 */
export function compareDepartments(a: OrderedDepartment, b: OrderedDepartment): number {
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
  const sa = a.sortOrder ?? 0;
  const sb = b.sortOrder ?? 0;
  if (sa !== sb) return sa - sb;
  return a.name.localeCompare(b.name);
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
