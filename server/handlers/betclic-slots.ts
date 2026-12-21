import fs from "node:fs";
import path from "node:path";
import { BETCLIC_PT_SLOTS, type BetclicProbeStatus } from "../../src/lib/betclic-slots.ts";
import {
  estimateBonusProbabilityLayered,
  matchSlotMetadata,
  normalizeSlotName,
  toSlotSlug,
  type ExternalSlotRecord,
  type SlotEnrichmentApiResponse,
  type SlotMatchResult,
} from "../../src/lib/slot-enrichment.ts";
import { hasValidSession, isAuthConfigured } from "../auth.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

let cachedBetclicProbe: { status: BetclicProbeStatus; expiresAt: number } | null = null;
const enrichmentCache = new Map<string, { payload: SlotEnrichmentApiResponse; expiresAt: number }>();
const ENRICHMENT_HIT_TTL_MS = 7 * 24 * 60 * 60_000;
const ENRICHMENT_MISS_TTL_MS = 60 * 60_000;
const MAX_ENRICHMENT_CACHE = 400;
const IS_SERVERLESS_VERCEL = process.env.VERCEL === "1" || process.env.VERCEL === "true";
const CACHE_DIR = path.resolve(process.cwd(), ".data");
const CACHE_FILE = path.join(CACHE_DIR, "slot-enrichment-cache.json");
let cacheHydrated = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateEnrichmentCache(): void {
  if (cacheHydrated) return;
  cacheHydrated = true;
  if (IS_SERVERLESS_VERCEL) return;
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, "utf-8")) as Record<
      string,
      { payload: SlotEnrichmentApiResponse; expiresAt: number }
    >;
    const now = Date.now();
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v.expiresAt === "number" && v.expiresAt > now && v.payload?.estimate) {
        enrichmentCache.set(k, v);
      }
    }
  } catch {
    // Non-fatal if local cache file is unavailable or corrupt.
  }
}

function schedulePersistEnrichmentCache(): void {
  if (IS_SERVERLESS_VERCEL || persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
      const now = Date.now();
      const valid = [...enrichmentCache.entries()]
        .filter(([, entry]) => entry.expiresAt > now)
        .slice(-MAX_ENRICHMENT_CACHE);
      const tmp = `${CACHE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(valid)), "utf-8");
      fs.renameSync(tmp, CACHE_FILE);
    } catch {
      // Non-fatal on read-only filesystem.
    }
  }, 400);
  persistTimer.unref?.();
}

function toFiniteOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function normalizeTextOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

async function fetchSlotReportBySlug(slug: string): Promise<ExternalSlotRecord | null> {
  const apiKey = process.env.SLOT_REPORT_API_KEY?.trim();
  if (!apiKey || !slug) return null;
  try {
    const resp = await fetch(`https://slot.report/api/v1/slots/${encodeURIComponent(slug)}.json`, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
        "x-api-key": apiKey,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object" || typeof raw.name !== "string") return null;
    return {
      name: raw.name,
      slug: normalizeTextOrNull(raw.slug) ?? slug,
      provider: normalizeTextOrNull(raw.provider),
      rtp: toFiniteOrNull(raw.rtp),
      volatility: normalizeTextOrNull(raw.volatility),
      maxWin: toFiniteOrNull(raw.max_win),
      grid: normalizeTextOrNull(raw.grid),
      paylines: toFiniteOrNull(raw.paylines),
      mechanic: normalizeTextOrNull(raw.mechanic),
      features: Array.isArray(raw.features)
        ? raw.features.map(String).join(", ")
        : normalizeTextOrNull(raw.features),
      hasBonusBuy: typeof raw.has_bonus_buy === "boolean" ? raw.has_bonus_buy : null,
      hasJackpot: typeof raw.has_jackpot === "boolean" ? raw.has_jackpot : null,
      hitFrequencyPct: toFiniteOrNull(raw.hit_frequency),
      source: "slot.report API",
    };
  } catch {
    return null;
  }
}

