import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { verifyComponent, releaseAssetUrl } from "./catalog.mjs";

test("publishes component-model bytes with the reviewed SHA-256 digest", () => {
  const wasm = Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]);
  const expected = "sha256:" + createHash("sha256").update(wasm).digest("hex");
  assert.equal(verifyComponent(wasm, expected), expected);
  assert.throws(
    () => verifyComponent(wasm, "sha256:" + "0".repeat(64)),
    /digest/,
  );
  assert.throws(
    () => verifyComponent(Buffer.from("some source code")),
    /component/,
  );
});

test("external submissions refer to tagged GitHub releases", () => {
  const asset =
    "https://github.com/example/notes/releases/download/v1.0.0/notes.wasm";
  assert.equal(releaseAssetUrl(asset), asset);
  assert.throws(
    () => releaseAssetUrl("https://example.org/notes.wasm"),
    /tagged/,
  );
});
