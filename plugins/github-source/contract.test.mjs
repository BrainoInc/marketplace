import assert from "node:assert/strict";
import { test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

const issue = (number, extra = {}) => ({
  id: "I_issue" + number,
  number,
  title: "Adopt weekly releases",
  body: "We ship every Tuesday.\n",
  url: "https://github.com/acme/handbook/issues/" + number,
  state: "CLOSED",
  stateReason: "NOT_PLANNED",
  createdAt: "2026-01-02T09:00:00Z",
  updatedAt: "2026-01-05T09:00:00Z",
  author: { login: "ada" },
  assignees: { nodes: [{ login: "grace" }, { login: "linus" }] },
  labels: { nodes: [{ name: "process" }, { name: "release" }] },
  comments: {
    totalCount: 1,
    nodes: [{ body: "Agreed in planning.", createdAt: "2026-01-03T10:00:00Z", author: { login: "grace" } }],
  },
  ...extra,
});

const discussion = (number, extra = {}) => ({
  id: "D_discussion" + number,
  number,
  title: "Which queue do we standardise on?",
  body: "Three teams run three queues.",
  url: "https://github.com/acme/handbook/discussions/" + number,
  createdAt: "2026-02-01T09:00:00Z",
  updatedAt: "2026-02-04T09:00:00Z",
  category: { name: "Decisions" },
  author: { login: "linus" },
  answer: { body: "One queue: the managed one.", createdAt: "2026-02-03T08:00:00Z", author: { login: "ada" } },
  comments: {
    totalCount: 1,
    nodes: [{ body: "Costs are in the sheet.", createdAt: "2026-02-02T10:00:00Z", author: { login: "grace" } }],
  },
  ...extra,
});

const page = (nodes, endCursor = null) => ({ nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } });
const issues = (nodes, endCursor, hasDiscussionsEnabled = true) =>
  json({ data: { repository: { hasDiscussionsEnabled, issues: page(nodes, endCursor) } } });
const discussions = (nodes, endCursor) => json({ data: { repository: { discussions: page(nodes, endCursor) } } });
const files = (entries, name = "main") =>
  json({
    data: {
      repository: {
        id: "R_handbook",
        url: "https://github.com/acme/handbook",
        defaultBranchRef: { name, target: { history: { nodes: [{ committedDate: "2026-03-09T12:00:00Z" }] } } },
        object: entries && { entries },
      },
    },
  });

// The plugin behind a simulated Braino host: `reply` plays GitHub, and
// `requests` keeps what the plugin sent it.
async function plugin(configuration = { repository: "acme/handbook" }) {
  const github = { configuration, requests: [], reply: () => json({}, 500) };
  github.invoke = await loadPlugin(import.meta.url, {
    configuration: (name) => github.configuration[name],
    secret(name) {
      assert.equal(name, "token");
      return "fixture-only";
    },
    request(input) {
      const request = sent(input);
      github.requests.push(request);
      return github.reply(request);
    },
  });
  return github;
}

