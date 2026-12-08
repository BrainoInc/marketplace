import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
// Use Braino's actual marketplace components, translations, logos, and theme.
const revision = "da1471d828e7abcc4b1ee7eb2527e1fece6e6217";
const scratch = await mkdtemp(join(tmpdir(), "braino-directory-"));
const core = process.env.BRAINO_DIRECTORY_CORE
  ? resolve(process.env.BRAINO_DIRECTORY_CORE)
  : join(scratch, "braino");
const web = join(core, "packages/web");
const staging = await (async () => {
  if (!process.env.BRAINO_DIRECTORY_CORE) {
    const run = (program, args, cwd) =>
      execFileSync(program, args, { cwd, stdio: "inherit" });
    await mkdir(core);
    run("git", ["init", "--quiet"], core);
    run(
      "git",
      [
        "fetch",
        "--quiet",
        "--depth=1",
        "https://github.com/BrainoInc/braino.git",
        revision,
      ],
      core,
    );
    run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], core);
    run("corepack", ["pnpm", "install", "--frozen-lockfile"], core);
    for (const pkg of ["@braino/shared", "@braino/plugin-runtime", "@braino/ui"])
      run("corepack", ["pnpm", "--filter", pkg, "build"], core);
  }
  return mkdtemp(join(web, "marketplace-public-"));
})();
try {
  await cp(join(root, "web"), staging, { recursive: true });
  const out = join(root, "site-dist");
  execFileSync(
    process.execPath,
    [
      join(web, "node_modules/vite/bin/vite.js"),
      "build",
      "--outDir",
      out,
      "--emptyOutDir",
    ],
    { cwd: staging, stdio: "inherit" },
  );
  for (const asset of ["fonts", "flags", "favicon.svg", "wordmark.svg"])
    await cp(join(web, "public", asset), join(out, asset), { recursive: true });
  // The icons plugins.json links for the plugins kept in this repository.
  await cp(join(root, "web/icons"), join(out, "icons"), { recursive: true });
} finally {
  await rm(staging, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
}
