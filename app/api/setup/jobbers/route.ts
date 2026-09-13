import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "jobber",
  fields: ["name", "accountNo", "active"],
  booleanFields: ["active"],
  orderBy: { name: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