// Which of the three questions a request asks, by the name of its query.
const asked = (request) => request.body.query.match(/^query (\w+)\(/)[1];

test("the first pull asks GitHub for the repository's oldest issues and writes each up with its comments", async () => {
  const github = await plugin({ repository: " acme/handbook " });
  github.reply = () => issues([issue(12)], "Y3Vyc29yOjEy");

  const first = github.invoke("source.pull", { cursor: null });

  const [request] = github.requests;
  assert.equal(github.requests.length, 1);
  assert.equal(request.method, "POST");
  assert.equal(request.url, "https://api.github.com/graphql");
  assert.equal(request.headers.get("authorization"), "Bearer fixture-only");
  assert.equal(request.headers.get("content-type"), "application/json");
  assert.equal(request.headers.get("user-agent"), "braino-github-source");
  assert.deepEqual(request.body.variables, { owner: "acme", name: "handbook", after: null });
  assert.match(request.body.query, /issues\(first: 20, after: \$after, orderBy: \{field: CREATED_AT, direction: ASC\}\)/);
  // The repository travels as variables, never inside the query text.
  assert.doesNotMatch(request.body.query, /acme|handbook/);
  assert.equal(first.nextCursor, "issues:Y3Vyc29yOjEy");
  assert.deepEqual(first.documents, [
    {
      externalId: "I_issue12",
      title: "#12 Adopt weekly releases",
      content:
        "**Status:** Closed (not planned) · **Author:** ada · **Assignees:** grace, linus · **Labels:** process, release" +
        "\n\nWe ship every Tuesday." +
        "\n\n## Comments\n\n**grace** (2026-01-03T10:00:00Z):\n\nAgreed in planning.",
      url: "https://github.com/acme/handbook/issues/12",
      updatedAt: "2026-01-05T09:00:00Z",
      createdAt: "2026-01-02T09:00:00Z",
      metadata: { kind: "issue", repository: "acme/handbook", number: 12, state: "CLOSED" },
    },
  ]);
});

test("an issue with no body, a deleted author and more comments than were fetched says so plainly", async () => {
  const github = await plugin();
  const bare = issue(3, {
    body: "",
    state: "OPEN",
    stateReason: null,
    author: null,
    assignees: { nodes: [] },
    labels: { nodes: [] },
    comments: {
      totalCount: 57,
      nodes: [
        { body: "  ", createdAt: "2026-01-03T10:00:00Z", author: { login: "grace" } },
        { body: "Second thought.", createdAt: "2026-01-04T10:00:00Z", author: null },
      ],
    },
  });
  github.reply = () => issues([bare, issue(4, { comments: { totalCount: 0, nodes: [] } })], null, false);

  const { documents } = github.invoke("source.pull", { cursor: null });

  assert.equal(
    documents[0].content,
    "**Status:** Open · **Author:** ghost" +
      "\n\n## Comments\n\n**ghost** (2026-01-04T10:00:00Z):\n\nSecond thought." +
      "\n\n_The first 2 of 57 comments._",
  );
  assert.doesNotMatch(documents[1].content, /Comments|comments/);
});

test("a sync pages through the issues, then the discussions, then the decision records, and ends", async () => {
  const github = await plugin({ repository: "acme/handbook", adr_path: "docs/adr" });
  github.reply = (request) => {
    const { after } = request.body.variables;
    if (asked(request) === "Issues") return after ? issues([issue(2)], null) : issues([issue(1)], "issue-page-2");
    if (asked(request) === "Discussions")
      return after ? discussions([discussion(8)], null) : discussions([discussion(7)], "discussion-page-2");
    return files([{ name: "0001-queue.md", path: "docs/adr/0001-queue.md", object: { text: "# Use one queue", isTruncated: false } }]);
  };

  const cursors = [null];
  const externalIds = [];
  while (cursors.length === 1 || cursors.at(-1) !== null) {
    const pulled = github.invoke("source.pull", { cursor: cursors.at(-1) });
    externalIds.push(...pulled.documents.map((document) => document.externalId));
    cursors.push(pulled.nextCursor);
  }

  assert.deepEqual(cursors, [null, "issues:issue-page-2", "discussions", "discussions:discussion-page-2", "files", null]);
  assert.deepEqual(
    github.requests.map((request) => [asked(request), request.body.variables.after]),
    [
      ["Issues", null],
      ["Issues", "issue-page-2"],
      ["Discussions", null],
      ["Discussions", "discussion-page-2"],
      ["Files", undefined],
    ],
  );
  assert.deepEqual(externalIds, [
    "I_issue1",
    "I_issue2",
    "D_discussion7",
    "D_discussion8",
    "R_handbook:docs/adr/0001-queue.md",
  ]);
});

test("a sync with no folder of decision records ends after the discussions", async () => {
  const github = await plugin();
  github.reply = (request) => (asked(request) === "Issues" ? issues([], null) : discussions([], null));

  assert.deepEqual(github.invoke("source.pull", { cursor: null }), { documents: [], nextCursor: "discussions" });
  assert.deepEqual(github.invoke("source.pull", { cursor: "discussions" }), { documents: [], nextCursor: null });
});

test("a discussion keeps its category, its accepted answer and its comments", async () => {
  const github = await plugin();
  github.reply = () => discussions([discussion(7), discussion(9, { answer: null, author: null })], null);

  const { documents } = github.invoke("source.pull", { cursor: "discussions" });

  assert.deepEqual(github.requests[0].body.variables, { owner: "acme", name: "handbook", after: null });
  assert.match(
    github.requests[0].body.query,
    /discussions\(first: 20, after: \$after, orderBy: \{field: CREATED_AT, direction: ASC\}\)/,
  );
  assert.deepEqual(documents[0], {
    externalId: "D_discussion7",
    title: "Discussion #7 Which queue do we standardise on?",
    content:
      "**Category:** Decisions · **Author:** linus" +
      "\n\nThree teams run three queues." +
      "\n\n## Answer\n\n**ada** (2026-02-03T08:00:00Z):\n\nOne queue: the managed one." +
      "\n\n## Comments\n\n**grace** (2026-02-02T10:00:00Z):\n\nCosts are in the sheet.",
    url: "https://github.com/acme/handbook/discussions/7",
    updatedAt: "2026-02-04T09:00:00Z",
    createdAt: "2026-02-01T09:00:00Z",
    metadata: { kind: "discussion", repository: "acme/handbook", number: 7, category: "Decisions" },
  });
  assert.match(documents[1].content, /^\*\*Category:\*\* Decisions · \*\*Author:\*\* ghost\n\n/);
  assert.doesNotMatch(documents[1].content, /## Answer/);
});

test("a repository with discussions switched off is never asked for them", async () => {
  const github = await plugin();
  github.reply = () => issues([issue(1)], null, false);

  const only = github.invoke("source.pull", { cursor: null });
  assert.equal(only.documents.length, 1);
  assert.equal(only.nextCursor, null);

  // With a folder of decision records set, the sync goes straight on to it.
  github.configuration = { repository: "acme/handbook", adr_path: "docs/adr" };
  assert.equal(github.invoke("source.pull", { cursor: null }).nextCursor, "files");
  assert.deepEqual(github.requests.map(asked), ["Issues", "Issues"]);
});

test("each markdown file directly inside the folder of decision records becomes a document", async () => {
  const github = await plugin({ repository: "acme/handbook", adr_path: " /docs/Decision Records/ " });
  github.reply = () =>
    files(
      [
        { name: "0001-queue.md", path: "docs/Decision Records/0001-queue.md", object: { text: "Status: accepted\n\n# Use one queue \n\nWe run the managed one.", isTruncated: false } },
        { name: "NOTES #2.MD", path: "docs/Decision Records/NOTES #2.MD", object: { text: "No heading here.", isTruncated: true } },
        { name: "empty.md", path: "docs/Decision Records/empty.md", object: { text: " \n", isTruncated: false } },
        { name: "diagram.md", path: "docs/Decision Records/diagram.md", object: { text: null, isTruncated: false } },
        { name: "readme.txt", path: "docs/Decision Records/readme.txt", object: { text: "# Not markdown", isTruncated: false } },
        { name: "archive.md", path: "docs/Decision Records/archive.md", object: {} },
      ],
      "release/2026 Q1",
    );

  const pulled = github.invoke("source.pull", { cursor: "files" });

  assert.equal(asked(github.requests[0]), "Files");
  assert.deepEqual(github.requests[0].body.variables, {
    owner: "acme",
    name: "handbook",
    expression: "HEAD:docs/Decision Records",
    path: "docs/Decision Records",
  });
  assert.doesNotMatch(github.requests[0].body.query, /Decision Records/);
  assert.deepEqual(pulled, {
    documents: [
      {
        externalId: "R_handbook:docs/Decision Records/0001-queue.md",
        title: "Use one queue",
        content: "Status: accepted\n\n# Use one queue \n\nWe run the managed one.",
        url: "https://github.com/acme/handbook/blob/release/2026%20Q1/docs/Decision%20Records/0001-queue.md",
        updatedAt: "2026-03-09T12:00:00Z",
        metadata: { kind: "file", repository: "acme/handbook", path: "docs/Decision Records/0001-queue.md", truncated: false },
      },
      {
        externalId: "R_handbook:docs/Decision Records/NOTES #2.MD",
        title: "NOTES #2.MD",
        content: "No heading here.",
        url: "https://github.com/acme/handbook/blob/release/2026%20Q1/docs/Decision%20Records/NOTES%20%232.MD",
        updatedAt: "2026-03-09T12:00:00Z",
        metadata: { kind: "file", repository: "acme/handbook", path: "docs/Decision Records/NOTES #2.MD", truncated: true },
      },
    ],
    nextCursor: null,
  });
});

test("a folder of decision records that the repository does not have fails the sync with a fixed message", async () => {
  const github = await plugin({ repository: "acme/handbook", adr_path: "docs/adr" });
  github.reply = () => files(null);

  assert.throws(
    () => github.invoke("source.pull", { cursor: "files" }),
    failsWith("GitHub has no folder of decision records at the configured path."),
  );
});

test("a repository that is not owner/name is refused before anything is sent", async () => {
  const github = await plugin();
  const refused = failsWith("Set the repository as owner/name, for example octocat/hello-world.");
  for (const repository of [
    undefined,
    "",
    "handbook",
    "acme/",
    "/handbook",
    "acme/hand book",
    "acme/handbook/issues",
    "https://github.com/acme/handbook",
    "acme/..",
    'acme/handbook"){id}',
    "acme/" + "a".repeat(101),
  ]) {
    github.configuration = { repository };
    assert.throws(() => github.invoke("source.pull", { cursor: null }), refused, String(repository));
  }
  assert.equal(github.requests.length, 0);
});

test("a folder of decision records that could leave the repository is refused before anything is sent", async () => {
  const github = await plugin();
  const refused = failsWith(
    "Set the folder of decision records as a path inside the repository, for example docs/adr.",
  );
  for (const adr_path of ["docs/../../secrets", "docs//adr", "docs/adr?ref=x", "HEAD:docs", "docs\\adr"]) {
    github.configuration = { repository: "acme/handbook", adr_path };
    assert.throws(() => github.invoke("source.pull", { cursor: null }), refused, adr_path);
  }
  assert.equal(github.requests.length, 0);
});

test("a failure at GitHub is reported by a fixed message that never repeats what GitHub said", async () => {
  const github = await plugin();
  const pull = () => github.invoke("source.pull", { cursor: null });

  github.reply = () => json({ message: "Bad credentials for fixture-only" }, 401);
  assert.throws(pull, failsWith("GitHub returned HTTP 401."));

  github.reply = () => json({ data: null, errors: [{ type: "FORBIDDEN", message: "Resource not accessible" }] });
  assert.throws(pull, failsWith("GitHub rejected the request."));

  github.reply = () =>
    json({ data: { repository: null }, errors: [{ type: "NOT_FOUND", path: ["repository"], message: "Could not resolve" }] });
  assert.throws(pull, failsWith("GitHub could not find the repository, or the token cannot read it."));

  github.reply = () => json({ data: { repository: null } });
  assert.throws(pull, failsWith("Invalid GitHub response."));

  github.reply = () => ({ status: 200, headers: [], body: new TextEncoder().encode("<html>") });
  assert.throws(pull, failsWith("Invalid GitHub response."));
});

test("a cursor the plugin did not hand out, and any capability but source.pull, are refused", async () => {
  const github = await plugin();

  assert.throws(() => github.invoke("source.pull", { cursor: "pulls:abc" }), failsWith("Invalid cursor."));
  assert.throws(() => github.invoke("source.pull", { cursor: "files:abc" }), failsWith("Invalid cursor."));
  assert.throws(() => github.invoke("chat.complete", {}), failsWith("Unsupported capability."));
  assert.equal(github.requests.length, 0);
});
