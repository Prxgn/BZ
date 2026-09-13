import { crudHandlers } from "@/lib/modules/crud";
const h = crudHandlers({
  model: "fuelPurchase",
  fields: ["date", "invoiceNo", "grossGallons", "netGallons", "amount", "taxes", "freight", "notes"],
  numericFields: ["grossGallons", "netGallons", "amount", "taxes", "freight"],
  orderBy: { date: "desc" },
  filter: (p) => (p.get("date") ? { date: p.get("date")! } : {}),
});
export const { GET, POST, PATCH, DELETE } = h;