async function searchHuggingFaceSlotDatabase(query: string): Promise<ExternalSlotRecord[]> {
  try {
    const url =
      `https://datasets-server.huggingface.co/search?dataset=slreport%2Fslot-database` +
      `&config=default&split=train&query=${encodeURIComponent(query)}&length=15`;
    const resp = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { rows?: Array<{ row?: Record<string, unknown> }> } | null;
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    const out: ExternalSlotRecord[] = [];
    for (const item of rows) {
      const r = item?.row;
      if (!r || typeof r !== "object" || typeof r.name !== "string") continue;
      out.push({
        name: r.name,
        slug: normalizeTextOrNull(r.slug) ?? toSlotSlug(r.name),
        provider: normalizeTextOrNull(r.provider),
        rtp: toFiniteOrNull(r.rtp),
        volatility: normalizeTextOrNull(r.volatility),
        maxWin: (() => {
          const parsed = toFiniteOrNull(r.max_win);
          return parsed !== null && parsed >= 50 ? parsed : null;
        })(),
        grid: normalizeTextOrNull(r.grid),
        paylines: toFiniteOrNull(r.paylines),
        mechanic: normalizeTextOrNull(r.mechanic),
        features: normalizeTextOrNull(r.features),
        hasBonusBuy: typeof r.has_bonus_buy === "boolean" ? r.has_bonus_buy : null,
        hasJackpot: typeof r.has_jackpot === "boolean" ? r.has_jackpot : null,
        hitFrequencyPct: toFiniteOrNull(r.hit_frequency),
        source: "slreport/slot-database (Hugging Face)",
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function handleSlotLookup(req: ApiRequest, res: ApiResponse, forceRefresh: boolean) {
  hydrateEnrichmentCache();
  const query = readQueryString(req, "lookup").slice(0, 120);
  const provider = readQueryString(req, "provider").slice(0, 80) || null;
  const normalizedName = normalizeSlotName(query);
  const slug = toSlotSlug(query);

  if (!normalizedName) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: "invalid_slot_query" });
  }

  const cacheKey = `${normalizedName}::${normalizeSlotName(provider ?? "")}`;
  const now = Date.now();
  const cached = enrichmentCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    res.setHeader("X-Cache", "HIT");
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ ...cached.payload, cached: true });
  }

  // 1) Local curated Betclic PT catalog (instant exact match reference)
  const localRecords: ExternalSlotRecord[] = BETCLIC_PT_SLOTS.map((s) => ({
    name: s.name,
    slug: s.id,
    provider: s.provider,
    rtp: s.rtpDefault,
    volatility: s.volatility,
    maxWin: s.maxWinMultiplier,
    hitFrequencyPct: s.hitFrequencyPct,
    hasBonusBuy: null,
    features: s.bonusDescription,
    source: "Catálogo local Betclic PT",
  }));
  const localMatch = matchSlotMetadata(query, provider, localRecords, 0.8);
  const localSlot = localMatch.record
    ? BETCLIC_PT_SLOTS.find((s) => s.id === localMatch.record?.slug) ?? null
    : null;

  // 2) slot.report API when SLOT_REPORT_API_KEY is configured
  const slotReportRec = await fetchSlotReportBySlug(slug);
  let externalMatch: SlotMatchResult = slotReportRec
    ? { record: slotReportRec, matchType: "exact", confidence: 1 }
    : { record: null, matchType: "none", confidence: 0 };

  // 3) Open CC-BY-4.0 Hugging Face dataset (slreport/slot-database, 5,669 slots, zero auth key)
  if (!externalMatch.record) {
    const hfCandidates = await searchHuggingFaceSlotDatabase(query);
    if (hfCandidates.length) {
      externalMatch = matchSlotMetadata(query, provider ?? localSlot?.provider, hfCandidates, 0.62);
    }
  }

  const bestMatch = externalMatch.record ? externalMatch : localMatch;
  const chosenRecord = bestMatch.record;
  const estimate = estimateBonusProbabilityLayered({
    name: chosenRecord?.name ?? query,
    volatility: chosenRecord?.volatility ?? localSlot?.volatility,
    rtp: chosenRecord?.rtp ?? localSlot?.rtpDefault,
    hitFrequencyPct: chosenRecord?.hitFrequencyPct ?? localSlot?.hitFrequencyPct,
    maxWin: chosenRecord?.maxWin ?? localSlot?.maxWinMultiplier,
    hasBonusBuy: chosenRecord?.hasBonusBuy,
    knownBonusFrequencySpins: localSlot?.bonusFrequencySpins ?? null,
    sourceLabel:
      externalMatch.record && localSlot
        ? `${externalMatch.record.source} + Catálogo Betclic PT`
        : chosenRecord?.source ?? "Heurística de indústria (sem match externo)",
  });

  const payload: SlotEnrichmentApiResponse = {
    query,
    normalizedName,
    slug,
    cached: false,
    fetchedAt: new Date(now).toISOString(),
    match: bestMatch,
    estimate,
  };

  if (enrichmentCache.size >= MAX_ENRICHMENT_CACHE) {
    const oldest = enrichmentCache.keys().next().value;
    if (oldest) enrichmentCache.delete(oldest);
  }
  enrichmentCache.set(cacheKey, {
    payload,
    expiresAt: now + (externalMatch.record ? ENRICHMENT_HIT_TTL_MS : ENRICHMENT_MISS_TTL_MS),
  });
  schedulePersistEnrichmentCache();

  res.setHeader("X-Cache", "MISS");
  res.setHeader(
    "Cache-Control",
    forceRefresh ? "no-store" : "public, s-maxage=3600, stale-while-revalidate=86400",
  );
  return res.status(200).json(payload);
}

