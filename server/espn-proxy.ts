import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { feedResilience } from "./feed-resilience.ts";
import { compactPlays, type CompactPlays } from "../src/lib/match-pressure.ts";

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
  cachedAt: number | null;
};

const MAX_MEMORY_ENTRIES = 180;
const MAX_DISK_ENTRIES = 50;
const SERVER_RATE_LIMIT_COOLDOWN_MS = 90_000;

const ALLOWED_MULTI_SPORT_TYPES = new Set([
  "basketball",
  "hockey",
  "baseball",
  "football",
  "tennis",
  "mma",
  "rugby",
  "rugby-league",
  "volleyball",
  "australian-football",
  "lacrosse",
]);

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), ".data");
const ESPN_CACHE_FILENAME = "espn-cache.json";

const cacheStore = new Map<string, ServerEspnCacheEntry>();
const inflightStore = new Map<string, Promise<FetchResult>>();
let serverRateLimitedUntil = 0;
let initializedFromDisk = false;
let diskDirtyTimer: ReturnType<typeof setTimeout> | null = null;
const proxyStats = {
  hits: 0,
  misses: 0,
  stales: 0,
  errors: 0,
  invalidJson: 0,
  timeouts: 0,
};

const IS_SERVERLESS_VERCEL =
  process.env.VERCEL === "1" || process.env.VERCEL === "true";

function ensureDiskHydrated(dataDir = DEFAULT_DATA_DIR): void {
  if (initializedFromDisk) return;
  initializedFromDisk = true;
  if (IS_SERVERLESS_VERCEL) return;
  try {
    const file = path.join(dataDir, ESPN_CACHE_FILENAME);
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, ServerEspnCacheEntry>;
    const now = Date.now();
    const totalOnDisk = Object.keys(parsed).length;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.staleUntil === "number" && v.staleUntil > now && v.body !== undefined) {
        cacheStore.set(k, v);
      }
    }
    if (totalOnDisk > cacheStore.size || cacheStore.size > MAX_DISK_ENTRIES) {
      pruneMemory();
      schedulePersistDisk(dataDir);
    }
  } catch {
    // Non-fatal if cache file is corrupt or unreadable
  }
}

