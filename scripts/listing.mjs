import { COLLECTION_USE_CASES, collectionUseCase } from "@braino/plugin-runtime";

const supportTypes = new Set(["official", "community", "partner"]);
const features = new Set(["noteworthy", "popular"]);

function link(value, field) {
  const url = URL.canParse(value) && new URL(value);
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new Error(field + " requires a public HTTPS URL.");
  }
  return url.href;
}

function text(value, field, maximum) {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    throw new Error(field + " requires up to " + maximum + " characters of text.");
  return value.trim();
}

function list(value, field, maximum) {
  if (!Array.isArray(value) || !value.length || value.length > maximum)
    throw new Error(field + " requires one to " + maximum + " entries.");
  return value;
}

// What a plugin's own page says beyond its one-line description: plain text
// only, so nothing a publisher writes can carry markup into a workspace.
function pageContent(listing) {
  return {
    ...(listing.about === undefined
      ? {}
      : { about: text(listing.about, "The about text", 4000) }),
    ...(listing.setup === undefined
      ? {}
      : {
          setup: list(listing.setup, "Setup", 12).map((step) =>
            text(step, "A setup step", 500),
          ),
        }),
    ...(listing.screenshots === undefined
      ? {}
      : {
          screenshots: list(listing.screenshots, "Screenshots", 6).map(
            (shot) => ({
              url: link(shot?.url, "A screenshot"),
              alt: text(shot?.alt, "A screenshot description", 200),
            }),
          ),
        }),
  };
}

// A collection is data the catalog itself carries: no release asset of its own
// to tie to the source repository (the plugin that fills it has one).
export function listingMetadata(entry, manifest, { kind = "plugin" } = {}) {
  const listing = entry.listing;
  if (!listing || !supportTypes.has(listing.support))
    throw new Error("Choose a supported publisher type.");
  if (
    !Array.isArray(listing.categories) ||
    !listing.categories.length ||
    listing.categories.some((category) => typeof category !== "string" || !category.trim())
  ) {
    throw new Error("Provide at least one discovery category.");
  }
  const featured = listing.featured ?? [];
  if (!Array.isArray(featured) || featured.some((value) => !features.has(value))) {
    throw new Error("Unknown featured collection.");
  }
  const sourceUrl = link(listing.sourceUrl, "Source");
  const source = new URL(sourceUrl);
  const officialSource =
    source.hostname === "github.com" &&
    source.pathname.split("/")[1]?.toLowerCase() === "brainoinc";
  if (
    (listing.support === "official" ||
      entry.publisher.trim().toLowerCase() === "braino" ||
      manifest.id.startsWith("braino.")) &&
    !officialSource
  ) {
    throw new Error("First-party listings must link a BrainoInc source repository.");
  }
  if (kind === "collection") {
    // Nothing to compare: the collection.json under review is the release.
    // Its one category is its use case, which Add a collection lists it under.
    if (!collectionUseCase(listing.categories.map((value) => value.trim())))
      throw new Error(
        "Name the collection's use case as its one category: " +
          COLLECTION_USE_CASES.join(", ") +
          ".",
      );
  } else if (entry.url) {
    const release = new URL(entry.url);
    const repository = (url) => url.pathname.split("/").slice(1, 3).join("/").toLowerCase();
    if (source.origin !== release.origin || repository(source) !== repository(release)) {
      throw new Error("The source repository must own the tagged release.");
    }
  } else if (!officialSource || listing.support !== "official") {
    throw new Error("Community and partner plugins must supply a tagged release asset.");
  }
  link(entry.issuesUrl, "Public issue tracker");
  return {
    support: listing.support,
    categories: [...new Set(listing.categories.map((value) => value.trim()))],
    featured: [...new Set(featured)],
    sourceUrl,
    documentationUrl: link(listing.documentationUrl, "Documentation"),
    ...(listing.iconUrl ? { iconUrl: link(listing.iconUrl, "Listing image") } : {}),
    ...pageContent(listing),
  };
}
