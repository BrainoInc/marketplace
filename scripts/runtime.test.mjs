import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the catalog and API load the same checked-in runtime without a core release", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url)));
  assert.equal(pkg.dependencies["@braino/plugin-runtime"], "file:vendor/plugin-runtime");
  const api = await import("@braino/plugin-runtime");
  assert.equal(typeof api.parsePluginManifest, "function");
  assert.equal(typeof api.parseCollectionListing, "function");
  const wit = await readFile(new URL(import.meta.resolve("@braino/plugin-runtime/wit/plugin.wit")), "utf8");
  assert.match(wit, /world plugin/);
});