function schedulePersistDisk(dataDir = DEFAULT_DATA_DIR): void {
  if (IS_SERVERLESS_VERCEL || diskDirtyTimer) return;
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

export function getEspnProxyStats() {
  const totalLookups = proxyStats.hits + proxyStats.misses + proxyStats.stales;
  const now = Date.now();
  const cooldownMs = Math.max(0, serverRateLimitedUntil - now);
  let oldestCachedAt: number | null = null;
  for (const entry of cacheStore.values()) {
    if (entry.staleUntil > now && (oldestCachedAt === null || entry.cachedAt < oldestCachedAt)) {
      oldestCachedAt = entry.cachedAt;
    }
  }
  const maxDataAgeSec =
    oldestCachedAt !== null ? Math.max(0, Math.floor((now - oldestCachedAt) / 1000)) : null;
  return {
    entries: cacheStore.size,
    hits: proxyStats.hits,
    misses: proxyStats.misses,
    stales: proxyStats.stales,
    errors: proxyStats.errors,
    invalidJson: proxyStats.invalidJson,
    timeouts: proxyStats.timeouts,
    hitRate: totalLookups > 0 ? Number((proxyStats.hits / totalLookups).toFixed(4)) : null,
    rateLimited: cooldownMs > 0,
    rateLimitCooldownSeconds: Math.ceil(cooldownMs / 1000),
    maxDataAgeSec,
    circuit: feedResilience.getSnapshot("espn", { nowMs: now, maxDataAgeSec }).state,
  };
}

export function resetServerEspnProxyForTests(): void {
  cacheStore.clear();
  inflightStore.clear();
  serverRateLimitedUntil = 0;
  initializedFromDisk = true;
  proxyStats.hits = 0;
  proxyStats.misses = 0;
  proxyStats.stales = 0;
  proxyStats.errors = 0;
  proxyStats.invalidJson = 0;
  proxyStats.timeouts = 0;
  feedResilience.reset();
}

export function isValidSlug(value: string): boolean {
  return /^[a-z0-9._-]{1,48}$/i.test(value) && !value.includes("..");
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
  /** Reduces the payload before it is cached. */
  transform?: (payload: unknown) => unknown;
}): Promise<FetchResult> {
  ensureDiskHydrated();
  const now = Date.now();
  const existing = cacheStore.get(options.cacheKey);
  if (existing && existing.expiresAt > now) {
    proxyStats.hits += 1;
    feedResilience.recordCacheHit("espn");
    return { status: 200, body: existing.body, cacheHeader: "HIT", cachedAt: existing.cachedAt };
  }

  const pending = inflightStore.get(options.cacheKey);
  if (pending) return pending;

  const staleCandidate =
    existing && existing.staleUntil > now ? existing : null;

  const task = (async (): Promise<FetchResult> => {
    if (isServerEspnRateLimited()) {
      if (staleCandidate) {
        proxyStats.stales += 1;
        return {
          status: 200,
          body: staleCandidate.body,
          cacheHeader: "STALE",
          cachedAt: staleCandidate.cachedAt,
        };
      }
      proxyStats.errors += 1;
      return {
        status: 503,
        body: { error: "espn_rate_limited" },
        cacheHeader: "MISS",
        cachedAt: null,
      };
    }

    const doFetch = options.fetcher ?? fetch;
    try {
      const resp = await doFetch(options.targetUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(9000),
      });
      if (resp.status === 403 || resp.status === 429) {
        noteServerEspnBlocked();
        feedResilience.recordFailure("espn", {
          code: `espn_${resp.status}`,
          isRateLimit: true,
          retryAfterMs: SERVER_RATE_LIMIT_COOLDOWN_MS,
        });
        if (staleCandidate) {
          proxyStats.stales += 1;
          feedResilience.recordStaleServed("espn");
          return {
            status: 200,
            body: staleCandidate.body,
            cacheHeader: "STALE",
            cachedAt: staleCandidate.cachedAt,
          };
        }
        proxyStats.errors += 1;
        return {
          status: 503,
          body: { error: "espn_rate_limited" },
          cacheHeader: "MISS",
          cachedAt: null,
        };
      }
      if (!resp.ok) {
        if (resp.status >= 500) {
          feedResilience.recordFailure("espn", { code: `espn_${resp.status}` });
        }
        if (staleCandidate) {
          proxyStats.stales += 1;
          feedResilience.recordStaleServed("espn");
          return {
            status: 200,
            body: staleCandidate.body,
            cacheHeader: "STALE",
            cachedAt: staleCandidate.cachedAt,
          };
        }
        proxyStats.errors += 1;
        return {
          status: resp.status === 404 ? 404 : 502,
          body: { error: "espn_upstream_error", status: resp.status },
          cacheHeader: "MISS",
          cachedAt: null,
        };
      }
      let payload: unknown;
      try {
        payload = (await resp.json()) as unknown;
      } catch {
        proxyStats.invalidJson += 1;
        if (staleCandidate) {
          proxyStats.stales += 1;
          return {
            status: 200,
            body: staleCandidate.body,
            cacheHeader: "STALE",
            cachedAt: staleCandidate.cachedAt,
          };
        }
        proxyStats.errors += 1;
        return {
          status: 502,
          body: { error: "espn_invalid_json" },
          cacheHeader: "MISS",
          cachedAt: null,
        };
      }
      if (payload === null || typeof payload !== "object") {
        proxyStats.invalidJson += 1;
        if (staleCandidate) {
          proxyStats.stales += 1;
          return {
            status: 200,
            body: staleCandidate.body,
            cacheHeader: "STALE",
            cachedAt: staleCandidate.cachedAt,
          };
        }
        proxyStats.errors += 1;
        return {
          status: 502,
          body: { error: "espn_invalid_json" },
          cacheHeader: "MISS",
          cachedAt: null,
        };
      }
      const ttlConfig = options.dynamicTtl
        ? options.dynamicTtl(payload)
        : { ttlMs: options.ttlMs, staleTtlMs: options.staleTtlMs };
      if (options.transform) payload = options.transform(payload);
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
      proxyStats.misses += 1;
      feedResilience.recordSuccess("espn", ts);
      return { status: 200, body: payload, cacheHeader: "MISS", cachedAt: ts };
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      if (isTimeout) proxyStats.timeouts += 1;
      feedResilience.recordFailure("espn", {
        code: isTimeout ? "espn_timeout" : "espn_fetch_failed",
        isTimeout,
      });
      if (staleCandidate) {
        proxyStats.stales += 1;
        feedResilience.recordStaleServed("espn");
        return {
          status: 200,
          body: staleCandidate.body,
          cacheHeader: "STALE",
          cachedAt: staleCandidate.cachedAt,
        };
      }
      proxyStats.errors += 1;
      return {
        status: isTimeout ? 504 : 503,
        body: { error: isTimeout ? "espn_timeout" : "espn_fetch_failed" },
        cacheHeader: "MISS",
        cachedAt: null,
      };
    }
  })().finally(() => {
    inflightStore.delete(options.cacheKey);
  });

  inflightStore.set(options.cacheKey, task);
  return task;
}

