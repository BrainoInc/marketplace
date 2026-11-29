import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePluginManifest } from "@braino/plugin-runtime";

import { listingMetadata } from "./listing.mjs";

const maxComponentBytes = 16 * 1024 * 1024;
export function verifyComponent(bytes, expected) {
  if (
    bytes.length > maxComponentBytes ||
    !bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]))
  ) {
    throw new Error("Invalid WebAssembly component or component size.");
  }
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  if (expected !== undefined && expected !== digest)
    throw new Error("Component digest does not match submission.");
  return digest;
}

export function releaseAssetUrl(value) {
  const url = new URL(value);
  if (
    url.origin !== "https://github.com" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/[\w.-]+\/[\w.-]+\/releases\/download\/[^/]+\/[^/]+$/.test(url.pathname)
  ) {
    throw new Error("Expected a tagged GitHub release asset.");
  }
  return url.href;
}

async function externalComponent(entry, fetcher) {
  if (!/^sha256:[a-f0-9]{64}$/.test(entry.digest))
    throw new Error("Expected a pinned SHA-256 digest.");
  const response = await fetcher(releaseAssetUrl(entry.url), {
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !response.body)
    throw new Error("Component download failed.");
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > maxComponentBytes)
      throw new Error("Component download exceeds size limit.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export async function buildCatalog({ root = process.cwd(), fetcher = fetch } = {}) {
  const entries = JSON.parse(await readFile(join(root, "plugins.json"), "utf8"));
  const releases = [];
  const output = join(root, "dist");
  await mkdir(output, { recursive: true });
  for (const entry of entries) {
    const manifest = parsePluginManifest(
      JSON.parse(await readFile(resolve(root, entry.manifest), "utf8")),
    );
    if (releases.some((r) => r.manifest.id === manifest.id))
      throw new Error("Plugin identifiers must be unique.");
    if (!entry.publisher?.trim() || !entry.description?.trim())
      throw new Error("Publisher and description are required.");
    if (Boolean(entry.url) === Boolean(entry.component))
      throw new Error("Choose a tagged release or a locally built component.");
    const listing = listingMetadata(entry, manifest);
    const bytes = entry.url
      ? await externalComponent(entry, fetcher)
      : await readFile(resolve(root, entry.component));
    if (entry.issuesUrl && new URL(entry.issuesUrl).protocol !== "https:")
      throw new Error("The issue tracker must use HTTPS.");
    const digest = verifyComponent(bytes, entry.digest);
    await writeFile(join(output, digest.slice(7) + ".wasm"), bytes);
    releases.push({
      publisher: entry.publisher,
      description: entry.description,
      ...(entry.issuesUrl ? { issuesUrl: entry.issuesUrl } : {}),
      manifest,
      listing,
      digest,
    });
  }
  await writeFile(join(output, "payload.json"), JSON.stringify(releases));
  console.log("Validated %d plugin release(s).", releases.length);
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  await buildCatalog();
