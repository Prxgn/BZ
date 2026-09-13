import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "cashier",
  fields: ["name", "posClerkId", "active"],
  booleanFields: ["active"],
  orderBy: { name: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
