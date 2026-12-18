import { normalizeSportsApiFixtures } from "../../src/lib/multi-sport.ts";
import {
  applySecurityHeaders,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const key = process.env.SPORTS_API_KEY;
  if (!key) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "missing_free_key", provider: "SportsAPI", events: [] });
  }

  try {
    const upstream = await fetch("https://api.sportsapi.app/v2/livescores", {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    const payload = (await upstream.json()) as { data?: unknown };
    if (!upstream.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res
        .status(upstream.status === 429 ? 429 : 502)
        .json({ error: "sportsapi_upstream_error", provider: "SportsAPI", events: [] });
    }
    const rows = Array.isArray(payload.data)
      ? payload.data.filter(
          (row): row is { sport: string } =>
            Boolean(row) &&
            typeof row === "object" &&
            ["handball", "futsal"].includes(String((row as { sport?: unknown }).sport))
        )
      : [];
    const events = normalizeSportsApiFixtures(rows);
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=1800");
    return res.status(200).json({ events, generatedAt: new Date().toISOString(), provider: "SportsAPI" });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "sportsapi_unavailable", provider: "SportsAPI", events: [] });
  }
}
