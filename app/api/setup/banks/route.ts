import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "bankAccount",
  fields: ["name", "lastFour", "active"],
  booleanFields: ["active"],
  orderBy: { name: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
