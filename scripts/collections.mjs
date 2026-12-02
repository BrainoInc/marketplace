import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseCollectionListing } from "@braino/plugin-runtime";

import { listingMetadata } from "./listing.mjs";

/**
 * Reviewed collections: what a workspace adds, with the records it keeps, the
 * policies its agents follow and, for one an app fills, the source plugin
 * that reads the app and which of its record types becomes which record.
 * They are built from collections.json into dist/collections-payload.json,
 * which sign.mjs signs as dist/collections.json beside the plugin catalog, so
 * Braino hosts that only read plugins never see them.
 */
export async function buildCollections({ root = process.cwd() } = {}) {
  const entries = JSON.parse(await readFile(join(root, "collections.json"), "utf8"));
  const plugins = JSON.parse(await readFile(join(root, "dist/payload.json"), "utf8"));
  const sources = new Set(
    plugins
      .filter((release) => release.manifest.capabilities?.["source.pull"])
      .map((release) => release.manifest.id),
  );
  const collections = [];
  for (const entry of entries) {
    const collection = parseCollectionListing(entry);
    if (collections.some((published) => published.id === collection.id))
      throw new Error("Collection identifiers must be unique.");
    if (collection.template && collection.publisher !== "Braino")
      throw new Error("Only Braino makes a collection from one of its templates.");
    const pluginId = collection.fillsFrom?.pluginId;
    if (pluginId && !collection.template && !sources.has(pluginId))
      throw new Error(pluginId + " isn't a source plugin in the catalog.");
    const listing = listingMetadata(entry, { id: collection.id }, { kind: "collection" });
    collections.push({
      ...collection,
      ...(entry.issuesUrl ? { issuesUrl: entry.issuesUrl } : {}),
      listing,
    });
  }
  await writeFile(join(root, "dist/collections-payload.json"), JSON.stringify(collections));
  console.log("Validated %d collection(s).", collections.length);
}

/** A published collection keeps its publisher, as a plugin does. */
export function checkCollectionIdentity(previous, next) {
  const existing = new Map(previous.map((collection) => [collection.id, collection]));
  for (const collection of next) {
    const before = existing.get(collection.id);
    if (before && before.publisher !== collection.publisher)
      throw new Error(collection.id + " already has a publisher.");
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === "identity") {
    const [, , , currentFile, nextFile] = process.argv;
    const envelope = JSON.parse(await readFile(currentFile, "utf8"));
    checkCollectionIdentity(
      JSON.parse(Buffer.from(envelope.payload, "base64").toString()),
      JSON.parse(await readFile(nextFile, "utf8")),
    );
  } else {
    await buildCollections();
  }
}
