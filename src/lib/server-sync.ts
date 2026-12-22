import { isAdmin } from "./role.ts";
import { BETCLIC_ODDS_KEY, loadAllBetclicOdds, mergeBetclicOdds } from "./betclic-odds.ts";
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
import {
  CLOSING_ODDS_KEY,
  ODDS_SNAPSHOT_KEY,
  computeClv,
  type OddsSnapshot,
} from "./closing-line.ts";
import {
  TIPSTER_DISCIPLINE_KEY,
  loadDiscipline,
  saveDiscipline,
  type DisciplineState,
} from "./tipster-rules.ts";
import {
  loadFamilyStats,
  mergeFamilyStats,
  saveFamilyStats,
  type FamilyStat,
} from "./agent-family-stats.ts";
import { safeStorageSetItem } from "./timeout-signal.ts";
import type { MatchView } from "./football.ts";
import type { ForecastRecord } from "../types.ts";
import {
  MULTI_SPORT_FORECAST_LEDGER_KEY,
  type MultiSportForecastLedgerRecord,
} from "./multi-sport-ledger.ts";
import {
  LIVE_FORECAST_LEDGER_KEY,
  type LiveForecastSnapshot,
} from "./live-ledger.ts";
import {
  AGENT_AUDIT_LEDGER_KEY,
  AGENT_AUDIT_LEDGER_MAX_RECORDS,
  AGENT_LEARNING_STATE_KEY,
  loadAgentAuditLedger,
  loadAgentLearningState,
  mergeImmutableAgentSnapshots,
  saveAgentAuditLedger,
  saveAgentLearningState,
  type AgentLearningState,
  type DailyAgentPredictionRecord,
} from "./agent-learning.ts";
import {
  CHALLENGE_1M_HISTORY_KEY,
  CHALLENGE_1M_KEY,
  loadChallengeHistory,
  loadChallengeState,
  saveChallengeHistory,
  saveChallengeState,
  type ChallengeEntry,
  type ChallengeState,
} from "./challenge-1m.ts";
import { SLIP_KEY, STAKE_KEY } from "./app-storage.ts";
import {
  CALIBRATION_KEY,
  HOLDOUT_META_KEY,
  loadCalibration,
  type LeagueMarketCalibration,
} from "./agent-evolution.ts";
import {
  HISTORICAL_RESULTS_KEY,
  COLLECTED_SOURCE,
  loadHistoricalResults,
  serializeHistoricalResults,
  type StoredHistoricalResult,
} from "./historical-ledger.ts";
import {
  SLOT_FAVORITES_UPDATED_AT_KEY,
  SLOT_RTP_OVERRIDES_UPDATED_AT_KEY,
  loadSlotFavorites,
  loadSlotRtpOverrides,
  loadSlotSessions,
  loadSlotSessionsDeletedAt,
  loadSlotSessionsResetAt,
  mergeSlotSessionDeletes,
  mergeSlotSessions,
  sanitizeSlotFavorites,
  sanitizeSlotRtpOverrides,
  saveSlotFavorites,
  saveSlotRtpOverrides,
  saveSlotSessions,
  saveSlotSessionsDeletedAt,
  saveSlotSessionsResetAt,
  type SlotSessionStats,
} from "./betclic-slots.ts";

let lastStateEtag: string | null = null;
const SYNC_CHANNEL_NAME = "marb0ro-bets-sync-v1";

export type SyncFailure = { reason: string; quota?: "transfer" | "compute" | "storage"; at: number };
let lastSyncFailure: SyncFailure | null = null;
/** Com a quota esgotada insistir não ajuda: volta a tentar só passado este tempo. */
const QUOTA_PAUSE_MS = 10 * 60_000;

export function resetServerSyncEtag(): void {
  lastStateEtag = null;
  lastSyncFailure = null;
  closingLinesCache = {};
  closingLinesSince = null;
}

export function getSyncFailure(): SyncFailure | null {
  return lastSyncFailure;
}

export function isSyncPaused(now = Date.now()): boolean {
  return lastSyncFailure?.reason === "db_quota_exceeded" && now - lastSyncFailure.at < QUOTA_PAUSE_MS;
}

async function recordSyncFailure(resp: Response): Promise<string | null> {
  const body = (await resp.clone().json().catch(() => null)) as Partial<SyncFailure> | null;
  const reason = typeof body?.reason === "string" ? body.reason : null;
  lastSyncFailure = { reason: reason ?? `http_${resp.status}`, at: Date.now(), ...(body?.quota ? { quota: body.quota } : {}) };
  return reason;
}

