import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { reporterConfig, statisticsServer } from "../server/statistics.mjs";

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return "http://127.0.0.1:" + server.address().port;
}

test("aggregates current installations and votes without counting databases twice", async (t) => {
  const notes = (installs, ratingCount, starTotal) => ({
    pluginId: "notes",
    installs,
    ratingCount,
    starTotal,
  });
  const first = {
    source: "one",
    plugins: [
      notes(2, 1, 5),
      { pluginId: "new", installs: 0, ratingCount: 0, starTotal: 0 },
    ],
  };
  const second = { source: "two", plugins: [notes(4, 3, 7)] };
  let unavailable = false;
  const reporter = async (report, token) => ({
    url: await listen(
      t,
      createServer((req, res) => {
        if (req.headers.authorization !== "Bearer " + token)
          return res.writeHead(401).end();
        if (unavailable && report === second) return res.writeHead(503).end();
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(report));
      }),
    ),
    token,
  });
  const sources = await Promise.all([
    reporter(first, "first"),
    reporter(first, "replica"),
    reporter(second, "second"),
  ]);
  const base = await listen(
    t,
    statisticsServer(reporterConfig(JSON.stringify(sources))),
  );
  const url = base + "/v1/plugin-statistics";
  const totals = async () => {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  assert.deepEqual(await totals(), { plugins: [notes(6, 4, 12)] });
  first.plugins[0] = notes(2, 1, 3);
  assert.deepEqual(await totals(), { plugins: [notes(6, 4, 10)] });
  second.plugins[0] = notes(3, 2, 5);
  assert.deepEqual(await totals(), { plugins: [notes(5, 3, 8)] });
  unavailable = true;
  assert.equal((await fetch(url)).status, 503);
  unavailable = false;
  second.plugins[0] = notes(1, 2, 3);
  assert.equal((await fetch(url)).status, 503);
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
  assert.equal((await fetch(base + "/unrelated")).status, 404);
});

test("requires credentials and secure non-loopback reporter URLs", () => {
  const config = (url, token) =>
    reporterConfig(JSON.stringify([{ url, token }]));
  assert.throws(() => reporterConfig("[]"));
  assert.throws(() => config("http://braino.example/api", "secret"));
  assert.throws(() => config("https://braino.example/api", ""));
  assert.throws(() =>
    config("https://user:password@braino.example/api", "secret"),
  );
  assert.deepEqual(config("https://braino.example/api", "secret"), [
    { url: "https://braino.example/api", token: "secret" },
  ]);
});
