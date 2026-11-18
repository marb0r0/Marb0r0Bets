import { mergeHistoricalResults, type HistoricalImportReport, type KeyValueStorage } from "./historical-ledger.ts";

type ScoreboardCompetitor = {
  homeAway?: string;
  score?: string;
  team?: { displayName?: string };
};
type ScoreboardEvent = {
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
  let successfulDays = 0;
  for (const day of days) {
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/scoreboard?dates=${day.replace(/-/g, "")}`;
      const response = await fetcher(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) { failedDays.push(day); continue; }
      const payload = await response.json() as ScoreboardPayload;
      results.push(...completedResults(payload, leagueId));
      successfulDays++;
    } catch {
      failedDays.push(day);
    }
  }
  const imported = mergeHistoricalResults(storage, results);
  return { ...imported, requestedDays: days.length, successfulDays, failedDays, source: SOURCE };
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

  const { loadHistoricalResults } = await import("./historical-ledger.ts");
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
    try {
      const report = await syncEspnHistoricalResults(storage, leagueId, startDate, endDate, fetcher);
      syncedLeagues.push(leagueId);
      totalImported += report.imported;
      finalTotal = report.total;
      if (report.successfulDays > 0) {
        cooldownMap[leagueId] = nowMs;
      }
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
