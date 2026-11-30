import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import { failsWith, json, loadPlugin, sent } from "../fixture.mjs";

const providers = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  mistral: "https://api.mistral.ai/v1/chat/completions",
  together: "https://api.together.ai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  fireworks: "https://api.fireworks.ai/inference/v1/chat/completions",
  deepseek: "https://api.deepseek.com/chat/completions",
  cerebras: "https://api.cerebras.ai/v1/chat/completions",
  xai: "https://api.x.ai/v1/chat/completions",
};
const unknownProvider =
  "chat provider must be groq, mistral, together, openrouter, fireworks, deepseek, cerebras or xai";
const messages = [{ role: "user", content: "Reply with OK." }];
const answer = (extra = {}) =>
  json({ model: "served-model", choices: [{ message: { content: "OK" } }], ...extra });

let configuration;
let requests;
let reply;
const invoke = await loadPlugin(import.meta.url, {
  configuration(name) {
    assert.ok(["provider", "model"].includes(name));
    return configuration[name];
  },
  secret(name) {
    assert.equal(name, "api_key");
    return "fixture-only";
  },
  request(input) {
    requests.push(sent(input));
    return reply();
  },
});
const chat = (input = { messages }) => invoke("chat.complete", input);

beforeEach(() => {
  configuration = { provider: "groq", model: "workspace-model" };
  requests = [];
  reply = answer;
});

test("every provider is called at its own chat completions URL with the key as a bearer token", async () => {
  for (const [provider, url] of Object.entries(providers)) {
    configuration.provider = provider;
    assert.deepEqual(chat(), { content: "OK", model: provider + ":served-model" });
    const request = requests.at(-1);
    assert.equal(request.method, "POST");
    assert.equal(request.url, url);
    assert.equal(request.headers.get("authorization"), "Bearer fixture-only");
    assert.equal(request.headers.get("content-type"), "application/json");
  }

  // The manifest must allow exactly the hosts the plugin calls: no more, no fewer.
  const manifest = JSON.parse(await readFile(new URL("./manifest.json", import.meta.url), "utf8"));
  const called = requests.map((request) => new URL(request.url).host);
  assert.equal(new Set(called).size, Object.keys(providers).length);
  assert.deepEqual([...manifest.permissions.network].sort(), [...new Set(called)].sort());
  // And the names it offers in settings are the names it accepts.
  assert.deepEqual(manifest.configurationSchema.properties.provider.examples, Object.keys(providers));
});

test("a chat sends only the model and the messages, and returns the content with a provider-prefixed model", () => {
  const conversation = [
    { role: "system", content: "Be brief." },
    { role: "user", content: "Reply with OK." },
    { role: "assistant", content: "OK" },
    { role: "user", content: "Again." },
  ];
  assert.deepEqual(chat({ messages: conversation }), { content: "OK", model: "groq:served-model" });
  assert.deepEqual(requests[0].body, { model: "workspace-model", messages: conversation });
});

test("the provider is matched whatever its case or surrounding spaces, and the model is trimmed", () => {
  configuration = { provider: "  OpenRouter ", model: " vendor/model " };
  assert.equal(chat().model, "openrouter:served-model");
  assert.equal(requests[0].url, providers.openrouter);
  assert.equal(requests[0].body.model, "vendor/model");
});

test("the configured model is reported when the provider's reply names none", () => {
  reply = () => json({ choices: [{ message: { content: "OK" } }] });
  assert.deepEqual(chat(), { content: "OK", model: "groq:workspace-model" });
});

test("a tool message is sent as a user message that says it is a tool result", () => {
  chat({ messages: [...messages, { role: "tool", content: "Found one page." }] });
  assert.deepEqual(requests[0].body.messages, [
    ...messages,
    { role: "user", content: "Tool result:\nFound one page." },
  ]);
});

