import { readFile, writeFile } from "node:fs/promises";
import { sign } from "sigstore";

// Each reviewed file is signed on its own: the plugin catalog, then the
// collections, which Braino reads from a file of their own.
for (const [payloadFile, signedFile] of [
  ["dist/payload.json", "dist/catalog.json"],
  ["dist/collections-payload.json", "dist/collections.json"],
]) {
  const payload = await readFile(payloadFile);
  const bundle = await sign(payload);
  await writeFile(signedFile, JSON.stringify({ payload: payload.toString("base64"), bundle }));
}
