import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AppHeader,
  BrainoMark,
  PageMain,
  PluginMarketplace,
} from "@braino/ui";
import {
  LOCALE_PARAM,
  localeCookie,
  localeDirection,
  localeFor,
} from "@braino/shared/i18n";
import { I18nProvider, useT } from "@braino/shared/i18n/react";
import { LanguageMenu } from "../app/components/language-menu";
import { ThemeMenu } from "../app/components/theme-menu";
import { marketplaceLabels } from "../app/lib/marketplace-labels";
import {
  builtInPluginListings,
  withBuiltInPlugins,
} from "../app/lib/built-in-plugins";
import { themeFromCookies } from "../app/lib/theme";
import { catalogs } from "../app/locales/catalog";
import { pageCatalogs } from "./locales/catalog";
import "./style.css";

const repository = "https://github.com/BrainoInc/marketplace";
const query = new URLSearchParams(location.search);
const plugin = query.get("plugin") ?? "";
const view = query.get("view") === "publish" ? "publish" : "discover";
const picker = location.pathname === "/plugins/marketplace";
// The reader's theme and language, saved in this browser the way a workspace
// saves them.
const theme = themeFromCookies(document.cookie);
const locale = localeFor({
  url: location.href,
  cookies: document.cookie,
  languages: navigator.languages.join(),
});
if (query.has(LOCALE_PARAM)) document.cookie = localeCookie(locale);
document.documentElement.dataset.theme = theme;
document.documentElement.lang = locale;
document.documentElement.dir = localeDirection(locale);

const primaryButton =
  "neu-button inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground";
const workspaceKey = "braino.marketplace.workspace";

function Arrow({ back = false }) {
  return (
    <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
      {back ? "←" : "→"}
    </span>
  );
}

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
  const t = useT();
  const remembered = rememberedWorkspace();
  const picker =
    "/plugins/marketplace?" + new URLSearchParams({ plugin: listed.id });
  if (!remembered)
    return (
      <a className={primaryButton} href={picker}>
        {listed.builtIn ? t("Open in workspace") : t("Review access")}
        <Arrow />
      </a>
    );
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
      <a className={primaryButton} href={remembered.open(listed)}>
        <span className="min-w-0 break-all">
          {listed.builtIn
            ? t("Open in {workspace}", { workspace: remembered.name })
            : t("Install in {workspace}", { workspace: remembered.name })}
        </span>
        <Arrow />
      </a>
      <a href={picker} className="font-mono text-xs">
        {t("Use another workspace")}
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
        t(
          "Enter an HTTPS instance URL or a hosted workspace URL ending in /workspaces/your-workspace.",
        ),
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
        <Arrow back />
        {t("Back to the plugin")}
      </a>
      <form
        onSubmit={openWorkspace}
        className="neu-surface grid gap-5 rounded-lg p-6"
      >
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {listed.builtIn
              ? t("Open your workspace")
              : t("Review workspace access")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {listed.builtIn
              ? t(
                  "This plugin ships with Braino. Open your workspace to set it up.",
                )
              : t(
                  "Open your workspace to review permissions and install the plugin.",
                )}{" "}
            {t("This browser remembers the workspace for next time.")}
          </p>
        </div>
        <label className="grid gap-1.5 text-xs font-semibold">
          {t("Workspace URL")}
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
          {t("Open workspace")} <Arrow />
        </button>
      </form>
    </div>
  );
}

function Hero() {
  const t = useT();
  const promises = [
    t("Reviewed source"),
    t("Signed releases"),
    t("Declared access"),
  ];
  return (
    <section className="border-b border-border">
      <div className="mx-auto flex max-w-6xl items-center gap-10 px-6 py-9 sm:py-12 lg:py-16">
        <div className="max-w-2xl space-y-5">
          <p className="font-mono text-xs uppercase tracking-widest text-primary">
            {t("Plugin marketplace")}
          </p>
          <h1 className="text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-5xl sm:leading-[1.1]">
            {t("Connect Braino to the tools your team already uses.")}
          </h1>
          <p className="text-pretty text-base text-muted-foreground sm:text-lg">
            {t(
              "Maintainers review every plugin, sign each release and limit it to the access it declares. Browse here, then install from your workspace.",
            )}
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
  const t = useT();
  return (
    <div
      role="status"
      className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4"
    >
      <span className="sr-only">{t("Loading plugins…")}</span>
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
      <AppHeader
        home={
          <a
            href="/"
            aria-label={t("Braino plugin marketplace")}
            className="inline-flex items-center hover:opacity-80"
          >
            <BrainoMark height={28} />
          </a>
        }
        badges={
          <span className="hidden truncate text-xs text-muted-foreground sm:block">
            {t("Plugin marketplace")}
          </span>
        }
        signedOutAction={
          <nav aria-label="Braino" className="flex items-center gap-4">
            <a href="https://braino.dev" className="hidden sm:block">
              braino.dev
            </a>
            <a href={repository}>GitHub</a>
          </nav>
        }
        utilities={
          <>
            <ThemeMenu theme={theme} />
            <LanguageMenu location={location} />
          </>
        }
        menuLabel={t("Open navigation menu")}
        navigationLabel={t("Navigation")}
      />
      {landing && <Hero />}
      <PageMain className="flex-1 space-y-6 py-8">
        {!landing && !picker && (
          <h1 className="sr-only">{t("Plugin marketplace")}</h1>
        )}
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
              unavailable: t("The release catalog is unavailable."),
            }}
          />
        ) : (
          <Loading />
        )}
      </PageMain>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-6 font-mono text-xs text-muted-foreground">
          <p>{t("Every release in this directory is reviewed and signed.")}</p>
          <nav
            aria-label={t("Resources")}
            className="flex flex-wrap gap-x-5 gap-y-2 sm:ms-auto"
          >
            <a href={repository + "#publish-a-plugin"}>
              {t("Publishing guide")}
            </a>
            <a href={repository + "/releases/tag/catalog"}>
              {t("Signed catalog")}
            </a>
            <a href={repository + "/issues"}>{t("Report an issue")}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

Promise.all([catalogs.load(locale), pageCatalogs.load(locale)]).then(
  ([braino, page]) => {
    const catalog = { ...braino, ...page };
    document.title =
      (catalog["Plugin marketplace"] || "Plugin marketplace") + " · Braino";
    createRoot(document.getElementById("root")).render(
      <I18nProvider locale={locale} catalog={catalog}>
        <Directory />
      </I18nProvider>,
    );
  },
);
