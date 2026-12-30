import assert from "node:assert/strict";
import { test } from "node:test";
import { hostedDomain, linkedWorkspace, workspace } from "../web/workspace.mjs";

const site = "https://marketplace.braino.dev";
// A collection as the directory's catalog (/api/catalog) gives it.
const meetings = { id: "braino.meetings", app: "Fireflies", pluginId: "braino.fireflies" };
const collections = [meetings];

test("a hosted workspace gets an extension by adding the collection it fills", () => {
  const acme = workspace("https://braino.dev/workspaces/acme", site);
  assert.equal(acme.name, "braino.dev/acme");
  assert.equal(
    acme.open({ id: "braino.fireflies" }, collections),
    "https://braino.dev/workspaces/acme/collections/add/braino.meetings",
  );
});

test("a hosted workspace has no page for an extension that fills no collection", () => {
  const acme = workspace("https://braino.dev/workspaces/acme", site);
  assert.equal(acme.open({ id: "braino.gemini-chat" }, collections), null);
});

test("a self-hosted Braino installs an extension back on the instance, after its owner confirms", () => {
  const own = workspace("https://braino.example.com/", site);
  assert.equal(
    own.open({ id: "braino.fireflies" }, collections),
    "https://braino.example.com/extensions/marketplace?view=discover&plugin=braino.fireflies",
  );
  assert.equal(
    own.open({ id: "braino.slack", workspacePath: "/extensions/slack" }, collections),
    "https://braino.example.com/extensions/slack",
  );
});

test("either adds a collection from the marketplace on its own add page", () => {
  assert.equal(
    workspace("https://braino.dev/workspaces/acme", site).add("braino.meetings"),
    "https://braino.dev/workspaces/acme/collections/add/braino.meetings",
  );
  assert.equal(
    workspace("https://braino.example.com", site).add("braino.meetings"),
    "https://braino.example.com/collections/add/braino.meetings",
  );
});

test("refuses an address that isn't an HTTPS workspace", () => {
  assert.equal(workspace("http://braino.example.com", site), null);
  assert.equal(workspace("https://braino.dev/workspaces/acme/settings", site), null);
  assert.equal(workspace(site, site), null);
});

test("takes the workspace an instance names when it links here, checked like a typed one", () => {
  const named = linkedWorkspace(
    "?workspace=https%3A%2F%2Fstudio.example.org&plugin=braino.notion",
    site,
  );
  assert.equal(named.address, "https://studio.example.org");
  assert.equal(named.hosted, false);
  assert.equal(
    named.open({ id: "braino.notion" }, collections),
    "https://studio.example.org/extensions/marketplace?view=discover&plugin=braino.notion",
  );
  assert.equal(
    linkedWorkspace("?workspace=https%3A%2F%2Fbraino.dev%2Fworkspaces%2Facme", site).name,
    "braino.dev/acme",
  );
});

test("ignores a linked workspace that isn't an HTTPS workspace address", () => {
  assert.equal(linkedWorkspace("", site), null);
  assert.equal(linkedWorkspace("?plugin=braino.notion", site), null);
  for (const address of [
    "http://studio.example.org",
    "https://owner:secret@studio.example.org",
    "https://studio.example.org/extensions/install",
    "javascript:alert(1)",
    site,
  ])
    assert.equal(linkedWorkspace("?" + new URLSearchParams({ workspace: address }), site), null);
});

test("the directory links to the matching Braino site and can open a workspace there", () => {
  for (const domain of ["braino.dev", "braino.xyz"]) {
    const directory = "https://marketplace." + domain;
    assert.equal(hostedDomain(directory), domain);
    const url = "https://" + domain + "/workspaces/acme";
    assert.equal(
      workspace(url, directory).open({ id: "braino.fireflies" }, collections),
      url + "/collections/add/braino.meetings",
    );
  }
  assert.equal(hostedDomain("https://marketplace.braino.xyz.example.org"), "braino.dev");
});
