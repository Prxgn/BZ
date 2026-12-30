/**
 * Whether the register may put anything on the Daily close-out.
 *
 * Off, on the owner's word (30 Dec 2026): for now the register and Daily
 * are two separate things. The stores key their day from the terminal's own
 * report, the register in the app is still being tried, and a strip on
 * Daily offering to overwrite the sheet with the till's figures is one
 * press away from a day's books being replaced by a test sale.
 *
 * One switch, read in two places: the Daily screen does not show the strip,
 * and the route that fills the sheet refuses. The screen alone would leave
 * the route open to anybody who kept the old page loaded.
 *
 * Nothing else about the register changes: sales, shifts and its own
 * reports are as they were, and `applyToCloseOut` is kept so that turning
 * this back on is this one line.
 *
 * Pure: no database, no `node:` builtin. The Daily screen imports it.
 */
export const REGISTER_FILLS_DAILY: boolean = false;

export const REGISTER_FILLS_DAILY_OFF = "Filling Daily in from the register is switched off for now.";
