import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "vendor",
  fields: ["name", "accountNo", "phone", "notes", "active"],
  booleanFields: ["active"],
  orderBy: { name: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
