import assert from "node:assert/strict";
import { test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

// Atlassian Document Format, as Jira Cloud's v3 API sends rich text.
const doc = (...content) => ({ type: "doc", version: 1, content });
const paragraph = (...content) => ({ type: "paragraph", content });
const words = (text, ...marks) => ({ type: "text", text, ...(marks.length ? { marks } : {}) });
const item = (...content) => ({ type: "listItem", content });
const cell = (type, text) => ({ type, content: [paragraph(words(text))] });

const issue = (number, fields = {}) => ({
  expand: "",
  id: String(10000 + number),
  key: "ENG-" + number,
  self: "https://acme.atlassian.net/rest/api/3/issue/" + (10000 + number),
  fields: {
    summary: "Adopt weekly releases",
    description: doc(paragraph(words("We ship every Tuesday."))),
    status: { name: "In Progress" },
    issuetype: { name: "Task" },
    project: { key: "ENG", name: "Engineering" },
    assignee: { displayName: "Ada" },
    reporter: { displayName: "Grace" },
    priority: { name: "High" },
    labels: ["process", "release"],
    comment: {
      comments: [
        {
          id: "501",
          author: { displayName: "Grace" },
          body: doc(paragraph(words("Agreed in planning."))),
          created: "2026-01-03T10:00:00.000+0000",
        },
      ],
      maxResults: 1,
      total: 1,
      startAt: 0,
    },
    created: "2026-01-02T09:00:00.000+0000",
    updated: "2026-01-05T20:00:00.000+1100",
    ...fields,
  },
});

const facts =
  "**Status:** In Progress · **Type:** Task · **Project:** Engineering · **Assignee:** Ada · **Reporter:** Grace · **Priority:** High · **Labels:** process, release";

const basic = (email, token) => "Basic " + Buffer.from(email + ":" + token).toString("base64");

// The built component behind a simulated host. Settings, secrets and Jira's
// reply stay changeable on the returned object; every request is recorded.
async function connect(settings = {}) {
  const jira = {
    site: "acme.atlassian.net",
    project: undefined,
    email: "ada@acme.test",
    token: "fixture-only",
    requests: [],
    reply: () => json({ issues: [issue(1)], isLast: true }),
    ...settings,
  };
  jira.invoke = await loadPlugin(import.meta.url, {
    configuration(name) {
      assert.ok(["site", "project"].includes(name), "unexpected setting " + name);
      return jira[name];
    },
    secret(name) {
      assert.ok(["email", "api_token"].includes(name), "unexpected secret " + name);
      return name === "email" ? jira.email : jira.token;
    },
    request(input) {
      const request = sent(input);
      jira.requests.push(request);
      return jira.reply(request);
    },
  });
  return jira;
}

test("the built Jira component pages through issues by Jira's page token and keeps what was decided under each", async () => {
  const jira = await connect({
    reply: (request) =>
      json(
        request.body.nextPageToken
          ? { issues: [issue(2, { description: null, comment: { comments: [], total: 0 } })] }
          : { issues: [issue(1)], nextPageToken: "page-2", isLast: false },
      ),
  });

  const first = jira.invoke("source.pull", { cursor: null });
  assert.equal(jira.requests[0].method, "POST");
  assert.equal(jira.requests[0].url, "https://acme.atlassian.net/rest/api/3/search/jql");
  assert.equal(jira.requests[0].headers.get("authorization"), basic("ada@acme.test", "fixture-only"));
  assert.equal(jira.requests[0].headers.get("accept"), "application/json");
  assert.equal(jira.requests[0].headers.get("content-type"), "application/json");
  assert.deepEqual(jira.requests[0].body, {
    jql: "project is not EMPTY ORDER BY created ASC",
    fields: [
      "summary",
      "description",
      "status",
      "issuetype",
      "project",
      "assignee",
      "reporter",
      "priority",
      "labels",
      "comment",
      "created",
      "updated",
    ],
    maxResults: 25,
  });
  assert.equal(first.nextCursor, "page-2");
  assert.deepEqual(first.documents, [
    {
      externalId: "10001",
      title: "ENG-1 Adopt weekly releases",
      content:
        facts +
        "\n\nWe ship every Tuesday." +
        "\n\n## Comments\n\n**Grace** (2026-01-03T10:00:00.000+00:00):\n\nAgreed in planning.",
      url: "https://acme.atlassian.net/browse/ENG-1",
      updatedAt: "2026-01-05T20:00:00.000+11:00",
      createdAt: "2026-01-02T09:00:00.000+00:00",
      metadata: { key: "ENG-1", status: "In Progress", type: "Task", project: "ENG" },
    },
  ]);

  // The next call hands Jira's token back with the same search; a page without one is the last.
  const last = jira.invoke("source.pull", { cursor: first.nextCursor });
  assert.equal(jira.requests.length, 2);
  assert.deepEqual(jira.requests[1].body, { ...jira.requests[0].body, nextPageToken: "page-2" });
  assert.equal(last.nextCursor, null);
  assert.deepEqual(
    last.documents.map((document) => [document.externalId, document.title, document.content]),
    [["10002", "ENG-2 Adopt weekly releases", facts]],
  );
});

test("a description in Atlassian Document Format becomes readable markdown", async () => {
  const description = doc(
    { type: "heading", attrs: { level: 2 }, content: [words("Decision")] },
    paragraph(
      words("Ship "),
      words("weekly", { type: "strong" }),
      words(" per "),
      words("the release plan", { type: "link", attrs: { href: "https://acme.example/plan" } }),
      words(", run "),
      words("make release", { type: "code" }),
      words(" "),
      { type: "emoji", attrs: { shortName: ":rocket:", text: "🚀" } },
      { type: "hardBreak" },
      words("Owner: "),
      { type: "mention", attrs: { id: "5b10a2844c20165700ede21g", text: "@Ada Lovelace" } },
      words(" by "),
      { type: "date", attrs: { timestamp: "1767571200000" } },
      words(" "),
      { type: "status", attrs: { text: "AT RISK", color: "red" } },
    ),
    {
      type: "bulletList",
      content: [
        item(paragraph(words("Freeze on Monday")), {
          type: "bulletList",
          content: [item(paragraph(words("Hotfixes excepted")))],
        }),
        item(paragraph(words("Release on Tuesday"))),
      ],
    },
    {
      type: "orderedList",
      attrs: { order: 3 },
      content: [item(paragraph(words("Tag"))), item(paragraph(words("Deploy")))],
    },
    {
      type: "taskList",
      attrs: { localId: "list" },
      content: [
        { type: "taskItem", attrs: { localId: "a", state: "DONE" }, content: [words("Write the runbook")] },
        { type: "taskItem", attrs: { localId: "b", state: "TODO" }, content: [words("Tell support")] },
      ],
    },
    { type: "codeBlock", attrs: { language: "sh" }, content: [words("git tag v1\n  git push --tags")] },
    { type: "blockquote", content: [paragraph(words("No Friday releases."))] },
    { type: "panel", attrs: { panelType: "info" }, content: [paragraph(words("Applies to the web app."))] },
    { type: "rule" },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", "Day"), cell("tableHeader", "Step")] },
        { type: "tableRow", content: [cell("tableCell", "Tuesday"), cell("tableCell", "Release | announce")] },
      ],
    },
    {
      type: "mediaSingle",
      attrs: { layout: "center" },
      content: [{ type: "media", attrs: { id: "file-1", type: "file", collection: "attachments" } }],
    },
    paragraph({ type: "inlineCard", attrs: { url: "https://acme.atlassian.net/browse/ENG-9" } }),
  );
  const jira = await connect({
    reply: () => json({ issues: [issue(1, { description, comment: { comments: [] } })], isLast: true }),
  });

  assert.equal(
    jira.invoke("source.pull", { cursor: null }).documents[0].content,
    [
      facts,
      "## Decision",
      "Ship weekly per [the release plan](https://acme.example/plan), run `make release` 🚀\nOwner: @Ada Lovelace by 2026-01-05 AT RISK",
      "- Freeze on Monday\n  - Hotfixes excepted\n- Release on Tuesday",
      "3. Tag\n4. Deploy",
      "- [x] Write the runbook\n- [ ] Tell support",
      "```sh\ngit tag v1\n  git push --tags\n```",
      "> No Friday releases.",
      "Applies to the web app.",
      "---",
      "| Day | Step |\n| --- | --- |\n| Tuesday | Release \\| announce |",
      "https://acme.atlassian.net/browse/ENG-9",
    ].join("\n\n"),
  );
});

