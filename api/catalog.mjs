import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectionUseCase,
  parseCollectionListing,
  parsePluginManifest,
} from "@braino/plugin-runtime";
import { verify } from "sigstore";

const repository = "https://github.com/BrainoInc/marketplace";
let pending;
// One signed file of the reviewed release; `missing` is what a file the
// catalog hasn't published yet reads as.
async function readSigned(file, missing) {
  const response = await fetch(
    repository + "/releases/download/catalog/" + file,
    { signal: AbortSignal.timeout(12000) },
  );
  if (response.status === 404 && missing) return missing;
  if (!response.ok) throw Error("Catalog download failed");
  const { payload, bundle } = await response.json();
  if (
    typeof payload !== "string" ||
    payload.length > 6_000_000 ||
    !bundle?.messageSignature ||
    bundle.dsseEnvelope
  )
    throw Error("Invalid signed catalog");
  const bytes = Buffer.from(payload, "base64");
  await verify(bundle, bytes, {
    tufCachePath: join(tmpdir(), "braino-marketplace-tuf"),
    certificateIdentityURI:
      repository + "/.github/workflows/publish.yml@refs/heads/main",
    certificateIssuer: "https://token.actions.githubusercontent.com",
  });
  return JSON.parse(bytes.toString());
}

// A collection as the directory shows it: what it keeps, how its app fills it.
function collectionCard(entry) {
  let listing;
  try {
    listing = parseCollectionListing(entry);
  } catch {
    return [];
  }
  const useCase = collectionUseCase(entry.listing?.categories ?? []);
  if (!entry.listing?.support || !useCase) return [];
  return [
    {
      id: listing.id,
      name: listing.name,
      description: listing.description,
      publisher: listing.publisher,
      support: entry.listing.support,
      useCase,
      // The app that fills it, and the extension that brings that app: hosted
      // Braino gets an extension by adding the collection it fills.
      ...(listing.fillsFrom
        ? { app: listing.fillsFrom.app, pluginId: listing.fillsFrom.pluginId }
        : {}),
      keywords: listing.keywords,
      records: listing.records.map(({ name, description }) => ({ name, description })),
      policies: listing.policies,
      map: Object.entries(listing.fillsFrom?.map ?? {}).map(([from, to]) => ({ from, to })),
    },
  ];
}

async function readPublishedCatalog() {
  const [entries, collections] = await Promise.all([
    readSigned("catalog.json"),
    readSigned("collections.json", []),
  ]);
  return directoryCatalog(entries, collections);
}

export function directoryCatalog(entries, collections) {
  const plugins = entries.flatMap((entry) => {
    let manifest;
    try {
      manifest = parsePluginManifest(entry.manifest);
    } catch {
      return [];
    }
    const capabilities = Object.keys(manifest.capabilities);
    if (
      capabilities.length !== 1 ||
      !["source.pull", "chat.complete"].includes(capabilities[0])
    )
      return [];
    const fields = (schema) =>
      Object.entries(schema?.properties ?? {}).map(([name, field]) => ({
        name,
        label: field.title ?? name,
        required: schema.required?.includes(name) ?? false,
      }));
    return [
      {
        id: manifest.id,
        name: manifest.name,
        description: entry.description,
        publisher: entry.publisher,
        issuesUrl: entry.issuesUrl,
        listing: entry.listing,
        availableVersion: manifest.version,
        network: manifest.permissions.network,
        capabilities,
        settings: fields(manifest.configurationSchema),
        secrets: fields(manifest.secretSchema),
        releaseKey: null,
        expandedAccess: false,
        grants: [],
        configuration: {},
      },
    ];
  });
  return { plugins, collections: collections.flatMap(collectionCard) };
}
export default async function catalog(request, response) {
  if (request.method !== "GET")
    return response.status(405).setHeader("Allow", "GET").end();
  try {
    pending ??= readPublishedCatalog().finally(() => {
      pending = undefined;
    });
    const { plugins, collections } = await pending;
    response.setHeader(
      "Cache-Control",
      "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
    );
    return response.status(200).json({ plugins, collections });
  } catch {
    return response
      .status(503)
      .setHeader("Cache-Control", "no-store")
      .json({ error: "Catalog unavailable" });
  }
}
