export interface ModuleDef {
  id: string;
  label: string;
  /** Which section of the sidebar this sits under. */
  group: GroupId;
}

export type GroupId = "today" | "money" | "stock" | "store";

// Nineteen modules in one flat column is a wall, and a wall reads as
// complexity whatever is actually in it. Grouped by WHEN the work happens
// rather than by what the code does: what you touch on shift, what you
// reconcile, what sits on the shelf, and what you set up once and forget.
//
// The names are deliberately plain. A back office earns trust by being
// obvious, and a clerk looking for the lottery screen should not first have
// to decode a clever heading.
export const MODULE_GROUPS: { id: GroupId; label: string; blurb: string }[] = [
  { id: "today", label: "On shift", blurb: "What's happening right now" },
  { id: "money", label: "Money", blurb: "What came in and what went out" },
  { id: "stock", label: "Stock", blurb: "What's on the shelf and what it costs" },
  { id: "store", label: "Store", blurb: "Set up once, changed rarely" },
];

// The product's module list, in sidebar order. Every one is live.
export const MODULES: ModuleDef[] = [
  // First in the list because it is the first thing anyone coming on shift
  // should look at: what am I being asked to do, and has anything been said
  // to me.
  {
    id: "inbox",
    label: "Inbox",
    group: "today",
  },
  // Opens the register full-screen at /register rather than as a panel in
  // here: a till is used standing up, by touch, with a customer waiting,
  // and it has no use for a sidebar.
  {
    id: "register",
    label: "Register",
    group: "today",
  },
  {
    id: "daily",
    label: "Daily",
    group: "today",
  },
  {
    id: "lottery",
    label: "Lottery",
    group: "today",
  },
  {
    id: "shifts",
    label: "Shifts",
    group: "today",
  },
  {
    id: "fuel",
    label: "Fuel",
    group: "today",
  },
  {
    id: "bank",
    label: "Bank",
    group: "money",
  },
  {
    id: "jobber",
    label: "Jobber",
    group: "money",
  },
  {
    id: "invoices",
    label: "Invoices",
    group: "money",
  },
  {
    id: "monthly",
    label: "Monthly",
    group: "money",
  },
  {
    id: "report",
    label: "Report",
    group: "money",
  },
  {
    id: "tax",
    label: "Tax",
    group: "money",
  },
  {
    id: "inventory",
    label: "Inventory",
    group: "stock",
  },
  {
    id: "pricebook",
    label: "Price Book",
    group: "stock",
  },
  {
    id: "pos",
    label: "POS",
    group: "stock",
  },
  {
    id: "scandata",
    label: "Scan Data",
    group: "stock",
  },
  {
    id: "documents",
    label: "Documents",
    group: "store",
  },
  {
    id: "setup",
    label: "Setup",
    group: "store",
  },
  {
    id: "multistore",
    label: "Stores",
    group: "store",
  },
  {
    id: "account",
    label: "Account",
    group: "store",
  },
];
