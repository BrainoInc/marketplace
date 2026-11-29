import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { instantiate } from "./target/conformance/gemini.js";

test("the built Gemini component sends only chat data through the declared host", async () => {
  const requests = [];
  let model;
  let status = 200;
  const fixture = await instantiate(
    async (file) => WebAssembly.compile(await readFile(new URL("./target/conformance/" + file, import.meta.url))),
    {
      "braino:plugin/host": {
        configuration(name) {
          assert.equal(name, "model");
          return model;
        },
        secret(name) {
          assert.equal(name, "api_key");
          return "fixture-only";
        },
        request(input) {
          assert.equal(input.method, "POST");
          assert.equal(input.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
          assert.equal(new Headers(input.headers).get("authorization"), "Bearer fixture-only");
          requests.push(JSON.parse(new TextDecoder().decode(input.body)));
          const body = { model: "fixture-model", choices: [{ message: { content: "OK" } }] };
          return { status, headers: [], body: new TextEncoder().encode(JSON.stringify(body)) };
        },
      },
    },
  );
  const messages = [{ role: "user", content: "Reply with OK." }];
  const invoke = (input) => JSON.parse(fixture.handler.invoke("chat.complete", JSON.stringify(input)));
  assert.deepEqual(invoke({ messages }), { content: "OK", model: "gemini:fixture-model" });
  assert.deepEqual(requests[0], { model: "gemini-flash-latest", messages });

  model = "workspace-model";
  const schema = { type: "object", properties: { title: { type: "string" } } };
  invoke({ messages: [...messages, { role: "tool", content: "Found one page." }], responseSchema: schema });
  assert.equal(requests[1].model, model);
  assert.deepEqual(requests[1].messages[1], { role: "user", content: "Tool result:\nFound one page." });
  assert.deepEqual(requests[1].response_format.json_schema.schema, schema);
  status = 401;
  assert.throws(() => invoke({ messages }), (error) => error.payload === "Gemini chat request failed (401)");
  assert.throws(() => invoke({ messages: [] }), (error) => error.payload === "chat messages are invalid");
  assert.throws(() => fixture.handler.invoke("source.pull", "{}"), (error) => error.payload === "unsupported capability");
  assert.equal(requests.length, 3);
});
