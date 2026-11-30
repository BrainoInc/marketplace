import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildCatalog } from "./catalog.mjs";

test("a third-party tagged release is verified and included with its reviewed discovery metadata", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "braino-community-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = "https://github.com/example-co/notes";
  const bytes = Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const entry = {
    publisher: "Example Co",
    description: "Import notes",
    manifest: "manifest.json",
    url: source + "/releases/download/v1.0.0/notes.wasm",
    digest: "sha256:" + hash,
    issuesUrl: source + "/issues",
    listing: {
      support: "community",
      sourceUrl: source,
      documentationUrl: source + "#setup",
      categories: ["Office Productivity"],
    },
  };
  const manifest = {
    protocolVersion: 2,
    id: "example.notes",
    name: "Example Notes",
    version: "1.0.0",
    capabilities: { "source.pull": 1 },
    permissions: { network: [] },
  };
  await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
  const options = {
    root,
    fetcher: async (url) => {
      assert.equal(url, entry.url);
      return new Response(bytes);
    },
  };
  const build = async (row) => {
    await writeFile(join(root, "plugins.json"), JSON.stringify([row]));
    return buildCatalog(options);
  };
  await build(entry);
  const [published] = JSON.parse(await readFile(join(root, "dist/payload.json")));
  assert.deepEqual(published.listing, { ...entry.listing, featured: [] });
  assert.deepEqual(await readFile(join(root, "dist", hash + ".wasm")), bytes);
  const page = {
    about: "Imports notes.\n\nKeeps them current.",
    setup: ["Create a token.", "Choose a collection."],
    screenshots: [{ url: source + "/raw/main/sync.png", alt: "A finished sync" }],
  };
  await build({ ...entry, listing: { ...entry.listing, ...page } });
  const [described] = JSON.parse(await readFile(join(root, "dist/payload.json")));
  assert.deepEqual(described.listing, { ...entry.listing, featured: [], ...page });
  const withPage = (content) =>
    build({ ...entry, listing: { ...entry.listing, ...content } });
  await assert.rejects(withPage({ about: " " }), /about text/);
  await assert.rejects(withPage({ setup: [] }), /Setup requires/);
  await assert.rejects(withPage({ setup: ["Do this.", 7] }), /setup step/);
  await assert.rejects(
    withPage({ screenshots: [{ url: "http://example.org/a.png", alt: "Plain HTTP" }] }),
    /screenshot requires a public HTTPS URL/,
  );
  await assert.rejects(
    withPage({ screenshots: [{ url: source + "/raw/main/sync.png" }] }),
    /screenshot description/,
  );
  await assert.rejects(build({ ...entry, issuesUrl: undefined }), /issue tracker/);
  await assert.rejects(build({ ...entry, digest: "sha256:" + "0".repeat(64) }), /digest/);
  await assert.rejects(
    build({ ...entry, listing: { ...entry.listing, support: "official" } }),
    /First-party/,
  );
  await assert.rejects(
    build({
      ...entry,
      listing: { ...entry.listing, sourceUrl: "https://github.com/another/repo" },
    }),
    /must own/,
  );
});
