import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "expenseAccount",
  fields: ["name", "active"],
  booleanFields: ["active"],
  orderBy: { name: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
