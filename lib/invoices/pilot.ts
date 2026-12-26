/* Which stores have the scanning Invoices screen.

   There is one deployment for every store, so "try it in one store" cannot
   be a deploy: it has to be a question the screen asks. Every other store
   keeps the Invoices screen it had, untouched, until the owner has seen the
   new one read real invoices at a real counter.

   By name, because a switch on the store itself would be a column, and a
   column is a database update that every store's app then waits on. That is
   the wrong price for a trial. A name that is not listed here simply gets
   the old screen, so a mistake in this list hides the trial; it cannot
   break a store. The routes behind the new screen answer any owner, which
   is safe: each one only ever touches the signed-in store.

   When the trial is over this file goes, and so does the old screen. */

const TRYING = ["starfoodmart"];

/** "Star Food Mart", "STARFOODMART #2" and "Starfoodmart" are one store. */
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

export function invoiceScanningOn(storeName: string | null | undefined): boolean {
  const name = plain(storeName ?? "");
  return name.length > 0 && TRYING.some((t) => name.startsWith(t));
}
