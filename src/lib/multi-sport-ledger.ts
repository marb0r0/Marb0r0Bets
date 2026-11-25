import type { MultiSportEvent } from "./multi-sport.ts";
import {
  calculateBinaryForecastMetrics,
  isValidMultiSportForecast,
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
}): MultiSportForecastLedgerRecord | null {
  const forecastAt = args.forecastAt ?? new Date().toISOString();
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
  return records.map(record => {
    if (record.id !== id || record.status !== "pending") return record;
    if (!Number.isFinite(Date.parse(settledAt)) || Date.parse(settledAt) < Date.parse(record.kickoff)) return record;
    if (result === "void") return { ...record, status: "void", settledAt };
    return { ...record, result, status: "settled", settledAt };
  });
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
): void {
  const slice = records.slice(-10000);
  try {
    storage.setItem(MULTI_SPORT_FORECAST_LEDGER_KEY, JSON.stringify(slice));
  } catch {
    try {
      storage.setItem(MULTI_SPORT_FORECAST_LEDGER_KEY, JSON.stringify(slice.slice(-1500)));
    } catch {
      // storage quota unavailable
    }
  }
}
