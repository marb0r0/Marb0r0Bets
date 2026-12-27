import fs from "node:fs";
import path from "node:path";
import type { Server } from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import oddsHandler from "./server/handlers/odds.ts";
import casasHandler from "./server/handlers/casas.ts";
import equipaHandler from "./server/handlers/equipa.ts";
import copiaHandler from "./server/handlers/copia.ts";
import conversaHandler from "./server/handlers/conversa.ts";
import avisosHandler from "./server/handlers/avisos.ts";
import aoVivoHandler from "./server/handlers/ao-vivo.ts";
import modalidadesHandler from "./server/handlers/modalidades.ts";
import dadosHandler from "./server/handlers/dados.ts";
import cs2Handler from "./server/handlers/cs2.ts";
import multiSportHandler from "./server/handlers/multi-sport.ts";
import multiSportLiveHandler from "./server/handlers/multi-sport-live.ts";
import { AiServiceError, runAiAnalysis } from "./server/ai.ts";
import { clearSessionCookie, createSessionToken, getSessionCookieName, isAuthConfigured, isUserLoginConfigured, passwordMatches, requireSameOrigin, requireSession, sessionCookieOptions, sessionRole } from "./server/auth.ts";
import { applyBankrollPlacement, BankrollPlacementError, preserveCommittedBankroll } from "./server/bankroll-placement.ts";
import { applyBankrollSettlement, BankrollSettlementError } from "./server/bankroll-settlement.ts";
import { fetchEspnJsonWithServerCache, isServerEspnRateLimited, isValidDateYyyymmdd, isValidSlug, registerEspnProxyRoutes } from "./server/espn-proxy.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  type ApiHandler,
  type ApiRequest,
  type ApiResponse,
  type QueryValue,
} from "./server/http-utils.ts";
import { mergeById } from "./server/workspace.ts";
import { AGENT_AUDIT_LEDGER_MAX_RECORDS, mergeImmutableAgentSnapshots, type DailyAgentPredictionRecord } from "./src/lib/agent-learning.ts";
import { loadServerBoard } from "./server/open-games.ts";
import { mergeBoardWithFallback, type Board } from "./src/lib/football.ts";
import betclicSlotsHandler from "./server/handlers/betclic-slots.ts";
import telegramHandler, { runScheduledPreMatchDigest } from "./server/handlers/telegram.ts";
import {
  mergeSlotSessionDeletes,
  mergeSlotSessions,
  sanitizeSlotFavorites,
  sanitizeSlotRtpOverrides,
  type SlotSessionStats,
} from "./src/lib/betclic-slots.ts";

function readArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

const cliPort = readArg("--port");
const envPort = process.env.PORT;
const nginxPort = process.env.NGINX_PORT || "8080";
const fallbackPort = process.env.DEFAULT_APP_PORT || "3000";
const effectivePort = cliPort || (envPort && envPort !== nginxPort ? envPort : fallbackPort);
const parsedPort = Number(effectivePort);
const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const host = readArg("--host") || process.env.HOST || "0.0.0.0";
const distDir = path.resolve(process.cwd(), "dist");
const dataDir = path.resolve(process.cwd(), ".data");
const isDev = process.env.NODE_ENV === "development";