function handleCoverageSummary(res: ApiResponse) {
  hydrateEnrichmentCache();
  const now = Date.now();
  let externalCachedCount = 0;
  let totalValidCached = 0;
  for (const entry of enrichmentCache.values()) {
    if (entry.expiresAt <= now) continue;
    totalValidCached += 1;
    if (entry.payload.match.record && entry.payload.match.record.source !== "Catálogo local Betclic PT") {
      externalCachedCount += 1;
    }
  }
  const byProvider: Record<string, number> = {};
  for (const slot of BETCLIC_PT_SLOTS) {
    byProvider[slot.provider] = (byProvider[slot.provider] ?? 0) + 1;
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    catalogTotal: BETCLIC_PT_SLOTS.length,
    studiosCount: Object.keys(byProvider).length,
    byProvider,
    cachedLookups: totalValidCached,
    cachedExternalMatches: externalCachedCount,
    slotReportApiKeyConfigured: Boolean(process.env.SLOT_REPORT_API_KEY?.trim()),
    openDatasetFallback: "slreport/slot-database (Hugging Face, CC-BY-4.0)",
    cacheTtlDays: 7,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const refreshParam = readQueryString(req, "refresh");
  const forceRefresh = refreshParam === "1" || refreshParam === "true";
  const coverageRequested = readQueryString(req, "coverage") === "1";
  const lookupRequested = Boolean(readQueryString(req, "lookup"));

  if ((forceRefresh || coverageRequested || lookupRequested) && (isAuthConfigured() || IS_SERVERLESS_VERCEL)) {
    if (!hasValidSession(req)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(401).json({ error: "unauthorized" });
    }
  }

  if (forceRefresh) {
    const rate = checkRateLimit(`betclic-refresh:${getClientAddress(req)}`, 6, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      res.setHeader("Cache-Control", "no-store");
      return res.status(429).json({ error: "rate_limited", retryAfter: rate.retryAfter });
    }
  }

  if (coverageRequested) {
    return handleCoverageSummary(res);
  }

  if (lookupRequested) {
    return handleSlotLookup(req, res, forceRefresh);
  }

  const now = Date.now();
  if (forceRefresh || !cachedBetclicProbe || cachedBetclicProbe.expiresAt <= now) {
    let probe: BetclicProbeStatus;
    try {
      const resp = await fetch("https://www.betclic.pt/casino", {
        method: "HEAD",
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        probe = {
          checkedAt: new Date().toISOString(),
          betclicLiveFeed: "available",
          httpStatus: resp.status,
          note: "Ligação pública betclic.pt/casino alcançada, sem feed de RNG em tempo real (SRIJ).",
        };
      } else {
        probe = {
          checkedAt: new Date().toISOString(),
          betclicLiveFeed: resp.status === 403 ? "blocked_403" : "unreachable",
          httpStatus: resp.status,
          note: `betclic.pt/casino devolveu HTTP ${resp.status} (CloudFront/SRIJ) — catálogo e probabilidades calculados com matemática certificada dos fornecedores.`,
        };
      }
    } catch {
      probe = {
        checkedAt: new Date().toISOString(),
        betclicLiveFeed: "unreachable",
        httpStatus: null,
        note: "betclic.pt/casino indisponível para consulta automática — probabilidades baseadas em frequência matemática certificada.",
      };
    }
    cachedBetclicProbe = { status: probe, expiresAt: now + 5 * 60_000 };
  }

  res.setHeader(
    "Cache-Control",
    forceRefresh ? "no-store" : "public, s-maxage=300, stale-while-revalidate=600"
  );
  return res.status(200).json({
    serverNow: new Date().toISOString(),
    probe: cachedBetclicProbe.status,
    slots: BETCLIC_PT_SLOTS,
  });
}