export function broadcastStateSync(): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.postMessage({ type: "synced", at: Date.now() });
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted WebViews.
  }
}

export function subscribeCrossTabSync(onRemoteSync: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.onmessage = (event) => {
      if (event?.data?.type === "synced") onRemoteSync();
    };
    return () => {
      try {
        channel.close();
      } catch {
        // Ignore close errors.
      }
    };
  } catch {
    return () => undefined;
  }
}

export const FORECAST_LEDGER_KEY = "marb0ro-bets:forecast-ledger:v1";
export const SLIP_UPDATED_AT_KEY = "marb0ro-bets:slip-updated-at:v1";
export const STAKE_UPDATED_AT_KEY = "marb0ro-bets:stake-updated-at:v1";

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
  liveForecastRecords?: LiveForecastSnapshot[];
  multiSportForecastRecords?: MultiSportForecastLedgerRecord[];
  agentAuditRecords?: DailyAgentPredictionRecord[];
  agentLearningState?: AgentLearningState | null;
  agentFamilyStats?: Record<string, FamilyStat>;
  tipsterDiscipline?: DisciplineState | null;
  leagueMarketCalibration?: LeagueMarketCalibration;
  familyHoldoutMeta?: { cutoff: string; families: number } | null;
  historicalResults?: StoredHistoricalResult[];
  oddsSnapshots?: OddsSnapshot[];
  closingOdds?: OddsSnapshot[];
  bankroll?: Record<string, unknown> | null;
  bankrollBets?: unknown[];
  challengeState?: ChallengeState | null;
  challengeHistory?: ChallengeEntry[];
  betclicOdds?: Record<string, unknown>;
  slotSessions?: Record<string, SlotSessionStats>;
  slotSessionsResetAt?: string | null;
  slotSessionsDeletedAt?: Record<string, string>;
  slotFavorites?: string[];
  slotFavoritesUpdatedAt?: string | null;
  slotRtpOverrides?: Record<string, number>;
  slotRtpOverridesUpdatedAt?: string | null;
  slip?: unknown[];
  slipUpdatedAt?: string | null;
  stake?: number | null;
  stakeUpdatedAt?: string | null;
  updatedAt?: string;
};

function mergeCalibrationMaps(
  local: LeagueMarketCalibration,
  remote: unknown
): LeagueMarketCalibration {
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return local;
  const merged: LeagueMarketCalibration = { ...local };
  for (const [key, rawVal] of Object.entries(remote as Record<string, unknown>)) {
    if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
    const val = rawVal as { bins?: unknown; updatedAt?: unknown };
    if (!Array.isArray(val.bins) || val.bins.length !== 10) continue;
    const totalN = (bins: Array<{ n?: number }>) =>
      bins.reduce((s, b) => s + (Number(b?.n) || 0), 0);
    const prev = merged[key];
    const inN = totalN(val.bins as Array<{ n?: number }>);
    const prevN = prev && Array.isArray(prev.bins) ? totalN(prev.bins) : -1;
    const inTime = Date.parse(String(val.updatedAt ?? ""));
    const prevTime = prev ? Date.parse(String(prev.updatedAt ?? "")) : NaN;
    if (
      !prev ||
      inN > prevN ||
      (inN === prevN && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime > prevTime))
    ) {
      merged[key] = {
        bins: (val.bins as Array<{ n?: number; sumP?: number; sumY?: number }>).map((b) => ({
          n: Math.max(0, Number(b?.n) || 0),
          sumP: Math.max(0, Number(b?.sumP) || 0),
          sumY: Math.max(0, Number(b?.sumY) || 0),
        })),
        updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : new Date().toISOString(),
      };
    }
  }
  return merged;
}

function safeStorageSetArray<T>(storage: Storage, key: string, items: T[]): boolean {
  if (safeStorageSetItem(storage, key, JSON.stringify(items))) return true;
  let size = items.length;
  while (size > 50) {
    size = Math.floor(size / 2);
    if (safeStorageSetItem(storage, key, JSON.stringify(items.slice(-size)))) return true;
  }
  return safeStorageSetItem(storage, key, JSON.stringify(items.slice(-Math.min(20, items.length))));
}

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

