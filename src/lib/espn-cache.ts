import { timeoutSignal } from "./timeout-signal.ts";

export type EspnPhaseHint = "pre" | "in" | "post";

export type CacheBucketStats = {
  memoryEntries: number;
  inflightRequests: number;
  rateLimitedUntil: number;
  hits: number;
  misses: number;
  coalesced: number;
  staleFallbacks: number;
};

type MemoryEntry<T> = {
  value: T;
  savedAt: number;
  expiresAt: number;
  staleUntil: number;
};

const STORAGE_PREFIX = "marb0ro-bets:espn-cache:v1:";
const MAX_MEM_ENTRIES = 160;
const MAX_STORAGE_ENTRIES = 48;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 90_000;

const memoryCache = new Map<string, MemoryEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();
let globalRateLimitedUntil = 0;

const metrics = {
  hits: 0,
  misses: 0,
  coalesced: 0,
  staleFallbacks: 0,
};

export function isBrowserHttp(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.location?.origin === "string" &&
    /^https?:\/\//i.test(window.location.origin)
  );
}

export function isSharedEspnRateLimited(): boolean {
  return Date.now() < globalRateLimitedUntil;
}

export function noteSharedEspnBlocked(ms = DEFAULT_RATE_LIMIT_COOLDOWN_MS): void {
  const target = Date.now() + Math.max(10_000, ms);
  if (target > globalRateLimitedUntil) {
    globalRateLimitedUntil = target;
  }
}

export function getEspnCacheStats(): CacheBucketStats {
  return {
    memoryEntries: memoryCache.size,
    inflightRequests: inflightRequests.size,
    rateLimitedUntil: globalRateLimitedUntil,
    ...metrics,
  };
}

export function resetSharedEspnCacheForTests(): void {
  memoryCache.clear();
  inflightRequests.clear();
  globalRateLimitedUntil = 0;
  metrics.hits = 0;
  metrics.misses = 0;
  metrics.coalesced = 0;
  metrics.staleFallbacks = 0;
}

function pruneMemoryCache(): void {
  if (memoryCache.size <= MAX_MEM_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of memoryCache.entries()) {
    if (v.staleUntil <= now) memoryCache.delete(k);
    if (memoryCache.size <= MAX_MEM_ENTRIES) return;
  }
  const entries = [...memoryCache.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt);
  const removeCount = memoryCache.size - MAX_MEM_ENTRIES;
  for (let i = 0; i < removeCount; i++) {
    memoryCache.delete(entries[i][0]);
  }
}

function readLocalEntry<T>(key: string): MemoryEntry<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MemoryEntry<T>>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      typeof parsed.staleUntil !== "number" ||
      parsed.value === undefined
    ) {
      return null;
    }
    if (parsed.staleUntil <= Date.now()) {
      window.localStorage.removeItem(STORAGE_PREFIX + key);
      return null;
    }
    return parsed as MemoryEntry<T>;
  } catch {
    return null;
  }
}

function writeLocalEntry<T>(key: string, entry: MemoryEntry<T>): void {
  if (typeof window === "undefined") return;
  try {
    const fullKey = STORAGE_PREFIX + key;
    window.localStorage.setItem(fullKey, JSON.stringify(entry));
    const keys: Array<{ key: string; savedAt: number }> = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      try {
        const raw = window.localStorage.getItem(k);
        const parsed = raw ? (JSON.parse(raw) as { savedAt?: number }) : null;
        keys.push({ key: k, savedAt: typeof parsed?.savedAt === "number" ? parsed.savedAt : 0 });
      } catch {
        keys.push({ key: k, savedAt: 0 });
      }
    }
    if (keys.length > MAX_STORAGE_ENTRIES) {
      keys.sort((a, b) => a.savedAt - b.savedAt);
      for (const old of keys.slice(0, keys.length - MAX_STORAGE_ENTRIES)) {
        window.localStorage.removeItem(old.key);
      }
    }
  } catch {
    // Ignore storage quota restrictions
  }
}

export function clearMemoryPrefix(prefix: string): void {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  for (const key of inflightRequests.keys()) {
    if (key.startsWith(prefix)) inflightRequests.delete(key);
  }
}

/**
 * Fetches JSON with:
 * 1. Fresh in-memory + optional localStorage hit
 * 2. Single-flight inflight deduplication
 * 3. Optional browser-mode /api/espn proxy attempt with direct ESPN fallback
 * 4. Shared 403/429 circuit-breaker guard + stale cache fallback on transient upstream errors
 */
