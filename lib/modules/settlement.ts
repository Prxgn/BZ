/**
 * A check has a number and an EFT has a date, or the payment is not
 * recorded.
 *
 * Without the number a check cannot be matched to the bank statement,
 * which is the only reason to record that it was a check rather than
 * "paid". Without the date an EFT is a figure with nothing to reconcile
 * it against. Both were optional, both were left blank, and the bank
 * screen then had money leaving with nothing to tie it to.
 *
 * Here rather than in the route files: a Next route module may export only
 * its handlers, and the forms say the same rule before the save is tried,
 * so it has to be importable by both.
 */

/** A purchase, which can be part cash, part check, part EFT. */
export function settlementProblem(p: { paidCheck: number; checkNo: string; paidEft: number; eftDate: string | null }): string | null {
  if (p.paidCheck > 0 && !p.checkNo.trim()) return "A check needs its check number.";
  if (p.paidEft > 0 && !p.eftDate) return "An EFT needs the date it clears.";
  return null;
}

/** An expense, which has one tender. The check number lives in `reference`. */
export function expenseProblem(f: Record<string, unknown>): string | null {
  if (f.tender === "check" && !String(f.reference ?? "").trim()) return "A check needs its check number — put it in Check # / reference.";
  if (f.tender === "eft" && !f.eftDate) return "An EFT needs the date it clears.";
  return null;
}
