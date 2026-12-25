import { crudHandlers } from "@/lib/modules/crud";
import { expenseProblem } from "@/lib/modules/settlement";

// A check needs its number and an EFT its date — see lib/modules/settlement.
const h = crudHandlers({
  model: "expense",
  fields: ["date", "accountId", "payee", "amount", "tender", "reference", "eftDate", "notes"],
  numericFields: ["amount"],
  nullableFields: ["eftDate"],
  refs: { accountId: "expenseAccount" },
  refuse: expenseProblem,
  orderBy: { date: "desc" },
  include: { account: true },
  filter: (p) => (p.get("date") ? { date: p.get("date")! } : {}),
});
export const { GET, POST, PATCH, DELETE } = h;
