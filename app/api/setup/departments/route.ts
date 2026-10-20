import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "department",
  fields: ["name", "taxable", "taxClass", "margin", "sortOrder", "active"],
  numericFields: ["margin"],
  booleanFields: ["taxable", "active"],
  intFields: ["sortOrder"],
  orderBy: { sortOrder: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
