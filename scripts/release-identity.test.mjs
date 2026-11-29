import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReleaseIdentity } from "./release-identity.mjs";

test("a published version keeps the reviewed component and permissions", () => {
  const first = {
    publisher: "Braino",
    manifest: {
      id: "braino.notes",
      version: "1.0.0",
      permissions: { network: ["notes.example"] },
    },
    digest: "sha256:a",
  };
  assert.doesNotThrow(() =>
    checkReleaseIdentity(
      [first],
      [{ ...first, description: "New listing copy" }],
    ),
  );
  assert.throws(
    () => checkReleaseIdentity([first], [{ ...first, digest: "sha256:b" }]),
    /new version/,
  );
  assert.throws(
    () =>
      checkReleaseIdentity(
        [first],
        [
          {
            ...first,
            manifest: {
              ...first.manifest,
              permissions: { network: ["elsewhere.example"] },
            },
          },
        ],
      ),
    /new version/,
  );
  assert.throws(
    () => checkReleaseIdentity([first], [{ ...first, publisher: "Unrelated" }]),
    /publisher/,
  );
  assert.throws(
    () =>
      checkReleaseIdentity(
        [first],
        [{ ...first, manifest: { ...first.manifest, version: "0.9.9" } }],
      ),
    /new version/,
  );
  assert.doesNotThrow(() =>
    checkReleaseIdentity(
      [first],
      [
        {
          ...first,
          digest: "sha256:b",
          manifest: { ...first.manifest, version: "1.1.0" },
        },
      ],
    ),
  );
});
