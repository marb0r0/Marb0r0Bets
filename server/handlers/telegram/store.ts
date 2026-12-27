import { type ApiFootballOddsRecord } from "../../api-football.ts";
import fs from "node:fs";
import path from "node:path";
import { type SentForecast } from "../../../src/lib/telegram-forecast.ts";
import { setLearned } from "../../../src/lib/learned.ts";
import { setRetiredAgents } from "../../../src/lib/agent-evidence.ts";
import { openState, sealState } from "../../carried-state.ts";
import { loadLearning, loadSummary } from "../../dados.ts";
import { ensureTelegramStoreTable, getSql } from "../../db.ts";
import { type PredictionAuditRecord } from "../../../src/lib/prediction-audit.ts";
import { createEmptyProAgentsState, normalizeProAgentsState, type ProAgentsMetaState } from "../../../src/lib/pro-agents.ts";
import { createEmptyStudySnapshot, type AutonomousStudySnapshot } from "../../autonomous-study.ts";
import { createEmptyLearningState, normalizeLearningState, type TelegramLearningState, type TelegramSubscriberPrefs, type TelegramTrackedPick } from "../../../src/lib/telegram-alerts.ts";
import { parseJsonBody, type ApiRequest } from "../../http-utils.ts";
import { getTargetSubscribers, isAuthorizedCron } from "../telegram.ts";
import { readChanges, rememberTargets, withChanges } from "../../telegram-inscritos.ts";

