/**
 * Adding a vendor from where it is needed.
 *
 * A vendor is a row in Setup, and an invoice from somebody new used to mean
 * leaving the invoice half typed, going to Setup, adding them, and coming
 * back. These are the two questions the "add a vendor" box in a form has to
 * answer before it writes anything. Kept free of React and of the database
 * so they can be checked on their own.
 */

/** The longest name kept. A name is a label on a list, not a paragraph —
    and a scanner typing into the box must not become one vendor. */
export const MAX_VENDOR_NAME = 80;

/** A typed name as it will be stored: no ends, no runs of spaces. */
export function cleanVendorName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, MAX_VENDOR_NAME) : "";
}

const same = (name: string) => cleanVendorName(name).toLowerCase();

/**
 * The vendor already on the list by this name, however it was typed.
 *
 * "Core-Mark" twice is two vendors to the database and one to the person
 * reading a report by vendor, where it splits a month's purchases in two.
 * So a name already there is picked, not added again.
 */
export function vendorNamed<T extends { id: unknown; name?: unknown }>(vendors: readonly T[], name: string): T | null {
  const want = same(name);
  if (!want) return null;
  return vendors.find((v) => same(String(v.name ?? "")) === want) ?? null;
}
