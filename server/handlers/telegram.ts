import crypto from "node:crypto";
import { matchApiFootballOdds, parseApiFootballOdds, type ApiFootballOddsRecord } from "../api-football.ts";
import {
  lisbonDateKey,
  lisbonDateOffsetKey,
  lisbonHourMinute,
  lisbonShortDateLabel,
  safeEqualSecret,
} from "./telegram/helpers.ts";
import fs from "node:fs";
import path from "node:path";
import { buildDecisionScan } from "../../src/lib/decision-engine.ts";
import { TIPSTER_STANDARD } from "../../src/lib/tipster-engine.ts";
import { MODEL_EVIDENCE, UNVALIDATED_MODEL_NOTE } from "../../src/lib/model-evidence.ts";
import {
  calculateLiveForecast,
  collectCompletedMatchesForLedger,
  computeMarketConsensus,
  fetchFootballBoardByDateDirect,
  getLeaguePrior,
  scoreMatrix,
  topExactScores,
  type LiveForecast,
  type MatchDetail,
  type MatchView,
} from "../../src/lib/football.ts";
import { shinFairProbabilities } from "../../src/lib/evolution-agents.ts";
import { fetchSoccerSummaryRaw } from "../../src/lib/espn-cache.ts";
import type { HistoricalMatchResult } from "../../src/lib/team-strength.ts";
import { ensureClosingLinesTable, ensureTelegramStoreTable, ensureWorkspaceTable, getSql } from "../db.ts";
import { evaluateQuant50Suite, type QuantFamily } from "../../src/lib/quant-innovations.ts";
import { evaluateFootballEvolutionModel } from "../../src/lib/football-evolution.ts";
import {
  appendAuditRecord,
  createPredictionAuditRecord,
  settleAuditArchiveByPickId,
  summarizePredictionAuditArchive,
  type PredictionAuditRecord,
} from "../../src/lib/prediction-audit.ts";
import {
  ALL_AGENT_FAMILIES,
  createEmptyProAgentsState,
  extractFamilyProbabilitiesFromQuant50,
  normalizeProAgentsState,
  recordAgentErrorPostMortem,
  selectHighAccuracyLine,
  shouldAbstainFromPick,
  updateProAgentsHedge,
  type ProAgentsMetaState,
} from "../../src/lib/pro-agents.ts";
import { runQuantMatrix1024Audit } from "../../src/lib/quant-matrix-1000.ts";
import {
  computeAutonomousStudySnapshot,
  createEmptyStudySnapshot,
  formatAutonomousStudyReport,
  sanitizeHistoricalLedger,
  type AutonomousStudySnapshot,
} from "../autonomous-study.ts";
import {
  canSendToChat,
  computeAlertDedupeKey,
  createEmptyLearningState,
  escapeTelegramMarkdownV2,
  evaluateLiveOddsMovement,
  evaluateTrackedPickOutcome,
  filterAlertCandidates,
  formatAudit1024Report,
  formatDailySummaryAlert,
  formatFullDailySlateMessages,
  formatGroupWelcomeCard,
  formatLearningSummary,
  formatLiveEdgeAlert,
  formatLiveReadingAlert,
  formatPickResultAlert,
  formatPreLiveReadingCard,
  formatSinglePickCard,
  getCalibratedProbabilityBias,
  getLearnedMinEdgeBoost,
  getLearningScoreAdjustment,
  hasActiveTrackedPickForMatch,
  isValidPublicHttpUrl,
  normalizeLearningState,
  parseBotCommand,
  recordChatSend,
  recordLearningOutcome,
  type TelegramAlertCandidate,
  type TelegramFormResult,
  type TelegramH2HMatch,
  type TelegramLearningState,
  type TelegramLiveEventInput,
  type TelegramLiveReading,
  type TelegramLiveStatRow,
  type TelegramMatchProbs,
  type TelegramPreLiveReading,
  type TelegramRichContext,
  type TelegramSubscriberPrefs,
  type TelegramTeamSnapshot,
  type TelegramTrackedPick,
} from "../../src/lib/telegram-alerts.ts";
import { hasValidSession, isAuthConfigured, requireSameOrigin } from "../auth.ts";
import {
  checkRateLimit,
  getClientAddress,
  parseJsonBody,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

type TelegramStore = {
  sentKeys: Record<string, number>;
  liveSnapshots: Record<
    string,
    {
      score: string;
      homeScore?: number;
      awayScore?: number;
      phase?: "pre" | "in" | "post";
      redCards?: { home: number; away: number } | null;
      odds: { home: number; draw: number; away: number } | null;
      updatedAt: number;
    }
  >;
  trackedPicks: TelegramTrackedPick[];
  predictionAudit: PredictionAuditRecord[];
  learning: TelegramLearningState;
  proAgents: ProAgentsMetaState;
  lastDailySlateDate: string | null;
  lastDailySummaryDate: string | null;
  studyState: AutonomousStudySnapshot;
  historyBackfillOffset: number;
  lastHistoryBackfillAt: string | null;
  lastNoPickReportAt: string | null;
  lastNoPickReportVersion: number | null;
  apiFootball: {
    quotaDate: string;
    requestCount: number;
    remaining: number | null;
    preFetchedAt: string | null;
    liveFetchedAt: string | null;
    preOdds: ApiFootballOddsRecord[];
    liveOdds: ApiFootballOddsRecord[];
    lastError: string | null;
    lastRequest: { endpoint: string; httpStatus: number | null; results: number | null; responseCount: number; responseKeys: string[]; parsedCount: number | null } | null;
  };
  lastScan: {
    at: string;
    matchesScanned: number;
    preMatchCount: number;
    historicalResults: number;
    rawCandidates: number;
    qualityEligible: number;
    missingOdds: number;
    invalidOdds: number;
    blockedReason: string | null;
    result: string;
  } | null;
  subscribers: Record<string, TelegramSubscriberPrefs>;
  rateLimits: Record<string, number[]>;
  stats: {
    sentCount: number;
    failedCount: number;
    lastDigestAt: string | null;
    lastLiveAt: string | null;
    lastError: string | null;
  };
};

const STORE_FILENAME = "telegram-alerts.json";
const DEFAULT_DATA_DIR = path.resolve(process.cwd(), ".data");
const IS_SERVERLESS_VERCEL =
  process.env.VERCEL === "1" || process.env.VERCEL === "true";
const DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LIVE_SCAN_CACHE_TTL_MS = 180_000;
const CHAT_ID_REGEX = /^-?\d{4,20}$/;

const TELEGRAM_MIN_EDGE = 0.025;
const TELEGRAM_MIN_EV = 0.015;
const TELEGRAM_MIN_HISTORY = 15;
const TELEGRAM_MIN_ODDS = 1.35;
const TELEGRAM_MAX_ODDS = 3.5;
const BACKFILL_BOOTSTRAP_TARGET = 1500;
const BACKFILL_BOOTSTRAP_COOLDOWN_MS = 3 * 60 * 1000;
const BACKFILL_MATURE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const BACKFILL_BOOTSTRAP_DAYS_PER_RUN = 1;

/** Ligas prioritárias para reduzir carga na ESPN (evita HTTP 403/429 em serverless). */
const PRIORITY_LEAGUE_IDS = [
  "por.1", "por.2", "por.taca.portugal",
  "eng.1", "eng.2", "eng.3", "eng.fa",
  "esp.1", "esp.2", "esp.copa_del_rey",
  "ita.1", "ita.2", "ita.coppa_italia",
  "ger.1", "ger.2",
  "fra.1", "fra.2",
  "ned.1", "bel.1", "sco.1", "tur.1", "gre.1",
  "uefa.champions", "uefa.europa", "uefa.europa.conf",
  "bra.1", "arg.1", "usa.1", "aus.1", "sau.1",
];

const DAILY_SLATE_BATCH_SIZE = 8;
const LIVE_CARDS_BATCH_SIZE = 8;
const AUTO_CHAT_MAX_PER_HOUR = 60;

type PersistenceMode = "postgres" | "file" | "memory";

function getPersistenceMode(): PersistenceMode {
  if (process.env.DATABASE_URL?.trim()) return "postgres";
  return IS_SERVERLESS_VERCEL ? "memory" : "file";
}

function createEmptyStore(): TelegramStore {
  return {
    sentKeys: {},
    liveSnapshots: {},
    trackedPicks: [],
    predictionAudit: [],
    learning: createEmptyLearningState(),
    proAgents: createEmptyProAgentsState(),
    lastDailySlateDate: null,
    lastDailySummaryDate: null,
    studyState: createEmptyStudySnapshot(),
    historyBackfillOffset: 0,
    lastHistoryBackfillAt: null,
    lastNoPickReportAt: null,
    lastNoPickReportVersion: null,
    apiFootball: {
      quotaDate: new Date().toISOString().slice(0, 10),
      requestCount: 0,
      remaining: null,
      preFetchedAt: null,
      liveFetchedAt: null,
      preOdds: [],
      liveOdds: [],
      lastError: null,
      lastRequest: null,
    },
    lastScan: null,
    subscribers: {},
    rateLimits: {},
    stats: {
      sentCount: 0,
      failedCount: 0,
      lastDigestAt: null,
      lastLiveAt: null,
      lastError: null,
    },
  };
}

let memoryStore: TelegramStore = createEmptyStore();
let hydrated = false;

function normalizeStore(raw: Partial<TelegramStore> | null | undefined): TelegramStore {
  return {
    sentKeys: raw?.sentKeys && typeof raw.sentKeys === "object" ? raw.sentKeys : {},
    liveSnapshots: raw?.liveSnapshots && typeof raw.liveSnapshots === "object" ? raw.liveSnapshots : {},
    trackedPicks: Array.isArray(raw?.trackedPicks) ? raw.trackedPicks.slice(-250) : [],
    predictionAudit: Array.isArray(raw?.predictionAudit) ? raw.predictionAudit.slice(-600) : [],
    learning: normalizeLearningState(raw?.learning),
    proAgents: normalizeProAgentsState(raw?.proAgents),
    lastDailySlateDate: typeof raw?.lastDailySlateDate === "string" ? raw.lastDailySlateDate : null,
    lastDailySummaryDate: typeof raw?.lastDailySummaryDate === "string" ? raw.lastDailySummaryDate : null,
    studyState:
      raw?.studyState && typeof raw.studyState === "object"
        ? { ...createEmptyStudySnapshot(), ...raw.studyState }
        : createEmptyStudySnapshot(),
    historyBackfillOffset: Number.isInteger(raw?.historyBackfillOffset) ? Math.max(0, Number(raw?.historyBackfillOffset)) : 0,
    lastHistoryBackfillAt: typeof raw?.lastHistoryBackfillAt === "string" ? raw.lastHistoryBackfillAt : null,
    lastNoPickReportAt: typeof raw?.lastNoPickReportAt === "string" ? raw.lastNoPickReportAt : null,
    lastNoPickReportVersion: Number.isInteger(raw?.lastNoPickReportVersion) ? Number(raw?.lastNoPickReportVersion) : null,
    apiFootball: {
      quotaDate: typeof raw?.apiFootball?.quotaDate === "string" ? raw.apiFootball.quotaDate : new Date().toISOString().slice(0, 10),
      requestCount: Number.isFinite(raw?.apiFootball?.requestCount) ? Math.max(0, Number(raw?.apiFootball?.requestCount)) : 0,
      remaining: Number.isFinite(raw?.apiFootball?.remaining) ? Number(raw?.apiFootball?.remaining) : null,
      preFetchedAt: typeof raw?.apiFootball?.preFetchedAt === "string" ? raw.apiFootball.preFetchedAt : null,
      liveFetchedAt: typeof raw?.apiFootball?.liveFetchedAt === "string" ? raw.apiFootball.liveFetchedAt : null,
      preOdds: Array.isArray(raw?.apiFootball?.preOdds) ? raw.apiFootball.preOdds : [],
      liveOdds: Array.isArray(raw?.apiFootball?.liveOdds) ? raw.apiFootball.liveOdds : [],
      lastError: typeof raw?.apiFootball?.lastError === "string" ? raw.apiFootball.lastError : null,
      lastRequest: raw?.apiFootball?.lastRequest && typeof raw.apiFootball.lastRequest === "object" ? raw.apiFootball.lastRequest : null,
    },
    lastScan: raw?.lastScan && typeof raw.lastScan === "object" ? raw.lastScan : null,
    subscribers: raw?.subscribers && typeof raw.subscribers === "object" ? raw.subscribers : {},
    rateLimits: raw?.rateLimits && typeof raw.rateLimits === "object" ? raw.rateLimits : {},
    stats: {
      sentCount: Number(raw?.stats?.sentCount ?? 0),
      failedCount: Number(raw?.stats?.failedCount ?? 0),
      lastDigestAt: typeof raw?.stats?.lastDigestAt === "string" ? raw.stats.lastDigestAt : null,
      lastLiveAt: typeof raw?.stats?.lastLiveAt === "string" ? raw.stats.lastLiveAt : null,
      lastError: typeof raw?.stats?.lastError === "string" ? raw.stats.lastError : null,
    },
  };
}

function pruneStore(store: TelegramStore): void {
  const cutoff = Date.now() - DEDUPE_TTL_MS;
  for (const [k, ts] of Object.entries(store.sentKeys)) {
    if (!Number.isFinite(ts) || ts < cutoff) delete store.sentKeys[k];
  }
  const hourCutoff = Date.now() - 60 * 60 * 1000;
  for (const [chatId, list] of Object.entries(store.rateLimits)) {
    const filtered = list.filter((ts) => Number.isFinite(ts) && ts > hourCutoff);
    if (filtered.length > 0) store.rateLimits[chatId] = filtered;
    else delete store.rateLimits[chatId];
  }
  store.trackedPicks = (store.trackedPicks ?? [])
    .filter((p) => {
      const ts = Date.parse(p.placedAt);
      return Number.isFinite(ts) && ts >= cutoff;
    })
    .slice(-200);
}

function getStorePath(): string {
  return path.join(DEFAULT_DATA_DIR, STORE_FILENAME);
}

function hydrateStore(): TelegramStore {
  if (hydrated) return memoryStore;
  hydrated = true;
  if (IS_SERVERLESS_VERCEL) return memoryStore;
  try {
    const file = getStorePath();
    if (!fs.existsSync(file)) return memoryStore;
    const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as Partial<TelegramStore>;
    memoryStore = normalizeStore(raw);
  } catch {
    memoryStore = createEmptyStore();
  }
  return memoryStore;
}

/** Última versão lida ou gravada na base de dados, para não a voltar a descarregar sem alterações. */
let storeSnapshot: { json: string; updatedAt: string } | null = null;

async function hydrateStoreAsync(): Promise<TelegramStore> {
  if (process.env.DATABASE_URL?.trim()) {
    try {
      const sql = getSql();
      await ensureTelegramStoreTable(sql);
      if (storeSnapshot) {
        const versions = (await sql`
          SELECT updated_at::text AS updated_at FROM marborobets_telegram_store WHERE store_key = 'default' LIMIT 1
        `) as Array<{ updated_at?: string }>;
        if (versions[0]?.updated_at === storeSnapshot.updatedAt) {
          memoryStore = normalizeStore(JSON.parse(storeSnapshot.json) as Partial<TelegramStore>);
          hydrated = true;
          return memoryStore;
        }
      }
      const rows = (await sql`
        SELECT payload, updated_at::text AS updated_at
        FROM marborobets_telegram_store WHERE store_key = 'default' LIMIT 1
      `) as Array<{ payload?: Partial<TelegramStore>; updated_at?: string }>;
      storeSnapshot = null;
      if (rows[0]?.payload) {
        if (rows[0].updated_at) {
          storeSnapshot = { json: JSON.stringify(rows[0].payload), updatedAt: rows[0].updated_at };
        }
        memoryStore = normalizeStore(rows[0].payload);
      } else {
        memoryStore = createEmptyStore();
      }
      hydrated = true;
      return memoryStore;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "telegram_store_pg_read_error",
          message: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }
  return hydrateStore();
}

function persistStore(store: TelegramStore): void {
  pruneStore(store);
  memoryStore = store;
  if (IS_SERVERLESS_VERCEL) return;
  try {
    if (!fs.existsSync(DEFAULT_DATA_DIR)) fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
    const file = getStorePath();
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), "utf-8");
    fs.renameSync(tmp, file);
  } catch {
    // Non-fatal on read-only filesystem
  }
}

