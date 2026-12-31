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

/* ---------------------------------------------------------
   Who delivered the fuel.

   A fuel delivery is filed against a vendor: that is the column it has.
   The people who deliver fuel are kept somewhere else, under Jobber, so
   the delivery form offered the bread man and the ice-cream van and not
   the jobber the store had set up. The form now offers the jobbers, and
   picking one files the delivery against the vendor of the same name —
   found if there is one, made if there is not. No column, no migration.
--------------------------------------------------------- */

/** How a jobber is told from a vendor in the one box that holds either. */
export const JOBBER_PICK = "jobber:";

interface Named {
  id: unknown;
  name?: unknown;
  active?: unknown;
}

export interface WhoChoice {
  value: string;
  name: string;
}

/**
 * What the "who delivered it" list offers: the jobbers, then everybody else.
 *
 * A vendor with a jobber's name IS that jobber as far as this list goes, so
 * it is shown once, as the jobber. A jobber switched off is not offered; a
 * vendor is offered either way, because the list it came from already left
 * out nobody and a delivery on file may be against one.
 */
export function deliveredByChoices(jobbers: readonly Named[], vendors: readonly Named[]): { jobbers: WhoChoice[]; others: WhoChoice[] } {
  const on = jobbers.filter((j) => j.active !== false && cleanVendorName(j.name));
  return {
    jobbers: on.map((j) => ({ value: `${JOBBER_PICK}${String(j.id)}`, name: cleanVendorName(j.name) })),
    others: vendors
      .filter((v) => !vendorNamed(on, String(v.name ?? "")))
      .map((v) => ({ value: String(v.id), name: String(v.name ?? "") })),
  };
}

/**
 * What the list should show as picked, for what the form holds.
 *
 * A delivery on file holds a vendor's id. If that vendor is a jobber by
 * name, the pick is the jobber's line — otherwise the box would read "Who
 * delivered it" over a delivery that says perfectly well who did.
 */
export function pickedFor(held: string, jobbers: readonly Named[], vendors: readonly Named[]): string {
  if (!held || held.startsWith(JOBBER_PICK)) return held;
  const vendor = vendors.find((v) => String(v.id) === held);
  const jobber = vendor ? vendorNamed(jobbers.filter((j) => j.active !== false), String(vendor.name ?? "")) : null;
  return jobber ? `${JOBBER_PICK}${String(jobber.id)}` : held;
}
