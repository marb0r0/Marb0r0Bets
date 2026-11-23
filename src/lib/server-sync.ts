import { BET_LEDGER_KEY, loadBetLedger, saveBetLedger } from "./bet-ledger.ts";
import { TIP_JOURNAL_KEY, loadTipJournal, saveTipJournal } from "./tip-journal.ts";
import {
  BANKROLL_BETS_KEY,
  BANKROLL_KEY,
  loadBankroll,
  loadBankrollBets,
  saveBankroll,
  saveBankrollBets,
} from "./bankroll.ts";
import { ODDS_SNAPSHOT_KEY, computeClv, type OddsSnapshot } from "./closing-line.ts";
import type { MatchView } from "./football.ts";
import type { ForecastRecord } from "../types.ts";
import {
  MULTI_SPORT_FORECAST_LEDGER_KEY,
  type MultiSportForecastLedgerRecord,
} from "./multi-sport-ledger.ts";

export const FORECAST_LEDGER_KEY = "marb0ro-bets:forecast-ledger:v1";

export type ClosingLineItem = {
  matchId: string;
  leagueId: string;
  match: string;
  kickoff: string;
  openOdds: { home: number; draw: number; away: number } | null;
  latestOdds: { home: number; draw: number; away: number } | null;
  closingOdds: { home: number; draw: number; away: number } | null;
  lockedAt: string | null;
  updatedAt: string;
};

type ServerWorkspaceState = {
  betLedger?: unknown[];
  tipJournal?: unknown[];
  forecastRecords?: ForecastRecord[];
  multiSportForecastRecords?: MultiSportForecastLedgerRecord[];
  oddsSnapshots?: OddsSnapshot[];
  bankroll?: Record<string, unknown> | null;
  bankrollBets?: unknown[];
  updatedAt?: string;
};

function mergeArrayById<T extends Record<string, unknown>>(
  localItems: T[],
  serverItems: unknown,
  key = "id"
): T[] {
  if (!Array.isArray(serverItems)) return localItems;
  const map = new Map<string, T>();
  for (const item of serverItems) {
    if (!item || typeof item !== "object") continue;
    const rec = item as T;
    const id = rec[key];
    if (typeof id === "string" && id) map.set(id, rec);
  }
  for (const item of localItems) {
    const id = item[key];
    if (typeof id === "string" && id) {
      const prev = map.get(id);
      if (!prev) {
        map.set(id, item);
      } else {
        const localSettled =
          (item.status && item.status !== "pending" && item.status !== "open") ||
          (item.outcome && item.outcome !== "pending") ||
          Boolean(item.result);
        const prevSettled =
          (prev.status && prev.status !== "pending" && prev.status !== "open") ||
          (prev.outcome && prev.outcome !== "pending") ||
          Boolean(prev.result);
        map.set(id, localSettled || !prevSettled ? { ...prev, ...item } : { ...item, ...prev });
      }
    }
  }
  return Array.from(map.values());
}

