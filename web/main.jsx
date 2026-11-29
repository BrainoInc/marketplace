import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PageMain, PageHeader, PluginMarketplace } from "@braino/ui";
import { useT } from "@braino/shared/i18n/react";
import { marketplaceLabels } from "../app/lib/marketplace-labels";
import "./style.css";

const query = new URLSearchParams(location.search);
function WorkspacePicker() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  function openWorkspace(event) {
    event.preventDefault();
    try {
      const target = new URL(url.trim());
      if (
        target.protocol !== "https:" ||
        target.username ||
        target.password ||
        target.origin === location.origin
      )
        throw Error();
      const hosted = /^\/workspaces\/([a-zA-Z0-9_-]+)\/?$/.exec(
        target.pathname,
      );
      if (!hosted && target.pathname !== "/") throw Error();
      target.pathname = hosted
        ? "/workspaces/" + hosted[1] + "/plugins"
        : "/plugins/marketplace";
      target.search = new URLSearchParams({
        view: "discover",
        plugin: query.get("plugin") ?? "",
      }).toString();
      target.hash = "";
      location.assign(target.href);
    } catch {
      setError(
        "Enter an HTTPS instance URL or a hosted workspace URL ending in /workspaces/your-workspace.",
      );
    }
  }
  return (
    <form
      onSubmit={openWorkspace}
      className="neu-surface grid max-w-xl gap-4 rounded-lg p-5"
    >
      <label className="grid gap-1 font-semibold">
        Workspace URL
        <input
          className="rounded-md px-3 py-2 font-normal"
          type="url"
          required
          placeholder="https://your-braino.example"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <p>Open your workspace to review permissions and install the plugin.</p>
      {error && <p role="alert">{error}</p>}
      <button className="neu-button justify-self-start rounded-md px-4 py-2 font-semibold">
        Open workspace
      </button>
    </form>
  );
}
function Directory() {
  const t = useT();
  const [catalog, setCatalog] = useState(null);
  const [totals, setTotals] = useState([]);
  useEffect(() => {
    const control = new AbortController();
    async function load(path) {
      const response = await fetch(path, { signal: control.signal });
      if (!response.ok) throw Error();
      return (await response.json()).plugins;
    }
    load("/api/catalog")
      .then((plugins) => setCatalog({ plugins, catalogUnavailable: false }))
      .catch(() => {
        if (!control.signal.aborted)
          setCatalog({ plugins: [], catalogUnavailable: true });
      });
    load("/v1/plugin-statistics")
      .then(setTotals)
      .catch(() => {});
    return () => control.abort();
  }, []);
  const picker = location.pathname === "/plugins/marketplace";
  const counts = new Map(totals.map((row) => [row.pluginId, row]));
  const data = catalog && {
    ...catalog,
    collections: [],
    plugins: catalog.plugins.map((plugin) => {
      const row = counts.get(plugin.id);
      return {
        ...plugin,
        statistics: row
          ? {
              scope: "marketplace",
              installs: row.installs,
              ratingCount: row.ratingCount,
              average: row.ratingCount ? row.starTotal / row.ratingCount : null,
            }
          : null,
      };
    }),
  };
  return (
    <>
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center px-6 py-4">
          <a href="https://braino.dev" aria-label="Braino home">
            <img src="/wordmark.svg" alt="Braino" className="h-7 w-auto" />
          </a>
        </div>
      </header>
      <PageMain className="space-y-6 py-6">
        <PageHeader
          title={picker ? "Review workspace access" : "Plugin marketplace"}
          breadcrumb={
            <nav
              aria-label="Navigation"
              className="flex gap-2 font-mono text-xs text-muted-foreground"
            >
              <a href="https://braino.dev">Braino</a>
              <span aria-hidden="true">›</span>
              <a href="/">Public directory</a>
            </nav>
          }
        />
        {picker ? (
          <WorkspacePicker />
        ) : data ? (
          <PluginMarketplace
            directoryOnly
            data={data}
            initialView={
              query.get("view") === "publish" ? "publish" : "discover"
            }
            initialPlugin={query.get("plugin") ?? undefined}
            labels={{
              ...marketplaceLabels(t),
              unavailable: "The release catalog is unavailable.",
            }}
          />
        ) : (
          <p role="status">Loading plugins…</p>
        )}
      </PageMain>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Directory />);
