import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "storeDocument",
  fields: ["name", "category", "issuedOn", "expiresOn", "reference", "notes"],
  orderBy: { expiresOn: "asc" },
});
export const { GET, POST, PATCH, DELETE } = h;