const PLAYS_PAGE_SIZE = 1000;
type PlaysPage = CompactPlays & { pages: number };

/** Jogadas com posição de um jogo. A ESPN publica-as por páginas; durante o jogo só a última muda. */
export async function fetchMatchPlays(
  leagueId: string,
  eventId: string,
  phase: string,
  fetcher?: typeof fetch
): Promise<FetchResult> {
  const live = phase !== "post";
  const page = (number: number, complete: boolean) =>
    fetchEspnJsonWithServerCache({
      cacheKey: `soccer:plays:${leagueId}:${eventId}:${number}`,
      targetUrl: `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${encodeURIComponent(leagueId)}/events/${encodeURIComponent(eventId)}/competitions/${encodeURIComponent(eventId)}/plays?limit=${PLAYS_PAGE_SIZE}&page=${number}`,
      ttlMs: live ? (complete ? 5 * 60_000 : 25_000) : 6 * 60 * 60_000,
      staleTtlMs: live ? 5 * 60_000 : 24 * 60 * 60_000,
      dynamicTtl: (payload) => {
        const pages = Number((payload as { pageCount?: unknown }).pageCount) || 1;
        const ttlMs = live ? (number < pages ? 5 * 60_000 : 25_000) : 6 * 60 * 60_000;
        return { ttlMs, staleTtlMs: live ? 5 * 60_000 : 24 * 60 * 60_000 };
      },
      transform: (payload): PlaysPage => {
        const raw = payload as { items?: unknown; pageCount?: unknown };
        return { ...compactPlays(Array.isArray(raw.items) ? raw.items : []), pages: Number(raw.pageCount) || 0 };
      },
      fetcher,
    });

  const first = await page(1, false);
  const none: CompactPlays = { available: false, teams: [], plays: [] };
  // 404: a ESPN não publica jogadas deste jogo. Não é uma avaria.
  if (first.status === 404) return { ...first, status: 200, body: none };
  if (first.status !== 200) return first;
  const pages = Math.min(4, (first.body as PlaysPage).pages);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2, i + 2 < pages)));
  const merged: CompactPlays = { available: false, teams: [...(first.body as PlaysPage).teams], plays: [...(first.body as PlaysPage).plays] };
  for (const result of rest) {
    if (result.status !== 200) return result;
    const body = result.body as PlaysPage;
    for (const play of body.plays) {
      const teamId = body.teams[play[2]];
      let index = merged.teams.indexOf(teamId);
      if (index < 0) {
        if (merged.teams.length === 2) continue;
        index = merged.teams.push(teamId) - 1;
      }
      const moved: CompactPlays["plays"][number] = [...play];
      moved[2] = index as 0 | 1;
      merged.plays.push(moved);
    }
  }
  merged.available = merged.plays.length > 0;
  return { ...(rest.at(-1) ?? first), body: merged };
}

