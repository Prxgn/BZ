import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "scanDataWeek",
  fields: ["weekStart", "program", "amount", "submitted", "submittedOn", "notes"],
  numericFields: ["amount"],
  booleanFields: ["submitted"],
  nullableFields: ["submittedOn"],
  orderBy: { weekStart: "desc" },
});
export const { GET, POST, PATCH, DELETE } = h;
