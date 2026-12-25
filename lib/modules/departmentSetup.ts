/* The department list in Setup: what a row says about itself, and what an
   edit to one actually changed.

   Kept apart from the screen so the two things that touch a store's closed
   books are tested without a browser: which fields an edit sends, and how a
   margin typed as a percentage is stored. */

import type { TaxClass } from "@/lib/tax/rates";

export interface DepartmentDraft {
  /** The register's own number for it, as the report prints it. */
  code: string;
  name: string;
  taxClass: TaxClass;
  /** As a percentage of the selling price, the way it is typed: "30". */
  margin: string;
  /** False where the money is counted on another screen: fuel, lottery. */
  counts: boolean;
  /** A paidout department: it subtracts from the day's sales. */
  negative: boolean;
}

/** The word a register report puts beside a department for its tax. */
export function taxBadge(taxClass: string): { label: string; tone: "tax" | "food" | "none" | "fuel" } {
  if (taxClass === "FOOD") return { label: "Food tax", tone: "food" };
  if (taxClass === "EXEMPT") return { label: "Non-tax", tone: "none" };
  if (taxClass === "FUEL") return { label: "Fuel", tone: "fuel" };
  return { label: "Tax", tone: "tax" };
}

/**
 * A stored margin, as the percentage somebody types.
 *
 * Stored as a share of the selling price (0.3). Shown as 30, because every
 * other figure on the screen is in the units the owner thinks in, and a box
 * that wants 0.30 gets 30 typed into it, which prices a case at a negative
 * number. Blank where there is none.
 */
export function marginPercent(stored: unknown): string {
  const m = Number(stored);
  if (!Number.isFinite(m) || m <= 0) return "";
  return String(Math.round(m * 10000) / 100);
}

/**
 * A typed percentage, as it is stored. Null where it cannot be a margin.
 *
 * A margin is a share of the selling price, so 100% and over is not one:
 * nothing can be sold for a price that is all profit and still have cost.
 */
export function marginShare(typed: string): number | null {
  const t = typed.trim().replace(/%$/, "");
  if (!t) return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n >= 100) return null;
  return Math.round(n * 100) / 10000;
}

/**
 * What an edit changed, as the close-out's own route takes it.
 *
 * Only what changed. That route treats a name it is sent as a rename and a
 * class it is sent as a re-tax of every day closed against the department,
 * so sending the whole form back on every save would run both for somebody
 * who only ticked a box.
 */
export function departmentChange(before: DepartmentDraft, after: DepartmentDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (after.name.trim() !== before.name.trim()) out.name = after.name.trim();
  if (after.taxClass !== before.taxClass) out.taxClass = after.taxClass;
  if (after.code.trim() !== before.code.trim()) out.code = after.code.trim();
  if (after.counts !== before.counts) out.countsToDay = after.counts;
  if (after.negative !== before.negative) out.negative = after.negative;
  return out;
}

/** Whether the margin, which the close-out's route does not carry, moved. */
export function marginChanged(before: DepartmentDraft, after: DepartmentDraft): boolean {
  return marginShare(before.margin) !== marginShare(after.margin);
}