type ProxyResponseLike = {
  setHeader(name: string, value: string): unknown;
  status(code: number): { json(body: unknown): unknown };
};

function sendProxyResult(
  res: ProxyResponseLike,
  result: FetchResult,
  cacheControl = "no-store"
): void {
  res.setHeader(
    "Cache-Control",
    result.status === 200 && result.cacheHeader !== "STALE" ? cacheControl : "no-store"
  );
  res.setHeader("X-Cache", result.cacheHeader);
  res.setHeader("X-Data-Stale", result.cacheHeader === "STALE" ? "1" : "0");
  if (typeof result.cachedAt === "number" && Number.isFinite(result.cachedAt)) {
    const ageSeconds = Math.max(0, Math.floor((Date.now() - result.cachedAt) / 1000));
    res.setHeader("X-Data-Cached-At", new Date(result.cachedAt).toISOString());
    res.setHeader("X-Data-Age-Seconds", String(ageSeconds));
  }
  res.status(result.status).json(result.body);
}

export async function dispatchEspnProxy(
  routePath: string,
  query: Record<string, unknown>,
  res: ProxyResponseLike,
  fetcher: typeof fetch = fetch,
  options?: { edgeCache?: boolean }
): Promise<boolean> {
  const normalizedRoute = routePath.replace(/^\/+|\/+$/g, "");
  const q = (key: string, fallback = "") => {
    const raw = query[key];
    return Array.isArray(raw) ? String(raw[0] ?? fallback).trim() : String(raw ?? fallback).trim();
  };
  const edge = Boolean(options?.edgeCache);

  switch (normalizedRoute) {
    case "soccer/summary": {
      const leagueId = q("leagueId");
      const eventId = q("eventId");
      const phase = q("phase", "pre");
      if (!isValidSlug(leagueId) || !isValidNumericId(eventId)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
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
      const cc = edge
        ? phase === "in"
          ? "public, s-maxage=20, stale-while-revalidate=60"
          : phase === "post"
            ? "public, s-maxage=3600, stale-while-revalidate=86400"
            : "public, s-maxage=120, stale-while-revalidate=600"
        : "no-store";
      sendProxyResult(res, result, cc);
      return true;
    }

    case "soccer/plays": {
      const leagueId = q("leagueId");
      const eventId = q("eventId");
      const phase = q("phase", "in");
      if (!isValidSlug(leagueId) || !isValidNumericId(eventId)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchMatchPlays(leagueId, eventId, phase, fetcher);
      sendProxyResult(
        res,
        result,
        !edge
          ? "no-store"
          : phase === "post"
            ? "public, s-maxage=3600, stale-while-revalidate=86400"
            : "public, s-maxage=25, stale-while-revalidate=60"
      );
      return true;
    }

    case "soccer/standings": {
      const leagueId = q("leagueId");
      const season = q("season");
      if (!isValidSlug(leagueId) || (season !== "" && !isValidSeason(season))) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const qs = season ? `?season=${encodeURIComponent(season)}` : "";
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:standings:${leagueId}:${season || "current"}`,
        targetUrl: `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(leagueId)}/standings${qs}`,
        ttlMs: 30 * 60_000,
        staleTtlMs: 24 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=900, stale-while-revalidate=3600" : "no-store"
      );
      return true;
    }

    case "soccer/teams": {
      const leagueId = q("leagueId");
      if (!isValidSlug(leagueId)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:teams:${leagueId}`,
        targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams?limit=1000`,
        ttlMs: 12 * 60 * 60_000,
        staleTtlMs: 72 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=3600, stale-while-revalidate=21600" : "no-store"
      );
      return true;
    }

    case "soccer/roster": {
      const leagueId = q("leagueId");
      const teamId = q("teamId");
      if (!isValidSlug(leagueId) || !isValidNumericId(teamId)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:roster:${leagueId}:${teamId}`,
        targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(teamId)}/roster`,
        ttlMs: 6 * 60 * 60_000,
        staleTtlMs: 48 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=3600, stale-while-revalidate=21600" : "no-store"
      );
      return true;
    }

    case "soccer/schedule": {
      const leagueId = q("leagueId");
      const teamId = q("teamId");
      const season = q("season");
      if (!isValidSlug(leagueId) || !isValidNumericId(teamId) || !isValidSeason(season)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:schedule:${leagueId}:${teamId}:${season}`,
        targetUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(teamId)}/schedule?season=${encodeURIComponent(season)}`,
        ttlMs: 20 * 60_000,
        staleTtlMs: 12 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=600, stale-while-revalidate=3600" : "no-store"
      );
      return true;
    }

    case "soccer/player-stats": {
      const leagueId = q("leagueId");
      const athleteId = q("athleteId");
      if (!isValidSlug(leagueId) || !isValidNumericId(athleteId)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `soccer:player-stats:${leagueId}:${athleteId}`,
        targetUrl: `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${encodeURIComponent(leagueId)}/athletes/${encodeURIComponent(athleteId)}/statistics`,
        ttlMs: 6 * 60 * 60_000,
        staleTtlMs: 48 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=3600, stale-while-revalidate=21600" : "no-store"
      );
      return true;
    }

    case "multi-sport/scoreboard": {
      const espnSport = q("espnSport");
      const slug = q("slug");
      const date = q("date");
      if (
        !ALLOWED_MULTI_SPORT_TYPES.has(espnSport) ||
        !isValidSlug(slug) ||
        !isValidDateYyyymmdd(date)
      ) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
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
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=30, stale-while-revalidate=120" : "no-store"
      );
      return true;
    }

    case "multi-sport/standings": {
      const espnSport = q("espnSport");
      const slug = q("slug");
      if (!ALLOWED_MULTI_SPORT_TYPES.has(espnSport) || !isValidSlug(slug)) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
      }
      const result = await fetchEspnJsonWithServerCache({
        cacheKey: `ms:standings:${espnSport}:${slug}`,
        targetUrl: `https://site.api.espn.com/apis/v2/sports/${encodeURIComponent(espnSport)}/${encodeURIComponent(slug)}/standings`,
        ttlMs: 30 * 60_000,
        staleTtlMs: 24 * 60 * 60_000,
        persistToDisk: true,
        fetcher,
      });
      sendProxyResult(
        res,
        result,
        edge ? "public, s-maxage=900, stale-while-revalidate=3600" : "no-store"
      );
      return true;
    }

    case "multi-sport/summary": {
      const espnSport = q("espnSport");
      const slug = q("slug");
      const eventId = q("eventId");
      const phase = q("phase", "pre");
      if (
        !ALLOWED_MULTI_SPORT_TYPES.has(espnSport) ||
        !isValidSlug(slug) ||
        !isValidNumericId(eventId)
      ) {
        res.status(400).json({ error: "invalid_parameters" });
        return true;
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
      const cc = edge
        ? phase === "in"
          ? "public, s-maxage=20, stale-while-revalidate=60"
          : phase === "post"
            ? "public, s-maxage=3600, stale-while-revalidate=86400"
            : "public, s-maxage=120, stale-while-revalidate=600"
        : "no-store";
      sendProxyResult(res, result, cc);
      return true;
    }

    default:
      return false;
  }
}

export function registerEspnProxyRoutes(
  app: Express,
  fetcher: typeof fetch = fetch
): void {
  const routes = [
    "soccer/summary",
    "soccer/plays",
    "soccer/standings",
    "soccer/teams",
    "soccer/roster",
    "soccer/schedule",
    "soccer/player-stats",
    "multi-sport/scoreboard",
    "multi-sport/standings",
    "multi-sport/summary",
  ];
  for (const route of routes) {
    app.get(`/api/espn/${route}`, async (req: Request, res: Response) => {
      await dispatchEspnProxy(
        route,
        req.query as Record<string, unknown>,
        res,
        fetcher
      );
    });
  }
}
