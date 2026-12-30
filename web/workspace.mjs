// Preview deployments must never select a destination from an arbitrary hostname.
export function hostedDomain(siteOrigin) {
  return siteOrigin === "https://marketplace.braino.xyz" ? "braino.xyz" : "braino.dev";
}

// A workspace is an HTTPS Braino instance, or one workspace on hosted Braino
// (https://braino.xyz/workspaces/<handle>). The directory hands each extension
// and collection to it:
// - hosted Braino has no extension store of its own: an extension is something
//   that fills a collection there, so getting one means adding that collection;
// - a self-hosted Braino has no store of its own either: Install sends its
//   owner back to it, where they review the extension's access and confirm.
//   /extensions/marketplace?plugin=<id> is the address every released
//   instance answers (newer ones pass it on to /extensions/install).
export function workspace(address, siteOrigin) {
  let url;
  try {
    url = new URL(String(address).trim());
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.origin === siteOrigin
  )
    return null;
  const hosted = /^\/workspaces\/([a-zA-Z0-9_-]+)\/?$/.exec(url.pathname);
  if (!hosted && url.pathname !== "/") return null;
  const base = url.origin + (hosted ? "/workspaces/" + hosted[1] : "");
  const add = (collectionId) =>
    base + "/collections/add/" + encodeURIComponent(collectionId);
  return {
    address: base,
    name: url.host + (hosted ? "/" + hosted[1] : ""),
    hosted: Boolean(hosted),
    // Where this workspace gets an extension, or null where it has no use for it.
    open(listed, collections) {
      if (hosted) {
        const filled = collections.find(
          (collection) => collection.pluginId === listed.id,
        );
        return filled ? add(filled.id) : null;
      }
      if (listed.workspacePath) return url.origin + listed.workspacePath;
      return (
        url.origin +
        "/extensions/marketplace?" +
        new URLSearchParams({ view: "discover", plugin: listed.id })
      );
    },
    // Where this workspace adds one of the marketplace's collections.
    add,
  };
}

// The workspace a Braino instance names when it links here
// (?workspace=<its address>), so its owner needn't type it. It is checked like
// a typed address, and it only says where Install leads, never installs: the
// instance asks its signed-in owner to review and confirm first.
export function linkedWorkspace(search, siteOrigin) {
  const named = new URLSearchParams(search).get("workspace");
  return named ? workspace(named, siteOrigin) : null;
}
