import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";

type ServerEspnCacheEntry = {
  body: unknown;
  cachedAt: number;
  expiresAt: number;
  staleUntil: number;
};

type FetchResult = {
  status: number;
  body: unknown;
  cacheHeader: "HIT" | "MISS" | "STALE";
};

const MAX_MEMORY_ENTRIES = 500;
const MAX_DISK_ENTRIES = 250;
const SERVER_RATE_LIMIT_COOLDOWN_MS = 90_000;

const ALLOWED_MULTI_SPORT_TYPES = new Set([
  "basketball",
  "hockey",
  "baseball",
  "football",
  "tennis",
  "mma",
]);

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), ".data");
const ESPN_CACHE_FILENAME = "espn-cache.json";

const cacheStore = new Map<string, ServerEspnCacheEntry>();
const inflightStore = new Map<string, Promise<FetchResult>>();
let serverRateLimitedUntil = 0;
let initializedFromDisk = false;
let diskDirtyTimer: ReturnType<typeof setTimeout> | null = null;

function ensureDiskHydrated(dataDir = DEFAULT_DATA_DIR): void {
  if (initializedFromDisk) return;
  initializedFromDisk = true;
  try {
    const file = path.join(dataDir, ESPN_CACHE_FILENAME);
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, ServerEspnCacheEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.staleUntil === "number" && v.staleUntil > now && v.body !== undefined) {
        cacheStore.set(k, v);
      }
    }
  } catch {
    // Non-fatal if cache file is corrupt or unreadable
  }
}

function schedulePersistDisk(dataDir = DEFAULT_DATA_DIR): void {
  if (diskDirtyTimer) return;
  diskDirtyTimer = setTimeout(() => {
    diskDirtyTimer = null;
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      const now = Date.now();
      const valid = [...cacheStore.entries()]
        .filter(([, entry]) => entry.staleUntil > now)
        .sort((a, b) => b[1].cachedAt - a[1].cachedAt)
        .slice(0, MAX_DISK_ENTRIES);
      const file = path.join(dataDir, ESPN_CACHE_FILENAME);
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(valid)), "utf-8");
      fs.renameSync(tmp, file);
    } catch {
      // Non-fatal on read-only filesystem
    }
  }, 400);
  diskDirtyTimer.unref?.();
}

function pruneMemory(): void {
  if (cacheStore.size <= MAX_MEMORY_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of cacheStore.entries()) {
    if (v.staleUntil <= now) cacheStore.delete(k);
    if (cacheStore.size <= MAX_MEMORY_ENTRIES) return;
  }
  const sorted = [...cacheStore.entries()].sort((a, b) => a[1].cachedAt - b[1].cachedAt);
  const remove = cacheStore.size - MAX_MEMORY_ENTRIES;
  for (let i = 0; i < remove; i++) {
    cacheStore.delete(sorted[i][0]);
  }
}

export function isServerEspnRateLimited(): boolean {
  return Date.now() < serverRateLimitedUntil;
}

export function noteServerEspnBlocked(ms = SERVER_RATE_LIMIT_COOLDOWN_MS): void {
  const target = Date.now() + Math.max(10_000, ms);
  if (target > serverRateLimitedUntil) {
    serverRateLimitedUntil = target;
  }
}

export function resetServerEspnProxyForTests(): void {
  cacheStore.clear();
  inflightStore.clear();
  serverRateLimitedUntil = 0;
  initializedFromDisk = true;
}

export function isValidSlug(value: string): boolean {
  return /^[a-z0-9._-]{2,48}$/i.test(value) && !value.includes("..");
}

export function isValidNumericId(value: string): boolean {
  return /^\d{1,15}$/.test(value);
}

export function isValidSeason(value: string): boolean {
  if (!/^\d{4}$/.test(value)) return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1900 && n <= 2200;
}

