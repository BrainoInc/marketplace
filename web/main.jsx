import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrainoMark, PageMain, PluginMarketplace } from "@braino/ui";
import { useT } from "@braino/shared/i18n/react";
import { marketplaceLabels } from "../app/lib/marketplace-labels";
import {
  builtInPluginListings,
  withBuiltInPlugins,
} from "../app/lib/built-in-plugins";
import "./style.css";

const repository = "https://github.com/BrainoInc/marketplace";
const query = new URLSearchParams(location.search);
const plugin = query.get("plugin") ?? "";
const view = query.get("view") === "publish" ? "publish" : "discover";
const picker = location.pathname === "/plugins/marketplace";
const promises = ["Reviewed source", "Signed releases", "Declared access"];

const primaryButton =
  "neu-button inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground";
const workspaceKey = "braino.marketplace.workspace";

// A workspace is an HTTPS Braino instance, or one hosted workspace on it.
function workspace(address) {
  try {
    const url = new URL(String(address).trim());
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.origin === location.origin
    )
      return null;
    const hosted = /^\/workspaces\/([a-zA-Z0-9_-]+)\/?$/.exec(url.pathname);
    if (!hosted && url.pathname !== "/") return null;
    return {
      address: url.origin + (hosted ? "/workspaces/" + hosted[1] : ""),
      name: url.host + (hosted ? "/" + hosted[1] : ""),
      // Where this workspace reviews a catalog plugin or sets up a built-in one.
      open(listed) {
        const target = new URL(url.origin);
        const review = new URLSearchParams({
          view: "discover",
          plugin: listed.id,
        }).toString();
        if (hosted) {
          target.pathname = "/workspaces/" + hosted[1] + "/plugins";
          target.search = review;
        } else if (listed.workspacePath) {
          target.pathname = listed.workspacePath;
        } else {
          target.pathname = "/plugins/marketplace";
          target.search = review;
        }
        return target.href;
      },
    };
  } catch {
    return null;
  }
}

// The reader's last workspace, so the next plugin is one click from it.
function rememberedWorkspace() {
  try {
    return workspace(localStorage.getItem(workspaceKey));
  } catch {
    return null;
  }
}

function InstallAction({ listed }) {
  const remembered = rememberedWorkspace();
  const picker =
    "/plugins/marketplace?" + new URLSearchParams({ plugin: listed.id });
  if (!remembered)
    return (
      <a className={primaryButton} href={picker}>
        {listed.builtIn ? "Open in workspace" : "Review access"}
        <span aria-hidden="true">→</span>
      </a>
    );
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
      <a className={primaryButton} href={remembered.open(listed)}>
        <span className="min-w-0 break-all">
          {listed.builtIn ? "Open in" : "Install in"} {remembered.name}
        </span>
        <span aria-hidden="true">→</span>
      </a>
      <a href={picker} className="font-mono text-xs">
        Use another workspace
      </a>
    </div>
  );
}

function WorkspacePicker() {
  const t = useT();
  const [url, setUrl] = useState(() => rememberedWorkspace()?.address ?? "");
  const [error, setError] = useState("");
  const listed = builtInPluginListings(t).find(
    (builtIn) => builtIn.id === plugin,
  ) ?? { id: plugin };
  function openWorkspace(event) {
    event.preventDefault();
    const chosen = workspace(url);
    if (!chosen)
      return setError(
        "Enter an HTTPS instance URL or a hosted workspace URL ending in /workspaces/your-workspace.",
      );
    try {
      localStorage.setItem(workspaceKey, chosen.address);
    } catch {
      // Private browsing: the workspace opens all the same, it is just not remembered.
    }
    location.assign(chosen.open(listed));
  }
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <a
        href={"/?" + new URLSearchParams({ view: "discover", plugin })}
        className="inline-flex items-center gap-1.5 font-mono text-xs"
      >
        <span aria-hidden="true">←</span>
        Back to the plugin
      </a>
      <form
        onSubmit={openWorkspace}
        className="neu-surface grid gap-5 rounded-lg p-6"
      >
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {listed.builtIn ? "Open your workspace" : "Review workspace access"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {listed.builtIn
              ? "This plugin ships with Braino. Open your workspace to set it up."
              : "Open your workspace to review permissions and install the plugin."}{" "}
            This browser remembers the workspace for next time.
          </p>
        </div>
        <label className="grid gap-1.5 text-xs font-semibold">
          Workspace URL
          <input
            className="rounded-md px-3 py-2 font-mono text-sm font-normal placeholder:text-muted-foreground"
            type="url"
            required
            placeholder="https://your-braino.example"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button className={primaryButton + " justify-self-start"}>
          Open workspace <span aria-hidden="true">→</span>
        </button>
      </form>
    </div>
  );
}