async function persistStoreAsync(store: TelegramStore): Promise<void> {
  pruneStore(store);
  memoryStore = store;
  if (process.env.DATABASE_URL?.trim()) {
    try {
      const sql = getSql();
      await ensureTelegramStoreTable(sql);
      const payloadJson = JSON.stringify(store);
      if (storeSnapshot?.json === payloadJson) return;
      const saved = (await sql`
        INSERT INTO marborobets_telegram_store (store_key, payload, updated_at)
        VALUES ('default', ${payloadJson}::jsonb, NOW())
        ON CONFLICT (store_key)
        DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
        RETURNING updated_at::text AS updated_at
      `) as Array<{ updated_at?: string }>;
      storeSnapshot = saved[0]?.updated_at ? { json: payloadJson, updatedAt: saved[0].updated_at } : null;
      return;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "telegram_store_pg_write_error",
          message: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }
  persistStore(store);
}

function readHeader(req: ApiRequest, name: string): string {
  const val = req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] ?? "").trim();
  return typeof val === "string" ? val.trim() : "";
}

function isAuthorizedCron(req: ApiRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET ?? "").trim();
  if (!cronSecret) return false;
  const authHeader = readHeader(req, "authorization");
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const custom = readHeader(req, "x-cron-secret");
  return safeEqualSecret(bearer, cronSecret) || safeEqualSecret(custom, cronSecret);
}

function isAuthorizedWebhook(req: ApiRequest, envKey: "TELEGRAM_WEBHOOK_SECRET"): boolean {
  const secret = (process.env[envKey] ?? "").trim();
  if (!secret) return false;
  const tgHeader = readHeader(req, "x-telegram-bot-api-secret-token");
  const custom = readHeader(req, "x-webhook-secret");
  return safeEqualSecret(tgHeader, secret) || safeEqualSecret(custom, secret);
}

function isAuthorizedUiOrCron(req: ApiRequest): boolean {
  if (isAuthorizedCron(req)) return true;
  if (isAuthConfigured()) {
    return hasValidSession(req);
  }
  // When running locally with auth disabled, allow same-origin UI actions safely
  return !IS_SERVERLESS_VERCEL;
}

function getDefaultChatIds(): string[] {
  const raw = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => CHAT_ID_REGEX.test(id));
}

function getTargetSubscribers(store: TelegramStore, kind: "pre" | "live"): TelegramSubscriberPrefs[] {
  const map = new Map<string, TelegramSubscriberPrefs>();
  for (const chatId of getDefaultChatIds()) {
    map.set(chatId, {
      chatId,
      active: true,
      preMatch: true,
      live: true,
      minEv: TELEGRAM_MIN_EV,
      leagues: [],
      updatedAt: new Date().toISOString(),
    });
  }
  for (const sub of Object.values(store.subscribers)) {
    if (!CHAT_ID_REGEX.test(sub.chatId)) continue;
    if (!sub.active) {
      map.delete(sub.chatId);
      continue;
    }
    if (kind === "pre" && !sub.preMatch) continue;
    if (kind === "live" && !sub.live) continue;
    map.set(sub.chatId, sub);
  }
  return [...map.values()];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendTelegramMessage(
  chatId: string,
  markdownV2Text: string,
  options: { replyToMessageId?: number | null } = {}
): Promise<{ ok: boolean; status: number; messageId?: number | null; error?: string }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    return { ok: false, status: 503, error: "telegram_not_configured" };
  }
  if (!CHAT_ID_REGEX.test(chatId)) {
    return { ok: false, status: 400, error: "invalid_chat_id" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text: markdownV2Text,
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
    };
    if (
      typeof options.replyToMessageId === "number" &&
      Number.isInteger(options.replyToMessageId) &&
      options.replyToMessageId > 0
    ) {
      payload.reply_parameters = {
        message_id: options.replyToMessageId,
        allow_sending_without_reply: true,
      };
    }
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const errBody = (await resp.json().catch(() => ({}))) as { description?: string };
      return {
        ok: false,
        status: resp.status,
        error: String(errBody.description ?? `HTTP ${resp.status}`).slice(0, 140),
      };
    }
    const okBody = (await resp.json().catch(() => ({}))) as {
      result?: { message_id?: number };
    };
    const msgId =
      typeof okBody?.result?.message_id === "number" ? okBody.result.message_id : null;
    return { ok: true, status: resp.status, messageId: msgId };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message.slice(0, 140) : "network_error",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendNoPickSupervisorReport(
  store: TelegramStore,
  targets: TelegramSubscriberPrefs[],
  details: { matches: number; history: number; candidates: TelegramAlertCandidate[]; reason: string; diagnostics?: CandidateScanDiagnostics }
): Promise<number> {
  const now = Date.now();
  const last = Date.parse(store.lastNoPickReportAt ?? "");
  if (
    store.lastNoPickReportVersion === 2 &&
    Number.isFinite(last) &&
    now - last < 6 * 60 * 60 * 1000
  ) return 0;
  const e = escapeTelegramMarkdownV2;
  const qualified = details.candidates.filter((c) =>
    !c.degraded && c.grade !== "C" && c.historicalMatches >= TELEGRAM_MIN_HISTORY &&
    c.edge >= TELEGRAM_MIN_EDGE && c.expectedValue >= TELEGRAM_MIN_EV
  ).length;
  const rejected = {
    lowHistory: details.candidates.filter((c) => c.historicalMatches < TELEGRAM_MIN_HISTORY).length,
    degraded: details.candidates.filter((c) => c.degraded).length,
    gradeC: details.candidates.filter((c) => c.grade === "C").length,
    lowEdge: details.candidates.filter((c) => c.edge < TELEGRAM_MIN_EDGE).length,
    lowEv: details.candidates.filter((c) => c.expectedValue < TELEGRAM_MIN_EV).length,
  };
  const topCandidate = details.candidates[0];
  const candidateSummary = topCandidate
    ? `Melhor candidato: ${topCandidate.match} · ${topCandidate.selection} · histórico ${topCandidate.historicalMatches} · edge +${(topCandidate.edge * 100).toFixed(1)} pp · EV +${(topCandidate.expectedValue * 100).toFixed(1)}% · grau ${topCandidate.grade} · ${topCandidate.degraded ? "em observação" : "ativo"}`
    : "O motor estatístico não produziu candidatos para os jogos disponíveis.";
  const lines = [
    `*\u{1F50E} MARB0R0BETS · RELATÓRIO DO SCANNER*`,
    e("Ainda não foi encontrada uma tip que passe todos os critérios. Não vou inventar apostas."),
    e(`Jogos analisados: ${details.matches} · Histórico guardado: ${details.history} · Candidatos: ${details.candidates.length}`),
    e(`Candidatos com EV/edge/amostra suficientes: ${qualified}`),
    e(`Rejeitados — histórico: ${rejected.lowHistory} · degradados: ${rejected.degraded} · grau C: ${rejected.gradeC} · edge baixo: ${rejected.lowEdge} · EV baixo: ${rejected.lowEv}`),
    e(candidateSummary),
    ...(MODEL_EVIDENCE.validated ? [] : [e(UNVALIDATED_MODEL_NOTE)]),
    e(`Pré-jogos: ${details.diagnostics?.preMatchCount ?? 0} · Sem odds: ${details.diagnostics?.missingOddsCount ?? 0} · Odds inválidas: ${details.diagnostics?.invalidPriceCount ?? 0}`),
    e(`Notas do motor: ${details.diagnostics?.blockedReason ?? "sem bloqueio de feed/atualidade"} · Limiar: ${details.diagnostics?.threshold ?? "não atingido"}`),
    e(`Estado: ${details.reason}`),
    e("O scanner continua ativo e voltará a verificar no próximo ciclo."),
  ];
  let sent = 0;
  for (const sub of targets) {
    if (!canSendToChat(store.rateLimits, sub.chatId).allowed) continue;
    if (sent > 0) await sleep(1100);
    const result = await sendTelegramMessage(sub.chatId, lines.join("\n"));
    if (result.ok) {
      recordChatSend(store.rateLimits, sub.chatId);
      store.stats.sentCount += 1;
      sent += 1;
    } else {
      store.stats.failedCount += 1;
      store.stats.lastError = result.error ?? `HTTP ${result.status}`;
    }
  }
  if (sent > 0) {
    store.lastNoPickReportAt = new Date(now).toISOString();
    store.lastNoPickReportVersion = 2;
  }
  return sent;
}

type CandidateScanDiagnostics = Pick<
  ReturnType<typeof buildDecisionScan>,
  "preMatchCount" | "missingOddsCount" | "invalidPriceCount" | "blockedReason" | "threshold" | "gradeCounts"
>;

type CandidateScanResult = {
  candidates: TelegramAlertCandidate[];
  matches: MatchView[];
  source: "local-cache" | "live-espn" | "memory-cache" | "payload" | "api-football";
  historyCount: number;
  matchesCount: number;
  diagnostics: CandidateScanDiagnostics;
};