export function isValidDateYyyymmdd(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function resolvePhaseTtl(
  phase: string,
  payload?: unknown
): { ttlMs: number; staleTtlMs: number } {
  let effective = phase === "post" || phase === "in" ? phase : "pre";
  if (payload && typeof payload === "object") {
    const header = (payload as Record<string, unknown>).header as Record<string, unknown> | undefined;
    const comps = Array.isArray(header?.competitions)
      ? (header.competitions as Array<Record<string, unknown>>)
      : [];
    const statusObj = comps[0]?.status as Record<string, Record<string, unknown>> | undefined;
    const state = statusObj?.type?.state;
    if (state === "post" || statusObj?.type?.completed === true) effective = "post";
    else if (state === "in") effective = "in";
  }
  if (effective === "post") {
    return { ttlMs: 24 * 60 * 60_000, staleTtlMs: 72 * 60 * 60_000 };
  }
  if (effective === "in") {
    return { ttlMs: 25_000, staleTtlMs: 5 * 60_000 };
  }
  return { ttlMs: 5 * 60_000, staleTtlMs: 6 * 60 * 60_000 };
}

export async function fetchEspnJsonWithServerCache(options: {
  cacheKey: string;
  targetUrl: string;
  ttlMs: number;
  staleTtlMs: number;
  persistToDisk?: boolean;
  dynamicTtl?: (payload: unknown) => { ttlMs: number; staleTtlMs: number };
  fetcher?: typeof fetch;
}): Promise<FetchResult> {
  ensureDiskHydrated();
  const now = Date.now();
  const existing = cacheStore.get(options.cacheKey);
  if (existing && existing.expiresAt > now) {
    return { status: 200, body: existing.body, cacheHeader: "HIT" };
  }

  const pending = inflightStore.get(options.cacheKey);
  if (pending) return pending;

  const staleCandidate =
    existing && existing.staleUntil > now ? existing : null;

  const task = (async (): Promise<FetchResult> => {
    if (isServerEspnRateLimited()) {
      if (staleCandidate) {
        return { status: 200, body: staleCandidate.body, cacheHeader: "STALE" };
      }
      return { status: 503, body: { error: "espn_rate_limited" }, cacheHeader: "MISS" };
    }

    const doFetch = options.fetcher ?? fetch;
    try {
      const resp = await doFetch(options.targetUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(9000),
      });
      if (resp.status === 403 || resp.status === 429) {
        noteServerEspnBlocked();
        if (staleCandidate) {
          return { status: 200, body: staleCandidate.body, cacheHeader: "STALE" };
        }
        return { status: 503, body: { error: "espn_rate_limited" }, cacheHeader: "MISS" };
      }
      if (!resp.ok) {
        if (staleCandidate) {
          return { status: 200, body: staleCandidate.body, cacheHeader: "STALE" };
        }
        return {
          status: resp.status === 404 ? 404 : 502,
          body: { error: "espn_upstream_error", status: resp.status },
          cacheHeader: "MISS",
        };
      }
      const payload = (await resp.json()) as unknown;
      const ttlConfig = options.dynamicTtl
        ? options.dynamicTtl(payload)
        : { ttlMs: options.ttlMs, staleTtlMs: options.staleTtlMs };
      const ts = Date.now();
      cacheStore.set(options.cacheKey, {
        body: payload,
        cachedAt: ts,
        expiresAt: ts + ttlConfig.ttlMs,
        staleUntil: ts + ttlConfig.staleTtlMs,
      });
      pruneMemory();
      if (options.persistToDisk) {
        schedulePersistDisk();
      }
      return { status: 200, body: payload, cacheHeader: "MISS" };
    } catch {
      if (staleCandidate) {
        return { status: 200, body: staleCandidate.body, cacheHeader: "STALE" };
      }
      return { status: 503, body: { error: "espn_fetch_failed" }, cacheHeader: "MISS" };
    }
  })().finally(() => {
    inflightStore.delete(options.cacheKey);
  });

  inflightStore.set(options.cacheKey, task);
  return task;
}

function sendProxyResult(res: Response, result: FetchResult): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Cache", result.cacheHeader);
  res.status(result.status).json(result.body);
}

