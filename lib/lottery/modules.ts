export interface ModuleDef {
  id: string;
  label: string;
}

// The product's module list, in sidebar order. Every one is live.
export const MODULES: ModuleDef[] = [
  // First in the list because it is the first thing anyone coming on shift
  // should look at: what am I being asked to do, and has anything been said
  // to me.
  {
    id: "inbox",
    label: "Inbox",
  },
  {
    id: "daily",
    label: "Daily",
  },
  {
    id: "bank",
    label: "Bank",
  },
  {
    id: "lottery",
    label: "Lottery",
  },
  {
    id: "shifts",
    label: "Shifts",
  },
  {
    id: "fuel",
    label: "Fuel",
  },
  {
    id: "jobber",
    label: "Jobber",
  },
  {
    id: "invoices",
    label: "Invoices",
  },
  {
    id: "inventory",
    label: "Inventory",
  },
  {
    id: "pricebook",
    label: "Price Book",
  },
  {
    id: "monthly",
    label: "Monthly",
  },
  {
    id: "report",
    label: "Report",
  },
  {
    id: "tax",
    label: "Tax",
  },
  {
    id: "documents",
    label: "Documents",
  },
  {
    id: "pos",
    label: "POS",
  },
  {
    id: "scandata",
    label: "Scan Data",
  },
  {
    id: "setup",
    label: "Setup",
  },
  {
    id: "multistore",
    label: "Stores",
  },
  {
    id: "account",
    label: "Account",
  },
];
