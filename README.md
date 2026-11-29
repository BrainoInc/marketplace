# Braino plugin marketplace

This repository is the release catalog for Braino Open and Braino Hosted. Developers publish versioned WebAssembly plugins here. Workspace owners install a reviewed release in Braino, configure its credentials, and grant it permission to import into a specific collection.

## Install the Notion importer

1. Open **Plugins → Plugin marketplace** in Braino Open or **Workspace → App integrations → Plugin marketplace** in Hosted.
2. Select **Notion importer** and review the publisher, version, capability, and network destination. Select **Install**.
3. Create a Notion integration with read-content access and share the pages you want to import with it. Save its integration token in the Braino plugin settings.
4. Choose a Braino collection and select **Allow and start sync**. Pages become reference records in that collection. Repeat syncs update the records using their Notion page IDs.
5. Select **Revoke** to stop future imports and keep existing records. A release that requests additional access requires fresh collection consent.

## Publish a plugin

1. Implement the [Braino plugin interface](https://github.com/BrainoInc/braino/blob/main/packages/plugin-runtime/wit/plugin.wit). This first catalog supports the version 1 `source.pull` capability. A call receives a JSON object with a nullable `cursor` and returns `documents` and a nullable `nextCursor`. Each document has a stable `externalId`, `title`, `content`, `url`, and ISO `updatedAt`. Return an error if a page cannot be read, as Braino reconciles the snapshot when the last page arrives.
2. Tag a release in your source repository and attach its WebAssembly component. Calculate the SHA-256 digest. Include a Braino manifest with a stable ID, a version, the required capability, each outbound network host, and the names of any required secrets. The [Notion manifest](plugins/notion/manifest.json) is a working example.
3. Open a pull request here. Add the manifest and an entry in [plugins.json](plugins.json) with `publisher`, `description`, `manifest`, `url` (the tagged GitHub release asset), and `digest` (prefixed with `sha256:`). A plugin can link its own issue tracker with the optional HTTPS field `issuesUrl`. Keep the publisher and plugin ID stable and increment the version on subsequent submissions.
4. Reviewers verify publisher ownership, inspect the requested destinations and credentials, check the tagged source and component, and test an import in a disposable collection. Merging a reviewed submission triggers publication.

## Validate a submission locally

Use Node 22, pnpm 10.33.2, and Rust 1.100.0.

```sh
corepack pnpm install --frozen-lockfile
rustup target add wasm32-wasip2 --toolchain 1.100.0
cargo +1.100.0 build --locked --release --target wasm32-wasip2 --manifest-path plugins/notion/Cargo.toml
corepack pnpm test
corepack pnpm build
```

The release job promotes the components validated by CI, names them by their digest, and signs the catalog with its GitHub Actions identity. Braino verifies the signature, the signing workflow and the downloaded component before installation. The [published catalog](https://github.com/BrainoInc/marketplace/releases/tag/catalog) is shared by both editions. The [Mattermost marketplace](https://github.com/mattermost/mattermost-marketplace) is the reference for the reviewed release index and admin discovery flow.
