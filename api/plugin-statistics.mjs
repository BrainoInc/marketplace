import { collectStatistics, reporterConfig } from "../server/statistics.mjs";

export default async function statistics(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET")
    return response.status(405).setHeader("Allow", "GET").end();
  try {
    const sources = reporterConfig(
      process.env.MARKETPLACE_STATISTICS_SOURCES ?? "[]",
    );
    return response.status(200).json(await collectStatistics(sources));
  } catch {
    return response.status(503).json({ error: "Statistics unavailable" });
  }
}