export function registerEspnProxyRoutes(
  app: Express,
  fetcher: typeof fetch = fetch
): void {
  app.get("/api/espn/soccer/summary", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    const eventId = String(req.query.eventId ?? "").trim();
    const phase = String(req.query.phase ?? "pre").trim();
    if (!isValidSlug(leagueId) || !isValidNumericId(eventId)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const baseTtl = resolvePhaseTtl(phase);
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:summary:${leagueId}:${eventId}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/summary?event=${encodeURIComponent(eventId)}`,
      ttlMs: baseTtl.ttlMs,
      staleTtlMs: baseTtl.staleTtlMs,
      persistToDisk: true,
      dynamicTtl: (payload) => resolvePhaseTtl(phase, payload),
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/soccer/standings", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    const season = String(req.query.season ?? "").trim();
    if (!isValidSlug(leagueId) || (season !== "" && !isValidSeason(season))) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const query = season ? `?season=${encodeURIComponent(season)}` : "";
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:standings:${leagueId}:${season || "current"}`,
      targetUrl: `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(leagueId)}/standings${query}`,
      ttlMs: 30 * 60_000,
      staleTtlMs: 24 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/soccer/teams", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    if (!isValidSlug(leagueId)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:teams:${leagueId}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams?limit=1000`,
      ttlMs: 12 * 60 * 60_000,
      staleTtlMs: 72 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/soccer/roster", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    const teamId = String(req.query.teamId ?? "").trim();
    if (!isValidSlug(leagueId) || !isValidNumericId(teamId)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:roster:${leagueId}:${teamId}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(teamId)}/roster`,
      ttlMs: 6 * 60 * 60_000,
      staleTtlMs: 48 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/soccer/schedule", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    const teamId = String(req.query.teamId ?? "").trim();
    const season = String(req.query.season ?? "").trim();
    if (!isValidSlug(leagueId) || !isValidNumericId(teamId) || !isValidSeason(season)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:schedule:${leagueId}:${teamId}:${season}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(teamId)}/schedule?season=${encodeURIComponent(season)}`,
      ttlMs: 20 * 60_000,
      staleTtlMs: 12 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/soccer/player-stats", async (req: Request, res: Response) => {
    const leagueId = String(req.query.leagueId ?? "").trim();
    const athleteId = String(req.query.athleteId ?? "").trim();
    if (!isValidSlug(leagueId) || !isValidNumericId(athleteId)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `soccer:player-stats:${leagueId}:${athleteId}`,
      targetUrl: `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${encodeURIComponent(leagueId)}/athletes/${encodeURIComponent(athleteId)}/statistics`,
      ttlMs: 6 * 60 * 60_000,
      staleTtlMs: 48 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/multi-sport/scoreboard", async (req: Request, res: Response) => {
    const espnSport = String(req.query.espnSport ?? "").trim();
    const slug = String(req.query.slug ?? "").trim();
    const date = String(req.query.date ?? "").trim();
    if (
      !ALLOWED_MULTI_SPORT_TYPES.has(espnSport) ||
      !isValidSlug(slug) ||
      !isValidDateYyyymmdd(date)
    ) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `ms:scoreboard:${espnSport}:${slug}:${date}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/${encodeURIComponent(espnSport)}/${encodeURIComponent(slug)}/scoreboard?dates=${encodeURIComponent(date)}`,
      ttlMs: 90_000,
      staleTtlMs: 12 * 60 * 60_000,
      persistToDisk: true,
      dynamicTtl: (payload) => {
        const events = Array.isArray((payload as Record<string, unknown>)?.events)
          ? ((payload as Record<string, unknown>).events as Array<Record<string, unknown>>)
          : [];
        const hasLive = events.some((ev) => {
          const st = (ev.status as Record<string, Record<string, unknown>> | undefined)?.type?.state;
          return st === "in";
        });
        const allPost =
          events.length > 0 &&
          events.every((ev) => {
            const st = (ev.status as Record<string, Record<string, unknown>> | undefined)?.type?.state;
            return st === "post";
          });
        return {
          ttlMs: allPost ? 6 * 60 * 60_000 : hasLive ? 30_000 : 90_000,
          staleTtlMs: 12 * 60 * 60_000,
        };
      },
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/multi-sport/standings", async (req: Request, res: Response) => {
    const espnSport = String(req.query.espnSport ?? "").trim();
    const slug = String(req.query.slug ?? "").trim();
    if (!ALLOWED_MULTI_SPORT_TYPES.has(espnSport) || !isValidSlug(slug)) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `ms:standings:${espnSport}:${slug}`,
      targetUrl: `https://site.api.espn.com/apis/v2/sports/${encodeURIComponent(espnSport)}/${encodeURIComponent(slug)}/standings`,
      ttlMs: 30 * 60_000,
      staleTtlMs: 24 * 60 * 60_000,
      persistToDisk: true,
      fetcher,
    });
    sendProxyResult(res, result);
  });

  app.get("/api/espn/multi-sport/summary", async (req: Request, res: Response) => {
    const espnSport = String(req.query.espnSport ?? "").trim();
    const slug = String(req.query.slug ?? "").trim();
    const eventId = String(req.query.eventId ?? "").trim();
    const phase = String(req.query.phase ?? "pre").trim();
    if (
      !ALLOWED_MULTI_SPORT_TYPES.has(espnSport) ||
      !isValidSlug(slug) ||
      !isValidNumericId(eventId)
    ) {
      res.status(400).json({ error: "invalid_parameters" });
      return;
    }
    const baseTtl = resolvePhaseTtl(phase);
    const result = await fetchEspnJsonWithServerCache({
      cacheKey: `ms:summary:${espnSport}:${slug}:${eventId}`,
      targetUrl: `https://site.api.espn.com/apis/site/v2/sports/${encodeURIComponent(espnSport)}/${encodeURIComponent(slug)}/summary?event=${encodeURIComponent(eventId)}`,
      ttlMs: baseTtl.ttlMs,
      staleTtlMs: baseTtl.staleTtlMs,
      persistToDisk: true,
      dynamicTtl: (payload) => resolvePhaseTtl(phase, payload),
      fetcher,
    });
    sendProxyResult(res, result);
  });
}
