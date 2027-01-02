import { historicalResultId, loadHistoricalResults, mergeHistoricalResults, type HistoricalImportReport, type KeyValueStorage } from "./historical-ledger.ts";
import { isEspnRateLimited, noteEspnBlocked } from "./football.ts";
import { fetchSoccerSummaryRaw } from "./espn-cache.ts";
import { timeoutSignal } from "./timeout-signal.ts";

type ScoreboardCompetitor = {
  homeAway?: string;
  score?: string;
  team?: { displayName?: string };
};
type ScoreboardEvent = {
  id?: string;
  date?: string;
  status?: { type?: { state?: string } };
  competitions?: Array<{
    competitors?: ScoreboardCompetitor[];
    status?: { type?: { state?: string } };
  }>;
};
type ScoreboardPayload = { events?: ScoreboardEvent[] };
export type HistoricalSyncReport = HistoricalImportReport & {
  requestedDays: number;
  successfulDays: number;
  failedDays: string[];
  source: string;
};
export type HistoricalBootstrapReport = {
  checkedLeagues: number;
  syncedLeagues: string[];
  imported: number;
  total: number;
  skippedCooldown: boolean;
};
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const MAX_SYNC_DAYS = 31;
const SOURCE = "ESPN public scoreboard";
export const BOOTSTRAP_COOLDOWN_KEY = "marb0ro-bets:history-bootstrap:v1";
const REFUSED = "*", REFUSED_MS = 60 * 60 * 1000;

function validDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value + "T00:00:00Z"))
    && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
}

function dayRange(start: string, end: string): string[] {
  if (!validDay(start) || !validDay(end)) throw new TypeError("Datas inválidas. Usa AAAA-MM-DD.");
  const first = Date.parse(start + "T00:00:00Z");
  const last = Date.parse(end + "T00:00:00Z");
  if (last < first) throw new RangeError("A data final tem de ser igual ou posterior à inicial.");
  const count = Math.floor((last - first) / 86400000) + 1;
  if (count > MAX_SYNC_DAYS) throw new RangeError("A sincronização está limitada a 31 dias por operação.");
  return Array.from({ length: count }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10));
}

function completedResults(payload: ScoreboardPayload, leagueId: string) {
  const rows = [];
  for (const event of payload.events ?? []) {
    const competition = event.competitions?.[0];
    const state = event.status?.type?.state ?? competition?.status?.type?.state;
    if (state !== "post" || !event.date) continue;
    const competitors = competition?.competitors ?? [];
    const home = competitors.find(side => side.homeAway === "home");
    const away = competitors.find(side => side.homeAway === "away");
    const homeGoals = home?.score == null ? NaN : Number(home.score);
    const awayGoals = away?.score == null ? NaN : Number(away.score);
    if (!home?.team?.displayName || !away?.team?.displayName
      || typeof home.score !== "string" || !home.score.trim()
      || typeof away.score !== "string" || !away.score.trim()
      || !Number.isInteger(homeGoals) || !Number.isInteger(awayGoals)
      || homeGoals < 0 || awayGoals < 0 || homeGoals > 30 || awayGoals > 30) continue;
    rows.push({
      leagueId,
      kickoff: event.date,
      home: home.team.displayName,
      away: away.team.displayName,
      homeGoals,
      awayGoals,
      source: SOURCE
    });
  }
  return rows;
}

/**
 * Imports only ESPN events explicitly marked completed with two valid final scores.
 * Dates are fetched sequentially to limit load on the public endpoint.
 */
