# Braino extension marketplace

This repository is the release catalog for Braino Open and Braino Hosted. Developers submit versioned WebAssembly extensions for review. On a self-hosted Braino, workspace owners install a release and configure the access its capability requires; on braino.dev, an extension is added as the collection it fills.

Browse the [extension marketplace](https://marketplace.braino.dev), the only place extensions are listed. Choose an extension and select **Install** to continue in your Braino workspace: braino.dev adds the collection the extension fills, and a self-hosted Braino shows its owner the access the extension asks for and installs it once they confirm. The first time, the marketplace asks for your workspace's address and remembers it in this browser; the Extensions link in a self-hosted Braino brings that address along. The marketplace verifies the signed release catalog.

A Braino Open installation has the same marketplace at **/extensions/marketplace**. Search by name or publisher, filter by category, support or featured collection, and open a listing for its documentation and source. Workspace owners manage their installed versions and collection grants under **/extensions**.

## Install the Notion importer

1. Open **/extensions/marketplace** in Braino Open.
2. Select **Notion importer** and review the publisher, version, capability, and network destination. Select **Install**.
3. Create a Notion integration with read-content access and share the pages you want to import with it. Save its integration token in the extension's settings.
4. Choose a Braino collection and select **Allow and start sync**. Pages become reference records in that collection. Repeat syncs update the records using their Notion page IDs.
5. Select **Revoke** to stop future imports and keep existing records. A release that requests additional access requires fresh collection consent.

## Publish an extension

1. Implement a supported [Braino extension capability](vendor/plugin-runtime/wit/plugin.wit). A source accepts a nullable cursor and returns documents with stable IDs plus the next cursor. A chat provider accepts messages and an optional response schema and returns content and a model ID. The [Notion](plugins/notion) and [Gemini](plugins/gemini-chat) extensions include working manifests.
2. Tag the source in your repository, attach the WASM component to that GitHub release, and calculate its SHA-256 digest. Publish installation and configuration instructions and a public issue tracker.
3. [Submit the extension for review](https://github.com/BrainoInc/marketplace/issues/new?template=submit-extension.yml). Include the manifest, versioned component URL, digest, listing copy, documentation, tracker, a listing image and a repeatable test. The submission issue tracks feedback until the release is accepted or declined.
4. You or a maintainer can then open a catalog pull request that links the submission. Place the manifest in this repository and add the release to [plugins.json](plugins.json). A typical community entry looks like this (replace the sample digest and URLs).

```json
{
  "publisher": "Example Tools",
  "description": "Import pages from Example Notes.",
  "manifest": "plugins/example-notes/manifest.json",
  "url": "https://github.com/example-tools/notes/releases/download/v1.0.0/notes.wasm",
  "digest": "sha256:<64 hexadecimal characters>",
  "issuesUrl": "https://github.com/example-tools/notes/issues",
  "listing": {
    "support": "community",
    "categories": ["Office Productivity"],
    "sourceUrl": "https://github.com/example-tools/notes",
    "documentationUrl": "https://github.com/example-tools/notes#installation",
    "iconUrl": "https://raw.githubusercontent.com/example-tools/notes/v1.0.0/logo.png",
    "about": "What the extension does, in plain text. A blank line starts a new paragraph.",
    "setup": ["Create an Example Notes token.", "Choose a collection and allow the sync."],
    "screenshots": [
      { "url": "https://raw.githubusercontent.com/example-tools/notes/v1.0.0/docs/sync.png", "alt": "A finished sync" }
    ]
  }
}
```

   `about`, `setup` and `screenshots` are optional and fill the extension's own page: up to 4,000 characters of plain text, up to twelve steps, and up to six HTTPS images that each carry a description. `iconUrl` is optional too: a square HTTPS image for the extension's tile, which otherwise shows the first letter of its name. The icons of the extensions kept in this repository are in `web/icons`, and the marketplace serves them at `/icons`.

5. Maintainers verify publisher ownership, inspect the tagged code and requested permissions, and exercise the extension in a test workspace. CI validates the manifest, release asset and digest. A merge on main signs and publishes the reviewed catalog. The extension then appears for compatible clients. Submit later releases under the same publisher and extension ID, with a higher version for changed code or permissions.

The directory labels support as official, community or partner. Maintainers can assign the editorial collections `noteworthy` or `popular` in `listing.featured`. These labels have no numeric install or rating threshold. The public directory reads the same reviewed metadata as the workspace marketplace.

## Publish a collection

A collection is what a workspace adds: the records it keeps, the policies its agents follow and, when an app fills it, the source extension that reads the app and which of its record types becomes which record. Braino creates the collection from it, checks every import against its records and briefs every agent with its policies.

1. Describe it in `collections.json`. Each record is a Braino node type (`reference`, `action`, `decision`, `intent`, `idea`, `rule`, `eval`, `log`, `state` or `principal`) with a `kind` that tells records of one node type apart. Policies are plain sentences, at most 20 of 500 characters.
2. Name its use case as its one `listing.categories` entry: `Team communication and meetings`, `Version control`, `Issue tracking`, `Docs and notes`, `Decisions`, `Product ideas`, `Testing`, `How your team works` or `Agents`. Add a collection lists every collection under its use case, beside the others that serve it.
3. If an app fills it, name the source extension in `fillsFrom.pluginId` and map the record types its documents carry (`record.type`) to your records. The extension must already be in `plugins.json`. [Fireflies](plugins/fireflies) sends meetings and action items as typed records.
4. [Submit the collection for review](https://github.com/BrainoInc/marketplace/issues/new?template=submit-collection.yml). Maintainers read its policies as closely as an extension's code, since every agent in a workspace that adds it follows them.
5. Open a catalog pull request that adds the entry to [collections.json](collections.json):

```json
{
  "id": "example.roadmap",
  "name": "Roadmap",
  "description": "Projects and their issues, with status and owners.",
  "publisher": "Example Tools",
  "issuesUrl": "https://github.com/example-tools/roadmap/issues",
  "keywords": ["planning", "projects"],
  "records": [
    { "name": "Project", "nodeType": "intent", "kind": "project", "description": "A goal and its date." },
    { "name": "Issue", "nodeType": "action", "kind": "issue", "description": "Work toward it.", "fields": ["assignee"] }
  ],
  "policies": ["Record why a project's target date moves."],
  "fillsFrom": { "app": "Linear", "pluginId": "braino.linear", "map": { "project": "Project", "issue": "Issue" } },
  "listing": {
    "support": "community",
    "categories": ["Issue tracking"],
    "sourceUrl": "https://github.com/example-tools/roadmap",
    "documentationUrl": "https://github.com/example-tools/roadmap#readme"
  }
}
```

By default a merge on main signs the collections as `collections.json` beside the extension catalog. Include `[skip publish]` in the squash commit message to validate a merge without publishing it. The next ordinary merge or manual run on main publishes the full catalog. A collection keeps its publisher. Only Braino's own may name one of Braino's code templates.

## Test Gemini Chat

Gemini Chat is a pilot for clients that support installing chat providers from the catalog. The owner supplies a workspace Gemini API key, chooses a model, tests the connection and then selects the provider for workspace chat. Google receives the messages and context Braino supplies for each request. The extension requests no collection grants or Google Workspace scopes.

## Workspace ratings and install totals

Each workspace installation contributes one install and can have one owner-managed rating from 1 to 5. Updating the rating replaces its previous score. Extension upgrades retain the rating. Uninstalling removes the install and the rating. Public listings show the average and the number of workspaces that rated.

A standalone Braino database reports its local totals. To combine totals across deployments that expose the Braino statistics endpoint, run the statistics service in this repository.

1. Set a distinct random `BRAINO_MARKETPLACE_REPORT_TOKEN` on each participating deployment. Its authenticated `/api/v1/marketplace/statistics` endpoint returns a database identifier and aggregate counts for reviewed catalog extensions.
2. Set `MARKETPLACE_STATISTICS_SOURCES` on the registry to a JSON array of reporter URLs and their credentials, for example `[{"url":"https://open.example/api/v1/marketplace/statistics","token":"<report token>"}]`. Run `npm run start:statistics` behind your HTTPS endpoint. The service listens on 127.0.0.1:8080 by default. Override `HOST` and `PORT` when needed.
3. Set `BRAINO_MARKETPLACE_STATISTICS_URL` on clients to the public service URL ending in `/v1/plugin-statistics`. Register each authoritative database once. Replicas share a database identifier and contribute once. If a reporter is unreachable, listings show that statistics are unavailable. A new catalog entry gets global totals once every source recognizes it.

## Validate a submission locally

Use Node 22, pnpm 10.33.2, and Rust 1.100.0.

```sh
corepack pnpm install --frozen-lockfile
rustup target add wasm32-wasip2 --toolchain 1.100.0
for manifest in plugins/*/Cargo.toml; do cargo +1.100.0 build --locked --release --target wasm32-wasip2 --manifest-path "$manifest"; done
for test in plugins/*/contract.test.mjs; do plugin=$(dirname "$test"); corepack pnpm dlx @bytecodealliance/jco@1.42.0 transpile "$plugin"/target/wasm32-wasip2/release/*.wasm --instantiation async --name plugin --out-dir "$plugin/target/conformance"; done
node --test plugins/*/contract.test.mjs
corepack pnpm test
corepack pnpm build
```

The release job promotes the components validated by CI, names them by their digest, and signs the catalog with its GitHub Actions identity. Braino verifies the signature, the signing workflow and the downloaded component before installation. The [published catalog](https://github.com/BrainoInc/marketplace/releases/tag/catalog) is shared by both editions. The [Mattermost marketplace](https://github.com/mattermost/mattermost-marketplace) is the reference for the reviewed release index and admin discovery flow.

## Runtime updates

The catalog builder and API share the checked-in [plugin interface](vendor/plugin-runtime/wit/plugin.wit).
The runtime is a generated distribution. Submit changes upstream, then replace
the entire directory with the reviewed Marketplace runtime artifact. Refresh
the lockfile and run the tests before merging. Include `[skip publish]` in the
merge title when changing only the runtime so the signed catalog stays put.

The initial distribution uses the [MPL-2.0 sources at v0.1.88](https://github.com/BrainoInc/braino/tree/v0.1.88/packages/plugin-runtime).
The runtime source and WIT are unchanged from v0.1.87. Keep the license and
corresponding source available with future updates.
