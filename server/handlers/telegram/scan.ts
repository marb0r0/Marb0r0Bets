import { matchApiFootballOdds, parseApiFootballOdds, type ApiFootballOddsRecord } from "../../api-football.ts";
import fs from "node:fs";
import path from "node:path";
import { buildDecisionScan } from "../../../src/lib/decision-engine.ts";
import { TIPSTER_STANDARD } from "../../../src/lib/tipster-engine.ts";
import { removeUnplayedResults, collectCompletedMatchesForLedger, fetchFootballBoardByDateDirect, type MatchView } from "../../../src/lib/football.ts";
import { loadAllHistory, primeClubElo } from "../../dados.ts";
import { PRIORITY_LEAGUE_IDS } from "../../../src/lib/priority-leagues.ts";
import type { HistoricalMatchResult } from "../../../src/lib/team-strength.ts";
import { ensureClosingLinesTable, ensureWorkspaceTable, getSql } from "../../db.ts";
import { computeAutonomousStudySnapshot, sanitizeHistoricalLedger, type AutonomousStudySnapshot } from "../../autonomous-study.ts";
import { type TelegramAlertCandidate } from "../../../src/lib/telegram-alerts.ts";
import { apiFootballKey } from "../../env.ts";
import { sleep } from "../telegram.ts";
import { type TelegramStore, DEFAULT_DATA_DIR, IS_SERVERLESS_VERCEL, LIVE_SCAN_CACHE_TTL_MS, TELEGRAM_MIN_EDGE, TELEGRAM_MIN_EV, TELEGRAM_MIN_HISTORY, TELEGRAM_MIN_ODDS, TELEGRAM_MAX_ODDS, BACKFILL_BOOTSTRAP_TARGET, BACKFILL_BOOTSTRAP_COOLDOWN_MS, BACKFILL_MATURE_COOLDOWN_MS, persistStoreAsync, savingDatabase } from "./store.ts";

export type CandidateScanDiagnostics = Pick<
  ReturnType<typeof buildDecisionScan>,
  "preMatchCount" | "missingOddsCount" | "invalidPriceCount" | "blockedReason" | "threshold" | "gradeCounts"
>;

export type CandidateScanResult = {
  candidates: TelegramAlertCandidate[];
  matches: MatchView[];
  source: "local-cache" | "live-espn" | "memory-cache" | "payload" | "api-football";
  historyCount: number;
  matchesCount: number;
  diagnostics: CandidateScanDiagnostics;
};

export let lastDecisionScanDiagnostics: CandidateScanDiagnostics = {
  preMatchCount: 0,
  missingOddsCount: 0,
  invalidPriceCount: 0,
  blockedReason: null,
  threshold: null,
  gradeCounts: { "A+": 0, A: 0, B: 0, C: 0 },
};

let liveScanCache: {
  at: number;
  date: string;
  candidates: TelegramAlertCandidate[];
  matches: MatchView[];
  historyCount: number;
  matchesCount: number;
  diagnostics: CandidateScanDiagnostics;
} | null = null;

