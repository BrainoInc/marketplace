import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import semver from "semver";

export function checkReleaseIdentity(previous, next) {
  const existing = new Map(
    previous.map((release) => [release.manifest.id, release]),
  );
  for (const release of next) {
    const before = existing.get(release.manifest.id);
    if (!before) continue;
    if (before.publisher !== release.publisher)
      throw new Error(release.manifest.id + " already has a publisher.");
    if (
      before.digest === release.digest &&
      isDeepStrictEqual(before.manifest, release.manifest)
    )
      continue;
    if (!semver.gt(release.manifest.version, before.manifest.version)) {
      throw new Error(
        release.manifest.id +
          " requires a new version above " +
          before.manifest.version +
          ".",
      );
    }
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const [currentFile, nextFile] = process.argv.slice(2);
  const envelope = JSON.parse(await readFile(currentFile, "utf8"));
  const current = JSON.parse(
    Buffer.from(envelope.payload, "base64").toString(),
  );
  checkReleaseIdentity(current, JSON.parse(await readFile(nextFile, "utf8")));
}
