import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "expense",
  fields: ["date", "accountId", "payee", "amount", "tender", "reference", "notes"],
  numericFields: ["amount"],
  refs: { accountId: "expenseAccount" },
  orderBy: { date: "desc" },
  include: { account: true },
  filter: (p) => (p.get("date") ? { date: p.get("date")! } : {}),
});
export const { GET, POST, PATCH, DELETE } = h;