export function utcYyyymmddOffset(daysOffset = 0): string {
  const now = new Date(Date.now() + daysOffset * 86_400_000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

export function todayUtcYyyymmdd(): string {
  return utcYyyymmddOffset(0);
}


function apiFootballToday(): string {
  return new Date().toISOString().slice(0, 10);
}

async function requestApiFootball(
  store: TelegramStore,
  endpoint: string,
): Promise<{ payload: Record<string, unknown> | null; error?: string }> {
  const key = apiFootballKey();
  if (!key) return { payload: null, error: "api_key_missing" };
  const today = apiFootballToday();
  if (store.apiFootball.quotaDate !== today) {
    store.apiFootball = {
      ...store.apiFootball,
      quotaDate: today,
      requestCount: 0,
      remaining: null,
      lastError: null,
    };
  }
  // Keep a 20-request safety reserve below the free plan's 100/day quota.
  if (store.apiFootball.requestCount >= 80 || store.apiFootball.remaining === 0) {
    return { payload: null, error: "daily_quota_guard" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    store.apiFootball.requestCount += 1;
    const response = await fetch(`https://v3.football.api-sports.io/${endpoint.replace(/^\/+/, "")}`, {
      method: "GET",
      headers: { "x-apisports-key": key },
      signal: controller.signal,
    });
    const remaining = Number(response.headers.get("x-ratelimit-requests-remaining"));
    if (Number.isFinite(remaining)) store.apiFootball.remaining = remaining;
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    const responseRows = Array.isArray(payload?.response) ? payload.response : [];
    store.apiFootball.lastRequest = {
      endpoint,
      httpStatus: response.status,
      results: Number.isFinite(Number(payload?.results)) ? Number(payload?.results) : null,
      responseCount: responseRows.length,
      responseKeys: payload ? Object.keys(payload).slice(0, 12) : [],
      parsedCount: null,
    };
    if (!response.ok) {
      const error = `http_${response.status}`;
      store.apiFootball.lastError = error;
      return { payload: null, error };
    }
    const errors = payload && payload.errors;
    if (errors && (Array.isArray(errors) ? errors.length > 0 : Object.keys(errors as object).length > 0)) {
      const error = JSON.stringify(errors).slice(0, 180);
      store.apiFootball.lastError = error;
      return { payload: null, error };
    }
    store.apiFootball.lastError = null;
    return { payload: payload ?? {}, error: payload ? undefined : "invalid_json" };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 160) : "network_error";
    store.apiFootball.lastError = message;
    return { payload: null, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshApiFootballOdds(
  store: TelegramStore,
  kind: "pre" | "live",
): Promise<{ refreshed: boolean; count: number; reason: string }> {
  if (!apiFootballKey()) return { refreshed: false, count: 0, reason: "api_key_missing" };
  const now = Date.now();
  const last = Date.parse(kind === "pre" ? store.apiFootball.preFetchedAt ?? "" : store.apiFootball.liveFetchedAt ?? "");
  const interval = kind === "pre" ? 3 * 60 * 60 * 1000 : 30 * 60 * 1000;
  if (Number.isFinite(last) && now - last < interval) {
    return {
      refreshed: false,
      count: kind === "pre" ? store.apiFootball.preOdds.length : store.apiFootball.liveOdds.length,
      reason: "cache_fresh",
    };
  }

  if (kind === "live") {
    const result = await requestApiFootball(store, "odds/live");
    if (!result.payload) return { refreshed: false, count: 0, reason: result.error ?? "request_failed" };
    const odds = parseApiFootballOdds(result.payload as never);
    if (store.apiFootball.lastRequest) store.apiFootball.lastRequest.parsedCount = odds.length;
    store.apiFootball.liveOdds = odds;
    store.apiFootball.liveFetchedAt = new Date().toISOString();
    return { refreshed: true, count: odds.length, reason: odds.length ? "updated" : "no_live_odds" };
  }

  const allOdds: ApiFootballOddsRecord[] = [];
  let pages = 1;
  for (let page = 1; page <= pages && page <= 3; page++) {
    const result = await requestApiFootball(store, `odds?date=${encodeURIComponent(apiFootballToday())}&page=${page}`);
    if (!result.payload) {
      if (page === 1) return { refreshed: false, count: 0, reason: result.error ?? "request_failed" };
      break;
    }
    const payload = result.payload as never;
    const parsed = parseApiFootballOdds(payload);
    if (store.apiFootball.lastRequest) store.apiFootball.lastRequest.parsedCount = parsed.length;
    allOdds.push(...parsed);
    const paging = result.payload.paging as { total?: number } | undefined;
    pages = Math.min(3, Math.max(1, Number(paging?.total ?? 1)));
  }
  store.apiFootball.preOdds = allOdds;
  store.apiFootball.preFetchedAt = new Date().toISOString();
  return { refreshed: true, count: allOdds.length, reason: allOdds.length ? "updated" : "no_pre_match_odds" };
}

function applyApiFootballPreOdds(
  matches: MatchView[],
  store: TelegramStore,
): { matches: MatchView[]; recovered: number } {
  const now = Date.now();
  let recovered = 0;
  const enriched = matches.map((match) => {
    if (match.phase !== "pre" || match.odds) return match;
    const item = matchApiFootballOdds(match, store.apiFootball.preOdds);
    if (!item) return match;
    const updatedAt = Date.parse(item.updatedAt);
    if (Number.isFinite(updatedAt) && (now - updatedAt > 6 * 60 * 60 * 1000 || updatedAt > now + 5 * 60 * 1000)) return match;
    recovered += 1;
    return { ...match, odds: item.odds, book: `API-Football · ${item.bookmaker}` };
  });
  return { matches: enriched, recovered };
}

function scanMatchesToCandidates(
  matches: MatchView[],
  generatedAt?: string,
  feedStatus: "available" | "partial" | "unavailable" | "empty" = "available"
): TelegramAlertCandidate[] {
  const scan = buildDecisionScan(matches, {
    tipsterMode: false,
    minimumOdds: TELEGRAM_MIN_ODDS,
    minimumProbability: 45,
    minimumEdge: TELEGRAM_MIN_EDGE,
    minimumExpectedValue: TELEGRAM_MIN_EV,
    minLeagueMatches: TELEGRAM_MIN_HISTORY,
    maxDataAgeMs: 18 * 60 * 60 * 1000,
    tipsterConfig: {
      ...TIPSTER_STANDARD,
      minOdds: TELEGRAM_MIN_ODDS,
      maxOdds: TELEGRAM_MAX_ODDS,
      minProbability: 0.45,
      minEdge: TELEGRAM_MIN_EDGE,
      minExpectedValue: TELEGRAM_MIN_EV,
      minHistoricalSample: TELEGRAM_MIN_HISTORY,
      minHistoricalRoi: -0.08,
    },
    generatedAt,
    feedStatus,
  });
  lastDecisionScanDiagnostics = {
    preMatchCount: scan.preMatchCount,
    missingOddsCount: scan.missingOddsCount,
    invalidPriceCount: scan.invalidPriceCount,
    blockedReason: scan.blockedReason,
    threshold: scan.threshold,
    gradeCounts: scan.gradeCounts,
  };
  return scan.candidates.map((c) => ({
    pickId: `${c.matchId}:${c.market}`,
    matchId: c.matchId,
    match: c.match,
    league: c.league,
    kickoff: c.kickoff,
    market: c.market,
    selection: c.selection,
    odds: c.odds,
    probability: c.probability,
    edge: c.edge,
    expectedValue: c.expectedValue,
    historicalMatches: c.historicalMatches,
    grade: c.grade,
    degraded: c.action === "observar",
    alternativeLine: c.alternativeLine?.label ?? null,
  }));
}

/**
 * Recolhe resultados ESPN automaticamente (sempre os últimos jogos de ontem + hoje + backfill profundo 180 dias),
 * higieniza duplicados/inválidos, persiste em Postgres (ou ficheiro local) e executa estudo autónomo completo.
 */
export async function backfillHistoricalResults(
  store: TelegramStore,
  options: { force?: boolean } = {}
): Promise<{ date: string; fetched: number; total: number; persisted: boolean; study?: AutonomousStudySnapshot }> {
  const lastCount = store.studyState?.totalMatches || store.lastScan?.historicalResults || 0;
  const isBootstrapping = lastCount < BACKFILL_BOOTSTRAP_TARGET;
  const cooldown = isBootstrapping ? BACKFILL_BOOTSTRAP_COOLDOWN_MS : BACKFILL_MATURE_COOLDOWN_MS;
  const lastBackfill = Date.parse(store.lastHistoryBackfillAt ?? "");
  // Com a base de dados a descansar o histórico espera pelo próximo acerto.
  if (!options.force && (savingDatabase() || (Number.isFinite(lastBackfill) && Date.now() - lastBackfill < cooldown))) {
    return { date: "", fetched: 0, total: lastCount, persisted: false, study: store.studyState };
  }

  // Always refresh yesterday first so recent form & settlement stay exact, plus advance 180-day deep archive
  const datesToFetch: string[] = [];
  const fmtUtc = (offsetDays: number) => {
    const t = new Date();
    t.setUTCHours(0, 0, 0, 0);
    t.setUTCDate(t.getUTCDate() - offsetDays);
    return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, "0")}${String(t.getUTCDate()).padStart(2, "0")}`;
  };
  datesToFetch.push(fmtUtc(1)); // ontem
  let offset = store.historyBackfillOffset % 180;
  const deepDate = fmtUtc(Math.max(2, offset + 1));
  if (!datesToFetch.includes(deepDate)) datesToFetch.push(deepDate);

  const completed: HistoricalMatchResult[] = [];
  const seenMatches: MatchView[] = [];
  const fetchedDates: string[] = [];
  try {
    for (const date of datesToFetch) {
      await primeClubElo();
      const board = await fetchFootballBoardByDateDirect(date, [], {
        leagueIds: PRIORITY_LEAGUE_IDS,
        workers: 2,
        pauseMs: 55,
      });
      if (board.feedStatus === "unavailable") {
        console.warn(JSON.stringify({ event: "telegram_history_backfill_feed_unavailable", date }));
        continue;
      }
      completed.push(...collectCompletedMatchesForLedger(board.matches));
      seenMatches.push(...board.matches);
      fetchedDates.push(date);
    }
    offset = (offset + 1) % 180;

    let existing: HistoricalMatchResult[] = [];
    let persisted = false;
    let historicalResults: HistoricalMatchResult[] = [];
    let duplicatesRemoved = 0;
    let invalidDropped = 0;

    if (process.env.DATABASE_URL?.trim()) {
      const sql = getSql();
      await ensureWorkspaceTable(sql);
      const rows = (await sql`
        SELECT payload->'historicalResults' AS results
        FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1
      `) as Array<{ results?: unknown }>;
      existing = Array.isArray(rows[0]?.results) ? (rows[0].results as HistoricalMatchResult[]) : [];
      const sanitized = sanitizeHistoricalLedger(removeUnplayedResults([...existing, ...completed], seenMatches), 15_000);
      historicalResults = sanitized.results;
      duplicatesRemoved = sanitized.duplicatesRemoved;
      invalidDropped = sanitized.invalidDropped;
      if (JSON.stringify(historicalResults) !== JSON.stringify(existing)) {
        await sql`
          INSERT INTO marborobets_workspace (workspace_key, payload, updated_at, revision)
          VALUES ('primary', ${JSON.stringify({ historicalResults })}::jsonb, NOW(), 1)
          ON CONFLICT (workspace_key)
          DO UPDATE SET
            payload = COALESCE(marborobets_workspace.payload, '{}'::jsonb) || EXCLUDED.payload,
            updated_at = NOW(),
            revision = COALESCE(marborobets_workspace.revision, 0) + 1
        `;
      }
      historyCache = { at: Date.now(), results: historicalResults };
      persisted = true;
    } else if (!IS_SERVERLESS_VERCEL) {
      const statePath = path.join(DEFAULT_DATA_DIR, "state-store.json");
      let prevObj: Record<string, unknown> = {};
      if (fs.existsSync(statePath)) {
        try {
          prevObj = JSON.parse(fs.readFileSync(statePath, "utf-8")) as Record<string, unknown>;
        } catch {
          prevObj = {};
        }
      }
      existing = Array.isArray(prevObj.historicalResults) ? (prevObj.historicalResults as HistoricalMatchResult[]) : [];
      const sanitized = sanitizeHistoricalLedger([...existing, ...completed], 15_000);
      historicalResults = sanitized.results;
      duplicatesRemoved = sanitized.duplicatesRemoved;
      invalidDropped = sanitized.invalidDropped;
      fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
      fs.writeFileSync(statePath, JSON.stringify({ ...prevObj, historicalResults }, null, 2));
      persisted = true;
    } else {
      const sanitized = sanitizeHistoricalLedger(completed, 15_000);
      historicalResults = sanitized.results;
      duplicatesRemoved = sanitized.duplicatesRemoved;
      invalidDropped = sanitized.invalidDropped;
    }

    const addedCount = Math.max(0, historicalResults.length - existing.length);
    const study = computeAutonomousStudySnapshot(historicalResults, store.trackedPicks, {
      duplicatesRemoved,
      invalidDropped,
      lastBackfillAdded: addedCount,
      lastBackfillDates: fetchedDates,
    });
    store.studyState = study;
    store.historyBackfillOffset = offset;
    store.lastHistoryBackfillAt = new Date().toISOString();
    await persistStoreAsync(store);
    return { date: fetchedDates.join(","), fetched: addedCount, total: historicalResults.length, persisted, study };
  } catch (err) {
    console.error(JSON.stringify({
      event: "telegram_history_backfill_error",
      date: fetchedDates.join(","),
      message: err instanceof Error ? err.message : String(err),
    }));
    return { date: fetchedDates.join(","), fetched: 0, total: lastCount, persisted: false, study: store.studyState };
  }
}

async function applyStoredOddsFallback(matches: MatchView[]): Promise<{ matches: MatchView[]; recovered: number }> {
  if (!process.env.DATABASE_URL?.trim() || savingDatabase()) return { matches, recovered: 0 };
  const missingIds = matches.filter((match) => match.phase === "pre" && !match.odds).map((match) => match.id);
  if (!missingIds.length) return { matches, recovered: 0 };
  const now = Date.now();
  try {
    const sql = getSql();
    await ensureClosingLinesTable(sql);
    const rows = (await sql`
      SELECT match_id, payload
      FROM marborobets_closing_lines
      WHERE match_id = ANY(${missingIds}::text[])
        AND updated_at > NOW() - INTERVAL '6 hours'
    `) as Array<{ match_id: string; payload?: Record<string, unknown> }>;
    const stored = new Map<string, { odds: { home: number; draw: number; away: number } }>();
    for (const row of rows) {
      const payload = row.payload;
      if (!payload || typeof payload !== "object" || payload.lockedAt) continue;
      const updatedAt = Date.parse(String(payload.updatedAt ?? ""));
      if (!Number.isFinite(updatedAt) || now - updatedAt < 0 || now - updatedAt > 6 * 60 * 60 * 1000) continue;
      const rawOdds = (payload.latestOdds ?? payload.openOdds) as Record<string, unknown> | null;
      if (!rawOdds || typeof rawOdds !== "object") continue;
      const odds = { home: Number(rawOdds.home), draw: Number(rawOdds.draw), away: Number(rawOdds.away) };
      if (![odds.home, odds.draw, odds.away].every((value) => Number.isFinite(value) && value > 1 && value <= 1000)) continue;
      stored.set(row.match_id, { odds });
    }
    let recovered = 0;
    const enriched = matches.map((match) => {
      if (match.phase !== "pre" || match.odds) return match;
      const snapshot = stored.get(match.id);
      if (!snapshot) return match;
      recovered += 1;
      return { ...match, odds: snapshot.odds, book: match.book ?? "App odds snapshot" };
    });
    return { matches: enriched, recovered };
  } catch (err) {
    console.error(JSON.stringify({
      event: "telegram_stored_odds_read_error",
      message: err instanceof Error ? err.message : String(err),
    }));
    return { matches, recovered: 0 };
  }
}

/** O histórico tem vários MB e muda poucas vezes por dia: basta relê-lo de hora a hora. */
const HISTORY_CACHE_TTL_MS = 60 * 60 * 1000;

let historyCache: { at: number; results: HistoricalMatchResult[] } | null = null;

export async function loadWorkspaceHistoricalResults(): Promise<HistoricalMatchResult[]> {
  if (savingDatabase()) {
    if (historyCache && Date.now() - historyCache.at < HISTORY_CACHE_TTL_MS) return historyCache.results;
    const results = await loadAllHistory();
    if (results.length) historyCache = { at: Date.now(), results };
    return results;
  }
  if (process.env.DATABASE_URL?.trim()) {
    if (historyCache && Date.now() - historyCache.at < HISTORY_CACHE_TTL_MS) return historyCache.results;
    try {
      const sql = getSql();
      await ensureWorkspaceTable(sql);
      const rows = (await sql`
        SELECT payload->'historicalResults' AS results
        FROM marborobets_workspace
        WHERE workspace_key = 'primary'
        LIMIT 1
      `) as Array<{ results?: unknown }>;
      const list = rows[0]?.results;
      const results = Array.isArray(list) ? (list as HistoricalMatchResult[]) : [];
      if (results.length) historyCache = { at: Date.now(), results };
      if (results.length) return results;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "telegram_historical_results_read_error",
          message: err instanceof Error ? err.message : String(err),
        })
      );
    }
    // Sem base de dados, ou com ela vazia, serve o histórico gratuito do ramo de dados.
    const results = await loadAllHistory();
    if (results.length) historyCache = { at: Date.now(), results };
    return results;
  }
  if (IS_SERVERLESS_VERCEL) return loadAllHistory();
  try {
    const statePath = path.join(DEFAULT_DATA_DIR, "state-store.json");
    if (!fs.existsSync(statePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf-8")) as { historicalResults?: unknown };
    return Array.isArray(parsed.historicalResults)
      ? (parsed.historicalResults as HistoricalMatchResult[])
      : [];
  } catch {
    return [];
  }
}

function loadLocalCachedBoard(maxAgeMs: number): { matches: MatchView[]; generatedAt?: string } | null {
  if (IS_SERVERLESS_VERCEL) return null;
  try {
    const boardPath = path.join(DEFAULT_DATA_DIR, "football-boards.json");
    if (!fs.existsSync(boardPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(boardPath, "utf-8")) as Record<
      string,
      { matches?: MatchView[]; generatedAt?: string }
    >;
    const newest = Object.values(parsed)
      .filter((entry) => Array.isArray(entry?.matches) && entry.matches.length > 0)
      .sort((a, b) => Date.parse(b.generatedAt ?? "") - Date.parse(a.generatedAt ?? ""))[0];
    if (!newest?.matches?.length) return null;
    const ageMs = Date.now() - Date.parse(newest.generatedAt ?? "");
    if (Number.isFinite(ageMs) && ageMs > maxAgeMs) return null;
    return { matches: newest.matches, generatedAt: newest.generatedAt };
  } catch {
    return null;
  }
}

export async function loadFootballCandidatesAsync(store: TelegramStore): Promise<CandidateScanResult> {
  const localFresh = loadLocalCachedBoard(5 * 60 * 1000);
  if (localFresh) {
    return {
      candidates: scanMatchesToCandidates(localFresh.matches, localFresh.generatedAt, "available"),
      matches: localFresh.matches,
      source: "local-cache",
      historyCount: localFresh.matches.filter((m) => m.historicalMatches > 0).length,
      matchesCount: localFresh.matches.length,
      diagnostics: lastDecisionScanDiagnostics,
    };
  }

  const today = todayUtcYyyymmdd();
  if (
    liveScanCache &&
    liveScanCache.date === today &&
    Date.now() - liveScanCache.at < LIVE_SCAN_CACHE_TTL_MS
  ) {
    return {
      candidates: liveScanCache.candidates,
      matches: liveScanCache.matches,
      source: "memory-cache",
      historyCount: liveScanCache.historyCount,
      matchesCount: liveScanCache.matchesCount,
      diagnostics: liveScanCache.diagnostics,
    };
  }

  try {
    const history = await loadWorkspaceHistoricalResults();
    // Fetch priority leagues SEQUENTIALLY across today + tomorrow + day-after to avoid ESPN 403/429
    const dates = [utcYyyymmddOffset(0), utcYyyymmddOffset(1), utcYyyymmddOffset(2)];
    const matchById = new Map<string, MatchView>();
    let anyAvailable = false;
    let anyPartial = false;
    let latestGeneratedAt = new Date().toISOString();
    for (let idx = 0; idx < dates.length; idx++) {
      if (idx > 0) await sleep(150);
      await primeClubElo();
      const b = await fetchFootballBoardByDateDirect(dates[idx], history, {
        leagueIds: PRIORITY_LEAGUE_IDS,
        workers: 2,
        pauseMs: 50,
      });
      if (b.feedStatus === "available") anyAvailable = true;
      else if (b.feedStatus === "partial") anyPartial = true;
      if (b.generatedAt && b.generatedAt > latestGeneratedAt) latestGeneratedAt = b.generatedAt;
      for (const m of b.matches) {
        if (!matchById.has(m.id)) matchById.set(m.id, m);
      }
      if (b.feedStatus === "unavailable" && idx === 0) break;
    }
    const mergedMatches = [...matchById.values()];
    const feedStatus: "available" | "partial" | "unavailable" | "empty" = anyAvailable
      ? anyPartial ? "partial" : mergedMatches.length ? "available" : "empty"
      : anyPartial ? "partial" : "unavailable";

    const missingPreBeforeApi = mergedMatches.filter((m) => m.phase === "pre" && !m.odds).length;
    const apiOddsRefresh = missingPreBeforeApi > 0
      ? await refreshApiFootballOdds(store, "pre")
      : { refreshed: false, count: store.apiFootball.preOdds.length, reason: "espn_odds_complete" };
    const apiOdds = applyApiFootballPreOdds(mergedMatches, store);
    const oddsFallback = await applyStoredOddsFallback(apiOdds.matches);
    const candidates = scanMatchesToCandidates(oddsFallback.matches, latestGeneratedAt, feedStatus);
    if (apiOdds.recovered > 0 || oddsFallback.recovered > 0) {
      console.info(JSON.stringify({
        event: "telegram_odds_sources_applied",
        apiFootballRecovered: apiOdds.recovered,
        storedRecovered: oddsFallback.recovered,
        apiFootballRefresh: apiOddsRefresh.reason,
        apiFootballRequests: store.apiFootball.requestCount,
        apiFootballRemaining: store.apiFootball.remaining,
      }));
    }
    liveScanCache = {
      at: Date.now(),
      date: today,
      candidates,
      matches: oddsFallback.matches,
      historyCount: history.length,
      matchesCount: oddsFallback.matches.length,
      diagnostics: lastDecisionScanDiagnostics,
    };
    return {
      candidates,
      matches: oddsFallback.matches,
      source: apiOdds.recovered > 0 ? "api-football" : "live-espn",
      historyCount: history.length,
      matchesCount: oddsFallback.matches.length,
      diagnostics: lastDecisionScanDiagnostics,
    };
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "telegram_live_scan_error",
        message: err instanceof Error ? err.message : String(err),
      })
    );
    const localAny = loadLocalCachedBoard(12 * 60 * 60 * 1000);
    if (localAny) {
      return {
        candidates: scanMatchesToCandidates(localAny.matches, localAny.generatedAt, "available"),
        matches: localAny.matches,
        source: "local-cache",
        historyCount: localAny.matches.filter((m) => m.historicalMatches > 0).length,
        matchesCount: localAny.matches.length,
        diagnostics: lastDecisionScanDiagnostics,
      };
    }
    return { candidates: [], matches: [], source: "live-espn", historyCount: 0, matchesCount: 0, diagnostics: lastDecisionScanDiagnostics };
  }
}
