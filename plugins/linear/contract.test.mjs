import assert from "node:assert/strict";
import { test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

const issue = (number, extra = {}) => ({
  id: "issue-" + number,
  identifier: "ENG-" + number,
  title: "Adopt weekly releases",
  description: "We ship every Tuesday.",
  url: "https://linear.app/acme/issue/ENG-" + number,
  createdAt: "2026-01-02T09:00:00.000Z",
  updatedAt: "2026-01-05T09:00:00.000Z",
  priorityLabel: "High",
  state: { name: "In Progress" },
  team: { name: "Engineering" },
  project: null,
  assignee: { name: "Ada" },
  labels: { nodes: [{ name: "process" }, { name: "release" }] },
  comments: {
    nodes: [{ body: "Agreed in planning.", createdAt: "2026-01-03T10:00:00.000Z", user: { name: "Grace" } }],
  },
  ...extra,
});

test("the built Linear component pages through issues and keeps what was decided under each", async () => {
  const requests = [];
  let team;
  let reply = (request) =>
    json({
      data: {
        issues: request.body.variables.after
          ? { nodes: [issue(2, { description: null, comments: { nodes: [] } })], pageInfo: { hasNextPage: false, endCursor: null } }
          : { nodes: [issue(1)], pageInfo: { hasNextPage: true, endCursor: "page-2" } },
      },
    });
  const invoke = await loadPlugin(import.meta.url, {
    configuration(name) {
      assert.equal(name, "team");
      return team;
    },
    secret(name) {
      assert.equal(name, "api_key");
      return "fixture-only";
    },
    request(input) {
      const request = sent(input);
      requests.push(request);
      return reply(request);
    },
  });

  const first = invoke("source.pull", { cursor: null });
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].url, "https://api.linear.app/graphql");
  assert.equal(requests[0].headers.get("authorization"), "fixture-only");
  assert.deepEqual(requests[0].body.variables, { after: null, filter: {} });
  assert.equal(first.nextCursor, "page-2");
  assert.deepEqual(first.documents, [
    {
      externalId: "issue-1",
      title: "ENG-1 Adopt weekly releases",
      content:
        "**Status:** In Progress · **Team:** Engineering · **Assignee:** Ada · **Priority:** High · **Labels:** process, release" +
        "\n\nWe ship every Tuesday." +
        "\n\n## Comments\n\n**Grace** (2026-01-03T10:00:00.000Z):\n\nAgreed in planning.",
      url: "https://linear.app/acme/issue/ENG-1",
      updatedAt: "2026-01-05T09:00:00.000Z",
      createdAt: "2026-01-02T09:00:00.000Z",
      metadata: { identifier: "ENG-1", state: "In Progress", team: "Engineering" },
    },
  ]);

  // The next call carries Linear's cursor, and one team's key narrows the import.
  team = " eng ";
  const last = invoke("source.pull", { cursor: first.nextCursor });
  assert.deepEqual(requests[1].body.variables, {
    after: "page-2",
    filter: { team: { key: { eqIgnoreCase: "eng" } } },
  });
  assert.equal(last.nextCursor, null);
  assert.equal(last.documents[0].externalId, "issue-2");
  assert.doesNotMatch(last.documents[0].content, /Comments/);

  reply = () => json({}, 401);
  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Linear returned HTTP 401."));
  reply = () => json({ errors: [{ message: "Authentication required" }] });
  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Linear rejected the request."));
  assert.throws(() => invoke("chat.complete", {}), failsWith("Unsupported capability."));
});
