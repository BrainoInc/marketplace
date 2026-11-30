import assert from "node:assert/strict";
import { test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

const page = (number, extra = {}) => ({
  id: String(1000 + number),
  type: "page",
  status: "current",
  title: "Release cadence " + number,
  space: { key: "ENG", name: "Engineering" },
  history: { latest: true, createdDate: "2026-01-02T09:00:00.000Z" },
  version: { when: "2026-01-05T09:00:00.000Z", number: 3, minorEdit: false },
  body: { storage: { value: "<p>We ship every Tuesday.</p>", representation: "storage" } },
  _links: { webui: "/spaces/ENG/pages/" + (1000 + number) + "/Release+cadence", self: "https://ignored.example/rest" },
  ...extra,
});

const results = (pages, next) => ({
  results: pages,
  start: 0,
  limit: 25,
  size: pages.length,
  _links: { base: "https://acme.atlassian.net/wiki", context: "/wiki", ...(next ? { next } : {}) },
});

// A Confluence site behind the simulated host: `settings` and `reply` can be
// changed between calls, and `requests` and `secrets` record what the plugin did.
async function confluence(settings = { site: "acme.atlassian.net" }) {
  const site = {
    settings,
    credentials: { email: "ada@example.com", api_token: "fixture-only" },
    requests: [],
    secrets: [],
    reply: () => json(results([page(1)])),
  };
  site.invoke = await loadPlugin(import.meta.url, {
    configuration(name) {
      assert.ok(name === "site" || name === "space", "unexpected configuration: " + name);
      return site.settings[name];
    },
    secret(name) {
      site.secrets.push(name);
      return site.credentials[name];
    },
    request(input) {
      const request = sent(input);
      site.requests.push(request);
      return site.reply(request);
    },
  });
  return site;
}

const query = (request) => Object.fromEntries(new URL(request.url).searchParams);

test("the built Confluence component pages through current pages with their body, dates and web link", async () => {
  const site = await confluence();
  site.reply = (request) =>
    query(request).cursor
      ? json(
          results([
            page(2, { body: { storage: { value: "" } }, history: undefined }),
            page(3, { status: "archived" }),
            page(4, { type: "blogpost" }),
          ]),
        )
      : json(results([page(1)], "/rest/api/content/search?cql=type=page&limit=25&cursor=_f_NTA%3D_sa_WyJcdDEi%2B%2FXQ%3D%3D"));

  const first = site.invoke("source.pull", { cursor: null });
  assert.equal(site.requests[0].method, "GET");
  assert.equal(
    site.requests[0].url,
    "https://acme.atlassian.net/wiki/rest/api/content/search?cql=type%3Dpage&expand=body.storage%2Cversion%2Cspace%2Chistory&limit=25",
  );
  // base64("ada@example.com:fixture-only")
  assert.equal(site.requests[0].headers.get("authorization"), "Basic YWRhQGV4YW1wbGUuY29tOmZpeHR1cmUtb25seQ==");
  assert.equal(site.requests[0].headers.get("accept"), "application/json");
  assert.equal(site.requests[0].body, undefined);
  assert.deepEqual(site.secrets, ["email", "api_token"]);
  assert.deepEqual(first.documents, [
    {
      externalId: "1001",
      title: "Release cadence 1",
      content: "We ship every Tuesday.",
      url: "https://acme.atlassian.net/wiki/spaces/ENG/pages/1001/Release+cadence",
      updatedAt: "2026-01-05T09:00:00.000Z",
      createdAt: "2026-01-02T09:00:00.000Z",
      metadata: { space: "ENG", spaceName: "Engineering", version: 3 },
    },
  ]);
  // Only the cursor is taken from Confluence's next link, decoded.
  assert.equal(first.nextCursor, "_f_NTA=_sa_WyJcdDEi+/XQ==");

  const last = site.invoke("source.pull", { cursor: first.nextCursor });
  assert.equal(
    site.requests[1].url,
    "https://acme.atlassian.net/wiki/rest/api/content/search?cql=type%3Dpage&expand=body.storage%2Cversion%2Cspace%2Chistory&limit=25&cursor=_f_NTA%3D_sa_WyJcdDEi%2B%2FXQ%3D%3D",
  );
  assert.equal(last.nextCursor, null);
  // An empty page keeps its title as content; archived pages and blog posts are left out.
  assert.deepEqual(last.documents, [
    {
      externalId: "1002",
      title: "Release cadence 2",
      content: "Release cadence 2",
      url: "https://acme.atlassian.net/wiki/spaces/ENG/pages/1002/Release+cadence",
      updatedAt: "2026-01-05T09:00:00.000Z",
      metadata: { space: "ENG", spaceName: "Engineering", version: 3 },
    },
  ]);
});

test("a page's storage format becomes headings, list lines, table cell lines and fenced code", async () => {
  const site = await confluence();
  const storage =
    "<h1>Release cadence</h1>\n" +
    "<p>We ship <strong>every</strong> Tuesday&nbsp;&mdash; no exceptions &amp; no &lt;hotfix&gt; Fridays.</p>\n" +
    "<ul><li><p>Freeze on Monday</p></li><li><p>Ship on Tuesday</p><ul><li>Notify support</li></ul></li></ul>\n" +
    "<ol><li>Tag</li><li>Deploy</li></ol>\n" +
    "<h2>Owners</h2>" +
    "<table><tbody><tr><th><p>Owner</p></th><th><p>Status</p></th></tr>" +
    '<tr><td><p>Ada</p></td><td><p><ac:structured-macro ac:name="status" ac:schema-version="1">' +
    '<ac:parameter ac:name="colour">Green</ac:parameter><ac:parameter ac:name="title">Decided</ac:parameter>' +
    "</ac:structured-macro></p></td></tr></tbody></table>\n" +
    '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">bash</ac:parameter>' +
    "<ac:plain-text-body><![CDATA[git tag v1 &&\n  git push <origin>]]></ac:plain-text-body></ac:structured-macro>\n" +
    "<ac:task-list><ac:task><ac:task-id>7</ac:task-id><ac:task-status>incomplete</ac:task-status>" +
    "<ac:task-body>Tell <em>sales</em></ac:task-body></ac:task></ac:task-list>" +
    '<p>See <ac:link><ri:page ri:content-title="Rollback &amp; recovery" /></ac:link> and ' +
    '<ac:link><ri:page ri:content-title="Hidden" /><ac:plain-text-link-body><![CDATA[the runbook]]></ac:plain-text-link-body></ac:link> ' +
    'by <time datetime="2026-02-01" />.<br />Questions&#63; Ask&#x20;<a href="https://example.com/a?b=1&amp;c=2">Grace</a> if 1 < 2 &unknown; holds.</p>' +
    '<!-- not shown --><p><ac:image><ri:attachment ri:filename="chart.png" /></ac:image></p><p />';
  site.reply = () => json(results([page(1, { body: { storage: { value: storage } } })]));

  assert.equal(
    site.invoke("source.pull", { cursor: null }).documents[0].content,
    [
      "# Release cadence",
      "",
      "We ship every Tuesday — no exceptions & no <hotfix> Fridays.",
      "",
      "- Freeze on Monday",
      "- Ship on Tuesday",
      "  - Notify support",
      "",
      "1. Tag",
      "2. Deploy",
      "",
      "## Owners",
      "",
      "Owner",
      "Status",
      "",
      "Ada",
      "Decided",
      "",
      "```",
      "git tag v1 &&",
      "  git push <origin>",
      "```",
      "",
      "- Tell sales",
      "",
      "See Rollback & recovery and the runbook by 2026-02-01.",
      "Questions? Ask Grace if 1 < 2 &unknown; holds.",
    ].join("\n"),
  );
});

test("a space key narrows the search to that space, and anything but a key is refused", async () => {
  const site = await confluence({ site: "acme", space: " ENG_2 " });
  site.invoke("source.pull", { cursor: "next page" });
  assert.deepEqual(query(site.requests[0]), {
    cql: 'type=page AND space="ENG_2"',
    expand: "body.storage,version,space,history",
    limit: "25",
    cursor: "next page",
  });
  assert.match(site.requests[0].url, /\?cql=type%3Dpage%20AND%20space%3D%22ENG_2%22&/);

  for (const space of ['ENG" OR type=blogpost OR space="X', "ENG&limit=1000", "~ada", "A B"]) {
    site.settings = { site: "acme", space };
    assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Invalid Confluence space key."));
  }
  assert.equal(site.requests.length, 1);
});

test("a site given as a name, a host or a pasted address reaches the same Atlassian site", async () => {
  const site = await confluence();
  for (const spelling of [
    "acme",
    "acme.atlassian.net",
    "  Acme.Atlassian.net ",
    "https://acme.atlassian.net",
    "https://acme.atlassian.net/wiki/spaces/ENG/overview?homepageId=1",
    "http://acme.atlassian.net/",
  ]) {
    site.settings = { site: spelling };
    const pulled = site.invoke("source.pull", { cursor: null });
    assert.equal(new URL(site.requests.at(-1).url).origin, "https://acme.atlassian.net", spelling);
    assert.equal(new URL(site.requests.at(-1).url).pathname, "/wiki/rest/api/content/search", spelling);
    assert.match(pulled.documents[0].url, /^https:\/\/acme\.atlassian\.net\/wiki\/spaces\/ENG\//, spelling);
  }
  assert.equal(site.requests.length, 6);
});

test("a site that is not one atlassian.net name is refused before any secret is read or request sent", async () => {
  const site = await confluence();
  for (const spelling of [
    undefined,
    "",
    "evil.example.com",
    "https://evil.example.com/acme.atlassian.net",
    "acme.atlassian.net.evil.example.com",
    "acme.atlassian.net@evil.example.com",
    "evil.example.com#.atlassian.net",
    "evil.example.com?.atlassian.net",
    "evil.example.com\\.atlassian.net",
    "a.b.atlassian.net",
    ".atlassian.net",
    "acme.atlassian.net:8443",
    "acme%2eevil.example.com",
    "-acme",
    "ac me",
  ]) {
    site.settings = { site: spelling };
    assert.throws(
      () => site.invoke("source.pull", { cursor: null }),
      failsWith("Set the Atlassian site to a name like acme.atlassian.net."),
      String(spelling),
    );
  }
  assert.deepEqual(site.requests, []);
  assert.deepEqual(site.secrets, []);
});

test("the Basic credential is the base64 of email:token whatever its length", async () => {
  const site = await confluence();
  for (const api_token of ["a", "ab", "abc", " pasted-with-spaces \n", "tökén/+~?"]) {
    site.credentials = { email: "ada@example.com", api_token };
    site.invoke("source.pull", { cursor: null });
    assert.equal(
      site.requests.at(-1).headers.get("authorization"),
      "Basic " + Buffer.from("ada@example.com:" + api_token.trim()).toString("base64"),
    );
  }
});

test("a failed or malformed reply is reported with a fixed message, never Confluence's own words", async () => {
  const site = await confluence();
  site.reply = () => json({ message: "token fixture-only is not valid for ada@example.com" }, 401);
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Confluence returned HTTP 401."));
  // Redirects are not followed, so an unknown site surfaces as its status.
  site.reply = () => json({}, 302);
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Confluence returned HTTP 302."));
  site.reply = () => ({ status: 200, headers: [], body: new TextEncoder().encode("<html>Log in</html>") });
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Invalid Confluence response."));
  site.reply = () => json({ message: "no results here" });
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Invalid Confluence results."));
  site.reply = () => json(results([page(1, { version: {} })]));
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Missing Confluence field: when"));
  site.reply = () => json(results([page(1, { body: {} })]));
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Missing Confluence field: body"));
  site.reply = () => json(results([page(1, { _links: { webui: "https://evil.example.com/page" } })]));
  assert.throws(() => site.invoke("source.pull", { cursor: null }), failsWith("Invalid Confluence page link."));
  // A next link that names no cursor cannot be followed, and is never fetched as given.
  site.reply = () => json(results([page(1)], "https://evil.example.com/rest/api/content/search?limit=25"));
  assert.throws(
    () => site.invoke("source.pull", { cursor: null }),
    failsWith("Missing Confluence pagination cursor."),
  );
  assert.ok(site.requests.every((request) => new URL(request.url).host === "acme.atlassian.net"));
});

test("any capability other than source.pull is refused without touching the site", async () => {
  const site = await confluence();
  assert.throws(() => site.invoke("chat.complete", {}), failsWith("Unsupported capability."));
  assert.throws(() => site.invoke("source.pull", "not an object"), failsWith("Invalid source.pull input."));
  assert.deepEqual(site.requests, []);
  assert.deepEqual(site.secrets, []);
});
