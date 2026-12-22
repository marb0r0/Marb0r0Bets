import type { MultiSportEvent } from "./multi-sport.ts";
import {
  calculateBinaryForecastMetrics,
  isValidMultiSportForecast,
  type MultiSportAgentSnapshotVote,
  type MultiSportForecastRecord,
} from "./multi-sport-calibration.ts";

export const MULTI_SPORT_FORECAST_LEDGER_KEY = "marb0ro-bets:multi-sport-forecast-ledger:v1";

export type MultiSportForecastLedgerRecord = MultiSportForecastRecord & {
  home: string;
  away: string;
  status: "pending" | "settled" | "void";
  settledAt?: string;
};

export type MultiSportLedgerSummary = {
  sport: string;
  forecasts: number;
  settled: number;
  pending: number;
  brier: number | null;
  logLoss: number | null;
  accuracy: number | null;
};

export function createMultiSportForecastSnapshot(args: {
  id: string;
  event: MultiSportEvent;
  modelVersion: string;
  probabilityHome: number;
  probabilityAway: number;
  forecastAt?: string;
  agentVotesSummary?: MultiSportAgentSnapshotVote[];
}): MultiSportForecastLedgerRecord | null {
  const forecastAt = args.forecastAt ?? new Date().toISOString();
  const cleanVotes = Array.isArray(args.agentVotesSummary)
    ? args.agentVotesSummary
        .filter(
          (v) =>
            v &&
            typeof v.id === "string" &&
            typeof v.family === "string" &&
            (v.vote === "home" || v.vote === "away") &&
            Number.isFinite(v.confidence)
        )
        .slice(0, 120)
    : undefined;
  const record: MultiSportForecastLedgerRecord = {
    id: args.id,
    sport: args.event.sport,
    competition: args.event.competition,
    eventId: args.event.id,
    kickoff: args.event.start,
    forecastAt,
    modelVersion: args.modelVersion,
    sampleRole: "out_of_sample",
    probabilityHome: args.probabilityHome,
    probabilityAway: args.probabilityAway,
    marketProbabilityHome: args.event.odds?.fairHome ?? null,
    home: args.event.home,
    away: args.event.away,
    status: "pending",
    ...(cleanVotes && cleanVotes.length > 0 ? { agentVotesSummary: cleanVotes } : {}),
  };
  if (!isValidMultiSportForecast(record)) return null;
  return record;
}

function isValidLedgerRecord(value: unknown): value is MultiSportForecastLedgerRecord {
  if (!isValidMultiSportForecast(value)) return false;
  const row = value as MultiSportForecastLedgerRecord;
  if (row.status === "pending") return row.result === undefined && row.settledAt === undefined;
  if (row.status === "settled") {
    return (row.result === "home" || row.result === "away") &&
      typeof row.settledAt === "string" && Number.isFinite(Date.parse(row.settledAt));
  }
  return row.status === "void" && row.result === undefined &&
    typeof row.settledAt === "string" && Number.isFinite(Date.parse(row.settledAt));
}

/** Store only pre-event snapshots. Existing IDs are immutable and never overwritten. */
export function appendMultiSportForecast(
  records: MultiSportForecastLedgerRecord[],
  incoming: MultiSportForecastLedgerRecord
): MultiSportForecastLedgerRecord[] {
  if (!isValidLedgerRecord(incoming) || incoming.status !== "pending" || incoming.result !== undefined) return records;
  if (records.some(record => record.id === incoming.id)) return records;
  return [...records, incoming].slice(-10000);
}

/** Attach a result to an existing immutable snapshot; never alter its probabilities/features. */
export function settleMultiSportForecast(
  records: MultiSportForecastLedgerRecord[],
  id: string,
  result: "home" | "away" | "void",
  settledAt = new Date().toISOString()
): MultiSportForecastLedgerRecord[] {
  let modified = false;
  const next = records.map(record => {
    if (record.id !== id || record.status !== "pending") return record;
    if (!Number.isFinite(Date.parse(settledAt)) || Date.parse(settledAt) < Date.parse(record.kickoff)) return record;
    modified = true;
    if (result === "void") return { ...record, status: "void" as const, settledAt };
    return { ...record, result, status: "settled" as const, settledAt };
  });
  return modified ? next : records;
}