test("comments are kept in order with their author and time, and empty ones are left out", async () => {
  const comments = [
    { author: { displayName: "Ada" }, body: doc(paragraph()), created: "2026-01-03T09:00:00.000+0000" },
    {
      author: { displayName: "Grace" },
      body: doc(paragraph(words("Agreed.")), paragraph(words("Starting next sprint."))),
      created: "2026-01-03T10:00:00.000-0530",
    },
    // A plain-text body and no author, as an automation might leave.
    { body: "Moved to In Progress.", created: "2026-01-04T08:30:00.000Z" },
  ];
  const expected =
    facts +
    "\n\nPlain text description." +
    "\n\n## Comments" +
    "\n\n**Grace** (2026-01-03T10:00:00.000-05:30):\n\nAgreed.\n\nStarting next sprint." +
    "\n\n**Jira** (2026-01-04T08:30:00.000Z):\n\nMoved to In Progress.";
  const jira = await connect();

  // Jira sends comments as a page object; its documented example shows a bare list. Both read the same.
  for (const comment of [{ comments, maxResults: 3, total: 3, startAt: 0 }, comments]) {
    jira.reply = () =>
      json({ issues: [issue(1, { description: " Plain text description. ", comment })], isLast: true });
    assert.equal(jira.invoke("source.pull", { cursor: null }).documents[0].content, expected);
  }
});