function Hero() {
  return (
    <section className="border-b border-border">
      <div className="mx-auto flex max-w-6xl items-center gap-10 px-6 py-9 sm:py-12 lg:py-16">
        <div className="max-w-2xl space-y-5">
          <p className="font-mono text-xs uppercase tracking-widest text-primary">
            Plugin marketplace
          </p>
          <h1 className="text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-5xl sm:leading-[1.1]">
            Connect Braino to the tools your team already uses.
          </h1>
          <p className="text-pretty text-base text-muted-foreground sm:text-lg">
            Maintainers review every plugin, sign each release and limit it to
            the access it declares. Browse here, then install from your
            workspace.
          </p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs text-muted-foreground">
            {promises.map((promise) => (
              <li key={promise} className="flex items-center gap-2">
                <span aria-hidden="true" className="text-primary">
                  ✓
                </span>
                {promise}
              </li>
            ))}
          </ul>
        </div>
        <BrainoMark
          raised
          variant="mark"
          height={184}
          ariaLabel=""
          className="ms-auto hidden shrink-0 lg:block"
        />
      </div>
    </section>
  );
}

function Loading() {
  return (
    <div
      role="status"
      className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4"
    >
      <span className="sr-only">Loading plugins…</span>
      {[0, 1, 2].map((card) => (
        <div
          key={card}
          className="neu-surface h-52 animate-pulse rounded-lg bg-muted"
        />
      ))}
    </div>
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
  const counts = new Map(totals.map((row) => [row.pluginId, row]));
  const data = catalog && {
    ...catalog,
    collections: [],
    plugins: withBuiltInPlugins(
      t,
      catalog.plugins.map((listed) => {
        const row = counts.get(listed.id);
        return {
          ...listed,
          statistics: row
            ? {
                scope: "marketplace",
                installs: row.installs,
                ratingCount: row.ratingCount,
                average: row.ratingCount
                  ? row.starTotal / row.ratingCount
                  : null,
              }
            : null,
        };
      }),
    ),
  };
  // The front page opens with the pitch; a plugin, the publishing guide and
  // the workspace picker get straight to the point.
  const landing = !picker && !plugin && view === "discover";
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-6 py-3">
          <a
            href="/"
            aria-label="Braino plugin marketplace"
            className="flex items-center gap-3"
          >
            <BrainoMark height={28} />
            <span className="hidden border-s border-border ps-3 font-mono text-xs text-muted-foreground sm:block">
              Plugin marketplace
            </span>
          </a>
          <nav
            aria-label="Braino"
            className="ms-auto flex items-center gap-5 font-mono text-xs"
          >
            <a href="https://braino.dev">braino.dev</a>
            <a href={repository}>GitHub</a>
          </nav>
        </div>
      </header>
      {landing && <Hero />}
      <PageMain className="flex-1 space-y-6 py-8">
        {!landing && !picker && <h1 className="sr-only">Plugin marketplace</h1>}
        {picker ? (
          <WorkspacePicker />
        ) : data ? (
          <PluginMarketplace
            directoryOnly
            directoryAction={(listed) => <InstallAction listed={listed} />}
            data={data}
            initialView={view}
            initialPlugin={plugin || undefined}
            labels={{
              ...marketplaceLabels(t),
              unavailable: "The release catalog is unavailable.",
            }}
          />
        ) : (
          <Loading />
        )}
      </PageMain>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-6 font-mono text-xs text-muted-foreground">
          <p>Every release in this directory is reviewed and signed.</p>
          <nav
            aria-label="Resources"
            className="flex flex-wrap gap-x-5 gap-y-2 sm:ms-auto"
          >
            <a href={repository + "#publish-a-plugin"}>Publishing guide</a>
            <a href={repository + "/releases/tag/catalog"}>Signed catalog</a>
            <a href={repository + "/issues"}>Report an issue</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<Directory />);
