import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "bankTxn",
  fields: ["bankId", "date", "name", "amount", "kind", "reference", "cleared", "clearedAt"],
  numericFields: ["amount"],
  refs: { bankId: "bankAccount" },
  nullableFields: ["clearedAt"],
  booleanFields: ["cleared"],
  orderBy: { date: "desc" },
  filter: (p) => (p.get("cleared") ? { cleared: p.get("cleared") === "1" } : {}),
});
export const { GET, POST, PATCH, DELETE } = h;