export async function syncEspnHistoricalResults(
  storage: KeyValueStorage,
  leagueId: string,
  startDate: string,
  endDate: string,
  fetcher: FetchLike = fetch
): Promise<HistoricalSyncReport> {
  if (typeof leagueId !== "string" || !leagueId.trim() || leagueId.length > 120) {
    throw new TypeError("Identificador de competição inválido.");
  }
  const days = dayRange(startDate, endDate);
  const results: ReturnType<typeof completedResults> = [];
  const failedDays: string[] = [];
  let successfulDays = 0, silent = 0;
  for (const day of days) {
    // No navegador uma recusa da fonte chega como falha de rede: à terceira seguida não se insiste.
    if (isEspnRateLimited() || silent >= 3) { failedDays.push(day); continue; }
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/scoreboard?dates=${day.replace(/-/g, "")}`;
      const response = await fetcher(url, {
        headers: { accept: "application/json" },
        signal: timeoutSignal(10000)
      });
      if (response.status === 403 || response.status === 429) {
        noteEspnBlocked();
        failedDays.push(day);
        break;
      }
      silent = 0;
      if (!response.ok) { failedDays.push(day); continue; }
      const payload = await response.json() as ScoreboardPayload;
      results.push(...completedResults(payload, leagueId));
      successfulDays++;
    } catch {
      silent++;
      failedDays.push(day);
    }
  }
  const imported = mergeHistoricalResults(storage, results);
  return { ...imported, requestedDays: days.length, successfulDays, failedDays, source: SOURCE };
}


export type HistoricalDetailSyncReport = {
  requestedDays: number;
  successfulDays: number;
  failedDays: string[];
  checkedMatches: number;
  enrichedMatches: number;
  failedEvents: string[];
  total: number;
  source: string;
};

type SummaryTeam = { homeAway?: string; statistics?: Array<Record<string, unknown>> };
type SummaryPayload = { boxscore?: { teams?: SummaryTeam[] } };

function normalizedStatName(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

function countValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
  if (typeof value !== "string" || !/^\d{1,3}$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed <= 100 ? parsed : null;
}

function findTeamStatistic(team: SummaryTeam | undefined, acceptedNames: string[]): number | null {
  if (!team) return null;
  const accepted = new Set(acceptedNames);
  for (const raw of team.statistics ?? []) {
    const name = normalizedStatName(raw.name ?? raw.abbreviation ?? raw.displayName);
    if (!accepted.has(name)) continue;
    const value = raw.displayValue ?? raw.value;
    const parsed = countValue(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function extractHistoricalDisciplineAndCorners(payload: SummaryPayload): Pick<
  import("./team-strength.ts").HistoricalMatchResult,
  | "homeCorners"
  | "awayCorners"
  | "homeYellowCards"
  | "awayYellowCards"
  | "homeRedCards"
  | "awayRedCards"
  | "homeShotsOnTarget"
  | "awayShotsOnTarget"
  | "homeTotalShots"
  | "awayTotalShots"
> {
  const teams = payload.boxscore?.teams ?? [];
  const home = teams.find(team => team.homeAway === "home") ?? teams[0];
  const away = teams.find(team => team.homeAway === "away") ?? teams[1];
  const result: Record<string, number> = {};
  const pairs = [
    { keys: ["homeCorners", "awayCorners"], names: ["cornerkicks", "woncorners", "corners"] },
    { keys: ["homeYellowCards", "awayYellowCards"], names: ["yellowcards", "yellowcard"] },
    { keys: ["homeRedCards", "awayRedCards"], names: ["redcards", "redcard"] },
    { keys: ["homeShotsOnTarget", "awayShotsOnTarget"], names: ["shotsontarget", "shotsongoal", "ontargetscoringattempts"] },
    { keys: ["homeTotalShots", "awayTotalShots"], names: ["totalshots", "shots", "shotattempts"] },
  ] as const;
  for (const pair of pairs) {
    const homeValue = findTeamStatistic(home, [...pair.names]);
    const awayValue = findTeamStatistic(away, [...pair.names]);
    if (homeValue === null || awayValue === null) continue;
    result[pair.keys[0]] = homeValue;
    result[pair.keys[1]] = awayValue;
  }
  return result;
}

/**
 * Enriches already-completed ESPN fixtures with explicit final team statistics.
 * Summary requests are sequential and capped to protect the public feed.
 */
export async function syncEspnHistoricalMatchStatistics(
  storage: KeyValueStorage,
  leagueId: string,
  startDate: string,
  endDate: string,
  options: { fetcher?: FetchLike; maxMatches?: number } = {}
): Promise<HistoricalDetailSyncReport> {
  if (typeof leagueId !== "string" || !leagueId.trim() || leagueId.length > 120) {
    throw new TypeError("Identificador de competição inválido.");
  }
  const days = dayRange(startDate, endDate);
  const maxMatches = options.maxMatches ?? 40;
  if (!Number.isInteger(maxMatches) || maxMatches < 1 || maxMatches > 100) {
    throw new RangeError("O limite de jogos detalhados tem de estar entre 1 e 100.");
  }
  const fetcher = options.fetcher ?? fetch;
  const failedDays: string[] = [];
  const failedEvents: string[] = [];
  let successfulDays = 0;
  let checkedMatches = 0;
  let enrichedMatches = 0;

  for (const day of days) {
    if (!options.fetcher && isEspnRateLimited()) {
      failedDays.push(day);
      continue;
    }
    let payload: ScoreboardPayload;
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/scoreboard?dates=${day.replace(/-/g, "")}`;
      const response = await fetcher(url, {
        headers: { accept: "application/json" },
        signal: timeoutSignal(10000)
      });
      if (response.status === 403 || response.status === 429) {
        noteEspnBlocked();
        failedDays.push(day);
        break;
      }
      if (!response.ok) { failedDays.push(day); continue; }
      payload = await response.json() as ScoreboardPayload;
      successfulDays++;
    } catch {
      failedDays.push(day);
      continue;
    }

    for (const event of payload.events ?? []) {
      if (checkedMatches >= maxMatches) break;
      if (!options.fetcher && isEspnRateLimited()) break;
      const eventId = typeof event.id === "string" ? event.id : "";
      const base = completedResults({ events: [event] }, leagueId)[0];
      if (!/^\d+$/.test(eventId) || !base) continue;
      checkedMatches++;
      try {
        let summary: SummaryPayload;
        if (options.fetcher) {
          const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/summary?event=${encodeURIComponent(eventId)}`;
          const response = await fetcher(url, {
            headers: { accept: "application/json" },
            signal: timeoutSignal(10000)
          });
          if (response.status === 403 || response.status === 429) {
            noteEspnBlocked();
            failedEvents.push(eventId);
            break;
          }
          if (!response.ok) { failedEvents.push(eventId); continue; }
          summary = await response.json() as SummaryPayload;
        } else {
          summary = await fetchSoccerSummaryRaw(leagueId, eventId, "post") as SummaryPayload;
        }
        const stats = extractHistoricalDisciplineAndCorners(summary);
        if (Object.keys(stats).length === 0) continue;
        const row = { ...base, ...stats, source: "ESPN public scoreboard + summary" };
        const before = loadHistoricalResults(storage).find(item => historicalResultId(item) === historicalResultId(row));
        mergeHistoricalResults(storage, [row]);
        const after = loadHistoricalResults(storage).find(item => historicalResultId(item) === historicalResultId(row));
        if (
          after &&
          ([
            "homeCorners",
            "awayCorners",
            "homeYellowCards",
            "awayYellowCards",
            "homeRedCards",
            "awayRedCards",
            "homeShotsOnTarget",
            "awayShotsOnTarget",
            "homeTotalShots",
            "awayTotalShots",
          ] as const).some(key => before?.[key] === undefined && after[key] !== undefined)
        ) enrichedMatches++;
      } catch {
        failedEvents.push(eventId);
      }
    }
    if (checkedMatches >= maxMatches) break;
  }

  return {
    requestedDays: days.length,
    successfulDays,
    failedDays,
    checkedMatches,
    enrichedMatches,
    failedEvents,
    total: loadHistoricalResults(storage).length,
    source: "ESPN public scoreboard + summary"
  };
}

function readCooldownMap(storage: KeyValueStorage): Record<string, number> {
  try {
    const raw = storage.getItem(BOOTSTRAP_COOLDOWN_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === "number" && Number.isFinite(v))
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

/**
 * Incrementally fetches recent completed results for active pre-match leagues that lack local history,
 * upgrading matches from bare W/D/L recent-form to opponent-adjusted Poisson ratings.
 * Protected by per-league cooldown in storage so repeated renders never spam ESPN.
 */
export async function bootstrapActiveLeaguesHistory(
  storage: KeyValueStorage,
  matches: Array<{ leagueId: string; phase: string; odds?: unknown }>,
  options: {
    daysBack?: number;
    targetMinMatches?: number;
    maxLeaguesPerRun?: number;
    cooldownMs?: number;
    force?: boolean;
    nowMs?: number;
    fetcher?: FetchLike;
  } = {}
): Promise<HistoricalBootstrapReport> {
  const daysBack = Math.max(2, Math.min(MAX_SYNC_DAYS, options.daysBack ?? 14));
  const targetMinMatches = options.targetMinMatches ?? 25;
  const maxLeaguesPerRun = options.maxLeaguesPerRun ?? 6;
  const cooldownMs = options.cooldownMs ?? 12 * 60 * 60 * 1000;
  const nowMs = options.nowMs ?? Date.now();
  const fetcher = options.fetcher ?? fetch;

  const existing = loadHistoricalResults(storage);
  const counts = new Map<string, number>();
  for (const row of existing) {
    counts.set(row.leagueId, (counts.get(row.leagueId) ?? 0) + 1);
  }

  // Rank active pre-match leagues needing history (prioritize leagues with odds and more fixtures).
  const leagueStats = new Map<string, { preCount: number; pricedCount: number }>();
  for (const m of matches) {
    if (m.phase !== "pre" || !m.leagueId) continue;
    const prev = leagueStats.get(m.leagueId) ?? { preCount: 0, pricedCount: 0 };
    prev.preCount += 1;
    if (m.odds) prev.pricedCount += 1;
    leagueStats.set(m.leagueId, prev);
  }

  const cooldownMap = readCooldownMap(storage);
  // A fonte recusou há pouco: este histórico é um extra, não vale a pena insistir em cada página.
  if (!options.force && nowMs - (cooldownMap[REFUSED] ?? 0) < REFUSED_MS) return { checkedLeagues: 0, syncedLeagues: [], imported: 0, total: existing.length, skippedCooldown: true };
  const candidates = [...leagueStats.entries()]
    .filter(([leagueId]) => (counts.get(leagueId) ?? 0) < targetMinMatches)
    .sort((a, b) => (b[1].pricedCount - a[1].pricedCount) || (b[1].preCount - a[1].preCount));

  const due = candidates.filter(([leagueId]) =>
    options.force || (nowMs - (cooldownMap[leagueId] ?? 0) >= cooldownMs)
  );

  if (candidates.length > 0 && due.length === 0) {
    return {
      checkedLeagues: candidates.length,
      syncedLeagues: [],
      imported: 0,
      total: existing.length,
      skippedCooldown: true
    };
  }

  const endDate = new Date(nowMs).toISOString().slice(0, 10);
  const startDate = new Date(nowMs - (daysBack - 1) * 86_400_000).toISOString().slice(0, 10);
  const syncedLeagues: string[] = [];
  let totalImported = 0;
  let finalTotal = existing.length;

  for (const [leagueId] of due.slice(0, maxLeaguesPerRun)) {
    if (isEspnRateLimited()) break;
    try {
      const report = await syncEspnHistoricalResults(storage, leagueId, startDate, endDate, fetcher);
      syncedLeagues.push(leagueId);
      totalImported += report.imported;
      finalTotal = report.total;
      if (report.successfulDays > 0) {
        cooldownMap[leagueId] = nowMs;
      } else { cooldownMap[REFUSED] = nowMs; break; }
    } catch {
      // Skip failing league cleanly and proceed with remaining candidates.
    }
  }

  try {
    storage.setItem(BOOTSTRAP_COOLDOWN_KEY, JSON.stringify(cooldownMap));
  } catch {
    // ignore storage quota failure
  }

  return {
    checkedLeagues: candidates.length,
    syncedLeagues,
    imported: totalImported,
    total: finalTotal,
    skippedCooldown: false
  };
}
