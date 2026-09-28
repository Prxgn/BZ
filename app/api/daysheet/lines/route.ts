import { crudHandlers } from "@/lib/modules/crud";

// What this store calls the lines on its own day sheet. Every one of them is
// a row rather than markup, because no two stores close out the same sheet.
const h = crudHandlers({
  model: "daySheetLine",
  fields: ["section", "name", "taxable", "negative", "sortOrder", "active"],
  booleanFields: ["taxable", "negative", "active"],
  intFields: ["sortOrder"],
  orderBy: { sortOrder: "asc" },
});

export const { GET, POST, PATCH, DELETE } = h;