const VITE_CLIENT_STUB = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay {}
`;

/* ── Persistent local store helpers (.data/*.json) ───────────────────────── */

function ensureDataDir() {
  try {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    // non-fatal if filesystem is read-only
  }
}

function readJsonFile<T>(filename: string, fallback: T): T {
  try {
    const file = path.join(dataDir, filename);
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filename: string, data: unknown) {
  try {
    ensureDataDir();
    const file = path.join(dataDir, filename);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), "utf-8");
    fs.renameSync(tmp, file);
  } catch {
    // non-fatal if filesystem is read-only
  }
}

/* ── Shared API Cache (protects free-tier quotas across reloads) ────────── */

type CachedApiEntry = {
  status: number;
  body: unknown;
  expiresAt: number;
  cachedAt: string;
};

const apiCache = new Map<string, CachedApiEntry>(
  Object.entries(readJsonFile<Record<string, CachedApiEntry>>("api-cache.json", {}))
);

function persistApiCache() {
  const pruned: Record<string, CachedApiEntry> = {};
  const now = Date.now();
  for (const [k, v] of apiCache.entries()) {
    if (v.expiresAt > now) pruned[k] = v;
  }
  writeJsonFile("api-cache.json", pruned);
}

function toApiRequest(req: Request, queryOverride?: Record<string, QueryValue>): ApiRequest {
  const query: Record<string, QueryValue> = queryOverride ? { ...queryOverride } : {};
  if (!queryOverride && req.query) {
    for (const [key, val] of Object.entries(req.query)) {
      if (typeof val === "string") {
        query[key] = val;
      } else if (Array.isArray(val)) {
        query[key] = val.filter((item): item is string => typeof item === "string");
      }
    }
  }
  return {
    method: req.method,
    url: req.originalUrl || req.url,
    headers: req.headers,
    query,
    body: req.body,
    socket: req.socket,
  };
}

async function runWithServerCache(
  cacheKey: string,
  ttlMs: number,
  handler: ApiHandler,
  req: Request,
  res: Response
) {
  const existing = apiCache.get(cacheKey);
  if (existing && existing.expiresAt > Date.now()) {
    res.setHeader("X-Cache", "HIT");
    res.setHeader("X-Cached-At", existing.cachedAt);
    res.status(existing.status).json(existing.body);
    return;
  }

  let capturedStatus = 200;
  let sent = false;

  const proxyRes: ApiResponse = {
    setHeader(name: string, value: string) {
      res.setHeader(name, value);
      return this;
    },
    status(code: number) {
      capturedStatus = code;
      res.status(code);
      return this;
    },
    json(body: unknown) {
      sent = true;
      if (capturedStatus >= 200 && capturedStatus < 300 && ttlMs > 0) {
        apiCache.set(cacheKey, {
          status: capturedStatus,
          body,
          expiresAt: Date.now() + ttlMs,
          cachedAt: new Date().toISOString(),
        });
        persistApiCache();
      }
      res.setHeader("X-Cache", "MISS");
      return res.json(body);
    },
  };

  await handler(toApiRequest(req), proxyRes);
  if (!sent && !res.headersSent) {
    res.status(502).json({ error: "upstream_no_response" });
  }
}

/* ── Persistent User Workspace Store (/api/state) ───────────────────────── */

type WorkspaceState = {
  betLedger: Array<Record<string, unknown>>;
  tipJournal: Array<Record<string, unknown>>;
  forecastRecords: Array<Record<string, unknown>>;
  liveForecastRecords: Array<Record<string, unknown>>;
  multiSportForecastRecords: Array<Record<string, unknown>>;
  agentAuditRecords: Array<Record<string, unknown>>;
  agentLearningState: Record<string, unknown> | null;
  agentFamilyStats: Record<string, Record<string, unknown>>;
  tipsterDiscipline: Record<string, unknown> | null;
  leagueMarketCalibration: Record<string, Record<string, unknown>>;
  familyHoldoutMeta: Record<string, unknown> | null;
  historicalResults: Array<Record<string, unknown>>;
  oddsSnapshots: Array<Record<string, unknown>>;
  closingOdds: Array<Record<string, unknown>>;
  bankroll: Record<string, unknown> | null;
  bankrollBets: Array<Record<string, unknown>>;
  challengeState: Record<string, unknown> | null;
  challengeHistory: Array<Record<string, unknown>>;
  slotSessions: Record<string, SlotSessionStats>;
  slotSessionsResetAt: string | null;
  slotSessionsDeletedAt: Record<string, string>;
  slotFavorites: string[];
  slotFavoritesUpdatedAt: string | null;
  slotRtpOverrides: Record<string, number>;
  slotRtpOverridesUpdatedAt: string | null;
  slip: Array<Record<string, unknown>>;
  slipUpdatedAt: string | null;
  stake: number | null;
  stakeUpdatedAt: string | null;
  updatedAt: string;
};

const defaultState = (): WorkspaceState => ({
  betLedger: [],
  tipJournal: [],
  forecastRecords: [],
  liveForecastRecords: [],
  multiSportForecastRecords: [],
  agentAuditRecords: [],
  agentLearningState: null,
  agentFamilyStats: {},
  tipsterDiscipline: null,
  leagueMarketCalibration: {},
  familyHoldoutMeta: null,
  historicalResults: [],
  oddsSnapshots: [],
  closingOdds: [],
  bankroll: null,
  bankrollBets: [],
  challengeState: null,
  challengeHistory: [],
  slotSessions: {},
  slotSessionsResetAt: null,
  slotSessionsDeletedAt: {},
  slotFavorites: [],
  slotFavoritesUpdatedAt: null,
  slotRtpOverrides: {},
  slotRtpOverridesUpdatedAt: null,
  slip: [],
  slipUpdatedAt: null,
  stake: null,
  stakeUpdatedAt: null,
  updatedAt: new Date().toISOString(),
});

let workspaceState: WorkspaceState = {
  ...defaultState(),
  ...readJsonFile<Partial<WorkspaceState>>("state-store.json", {}),
};

/* ── Server-Side Closing Line Collector (/api/closing-lines) ────────────── */

type TrackedOddsEntry = {
  matchId: string;
  leagueId: string;
  match: string;
  kickoff: string;
  openOdds: { home: number; draw: number; away: number } | null;
  latestOdds: { home: number; draw: number; away: number } | null;
  closingOdds: { home: number; draw: number; away: number } | null;
  lockedAt: string | null;
  updatedAt: string;
};

const closingStore = new Map<string, TrackedOddsEntry>(
  Object.entries(readJsonFile<Record<string, TrackedOddsEntry>>("closing-lines.json", {}))
);

function persistClosingStore() {
  const entries = Array.from(closingStore.entries()).slice(-1500);
  writeJsonFile("closing-lines.json", Object.fromEntries(entries));
}

function parseAmericanToDecimal(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === "EVEN") return 2.0;
  const n = Number(trimmed.replace("+", ""));
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return +(1 + n / 100).toFixed(3);
  return +(1 + 100 / Math.abs(n)).toFixed(3);
}

function extractEspnOdds(comp: Record<string, unknown>): { home: number; draw: number; away: number } | null {
  const oddsArr = Array.isArray(comp.odds) ? comp.odds : [];
  for (const o of oddsArr) {
    if (!o || typeof o !== "object") continue;
    const ml = (o as Record<string, unknown>).moneyline as Record<string, Record<string, Record<string, string>>> | undefined;
    if (!ml) continue;
    const h = parseAmericanToDecimal(ml.home?.close?.odds);
    const d = parseAmericanToDecimal(ml.draw?.close?.odds);
    const a = parseAmericanToDecimal(ml.away?.close?.odds);
    if (h && d && a && h > 1 && d > 1 && a > 1) return { home: h, draw: d, away: a };
  }
  return null;
}

async function pollClosingLinesOnce() {
  if (isServerEspnRateLimited()) return;
  const now = Date.now();
  const due = Array.from(closingStore.values()).filter((entry) => {
    if (entry.lockedAt) return false;
    const ko = Date.parse(entry.kickoff);
    if (!Number.isFinite(ko)) return false;
    // Monitor matches from 90 mins before kickoff up to 25 mins after kickoff
    return ko - now <= 90 * 60_000 && now - ko <= 25 * 60_000;
  });
  if (!due.length) return;

  const byLeagueDate = new Map<string, { leagueId: string; dateStr: string; items: TrackedOddsEntry[] }>();
  for (const item of due) {
    const dateStr = item.kickoff.slice(0, 10).replace(/-/g, "");
    if (!isValidSlug(item.leagueId) || !isValidDateYyyymmdd(dateStr)) continue;
    const bucketKey = `${item.leagueId}|${dateStr}`;
    const bucket = byLeagueDate.get(bucketKey) ?? { leagueId: item.leagueId, dateStr, items: [] };
    bucket.items.push(item);
    byLeagueDate.set(bucketKey, bucket);
  }

  let changed = false;
  for (const { leagueId, dateStr, items } of byLeagueDate.values()) {
    if (isServerEspnRateLimited()) break;
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/scoreboard?dates=${encodeURIComponent(dateStr)}`;
      const res = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:scoreboard:${leagueId}:${dateStr}`,
        targetUrl: url,
        ttlMs: 45_000,
        staleTtlMs: 30 * 60_000,
      });
      if (res.status !== 200 || !res.body || typeof res.body !== "object") continue;
      const json = res.body as { events?: Array<Record<string, unknown>> };
      const events = Array.isArray(json.events) ? json.events : [];
      const eventById = new Map(events.map((e) => [String(e.id), e]));

      for (const item of items) {
        const ev = eventById.get(item.matchId);
        if (!ev) continue;
        const comp = Array.isArray(ev.competitions) ? (ev.competitions[0] as Record<string, unknown> | undefined) : undefined;
        const statusObj = (ev.status as Record<string, Record<string, string>> | undefined)?.type;
        const phaseState = statusObj?.state;
        const freshOdds = comp ? extractEspnOdds(comp) : null;
        if (freshOdds && phaseState === "pre") {
          item.latestOdds = freshOdds;
          item.updatedAt = new Date().toISOString();
          changed = true;
        }
        if (phaseState === "in" || phaseState === "post" || Date.parse(item.kickoff) <= now) {
          const finalPreOdds = freshOdds && phaseState === "pre" ? freshOdds : item.latestOdds;
          if (finalPreOdds) {
            item.closingOdds = finalPreOdds;
            item.lockedAt = new Date().toISOString();
            item.updatedAt = item.lockedAt;
            changed = true;
          }
        }
      }
    } catch {
      // ignore transient upstream failures during background closing line capture
    }
  }
  if (changed) persistClosingStore();
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const startNs = process.hrtime.bigint();
    applySecurityHeaders(res, { includeCsp: process.env.NODE_ENV === "production" });
    if (
      req.path === "/" ||
      req.path === "/index.html" ||
      req.path === "/sw.js" ||
      req.path === "/dev-sw.js" ||
      req.path === "/manifest.webmanifest"
    ) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    } else if (req.path.startsWith("/assets/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
    if (req.path.startsWith("/api/")) {
      res.on("finish", () => {
        const ms = Number(process.hrtime.bigint() - startNs) / 1_000_000;
        if (res.statusCode >= 500 || ms >= 1500) {
          console.log(
            JSON.stringify({
              level: res.statusCode >= 500 ? "error" : "warn",
              event: "api_request",
              method: req.method,
              path: req.path,
              status: res.statusCode,
              durationMs: Number(ms.toFixed(1)),
              ts: new Date().toISOString(),
            })
          );
        }
      });
    }
    next();
  });
  app.use(express.json({ limit: "12mb" }));
  const useViteDev = isDev || !fs.existsSync(path.join(distDir, "index.html"));

  app.get(["/health", "/api/health"], (_req: Request, res: Response) => {
    res.status(200).json({
      ok: true,
      mode: useViteDev ? "development" : "production",
      trackedClosingLines: closingStore.size,
    });
  });

  app.all("/api/dados/:action", (req: Request, res: Response) => {
    const request = toApiRequest(req);
    void dadosHandler({ ...request, method: req.method, query: { ...request.query, action: String(req.params.action) } } as typeof request, res as unknown as ApiResponse);
  });

  app.all("/api/casas", (req: Request, res: Response) => {
    void casasHandler(toApiRequest(req), res as unknown as ApiResponse);
  });
  app.all("/api/equipa", (req: Request, res: Response) => {
    void equipaHandler(toApiRequest(req), res as unknown as ApiResponse);
  });
  app.all("/api/copia", (req: Request, res: Response) => {
    void copiaHandler(toApiRequest(req), res as unknown as ApiResponse);
  });
  app.all("/api/avisos/:action", (req: Request, res: Response) => {
    const own = toApiRequest(req);
    own.query = { ...own.query, action: String(req.params.action) };
    void avisosHandler(own, res as unknown as ApiResponse);
  });
  app.get("/api/conversa", (req: Request, res: Response) => { void conversaHandler(req as unknown as ApiRequest, res as unknown as ApiResponse); });
  app.all("/api/ao-vivo", (req: Request, res: Response) => {
    void aoVivoHandler(toApiRequest(req), res as unknown as ApiResponse);
  });

  app.all("/api/modalidades", (req: Request, res: Response) => {
    void modalidadesHandler(toApiRequest(req), res as unknown as ApiResponse);
  });

  app.all("/api/odds", (req: Request, res: Response) => {
    void oddsHandler(toApiRequest(req), res as unknown as ApiResponse);
  });

  app.all("/api/cs2", (req: Request, res: Response) => {
    if (req.method !== "GET") {
      void cs2Handler(toApiRequest(req), res as unknown as ApiResponse);
      return;
    }
    void runWithServerCache("cs2:upcoming", 12 * 60 * 60 * 1000, cs2Handler, req, res);
  });

  app.all("/api/multi-sport", (req: Request, res: Response) => {
    if (req.method !== "GET") {
      void multiSportHandler(toApiRequest(req), res as unknown as ApiResponse);
      return;
    }
    const sport = String(req.query.sport ?? "");
    const date = String(req.query.date ?? "");
    void runWithServerCache(
      `multi-sport:${sport}:${date}`,
      sport === "futsal" ? 6 * 60 * 60 * 1000 : 2 * 60 * 1000,
      multiSportHandler,
      req,
      res
    );
  });

  app.all("/api/multi-sport-live", (req: Request, res: Response) => {
    if (req.method !== "GET") {
      void multiSportLiveHandler(toApiRequest(req), res as unknown as ApiResponse);
      return;
    }
    void runWithServerCache("multi-sport-live", 30 * 60 * 1000, multiSportLiveHandler, req, res);
  });

  type CachedFootballBoardEntry = {
    board: Board;
    fetchedAt: number;
    expiresAt: number;
  };
  const footballBoardCache = new Map<string, CachedFootballBoardEntry>(
    Object.entries(readJsonFile<Record<string, CachedFootballBoardEntry>>("football-boards.json", {}))
  );
  const footballBoardInflight = new Map<string, Promise<{ status: number; payload: Board & { stale?: boolean } }>>();

  function persistFootballBoardCache() {
    const cutoff = Date.now() - 12 * 60 * 60_000;
    const valid = [...footballBoardCache.entries()]
      .filter(([, entry]) => entry.board.matches.length > 0 && entry.fetchedAt >= cutoff)
      .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
      .slice(0, 6);
    writeJsonFile("football-boards.json", Object.fromEntries(valid));
  }

  app.get("/api/football-board", async (req: Request, res: Response) => {
    const rawDate = String(req.query.date ?? "").trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate.replace(/-/g, "") : rawDate;
    const force = req.query.force === "1" || req.query.force === "true";
    if (!isValidDateYyyymmdd(date)) {
      res.status(400).json({ error: "invalid_date" });
      return;
    }

    const now = Date.now();
    const existing = footballBoardCache.get(date);
    const existingIsPartial = Boolean(
      existing && (existing.board.feedStatus === "partial" || existing.board.failedLeagues.length > 0)
    );
    const minForceGap = existingIsPartial ? 5_000 : 20_000;
    if (existing && ((!force && existing.expiresAt > now) || (force && now - existing.fetchedAt < minForceGap))) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Cache", "HIT");
      res.status(200).json({ ...existing.board, fromCache: true, stale: false });
      return;
    }

    let pending = footballBoardInflight.get(date);
    if (!pending) {
      pending = (async () => {
        const fresh = await loadServerBoard(date);
        const ts = Date.now();
        const prior = footballBoardCache.get(date);
        const merged = mergeBoardWithFallback(fresh, prior?.board ?? null);
        if (merged.matches.length > 0 || merged.feedStatus === "empty") {
          const isPartial = merged.feedStatus === "partial" || merged.failedLeagues.length > 0;
          const ttl = isPartial
            ? 25_000
            : merged.matches.some((m) => m.phase === "in")
              ? 60_000
              : 180_000;
          const severelyTruncated = fresh.failedLeagues.length >= 40 && fresh.matches.length < 5;
          const keepsCoverage =
            !prior ||
            !isPartial ||
            merged.matches.length >= prior.board.matches.length ||
            ts - prior.fetchedAt > 12 * 60 * 60_000;
          if (merged.matches.length > 0 && keepsCoverage) {
            footballBoardCache.set(date, { board: merged, fetchedAt: ts, expiresAt: ts + ttl });
            if (!severelyTruncated) {
              persistFootballBoardCache();
            }
          } else if (merged.feedStatus === "empty" && (!prior || ts - prior.fetchedAt > 12 * 60 * 60_000)) {
            footballBoardCache.set(date, { board: merged, fetchedAt: ts, expiresAt: ts + ttl });
          }
          return {
            status: 200,
            payload: {
              ...merged,
              fromCache: fresh.matches.length === 0 && merged.matches.length > 0 ? true : merged.fromCache,
              stale: false,
            },
          };
        }
        const staleHit = footballBoardCache.get(date);
        if (staleHit && staleHit.board.matches.length > 0 && ts - staleHit.fetchedAt <= 12 * 60 * 60_000) {
          return {
            status: 200,
            payload: {
              ...staleHit.board,
              fromCache: true,
              stale: true,
              feedStatus: "partial" as const,
            },
          };
        }
        return { status: 503, payload: { ...fresh, stale: false } };
      })().finally(() => {
        footballBoardInflight.delete(date);
      });
      footballBoardInflight.set(date, pending);
    }

    const result = await pending;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Cache", result.payload.stale ? "STALE" : "MISS");
    res.status(result.status).json(result.payload);
  });

  registerEspnProxyRoutes(app);

  app.get("/api/betclic-slots", async (req: Request, res: Response) => {
    await betclicSlotsHandler(req as never, res as never);
  });

  app.all(["/api/telegram", "/api/telegram/:action"], async (req: Request, res: Response) => {
    const action =
      typeof req.params.action === "string" && req.params.action.trim()
        ? req.params.action.trim()
        : typeof req.query?.action === "string" && req.query.action.trim()
          ? req.query.action.trim()
          : "status";
    const mergedQuery = { ...(req.query as Record<string, string | string[]>), action };
    const wrappedReq = new Proxy(req, {
      get(target, prop, receiver) {
        if (prop === "query") return mergedQuery;
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await telegramHandler(wrappedReq as never, res as never);
  });

  const ensureWorkspaceAccess = (req: Request, res: Response, checkOrigin = false) => {
    if (!isAuthConfigured()) return true;
    if (checkOrigin && !requireSameOrigin(req, res)) return false;
    return requireSession(req, res);
  };

  app.get("/api/auth/session", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isAuthConfigured()) {
      return res.status(200).json({ authenticated: true, authEnabled: false });
    }
    const role = sessionRole(_req);
    return res.status(200).json({ authenticated: Boolean(role), role, authEnabled: true });
  });

  app.post("/api/auth/login", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isAuthConfigured()) {
      return res.status(200).json({ authenticated: true, authEnabled: false });
    }
    if (!requireSameOrigin(req, res)) return;
    const rate = checkRateLimit(`local-login:${getClientAddress(req as never)}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      return res.status(429).json({ error: "too_many_login_attempts", retryAfter: rate.retryAfter });
    }
    const role = req.body?.role === "user" ? "user" : "admin";
    if (role === "user" && !isUserLoginConfigured()) return res.status(503).json({ error: "user_login_not_configured" });
    if (!passwordMatches(req.body?.password, role)) return res.status(401).json({ error: "invalid_credentials" });
    res.setHeader("Set-Cookie", getSessionCookieName() + "=" + createSessionToken(role) + "; " + sessionCookieOptions());
    return res.status(200).json({ authenticated: true, role });
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isAuthConfigured()) {
      return res.status(200).json({ authenticated: true, authEnabled: false });
    }
    if (!requireSameOrigin(req, res)) return;
    res.setHeader("Set-Cookie", getSessionCookieName() + "=; " + clearSessionCookie());
    return res.status(200).json({ authenticated: false });
  });

  app.post("/api/ai/analyze", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!requireSameOrigin(req, res)) return;
    if (!ensureWorkspaceAccess(req, res, true)) return;
    try {
      const result = await runAiAnalysis(req.body);
      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof AiServiceError) {
        return res.status(err.status).json({ error: err.code, message: err.message });
      }
      console.error("AI analyze endpoint error:", err);
      return res.status(502).json({
        error: "gemini_upstream_error",
        message: "Erro inesperado ao consultar o serviço de IA.",
      });
    }
  });

  /* ── Persistent Workspace State Endpoints ─────────────────────────────── */

  app.get("/api/state", (_req: Request, res: Response) => {
    if (!ensureWorkspaceAccess(_req, res, false)) return;
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(workspaceState);
  });

  app.post("/api/state", (req: Request, res: Response) => {
    if (!ensureWorkspaceAccess(req, res, true)) return;
    const body = (req.body ?? {}) as Partial<WorkspaceState>;
    const prevWorkspaceState = workspaceState;
    const nextWorkspaceState: WorkspaceState = {
      betLedger: mergeById(prevWorkspaceState.betLedger, body.betLedger, "id", 20000),
      tipJournal: mergeById(prevWorkspaceState.tipJournal, body.tipJournal, "id", 5000),
      forecastRecords: mergeById(prevWorkspaceState.forecastRecords, body.forecastRecords, "id", 2000),
      liveForecastRecords: mergeById(prevWorkspaceState.liveForecastRecords ?? [], body.liveForecastRecords, "id", 3000),
      multiSportForecastRecords: mergeById(prevWorkspaceState.multiSportForecastRecords ?? [], body.multiSportForecastRecords, "id", 10000),
      agentAuditRecords: mergeImmutableAgentSnapshots(
        (prevWorkspaceState.agentAuditRecords ?? []) as DailyAgentPredictionRecord[],
        body.agentAuditRecords as DailyAgentPredictionRecord[] | undefined,
        AGENT_AUDIT_LEDGER_MAX_RECORDS
      ) as unknown as Array<Record<string, unknown>>,
      agentLearningState:
        body.agentLearningState && typeof body.agentLearningState === "object"
          ? (() => {
              const incomingTime = Date.parse(String((body.agentLearningState as Record<string, unknown>).updatedAt ?? ""));
              const currentTime = Date.parse(String(prevWorkspaceState.agentLearningState?.updatedAt ?? ""));
              if (!prevWorkspaceState.agentLearningState || !Number.isFinite(currentTime) || incomingTime >= currentTime) {
                return body.agentLearningState as Record<string, unknown>;
              }
              return prevWorkspaceState.agentLearningState;
            })()
          : prevWorkspaceState.agentLearningState,
      agentFamilyStats: (() => {
        const mergedFamilies: Record<string, Record<string, unknown>> = {
          ...(prevWorkspaceState.agentFamilyStats && typeof prevWorkspaceState.agentFamilyStats === "object"
            ? prevWorkspaceState.agentFamilyStats
            : {}),
        };
        if (body.agentFamilyStats && typeof body.agentFamilyStats === "object" && !Array.isArray(body.agentFamilyStats)) {
          for (const [rawKey, rawVal] of Object.entries(body.agentFamilyStats)) {
            if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
            const val = rawVal as Record<string, unknown>;
            const key = rawKey.toLowerCase();
            const prev = mergedFamilies[key];
            const inObs = Math.max(0, Number(val.observations) || 0);
            const prevObs = Math.max(0, Number(prev?.observations) || 0);
            const inTime = Date.parse(String(val.updatedAt ?? ""));
            const prevTime = Date.parse(String(prev?.updatedAt ?? ""));
            if (
              !prev ||
              inObs > prevObs ||
              (inObs === prevObs && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime >= prevTime))
            ) {
              mergedFamilies[key] = {
                family: key,
                observations: inObs,
                hits: Math.max(0, Number(val.hits) || 0),
                brierSum: Math.max(0, Number(val.brierSum) || 0),
                updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : new Date().toISOString(),
              };
            }
          }
        }
        return mergedFamilies;
      })(),
      tipsterDiscipline:
        body.tipsterDiscipline && typeof body.tipsterDiscipline === "object"
          ? (() => {
              const incomingTime = Date.parse(String((body.tipsterDiscipline as Record<string, unknown>).updatedAt ?? ""));
              const currentTime = Date.parse(String(prevWorkspaceState.tipsterDiscipline?.updatedAt ?? ""));
              if (!prevWorkspaceState.tipsterDiscipline || !Number.isFinite(currentTime) || incomingTime >= currentTime) {
                return body.tipsterDiscipline as Record<string, unknown>;
              }
              return prevWorkspaceState.tipsterDiscipline;
            })()
          : prevWorkspaceState.tipsterDiscipline ?? null,
      leagueMarketCalibration: (() => {
        const mergedCal: Record<string, Record<string, unknown>> = {
          ...(prevWorkspaceState.leagueMarketCalibration && typeof prevWorkspaceState.leagueMarketCalibration === "object"
            ? prevWorkspaceState.leagueMarketCalibration
            : {}),
        };
        const totalN = (bins: unknown) =>
          Array.isArray(bins) ? bins.reduce((s: number, b: { n?: number }) => s + (Number(b?.n) || 0), 0) : -1;
        if (body.leagueMarketCalibration && typeof body.leagueMarketCalibration === "object" && !Array.isArray(body.leagueMarketCalibration)) {
          for (const [k, rawVal] of Object.entries(body.leagueMarketCalibration)) {
            if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
            const val = rawVal as Record<string, unknown>;
            if (!Array.isArray(val.bins) || val.bins.length !== 10) continue;
            const prev = mergedCal[k];
            const inN = totalN(val.bins);
            const prevN = prev ? totalN(prev.bins) : -1;
            const inTime = Date.parse(String(val.updatedAt ?? ""));
            const prevTime = Date.parse(String(prev?.updatedAt ?? ""));
            if (!prev || inN > prevN || (inN === prevN && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime >= prevTime))) {
              mergedCal[k] = val;
            }
          }
        }
        return mergedCal;
      })(),
      familyHoldoutMeta:
        body.familyHoldoutMeta && typeof body.familyHoldoutMeta === "object" && typeof body.familyHoldoutMeta.cutoff === "string"
          ? (() => {
              const inCut = Date.parse(String(body.familyHoldoutMeta.cutoff));
              const prevCut = Date.parse(String(prevWorkspaceState.familyHoldoutMeta?.cutoff ?? ""));
              return !prevWorkspaceState.familyHoldoutMeta || (Number.isFinite(inCut) && (!Number.isFinite(prevCut) || inCut >= prevCut))
                ? (body.familyHoldoutMeta as Record<string, unknown>)
                : prevWorkspaceState.familyHoldoutMeta;
            })()
          : prevWorkspaceState.familyHoldoutMeta ?? null,
      historicalResults: mergeById(prevWorkspaceState.historicalResults ?? [], body.historicalResults, "id", 5000),
      oddsSnapshots: mergeById(prevWorkspaceState.oddsSnapshots, body.oddsSnapshots, "matchId", 2000),
      closingOdds: mergeById(prevWorkspaceState.closingOdds ?? [], body.closingOdds, "matchId", 2000),
      bankroll:
        body.bankroll && typeof body.bankroll === "object"
          ? (() => {
              const incomingTime = Date.parse(String((body.bankroll as Record<string, unknown>).updatedAt ?? ""));
              const currentTime = Date.parse(String(prevWorkspaceState.bankroll?.updatedAt ?? ""));
              if (!prevWorkspaceState.bankroll || !Number.isFinite(currentTime) || incomingTime >= currentTime) {
                return body.bankroll as Record<string, unknown>;
              }
              return prevWorkspaceState.bankroll;
            })()
          : prevWorkspaceState.bankroll,
      bankrollBets: mergeById(prevWorkspaceState.bankrollBets, body.bankrollBets, "id", 5000),
      challengeState:
        body.challengeState && typeof body.challengeState === "object"
          ? (() => {
              const incomingTime = Date.parse(String((body.challengeState as Record<string, unknown>).updatedAt ?? ""));
              const currentTime = Date.parse(String(prevWorkspaceState.challengeState?.updatedAt ?? ""));
              if (!prevWorkspaceState.challengeState || !Number.isFinite(currentTime) || incomingTime >= currentTime) {
                return body.challengeState as Record<string, unknown>;
              }
              return prevWorkspaceState.challengeState;
            })()
          : prevWorkspaceState.challengeState,
      challengeHistory: mergeById(prevWorkspaceState.challengeHistory ?? [], body.challengeHistory, "id", 500),
      ...(() => {
        const prevResetAt =
          typeof prevWorkspaceState.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(prevWorkspaceState.slotSessionsResetAt))
            ? prevWorkspaceState.slotSessionsResetAt
            : null;
        const inResetAt =
          typeof body.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(body.slotSessionsResetAt))
            ? body.slotSessionsResetAt
            : null;
        const slotSessionsResetAt =
          inResetAt && (!prevResetAt || Date.parse(inResetAt) > Date.parse(prevResetAt))
            ? inResetAt
            : prevResetAt;
        const slotSessionsDeletedAt = mergeSlotSessionDeletes(
          prevWorkspaceState.slotSessionsDeletedAt ?? {},
          body.slotSessionsDeletedAt
        );
        return {
          slotSessionsResetAt,
          slotSessionsDeletedAt,
          slotSessions: mergeSlotSessions(
            prevWorkspaceState.slotSessions ?? {},
            body.slotSessions,
            slotSessionsResetAt,
            slotSessionsDeletedAt
          ),
        };
      })(),
      ...(() => {
        if (!Array.isArray(body.slotFavorites)) {
          return {
            slotFavorites: prevWorkspaceState.slotFavorites ?? [],
            slotFavoritesUpdatedAt: prevWorkspaceState.slotFavoritesUpdatedAt ?? null,
          };
        }
        const incomingTime = Date.parse(String(body.slotFavoritesUpdatedAt ?? ""));
        const currentTime = Date.parse(String(prevWorkspaceState.slotFavoritesUpdatedAt ?? ""));
        if (
          !prevWorkspaceState.slotFavoritesUpdatedAt ||
          !Number.isFinite(currentTime) ||
          (Number.isFinite(incomingTime) && incomingTime >= currentTime)
        ) {
          return {
            slotFavorites: sanitizeSlotFavorites(body.slotFavorites),
            slotFavoritesUpdatedAt:
              typeof body.slotFavoritesUpdatedAt === "string"
                ? body.slotFavoritesUpdatedAt
                : new Date().toISOString(),
          };
        }
        return {
          slotFavorites: prevWorkspaceState.slotFavorites ?? [],
          slotFavoritesUpdatedAt: prevWorkspaceState.slotFavoritesUpdatedAt ?? null,
        };
      })(),
      ...(() => {
        if (!body.slotRtpOverrides || typeof body.slotRtpOverrides !== "object" || Array.isArray(body.slotRtpOverrides)) {
          return {
            slotRtpOverrides: prevWorkspaceState.slotRtpOverrides ?? {},
            slotRtpOverridesUpdatedAt: prevWorkspaceState.slotRtpOverridesUpdatedAt ?? null,
          };
        }
        const incomingTime = Date.parse(String(body.slotRtpOverridesUpdatedAt ?? ""));
        const currentTime = Date.parse(String(prevWorkspaceState.slotRtpOverridesUpdatedAt ?? ""));
        if (
          !prevWorkspaceState.slotRtpOverridesUpdatedAt ||
          !Number.isFinite(currentTime) ||
          (Number.isFinite(incomingTime) && incomingTime >= currentTime)
        ) {
          return {
            slotRtpOverrides: sanitizeSlotRtpOverrides(body.slotRtpOverrides),
            slotRtpOverridesUpdatedAt:
              typeof body.slotRtpOverridesUpdatedAt === "string"
                ? body.slotRtpOverridesUpdatedAt
                : new Date().toISOString(),
          };
        }
        return {
          slotRtpOverrides: prevWorkspaceState.slotRtpOverrides ?? {},
          slotRtpOverridesUpdatedAt: prevWorkspaceState.slotRtpOverridesUpdatedAt ?? null,
        };
      })(),
      ...(() => {
        if (!Array.isArray(body.slip)) {
          return {
            slip: prevWorkspaceState.slip ?? [],
            slipUpdatedAt: prevWorkspaceState.slipUpdatedAt ?? null,
          };
        }
        const incomingTime = Date.parse(String(body.slipUpdatedAt ?? ""));
        const currentTime = Date.parse(String(prevWorkspaceState.slipUpdatedAt ?? ""));
        if (!prevWorkspaceState.slipUpdatedAt || !Number.isFinite(currentTime) || (Number.isFinite(incomingTime) && incomingTime >= currentTime)) {
          return {
            slip: body.slip.slice(0, 40) as Array<Record<string, unknown>>,
            slipUpdatedAt: typeof body.slipUpdatedAt === "string" ? body.slipUpdatedAt : new Date().toISOString(),
          };
        }
        return {
          slip: prevWorkspaceState.slip ?? [],
          slipUpdatedAt: prevWorkspaceState.slipUpdatedAt ?? null,
        };
      })(),
      ...(() => {
        if (typeof body.stake !== "number" || !Number.isFinite(body.stake) || body.stake <= 0) {
          return {
            stake: prevWorkspaceState.stake ?? null,
            stakeUpdatedAt: prevWorkspaceState.stakeUpdatedAt ?? null,
          };
        }
        const incomingTime = Date.parse(String(body.stakeUpdatedAt ?? ""));
        const currentTime = Date.parse(String(prevWorkspaceState.stakeUpdatedAt ?? ""));
        if (
          !prevWorkspaceState.stakeUpdatedAt ||
          !Number.isFinite(currentTime) ||
          (Number.isFinite(incomingTime) && incomingTime >= currentTime)
        ) {
          return {
            stake: body.stake,
            stakeUpdatedAt: typeof body.stakeUpdatedAt === "string" ? body.stakeUpdatedAt : new Date().toISOString(),
          };
        }
        return {
          stake: prevWorkspaceState.stake ?? null,
          stakeUpdatedAt: prevWorkspaceState.stakeUpdatedAt ?? null,
        };
      })(),
      updatedAt: new Date().toISOString(),
    };
    workspaceState = preserveCommittedBankroll(prevWorkspaceState, nextWorkspaceState) as WorkspaceState;
    writeJsonFile("state-store.json", workspaceState);
    res.status(200).json(workspaceState);
  });

  app.post("/api/bankroll/place", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!ensureWorkspaceAccess(req, res, true)) return;
    try {
      const result = applyBankrollPlacement(workspaceState, (req.body ?? {}) as Record<string, unknown>);
      workspaceState = { ...defaultState(), ...result.payload };
      writeJsonFile("state-store.json", workspaceState);
      return res.status(200).json({
        ok: true,
        stake: result.stake,
        bet: result.bet,
        snap: result.snap,
      });
    } catch (err) {
      if (err instanceof BankrollPlacementError) {
        return res.status(err.status).json({
          ok: false,
          error: err.code,
          message: err.message,
        });
      }
      console.error("Bankroll placement endpoint error:", err);
      return res.status(500).json({
        ok: false,
        error: "bankroll_place_failed",
        message: "Erro ao registar a stake no servidor.",
      });
    }
  });

  app.post("/api/bankroll/settle", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!ensureWorkspaceAccess(req, res, true)) return;
    try {
      const result = applyBankrollSettlement(workspaceState, (req.body ?? {}) as Record<string, unknown>);
      workspaceState = { ...defaultState(), ...result.payload };
      writeJsonFile("state-store.json", workspaceState);
      return res.status(200).json({
        ok: true,
        bet: result.bet,
        snap: result.snap,
        pnl: result.pnl,
        alreadySettled: result.alreadySettled,
      });
    } catch (err) {
      if (err instanceof BankrollSettlementError) {
        return res.status(err.status).json({
          ok: false,
          error: err.code,
          message: err.message,
        });
      }
      console.error("Bankroll settlement endpoint error:", err);
      return res.status(500).json({
        ok: false,
        error: "bankroll_settle_failed",
        message: "Erro ao liquidar a aposta no servidor.",
      });
    }
  });

  /* ── Closing Line Collector Endpoints ─────────────────────────────────── */

  app.get("/api/closing-lines", (_req: Request, res: Response) => {
    if (!ensureWorkspaceAccess(_req, res, false)) return;
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      items: Array.from(closingStore.values()),
      updatedAt: new Date().toISOString(),
    });
  });

  app.post("/api/closing-lines/track", (req: Request, res: Response) => {
    if (!ensureWorkspaceAccess(req, res, true)) return;
    const rows = Array.isArray(req.body?.matches) ? req.body.matches : [];
    const nowIso = new Date().toISOString();
    let updated = 0;

    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const matchId = typeof r.matchId === "string" ? r.matchId : "";
      const leagueId = typeof r.leagueId === "string" ? r.leagueId : "";
      const kickoff = typeof r.kickoff === "string" ? r.kickoff : "";
      const match = typeof r.match === "string" ? r.match : "";
      const odds = r.odds as { home?: number; draw?: number; away?: number } | undefined;
      if (!matchId || !leagueId || !kickoff) continue;

      const validOdds =
        odds &&
        Number.isFinite(odds.home) &&
        Number.isFinite(odds.draw) &&
        Number.isFinite(odds.away) &&
        (odds.home ?? 0) > 1 &&
        (odds.draw ?? 0) > 1 &&
        (odds.away ?? 0) > 1
          ? { home: odds.home!, draw: odds.draw!, away: odds.away! }
          : null;

      const prev = closingStore.get(matchId);
      const koMs = Date.parse(kickoff);
      const alreadyStarted = Number.isFinite(koMs) && koMs <= Date.now();

      if (!prev) {
        closingStore.set(matchId, {
          matchId,
          leagueId,
          match,
          kickoff,
          openOdds: alreadyStarted ? null : validOdds,
          latestOdds: alreadyStarted ? null : validOdds,
          closingOdds: null,
          lockedAt: null,
          updatedAt: nowIso,
        });
        updated++;
      } else if (!prev.lockedAt && validOdds) {
        if (!alreadyStarted) {
          if (!prev.openOdds) prev.openOdds = validOdds;
          prev.latestOdds = validOdds;
          prev.updatedAt = nowIso;
        } else if (prev.latestOdds) {
          // Only a price observed before kickoff can be treated as a closing line.
          prev.closingOdds = prev.latestOdds;
          prev.lockedAt = nowIso;
          prev.updatedAt = nowIso;
          updated++;
        }
      }
    }

    if (updated > 0) persistClosingStore();
    res.status(200).json({ tracked: closingStore.size, updated });
  });

  app.get("/api/telemetry", (_req: Request, res: Response) => {
    if (!ensureWorkspaceAccess(_req, res, false)) return;
    res.setHeader("Cache-Control", "no-store");
    let lockedCount = 0;
    for (const item of closingStore.values()) {
      if (item.lockedAt && item.closingOdds) lockedCount++;
    }
    res.status(200).json({
      closingLinesTracked: closingStore.size,
      closingLinesLocked: lockedCount,
      stateCounts: {
        betLedger: workspaceState.betLedger.length,
        tipJournal: workspaceState.tipJournal.length,
        forecastRecords: workspaceState.forecastRecords.length,
        liveForecastRecords: workspaceState.liveForecastRecords?.length ?? 0,
        multiSportForecastRecords: workspaceState.multiSportForecastRecords?.length ?? 0,
        agentAuditRecords: workspaceState.agentAuditRecords?.length ?? 0,
        challengeHistory: workspaceState.challengeHistory?.length ?? 0,
        slotSessions: Object.keys(workspaceState.slotSessions ?? {}).length,
        slotFavorites: workspaceState.slotFavorites?.length ?? 0,
        slip: workspaceState.slip?.length ?? 0,
      },
      updatedAt: workspaceState.updatedAt,
      serverTime: new Date().toISOString(),
    });
  });

  const closingStartupTimer = setTimeout(() => {
    void pollClosingLinesOnce();
  }, 3500);
  closingStartupTimer.unref();

  const closingInterval = setInterval(() => {
    void pollClosingLinesOnce();
  }, 4 * 60 * 1000);
  closingInterval.unref();

  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
    const tgInterval = setInterval(() => {
      void runScheduledPreMatchDigest({ mode: "digest" }).catch((err) => {
        console.error(JSON.stringify({ event: "telegram_auto_digest_error", error: err instanceof Error ? err.message : String(err) }));
      });
    }, 6 * 60 * 60 * 1000);
    tgInterval.unref();
  }

  let viteInstance: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  let vitePromise: Promise<{ middlewares: express.RequestHandler; close: () => Promise<void> }> | null = null;

  // Any unmatched /api/* request must return JSON 404 instead of falling through to SPA HTML.
  app.use("/api", (req: Request, res: Response) => {
    res.status(404).json({ error: "not_found", path: req.originalUrl });
  });

  if (useViteDev) {
    app.get("/@vite/client", (_req: Request, res: Response) => {
      res.type("application/javascript").send(VITE_CLIENT_STUB);
    });

    vitePromise = import("vite")
      .then(({ createServer }) =>
        createServer({
          server: {
            middlewareMode: true,
            host,
            port,
            allowedHosts: true,
            hmr: false,
            ws: false,
          },
          appType: "spa",
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      });

    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite dev middleware:", err);
    });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        const vite = viteInstance ?? (await vitePromise);
        if (!vite) {
          next();
          return;
        }
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith(".html") ||
            filePath.endsWith("sw.js") ||
            filePath.endsWith(".webmanifest")
          ) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          }
        },
      })
    );
    app.use((_req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const httpServer: Server = app.listen(port, host, () => {
    console.log(`Marb0r0Bets server listening on http://${host}:${port}`);
  });

  httpServer.on("error", (err) => {
    console.error(`Marb0r0Bets server error on ${host}:${port}:`, err);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(closingInterval);
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    forceTimer.unref();

    Promise.resolve(viteInstance ? viteInstance.close() : undefined)
      .catch(() => undefined)
      .finally(() => {
        httpServer.close(() => {
          clearTimeout(forceTimer);
          process.exit(0);
        });
      });
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Fatal error starting Marb0r0Bets server:", err);
  process.exit(1);
});