let lastDecisionScanDiagnostics: CandidateScanDiagnostics = {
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

function computeModelProbsFromMatch(match: MatchView): TelegramMatchProbs {
  const prior = getLeaguePrior(match.leagueId);
  const homeXg = Number.isFinite(match.homeXg) && match.homeXg >= 0 ? Math.min(8, match.homeXg) : 1.25;
  const awayXg = Number.isFinite(match.awayXg) && match.awayXg >= 0 ? Math.min(8, match.awayXg) : 1.1;
  const matrix = scoreMatrix(homeXg, awayXg, prior.rho, 8);
  let home = 0;
  let draw = 0;
  let away = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let btts = 0;
  matrix.forEach((row, h) =>
    row.forEach((p, a) => {
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      const tot = h + a;
      if (tot >= 2) over15 += p;
      if (tot >= 3) over25 += p;
      if (tot >= 4) over35 += p;
      if (h > 0 && a > 0) btts += p;
    })
  );
  const modal = topExactScores(matrix, 1)[0];
  return {
    homePct: home * 100,
    drawPct: draw * 100,
    awayPct: away * 100,
    over15Pct: over15 * 100,
    over25Pct: over25 * 100,
    over35Pct: over35 * 100,
    bttsPct: btts * 100,
    homeXg,
    awayXg,
    leagueAvgGoals: prior.totalXg,
    modalScore: modal?.label ?? null,
    modalScorePct: modal ? modal.probability * 100 : null,
  };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseFormFromString(raw: string): TelegramFormResult[] {
  return String(raw ?? "")
    .toUpperCase()
    .split("")
    .filter((c): c is TelegramFormResult => c === "W" || c === "D" || c === "L")
    .slice(-5);
}

function formatH2HDateShort(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

function pickStatNumber(stats: Array<Record<string, unknown>>, ...names: string[]): number | null {
  for (const n of names) {
    const found = stats.find(
      (s) => String(s.name ?? "").toLowerCase() === n.toLowerCase()
    );
    if (!found) continue;
    const raw = found.value ?? found.displayValue;
    const num = Number(String(raw ?? "").replace(/[^0-9.\-]/g, ""));
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function pickLiveStatDisplay(stats: Array<Record<string, unknown>>, patterns: RegExp[]): string | null {
  for (const pat of patterns) {
    const found = stats.find((s) => pat.test(String(s.name ?? s.label ?? "")));
    if (found && found.displayValue !== undefined && found.displayValue !== null) {
      return String(found.displayValue).trim();
    }
  }
  return null;
}

/**
 * Busca contexto rico real (classificação, forma, golos da época, H2H e estatísticas live)
 * a partir do endpoint summary da ESPN com cache integrado. Nunca lança exceção.
 */
async function fetchTelegramRichContext(match: MatchView): Promise<TelegramRichContext> {
  const probs = computeModelProbsFromMatch(match);
  const baseContext: TelegramRichContext = {
    book: match.book,
    probs,
    homeTeam: {
      name: match.home,
      rank: null,
      points: null,
      played: null,
      goalsFor: null,
      goalsAgainst: null,
      form: parseFormFromString(match.formHome),
      venueLabel: "época",
    },
    awayTeam: {
      name: match.away,
      rank: null,
      points: null,
      played: null,
      goalsFor: null,
      goalsAgainst: null,
      form: parseFormFromString(match.formAway),
      venueLabel: "época",
    },
    h2h: [],
    liveStats: [],
  };
  if (!/^\d+$/.test(match.id) || !match.leagueId) return baseContext;

  try {
    const raw = await fetchSoccerSummaryRaw(match.leagueId, match.id, match.phase);
    const headerComp = asRecord(
      Array.isArray(asRecord(raw.header)?.competitions)
        ? (asRecord(raw.header)!.competitions as unknown[])[0]
        : null
    );
    const headerComps = Array.isArray(headerComp?.competitors)
      ? (headerComp!.competitors as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const homeHeader = headerComps.find((c) => c.homeAway === "home") ?? headerComps[0];
    const awayHeader = headerComps.find((c) => c.homeAway === "away") ?? headerComps[1];
    const homeTeamId = String(asRecord(homeHeader?.team)?.id ?? "");
    const awayTeamId = String(asRecord(awayHeader?.team)?.id ?? "");

    const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const homeNorm = normalizeName(match.home);
    const awayNorm = normalizeName(match.away);

    const isSameTeam = (entryId: string, entryName: string, targetId: string, targetNorm: string) => {
      if (entryId && targetId && entryId === targetId) return true;
      const eNorm = normalizeName(entryName);
      return Boolean(eNorm && targetNorm && (eNorm === targetNorm || eNorm.includes(targetNorm) || targetNorm.includes(eNorm)));
    };

    const standingsGroups = Array.isArray(asRecord(raw.standings)?.groups)
      ? (asRecord(raw.standings)!.groups as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const allEntries: Array<Record<string, unknown>> = [];
    for (const grp of standingsGroups) {
      const entries = asRecord(grp.standings)?.entries;
      if (Array.isArray(entries)) {
        for (const ent of entries) {
          const rec = asRecord(ent);
          if (rec) allEntries.push(rec);
        }
      }
    }

    const fillFromStanding = (target: TelegramTeamSnapshot, teamId: string, targetNorm: string) => {
      const found = allEntries.find((ent) =>
        isSameTeam(String(ent.id ?? ""), String(ent.team ?? ""), teamId, targetNorm)
      );
      if (!found || !Array.isArray(found.stats)) return;
      const stats = (found.stats as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x));
      target.rank = pickStatNumber(stats, "rank");
      target.points = pickStatNumber(stats, "points");
      target.played = pickStatNumber(stats, "gamesPlayed");
    };

    fillFromStanding(baseContext.homeTeam!, homeTeamId, homeNorm);
    fillFromStanding(baseContext.awayTeam!, awayTeamId, awayNorm);

    // Boxscore: pre-match gives season goalsFor / goalsAgainst; live gives match stats
    const boxTeams = Array.isArray(asRecord(raw.boxscore)?.teams)
      ? (asRecord(raw.boxscore)!.teams as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const homeBox = boxTeams.find((t) => t.homeAway === "home") ?? boxTeams[0];
    const awayBox = boxTeams.find((t) => t.homeAway === "away") ?? boxTeams[1];
    const homeStats = Array.isArray(homeBox?.statistics)
      ? (homeBox!.statistics as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const awayStats = Array.isArray(awayBox?.statistics)
      ? (awayBox!.statistics as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];

    if (match.phase === "pre") {
      const hGf = pickStatNumber(homeStats, "totalGoals");
      const hGa = pickStatNumber(homeStats, "goalsConceded");
      const aGf = pickStatNumber(awayStats, "totalGoals");
      const aGa = pickStatNumber(awayStats, "goalsConceded");
      if (hGf !== null) baseContext.homeTeam!.goalsFor = hGf;
      if (hGa !== null) baseContext.homeTeam!.goalsAgainst = hGa;
      if (aGf !== null) baseContext.awayTeam!.goalsFor = aGf;
      if (aGa !== null) baseContext.awayTeam!.goalsAgainst = aGa;
      if (baseContext.homeTeam!.played && baseContext.homeTeam!.played > 0 && hGf !== null && hGa !== null) {
        baseContext.homeTeam!.goalsForPerGame = hGf / baseContext.homeTeam!.played;
        baseContext.homeTeam!.goalsAgainstPerGame = hGa / baseContext.homeTeam!.played;
      }
      if (baseContext.awayTeam!.played && baseContext.awayTeam!.played > 0 && aGf !== null && aGa !== null) {
        baseContext.awayTeam!.goalsForPerGame = aGf / baseContext.awayTeam!.played;
        baseContext.awayTeam!.goalsAgainstPerGame = aGa / baseContext.awayTeam!.played;
      }
    } else if (match.phase === "in" && homeStats.length > 0 && awayStats.length > 0) {
      const defs: Array<{ label: string; patterns: RegExp[] }> = [
        { label: "Posse", patterns: [/^possessionPct$/i, /possession/i] },
        { label: "Remates à baliza", patterns: [/^shotsOnTarget$/i, /shots on target/i] },
        { label: "Remates totais", patterns: [/^totalShots$/i, /total shots/i] },
        { label: "Cantos", patterns: [/^wonCorners$/i, /corners/i] },
        { label: "Amarelos", patterns: [/^yellowCards$/i, /yellow cards/i] },
        { label: "Vermelhos", patterns: [/^redCards$/i, /red cards/i] },
      ];
      const liveRows: TelegramLiveStatRow[] = [];
      for (const def of defs) {
        const hv = pickLiveStatDisplay(homeStats, def.patterns);
        const av = pickLiveStatDisplay(awayStats, def.patterns);
        if (hv !== null && av !== null) liveRows.push({ label: def.label, home: hv, away: av });
      }
      baseContext.liveStats = liveRows;
    }

    // Last 5 games sorted oldest -> newest (most recent on the right, matching example)
    const lastFive = Array.isArray(raw.lastFiveGames)
      ? (raw.lastFiveGames as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const fillLastFive = (target: TelegramTeamSnapshot, teamId: string, targetNorm: string) => {
      const block = lastFive.find((b) => {
        const tm = asRecord(b.team);
        return isSameTeam(String(tm?.id ?? ""), String(tm?.displayName ?? ""), teamId, targetNorm);
      });
      if (!block || !Array.isArray(block.events)) return;
      const events = (block.events as unknown[])
        .map(asRecord)
        .filter((x): x is Record<string, unknown> => Boolean(x))
        .filter((ev) => ev.gameResult === "W" || ev.gameResult === "D" || ev.gameResult === "L")
        .sort((a, b) => Date.parse(String(a.gameDate ?? "")) - Date.parse(String(b.gameDate ?? "")));
      if (events.length > 0) {
        target.form = events.slice(-5).map((ev) => ev.gameResult as TelegramFormResult);
      }
    };
    fillLastFive(baseContext.homeTeam!, homeTeamId, homeNorm);
    fillLastFive(baseContext.awayTeam!, awayTeamId, awayNorm);

    // Head-to-head (latest 4 finished matches)
    const series = Array.isArray(raw.seasonseries)
      ? (raw.seasonseries as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const h2hEvents = Array.isArray(series[0]?.events)
      ? (series[0]!.events as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const h2h: TelegramH2HMatch[] = [];
    for (const ev of h2hEvents) {
      if (ev.status !== "post") continue;
      const comps = Array.isArray(ev.competitors)
        ? (ev.competitors as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
        : [];
      const h = comps.find((c) => c.homeAway === "home") ?? comps[0];
      const a = comps.find((c) => c.homeAway === "away") ?? comps[1];
      if (!h || !a) continue;
      const hName = String(asRecord(h.team)?.displayName ?? "");
      const aName = String(asRecord(a.team)?.displayName ?? "");
      const hScore = String(h.score ?? "");
      const aScore = String(a.score ?? "");
      if (!hName || !aName || !hScore || !aScore) continue;
      h2h.push({
        dateLabel: formatH2HDateShort(String(ev.date ?? "")),
        home: hName,
        score: `${hScore}-${aScore}`,
        away: aName,
      });
      if (h2h.length >= 4) break;
    }
    baseContext.h2h = h2h;
  } catch {
    // Keep base model context if ESPN summary is temporarily unavailable
  }

  return baseContext;
}

function inferMarketCodeFromReading(pickLabel: string, home: string, away: string): string {
  if (pickLabel.includes("(1)")) return "1";
  if (pickLabel.includes("(X)")) return "X";
  if (pickLabel.includes("(2)")) return "2";
  if (pickLabel.toLowerCase().includes(home.toLowerCase())) return "1";
  if (pickLabel.toLowerCase().includes(away.toLowerCase())) return "2";
  return "X";
}

function computeQuarterKellyForTracking(probability: number, odds: number): number | null {
  if (!Number.isFinite(probability) || !Number.isFinite(odds) || odds <= 1) return null;
  const b = odds - 1;
  const fullKelly = (b * probability - (1 - probability)) / b;
  if (fullKelly <= 0) return null;
  return Number(Math.min(3, Math.max(0.25, fullKelly * 0.25 * 100)).toFixed(2));
}

function pushTrackedPickUnique(store: TelegramStore, pick: TelegramTrackedPick): void {
  if (!store.trackedPicks.some((p) => p.id === pick.id)) {
    store.trackedPicks.push(pick);
  }
}

/**
 * Liquida automaticamente prognósticos guardados (pré-live e ao vivo)
 * enviando 🟢 GREEN / 🔴 RED / ⚪ VOID como reply direto à mensagem original
 * e alimentando o motor de aprendizagem contínua.
 */
async function settleTrackedPicks(
  store: TelegramStore,
  matches: MatchView[],
  options?: { fetchYesterdayIfMissing?: boolean; appUrl?: string | null }
): Promise<{ checked: number; settled: number }> {
  const pending = (store.trackedPicks ?? []).filter((p) => !p.settledAt);
  if (pending.length === 0) return { checked: 0, settled: 0 };

  const byId = new Map<string, MatchView>();
  for (const m of matches) byId.set(m.id, m);

  if (options?.fetchYesterdayIfMissing) {
    const twoHoursMs = 2 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const hasMissingOldPending = pending.some((p) => {
      if (byId.has(p.matchId)) return false;
      const placedMs = Date.parse(p.placedAt);
      return Number.isFinite(placedMs) && nowMs - placedMs > twoHoursMs;
    });
    if (hasMissingOldPending) {
      try {
        const yesterdayBoard = await fetchFootballBoardByDateDirect(
          utcYyyymmddOffset(-1),
          await loadWorkspaceHistoricalResults(),
          { leagueIds: PRIORITY_LEAGUE_IDS, workers: 2, pauseMs: 55 }
        );
        for (const m of yesterdayBoard.matches) {
          if (!byId.has(m.id)) byId.set(m.id, m);
        }
      } catch (err) {
        console.warn(
          JSON.stringify({
            event: "telegram_yesterday_settlement_fetch_failed",
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    }
  }

  let settled = 0;
  const settledChatIds = new Set<string>();
  for (const pick of pending) {
    const match = byId.get(pick.matchId);
    if (!match || (match.phase !== "in" && match.phase !== "post")) continue;
    const hs = Number(match.homeScore);
    const as = Number(match.awayScore);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
    const outcome = evaluateTrackedPickOutcome(pick, hs, as, match.phase);
    if (!outcome) continue;

    if (!canSendToChat(store.rateLimits, pick.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) {
      continue;
    }
    const mm = match.detail.match(/(?:^|\D)(\d{1,3})(?:\s*(?:\+|′|')|(?:st|nd|rd|th)\s*minute)/i);
    const minute = mm ? Math.min(130, Number(mm[1])) : null;
    const text = formatPickResultAlert(pick, outcome, {
      homeScore: hs,
      awayScore: as,
      minute,
      finished: match.phase === "post",
    });
    if (settled > 0) await sleep(1100);
    const resp = await sendTelegramMessage(pick.chatId, text, {
      replyToMessageId: pick.messageId,
    });
    if (resp.ok) {
      recordChatSend(store.rateLimits, pick.chatId);
      store.stats.sentCount += 1;
      pick.outcome = outcome;
      pick.settledAt = new Date().toISOString();
      recordLearningOutcome(store.learning, pick, outcome, pick.settledAt);
      const savedProb =
        typeof pick.probability === "number" && Number.isFinite(pick.probability)
          ? pick.probability
          : pick.odds > 1.01
            ? Math.max(0.05, Math.min(0.95, 1 / pick.odds))
            : null;
      const savedFamilyProbs = pick.agentSnapshot as Partial<Record<QuantFamily, number>> | undefined;
      let rootCause: string | null = null;
      if ((outcome === "GREEN" || outcome === "RED") && savedProb !== null) {
        updateProAgentsHedge(store.proAgents, outcome, savedProb, savedFamilyProbs, pick.settledAt);
        const pm = recordAgentErrorPostMortem(store.proAgents, {
          outcome,
          match: `${pick.home} vs ${pick.away}`,
          league: pick.league,
          market: pick.market,
          phase: pick.placedPhase,
          odds: pick.odds,
          ensembleProb: savedProb,
          fairOddsProb: pick.fairOddsProb ?? (pick.odds > 1.01 ? 1 / pick.odds : null),
          familyProbs: savedFamilyProbs,
          homeScore: hs,
          awayScore: as,
          driftScore: store.studyState.driftScore,
          nowIso: pick.settledAt,
        });
        rootCause = pm.rootCause;
      }
      store.predictionAudit = Array.isArray(store.predictionAudit) ? store.predictionAudit : [];
      settleAuditArchiveByPickId(store.predictionAudit, pick.id, {
        outcome,
        settledAt: pick.settledAt,
        homeScore: hs,
        awayScore: as,
        minute,
        errorRootCause: rootCause,
      });
      settledChatIds.add(pick.chatId);
      settled += 1;
    } else {
      store.stats.failedCount += 1;
      store.stats.lastError = resp.error ?? `HTTP ${resp.status}`;
    }
  }

  // Relatório automático de aprendizagem a cada 10 prognósticos decididos (GREEN + RED)
  const decidedTotal = store.learning.totalGreen + store.learning.totalRed;
  if (settled > 0 && decidedTotal >= store.learning.lastReportAtCount + 10) {
    const reportTargets = getTargetSubscribers(store, "pre").map((s) => s.chatId);
    const reportChatIds = reportTargets.length > 0 ? reportTargets : Array.from(settledChatIds);
    const summaryText = formatLearningSummary(store.learning, options?.appUrl);
    let reportSent = 0;
    for (const chatId of reportChatIds) {
      if (!canSendToChat(store.rateLimits, chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) {
        continue;
      }
      await sleep(1100);
      const rr = await sendTelegramMessage(chatId, summaryText);
      if (rr.ok) {
        recordChatSend(store.rateLimits, chatId);
        store.stats.sentCount += 1;
        reportSent += 1;
      }
    }
    if (reportSent > 0) {
      store.learning.lastReportAtCount = decidedTotal;
    }
  }

  return { checked: pending.length, settled };
}

function buildPreLiveReadings(
  matches: MatchView[],
  options: { onlyLisbonDate?: string; limit?: number; study?: AutonomousStudySnapshot; learning?: TelegramLearningState; trackedPicks?: TelegramTrackedPick[] } = {}
): TelegramPreLiveReading[] {
  const now = Date.now();
  const readings: Array<TelegramPreLiveReading & { kickoffTs: number }> = [];
  const totalPre = matches.filter((x) => x.phase === "pre" && x.odds).length;
  for (const m of matches) {
    if (m.phase !== "pre") continue;
    const kickoffTs = Date.parse(m.kickoff);
    if (Number.isFinite(kickoffTs) && kickoffTs < now - 5 * 60 * 1000) continue;
    if (options.onlyLisbonDate && lisbonDateKey(m.kickoff) !== options.onlyLisbonDate) continue;
    if (!m.odds || m.odds.home <= 1.01 || m.odds.draw <= 1.01 || m.odds.away <= 1.01) continue;
    const shin = shinFairProbabilities([m.odds.home, m.odds.draw, m.odds.away]);
    if (![shin.home, shin.draw, shin.away].every((v) => Number.isFinite(v) && v > 0)) continue;
    const consensus = computeMarketConsensus(m);
    const fairH = consensus ? consensus.fairMarket.home : shin.home;
    const fairD = consensus ? consensus.fairMarket.draw : shin.draw;
    const fairA = consensus ? consensus.fairMarket.away : shin.away;
    const outcomes = [
      { key: "1" as const, label: `${m.home} (1)`, odd: m.odds.home, fair: fairH, model: m.modelRaw.home, safe: `${m.home} ou Empate (1X)` },
      { key: "X" as const, label: "Empate (X)", odd: m.odds.draw, fair: fairD, model: m.modelRaw.draw, safe: null },
      { key: "2" as const, label: `${m.away} (2)`, odd: m.odds.away, fair: fairA, model: m.modelRaw.away, safe: `${m.away} ou Empate (X2)` },
    ];
    outcomes.sort((a, b) => b.fair - a.fair);
    const best = outcomes[0];
    const leagueProfile = options.study?.leagueProfiles?.[m.leagueId];
    const learnedTemp = options.study?.quantLab?.recommendedTemperature ?? 1;
    const isCup = /taca|taça|copa|cup|coppa|fa\b/i.test(`${m.leagueId} ${m.league}`);
    const evo = evaluateFootballEvolutionModel({
      baseLambdaHome: Math.max(0.35, m.homeXg || 1.25),
      baseLambdaAway: Math.max(0.3, m.awayXg || 1.05),
      leagueAvgGoals: leagueProfile?.avgGoals ?? options.study?.globalAvgGoals ?? null,
      isCupKnockout: isCup,
      temperature: learnedTemp,
    });
    const evoTriple = {
      home: evo.probabilities.home,
      draw: evo.probabilities.draw,
      away: evo.probabilities.away,
    };
    const blendedTriple = {
      home: m.modelRaw.home * 0.55 + evoTriple.home * 0.45,
      draw: m.modelRaw.draw * 0.55 + evoTriple.draw * 0.45,
      away: m.modelRaw.away * 0.55 + evoTriple.away * 0.45,
    };
    const modelProbForBest = consensus
      ? consensus[best.key === "1" ? "home" : best.key === "X" ? "draw" : "away"] * 0.65 +
        evoTriple[best.key === "1" ? "home" : best.key === "X" ? "draw" : "away"] * 0.35
      : blendedTriple[best.key === "1" ? "home" : best.key === "X" ? "draw" : "away"];
    const q50 = evaluateQuant50Suite({
      phase: "pre",
      league: m.league,
      market: best.key,
      odds: best.odd,
      fairOddsProb: best.fair,
      odds1x2: m.odds,
      modelProb: modelProbForBest,
      modelTriple: blendedTriple,
      marketTriple: { home: fairH, draw: fairD, away: fairA },
      historicalMatches: m.historicalMatches,
      historicalHomeMatches: m.historicalHomeMatches,
      historicalAwayMatches: m.historicalAwayMatches,
      homeXg: evo.lambdaHome,
      awayXg: evo.lambdaAway,
      leagueAvgGoals: leagueProfile?.avgGoals ?? options.study?.globalAvgGoals ?? null,
      leagueDrawRate: leagueProfile?.drawRate ?? options.study?.globalDrawRate ?? null,
      leagueHomeAdvGoals: leagueProfile?.homeAdvGoals ?? null,
      over25Prob: evo.probabilities.over25,
      bttsProb: evo.probabilities.btts,
      kickoffIso: m.kickoff,
      calibrationBias: options.learning ? getCalibratedProbabilityBias(options.learning, m.league, best.key, "pre") : null,
      rollingBrier: options.study?.rollingBrier ?? null,
      rollingLogLoss: options.study?.rollingLogLoss ?? null,
      driftScore: options.study?.driftScore ?? null,
      multipleTestsCount: Math.max(1, totalPre),
      leakageChecked: true,
    });
    const familyProbs = extractFamilyProbabilitiesFromQuant50(q50.adjustedProb, q50);
    // High-accuracy escalation (>=65% target): escalates borderline 1X2 picks to 1X/X2 or DNB
    const haLine = selectHighAccuracyLine({
      home: m.home,
      away: m.away,
      bestKey: best.key,
      modelTriple: blendedTriple,
      odds1x2: m.odds,
      targetProb: 0.65,
    });
    const safeLine =
      haLine.escalatedToProtected && best.key !== "X"
        ? `${haLine.selectionLabel} (~${Math.round(haLine.estimatedProb * 100)}%)`
        : best.key !== "X" && best.fair < 0.72
          ? `${best.key === "1" ? m.home : m.away} (DNB / Empate Anula)`
          : q50.recommendedProtection;
    readings.push({
      matchId: m.id,
      league: m.league,
      match: `${m.home} vs ${m.away}`,
      kickoff: m.kickoff,
      pickLabel: best.label,
      safeLine,
      odd: best.odd,
      fairProbPct: best.fair * 100,
      modelProbPct: q50.adjustedProb * 100,
      xgHome: evo.lambdaHome,
      xgAway: evo.lambdaAway,
      over25Pct: evo.probabilities.over25 * 100,
      bttsPct: evo.probabilities.btts * 100,
      book: m.book,
      historicalMatches: m.historicalMatches,
      innovationScore: q50.innovationScore,
      innovationGrade: q50.grade,
      innovationNote: q50.topBullish[0] ?? q50.topCautions[0] ?? null,
      agentSnapshot: familyProbs,
      uncertaintyBoost: evo.uncertaintyBoost,
      kickoffTs: Number.isFinite(kickoffTs) ? kickoffTs : Number.MAX_SAFE_INTEGER,
    });
  }
  // Chronological kickoff order so the daily 00:01 slate reads cleanly from morning to night
  readings.sort((a, b) => a.kickoffTs - b.kickoffTs || b.fairProbPct - a.fairProbPct);
  const sliced = typeof options.limit === "number" && options.limit > 0 ? readings.slice(0, options.limit) : readings;
  return sliced.map(({ kickoffTs: _k, ...rest }) => rest);
}

function buildStatsForLiveForecast(
  ctx: TelegramRichContext | undefined
): MatchDetail["statistics"] | undefined {
  if (!ctx?.liveStats?.length) return undefined;
  const rows: MatchDetail["statistics"] = [];
  for (const s of ctx.liveStats) {
    if (/posse/i.test(s.label)) rows.push({ name: "Possession", home: s.home, away: s.away, category: "Possession" });
    else if (/baliza/i.test(s.label)) rows.push({ name: "Shots on Target", home: s.home, away: s.away, category: "Shots" });
    else if (/totais/i.test(s.label)) rows.push({ name: "Total Shots", home: s.home, away: s.away, category: "Shots" });
    else if (/canto/i.test(s.label)) rows.push({ name: "Corners", home: s.home, away: s.away, category: "Corners" });
    else if (/amarelo/i.test(s.label)) rows.push({ name: "Yellow Cards", home: s.home, away: s.away, category: "Discipline" });
    else if (/vermelho/i.test(s.label)) rows.push({ name: "Red Cards", home: s.home, away: s.away, category: "Discipline" });
  }
  return rows.length > 0 ? rows : undefined;
}

function computeLiveForecastSafe(
  match: MatchView,
  ctx?: TelegramRichContext
): LiveForecast | null {
  try {
    return calculateLiveForecast(match, buildStatsForLiveForecast(ctx));
  } catch {
    return null;
  }
}

function parseRedCardsFromContext(ctx: TelegramRichContext | undefined): { home: number; away: number } | null {
  const row = ctx?.liveStats?.find((r) => /vermelho/i.test(r.label));
  if (!row) return null;
  const h = Number(String(row.home).replace(/[^0-9]/g, ""));
  const a = Number(String(row.away).replace(/[^0-9]/g, ""));
  if (!Number.isFinite(h) || !Number.isFinite(a)) return null;
  return { home: h, away: a };
}

function parseShotsOnTargetTotal(ctx: TelegramRichContext | undefined): number {
  const row = ctx?.liveStats?.find((r) => /remates à baliza/i.test(r.label));
  if (!row) return 0;
  const h = Number(String(row.home).replace(/[^0-9]/g, ""));
  const a = Number(String(row.away).replace(/[^0-9]/g, ""));
  return (Number.isFinite(h) ? h : 0) + (Number.isFinite(a) ? a : 0);
}

function buildNextLiveCall(params: {
  match: MatchView;
  minute: number;
  homeScore: number;
  awayScore: number;
  liveCtx?: TelegramRichContext;
  liveForecast?: LiveForecast | null;
  trigger: "kickoff" | "goal" | "red_card" | "2h" | "on_demand";
  scorerName?: string | null;
  redTeamName?: string | null;
  advTeamName?: string | null;
  learning?: TelegramLearningState;
}): { label: string; market: string | null; reason: string; probability?: number | null } {
  const { match, minute, homeScore: hs, awayScore: as, liveCtx, liveForecast, trigger, scorerName, redTeamName, advTeamName, learning } = params;
  const total = hs + as;
  const preTotalXg = (match.homeXg || 1.2) + (match.awayXg || 1.1);
  const sot = parseShotsOnTargetTotal(liveCtx);
  const paceHigh = preTotalXg >= 2.55 || sot >= Math.max(4, Math.round(minute / 10));
  const nextOverLine = total + 0.5;
  const safeUnderLine = total + 1.5;

  type LiveCallCand = { label: string; market: string; reason: string; baseScore: number };
  const candidates: LiveCallCand[] = [];
  const pushUnique = (cand: LiveCallCand) => {
    if (!candidates.some((c) => c.market === cand.market)) candidates.push(cand);
  };

  if (trigger === "red_card" && redTeamName && advTeamName) {
    pushUnique({
      label: `Mais de ${nextOverLine.toFixed(1)} golos`,
      market: `Over ${nextOverLine.toFixed(1)}`,
      reason: `${redTeamName} ficou reduzida a 10 jogadores aos ${minute || "?"}'. Com vantagem numérica, ${advTeamName} tende a criar mais volume e abrir espaços para golos.`,
      baseScore: 0.72,
    });
    if (minute >= 55) {
      pushUnique({
        label: `Menos de ${safeUnderLine.toFixed(1)} golos`,
        market: `Under ${safeUnderLine.toFixed(1)}`,
        reason: `Apesar da expulsão de ${redTeamName}, o tempo útil já está curto (${minute || "?"}') para 2+ golos adicionais.`,
        baseScore: 0.54,
      });
    }
  } else if (trigger === "goal") {
    const who = scorerName ? `Após o golo de ${scorerName} (${hs}-${as})` : `Com o marcador em ${hs}-${as}`;
    pushUnique({
      label: `Mais de ${nextOverLine.toFixed(1)} golos`,
      market: `Over ${nextOverLine.toFixed(1)}`,
      reason: `${who}, ainda há tempo e ritmo ofensivo${sot > 0 ? ` (${sot} remates à baliza)` : ""} para surgir pelo menos mais 1 golo.`,
      baseScore: minute <= 68 && (paceHigh || (hs > 0 && as > 0)) ? 0.68 : minute <= 60 ? 0.55 : 0.42,
    });
    if (hs === 0 || as === 0) {
      pushUnique({
        label: "Ambas marcam (Sim)",
        market: "BTTS Yes",
        reason: `${who}, a equipa em desvantagem tem de subir linhas e o modelo pré-jogo apontava ${Math.round(match.model.btts * 100)}% para ambas marcarem.`,
        baseScore: minute <= 65 && match.model.btts >= 0.48 ? 0.63 : 0.46,
      });
    }
    pushUnique({
      label: `Menos de ${safeUnderLine.toFixed(1)} golos`,
      market: `Under ${safeUnderLine.toFixed(1)}`,
      reason: `${who} já na fase adiantada (${minute || "?"}'), tendência para gestão de resultado e menor número de oportunidades claras.`,
      baseScore: minute > 68 ? 0.66 : !paceHigh && minute >= 45 ? 0.57 : 0.44,
    });
  } else {
    if (total === 0 && minute >= 40 && !paceHigh) {
      pushUnique({
        label: "Menos de 2.5 golos",
        market: "Under 2.5",
        reason: `Jogo fechado (${hs}-${as}${sot > 0 ? `, só ${sot} remates à baliza` : ""}) — ritmo curto para 3 golos até ao apito final.`,
        baseScore: 0.68,
      });
    }
    if (total >= 2 && minute <= 68) {
      pushUnique({
        label: `Mais de ${nextOverLine.toFixed(1)} golos`,
        market: `Over ${nextOverLine.toFixed(1)}`,
        reason: `Jogo aberto (${total} golos até aos ${minute || "?"}'${sot > 0 ? `, ${sot} remates à baliza` : ""}) com tendência para mais golos.`,
        baseScore: 0.67,
      });
    }
    if (total === 0 && minute <= 35) {
      pushUnique({
        label: "Mais de 1.5 golos",
        market: "Over 1.5",
        reason: `Ainda cedo (${minute || "?"}') com projeção pré-jogo de ${preTotalXg.toFixed(1)} xG — margem forte para o marcador mexer.`,
        baseScore: preTotalXg >= 2.5 ? 0.66 : 0.54,
      });
    }
    if ((hs > 0 && as === 0) || (as > 0 && hs === 0)) {
      const trailingTeam = hs > 0 ? match.away : match.home;
      pushUnique({
        label: "Ambas marcam (Sim)",
        market: "BTTS Yes",
        reason: `${trailingTeam} está atrás do marcador e o modelo dava ${Math.round(match.model.btts * 100)}% para ambas marcarem.`,
        baseScore: minute <= 65 && match.model.btts >= 0.52 ? 0.64 : 0.47,
      });
    }
    pushUnique({
      label: `Mais de ${nextOverLine.toFixed(1)} golos`,
      market: `Over ${nextOverLine.toFixed(1)}`,
      reason: `Leitura baseada no estado atual (${hs}-${as} aos ${minute || "?"}') e projeção de ${preTotalXg.toFixed(1)} golos.`,
      baseScore: minute <= 70 ? 0.58 : 0.41,
    });
    pushUnique({
      label: `Menos de ${safeUnderLine.toFixed(1)} golos`,
      market: `Under ${safeUnderLine.toFixed(1)}`,
      reason: `Reta final (${hs}-${as} aos ${minute || "?"}') com margem curta para 2+ golos adicionais.`,
      baseScore: minute > 70 ? 0.65 : !paceHigh ? 0.53 : 0.43,
    });
  }

  const findLiveMarketProb = (marketCode: string): number | null => {
    if (!liveForecast) return null;
    const m = marketCode.toLowerCase();
    const overMatch = m.match(/^over\s+(\d+(?:\.\d+)?)$/);
    if (overMatch) {
      const target = `Over ${overMatch[1].replace(".", ",")}`;
      return liveForecast.markets.find((mk) => mk.name === target)?.probability ?? null;
    }
    const underMatch = m.match(/^under\s+(\d+(?:\.\d+)?)$/);
    if (underMatch) {
      const target = `Under ${underMatch[1].replace(".", ",")}`;
      return liveForecast.markets.find((mk) => mk.name === target)?.probability ?? null;
    }
    if (m === "btts yes") {
      return liveForecast.markets.find((mk) => mk.name === "BTTS — Sim")?.probability ?? null;
    }
    return null;
  };

  const scored = candidates.map((cand) => {
    const learn = getLearningScoreAdjustment(learning, match.league, cand.market, "in");
    const bias = getCalibratedProbabilityBias(learning, match.league, cand.market, "in");
    const rawProb = findLiveMarketProb(cand.market);
    const calProb = rawProb !== null ? Math.max(0.05, Math.min(0.95, rawProb - bias)) : null;
    // Blend real Dixon-Coles live probability with heuristic tactical trigger score
    const effectiveBase = calProb !== null ? 0.55 * calProb + 0.45 * cand.baseScore : cand.baseScore;
    return { cand, learn, calProb, score: effectiveBase + learn.adjustment };
  });
  const allowed = scored.filter((item) => !item.learn.avoid);
  const pool = allowed.length > 0 ? allowed : scored;
  pool.sort((a, b) => b.score - a.score);
  const winner = pool[0];
  const avoidedNames = scored.filter((item) => item.learn.avoid).map((item) => item.cand.market);

  let reason = winner.cand.reason;
  if (winner.calProb !== null) {
    reason += ` (modelo live: ${Math.round(winner.calProb * 100)}%)`;
  }
  if (allowed.length === 0 && winner.learn.reason) {
    reason += ` (${winner.learn.reason})`;
  } else if (avoidedNames.length > 0 && winner.cand.market !== avoidedNames[0]) {
    reason += " (alternativa escolhida pela aprendizagem recente).";
  } else if (winner.learn.adjustment >= 0.015) {
    reason += " (priorizado pela aprendizagem recente).";
  }

  return {
    label: winner.cand.label,
    market: winner.cand.market,
    reason,
    probability: winner.calProb,
  };
}

function buildLiveReading(
  match: MatchView,
  minute: number,
  score: string,
  liveOdds: { home: number; draw: number; away: number } | null,
  extras?: {
    eventBadge?: string;
    nextCallLabel?: string | null;
    nextCallReason?: string | null;
    liveForecast?: LiveForecast | null;
  }
): TelegramLiveReading {
  const hs = Number(match.homeScore ?? 0);
  const as = Number(match.awayScore ?? 0);
  const diff = hs - as;
  const totalGoals = hs + as;
  const fc = extras?.liveForecast ?? null;

  let trendLabel = "Jogo equilibrado";
  if (diff >= 2) trendLabel = `${match.home} controla com margem confortável`;
  else if (diff === 1) trendLabel = minute >= 70 ? `${match.home} em vantagem na reta final` : `${match.home} em vantagem`;
  else if (diff <= -2) trendLabel = `${match.away} controla com margem confortável`;
  else if (diff === -1) trendLabel = minute >= 70 ? `${match.away} em vantagem na reta final` : `${match.away} em vantagem`;
  else if (totalGoals === 0 && minute >= 60) trendLabel = "Ritmo fechado (tendência Under / Empate)";
  else if (totalGoals >= 2 && minute <= 60) trendLabel = "Jogo aberto (tendência de mais golos)";

  const confidenceLabel =
    fc && liveOdds
      ? "Dixon-Coles live + odds"
      : fc
        ? "Dixon-Coles live"
        : match.historicalMatches >= TELEGRAM_MIN_HISTORY && liveOdds
          ? "modelo + odds live"
          : "estado do jogo";

  const remainingFactor = minute > 0 ? Math.max(0.15, (95 - Math.min(90, minute)) / 90) : 0.7;
  const fcOver25 = fc?.markets.find((mk) => mk.name === "Over 2,5")?.probability;
  const fcBtts = fc?.markets.find((mk) => mk.name === "BTTS — Sim")?.probability;
  const liveOver25 =
    totalGoals >= 3
      ? 100
      : typeof fcOver25 === "number"
        ? Math.round(fcOver25 * 100)
        : Math.min(96, Math.max(8, (match.model.over25 * 100) * (0.45 + 0.55 * remainingFactor) + (totalGoals * 22)));
  const liveBtts =
    hs > 0 && as > 0
      ? 100
      : typeof fcBtts === "number"
        ? Math.round(fcBtts * 100)
        : Math.min(95, Math.max(8, (match.model.btts * 100) * (0.4 + 0.6 * remainingFactor) + (totalGoals > 0 ? 18 : 0)));

  return {
    matchId: match.id,
    league: match.league,
    match: `${match.home} vs ${match.away}`,
    minute,
    score,
    detail: match.detail,
    trendLabel,
    confidenceLabel,
    over25Pct: liveOver25,
    bttsPct: liveBtts,
    liveOdds,
    historicalMatches: match.historicalMatches,
    eventBadge: extras?.eventBadge,
    nextCallLabel: extras?.nextCallLabel ?? null,
    nextCallReason: extras?.nextCallReason ?? null,
    liveProbPct: fc
      ? {
          home: fc.probabilities.home * 100,
          draw: fc.probabilities.draw * 100,
          away: fc.probabilities.away * 100,
        }
      : null,
    remainingXg: fc ? fc.remainingXg : null,
    momentumNote: fc?.momentumNote ?? null,
    varFreezeAlert: Boolean(fc?.varFreezeAlert),
    trustGrade: fc?.liveTrustGrade,
  };
}

function utcYyyymmddOffset(daysOffset = 0): string {
  const now = new Date(Date.now() + daysOffset * 86_400_000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function todayUtcYyyymmdd(): string {
  return utcYyyymmddOffset(0);
}

function apiFootballKey(): string {
  return (process.env.API_FOOTBALL_KEY ?? process.env.APISPORTS_KEY ?? "").trim();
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

async function refreshApiFootballOdds(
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
async function backfillHistoricalResults(
  store: TelegramStore,
  options: { force?: boolean } = {}
): Promise<{ date: string; fetched: number; total: number; persisted: boolean; study?: AutonomousStudySnapshot }> {
  const lastCount = store.studyState?.totalMatches || store.lastScan?.historicalResults || 0;
  const isBootstrapping = lastCount < BACKFILL_BOOTSTRAP_TARGET;
  const cooldown = isBootstrapping ? BACKFILL_BOOTSTRAP_COOLDOWN_MS : BACKFILL_MATURE_COOLDOWN_MS;
  const lastBackfill = Date.parse(store.lastHistoryBackfillAt ?? "");
  if (!options.force && Number.isFinite(lastBackfill) && Date.now() - lastBackfill < cooldown) {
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
  const fetchedDates: string[] = [];
  try {
    for (const date of datesToFetch) {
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
      const sanitized = sanitizeHistoricalLedger([...existing, ...completed], 15_000);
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
  if (!process.env.DATABASE_URL?.trim()) return { matches, recovered: 0 };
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

async function loadWorkspaceHistoricalResults(): Promise<HistoricalMatchResult[]> {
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
      return results;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "telegram_historical_results_read_error",
          message: err instanceof Error ? err.message : String(err),
        })
      );
      return [];
    }
  }
  if (IS_SERVERLESS_VERCEL) return [];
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

async function loadFootballCandidatesAsync(store: TelegramStore): Promise<CandidateScanResult> {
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

/**
 * Executa um ciclo completo de envio pré-jogo (também invocável pelo scheduler interno do server.ts).
 */
export async function runScheduledPreMatchDigest(options?: {
  candidates?: TelegramAlertCandidate[];
  mode?: "digest" | "test" | "summary" | "slate";
}): Promise<{
  ok: boolean;
  sent: number;
  failed: number;
  picksIncluded: number;
  persistenceMode: PersistenceMode;
  source?: CandidateScanResult["source"];
  matchesScanned?: number;
  historyCount?: number;
  reason?: string;
  diagnostics?: CandidateScanDiagnostics;
}> {
  const persistenceMode = getPersistenceMode();
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    return {
      ok: false,
      sent: 0,
      failed: 0,
      picksIncluded: 0,
      persistenceMode,
      reason: "telegram_not_configured",
    };
  }

  const store = await hydrateStoreAsync();
  const targets = getTargetSubscribers(store, "pre");
  if (targets.length === 0) {
    return {
      ok: false,
      sent: 0,
      failed: 0,
      picksIncluded: 0,
      persistenceMode,
      reason: "no_recipients",
    };
  }

  const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  if (options?.mode === "test") {
    const e = escapeTelegramMarkdownV2;
    const msg = [
      `*${e("MARB0R0BETS · TESTE DE ALERTAS")}*`,
      e("Teste de ligação concluído. Esta mensagem confirma apenas o envio pelo Telegram; não confirma que existam jogos ou tips elegíveis."),
      appUrl ? `Abrir app: ${e(appUrl)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    let sent = 0;
    let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      const chatId = targets[i].chatId;
      const gate = canSendToChat(store.rateLimits, chatId);
      if (!gate.allowed) continue;
      if (i > 0) await sleep(1100);
      const r = await sendTelegramMessage(chatId, msg);
      if (r.ok) {
        recordChatSend(store.rateLimits, chatId);
        store.stats.sentCount += 1;
        sent += 1;
      } else {
        store.stats.failedCount += 1;
        store.stats.lastError = r.error ?? `HTTP ${r.status}`;
        failed += 1;
      }
    }
    await persistStoreAsync(store);
    return { ok: sent > 0, sent, failed, picksIncluded: 0, persistenceMode };
  }

  const historyBackfill = await backfillHistoricalResults(store);
  if (historyBackfill.persisted) {
    console.info(JSON.stringify({ event: "telegram_history_backfill", ...historyBackfill }));
  }

  const scanResult: CandidateScanResult =
    Array.isArray(options?.candidates) && options.candidates.length > 0
      ? {
          candidates: options.candidates,
          matches: [],
          source: "payload",
          historyCount: options.candidates.filter((c) => c.historicalMatches >= 30).length,
          matchesCount: options.candidates.length,
          diagnostics: lastDecisionScanDiagnostics,
        }
      : await loadFootballCandidatesAsync(store);

  const pool = scanResult.candidates;
  const qualityEligible = pool.filter((c) =>
    !c.degraded && c.grade !== "C" && c.historicalMatches >= TELEGRAM_MIN_HISTORY &&
    c.edge >= TELEGRAM_MIN_EDGE && c.expectedValue >= TELEGRAM_MIN_EV
  ).length;
  store.lastScan = {
    at: new Date().toISOString(),
    matchesScanned: scanResult.matchesCount,
    preMatchCount: scanResult.diagnostics.preMatchCount,
    historicalResults: scanResult.historyCount,
    rawCandidates: pool.length,
    qualityEligible,
    missingOdds: scanResult.diagnostics.missingOddsCount,
    invalidOdds: scanResult.diagnostics.invalidPriceCount,
    blockedReason: scanResult.diagnostics.blockedReason,
    result: "scan_completed",
  };
  console.info(JSON.stringify({
    event: "telegram_pre_match_scan",
    source: scanResult.source,
    matchesScanned: scanResult.matchesCount,
    historicalResults: scanResult.historyCount,
    rawCandidates: pool.length,
    decisionDiagnostics: scanResult.diagnostics,
    recipients: targets.length,
  }));
  const matchById = new Map<string, MatchView>();
  for (const m of scanResult.matches) matchById.set(m.id, m);

  // Settle any completed pre-live/live tracked picks (including overnight games) and update learning
  await settleTrackedPicks(store, scanResult.matches, { fetchYesterdayIfMissing: true, appUrl });

  const todayLisbon = lisbonDateKey();
  const lisbonClock = lisbonHourMinute();
  const todayReadingsAll = buildPreLiveReadings(scanResult.matches, {
    onlyLisbonDate: todayLisbon,
    study: store.studyState,
    learning: store.learning,
    trackedPicks: store.trackedPicks,
  });
  const targetReadingsAll =
    todayReadingsAll.length > 0
      ? todayReadingsAll
      : buildPreLiveReadings(scanResult.matches, {
          study: store.studyState,
          learning: store.learning,
          trackedPicks: store.trackedPicks,
        });
  const usingTodaySlate = todayReadingsAll.length > 0;

  // Send the FULL daily cartaz (00:01) listing ALL matches to monitor/bet for the Lisbon day
  const sendFullDailySlate = async (
    readings: TelegramPreLiveReading[],
    valueIds: string[],
    dateKey: string,
    force = false
  ): Promise<{ sent: number; failed: number }> => {
    if (!force && (readings.length === 0 || store.lastDailySlateDate === dateKey)) return { sent: 0, failed: 0 };
    const messages = formatFullDailySlateMessages({
      dateLabel: lisbonShortDateLabel(dateKey),
      readings,
      valueMatchIds: valueIds,
      studyMatchesCount: store.studyState?.totalMatches || scanResult.historyCount,
      studyQualityScore: store.studyState?.dataQualityScore,
      appUrl,
    });
    let sSent = 0;
    let sFailed = 0;
    for (const sub of targets) {
      for (const msgText of messages) {
        if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
        if (sSent > 0) await sleep(1100);
        const hr = await sendTelegramMessage(sub.chatId, msgText);
        if (hr.ok) {
          recordChatSend(store.rateLimits, sub.chatId);
          store.stats.sentCount += 1;
          sSent += 1;
        } else {
          store.stats.failedCount += 1;
          store.stats.lastError = hr.error ?? `HTTP ${hr.status}`;
          sFailed += 1;
        }
      }
    }
    if (sSent > 0 && !force) store.lastDailySlateDate = dateKey;
    return { sent: sSent, failed: sFailed };
  };

  // Send the 23:59 End-of-Day summary with every pick placed that Lisbon day + autonomous study update
  const sendDailySummary = async (dateKey: string, force = false): Promise<{ sent: number; failed: number }> => {
    if (!force && store.lastDailySummaryDate === dateKey) return { sent: 0, failed: 0 };
    const dayPicks = store.trackedPicks.filter((p) => lisbonDateKey(p.placedAt) === dateKey);
    const messages = formatDailySummaryAlert({
      dateLabel: lisbonShortDateLabel(dateKey),
      picks: dayPicks,
      study: store.studyState?.totalMatches
        ? {
            totalMatches: store.studyState.totalMatches,
            dataQualityScore: store.studyState.dataQualityScore,
            lastBackfillAdded: store.studyState.lastBackfillAdded,
            leaguesReadyCount: store.studyState.leaguesReadyCount,
            driftNote: store.studyState.driftNote,
            rollingBrier: store.studyState.rollingBrier,
          }
        : null,
      appUrl,
    });
    let sSent = 0;
    let sFailed = 0;
    for (const sub of targets) {
      const subPicks = dayPicks.filter((p) => p.chatId === sub.chatId);
      const subMsgs =
        subPicks.length === dayPicks.length
          ? messages
          : formatDailySummaryAlert({
              dateLabel: lisbonShortDateLabel(dateKey),
              picks: subPicks,
              study: store.studyState?.totalMatches
                ? {
                    totalMatches: store.studyState.totalMatches,
                    dataQualityScore: store.studyState.dataQualityScore,
                    lastBackfillAdded: store.studyState.lastBackfillAdded,
                    leaguesReadyCount: store.studyState.leaguesReadyCount,
                    driftNote: store.studyState.driftNote,
                    rollingBrier: store.studyState.rollingBrier,
                  }
                : null,
              appUrl,
            });
      for (const msgText of subMsgs) {
        if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
        if (sSent > 0) await sleep(1100);
        const sr = await sendTelegramMessage(sub.chatId, msgText);
        if (sr.ok) {
          recordChatSend(store.rateLimits, sub.chatId);
          store.stats.sentCount += 1;
          sSent += 1;
        } else {
          store.stats.failedCount += 1;
          store.stats.lastError = sr.error ?? `HTTP ${sr.status}`;
          sFailed += 1;
        }
      }
    }
    if (sSent > 0 && !force) store.lastDailySummaryDate = dateKey;
    return { sent: sSent, failed: sFailed };
  };

  if (options?.mode === "summary") {
    const resSummary = await sendDailySummary(todayLisbon, true);
    await persistStoreAsync(store);
    return {
      ok: resSummary.sent > 0,
      sent: resSummary.sent,
      failed: resSummary.failed,
      picksIncluded: store.trackedPicks.filter((p) => lisbonDateKey(p.placedAt) === todayLisbon).length,
      persistenceMode,
      reason: "daily_summary_sent",
    };
  }

  if (options?.mode === "slate") {
    const valIds = pool.filter((c) => !c.degraded).map((c) => c.matchId);
    const resSlate = await sendFullDailySlate(targetReadingsAll, valIds, todayLisbon, true);
    await persistStoreAsync(store);
    return {
      ok: resSlate.sent > 0,
      sent: resSlate.sent,
      failed: resSlate.failed,
      picksIncluded: targetReadingsAll.length,
      persistenceMode,
      reason: "daily_slate_sent",
    };
  }

  // Auto-trigger 23:59 End-of-Day Summary (window 23:55–23:59 Lisbon, or 00:00–00:09 for yesterday if cron arrived slightly late)
  const isEndOfDayWindow = lisbonClock.hour === 23 && lisbonClock.minute >= 55;
  const isLateMidnightCatchup = lisbonClock.hour === 0 && lisbonClock.minute <= 9;
  if (isEndOfDayWindow) {
    await sendDailySummary(todayLisbon, false);
  } else if (isLateMidnightCatchup) {
    const yesterdayLisbon = lisbonDateOffsetKey(-1);
    await sendDailySummary(yesterdayLisbon, false);
  }

  const maybeSendDailyHeader = async (_totalGames: number, _valueCount: number) => {
    if (!usingTodaySlate || targetReadingsAll.length === 0 || store.lastDailySlateDate === todayLisbon) return;
    await sendFullDailySlate(targetReadingsAll, pool.filter((c) => !c.degraded).map((c) => c.matchId), todayLisbon, false);
  };

  const sendRadarCards = async (radarList: TelegramPreLiveReading[]) => {
    let rSent = 0;
    let rFailed = 0;
    const batch = radarList.slice(0, DAILY_SLATE_BATCH_SIZE);
    const cards: Array<{ reading: TelegramPreLiveReading; match?: MatchView; text: string }> = [];
    for (const r of batch) {
      const m = matchById.get(r.matchId);
      const ctx = m ? await fetchTelegramRichContext(m) : undefined;
      cards.push({
        reading: r,
        match: m,
        text: formatPreLiveReadingCard({ ...r, context: ctx }, { appUrl }),
      });
    }
    const tsNow = Date.now();
    for (const sub of targets) {
      for (const card of cards) {
        if (hasActiveTrackedPickForMatch(store.trackedPicks, card.reading.matchId, sub.chatId, "pre")) continue;
        if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
        if (rSent > 0) await sleep(1100);
        const resp = await sendTelegramMessage(sub.chatId, card.text);
        if (resp.ok) {
          recordChatSend(store.rateLimits, sub.chatId);
          store.stats.sentCount += 1;
          store.stats.lastDigestAt = new Date().toISOString();
          rSent += 1;
          store.sentKeys[computeAlertDedupeKey("pre", card.reading.matchId, "radar")] = tsNow;
          if (card.match) {
            const pickId = `radar:${card.reading.matchId}:${sub.chatId}`;
            const marketCode = inferMarketCodeFromReading(card.reading.pickLabel, card.match.home, card.match.away);
            const emittedAt = new Date(tsNow).toISOString();
            const auditRec = createPredictionAuditRecord({
              pickId,
              matchId: card.reading.matchId,
              leagueId: card.match.leagueId,
              league: card.reading.league,
              home: card.match.home,
              away: card.match.away,
              phase: "pre",
              market: marketCode,
              selection: card.reading.pickLabel,
              odds: card.reading.odd,
              fairOddsProb: card.reading.fairProbPct / 100,
              modelProb: card.reading.modelProbPct / 100,
              calibratedProb: card.reading.modelProbPct / 100,
              historicalMatches: card.match.historicalMatches,
              innovationScore: card.reading.innovationScore ?? null,
              emittedAt,
              kickoff: card.match.kickoff,
              odds1x2: card.match.odds,
              agentSnapshot: card.reading.agentSnapshot as Partial<Record<QuantFamily, number>> | undefined,
            });
            store.predictionAudit = appendAuditRecord(store.predictionAudit, auditRec);
            pushTrackedPickUnique(store, {
              id: pickId,
              chatId: sub.chatId,
              messageId: resp.messageId ?? null,
              matchId: card.reading.matchId,
              leagueId: card.match.leagueId,
              league: card.reading.league,
              home: card.match.home,
              away: card.match.away,
              market: marketCode,
              selection: card.reading.pickLabel,
              odds: card.reading.odd,
              probability: Number((card.reading.modelProbPct / 100).toFixed(4)),
              fairOddsProb: Number((card.reading.fairProbPct / 100).toFixed(4)),
              agentSnapshot: card.reading.agentSnapshot,
              auditId: auditRec.auditId,
              innovationScore: card.reading.innovationScore ?? null,
              stakeUnits: null,
              placedAt: emittedAt,
              placedPhase: "pre",
              placedMinute: null,
              placedScore: null,
              settledAt: null,
              outcome: null,
            });
          }
        } else {
          store.stats.failedCount += 1;
          store.stats.lastError = resp.error ?? `HTTP ${resp.status}`;
          rFailed += 1;
        }
      }
    }
    return { sent: rSent, failed: rFailed, count: cards.length };
  };

  if (pool.length === 0) {
    const radarFresh = targetReadingsAll.filter((r) => !store.sentKeys[computeAlertDedupeKey("pre", r.matchId, "radar")]);
    if (radarFresh.length > 0) {
      await maybeSendDailyHeader(targetReadingsAll.length, 0);
      const rr = await sendRadarCards(radarFresh);
      store.lastScan!.result = rr.sent > 0 ? "pre_live_radar_sent" : "radar_rate_limited";
      await persistStoreAsync(store);
      return {
        ok: true,
        sent: rr.sent,
        failed: rr.failed,
        picksIncluded: rr.sent > 0 ? rr.count : 0,
        persistenceMode,
        source: scanResult.source,
        matchesScanned: scanResult.matchesCount,
        historyCount: scanResult.historyCount,
        diagnostics: scanResult.diagnostics,
        ...(rr.sent > 0 ? { reason: "pre_live_radar_sent" } : {}),
      };
    }

    store.lastScan!.result = scanResult.historyCount === 0
      ? "no_candidates_historical_results_missing"
      : "no_candidates_after_quality_gates";
    if (targetReadingsAll.length === 0) {
      await sendNoPickSupervisorReport(store, targets, {
        matches: scanResult.matchesCount,
        history: scanResult.historyCount,
        candidates: pool,
        diagnostics: scanResult.diagnostics,
        reason: scanResult.historyCount === 0 ? "Histórico ainda vazio; recolha automática em curso." : "Sem jogos pré-jogo com odds disponíveis neste ciclo.",
      });
    }
    await persistStoreAsync(store);
    return {
      ok: true,
      sent: 0,
      failed: 0,
      picksIncluded: 0,
      persistenceMode,
      source: scanResult.source,
      matchesScanned: scanResult.matchesCount,
      historyCount: scanResult.historyCount,
      diagnostics: scanResult.diagnostics,
      reason: scanResult.historyCount === 0
        ? "no_candidates_historical_results_missing"
        : "no_candidates_after_quality_gates",
    };
  }

  let sent = 0;
  let failed = 0;
  let maxPicksIncluded = 0;
  const newlySentKeys = new Set<string>();
  const sentValueMatchIds = new Set<string>();
  const nowTs = Date.now();
  const contextCache = new Map<string, TelegramRichContext>();

  const passesLearnedPreEdge = (p: TelegramAlertCandidate): boolean => {
    const learn = getLearningScoreAdjustment(store.learning, p.league, p.market, "pre");
    const boost = getLearnedMinEdgeBoost(store.learning, p.league, p.market);
    if (learn.avoid && p.edge < TELEGRAM_MIN_EDGE + 0.05) return false;
    return p.edge >= TELEGRAM_MIN_EDGE + boost;
  };

  const totalValueEligible = filterAlertCandidates(pool, {
    minEv: TELEGRAM_MIN_EV,
    minEdge: TELEGRAM_MIN_EDGE,
    minHistoricalMatches: TELEGRAM_MIN_HISTORY,
    maxPicks: 10,
  }).filter(passesLearnedPreEdge).length;
  if (targetReadingsAll.length > 0) {
    await maybeSendDailyHeader(targetReadingsAll.length, totalValueEligible);
  }

  for (let i = 0; i < targets.length; i++) {
    const sub = targets[i];
    const filtered = filterAlertCandidates(pool, {
      minEv: Math.max(TELEGRAM_MIN_EV, sub.minEv),
      minEdge: TELEGRAM_MIN_EDGE,
      minHistoricalMatches: TELEGRAM_MIN_HISTORY,
      maxPicks: DAILY_SLATE_BATCH_SIZE * 2,
      sentKeys: store.sentKeys,
      allowedLeagues: sub.leagues.length > 0 ? sub.leagues : undefined,
    })
      .filter((p) => passesLearnedPreEdge(p) && !hasActiveTrackedPickForMatch(store.trackedPicks, p.matchId, sub.chatId, "pre"))
      .slice(0, DAILY_SLATE_BATCH_SIZE);
    if (filtered.length === 0) continue;

    let subSentCount = 0;
    for (const p of filtered) {
      if (hasActiveTrackedPickForMatch(store.trackedPicks, p.matchId, sub.chatId, "pre")) continue;
      if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
      const match = matchById.get(p.matchId);
      const readingMatch = targetReadingsAll.find((rd) => rd.matchId === p.matchId);
      const abstention = shouldAbstainFromPick(store.proAgents, {
        modelProb: p.probability,
        fairOddsProb: p.odds > 1.01 ? 1 / p.odds : null,
        familyProbs: readingMatch?.agentSnapshot as Partial<Record<QuantFamily, number>> | undefined,
        driftScore: store.studyState.driftScore,
        historicalMatches: p.historicalMatches,
        uncertaintyBoost: readingMatch?.uncertaintyBoost ?? 0,
        edge: p.edge,
      });
      if (abstention.abstain) {
        if (match) {
          const absRec = createPredictionAuditRecord({
            pickId: `abstain:pre:${p.matchId}:${p.market}:${sub.chatId}`,
            matchId: p.matchId,
            leagueId: match.leagueId,
            league: p.league,
            home: match.home,
            away: match.away,
            phase: "pre",
            market: p.market,
            selection: `${p.selection} (${p.market})`,
            odds: p.odds,
            fairOddsProb: p.odds > 1.01 ? 1 / p.odds : null,
            modelProb: p.probability,
            edge: p.edge,
            ev: p.expectedValue,
            historicalMatches: p.historicalMatches,
            kickoff: match.kickoff,
            odds1x2: match.odds,
            agentSnapshot: readingMatch?.agentSnapshot as Partial<Record<QuantFamily, number>> | undefined,
            abstained: true,
            abstainReason: abstention.reasons.join("; ") || "Risco agregado elevado",
          });
          store.predictionAudit = appendAuditRecord(store.predictionAudit, absRec);
        }
        continue;
      }
      let ctx = contextCache.get(p.matchId);
      if (!ctx && match) {
        ctx = await fetchTelegramRichContext(match);
        contextCache.set(p.matchId, ctx);
      }
      if (sent > 0) await sleep(1100);
      const cardText = formatSinglePickCard(
        { ...p, book: p.book ?? match?.book ?? ctx?.book ?? null, context: ctx },
        { appUrl }
      );
      const r = await sendTelegramMessage(sub.chatId, cardText);
      if (r.ok) {
        recordChatSend(store.rateLimits, sub.chatId);
        store.stats.sentCount += 1;
        store.stats.lastDigestAt = new Date().toISOString();
        sent += 1;
        subSentCount += 1;
        sentValueMatchIds.add(p.matchId);
        newlySentKeys.add(computeAlertDedupeKey("pre", p.matchId || p.pickId, p.market));
        store.sentKeys[computeAlertDedupeKey("pre", p.matchId, "radar")] = nowTs;
        if (match) {
          const pickId = `pre:${p.matchId}:${p.market}:${sub.chatId}`;
          const emittedAt = new Date(nowTs).toISOString();
          const fairProb = p.odds > 1.01 ? 1 / p.odds : null;
          const snap = (readingMatch?.agentSnapshot as Partial<Record<QuantFamily, number>> | undefined) ?? undefined;
          const auditRec = createPredictionAuditRecord({
            pickId,
            matchId: p.matchId,
            leagueId: match.leagueId,
            league: p.league,
            home: match.home,
            away: match.away,
            phase: "pre",
            market: p.market,
            selection: `${p.selection} (${p.market})`,
            odds: p.odds,
            fairOddsProb: fairProb,
            modelProb: p.probability,
            calibratedProb: p.probability,
            edge: p.edge,
            ev: p.expectedValue,
            historicalMatches: p.historicalMatches,
            innovationScore: readingMatch?.innovationScore ?? null,
            emittedAt,
            kickoff: match.kickoff,
            odds1x2: match.odds,
            agentSnapshot: snap,
          });
          store.predictionAudit = appendAuditRecord(store.predictionAudit, auditRec);
          pushTrackedPickUnique(store, {
            id: pickId,
            chatId: sub.chatId,
            messageId: r.messageId ?? null,
            matchId: p.matchId,
            leagueId: match.leagueId,
            league: p.league,
            home: match.home,
            away: match.away,
            market: p.market,
            selection: `${p.selection} (${p.market})`,
            odds: p.odds,
            probability: Number(p.probability.toFixed(4)),
            fairOddsProb: fairProb ? Number(fairProb.toFixed(4)) : null,
            agentSnapshot: snap,
            auditId: auditRec.auditId,
            innovationScore: readingMatch?.innovationScore ?? null,
            stakeUnits: computeQuarterKellyForTracking(p.probability, p.odds),
            placedAt: emittedAt,
            placedPhase: "pre",
            placedMinute: null,
            placedScore: null,
            settledAt: null,
            outcome: null,
          });
        }
      } else {
        store.stats.failedCount += 1;
        store.stats.lastError = r.error ?? `HTTP ${r.status}`;
        failed += 1;
      }
    }
    maxPicksIncluded = Math.max(maxPicksIncluded, subSentCount);
  }

  for (const k of newlySentKeys) store.sentKeys[k] = nowTs;

  // Send honest pre-live cards for ALL remaining unseen games of the day (up to batch limit per cycle)
  const remainingSlots = Math.max(0, DAILY_SLATE_BATCH_SIZE - sent);
  if (remainingSlots > 0) {
    const radarFresh = targetReadingsAll
      .filter((r) => !sentValueMatchIds.has(r.matchId) && !store.sentKeys[computeAlertDedupeKey("pre", r.matchId, "radar")])
      .slice(0, remainingSlots);
    if (radarFresh.length > 0) {
      const rr = await sendRadarCards(radarFresh);
      sent += rr.sent;
      failed += rr.failed;
      maxPicksIncluded = Math.max(maxPicksIncluded, rr.sent > 0 ? rr.count : 0);
    }
  }

  store.lastScan!.result = sent > 0
    ? (newlySentKeys.size > 0 ? "tips_sent" : "pre_live_radar_sent")
    : "no_new_picks_passing_gates";
  if (sent === 0 && scanResult.matches.filter((m) => m.phase === "pre" && m.odds).length === 0) {
    await sendNoPickSupervisorReport(store, targets, {
      matches: scanResult.matchesCount,
      history: scanResult.historyCount,
      candidates: pool,
      diagnostics: scanResult.diagnostics,
      reason: "Sem jogos pré-jogo com odds disponíveis neste ciclo.",
    });
  }
  await persistStoreAsync(store);

  return {
    ok: true,
    sent,
    failed,
    picksIncluded: maxPicksIncluded,
    persistenceMode,
    source: scanResult.source,
    matchesScanned: scanResult.matchesCount,
    historyCount: scanResult.historyCount,
    diagnostics: scanResult.diagnostics,
    ...(sent === 0 && maxPicksIncluded === 0 ? { reason: "no_new_picks_passing_gates" } : {}),
  };
}

async function handleStatus(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthorizedUiOrCron(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  const store = await hydrateStoreAsync();
  const tokenSet = Boolean((process.env.TELEGRAM_BOT_TOKEN ?? "").trim());
  const defaultChatCount = getDefaultChatIds().length;
  const activeSubs = getTargetSubscribers(store, "pre").length;
  return res.status(200).json({
    configured: tokenSet && (defaultChatCount > 0 || activeSubs > 0),
    botTokenConfigured: tokenSet,
    defaultChatConfigured: defaultChatCount > 0,
    webhookSecretConfigured: Boolean((process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim()),
    cronSecretConfigured: Boolean((process.env.CRON_SECRET ?? "").trim()),
    persistenceMode: getPersistenceMode(),
    activeSubscribersCount: activeSubs,
    dedupedKeysCount: Object.keys(store.sentKeys).length,
    lastScan: store.lastScan,
    lastNoPickReportAt: store.lastNoPickReportAt,
    apiFootball: {
      keyConfigured: Boolean(apiFootballKey()),
      requestsToday: store.apiFootball.requestCount,
      remaining: store.apiFootball.remaining,
      preOddsAvailable: store.apiFootball.preOdds.length,
      liveOddsAvailable: store.apiFootball.liveOdds.length,
      preFetchedAt: store.apiFootball.preFetchedAt,
      liveFetchedAt: store.apiFootball.liveFetchedAt,
      lastError: store.apiFootball.lastError,
      lastRequest: store.apiFootball.lastRequest,
    },
    stats: store.stats,
    lastDailySlateDate: store.lastDailySlateDate,
    lastDailySummaryDate: store.lastDailySummaryDate,
    study: {
      updatedAt: store.studyState.updatedAt,
      totalMatches: store.studyState.totalMatches,
      dateSpanDays: store.studyState.dateSpanDays,
      leaguesReadyCount: store.studyState.leaguesReadyCount,
      dataQualityScore: store.studyState.dataQualityScore,
      driftScore: store.studyState.driftScore,
      driftNote: store.studyState.driftNote,
      rollingBrier: store.studyState.rollingBrier,
      rollingLogLoss: store.studyState.rollingLogLoss,
      lastBackfillAdded: store.studyState.lastBackfillAdded,
      quantLab: store.studyState.quantLab
        ? {
            winnerModel: store.studyState.quantLab.winnerModel,
            recommendedTemperature: store.studyState.quantLab.recommendedTemperature,
            walkForwardEvaluated: store.studyState.quantLab.walkForwardEvaluated,
          }
        : null,
    },
    audit: (() => {
      const summary = summarizePredictionAuditArchive(store.predictionAudit ?? []);
      return {
        integrityScore: summary.integrityScore,
        totalRecords: summary.totalRecords,
        settledRecords: summary.settledRecords,
        abstainedRecords: summary.abstainedRecords,
        withAgentSnapshotPct: summary.withAgentSnapshotPct,
        totalErrorsAnalyzed: store.proAgents.totalErrorsAnalyzed ?? 0,
        abstentionThreshold: store.proAgents.abstentionThreshold ?? 0,
      };
    })(),
  });
}

async function handleAudit(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthorizedUiOrCron(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  const store = await hydrateStoreAsync();
  const summary = summarizePredictionAuditArchive(store.predictionAudit ?? []);
  return res.status(200).json({
    ok: true,
    persistenceMode: getPersistenceMode(),
    integrity: summary,
    quantLab: store.studyState.quantLab ?? null,
    errorLearning: {
      totalErrorsAnalyzed: store.proAgents.totalErrorsAnalyzed ?? 0,
      abstentionThreshold: store.proAgents.abstentionThreshold ?? 0,
      families: ALL_AGENT_FAMILIES.map((fam) => ({
        family: fam,
        ...store.proAgents.families[fam],
      })),
      latestLessons: (store.proAgents.errorLessons ?? []).slice(-15).reverse(),
    },
    recentRecords: (store.predictionAudit ?? []).slice(-20).reverse(),
  });
}

async function handleDispatch(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST" && req.method !== "GET") {
    return sendMethodNotAllowed(res, "GET, POST");
  }
  const ip = getClientAddress(req);
  const rl = checkRateLimit(`tg-dispatch:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfter));
    return res.status(429).json({ error: "rate_limited" });
  }
  if (!isAuthorizedUiOrCron(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  if (req.method === "POST" && !isAuthorizedCron(req) && !requireSameOrigin(req, res)) {
    return;
  }

  const body = req.method === "POST" ? parseJsonBody(req) : null;
  const rawMode = String(body?.mode ?? "");
  const mode: "digest" | "test" | "summary" | "slate" =
    rawMode === "test" || rawMode === "summary" || rawMode === "slate" ? rawMode : "digest";
  const candidates = Array.isArray(body?.candidates)
    ? (body.candidates as TelegramAlertCandidate[])
    : undefined;

  const result = await runScheduledPreMatchDigest({ mode, candidates });
  res.setHeader("Cache-Control", "no-store");
  return res.status(result.reason === "telegram_not_configured" ? 503 : 200).json(result);
}

async function handleStudy(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return sendMethodNotAllowed(res, "GET, POST");
  }
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthorizedUiOrCron(req)) return res.status(401).json({ error: "unauthorized" });
  if (req.method === "POST" && !isAuthorizedCron(req) && !requireSameOrigin(req, res)) return;
  const store = await hydrateStoreAsync();
  if (req.method === "POST") {
    const syncRes = await backfillHistoricalResults(store, { force: true });
    return res.status(200).json({ ok: true, ...syncRes });
  }
  return res.status(200).json({
    ok: true,
    persistenceMode: getPersistenceMode(),
    study: store.studyState,
  });
}


export async function runScheduledLiveScan() {
  const persistenceMode = getPersistenceMode();
  if (!(process.env.TELEGRAM_BOT_TOKEN ?? "").trim()) return { ok:false, scanned:0, scoreChanges:0, oddsMoves:0, sent:0, failed:0, persistenceMode, reason:"telegram_not_configured" };
  const store = await hydrateStoreAsync();
  const targets = getTargetSubscribers(store, "live");
  if (!targets.length) return { ok:true, scanned:0, scoreChanges:0, oddsMoves:0, sent:0, failed:0, persistenceMode, reason:"no_live_subscribers" };
  const board = await fetchFootballBoardByDateDirect(todayUtcYyyymmdd(), await loadWorkspaceHistoricalResults(), {
    leagueIds: PRIORITY_LEAGUE_IDS,
    workers: 2,
    pauseMs: 50,
  });
  if (board.feedStatus === "unavailable" || !board.matches.length) return { ok:false, scanned:0, scoreChanges:0, oddsMoves:0, sent:0, failed:0, persistenceMode, reason:"football_feed_unavailable" };
  const now = Date.now(), appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  let scoreChanges = 0, oddsMoves = 0, sent = 0, failed = 0, liveCardsSent = 0;

  // Settle FIRST so any newly hit GREEN/RED immediately updates learning & unlocks the match
  const settlement = await settleTrackedPicks(store, board.matches, { fetchYesterdayIfMissing: true, appUrl });
  sent += settlement.settled;

  const live = board.matches.filter(m => m.phase === "in");
  const liveRefresh = live.length > 0
    ? await refreshApiFootballOdds(store, "live")
    : { refreshed: false, count: store.apiFootball.liveOdds.length, reason: "no_live_fixtures" };
  for (const match of live) {
    const hs = Number(match.homeScore ?? 0);
    const as = Number(match.awayScore ?? 0);
    const score = `${hs}-${as}`;
    const previous = store.liveSnapshots[match.id];
    const minuteMatch = match.detail.match(/(?:^|\D)(\d{1,3})(?:\s*(?:\+|′|')|(?:st|nd|rd|th)\s*minute)/i);
    const minute = minuteMatch ? Math.min(130, Number(minuteMatch[1])) : 0;
    // Only use API-Football in-play odds here. Never reuse ESPN closing prices as live odds.
    const liveOdds = matchApiFootballOdds(match, store.apiFootball.liveOdds)?.odds ?? null;

    let cachedCtx: TelegramRichContext | null = null;
    const ensureLiveCtx = async () => {
      if (!cachedCtx) cachedCtx = await fetchTelegramRichContext(match);
      return cachedCtx;
    };

    const sendReactiveLiveCard = async (params: {
      dedupeKey: string;
      eventBadge: string;
      trigger: "kickoff" | "goal" | "red_card" | "2h";
      scorerName?: string | null;
      redTeamName?: string | null;
      advTeamName?: string | null;
    }) => {
      if (liveCardsSent >= LIVE_CARDS_BATCH_SIZE || store.sentKeys[params.dedupeKey]) return;
      // Strict single-active-pick rule: never send a new live call while this match still has an open live pick
      const eligibleTargets = targets.filter(
        (sub) => !hasActiveTrackedPickForMatch(store.trackedPicks, match.id, sub.chatId, "in")
      );
      if (eligibleTargets.length === 0) return;
      const liveCtx = await ensureLiveCtx();
      const liveForecast = computeLiveForecastSafe(match, liveCtx);
      const nextCall = buildNextLiveCall({
        match,
        minute,
        homeScore: hs,
        awayScore: as,
        liveCtx,
        liveForecast,
        trigger: params.trigger,
        scorerName: params.scorerName,
        redTeamName: params.redTeamName,
        advTeamName: params.advTeamName,
        learning: store.learning,
      });
      const reading = {
        ...buildLiveReading(match, minute, score, liveOdds, {
          eventBadge: params.eventBadge,
          nextCallLabel: nextCall.label,
          nextCallReason: nextCall.reason,
          liveForecast,
        }),
        context: liveCtx,
      };
      const text = formatLiveReadingAlert(reading, appUrl);
      let eventSent = 0;
      for (const sub of eligibleTargets) {
        if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
        if (sent > 0) await sleep(1100);
        const r = await sendTelegramMessage(sub.chatId, text);
        if (r.ok) {
          recordChatSend(store.rateLimits, sub.chatId);
          store.stats.sentCount++;
          store.stats.lastLiveAt = new Date().toISOString();
          sent++;
          liveCardsSent++;
          eventSent++;
          if (nextCall.market) {
            const pickId = `livecall:${match.id}:${params.trigger}:${score}:${minute}:${sub.chatId}`;
            const liveOdd = liveOdds ? (nextCall.market === "1" ? liveOdds.home : nextCall.market === "2" ? liveOdds.away : 1.0) : 1.0;
            const emittedAt = new Date(now).toISOString();
            const liveProb = nextCall.probability ?? 0.55;
            const liveAudit = createPredictionAuditRecord({
              pickId,
              matchId: match.id,
              leagueId: match.leagueId,
              league: match.league,
              home: match.home,
              away: match.away,
              phase: "in",
              market: nextCall.market,
              selection: `${match.home} vs ${match.away} · ${nextCall.label}`,
              odds: liveOdd,
              modelProb: liveProb,
              historicalMatches: match.historicalMatches,
              emittedAt,
              kickoff: match.kickoff,
              agentSnapshot: { ao_vivo: liveProb, mercado: liveOdd > 1.01 ? 1 / liveOdd : liveProb, forca_xg: match.model.over25 },
            });
            store.predictionAudit = appendAuditRecord(store.predictionAudit, liveAudit);
            pushTrackedPickUnique(store, {
              id: pickId,
              chatId: sub.chatId,
              messageId: r.messageId ?? null,
              matchId: match.id,
              leagueId: match.leagueId,
              league: match.league,
              home: match.home,
              away: match.away,
              market: nextCall.market,
              selection: `${match.home} vs ${match.away} · ${nextCall.label}`,
              odds: liveOdd,
              probability: nextCall.probability ?? null,
              agentSnapshot: liveAudit.agentSnapshot,
              auditId: liveAudit.auditId,
              stakeUnits: null,
              placedAt: emittedAt,
              placedPhase: "in",
              placedMinute: minute || null,
              placedScore: score,
              settledAt: null,
              outcome: null,
            });
          }
        } else {
          store.stats.failedCount++;
          store.stats.lastError = r.error ?? "Telegram HTTP " + r.status;
          failed++;
        }
      }
      if (eventSent > 0) store.sentKeys[params.dedupeKey] = now;
    };

    // 1. Kickoff -> Live transition card
    if (!previous || previous.phase === "pre") {
      await sendReactiveLiveCard({
        dedupeKey: computeAlertDedupeKey("live", `${match.id}:kickoff`, "start"),
        eventBadge: "AO VIVO · PONTAPÉ DE SAÍDA",
        trigger: "kickoff",
      });
    }

    // 2. Goal / score change -> Instant goal + next-event prognostic card
    if (previous && previous.score !== score) {
      scoreChanges++;
      const prevH = typeof previous.homeScore === "number" ? previous.homeScore : Number(previous.score.split("-")[0] ?? 0);
      const prevA = typeof previous.awayScore === "number" ? previous.awayScore : Number(previous.score.split("-")[1] ?? 0);
      const scorerName = hs > prevH ? match.home : as > prevA ? match.away : null;
      await sendReactiveLiveCard({
        dedupeKey: computeAlertDedupeKey("live", `${match.id}:score:${score}`, "goal"),
        eventBadge: scorerName ? `GOLO · ${scorerName.toUpperCase()} MARCOU` : "GOLO · RESULTADO ALTERADO",
        trigger: "goal",
        scorerName,
      });
    }

    // 3. Red card / important live event detection from ESPN summary boxscore
    let currentRedCards = previous?.redCards ?? null;
    if (liveCardsSent < LIVE_CARDS_BATCH_SIZE) {
      const ctxForRed = await ensureLiveCtx();
      const parsedRed = parseRedCardsFromContext(ctxForRed);
      if (parsedRed) {
        if (
          previous?.redCards &&
          (parsedRed.home > previous.redCards.home || parsedRed.away > previous.redCards.away)
        ) {
          const homeRed = parsedRed.home > previous.redCards.home;
          await sendReactiveLiveCard({
            dedupeKey: computeAlertDedupeKey("live", `${match.id}:red:${parsedRed.home}-${parsedRed.away}`, "red"),
            eventBadge: `EXPULSÃO · ${homeRed ? match.home.toUpperCase() : match.away.toUpperCase()}`,
            trigger: "red_card",
            redTeamName: homeRed ? match.home : match.away,
            advTeamName: homeRed ? match.away : match.home,
          });
        }
        currentRedCards = parsedRed;
      }
    }

    // 4. Live API-Football odds value edge alert (only when real in-play odds exist & move >= 5%)
    if (previous?.odds && liveOdds) {
      const sides = ["home", "draw", "away"] as const;
      const sideLabels = { home: match.home, draw: "Empate", away: match.away };
      for (const side of sides) {
        const oldOdd = previous.odds[side];
        const newOdd = liveOdds[side];
        if (!Number.isFinite(oldOdd) || oldOdd <= 1 || !Number.isFinite(newOdd) || newOdd <= 1) continue;
        if (Math.abs((newOdd - oldOdd) / oldOdd) < 0.05) continue;
        oddsMoves++;
        if (match.historicalMatches < TELEGRAM_MIN_HISTORY) continue;
        const liveCtx = await ensureLiveCtx();
        const liveForecast = computeLiveForecastSafe(match, liveCtx);
        // Never compare pre-match modelRaw against live in-play odds! Freeze during VAR or desync.
        if (!liveForecast || liveForecast.varFreezeAlert || liveForecast.scoreReconciled === false) continue;
        const sideMarket = side === "home" ? "1" : side === "draw" ? "X" : "2";
        const bias = getCalibratedProbabilityBias(store.learning, match.league, sideMarket, "in");
        const modelProb = Math.max(0.01, Math.min(0.99, liveForecast.probabilities[side] - bias));
        const shinLive = shinFairProbabilities([liveOdds.home, liveOdds.draw, liveOdds.away]);
        const shinLiveEdge = modelProb - shinLive[side];
        const evaluation = evaluateLiveOddsMovement({
          eventId: `${match.id}:${side}`,
          matchId: match.id,
          match: `${match.home} vs ${match.away}`,
          league: match.league,
          minute,
          score,
          market: "1X2",
          selection: sideLabels[side],
          modelProb,
          oldOdds: oldOdd,
          newOdds: newOdd,
          minEdge: TELEGRAM_MIN_EDGE,
          minEv: TELEGRAM_MIN_EV,
        });
        if (!evaluation.shouldAlert) continue;
        const edgeBoost = getLearnedMinEdgeBoost(store.learning, match.league, sideMarket);
        if (shinLiveEdge < TELEGRAM_MIN_EDGE + edgeBoost) continue;
        const dedupeKey = computeAlertDedupeKey("live", `${match.id}:value:${side}`, "1X2");
        if (store.sentKeys[dedupeKey]) continue;
        const eligibleLiveTargets = targets.filter(
          (sub) =>
            evaluation.newEv >= sub.minEv &&
            !hasActiveTrackedPickForMatch(store.trackedPicks, match.id, sub.chatId, "in")
        );
        if (eligibleLiveTargets.length === 0) continue;
        const alertText = formatLiveEdgeAlert(
          {
            eventId: `${match.id}:${side}`,
            matchId: match.id,
            match: `${match.home} vs ${match.away}`,
            league: match.league,
            minute,
            score,
            market: "1X2",
            selection: sideLabels[side],
            modelProb,
            oldOdds: oldOdd,
            newOdds: newOdd,
            context: liveCtx,
          },
          { ...evaluation, edge: shinLiveEdge },
          appUrl
        );
        let liveAlertSent = 0;
        for (const sub of eligibleLiveTargets) {
          if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
          if (sent > 0) await sleep(1100);
          const r = await sendTelegramMessage(sub.chatId, alertText);
          if (r.ok) {
            recordChatSend(store.rateLimits, sub.chatId);
            store.stats.sentCount++;
            store.stats.lastLiveAt = new Date().toISOString();
            sent++;
            liveCardsSent++;
            liveAlertSent++;
            const pickId = `live:${match.id}:${side}:${sub.chatId}`;
            const emittedAt = new Date(now).toISOString();
            const liveSnap: Partial<Record<QuantFamily, number>> = {
              ao_vivo: Number(modelProb.toFixed(4)),
              mercado: Number(shinLive[side].toFixed(4)),
              forca_xg: Number(match.modelRaw[side].toFixed(4)),
            };
            const liveAudit = createPredictionAuditRecord({
              pickId,
              matchId: match.id,
              leagueId: match.leagueId,
              league: match.league,
              home: match.home,
              away: match.away,
              phase: "in",
              market: sideMarket,
              selection: sideLabels[side],
              odds: newOdd,
              fairOddsProb: shinLive[side],
              modelProb,
              calibratedProb: modelProb,
              edge: shinLiveEdge,
              ev: evaluation.newEv,
              historicalMatches: match.historicalMatches,
              emittedAt,
              kickoff: match.kickoff,
              odds1x2: liveOdds,
              agentSnapshot: liveSnap,
            });
            store.predictionAudit = appendAuditRecord(store.predictionAudit, liveAudit);
            pushTrackedPickUnique(store, {
              id: pickId,
              chatId: sub.chatId,
              messageId: r.messageId ?? null,
              matchId: match.id,
              leagueId: match.leagueId,
              league: match.league,
              home: match.home,
              away: match.away,
              market: sideMarket,
              selection: sideLabels[side],
              odds: newOdd,
              probability: Number(modelProb.toFixed(4)),
              fairOddsProb: Number(shinLive[side].toFixed(4)),
              agentSnapshot: liveSnap,
              auditId: liveAudit.auditId,
              stakeUnits: computeQuarterKellyForTracking(modelProb, newOdd),
              placedAt: emittedAt,
              placedPhase: "in",
              placedMinute: minute || null,
              placedScore: score,
              settledAt: null,
              outcome: null,
            });
          } else {
            store.stats.failedCount++;
            store.stats.lastError = r.error ?? "Telegram HTTP " + r.status;
            failed++;
          }
        }
        if (liveAlertSent > 0) store.sentKeys[dedupeKey] = now;
      }
    }

    // 5. Second-half tactical prognostic update (46'-78', once per match)
    if (minute >= 46 && minute <= 78) {
      await sendReactiveLiveCard({
        dedupeKey: computeAlertDedupeKey("live", `${match.id}:read-2h`, "reading"),
        eventBadge: "AO VIVO · LEITURA DA 2.ª PARTE",
        trigger: "2h",
      });
    }

    store.liveSnapshots[match.id] = {
      score,
      homeScore: hs,
      awayScore: as,
      phase: "in",
      redCards: currentRedCards,
      odds: liveOdds,
      updatedAt: now,
    };
  }
  const active=new Set(live.map(m=>m.id));
  for (const [id,snapshot] of Object.entries(store.liveSnapshots)) if (!active.has(id) && now-snapshot.updatedAt>86400000) delete store.liveSnapshots[id];

  await persistStoreAsync(store);
  return {
    ok:true,scanned:live.length,scoreChanges,oddsMoves,sent,failed,settled:settlement.settled,persistenceMode,
    apiFootball: {
      keyConfigured: Boolean(apiFootballKey()),
      refresh: liveRefresh.reason,
      liveOddsAvailable: live.filter((match) => Boolean(matchApiFootballOdds(match, store.apiFootball.liveOdds))).length,
      cachedOdds: store.apiFootball.liveOdds.length,
      requestsToday: store.apiFootball.requestCount,
      remaining: store.apiFootball.remaining,
    },
  };
}

async function handleLiveScan(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthorizedCron(req)) return res.status(401).json({ error: "unauthorized" });
  const result = await runScheduledLiveScan();
  return res.status(result.reason === "telegram_not_configured" ? 503 : 200).json(result);
}

async function handleLiveWebhook(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthorizedWebhook(req, "TELEGRAM_WEBHOOK_SECRET") && !isAuthorizedCron(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const body = parseJsonBody(req);
  if (!body) return res.status(400).json({ error: "invalid_json" });

  const event: TelegramLiveEventInput = {
    eventId: String(body.eventId ?? body.matchId ?? "").trim().slice(0, 80),
    matchId: String(body.matchId ?? "").trim().slice(0, 80),
    match: String(body.match ?? "").trim().slice(0, 120),
    league: String(body.league ?? "Futebol").trim().slice(0, 80),
    minute: Number(body.minute),
    score: String(body.score ?? "0-0").trim().slice(0, 20),
    market: String(body.market ?? "").trim().slice(0, 40),
    selection: String(body.selection ?? "").trim().slice(0, 80),
    modelProb: Number(body.modelProb),
    oldOdds: Number(body.oldOdds),
    newOdds: Number(body.newOdds),
    minEdge: typeof body.minEdge === "number" ? body.minEdge : 0.03,
    minEv: typeof body.minEv === "number" ? body.minEv : 0.02,
  };

  if (!event.matchId || !event.match || !event.market || !Number.isFinite(event.minute)) {
    return res.status(400).json({ error: "missing_required_fields" });
  }

  const evaluation = evaluateLiveOddsMovement(event);
  if (!evaluation.shouldAlert) {
    return res.status(200).json({ ok: true, alerted: false, reason: evaluation.reason });
  }

  const store = await hydrateStoreAsync();
  const dedupeKey = computeAlertDedupeKey("live", event.eventId || event.matchId, event.market);
  if (store.sentKeys[dedupeKey]) {
    return res.status(200).json({ ok: true, alerted: false, reason: "already_sent" });
  }

  const targets = getTargetSubscribers(store, "live");
  const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  const text = formatLiveEdgeAlert(event, evaluation, appUrl);
  let sent = 0;

  for (let i = 0; i < targets.length; i++) {
    const sub = targets[i];
    if (evaluation.newEv < sub.minEv) continue;
    const gate = canSendToChat(store.rateLimits, sub.chatId);
    if (!gate.allowed) continue;
    if (i > 0) await sleep(1100);
    const r = await sendTelegramMessage(sub.chatId, text);
    if (r.ok) {
      recordChatSend(store.rateLimits, sub.chatId);
      store.stats.sentCount += 1;
      store.stats.lastLiveAt = new Date().toISOString();
      sent += 1;
    } else {
      store.stats.failedCount += 1;
      store.stats.lastError = r.error ?? `HTTP ${r.status}`;
    }
  }

  if (sent > 0) store.sentKeys[dedupeKey] = Date.now();
  await persistStoreAsync(store);

  return res.status(200).json({ ok: true, alerted: sent > 0, sent, evaluation });
}

async function handleBotWebhook(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!isAuthorizedWebhook(req, "TELEGRAM_WEBHOOK_SECRET")) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const update = parseJsonBody(req);
  const msg = (update?.message ?? update?.channel_post) as
    | { text?: unknown; chat?: { id?: number | string } }
    | undefined;
  const chatIdRaw = msg?.chat?.id !== undefined ? String(msg.chat.id).trim() : "";
  const textRaw = typeof msg?.text === "string" ? msg.text : "";

  if (!CHAT_ID_REGEX.test(chatIdRaw) || !textRaw) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const parsed = parseBotCommand(textRaw);
  if (!parsed.command) return res.status(200).json({ ok: true, ignored: true });

  const store = await hydrateStoreAsync();
  const prev: TelegramSubscriberPrefs = store.subscribers[chatIdRaw] ?? {
    chatId: chatIdRaw,
    active: true,
    preMatch: true,
    live: true,
    minEv: 0.02,
    leagues: [],
    updatedAt: new Date().toISOString(),
  };

  const e = escapeTelegramMarkdownV2;
  let reply = "";
  if (parsed.command === "start") {
    prev.active = true;
    prev.updatedAt = new Date().toISOString();
    store.subscribers[chatIdRaw] = prev;
    reply = `*${e("Alertas Marb0r0Bets ativados")}*\n${e("Recebes automaticamente prognósticos pré-live (cartaz diário às 00:01) e ao vivo (sem repetir jogos até liquidar GREEN/RED).")}\n\n${e("Comandos: /picks · /live · /stats · /status · /ev 3 · /stop · /ajuda")}`;
  } else if (parsed.command === "stop") {
    prev.active = false;
    prev.updatedAt = new Date().toISOString();
    store.subscribers[chatIdRaw] = prev;
    reply = e("Alertas silenciados. Envia /start quando quiseres reativar.");
  } else if (parsed.command === "ev") {
    if (typeof parsed.value === "number") {
      prev.minEv = parsed.value;
      prev.updatedAt = new Date().toISOString();
      store.subscribers[chatIdRaw] = prev;
      reply = e(`EV mínimo atualizado para +${(parsed.value * 100).toFixed(1)}%.`);
    } else {
      reply = e("Usa: /ev 3 (entre 0 e 30%).");
    }
  } else if (parsed.command === "picks") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const scanResult = await loadFootballCandidatesAsync(store);
    const mById = new Map(scanResult.matches.map((m) => [m.id, m]));
    const todayLisbon = lisbonDateKey();
    const valuePicks = filterAlertCandidates(scanResult.candidates, {
      minEv: Math.max(TELEGRAM_MIN_EV, prev.minEv),
      minEdge: TELEGRAM_MIN_EDGE,
      minHistoricalMatches: TELEGRAM_MIN_HISTORY,
      maxPicks: 8,
    });
    const outMessages: string[] = [];
    const sentIds = new Set<string>();
    for (const p of valuePicks) {
      const m = mById.get(p.matchId);
      const ctx = m ? await fetchTelegramRichContext(m) : undefined;
      outMessages.push(formatSinglePickCard({ ...p, book: p.book ?? m?.book ?? ctx?.book ?? null, context: ctx }, { appUrl }));
      sentIds.add(p.matchId);
    }
    const todayAll = buildPreLiveReadings(scanResult.matches, { onlyLisbonDate: todayLisbon });
    const readings = (todayAll.length > 0 ? todayAll : buildPreLiveReadings(scanResult.matches))
      .filter((r) => !sentIds.has(r.matchId))
      .slice(0, Math.max(0, 8 - outMessages.length));
    for (const r of readings) {
      const m = mById.get(r.matchId);
      const ctx = m ? await fetchTelegramRichContext(m) : undefined;
      outMessages.push(formatPreLiveReadingCard({ ...r, context: ctx }, { appUrl }));
    }
    if (outMessages.length === 0) {
      outMessages.push(
        e("Sem jogos pré-live com odds disponíveis neste momento (ou feed temporariamente limitado). Tenta daqui a alguns minutos.")
      );
    }
    for (let idx = 0; idx < outMessages.length; idx++) {
      if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
      if (idx > 0) await sleep(1100);
      const sentResp = await sendTelegramMessage(chatIdRaw, outMessages[idx]);
      if (sentResp.ok) recordChatSend(store.rateLimits, chatIdRaw);
    }
    await persistStoreAsync(store);
    return res.status(200).json({ ok: true, command: parsed.command, sent: outMessages.length });
  } else if (parsed.command === "live") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const board = await fetchFootballBoardByDateDirect(todayUtcYyyymmdd(), await loadWorkspaceHistoricalResults(), {
      leagueIds: PRIORITY_LEAGUE_IDS,
      workers: 2,
      pauseMs: 50,
    });
    const liveMatches = board.matches.filter((m) => m.phase === "in");
    if (liveMatches.length === 0) {
      reply = e("Não há jogos das ligas monitorizadas ao vivo neste momento. Usa /picks para ver os próximos pré-live.");
    } else {
      const outLive: string[] = [];
      for (const m of liveMatches.slice(0, 6)) {
        const hs = Number(m.homeScore ?? 0);
        const as = Number(m.awayScore ?? 0);
        const score = `${hs}-${as}`;
        const mm = m.detail.match(/(?:^|\D)(\d{1,3})(?:\s*(?:\+|′|')|(?:st|nd|rd|th)\s*minute)/i);
        const minute = mm ? Math.min(130, Number(mm[1])) : 0;
        const liveOdds = matchApiFootballOdds(m, store.apiFootball.liveOdds)?.odds ?? null;
        const ctx = await fetchTelegramRichContext(m);
        const liveForecast = computeLiveForecastSafe(m, ctx);
        const nextCall = buildNextLiveCall({ match: m, minute, homeScore: hs, awayScore: as, liveCtx: ctx, liveForecast, trigger: "on_demand", learning: store.learning });
        outLive.push(
          formatLiveReadingAlert(
            {
              ...buildLiveReading(m, minute, score, liveOdds, {
                eventBadge: "AO VIVO · PROGNÓSTICO",
                nextCallLabel: nextCall.label,
                nextCallReason: nextCall.reason,
                liveForecast,
              }),
              context: ctx,
            },
            appUrl
          )
        );
      }
      for (let idx = 0; idx < outLive.length; idx++) {
        if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
        if (idx > 0) await sleep(1100);
        const sentResp = await sendTelegramMessage(chatIdRaw, outLive[idx]);
        if (sentResp.ok) recordChatSend(store.rateLimits, chatIdRaw);
      }
      await persistStoreAsync(store);
      return res.status(200).json({ ok: true, command: parsed.command, sent: outLive.length });
    }
  } else if (parsed.command === "hoje") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const scanResult = await loadFootballCandidatesAsync(store);
    const todayLisbon = lisbonDateKey();
    const todayList = buildPreLiveReadings(scanResult.matches, {
      onlyLisbonDate: todayLisbon,
      study: store.studyState,
      learning: store.learning,
      trackedPicks: store.trackedPicks,
    });
    const list =
      todayList.length > 0
        ? todayList
        : buildPreLiveReadings(scanResult.matches, {
            study: store.studyState,
            learning: store.learning,
            trackedPicks: store.trackedPicks,
          });
    const msgs = formatFullDailySlateMessages({
      dateLabel: lisbonShortDateLabel(todayLisbon),
      readings: list,
      valueMatchIds: scanResult.candidates.filter((c) => !c.degraded).map((c) => c.matchId),
      studyMatchesCount: store.studyState?.totalMatches || scanResult.historyCount,
      studyQualityScore: store.studyState?.dataQualityScore,
      appUrl,
    });
    for (let idx = 0; idx < msgs.length; idx++) {
      if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
      if (idx > 0) await sleep(1100);
      const sentResp = await sendTelegramMessage(chatIdRaw, msgs[idx]);
      if (sentResp.ok) recordChatSend(store.rateLimits, chatIdRaw);
    }
    await persistStoreAsync(store);
    return res.status(200).json({ ok: true, command: parsed.command, sent: msgs.length });
  } else if (parsed.command === "resumo") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const todayLisbon = lisbonDateKey();
    const dayPicks = store.trackedPicks.filter(
      (p) => p.chatId === chatIdRaw && lisbonDateKey(p.placedAt) === todayLisbon
    );
    const msgs = formatDailySummaryAlert({
      dateLabel: lisbonShortDateLabel(todayLisbon),
      picks: dayPicks,
      study: store.studyState?.totalMatches
        ? {
            totalMatches: store.studyState.totalMatches,
            dataQualityScore: store.studyState.dataQualityScore,
            lastBackfillAdded: store.studyState.lastBackfillAdded,
            leaguesReadyCount: store.studyState.leaguesReadyCount,
            driftNote: store.studyState.driftNote,
            rollingBrier: store.studyState.rollingBrier,
          }
        : null,
      appUrl,
    });
    for (let idx = 0; idx < msgs.length; idx++) {
      if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
      if (idx > 0) await sleep(1100);
      const sentResp = await sendTelegramMessage(chatIdRaw, msgs[idx]);
      if (sentResp.ok) recordChatSend(store.rateLimits, chatIdRaw);
    }
    await persistStoreAsync(store);
    return res.status(200).json({ ok: true, command: parsed.command, sent: msgs.length });
  } else if (parsed.command === "grupo") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    reply = formatGroupWelcomeCard(appUrl);
  } else if (parsed.command === "auditoria") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const audit = runQuantMatrix1024Audit({
      totalMatches: store.studyState.totalMatches,
      leaguesReadyCount: store.studyState.leaguesReadyCount,
      driftScore: store.studyState.driftScore,
      rollingBrier: store.studyState.rollingBrier,
      learning: store.learning,
      proAgents: store.proAgents,
      leagueProfiles: store.studyState.leagueProfiles,
    });
    const integrity = summarizePredictionAuditArchive(store.predictionAudit ?? []);
    const ql = store.studyState.quantLab;
    reply = formatAudit1024Report({
      totalChecks: audit.totalChecks,
      passCount: audit.passCount,
      tuneCount: audit.tuneCount,
      addCount: audit.addCount,
      removeCount: audit.removeCount,
      healthScore: audit.healthScore,
      topRemovals: audit.topRemovals,
      topAdditions: audit.topAdditions,
      topTunes: audit.topTunes,
      agentWeights: ALL_AGENT_FAMILIES.map((fam) => ({
        family: fam,
        weight: store.proAgents.families[fam]?.weight ?? 0.14,
        emaBrier: store.proAgents.families[fam]?.emaBrier ?? 0.23,
        errorStreak: store.proAgents.families[fam]?.errorStreak ?? 0,
      })).sort((a, b) => b.weight - a.weight),
      auditIntegrity: {
        integrityScore: integrity.integrityScore,
        totalRecords: integrity.totalRecords,
        settledRecords: integrity.settledRecords,
        abstainedRecords: integrity.abstainedRecords,
        withAgentSnapshotPct: integrity.withAgentSnapshotPct,
        tamperedRecords: integrity.tamperedRecords,
      },
      quantLabSummary: ql
        ? {
            winnerModel: ql.winnerModel,
            temperature: ql.recommendedTemperature,
            walkForwardEvaluated: ql.walkForwardEvaluated,
            logLoss: ql.models[0]?.logLoss ?? null,
          }
        : undefined,
      errorLearningSummary: {
        totalErrorsAnalyzed: store.proAgents.totalErrorsAnalyzed ?? 0,
        abstentionThreshold: store.proAgents.abstentionThreshold ?? 0,
        latestLessons: (store.proAgents.errorLessons ?? []).slice(-3).map((l) => ({
          match: l.match,
          rootCause: l.rootCause,
          worstFamilies: l.worstFamilies,
        })),
      },
      appUrl,
    });
  } else if (parsed.command === "estudo") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    if (store.studyState.totalMatches === 0) {
      await backfillHistoricalResults(store, { force: true });
    }
    reply = formatAutonomousStudyReport(store.studyState, appUrl);
  } else if (parsed.command === "stats") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    reply = formatLearningSummary(store.learning, appUrl);
  } else if (parsed.command === "status") {
    const preferenceStatus = e(
      `Estado: ${prev.active ? "ATIVO" : "SILENCIADO"} · Pré-jogo: ${prev.preMatch ? "Sim" : "Não"} · Ao vivo: ${prev.live ? "Sim" : "Não"} · EV mín.: +${(prev.minEv * 100).toFixed(1)}%`
    );
    const pendingCount = store.trackedPicks.filter((p) => !p.settledAt).length;
    const settledCount = store.trackedPicks.filter((p) => p.settledAt).length;
    reply =
      preferenceStatus +
      "\n" +
      e(`Estudo: ${store.studyState.totalMatches} jogos · Qualidade ${store.studyState.dataQualityScore}/100 · ${store.studyState.leaguesReadyCount} ligas A/B · 1024 regras ativas.`) +
      "\n" +
      e(`Picks: ${pendingCount} abertos · ${settledCount} liquidados (🟢 ${store.learning.totalGreen} / 🔴 ${store.learning.totalRed} / ⚪ ${store.learning.totalVoid}).`) +
      "\n" +
      e("Comandos: /hoje · /picks · /live · /resumo · /stats · /estudo · /auditoria · /grupo");
  } else {
    reply = e("Comandos: /hoje · /picks · /live · /resumo · /stats · /estudo · /auditoria · /grupo · /ev <n> · /start · /stop");
  }

  await persistStoreAsync(store);
  if (canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: 20, minIntervalMs: 800 }).allowed) {
    const r = await sendTelegramMessage(chatIdRaw, reply);
    if (r.ok) recordChatSend(store.rateLimits, chatIdRaw);
    await persistStoreAsync(store);
  }
  return res.status(200).json({ ok: true, command: parsed.command });
}

async function handleSetupWebhook(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!isAuthorizedUiOrCron(req)) return res.status(401).json({ error: "unauthorized" });
  if (!isAuthorizedCron(req) && !requireSameOrigin(req, res)) return;

  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  const publicUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  if (!token || !webhookSecret || !publicUrl) {
    return res.status(400).json({
      error: "missing_env",
      required: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "APP_PUBLIC_URL"],
    });
  }
  if (!publicUrl.startsWith("https://")) {
    return res.status(400).json({ error: "webhook_requires_https" });
  }

  const webhookUrl = `${publicUrl}/api/telegram/webhook`;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: ["message", "channel_post"],
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    return res.status(resp.ok && data.ok ? 200 : 502).json({
      ok: Boolean(resp.ok && data.ok),
      webhookUrl,
      description: data.description ?? null,
    });
  } catch (error) {
    return res.status(502).json({
      ok: false,
      webhookUrl,
      error: "telegram_upstream_error",
      description: error instanceof Error ? error.message.slice(0, 140) : "request_failed",
    });
  }
}

export default async function telegramHandler(req: ApiRequest, res: ApiResponse) {
  const action = readQueryString(req, "action") || "status";
  if (action === "status") return handleStatus(req, res);
  if (action === "audit") return handleAudit(req, res);
  if (action === "dispatch") return handleDispatch(req, res);
  if (action === "study") return handleStudy(req, res);
  if (action === "live-scan") return handleLiveScan(req, res);
  if (action === "live-webhook") return handleLiveWebhook(req, res);
  if (action === "webhook") return handleBotWebhook(req, res);
  if (action === "setup-webhook") return handleSetupWebhook(req, res);
  return res.status(404).json({ error: "unknown_telegram_action" });
}