export type TelegramStore = {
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
      /** Último prognóstico ao vivo enviado; sem ele vale o de antes do jogo. */
      sent?: SentForecast;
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

export const DEFAULT_DATA_DIR = path.resolve(process.cwd(), ".data");

export const IS_SERVERLESS_VERCEL =
  process.env.VERCEL === "1" || process.env.VERCEL === "true";

const DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const LIVE_SCAN_CACHE_TTL_MS = 180_000;

export const CHAT_ID_REGEX = /^-?\d{4,20}$/;

export const TELEGRAM_MIN_EDGE = 0.025;

export const TELEGRAM_MIN_EV = 0.015;

export const TELEGRAM_MIN_HISTORY = 15;

export const TELEGRAM_MIN_ODDS = 1.35;

export const TELEGRAM_MAX_ODDS = 3.5;

export const BACKFILL_BOOTSTRAP_TARGET = 1500;

export const BACKFILL_BOOTSTRAP_COOLDOWN_MS = 3 * 60 * 1000;

export const BACKFILL_MATURE_COOLDOWN_MS = 6 * 60 * 60 * 1000;


/** Ligas prioritárias para reduzir carga na ESPN (evita HTTP 403/429 em serverless). */

export const DAILY_SLATE_BATCH_SIZE = 8;

export const LIVE_CARDS_BATCH_SIZE = 8;

export const LIVE_MAX_PER_MATCH = 3;

export const AUTO_CHAT_MAX_PER_HOUR = 60;

export type PersistenceMode = "postgres" | "file" | "memory";

export function getPersistenceMode(): PersistenceMode {
  if (process.env.DATABASE_URL?.trim()) return databaseReadable || !databaseTried ? "postgres" : "memory";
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

/** Memória trazida pelo agendador quando a base de dados não a consegue guardar (carried-state.ts). */
let carriedOffered = false;

/** O servidor corta a tarefa aos 60 s: parar antes deixa tempo para guardar o que já foi enviado. */
let runStartedAt = 0;

export const startRunClock = () => { runStartedAt = Date.now(); };

export const hasTime = (budgetMs: number) => Date.now() - runStartedAt < budgetMs;

export const PREPARE_BUDGET_MS = 28_000;

export const SEND_BUDGET_MS = 42_000;

let carried: { savedAt: number; syncedAt?: number; state: TelegramStore } | null = null;

/** A base de dados respondeu à última leitura. Sem isso não se escreve: apagava os dados bons com uma memória vazia. */
let databaseReadable = false;
/** Já houve uma tentativa de leitura: sem isto não se sabe se a base de dados responde. */
let databaseTried = false;

let databaseWriteFailed = false;

let hydratedThisRun = false;

export async function hydrateStoreAsync(): Promise<TelegramStore> {
  const store = await readStoreAsync();
  // O que mudou enquanto a base de dados esteve parada.
  store.subscribers = withChanges(store.subscribers, await readChanges());
  try {
    const [summary, learning] = await Promise.all([loadSummary(), loadLearning()]);
    setLearned(learning);
    if (summary) setRetiredAgents(summary.agentes.filter((a) => a.veredito === "retirado").map((a) => a.id));
  } catch {
    // A medição é opcional para o bot.
  }
  return store;
}

/** Depois de horas a trabalhar só com a memória do agendador, é ela que tem tudo mais recente, menos quem se inscreveu. */
export function newerStore(base: TelegramStore, extra: TelegramStore): TelegramStore {
  const merged = mergeCarriedStore(base, extra);
  return { ...extra, sentKeys: merged.sentKeys, trackedPicks: merged.trackedPicks, predictionAudit: merged.predictionAudit, subscribers: withChanges(base.subscribers, extra.subscribers) };
}
/** Tudo o que evita repetir mensagens vem dos dois lados; subscrições e aprendizagem são as da base de dados. */
export function mergeCarriedStore(base: TelegramStore, extra: TelegramStore): TelegramStore {
  const latest = (a: string | null, b: string | null) => (!a || (b && b > a) ? b : a);
  const union = <T>(a: T[], b: T[], key: (item: T) => string): T[] => [...new Map([...a, ...b].map((item) => [key(item), item])).values()];
  return {
    ...base,
    sentKeys: { ...base.sentKeys, ...extra.sentKeys },
    liveSnapshots: extra.liveSnapshots,
    trackedPicks: union(base.trackedPicks, extra.trackedPicks, (p) => p.id),
    predictionAudit: union(base.predictionAudit, extra.predictionAudit, (r) => r.pickId),
    lastDailySlateDate: latest(base.lastDailySlateDate, extra.lastDailySlateDate),
    lastDailySummaryDate: latest(base.lastDailySummaryDate, extra.lastDailySummaryDate),
    lastNoPickReportAt: latest(base.lastNoPickReportAt, extra.lastNoPickReportAt),
    apiFootball: extra.apiFootball,
    rateLimits: extra.rateLimits,
  };
}

/**
 * De 5 em 5 minutos a base de dados nunca chegava a adormecer e gastava sozinha o plano gratuito. Quando o agendador traz a
 * memória do bot, é essa que vale; a base de dados só se acerta de tantas em tantas horas.
 */
const SYNC_EVERY_MS = 6 * 60 * 60 * 1000, CARRIED_FRESH_MS = 40 * 60 * 1000;
let saving = false;
/** Nesta passagem não se toca na base de dados. */
export const savingDatabase = (): boolean => saving;
export const restsDatabase = (state: { savedAt: number; syncedAt?: number } | null, now: number): boolean =>
  Boolean(state && now - state.savedAt < CARRIED_FRESH_MS && state.syncedAt && now - state.syncedAt < SYNC_EVERY_MS);

async function readStoreAsync(): Promise<TelegramStore> {
  hydratedThisRun = true;
  if (saving && carried) {
    memoryStore = normalizeStore(carried.state);
    hydrated = true;
    return memoryStore;
  }
  if (process.env.DATABASE_URL?.trim()) {
    databaseReadable = false;
    databaseTried = true;
    try {
      const sql = getSql();
      await ensureTelegramStoreTable(sql);
      if (storeSnapshot) {
        const versions = (await sql`
          SELECT updated_at::text AS updated_at FROM marborobets_telegram_store WHERE store_key = 'default' LIMIT 1
        `) as Array<{ updated_at?: string }>;
        if (versions[0]?.updated_at === storeSnapshot.updatedAt) {
          databaseReadable = true;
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
      databaseReadable = true;
      if (rows[0]?.payload) {
        if (rows[0].updated_at) {
          storeSnapshot = { json: JSON.stringify(rows[0].payload), updatedAt: rows[0].updated_at };
        }
        memoryStore = normalizeStore(rows[0].payload);
      } else {
        memoryStore = createEmptyStore();
      }
      // A base de dados voltou: junta-lhe o que o bot fez enquanto ela esteve parada.
      if (carried && carried.savedAt > (Date.parse(rows[0]?.updated_at ?? "") || 0)) {
        memoryStore = carried.syncedAt ? newerStore(memoryStore, normalizeStore(carried.state)) : mergeCarriedStore(memoryStore, normalizeStore(carried.state));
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
  if (carried) {
    memoryStore = normalizeStore(carried.state);
    hydrated = true;
    return memoryStore;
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

export async function persistStoreAsync(store: TelegramStore): Promise<void> {
  pruneStore(store);
  // Quem entra, sai ou se cala passa logo a contar para os cartões ao vivo.
  if (!memoryUnknown()) await rememberTargets(getTargetSubscribers(store, "live")).catch(() => undefined);
  memoryStore = store;
  if (process.env.DATABASE_URL?.trim() && databaseReadable && !saving) {
    try {
      const sql = getSql();
      await ensureTelegramStoreTable(sql);
      const payloadJson = JSON.stringify(store);
      if (storeSnapshot?.json === payloadJson) {
        return;
      }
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
      databaseWriteFailed = true;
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

/** Sem base de dados e sem a memória do agendador, o bot não sabe o que já enviou: cala-se em vez de repetir. */
export const memoryUnknown = () => Boolean(process.env.DATABASE_URL?.trim()) && !databaseReadable && !carriedOffered;

export function readHeader(req: ApiRequest, name: string): string {
  const val = req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] ?? "").trim();
  return typeof val === "string" ? val.trim() : "";
}

/** Corre uma tarefa do agendador com a memória que ele traz e devolve-a cifrada se a base de dados não a guardou. */
export async function withCarriedState<T extends object>(req: ApiRequest, run: () => Promise<T>): Promise<T & { estado?: string }> {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  carriedOffered = false;
  if (!secret || !isAuthorizedCron(req)) return run();
  const body = parseJsonBody(req);
  carriedOffered = body?.estado !== undefined;
  carried = openState<TelegramStore>(body?.estado, secret);
  databaseWriteFailed = hydratedThisRun = false;
  saving = restsDatabase(carried, Date.now());
  const syncedAt = carried?.syncedAt;
  try {
    const result = await run();
    if (!hydratedThisRun) return result;
    // Sempre que a base de dados ficou igual a esta memória, pode descansar umas horas.
    return { ...result, estado: sealState(memoryStore, secret, Date.now(), saving ? syncedAt : databaseReadable && !databaseWriteFailed ? Date.now() : undefined) };
  } finally {
    carried = null;
    saving = false;
  }
}
