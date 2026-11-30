import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";

// Where the public directory serves the icons kept in web/icons.
const served = "https://braino-marketplace.vercel.app/icons/";

test("every icon a listing takes from the directory is a file the directory serves", async () => {
  const plugins = JSON.parse(
    await readFile(new URL("../plugins.json", import.meta.url), "utf8"),
  );
  for (const { listing } of plugins) {
    if (!listing.iconUrl?.startsWith(served)) continue;
    const file = listing.iconUrl.slice(served.length);
    await assert.doesNotReject(
      access(new URL("../web/icons/" + file, import.meta.url)),
      "web/icons/" + file + " is missing",
    );
  }
});