test("an issue with nothing but a summary is imported under its title", async () => {
  const jira = await connect({
    reply: () =>
      json({
        issues: [
          {
            id: "10003",
            key: "OPS_2-7",
            fields: {
              summary: " Rotate the signing key ",
              description: null,
              assignee: null,
              priority: null,
              labels: [],
              created: "2026-02-01T00:00:00.000+0000",
              updated: "2026-02-01T00:00:00.000+0000",
            },
          },
        ],
      }),
  });

  assert.deepEqual(jira.invoke("source.pull", { cursor: null }), {
    documents: [
      {
        externalId: "10003",
        title: "OPS_2-7 Rotate the signing key",
        content: "OPS_2-7 Rotate the signing key",
        url: "https://acme.atlassian.net/browse/OPS_2-7",
        updatedAt: "2026-02-01T00:00:00.000+00:00",
        createdAt: "2026-02-01T00:00:00.000+00:00",
        metadata: { key: "OPS_2-7", status: null, type: null, project: null },
      },
    ],
    nextCursor: null,
  });
});

test("a project key narrows the search to that project", async () => {
  const jira = await connect({ project: " eng_2 " });

  jira.invoke("source.pull", { cursor: null });
  assert.equal(jira.requests[0].body.jql, 'project = "ENG_2" ORDER BY created ASC');
});

test("a project key that could rewrite the search is refused before anything is sent", async () => {
  const jira = await connect();

  for (const project of ['ENG" OR project = "OPS', "ENG OPS", "ENG-1", "ENG;", "9LIVES", "ÉNG"]) {
    jira.project = project;
    assert.throws(() => jira.invoke("source.pull", { cursor: null }), failsWith("Invalid Jira project key."), project);
  }
  assert.equal(jira.requests.length, 0);
});

test("the site is accepted as a name, a hostname or a pasted address", async () => {
  const jira = await connect();

  for (const site of [
    "acme",
    "acme.atlassian.net",
    "https://acme.atlassian.net",
    "https://acme.atlassian.net/jira/software/projects/ENG/boards/1",
    "http://acme.atlassian.net/",
    "  ACME.Atlassian.net  ",
  ]) {
    jira.site = site;
    const pulled = jira.invoke("source.pull", { cursor: null });
    assert.equal(jira.requests.at(-1).url, "https://acme.atlassian.net/rest/api/3/search/jql", site);
    assert.equal(pulled.documents[0].url, "https://acme.atlassian.net/browse/ENG-1", site);
  }
});

test("a site that is not one atlassian.net name is refused before anything is sent", async () => {
  const jira = await connect();

  for (const site of [
    undefined,
    "",
    "acme.example.com",
    "https://evil.example/acme.atlassian.net",
    "acme.atlassian.net.evil.example",
    "evil.example#.atlassian.net",
    "acme.atlassian.net:8443",
    "ada@acme",
    "ac me",
    "-acme",
    "acme?x=1",
    "a".repeat(64),
  ]) {
    jira.site = site;
    assert.throws(
      () => jira.invoke("source.pull", { cursor: null }),
      failsWith("Invalid Jira site: enter a name like acme.atlassian.net."),
      String(site),
    );
  }
  assert.equal(jira.requests.length, 0);
});

test("the email and API token are sent as Basic credentials, whatever their length", async () => {
  const jira = await connect();

  // Three lengths in a row cover every base64 padding.
  for (const email of ["ada@acme.test", "adab@acme.test", "adabc@acme.test"]) {
    jira.email = email;
    jira.invoke("source.pull", { cursor: null });
    assert.equal(jira.requests.at(-1).headers.get("authorization"), basic(email, "fixture-only"));
  }
});

test("a failure is reported in fixed words, never in Jira's own", async () => {
  const jira = await connect();
  const pull = () => jira.invoke("source.pull", { cursor: null });

  jira.reply = () => json({ errorMessages: ["The token for ada@acme.test has expired"] }, 401);
  assert.throws(pull, failsWith("Jira returned HTTP 401."));
  jira.reply = () => json({ errorMessages: ["Unbounded JQL queries are not allowed here."] }, 400);
  assert.throws(pull, failsWith("Jira returned HTTP 400."));
  jira.reply = () => ({ status: 200, headers: [], body: new TextEncoder().encode("<html>Log in</html>") });
  assert.throws(pull, failsWith("Invalid Jira response."));
  jira.reply = () => json({ errorMessages: [] });
  assert.throws(pull, failsWith("Invalid Jira issues."));
  // More pages promised, but no token to ask for them: stopping here would drop issues silently.
  jira.reply = () => json({ issues: [issue(1)], isLast: false });
  assert.throws(pull, failsWith("Missing Jira page token."));
  jira.reply = () => json({ issues: [issue(1, { updated: null })], isLast: true });
  assert.throws(pull, failsWith("Missing Jira field: updated"));
  jira.reply = () => json({ issues: [{ ...issue(1), key: "ENG-1/../../admin" }], isLast: true });
  assert.throws(pull, failsWith("Invalid Jira issue key."));
});

test("capabilities other than source.pull are refused", async () => {
  const jira = await connect();

  assert.throws(() => jira.invoke("chat.complete", {}), failsWith("Unsupported capability."));
  assert.equal(jira.requests.length, 0);
});