export function summarizeMultiSportLedger(
  records: MultiSportForecastLedgerRecord[]
): MultiSportLedgerSummary[] {
  const groups = new Map<string, MultiSportForecastLedgerRecord[]>();
  for (const record of records) {
    const group = groups.get(record.sport) ?? [];
    group.push(record);
    groups.set(record.sport, group);
  }
  return [...groups.entries()].map(([sport, group]) => {
    const settled = group.filter(record => record.status === "settled" && record.result);
    const metrics = calculateBinaryForecastMetrics(settled);
    return {
      sport,
      forecasts: group.length,
      settled: settled.length,
      pending: group.filter(record => record.status === "pending").length,
      brier: metrics.brier,
      logLoss: metrics.logLoss,
      accuracy: metrics.accuracy,
    };
  }).sort((a, b) => a.sport.localeCompare(b.sport));
}

export function loadMultiSportForecastLedger(storage: Storage): MultiSportForecastLedgerRecord[] {
  try {
    const parsed = JSON.parse(storage.getItem(MULTI_SPORT_FORECAST_LEDGER_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isValidLedgerRecord) : [];
  } catch {
    return [];
  }
}

export function saveMultiSportForecastLedger(
  storage: Storage,
  records: MultiSportForecastLedgerRecord[]
): boolean {
  const slice = records.slice(-10000);
  try {
    storage.setItem(MULTI_SPORT_FORECAST_LEDGER_KEY, JSON.stringify(slice));
    return true;
  } catch {
    try {
      storage.setItem(MULTI_SPORT_FORECAST_LEDGER_KEY, JSON.stringify(slice.slice(-1500)));
      return true;
    } catch {
      return false;
    }
  }
}

/** Dia em que a ESPN arruma o jogo: o da costa leste americana, por isso os da madrugada pertencem à véspera. */
export const espnDateOf = (kickoff: string): string => new Date(Date.parse(kickoff) - 5 * 3_600_000).toISOString().slice(0, 10);

export function findPendingMultiSportDates(
  records: MultiSportForecastLedgerRecord[],
  excludeDateKey?: string,
  nowMs = Date.now(),
  maxDates = 3
): string[] {
  const cutoffMs = nowMs - 3 * 3600_000;
  const dates = new Set<string>();
  for (const r of records) {
    if (r.status !== "pending") continue;
    const kickMs = Date.parse(r.kickoff);
    if (!Number.isFinite(kickMs) || kickMs > cutoffMs) continue;
    const d = espnDateOf(r.kickoff);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d !== excludeDateKey) {
      dates.add(d);
    }
  }
  return [...dates].sort((a, b) => b.localeCompare(a)).slice(0, maxDates);
}

export function settleMultiSportRecordsFromEvents(
  records: MultiSportForecastLedgerRecord[],
  events: MultiSportEvent[],
  settledAt = new Date().toISOString()
): { records: MultiSportForecastLedgerRecord[]; settledCount: number } {
  if (!records.length || !events.length) return { records, settledCount: 0 };
  const finishedByEventId = new Map<string, MultiSportEvent>();
  for (const ev of events) {
    if (ev.phase === "post" && ev.homeScore !== null && ev.awayScore !== null) {
      finishedByEventId.set(ev.id, ev);
    }
  }
  if (!finishedByEventId.size) return { records, settledCount: 0 };

  let next = records;
  let settledCount = 0;
  for (const rec of records) {
    if (rec.status !== "pending") continue;
    const ev = finishedByEventId.get(rec.eventId);
    if (!ev) continue;
    const h = Number(ev.homeScore);
    const a = Number(ev.awayScore);
    if (!Number.isFinite(h) || !Number.isFinite(a) || h === a) continue;
    const updated = settleMultiSportForecast(
      next,
      rec.id,
      h > a ? "home" : "away",
      settledAt
    );
    if (updated !== next) {
      next = updated;
      settledCount++;
    }
  }
  return { records: next, settledCount };
}

