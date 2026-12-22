import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildCollections, checkCollectionIdentity } from "./collections.mjs";

const source = "https://github.com/kestrel/roadmap";
const roadmap = {
  id: "kestrel.linear-roadmap",
  name: "Roadmap",
  description: "Projects and their issues, with status and owners.",
  publisher: "Kestrel",
  issuesUrl: source + "/issues",
  keywords: ["planning"],
  records: [
    { name: "Project", nodeType: "intent", kind: "project", description: "A goal with a date." },
    { name: "Issue", nodeType: "action", kind: "issue", description: "Work toward it." },
  ],
  policies: ["Record why a project's target date moves."],
  fillsFrom: {
    app: "Linear",
    pluginId: "braino.linear",
    map: { project: "Project", issue: "Issue" },
  },
  listing: {
    support: "community",
    categories: ["Issue tracking"],
    sourceUrl: source,
    documentationUrl: source + "#readme",
  },
};

async function build(t, entries, payload = [{ manifest: { id: "braino.linear", capabilities: { "source.pull": 1 } } }]) {
  const root = await mkdtemp(join(tmpdir(), "braino-collections-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/payload.json"), JSON.stringify(payload));
  await writeFile(join(root, "collections.json"), JSON.stringify(entries));
  await buildCollections({ root });
  return JSON.parse(await readFile(join(root, "dist/collections-payload.json"), "utf8"));
}

test("a reviewed collection is published with its records, policies, map and page", async (t) => {
  const [published] = await build(t, [roadmap]);
  assert.equal(published.id, "kestrel.linear-roadmap");
  assert.deepEqual(published.fillsFrom.map, { project: "Project", issue: "Issue" });
  assert.deepEqual(published.listing, { ...roadmap.listing, featured: [] });
  assert.equal(published.issuesUrl, roadmap.issuesUrl);
});

test("a collection must be filled by a source plugin the catalog lists", async (t) => {
  await assert.rejects(
    build(t, [{ ...roadmap, fillsFrom: { ...roadmap.fillsFrom, pluginId: "kestrel.missing" } }]),
    /kestrel\.missing isn't a source plugin in the catalog/,
  );
  await assert.rejects(
    build(t, [roadmap], [{ manifest: { id: "braino.linear", capabilities: { "chat.complete": 1 } } }]),
    /isn't a source plugin/,
  );
});

test("only Braino makes a collection from one of its templates, and only from its own repository", async (t) => {
  await assert.rejects(build(t, [{ ...roadmap, template: "github-issues" }]), /Only Braino/);
  await assert.rejects(
    build(t, [{ ...roadmap, publisher: "Braino", listing: { ...roadmap.listing, support: "official" } }]),
    /BrainoInc source repository/,
  );
});

test("a collection's records and map are checked like the core checks them", async (t) => {
  await assert.rejects(build(t, [{ ...roadmap, records: [] }]), /at least one kind of record/);
  await assert.rejects(build(t, [roadmap, roadmap]), /unique/);
});

test("a collection names one use case, which Add a collection lists it under", async (t) => {
  for (const categories of [["Project Management"], ["Issue tracking", "Meetings"]]) {
    await assert.rejects(
      build(t, [{ ...roadmap, listing: { ...roadmap.listing, categories } }]),
      /use case as its one category: Team communication and meetings, Version control/,
    );
  }
});

test("a collection keeps its publisher", () => {
  assert.throws(
    () => checkCollectionIdentity([roadmap], [{ ...roadmap, publisher: "Someone else" }]),
    /already has a publisher/,
  );
  assert.doesNotThrow(() => checkCollectionIdentity([roadmap], [{ ...roadmap, name: "Roadmaps" }]));
});
