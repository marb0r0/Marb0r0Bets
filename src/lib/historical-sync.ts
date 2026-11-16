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
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const MAX_SYNC_DAYS = 31;
const SOURCE = "ESPN public scoreboard";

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
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/scoreboard?dates=${day.replaceAll("-", "")}`;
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
