import assert from "node:assert/strict";
import { test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

const meeting = (number, extra = {}) => ({
  id: "meeting-" + number,
  title: "Release planning",
  dateString: "2024-02-29T16:30:00.000Z",
  date: 1709224200000,
  duration: 31.6,
  transcript_url: "https://app.fireflies.ai/view/meeting-" + number,
  organizer_email: "ada@acme.test",
  participants: ["ada@acme.test", "grace@acme.test"],
  is_live: false,
  summary: {
    overview: "The team agreed to ship every Tuesday.",
    shorthand_bullet: "- Weekly releases start in March\n- Grace owns the checklist",
    action_items: "**Grace**\nWrite the release checklist (12:40)",
    keywords: ["releases", "checklist"],
  },
  sentences: [
    { speaker_name: "Ada", text: "Let's ship every Tuesday." },
    { speaker_name: "Ada", text: "Any objections?" },
    { speaker_name: "Grace", text: "None from me." },
    { speaker_name: "Ada", text: "Then it's decided." },
  ],
  ...extra,
});

const meetings = (from, count) => Array.from({ length: count }, (_, index) => meeting(from + index));

// The meetings among a page's documents, leaving out their action items.
const meetingIds = (documents) =>
  documents.filter((document) => document.record.type === "meeting").map((document) => document.externalId);

// The built component behind a host whose Fireflies answers with `reply`.
async function fireflies(reply) {
  const requests = [];
  const invoke = await loadPlugin(import.meta.url, {
    configuration(name) {
      assert.fail("Read configuration " + name);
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
  return { invoke, requests };
}

const transcripts = (list) => () => json({ data: { transcripts: list } });

test("asks Fireflies for the first five meetings with the API key as a bearer token", async () => {
  const { invoke, requests } = await fireflies(transcripts([]));
  invoke("source.pull", { cursor: null });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].url, "https://api.fireflies.ai/graphql");
  assert.equal(requests[0].headers.get("authorization"), "Bearer fixture-only");
  assert.equal(requests[0].headers.get("content-type"), "application/json");
  assert.deepEqual(requests[0].body.variables, { limit: 5, skip: 0 });
  assert.match(requests[0].body.query, /transcripts\(limit: \$limit, skip: \$skip\)/);
});

test("imports a meeting as its facts, Fireflies' summary and one paragraph per speaker turn", async () => {
  const { invoke } = await fireflies(transcripts([meeting(1)]));

  assert.deepEqual(invoke("source.pull", { cursor: null }), {
    documents: [
      {
        externalId: "meeting-1",
        title: "Release planning",
        content:
          "**Date:** 2024-02-29T16:30:00.000Z · **Duration:** 32 min · **Organizer:** ada@acme.test · **Participants:** ada@acme.test, grace@acme.test" +
          "\n\n## Overview\n\nThe team agreed to ship every Tuesday." +
          "\n\n## Notes\n\n- Weekly releases start in March\n- Grace owns the checklist" +
          "\n\n## Action items\n\n**Grace**\nWrite the release checklist (12:40)" +
          "\n\n## Keywords\n\nreleases, checklist" +
          "\n\n## Transcript" +
          "\n\n**Ada:** Let's ship every Tuesday. Any objections?" +
          "\n\n**Grace:** None from me." +
          "\n\n**Ada:** Then it's decided.",
        url: "https://app.fireflies.ai/view/meeting-1",
        updatedAt: "2024-02-29T16:30:00.000Z",
        createdAt: "2024-02-29T16:30:00.000Z",
        metadata: {
          organizer: "ada@acme.test",
          participants: ["ada@acme.test", "grace@acme.test"],
          durationMinutes: 31.6,
        },
        record: {
          type: "meeting",
          fields: {
            organizer: "ada@acme.test",
            participants: ["ada@acme.test", "grace@acme.test"],
            duration_minutes: 31.6,
          },
        },
      },
      {
        externalId: "meeting-1#action-1",
        title: "Write the release checklist",
        content: "Grace: Write the release checklist",
        url: "https://app.fireflies.ai/view/meeting-1#action-1",
        updatedAt: "2024-02-29T16:30:00.000Z",
        createdAt: "2024-02-29T16:30:00.000Z",
        record: {
          type: "action_item",
          fields: { assignee: "Grace" },
          links: [{ relation: "derived_from", to: "meeting-1" }],
        },
      },
    ],
    nextCursor: null,
  });
});

test("makes each action item a record of its own, owed by the person named above it", async () => {
  const { invoke } = await fireflies(
    transcripts([
      meeting(1, {
        summary: {
          action_items:
            "**Grace**\n- Write the release checklist (12:40)\n- Book the room\n**Ada**\nShip v2 (1:02:15)",
        },
      }),
      meeting(2, { summary: { action_items: "Follow up with legal" } }),
    ]),
  );
  const items = invoke("source.pull", { cursor: null }).documents.filter(
    (document) => document.record.type === "action_item",
  );
  assert.deepEqual(
    items.map((item) => [item.externalId, item.title, item.record.fields.assignee]),
    [
      ["meeting-1#action-1", "Write the release checklist", "Grace"],
      ["meeting-1#action-2", "Book the room", "Grace"],
      ["meeting-1#action-3", "Ship v2", "Ada"],
      ["meeting-2#action-1", "Follow up with legal", null],
    ],
  );
  assert.deepEqual(items[3].record.links, [{ relation: "derived_from", to: "meeting-2" }]);
});

test("pages by how many meetings it has read and ends on a short page", async () => {
  const { invoke, requests } = await fireflies((request) =>
    json({ data: { transcripts: request.body.variables.skip === 0 ? meetings(1, 5) : meetings(6, 2) } }),
  );

  const first = invoke("source.pull", { cursor: null });
  assert.deepEqual(meetingIds(first.documents), [
    "meeting-1",
    "meeting-2",
    "meeting-3",
    "meeting-4",
    "meeting-5",
  ]);
  assert.equal(first.nextCursor, "5");

  const last = invoke("source.pull", { cursor: first.nextCursor });
  assert.deepEqual(requests[1].body.variables, { limit: 5, skip: 5 });
  assert.deepEqual(meetingIds(last.documents), ["meeting-6", "meeting-7"]);
  assert.equal(last.nextCursor, null);
});

test("ends with an empty page when the meetings run out on a full one", async () => {
  const { invoke, requests } = await fireflies((request) =>
    json({ data: { transcripts: request.body.variables.skip === 0 ? meetings(1, 5) : [] } }),
  );

  const first = invoke("source.pull", { cursor: null });
  assert.equal(first.nextCursor, "5");
  assert.deepEqual(invoke("source.pull", { cursor: first.nextCursor }), { documents: [], nextCursor: null });
  assert.equal(requests.length, 2);
});

test("dates a meeting from Fireflies' milliseconds when it sends no ISO date", async () => {
  // Each pair was worked out apart from the plugin, with Python's datetime.
  const dates = [
    [1709251199999, "2024-02-29T23:59:59.999Z"], // the last millisecond of a leap day
    [951782400000, "2000-02-29T00:00:00.000Z"], // a century that is a leap year
    [4107542400000, "2100-03-01T00:00:00.000Z"], // a century that is not
    [1621292557453, "2021-05-17T23:02:37.453Z"],
    [0, "1970-01-01T00:00:00.000Z"],
  ];
  const { invoke } = await fireflies(
    transcripts(dates.map(([date], index) => meeting(index + 1, { dateString: null, date }))),
  );

  const documents = invoke("source.pull", { cursor: null }).documents.filter(
    (document) => document.record.type === "meeting",
  );
  assert.deepEqual(documents.map((document) => document.updatedAt), dates.map(([, iso]) => iso));
  assert.deepEqual(documents.map((document) => document.createdAt), dates.map(([, iso]) => iso));
  assert.match(documents[0].content, /^\*\*Date:\*\* 2024-02-29T23:59:59\.999Z · /);
});

test("refuses a meeting that has no date at all", async () => {
  const { invoke } = await fireflies(transcripts([meeting(1, { dateString: null, date: null })]));
  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Missing Fireflies field: date"));
});

test("keeps the transcript alone when Fireflies wrote no summary", async () => {
  const { invoke } = await fireflies(
    transcripts([
      meeting(1, {
        summary: null,
        duration: 0.2,
        organizer_email: null,
        participants: [],
        sentences: [
          { speaker_name: null, text: "Is this recording?" },
          { speaker_name: "Grace", text: "  " },
          { speaker_name: "", text: "Hello?" },
        ],
      }),
      meeting(2, { summary: { overview: "", shorthand_bullet: null, action_items: null, keywords: [] } }),
    ]),
  );

  const { documents } = invoke("source.pull", { cursor: null });
  assert.equal(
    documents[0].content,
    "**Date:** 2024-02-29T16:30:00.000Z · **Duration:** 1 min" +
      "\n\n## Transcript\n\n**Unknown speaker:** Is this recording? Hello?",
  );
  assert.doesNotMatch(documents[1].content, /Overview|Notes|Action items|Keywords/);
  assert.match(documents[1].content, /min · \*\*Organizer:\*\* ada@acme\.test · .*\n\n## Transcript\n\n\*\*Ada:\*\*/);
});

test("reads keywords sent as one string and leaves out the summary parts that are missing", async () => {
  const { invoke } = await fireflies(
    transcripts([meeting(1, { summary: { overview: " Shipped. ", keywords: "launch, pricing" }, sentences: null })]),
  );

  assert.equal(
    invoke("source.pull", { cursor: null }).documents[0].content,
    "**Date:** 2024-02-29T16:30:00.000Z · **Duration:** 32 min · **Organizer:** ada@acme.test · **Participants:** ada@acme.test, grace@acme.test" +
      "\n\n## Overview\n\nShipped." +
      "\n\n## Keywords\n\nlaunch, pricing",
  );
});

test("falls back to the title when a meeting has neither summary nor transcript", async () => {
  const { invoke } = await fireflies(
    transcripts([
      meeting(1, { summary: null, sentences: [] }),
      meeting(2, { title: null, summary: null, sentences: null }),
    ]),
  );

  const { documents } = invoke("source.pull", { cursor: null });
  assert.equal(documents[0].content, "Release planning");
  assert.equal(documents[1].title, "Untitled meeting");
  assert.equal(documents[1].content, "Untitled meeting");
});

test("leaves a meeting that is still live for a later sync, and still counts it towards the page", async () => {
  const { invoke } = await fireflies(transcripts([meeting(1, { is_live: true }), ...meetings(2, 4)]));

  const page = invoke("source.pull", { cursor: null });
  assert.deepEqual(meetingIds(page.documents), [
    "meeting-2",
    "meeting-3",
    "meeting-4",
    "meeting-5",
  ]);
  assert.equal(page.nextCursor, "5");
});

test("reports an HTTP error by its status alone", async () => {
  let status = 401;
  const { invoke } = await fireflies(() => json({ errors: [{ message: "secret detail" }] }, status));

  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Fireflies returned HTTP 401."));
  status = 429;
  assert.throws(() => invoke("source.pull", { cursor: "5" }), failsWith("Fireflies returned HTTP 429."));
});

test("reports a GraphQL errors reply without repeating what Fireflies said", async () => {
  const { invoke } = await fireflies(() =>
    json({ data: {}, errors: [{ message: "Invalid argument(s) were provided", code: "invalid_arguments" }] }),
  );
  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Fireflies rejected the request."));
});

test("refuses a reply that is not a list of transcripts, and a cursor it did not issue", async () => {
  const { invoke, requests } = await fireflies(() => json({ data: { transcripts: null } }));

  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("Invalid Fireflies transcripts."));
  assert.throws(() => invoke("source.pull", { cursor: "page-2" }), failsWith("Invalid Fireflies cursor."));
  assert.equal(requests.length, 1);
});

test("refuses a capability other than source.pull without calling Fireflies", async () => {
  const { invoke, requests } = await fireflies(transcripts([]));

  assert.throws(() => invoke("chat.complete", {}), failsWith("Unsupported capability."));
  assert.equal(requests.length, 0);
});
