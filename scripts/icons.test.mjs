import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import { directoryCatalog } from "../api/catalog.mjs";

// Where the public directory serves the icons kept in web/icons.
const served = "https://braino-marketplace.vercel.app/icons/";

test("every icon a listing takes from the directory is a file the directory serves", async () => {
  const plugins = JSON.parse(
    await readFile(new URL("../plugins.json", import.meta.url), "utf8"),
  );
  for (const { listing } of plugins) {
    if (!listing.iconUrl?.startsWith(served)) continue;
    const file = listing.iconUrl.slice(served.length);
    await assert.doesNotReject(
      access(new URL("../web/icons/" + file, import.meta.url)),
      "web/icons/" + file + " is missing",
    );
  }
});

test("the Fireflies collection and extension use the same name and official mark", async () => {
  const json = async (file) =>
    JSON.parse(await readFile(new URL("../" + file, import.meta.url), "utf8"));
  const entries = await json("plugins.json");
  const source = entries.find((entry) => entry.manifest === "plugins/fireflies/manifest.json");
  const collections = await json("collections.json");
  const directory = directoryCatalog(
    [{ ...source, manifest: await json(source.manifest) }],
    collections,
  );
  const collection = directory.collections.find((c) => c.id === "braino.meetings");
  const plugin = directory.plugins.find((p) => p.id === "braino.fireflies");
  assert.equal(collection.name, "Fireflies");
  assert.equal(collection.useCase, "Team communication and meetings");
  assert.equal(collection.app, collection.name);
  assert.equal(collection.pluginId, plugin.id);
  assert.ok(collection.keywords.includes("meetings"));
  assert.equal(plugin.name, collection.name);
  assert.equal(plugin.listing.iconUrl, served + "fireflies.svg");
  const entry = collections.find((c) => c.id === collection.id);
  assert.equal(entry.listing.iconUrl, plugin.listing.iconUrl);
  const svg = await readFile(new URL("../web/icons/fireflies.svg", import.meta.url), "utf8");
  assert.match(svg, /<title>Fireflies<\/title>/);
  assert.match(svg, /<linearGradient/);
});