export async function fetchCachedEspnJson<T>(options: {
  cacheKey: string;
  ttlMs: number;
  staleTtlMs: number;
  persist?: boolean;
  proxyPath?: string;
  directUrl: string;
  timeoutMs?: number;
  force?: boolean;
  dynamicTtl?: (payload: T) => { ttlMs: number; staleTtlMs: number; persist?: boolean };
}): Promise<T> {
  const now = Date.now();
  const {
    cacheKey,
    ttlMs,
    staleTtlMs,
    persist = false,
    proxyPath,
    directUrl,
    timeoutMs = 9000,
    force = false,
    dynamicTtl,
  } = options;

  let fallbackEntry: MemoryEntry<T> | null = null;
  const mem = memoryCache.get(cacheKey) as MemoryEntry<T> | undefined;
  if (mem) {
    if (!force && mem.expiresAt > now) {
      metrics.hits++;
      return mem.value;
    }
    if (mem.staleUntil > now) {
      fallbackEntry = mem;
    }
  }

  if (!fallbackEntry && persist) {
    const local = readLocalEntry<T>(cacheKey);
    if (local) {
      memoryCache.set(cacheKey, local);
      pruneMemoryCache();
      if (!force && local.expiresAt > now) {
        metrics.hits++;
        return local.value;
      }
      fallbackEntry = local;
    }
  }

  const pending = inflightRequests.get(cacheKey) as Promise<T> | undefined;
  if (pending && !force) {
    metrics.coalesced++;
    return pending;
  }

  metrics.misses++;
  const task = (async (): Promise<T> => {
    let lastStatus = 0;

    // 1. In browser mode, consult server-side disk-backed proxy first so multiple tabs/devices share one ESPN fetch
    if (proxyPath && isBrowserHttp()) {
      try {
        const proxyResp = await fetch(proxyPath, {
          headers: { accept: "application/json" },
          signal: timeoutSignal(timeoutMs),
        });
        if (proxyResp.ok) {
          const isStaleProxy = proxyResp.headers.get("X-Cache") === "STALE";
          const payload = (await proxyResp.json()) as T;
          if (payload && typeof payload === "object" && !isStaleProxy) {
            const resolved = dynamicTtl ? dynamicTtl(payload) : { ttlMs, staleTtlMs, persist };
            const ts = Date.now();
            const entry: MemoryEntry<T> = {
              value: payload,
              savedAt: ts,
              expiresAt: ts + resolved.ttlMs,
              staleUntil: ts + resolved.staleTtlMs,
            };
            memoryCache.set(cacheKey, entry);
            pruneMemoryCache();
            if (resolved.persist ?? persist) {
              writeLocalEntry(cacheKey, entry);
            }
            return payload;
          }
          if (payload && typeof payload === "object" && isStaleProxy && !fallbackEntry) {
            fallbackEntry = {
              value: payload,
              savedAt: now,
              expiresAt: now,
              staleUntil: now + staleTtlMs,
            };
          }
        }
      } catch {
        // Ignore proxy transport failures and fall back seamlessly to direct ESPN fetch
      }
    }

    // 2. If global ESPN circuit breaker is active, serve stale snapshot if available before failing
    if (isSharedEspnRateLimited()) {
      if (fallbackEntry) {
        metrics.staleFallbacks++;
        return fallbackEntry.value;
      }
      throw new Error("A ESPN respondeu com o estado 429.");
    }

    // 3. Direct ESPN fetch (used in Node/tests and as browser fallback when server egress is rate-limited)
    try {
      const resp = await fetch(directUrl, {
        headers: { accept: "application/json" },
        signal: timeoutSignal(timeoutMs),
      });
      lastStatus = resp.status;
      if (resp.status === 403 || resp.status === 429) {
        noteSharedEspnBlocked();
        if (fallbackEntry) {
          metrics.staleFallbacks++;
          return fallbackEntry.value;
        }
        throw new Error(`A ESPN respondeu com o estado ${resp.status}.`);
      }
      if (!resp.ok) {
        if (fallbackEntry) {
          metrics.staleFallbacks++;
          return fallbackEntry.value;
        }
        throw new Error(`A ESPN respondeu com o estado ${resp.status}.`);
      }
      const payload = (await resp.json()) as T;
      const resolved = dynamicTtl ? dynamicTtl(payload) : { ttlMs, staleTtlMs, persist };
      const ts = Date.now();
      const entry: MemoryEntry<T> = {
        value: payload,
        savedAt: ts,
        expiresAt: ts + resolved.ttlMs,
        staleUntil: ts + resolved.staleTtlMs,
      };
      memoryCache.set(cacheKey, entry);
      pruneMemoryCache();
      if (resolved.persist ?? persist) {
        writeLocalEntry(cacheKey, entry);
      }
      return payload;
    } catch (err) {
      if (fallbackEntry) {
        metrics.staleFallbacks++;
        return fallbackEntry.value;
      }
      if (err instanceof Error) throw err;
      throw new Error(
        lastStatus
          ? `A ESPN respondeu com o estado ${lastStatus}.`
          : "Falha ao consultar a ESPN."
      );
    }
  })().finally(() => {
    inflightRequests.delete(cacheKey);
  });

  inflightRequests.set(cacheKey, task);
  return task;
}