export async function hydrateFromServer(
  storage: Storage,
  opts?: { pushAfter?: boolean }
): Promise<{
  forecastRecords: ForecastRecord[];
  liveForecastRecords: LiveForecastSnapshot[];
  multiSportForecastRecords: MultiSportForecastLedgerRecord[];
  agentAuditRecords: DailyAgentPredictionRecord[];
  agentLearningState: AgentLearningState;
  synced: boolean;
}> {
  let localForecasts: ForecastRecord[] = [];
  let localLiveForecasts: LiveForecastSnapshot[] = [];
  let localMultiSportForecasts: MultiSportForecastLedgerRecord[] = [];
  const localAgentAudits = loadAgentAuditLedger(storage);
  const localLearningState = loadAgentLearningState(storage);
  try {
    const raw = storage.getItem(FORECAST_LEDGER_KEY);
    localForecasts = raw ? (JSON.parse(raw) as ForecastRecord[]) : [];
    if (!Array.isArray(localForecasts)) localForecasts = [];
  } catch {
    localForecasts = [];
  }
  try {
    const raw = storage.getItem(LIVE_FORECAST_LEDGER_KEY);
    localLiveForecasts = raw ? (JSON.parse(raw) as LiveForecastSnapshot[]) : [];
    if (!Array.isArray(localLiveForecasts)) localLiveForecasts = [];
  } catch {
    localLiveForecasts = [];
  }
  try {
    const raw = storage.getItem(MULTI_SPORT_FORECAST_LEDGER_KEY);
    localMultiSportForecasts = raw ? (JSON.parse(raw) as MultiSportForecastLedgerRecord[]) : [];
    if (!Array.isArray(localMultiSportForecasts)) localMultiSportForecasts = [];
  } catch {
    localMultiSportForecasts = [];
  }

  // O estado guardado no servidor é o do admin.
  if (!isAdmin()) {
    return {
      forecastRecords: localForecasts, liveForecastRecords: localLiveForecasts, multiSportForecastRecords: localMultiSportForecasts,
      agentAuditRecords: localAgentAudits, agentLearningState: localLearningState, synced: true,
    };
  }
  try {
    const headers: Record<string, string> = {};
    if (lastStateEtag) headers["If-None-Match"] = lastStateEtag;
    const resp = await fetch("/api/state", {
      cache: "no-store",
      credentials: "same-origin",
      headers,
    });
    if (resp.status === 304) {
      lastSyncFailure = null;
      return {
        forecastRecords: localForecasts,
        liveForecastRecords: localLiveForecasts,
        multiSportForecastRecords: localMultiSportForecasts,
        agentAuditRecords: localAgentAudits,
        agentLearningState: localLearningState,
        synced: true,
      };
    }
    if (!resp.ok) {
      await recordSyncFailure(resp);
      return {
        forecastRecords: localForecasts,
        liveForecastRecords: localLiveForecasts,
        multiSportForecastRecords: localMultiSportForecasts,
        agentAuditRecords: localAgentAudits,
        agentLearningState: localLearningState,
        synced: false,
      };
    }
    const nextEtag = resp.headers?.get?.("ETag");
    if (nextEtag) lastStateEtag = nextEtag;
    lastSyncFailure = null;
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
      const hasLocalBank = Boolean(storage.getItem(BANKROLL_KEY));
      const localBank = loadBankroll(storage);
      const remoteTime = Date.parse(String(remote.bankroll.updatedAt ?? ""));
      const localTime = Date.parse(localBank.updatedAt);
      const remoteAmt = Number(remote.bankroll.bankroll);
      if (
        Number.isFinite(remoteAmt) &&
        remoteAmt > 0 &&
        (!hasLocalBank || !Number.isFinite(localTime) || (Number.isFinite(remoteTime) && remoteTime > localTime))
      ) {
        saveBankroll(
          storage,
          {
            ...localBank,
            ...(remote.bankroll as Record<string, unknown>),
            bankroll: remoteAmt,
          },
          { preserveUpdatedAt: true }
        );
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
    safeStorageSetArray(storage, ODDS_SNAPSHOT_KEY, mergedSnaps);

    let localClosingOdds: OddsSnapshot[] = [];
    try {
      const rawClosing = storage.getItem(CLOSING_ODDS_KEY);
      localClosingOdds = rawClosing ? (JSON.parse(rawClosing) as OddsSnapshot[]) : [];
      if (!Array.isArray(localClosingOdds)) localClosingOdds = [];
    } catch {
      localClosingOdds = [];
    }
    const mergedClosingOdds = mergeArrayById(localClosingOdds, remote.closingOdds, "matchId").slice(-2000);
    safeStorageSetArray(storage, CLOSING_ODDS_KEY, mergedClosingOdds);

    const mergedForecasts = mergeArrayById(
      localForecasts as Array<ForecastRecord & Record<string, unknown>>,
      remote.forecastRecords,
      "id"
    ).slice(-2000) as ForecastRecord[];
    safeStorageSetArray(storage, FORECAST_LEDGER_KEY, mergedForecasts);

    const mergedLiveForecasts = mergeArrayById(
      localLiveForecasts as Array<LiveForecastSnapshot & Record<string, unknown>>,
      remote.liveForecastRecords,
      "id"
    ).slice(-3000) as LiveForecastSnapshot[];
    safeStorageSetArray(storage, LIVE_FORECAST_LEDGER_KEY, mergedLiveForecasts);

    const mergedMultiSportForecasts = mergeArrayById(
      localMultiSportForecasts as Array<MultiSportForecastLedgerRecord & Record<string, unknown>>,
      remote.multiSportForecastRecords,
      "id"
    ).slice(-10000) as MultiSportForecastLedgerRecord[];
    safeStorageSetArray(storage, MULTI_SPORT_FORECAST_LEDGER_KEY, mergedMultiSportForecasts);

    const mergedAgentAudits = mergeImmutableAgentSnapshots(
      localAgentAudits,
      remote.agentAuditRecords ?? [],
      AGENT_AUDIT_LEDGER_MAX_RECORDS
    );
    saveAgentAuditLedger(storage, mergedAgentAudits);

    let mergedLearningState = localLearningState;
    if (remote.agentLearningState && typeof remote.agentLearningState === "object") {
      const remoteTime = Date.parse(String(remote.agentLearningState.updatedAt ?? ""));
      const localTime = Date.parse(String(localLearningState.updatedAt ?? ""));
      if (!Number.isFinite(localTime) || (Number.isFinite(remoteTime) && remoteTime > localTime)) {
        mergedLearningState = remote.agentLearningState;
        saveAgentLearningState(storage, mergedLearningState);
      }
    }

    const mergedFamilyStats = mergeFamilyStats(loadFamilyStats(storage), remote.agentFamilyStats);
    if (Object.keys(mergedFamilyStats).length > 0) {
      saveFamilyStats(storage, mergedFamilyStats);
    }

    if (remote.tipsterDiscipline && typeof remote.tipsterDiscipline === "object") {
      const hasLocalDiscipline = Boolean(storage.getItem(TIPSTER_DISCIPLINE_KEY));
      const localDiscipline = loadDiscipline(storage);
      const remoteDiscTime = Date.parse(String(remote.tipsterDiscipline.updatedAt ?? ""));
      const localDiscTime = Date.parse(String(localDiscipline.updatedAt ?? ""));
      if (
        !hasLocalDiscipline ||
        !Number.isFinite(localDiscTime) ||
        (Number.isFinite(remoteDiscTime) && remoteDiscTime > localDiscTime)
      ) {
        saveDiscipline(storage, remote.tipsterDiscipline, { preserveUpdatedAt: true });
      }
    }

    const mergedCalibration = mergeCalibrationMaps(
      loadCalibration(storage),
      remote.leagueMarketCalibration
    );
    if (Object.keys(mergedCalibration).length > 0) {
      safeStorageSetItem(storage, CALIBRATION_KEY, JSON.stringify(mergedCalibration));
    }

    if (remote.familyHoldoutMeta && typeof remote.familyHoldoutMeta === "object") {
      let localCutoff = NaN;
      try {
        const rawMeta = JSON.parse(storage.getItem(HOLDOUT_META_KEY) ?? "null") as { cutoff?: string } | null;
        localCutoff = Date.parse(String(rawMeta?.cutoff ?? ""));
      } catch {
        localCutoff = NaN;
      }
      const remoteCutoff = Date.parse(String(remote.familyHoldoutMeta.cutoff ?? ""));
      if (Number.isFinite(remoteCutoff) && (!Number.isFinite(localCutoff) || remoteCutoff > localCutoff)) {
        safeStorageSetItem(storage, HOLDOUT_META_KEY, JSON.stringify(remote.familyHoldoutMeta));
      }
    }

    if (Array.isArray(remote.historicalResults) && remote.historicalResults.length > 0) {
      const localHistory = loadHistoricalResults(storage);
      const mergedHistory = mergeArrayById(
        localHistory as Array<StoredHistoricalResult & Record<string, unknown>>,
        remote.historicalResults,
        "id"
      ).slice(-5000) as StoredHistoricalResult[];
      safeStorageSetArray(storage, HISTORICAL_RESULTS_KEY, serializeHistoricalResults(mergedHistory).kept);
    }

    if (remote.betclicOdds) {
      storage.setItem(BETCLIC_ODDS_KEY, JSON.stringify(mergeBetclicOdds(loadAllBetclicOdds(storage), remote.betclicOdds)));
    }

    // Sync Challenge 1 -> 1 milhão state & history
    const localChallengeState = loadChallengeState(storage);
    if (remote.challengeState && typeof remote.challengeState === "object") {
      const hasLocalChallenge = Boolean(storage.getItem(CHALLENGE_1M_KEY));
      const remoteChTime = Date.parse(String(remote.challengeState.updatedAt ?? ""));
      const localChTime = Date.parse(String(localChallengeState.updatedAt ?? ""));
      if (!hasLocalChallenge || !Number.isFinite(localChTime) || (Number.isFinite(remoteChTime) && remoteChTime > localChTime)) {
        saveChallengeState(storage, remote.challengeState, { preserveUpdatedAt: true });
      }
    }
    const mergedChallengeHistory = mergeArrayById(
      loadChallengeHistory(storage) as Array<ChallengeEntry & Record<string, unknown>>,
      remote.challengeHistory,
      "id"
    ).slice(-500) as ChallengeEntry[];
    saveChallengeHistory(storage, mergedChallengeHistory);

    const localResetAt = loadSlotSessionsResetAt(storage);
    const remoteResetAt =
      typeof remote.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(remote.slotSessionsResetAt))
        ? remote.slotSessionsResetAt
        : null;
    const effectiveResetAt =
      remoteResetAt && (!localResetAt || Date.parse(remoteResetAt) > Date.parse(localResetAt))
        ? remoteResetAt
        : localResetAt;
    if (effectiveResetAt !== localResetAt) {
      saveSlotSessionsResetAt(storage, effectiveResetAt);
    }
    const mergedDeletedAt = mergeSlotSessionDeletes(
      loadSlotSessionsDeletedAt(storage),
      remote.slotSessionsDeletedAt
    );
    if (Object.keys(mergedDeletedAt).length > 0) {
      saveSlotSessionsDeletedAt(storage, mergedDeletedAt);
    }
    const mergedSlotSessions = mergeSlotSessions(
      loadSlotSessions(storage),
      remote.slotSessions,
      effectiveResetAt,
      mergedDeletedAt
    );
    saveSlotSessions(storage, mergedSlotSessions);

    const localSlotFavs = loadSlotFavorites(storage);
    if (Array.isArray(remote.slotFavorites)) {
      const sanitizedRemoteFavs = sanitizeSlotFavorites(remote.slotFavorites);
      const localFavTime = Date.parse(storage.getItem(SLOT_FAVORITES_UPDATED_AT_KEY) ?? "");
      const remoteFavTime = Date.parse(String(remote.slotFavoritesUpdatedAt ?? ""));
      const shouldAdoptRemoteFavs =
        (localSlotFavs.length === 0 && sanitizedRemoteFavs.length > 0 && !Number.isFinite(localFavTime)) ||
        (Number.isFinite(remoteFavTime) && (!Number.isFinite(localFavTime) || remoteFavTime > localFavTime));
      if (shouldAdoptRemoteFavs) {
        saveSlotFavorites(
          storage,
          sanitizedRemoteFavs,
          typeof remote.slotFavoritesUpdatedAt === "string" ? remote.slotFavoritesUpdatedAt : undefined
        );
      }
    }

    const localRtpOverrides = loadSlotRtpOverrides(storage);
    if (remote.slotRtpOverrides && typeof remote.slotRtpOverrides === "object" && !Array.isArray(remote.slotRtpOverrides)) {
      const sanitizedRemoteRtp = sanitizeSlotRtpOverrides(remote.slotRtpOverrides);
      const localRtpTime = Date.parse(storage.getItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY) ?? "");
      const remoteRtpTime = Date.parse(String(remote.slotRtpOverridesUpdatedAt ?? ""));
      const shouldAdoptRemoteRtp =
        (Object.keys(localRtpOverrides).length === 0 &&
          Object.keys(sanitizedRemoteRtp).length > 0 &&
          !Number.isFinite(localRtpTime)) ||
        (Number.isFinite(remoteRtpTime) && (!Number.isFinite(localRtpTime) || remoteRtpTime > localRtpTime));
      if (shouldAdoptRemoteRtp) {
        saveSlotRtpOverrides(
          storage,
          sanitizedRemoteRtp,
          typeof remote.slotRtpOverridesUpdatedAt === "string" ? remote.slotRtpOverridesUpdatedAt : undefined
        );
      }
    }

    // Sync Boletim slip & stake
    let localSlip: unknown[] = [];
    try {
      const rawSlip = storage.getItem(SLIP_KEY);
      localSlip = rawSlip ? (JSON.parse(rawSlip) as unknown[]) : [];
      if (!Array.isArray(localSlip)) localSlip = [];
    } catch {
      localSlip = [];
    }
    if (Array.isArray(remote.slip)) {
      const localSlipTime = Date.parse(storage.getItem(SLIP_UPDATED_AT_KEY) ?? "");
      const remoteSlipTime = Date.parse(String(remote.slipUpdatedAt ?? ""));
      const shouldAdoptRemoteSlip =
        (localSlip.length === 0 && remote.slip.length > 0 && !Number.isFinite(localSlipTime)) ||
        (Number.isFinite(remoteSlipTime) && (!Number.isFinite(localSlipTime) || remoteSlipTime > localSlipTime));
      if (shouldAdoptRemoteSlip) {
        safeStorageSetItem(storage, SLIP_KEY, JSON.stringify(remote.slip.slice(0, 40)));
        if (typeof remote.slipUpdatedAt === "string") {
          safeStorageSetItem(storage, SLIP_UPDATED_AT_KEY, remote.slipUpdatedAt);
        }
      }
    }
    if (typeof remote.stake === "number" && Number.isFinite(remote.stake) && remote.stake > 0) {
      const hasLocalStake = Boolean(storage.getItem(STAKE_KEY));
      const localStakeTime = Date.parse(storage.getItem(STAKE_UPDATED_AT_KEY) ?? "");
      const remoteStakeTime = Date.parse(String(remote.stakeUpdatedAt ?? ""));
      const shouldAdoptRemoteStake =
        !hasLocalStake ||
        (Number.isFinite(remoteStakeTime) &&
          (!Number.isFinite(localStakeTime) || remoteStakeTime > localStakeTime));
      if (shouldAdoptRemoteStake) {
        safeStorageSetItem(storage, STAKE_KEY, String(remote.stake));
        if (typeof remote.stakeUpdatedAt === "string") {
          safeStorageSetItem(storage, STAKE_UPDATED_AT_KEY, remote.stakeUpdatedAt);
        }
      }
    }

    // Persist the merged local + remote snapshot. This is essential on the first
    // login to a fresh Neon database, otherwise browser-only history would remain local.
    const shouldPush = opts?.pushAfter !== false;
    const synced = shouldPush ? await pushStateToServer(storage) : true;
    return {
      forecastRecords: mergedForecasts,
      liveForecastRecords: mergedLiveForecasts,
      multiSportForecastRecords: mergedMultiSportForecasts,
      agentAuditRecords: mergedAgentAudits,
      agentLearningState: mergedLearningState,
      synced,
    };
  } catch {
    return {
      forecastRecords: localForecasts,
      liveForecastRecords: localLiveForecasts,
      multiSportForecastRecords: localMultiSportForecasts,
      agentAuditRecords: localAgentAudits,
      agentLearningState: localLearningState,
      synced: false,
    };
  }
}

