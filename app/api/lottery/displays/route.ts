import { crudHandlers } from "@/lib/modules/crud";

// Board configuration only. What each board SHOWS is derived from the books
// already in this store's inventory when the page renders, so there is
// nothing here that could drift out of step with the counter.
const h = crudHandlers({
  model: "lotteryDisplay",
  fields: [
    "name",
    "headerText",
    "background",
    "headerColor",
    "tileTextColor",
    "columns",
    "orientation",
    "includeVending",
    "includeSafe",
    // A JSON array of book numbers. Stored as text and read back with a
    // repair, so a half-written one costs a default rather than a blank
    // screen above a counter.
    "pickedBooks",
    "hideSoldOut",
    "showPriceFilter",
    "showEndNumbers",
    "showBinNumbers",
    "active",
  ],
  intFields: ["columns"],
  booleanFields: ["includeVending", "includeSafe", "hideSoldOut", "showPriceFilter", "showEndNumbers", "showBinNumbers", "active"],
  orderBy: { createdAt: "asc" },
});

export const { GET, POST, PATCH, DELETE } = h;
