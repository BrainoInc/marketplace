// A workspace is an HTTPS Braino instance, or one workspace on hosted Braino
// (https://braino.dev/workspaces/<handle>). The directory hands each extension
// and collection to it:
// - hosted Braino has no extension store of its own: an extension is something
//   that fills a collection there, so getting one means adding that collection;
// - a self-hosted Braino installs it from its own store (/extensions).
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
          (collection) => collection.fillsFrom?.pluginId === listed.id,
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
