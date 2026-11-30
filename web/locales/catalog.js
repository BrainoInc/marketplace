import { catalogStore } from "@braino/shared/i18n";

// What this page says beyond what Braino's own catalogs already translate:
// one catalog per language beside this file, fetched when a reader asks for it.
export const pageCatalogs = catalogStore(
  import.meta.glob("./*.json", { import: "default" }),
);
