import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "fuelTank",
  fields: ["tankNumber", "grade", "capacity", "active"],
  intFields: ["tankNumber"],
  numericFields: ["capacity"],
  booleanFields: ["active"],
  orderBy: { tankNumber: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
