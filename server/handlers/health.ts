import { hasValidSession, isAuthConfigured } from "../auth.ts";
import { classifyDbError, getSql } from "../db.ts";
import { validateServerEnv } from "../env.ts";
import { getEspnProxyStats } from "../espn-proxy.ts";
import { loadSummary } from "../dados.ts";
import { buildOpsAlerts, feedResilience, MAX_COLLECTION_HOURS } from "../feed-resilience.ts";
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

  const summary = await loadSummary().catch(() => null), collected = Date.parse(summary?.em ?? "");
  const collectionHours = Number.isFinite(collected) ? Number(((Date.now() - collected) / 3_600_000).toFixed(1)) : null;
  const base = {
    ok: true,
    mode: process.env.VERCEL_ENV === "preview" ? "preview" : "production",
    runtime: "vercel",
    authConfigured: isAuthConfigured(),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    dados: { horas: collectionHours, atrasados: collectionHours === null || collectionHours > MAX_COLLECTION_HOURS },
  };

  if (readQueryString(req, "fontes") === "1" && hasValidSession(req)) {
    const on = (...names: string[]) => names.some((n) => Boolean(process.env[n]?.trim()));
    let base: { ok: boolean; motivo?: string } = { ok: false, motivo: "falta" };
    if (process.env.DATABASE_URL?.trim()) {
      try { await getSql()`SELECT 1`; base = { ok: true }; }
      catch (error) { const { reason } = classifyDbError(error); base = { ok: false, motivo: /quota/.test(reason) ? "quota" : reason }; }
    }
    return res.status(200).json({ base, fontes: { apisports: on("API_FOOTBALL_KEY", "APISPORTS_KEY"), odds: on("THE_ODDS_API_KEY"), reserva: on("FOOTBALL_DATA_KEY"), direto: on("SPORTSCORE_KEY"), futsal: on("SPORTS_API_KEY"), cs2: on("GGSCORE_API_KEY") } });
  }

  if (readQueryString(req, "deep") === "1" && hasValidSession(req)) {
    const envReport = validateServerEnv();
    let dbLatencyMs: number | null = null;
    let dbOk = false;
    let dbErrorReason: string | null = null;
    let dbErrorCode: string | null = null;
    if (process.env.DATABASE_URL) {
      const start = Date.now();
      try {
        await getSql()`SELECT 1`;
        dbLatencyMs = Date.now() - start;
        dbOk = true;
      } catch (err) {
        dbLatencyMs = Date.now() - start;
        dbOk = false;
        const diag = classifyDbError(err);
        dbErrorReason = diag.reason;
        dbErrorCode = diag.code;
      }
    }
    const espnCache = getEspnProxyStats();
    const feeds = feedResilience.getAllSnapshots(Date.now(), {
      espn: espnCache.maxDataAgeSec,
    });
    const alerts = buildOpsAlerts({
      dbOk,
      envEnvironment: envReport.environment,
      productionReady: envReport.productionReady,
      feeds,
      collectionHours,
    });
    const overallOk = dbOk && (envReport.environment !== "production" || envReport.productionReady);
    return res.status(overallOk ? 200 : 503).json({
      ...base,
      ok: overallOk,
      sportsApiConfigured: Boolean(process.env.SPORTS_API_KEY),
      ggscoreConfigured: Boolean(process.env.GGSCORE_API_KEY),
      dbOk,
      dbLatencyMs,
      ...(dbErrorReason ? { dbErrorReason } : {}),
      ...(dbErrorCode ? { dbErrorCode } : {}),
      uptimeSec: Math.round(process.uptime()),
      nodeVersion: process.version,
      env: envReport,
      espnCache,
      feeds,
      alerts,
    });
  }

  return res.status(200).json(base);
}
