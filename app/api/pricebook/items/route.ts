import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "item",
  fields: ["upc", "description", "departmentId", "unitCost", "retailPrice", "packSize", "taxable", "active"],
  numericFields: ["unitCost", "retailPrice"],
  intFields: ["packSize"],
  refs: { departmentId: "department" },
  booleanFields: ["taxable", "active"],
  orderBy: { description: "asc" },
  include: { department: true },
});
export const { GET, POST, PATCH, DELETE } = h;
