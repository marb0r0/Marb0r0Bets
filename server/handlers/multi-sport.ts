import { normalizeSportsApiFixtures } from "../../src/lib/multi-sport.ts";
import { apiSportsDay } from "../api-sports.ts";
import { apiFootballKey } from "../env.ts";
import {
  applySecurityHeaders,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const rawSport = readQueryString(req, "sport");
  const date = readQueryString(req, "date");
  if ((rawSport !== "handball" && rawSport !== "futsal" && rawSport !== "volleyball") || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: "invalid_sport_or_date" });
  }
  if (rawSport !== "futsal") {
    const day = await apiSportsDay(rawSport, date, apiFootballKey());
    if ("events" in day) {
      res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=600");
      return res.status(200).json({ events: day.events, generatedAt: new Date(day.em).toISOString(), provider: "API-Sports", sport: rawSport });
    }
    // Sem esta fonte, o andebol ainda pode vir da outra; o voleibol não tem mais nenhuma.
    if (rawSport === "volleyball" || !process.env.SPORTS_API_KEY) {
      res.setHeader("Cache-Control", "public, s-maxage=300");
      return res.status(day.error === "sem_chave" ? 503 : 200).json({ ...(day.error === "sem_chave" ? { error: "missing_free_key" } : {}), motivo: day.error, provider: "API-Sports", events: [] });
    }
  }
  const sport: "handball" | "futsal" = rawSport as "handball" | "futsal";

  const key = process.env.SPORTS_API_KEY;
  if (!key) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "missing_free_key", provider: "SportsAPI", events: [] });
  }

  try {
    const url = `https://api.sportsapi.app/v2/fixtures?date=${encodeURIComponent(date)}&sport=${encodeURIComponent(sport)}&page=0`;
    const upstream = await fetch(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    const payload = (await upstream.json()) as { data?: unknown };
    if (!upstream.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res
        .status(upstream.status === 429 ? 429 : 502)
        .json({ error: "sportsapi_upstream_error", provider: "SportsAPI", events: [] });
    }
    const events = normalizeSportsApiFixtures(payload.data, sport);
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=21600");
    return res
      .status(200)
      .json({ events, generatedAt: new Date().toISOString(), provider: "SportsAPI", sport });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "sportsapi_unavailable", provider: "SportsAPI", events: [] });
  }
}
