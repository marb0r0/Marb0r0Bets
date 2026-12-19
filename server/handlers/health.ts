import { hasValidSession, isAuthConfigured } from "../auth.ts";
import { getSql } from "../db.ts";
import { getEspnProxyStats } from "../espn-proxy.ts";
import {
  applySecurityHeaders,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const base = {
    ok: true,
    mode: "production",
    runtime: "vercel",
    authConfigured: isAuthConfigured(),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  };

  if (readQueryString(req, "deep") === "1" && hasValidSession(req)) {
    let dbLatencyMs: number | null = null;
    let dbOk = false;
    if (process.env.DATABASE_URL) {
      const start = Date.now();
      try {
        await getSql()`SELECT 1`;
        dbLatencyMs = Date.now() - start;
        dbOk = true;
      } catch {
        dbLatencyMs = Date.now() - start;
        dbOk = false;
      }
    }
    return res.status(200).json({
      ...base,
      sportsApiConfigured: Boolean(process.env.SPORTS_API_KEY),
      ggscoreConfigured: Boolean(process.env.GGSCORE_API_KEY),
      dbOk,
      dbLatencyMs,
      espnCache: getEspnProxyStats(),
    });
  }

  return res.status(200).json(base);
}