let pushChain: Promise<unknown> = Promise.resolve();

export async function pushStateToServer(storage: Storage): Promise<boolean> {
  if (!isAdmin()) return true;
  const run = pushChain.then(() => pushStateToServerNow(storage));
  pushChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function pushStateToServerNow(storage: Storage): Promise<boolean> {
  try {
    let forecastRecords: ForecastRecord[] = [];
    let liveForecastRecords: LiveForecastSnapshot[] = [];
    let multiSportForecastRecords: MultiSportForecastLedgerRecord[] = [];
    let oddsSnapshots: OddsSnapshot[] = [];
    let closingOdds: OddsSnapshot[] = [];
    try {
      forecastRecords = JSON.parse(storage.getItem(FORECAST_LEDGER_KEY) ?? "[]");
    } catch {
      forecastRecords = [];
    }
    try {
      liveForecastRecords = JSON.parse(storage.getItem(LIVE_FORECAST_LEDGER_KEY) ?? "[]");
    } catch {
      liveForecastRecords = [];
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
    try {
      closingOdds = JSON.parse(storage.getItem(CLOSING_ODDS_KEY) ?? "[]");
    } catch {
      closingOdds = [];
    }

    const agentAuditRecords = loadAgentAuditLedger(storage).slice(-AGENT_AUDIT_LEDGER_MAX_RECORDS);
    const agentLearningState = storage.getItem(AGENT_LEARNING_STATE_KEY)
      ? loadAgentLearningState(storage)
      : null;
    const agentFamilyStats = loadFamilyStats(storage);
    const tipsterDiscipline = storage.getItem(TIPSTER_DISCIPLINE_KEY)
      ? loadDiscipline(storage)
      : null;
    const leagueMarketCalibration = loadCalibration(storage);
    let familyHoldoutMeta: { cutoff: string; families: number } | null = null;
    try {
      const parsedMeta = JSON.parse(storage.getItem(HOLDOUT_META_KEY) ?? "null") as { cutoff?: string; families?: number } | null;
      if (parsedMeta && typeof parsedMeta.cutoff === "string") {
        familyHoldoutMeta = { cutoff: parsedMeta.cutoff, families: Number(parsedMeta.families) || 0 };
      }
    } catch {
      familyHoldoutMeta = null;
    }
    // O histórico da recolha é público e volta a descarregar-se: enviá-lo gastava a quota gratuita da base de dados.
    const historicalResults = loadHistoricalResults(storage).filter((row) => row.source !== COLLECTED_SOURCE).slice(-5000);
    const challengeState = storage.getItem(CHALLENGE_1M_KEY) ? loadChallengeState(storage) : null;
    const challengeHistory = loadChallengeHistory(storage).slice(-500);
    let slip: unknown[] = [];
    try {
      const parsedSlip = JSON.parse(storage.getItem(SLIP_KEY) ?? "[]");
      if (Array.isArray(parsedSlip)) slip = parsedSlip.slice(0, 40);
    } catch {
      slip = [];
    }
    const slipUpdatedAt = storage.getItem(SLIP_UPDATED_AT_KEY) ?? null;
    const rawStake = Number(storage.getItem(STAKE_KEY) ?? "");
    const stake = Number.isFinite(rawStake) && rawStake > 0 ? rawStake : null;
    const stakeUpdatedAt = storage.getItem(STAKE_UPDATED_AT_KEY) ?? null;

    const payload: Record<string, unknown> = {
      betLedger: loadBetLedger(storage),
      tipJournal: loadTipJournal(storage),
      bankroll: loadBankroll(storage),
      bankrollBets: loadBankrollBets(storage),
      forecastRecords: Array.isArray(forecastRecords) ? forecastRecords.slice(-2000) : [],
      liveForecastRecords: Array.isArray(liveForecastRecords) ? liveForecastRecords.slice(-3000) : [],
      multiSportForecastRecords: Array.isArray(multiSportForecastRecords)
        ? multiSportForecastRecords.slice(-10000)
        : [],
      agentAuditRecords,
      agentLearningState,
      agentFamilyStats,
      tipsterDiscipline,
      leagueMarketCalibration,
      familyHoldoutMeta,
      historicalResults,
      oddsSnapshots: Array.isArray(oddsSnapshots) ? oddsSnapshots.slice(-2000) : [],
      closingOdds: Array.isArray(closingOdds) ? closingOdds.slice(-2000) : [],
      challengeState,
      challengeHistory,
      betclicOdds: mergeBetclicOdds(loadAllBetclicOdds(storage), null),
      slotSessions: loadSlotSessions(storage),
      slotSessionsResetAt: loadSlotSessionsResetAt(storage),
      slotSessionsDeletedAt: loadSlotSessionsDeletedAt(storage),
      slotFavorites: loadSlotFavorites(storage),
      slotFavoritesUpdatedAt: storage.getItem(SLOT_FAVORITES_UPDATED_AT_KEY) ?? null,
      slotRtpOverrides: loadSlotRtpOverrides(storage),
      slotRtpOverridesUpdatedAt: storage.getItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY) ?? null,
      slip,
      slipUpdatedAt,
      stake,
      stakeUpdatedAt,
    };
    void AGENT_AUDIT_LEDGER_KEY;
    void CHALLENGE_1M_HISTORY_KEY;

    const shrinkable = [
      "historicalResults",
      "multiSportForecastRecords",
      "betLedger",
      "liveForecastRecords",
      "agentAuditRecords",
      "forecastRecords",
      "oddsSnapshots",
      "closingOdds",
      "bankrollBets",
      "tipJournal",
    ] as const;
    let body = JSON.stringify(payload);
    while (body.length > 3_500_000) {
      let cut = false;
      for (const key of shrinkable) {
        const list = payload[key];
        if (Array.isArray(list) && list.length > 20) {
          payload[key] = list.slice(Math.ceil(list.length / 2));
          cut = true;
        }
      }
      if (!cut) break;
      body = JSON.stringify(payload);
    }

    const nonRetryableDbReasons = new Set([
      "db_not_configured",
      "db_invalid_url",
      "db_auth_failed",
      "db_permission_denied",
      "db_read_only",
      "db_quota_exceeded",
    ]);
    const retryableStatus = (status: number) =>
      status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const resp = await fetch("/api/state", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (resp.ok) {
          const nextEtag = resp.headers?.get?.("ETag");
          const previousEtag = resp.headers?.get?.("X-Previous-ETag");
          // Se outro dispositivo gravou entretanto, mantém o ETag antigo para ir buscar essas alterações.
          if (nextEtag && (!previousEtag || previousEtag === lastStateEtag)) lastStateEtag = nextEtag;
          lastSyncFailure = null;
          if (!previousEtag || previousEtag !== nextEtag) broadcastStateSync();
          return true;
        }
        if (resp.status === 503) {
          const reason = await recordSyncFailure(resp);
          if (reason && nonRetryableDbReasons.has(reason)) return false;
        }
        if (!retryableStatus(resp.status) || attempt === 3) return false;
      } catch {
        if (attempt === 3) return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
    return false;
  } catch {
    return false;
  }
}

export async function trackBoardClosingLines(matches: MatchView[]): Promise<void> {
  if (!isAdmin()) return;
  const now = Date.now();
  const candidates = matches
    .filter((m) =>
      (m.phase === "pre" && Boolean(m.odds)) ||
      ((m.phase === "in" || m.phase === "post") && Number.isFinite(Date.parse(m.kickoff)) && Date.parse(m.kickoff) <= now)
    )
    .slice(0, 60)
    .map((m) => ({
      matchId: m.id,
      leagueId: m.leagueId,
      match: `${m.home} vs ${m.away}`,
      kickoff: m.kickoff,
      phase: m.phase,
      odds: m.phase === "pre" ? m.odds : null,
    }));
  if (!candidates.length) return;
  try {
    await fetch("/api/closing-lines/track", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matches: candidates }),
    });
  } catch {
    // non-fatal
  }
}