export function detectSoccerSummaryPhase(
  raw: Record<string, unknown>,
  phaseHint?: EspnPhaseHint
): { phase: EspnPhaseHint; hasOfficialLineups: boolean } {
  const header = raw.header as Record<string, unknown> | undefined;
  const comps = Array.isArray(header?.competitions)
    ? (header.competitions as Array<Record<string, unknown>>)
    : [];
  const statusObj = comps[0]?.status as Record<string, Record<string, unknown>> | undefined;
  const state = statusObj?.type?.state;
  const phase: EspnPhaseHint =
    state === "post" || statusObj?.type?.completed === true
      ? "post"
      : state === "in"
        ? "in"
        : phaseHint ?? "pre";
  const rosters = Array.isArray(raw.rosters) ? (raw.rosters as Array<Record<string, unknown>>) : [];
  const hasOfficialLineups = rosters.some((r) => {
    const arr = Array.isArray(r?.roster) ? (r.roster as Array<Record<string, unknown>>) : [];
    const starters = arr.filter((p) => Boolean(p?.starter)).length;
    return starters >= 11;
  });
  return { phase, hasOfficialLineups };
}

/**
 * Shared raw ESPN soccer summary fetcher unified across:
 * - loadMatchDetails (football.ts)
 * - loadMatchAgentContext (agent-engine.ts)
 * - fetchTeamSeasonStatistics / fetchSummaryStatistics (team-data.ts)
 *
 * Uses phase-aware TTLs:
 * - post (finished fixture): 24h fresh + 72h stale + persistent localStorage
 * - in (live): 25s fresh + 3m stale
 * - pre (with lineups): 10m fresh + 6h stale + persistent localStorage
 * - pre (no lineups yet): 3m fresh + 2h stale
 */
export async function fetchSoccerSummaryRaw(
  leagueId: string,
  eventId: string,
  phaseHint: EspnPhaseHint = "pre",
  force = false
): Promise<Record<string, unknown>> {
  if (!/^[a-z0-9.]+$/i.test(leagueId) || !/^\d+$/.test(eventId)) {
    throw new TypeError("Identificador de jogo ou competição inválido.");
  }
  const cacheKey = `soccer:summary:${leagueId}:${eventId}`;
  const defaultTtl = phaseHint === "post" ? 24 * 60 * 60_000 : phaseHint === "in" ? 25_000 : 180_000;
  const defaultStale = phaseHint === "post" ? 72 * 60 * 60_000 : phaseHint === "in" ? 180_000 : 6 * 60 * 60_000;

  return fetchCachedEspnJson<Record<string, unknown>>({
    cacheKey,
    ttlMs: defaultTtl,
    staleTtlMs: defaultStale,
    persist: phaseHint === "post",
    proxyPath: `/api/espn/soccer/summary?leagueId=${encodeURIComponent(leagueId)}&eventId=${encodeURIComponent(eventId)}&phase=${encodeURIComponent(phaseHint)}`,
    directUrl: `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/summary?event=${encodeURIComponent(eventId)}`,
    timeoutMs: 9000,
    force,
    dynamicTtl: (payload) => {
      const detected = detectSoccerSummaryPhase(payload, phaseHint);
      if (detected.phase === "post") {
        return {
          ttlMs: 24 * 60 * 60_000,
          staleTtlMs: 72 * 60 * 60_000,
          persist: true,
        };
      }
      if (detected.phase === "in") {
        return {
          ttlMs: 25_000,
          staleTtlMs: 180_000,
          persist: false,
        };
      }
      if (detected.hasOfficialLineups) {
        return {
          ttlMs: 10 * 60_000,
          staleTtlMs: 6 * 60 * 60_000,
          persist: true,
        };
      }
      return {
        ttlMs: 180_000,
        staleTtlMs: 2 * 60 * 60_000,
        persist: false,
      };
    },
  });
}