test("a response schema turns on JSON mode and is given to the model in the leading system message", () => {
  const responseSchema = {
    type: "object",
    properties: { title: { type: "string" } },
    required: ["title"],
  };
  const instruction =
    "Reply with one json object only, with no code fences and no other text. It must match this JSON Schema:\n";
  const schemaIn = (content) => JSON.parse(content.slice(content.indexOf(instruction) + instruction.length));

  // With no system message, one is added in front.
  chat({ messages, responseSchema });
  assert.deepEqual(Object.keys(requests[0].body).sort(), ["messages", "model", "response_format"]);
  assert.deepEqual(requests[0].body.response_format, { type: "json_object" });
  assert.equal(requests[0].body.messages.length, 2);
  assert.equal(requests[0].body.messages[0].role, "system");
  assert.ok(requests[0].body.messages[0].content.startsWith(instruction));
  assert.deepEqual(schemaIn(requests[0].body.messages[0].content), responseSchema);
  assert.deepEqual(requests[0].body.messages[1], messages[0]);

  // An existing leading system message is extended, so the model still gets one.
  chat({ messages: [{ role: "system", content: "Be brief." }, ...messages], responseSchema });
  assert.equal(requests[1].body.messages.length, 2);
  assert.equal(requests[1].body.messages[0].role, "system");
  assert.ok(requests[1].body.messages[0].content.startsWith("Be brief.\n\n" + instruction));
  assert.deepEqual(schemaIn(requests[1].body.messages[0].content), responseSchema);
});

test("a missing or unknown provider is refused before anything is sent", () => {
  for (const provider of [undefined, "", "   ", "openai", "azure", "https://api.groq.com"]) {
    configuration.provider = provider;
    assert.throws(() => chat(), failsWith(unknownProvider));
  }
  assert.equal(requests.length, 0);
});

test("a missing model is refused before anything is sent", () => {
  for (const model of [undefined, "", "   "]) {
    configuration.model = model;
    assert.throws(() => chat(), failsWith("chat model is not set"));
  }
  assert.equal(requests.length, 0);
});

test("an HTTP error is reported by provider and status, never with the provider's reply", () => {
  configuration.provider = "deepseek";
  reply = () => json({ error: { message: "Incorrect API key sk-secret" } }, 401);
  assert.throws(() => chat(), failsWith("DeepSeek chat request failed (401)"));
  configuration.provider = "xai";
  reply = () => json({ error: "rate limited" }, 429);
  assert.throws(() => chat(), failsWith("xAI chat request failed (429)"));
});

test("a reply with no choices, or with blank content, is an empty chat response", () => {
  reply = () => json({ model: "served-model", choices: [] });
  assert.throws(() => chat(), failsWith("Groq returned an empty chat response"));
  reply = () => json({ model: "served-model", choices: [{ message: { content: "  " } }] });
  assert.throws(() => chat(), failsWith("Groq returned an empty chat response"));
  reply = () => json({ model: "served-model", choices: [{ message: { content: null } }] });
  assert.throws(() => chat(), failsWith("Groq returned an empty chat response"));
});

test("a reply that is not a chat completion is an invalid chat response", () => {
  reply = () => ({ status: 200, headers: [], body: new TextEncoder().encode("<html>") });
  assert.throws(() => chat(), failsWith("Groq chat response is invalid"));
  reply = () => json({ model: "served-model" });
  assert.throws(() => chat(), failsWith("Groq chat response is invalid"));
});

test("messages that are empty, blank or from an unknown role are refused before anything is sent", () => {
  assert.throws(() => chat({ messages: [] }), failsWith("chat messages are invalid"));
  assert.throws(() => chat({ messages: [{ role: "user", content: "  " }] }), failsWith("chat messages are invalid"));
  assert.throws(
    () => chat({ messages: [{ role: "developer", content: "Hello" }] }),
    failsWith("chat messages are invalid"),
  );
  assert.throws(() => chat({}), failsWith("chat input is invalid"));
  assert.equal(requests.length, 0);
});

test("a capability other than chat.complete is unsupported", () => {
  assert.throws(() => invoke("source.pull", { cursor: null }), failsWith("unsupported capability"));
  assert.equal(requests.length, 0);
});
