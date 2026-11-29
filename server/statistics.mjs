import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function reporterConfig(value) {
  const sources = JSON.parse(value);
  if (!Array.isArray(sources) || !sources.length)
    throw new Error("Configure at least one statistics reporter.");
  return sources.map(({ url, token }) => {
    const endpoint = new URL(url);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
      endpoint.hostname,
    );
    if (
      (endpoint.protocol !== "https:" &&
        !(endpoint.protocol === "http:" && loopback)) ||
      endpoint.username ||
      endpoint.password ||
      typeof token !== "string" ||
      !token.trim()
    ) {
      throw new Error("Invalid statistics reporter URL or credential.");
    }
    return { url: endpoint.href, token };
  });
}

function readReport(report) {
  if (
    !report ||
    typeof report.source !== "string" ||
    !report.source ||
    !Array.isArray(report.plugins)
  ) {
    throw new Error("Incomplete deployment report.");
  }
  const plugins = new Map();
  for (const row of report.plugins) {
    if (
      !row ||
      typeof row.pluginId !== "string" ||
      !row.pluginId ||
      plugins.has(row.pluginId) ||
      ![row.installs, row.ratingCount, row.starTotal].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) ||
      row.ratingCount > row.installs ||
      row.starTotal < row.ratingCount ||
      row.starTotal > 5 * row.ratingCount
    ) {
      throw new Error("Invalid plugin totals.");
    }
    plugins.set(row.pluginId, row);
  }
  return { source: report.source, plugins };
}

export async function collectStatistics(sources, fetcher = fetch) {
  const reports = await Promise.all(
    sources.map(async ({ url, token }) => {
      const res = await fetcher(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error("Deployment statistics unavailable.");
      return readReport(await res.json());
    }),
  );
  const deployments = new Map(reports.map((r) => [r.source, r.plugins]));
  const [first, ...others] = deployments.values();
  if (!first) throw new Error("No participating deployments.");
  const plugins = [];
  for (const row of first.values()) {
    // A deployment with an older release catalog cannot establish zero installs
    // for a plugin it did not report. Omit that total until all sources know it.
    const counts = others.map((report) => report.get(row.pluginId));
    if (counts.some((count) => !count)) continue;
    const total = {
      pluginId: row.pluginId,
      installs: row.installs,
      ratingCount: row.ratingCount,
      starTotal: row.starTotal,
    };
    for (const count of counts) {
      total.installs += count.installs;
      total.ratingCount += count.ratingCount;
      total.starTotal += count.starTotal;
    }
    plugins.push(total);
  }
  return { plugins };
}

export function statisticsServer(sources) {
  let pending;
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url !== "/v1/plugin-statistics") return res.writeHead(404).end();
    if (req.method !== "GET") return res.writeHead(405, { Allow: "GET" }).end();
    try {
      pending ??= collectStatistics(sources).finally(() => {
        pending = undefined;
      });
      const payload = await pending;
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(payload));
    } catch {
      res.writeHead(503).end();
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const sources = reporterConfig(
    process.env.MARKETPLACE_STATISTICS_SOURCES ?? "[]",
  );
  statisticsServer(sources).listen(
    Number(process.env.PORT ?? 8080),
    process.env.HOST ?? "127.0.0.1",
  );
}