let closingLinesCache: Record<string, ClosingLineItem> = {};
let closingLinesSince: string | null = null;
let inFlightClosingLinesFetch: Promise<Record<string, ClosingLineItem>> | null = null;

export async function fetchClosingLinesMap(): Promise<Record<string, ClosingLineItem>> {
  if (!isAdmin()) return {};
  if (inFlightClosingLinesFetch) return inFlightClosingLinesFetch;
  inFlightClosingLinesFetch = (async () => {
    try {
      // Depois da primeira leitura pede só as linhas alteradas, com dois minutos de sobreposição.
      const url = closingLinesSince
        ? `/api/closing-lines?since=${encodeURIComponent(closingLinesSince)}`
        : "/api/closing-lines";
      const resp = await fetch(url, { cache: "no-store", credentials: "same-origin" });
      if (!resp.ok) return closingLinesCache;
      const data = (await resp.json()) as { items?: ClosingLineItem[]; updatedAt?: string };
      const map: Record<string, ClosingLineItem> = { ...closingLinesCache };
      for (const item of data.items ?? []) {
        if (item && typeof item.matchId === "string") map[item.matchId] = item;
      }
      closingLinesCache = map;
      const serverTime = Date.parse(data.updatedAt ?? "");
      if (Number.isFinite(serverTime)) closingLinesSince = new Date(serverTime - 120_000).toISOString();
      return map;
    } catch {
      return closingLinesCache;
    } finally {
      inFlightClosingLinesFetch = null;
    }
  })();
  return inFlightClosingLinesFetch;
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