export async function hydrateFromServer(storage: Storage): Promise<{
  forecastRecords: ForecastRecord[];
  multiSportForecastRecords: MultiSportForecastLedgerRecord[];
  synced: boolean;
}> {
  let localForecasts: ForecastRecord[] = [];
  let localMultiSportForecasts: MultiSportForecastLedgerRecord[] = [];
  try {
    const raw = storage.getItem(FORECAST_LEDGER_KEY);
    localForecasts = raw ? (JSON.parse(raw) as ForecastRecord[]) : [];
    if (!Array.isArray(localForecasts)) localForecasts = [];
  } catch {
    localForecasts = [];
  }
  try {
    const raw = storage.getItem(MULTI_SPORT_FORECAST_LEDGER_KEY);
    localMultiSportForecasts = raw ? (JSON.parse(raw) as MultiSportForecastLedgerRecord[]) : [];
    if (!Array.isArray(localMultiSportForecasts)) localMultiSportForecasts = [];
  } catch {
    localMultiSportForecasts = [];
  }

  try {
    const resp = await fetch("/api/state", { cache: "no-store" });
    if (!resp.ok) return { forecastRecords: localForecasts, multiSportForecastRecords: localMultiSportForecasts, synced: false };
    const remote = (await resp.json()) as ServerWorkspaceState;

    const mergedBets = mergeArrayById(loadBetLedger(storage), remote.betLedger, "id");
    saveBetLedger(storage, mergedBets);

    const mergedJournal = mergeArrayById(loadTipJournal(storage), remote.tipJournal, "id");
    saveTipJournal(storage, mergedJournal);

    const mergedBankrollBets = mergeArrayById(
      loadBankrollBets(storage),
      remote.bankrollBets,
      "id"
    );
    saveBankrollBets(storage, mergedBankrollBets);

    if (remote.bankroll && typeof remote.bankroll === "object") {
      const localBank = loadBankroll(storage);
      const remoteTime = Date.parse(String(remote.bankroll.updatedAt ?? ""));
      const localTime = Date.parse(localBank.updatedAt);
      const remoteAmt = Number(remote.bankroll.bankroll);
      if (
        Number.isFinite(remoteAmt) &&
        remoteAmt > 0 &&
        (!Number.isFinite(localTime) || (Number.isFinite(remoteTime) && remoteTime > localTime))
      ) {
        saveBankroll(storage, {
          ...localBank,
          ...(remote.bankroll as Record<string, unknown>),
          bankroll: remoteAmt,
        });
      }
    }

    let localSnaps: OddsSnapshot[] = [];
    try {
      const rawSnaps = storage.getItem(ODDS_SNAPSHOT_KEY);
      localSnaps = rawSnaps ? (JSON.parse(rawSnaps) as OddsSnapshot[]) : [];
    } catch {
      localSnaps = [];
    }
    const mergedSnaps = mergeArrayById(localSnaps, remote.oddsSnapshots, "matchId").slice(-2000);
    storage.setItem(ODDS_SNAPSHOT_KEY, JSON.stringify(mergedSnaps));

    const mergedForecasts = mergeArrayById(
      localForecasts as Array<ForecastRecord & Record<string, unknown>>,
      remote.forecastRecords,
      "id"
    ).slice(-2000) as ForecastRecord[];
    storage.setItem(FORECAST_LEDGER_KEY, JSON.stringify(mergedForecasts));

    const mergedMultiSportForecasts = mergeArrayById(
      localMultiSportForecasts as Array<MultiSportForecastLedgerRecord & Record<string, unknown>>,
      remote.multiSportForecastRecords,
      "id"
    ).slice(-10000) as MultiSportForecastLedgerRecord[];
    storage.setItem(MULTI_SPORT_FORECAST_LEDGER_KEY, JSON.stringify(mergedMultiSportForecasts));

    return { forecastRecords: mergedForecasts, multiSportForecastRecords: mergedMultiSportForecasts, synced: true };
  } catch {
    return { forecastRecords: localForecasts, multiSportForecastRecords: localMultiSportForecasts, synced: false };
  }
}

