import { readFile, writeFile } from "node:fs/promises";
import { sign } from "sigstore";

const payload = await readFile("dist/payload.json");
const bundle = await sign(payload);
await writeFile(
  "dist/catalog.json",
  JSON.stringify({ payload: payload.toString("base64"), bundle }),
);