export async function pushStateToServer(storage: Storage): Promise<boolean> {
  try {
    let forecastRecords: ForecastRecord[] = [];
    let multiSportForecastRecords: MultiSportForecastLedgerRecord[] = [];
    let oddsSnapshots: OddsSnapshot[] = [];
    try {
      forecastRecords = JSON.parse(storage.getItem(FORECAST_LEDGER_KEY) ?? "[]");
    } catch {
      forecastRecords = [];
    }
    try {
      multiSportForecastRecords = JSON.parse(storage.getItem(MULTI_SPORT_FORECAST_LEDGER_KEY) ?? "[]");
    } catch {
      multiSportForecastRecords = [];
    }
    try {
      oddsSnapshots = JSON.parse(storage.getItem(ODDS_SNAPSHOT_KEY) ?? "[]");
    } catch {
      oddsSnapshots = [];
    }

    const payload = {
      betLedger: loadBetLedger(storage),
      tipJournal: loadTipJournal(storage),
      bankroll: loadBankroll(storage),
      bankrollBets: loadBankrollBets(storage),
      forecastRecords: Array.isArray(forecastRecords) ? forecastRecords.slice(-2000) : [],
      multiSportForecastRecords: Array.isArray(multiSportForecastRecords) ? multiSportForecastRecords.slice(-10000) : [],
      oddsSnapshots: Array.isArray(oddsSnapshots) ? oddsSnapshots.slice(-2000) : [],
    };

    const resp = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function trackBoardClosingLines(matches: MatchView[]): Promise<void> {
  const candidates = matches
    .filter((m) => m.phase === "pre" && m.odds)
    .slice(0, 60)
    .map((m) => ({
      matchId: m.id,
      leagueId: m.leagueId,
      match: `${m.home} vs ${m.away}`,
      kickoff: m.kickoff,
      odds: m.odds,
    }));
  if (!candidates.length) return;
  try {
    await fetch("/api/closing-lines/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matches: candidates }),
    });
  } catch {
    // non-fatal
  }
}

export async function fetchClosingLinesMap(): Promise<Record<string, ClosingLineItem>> {
  try {
    const resp = await fetch("/api/closing-lines", { cache: "no-store" });
    if (!resp.ok) return {};
    const data = (await resp.json()) as { items?: ClosingLineItem[] };
    const map: Record<string, ClosingLineItem> = {};
    for (const item of data.items ?? []) {
      if (item && typeof item.matchId === "string") map[item.matchId] = item;
    }
    return map;
  } catch {
    return {};
  }
}

export function applyClosingLinesToLedgers(
  storage: Storage,
  closingMap: Record<string, ClosingLineItem>
): number {
  let updated = 0;
  const pickOdd = (
    odds: { home: number; draw: number; away: number } | null | undefined,
    marketOrSelection: string
  ): number | null => {
    if (!odds) return null;
    const m = marketOrSelection.trim();
    const lower = m.toLowerCase();
    if (m === "1" || m.startsWith("1 ") || lower === "home" || lower === "casa") return odds.home;
    if (m === "X" || m === "x" || m.startsWith("X ") || m.startsWith("x ") || lower === "draw" || lower === "empate") return odds.draw;
    if (m === "2" || m.startsWith("2 ") || lower === "away" || lower === "fora") return odds.away;
    return null;
  };

  const journal = loadTipJournal(storage);
  let journalChanged = false;
  const nextJournal = journal.map((tip) => {
    if (tip.closingOdds && tip.closingOdds > 1) return tip;
    const item = closingMap[tip.matchId];
    const closeOdd = pickOdd(item?.closingOdds, tip.market);
    if (!closeOdd || closeOdd <= 1) return tip;
    const clv = computeClv(tip.odds, closeOdd);
    if (clv === null) return tip;
    journalChanged = true;
    updated++;
    return { ...tip, closingOdds: closeOdd, clv };
  });
  if (journalChanged) saveTipJournal(storage, nextJournal);

  const bets = loadBetLedger(storage);
  let betsChanged = false;
  const nextBets = bets.map((bet) => {
    if (bet.closingOdds && bet.closingOdds > 1) return bet;
    const item = closingMap[bet.matchId];
    const closeOdd = pickOdd(item?.closingOdds, bet.market) ?? pickOdd(item?.closingOdds, bet.selection);
    if (!closeOdd || closeOdd <= 1) return bet;
    const clv = computeClv(bet.odds, closeOdd);
    if (clv === null) return bet;
    betsChanged = true;
    updated++;
    return { ...bet, closingOdds: closeOdd, clv };
  });
  if (betsChanged) saveBetLedger(storage, nextBets);

  // Also ensure storage keys exist in sync listener
  void BET_LEDGER_KEY;
  void TIP_JOURNAL_KEY;
  void BANKROLL_KEY;
  void BANKROLL_BETS_KEY;

  return updated;
}
