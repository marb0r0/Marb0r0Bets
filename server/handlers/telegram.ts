import { dayOf } from "../../src/lib/day-picks.ts";
import { ptTelegram } from "../../src/pt/texto.ts";
import { matchApiFootballOdds } from "../api-football.ts";
import { lisbonDateKey,  lisbonShortDateLabel, safeEqualSecret } from "./telegram/helpers.ts";
import { applyHistoricalStrengthToMatch, fetchFootballBoardByDateDirect, footballDateKey } from "../../src/lib/football.ts";
import { loadClubs, loadLeagueHistory, loadCounts, loadPublicPicks, loadSeal, loadSeason, loadSportPicks, primeClubElo } from "../dados.ts";
import { addOpenGames, openDay } from "../open-games.ts";
import { buildBetTiers } from "../../src/lib/bet-tiers.ts";
import { rankClubs } from "../../src/lib/duelo.ts";
import { alertsButtons, alertsText, chooseTeams, BOT_MENU, BUTTONS, dayPicksHeader, findTeamMatch, countLines, formatCounts, formatDuel, formatPublicRecord, formatSeason, formatSportPicks, formatTeamMatch, helpText, KEYBOARD, viewButtons, type View } from "../../src/lib/telegram-escolhas.ts";
import { ensureButtons, handleCallback, prefsOf, UPDATES, viewText, type Callback } from "./telegram/botoes.ts";
import { conversaTurn } from "../conversa.ts";
import { sharedMemory } from "../memoria.ts";
import { postMessage } from "../mensagens.ts";
import { deliveredCards, sendCard, sendMulti } from "../telegram-cartoes.ts";
import { noteChange, rememberTargets, type Target } from "../telegram-inscritos.ts";
import { trackLiveCards } from "./telegram/tracking.ts";
import { PRIORITY_LEAGUE_IDS } from "../../src/lib/priority-leagues.ts";
import {  summarizePredictionAuditArchive } from "../../src/lib/prediction-audit.ts";
import { ALL_AGENT_FAMILIES } from "../../src/lib/pro-agents.ts";
import { runQuantMatrix1024Audit } from "../../src/lib/quant-matrix-1000.ts";
import { formatAutonomousStudyReport } from "../autonomous-study.ts";
import { canSendToChat,  escapeTelegramMarkdownV2,  filterAlertCandidates, formatAudit1024Report, formatDailySummaryAlert, formatFullDailySlateMessages, formatGroupWelcomeCard, formatLearningSummary,  formatPreLiveReadingCard, formatSinglePickCard,  isValidPublicHttpUrl, parseBotCommand, recordChatSend, type TelegramAlertCandidate,  type TelegramSubscriberPrefs } from "../../src/lib/telegram-alerts.ts";
import { hasValidSession, isAuthConfigured, requireSameOrigin } from "../auth.ts";
import { checkRateLimit, getClientAddress, parseJsonBody, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { type TelegramStore, IS_SERVERLESS_VERCEL, CHAT_ID_REGEX, TELEGRAM_MIN_EDGE, TELEGRAM_MIN_EV, TELEGRAM_MIN_HISTORY,  AUTO_CHAT_MAX_PER_HOUR, type PersistenceMode, getPersistenceMode, startRunClock,  hydrateStoreAsync, persistStoreAsync, memoryUnknown, readHeader, withCarriedState } from "./telegram/store.ts";
import { apiFootballKey } from "../env.ts";
import { type CandidateScanDiagnostics, type CandidateScanResult, lastDecisionScanDiagnostics, todayUtcYyyymmdd, backfillHistoricalResults, loadWorkspaceHistoricalResults, loadFootballCandidatesAsync } from "./telegram/scan.ts";
import { fetchTelegramRichContext,  buildPreLiveReadings } from "./telegram/reading.ts";
import {  settleTrackedPicks } from "./telegram/tracking.ts";

export { mergeCarriedStore } from "./telegram/store.ts";

export function isAuthorizedCron(req: ApiRequest): boolean {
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

export function getTargetSubscribers(store: TelegramStore, kind: "pre" | "live"): TelegramSubscriberPrefs[] {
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

/** Com a base de dados parada só se conhece a conversa que o dono configurou; `certo` diz se a lista é a completa. */
export async function liveTargets(): Promise<{ lista: Target[]; certo: boolean }> {
  const store = await hydrateStoreAsync();
  return { lista: getTargetSubscribers(store, "live"), certo: !memoryUnknown() };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendTelegramMessage(
  chatId: string,
  markdownV2Text: string,
  options: { replyToMessageId?: number | null; replyMarkup?: Record<string, unknown> } = {}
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
      text: ptTelegram(markdownV2Text),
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
    if (options.replyMarkup) payload.reply_markup = options.replyMarkup;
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
    // Sem resposta a tempo a mensagem pode ter chegado: conta como enviada para não a repetir.
    if (controller.signal.aborted) return { ok: true, status: 504, messageId: null };
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message.slice(0, 140) : "network_error",
    };
  } finally {
    clearTimeout(timer);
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
  startRunClock();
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

  if (memoryUnknown()) {
    return { ok: true, sent: 0, failed: 0, picksIncluded: 0, persistenceMode, reason: "memory_unavailable" };
  }

  // Já não se anuncia nada por texto: sem prognósticos antigos por fechar, uma leitura por hora chega.
  const open = store.trackedPicks.some((p) => !p.settledAt && !p.id.startsWith("vivo:")), age = Date.now() - Date.parse(store.lastScan?.at ?? "");
  if (!open && age >= 0 && age < 55 * 60_000) return { ok: true, sent: 0, failed: 0, picksIncluded: 0, persistenceMode, reason: "so_cartoes" };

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
  // Settle any completed pre-live/live tracked picks (including overnight games) and update learning
  await settleTrackedPicks(store, scanResult.matches, { fetchYesterdayIfMissing: true, appUrl });

  await persistStoreAsync(store);
  // As apostas, os resultados e o resumo do dia seguem em cartão, com a página Ao vivo. O bot não manda texto por iniciativa própria.
  return { ok: true, sent: 0, failed: 0, picksIncluded: 0, persistenceMode, source: scanResult.source, matchesScanned: scanResult.matchesCount, historyCount: scanResult.historyCount, diagnostics: scanResult.diagnostics, reason: "so_cartoes" };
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

  const result = await withCarriedState(req, () => runScheduledPreMatchDigest({ mode, candidates }));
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

/** Ponto de partida ao vivo: o prognóstico enviado antes do jogo ou, se não houve, o favorito. */

export async function runScheduledLiveScan() {
  startRunClock();
  const persistenceMode = getPersistenceMode();
  if (!(process.env.TELEGRAM_BOT_TOKEN ?? "").trim()) return { ok:false, scanned:0, scoreChanges:0, sent:0, failed:0, persistenceMode, reason:"telegram_not_configured" };
  const store = await hydrateStoreAsync();
  const targets = getTargetSubscribers(store, "live");
  if (memoryUnknown()) return { ok:true, scanned:0, scoreChanges:0, sent:0, failed:0, persistenceMode, reason:"memory_unavailable" };
  if (!targets.length) return { ok:true, scanned:0, scoreChanges:0, sent:0, failed:0, persistenceMode, reason:"no_live_subscribers" };
  await primeClubElo();
  const board = await fetchFootballBoardByDateDirect(todayUtcYyyymmdd(), await loadWorkspaceHistoricalResults(), {
    leagueIds: PRIORITY_LEAGUE_IDS,
    workers: 2,
    pauseMs: 50,
  });
  if (board.feedStatus === "unavailable" || !board.matches.length) return { ok:false, scanned:0, scoreChanges:0, sent:0, failed:0, persistenceMode, reason:"football_feed_unavailable" };
  const now = Date.now(), appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  let scoreChanges = 0, sent = 0;

  // Settle FIRST so any newly hit GREEN/RED immediately updates learning & unlocks the match
  const settlement = await settleTrackedPicks(store, board.matches, { fetchYesterdayIfMissing: true, appUrl });
  sent += settlement.settled;

  const live = board.matches.filter(m => m.phase === "in");
  // As apostas ao vivo são as da página da app: a conversa avança aqui também e é ela que envia os cartões.
  await rememberTargets(targets).catch(() => undefined);
  const before = await deliveredCards(), feed = await conversaTurn().catch(() => null), after = await deliveredCards();
  const cards = Object.entries(after).filter(([key]) => !before[key]).reduce((n, [, s]) => n + Object.keys(s.chats).length, 0);
  sent += cards;
  if (feed) trackLiveCards(store, feed.apostas, after);
  if (cards) { store.stats.sentCount += cards; store.stats.lastLiveAt = new Date(now).toISOString(); }
  for (const match of live) {
    const hs = Number(match.homeScore ?? 0), as = Number(match.awayScore ?? 0), score = `${hs}-${as}`, previous = store.liveSnapshots[match.id];
    if (previous && previous.score !== score) scoreChanges++;
    store.liveSnapshots[match.id] = { ...previous, score, homeScore: hs, awayScore: as, phase: "in", odds: matchApiFootballOdds(match, store.apiFootball.liveOdds)?.odds ?? null, updatedAt: now };
  }
  const active=new Set(live.map(m=>m.id));
  for (const [id,snapshot] of Object.entries(store.liveSnapshots)) if (!active.has(id) && now-snapshot.updatedAt>86400000) delete store.liveSnapshots[id];

  await persistStoreAsync(store);
  return {
    ok:true,scanned:live.length,scoreChanges,sent,failed:0,settled:settlement.settled,persistenceMode,
    apiFootball: {
      keyConfigured: Boolean(apiFootballKey()),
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
  const [result] = await Promise.all([withCarriedState(req, () => runScheduledLiveScan()), ensureButtons().catch(() => false)]);
  return res.status(result.reason === "telegram_not_configured" ? 503 : 200).json(result);
}

/** Menu de comandos do Telegram. Se falhar, os comandos continuam a funcionar escritos à mão. */
async function setBotMenu(): Promise<boolean> {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(5000), body: JSON.stringify({ commands: BOT_MENU }),
    });
    return response.ok;
  } catch { return false; }
}

const TEAM_DAYS = 4;
/** Procura o próximo jogo da equipa, dia a dia, e só lê a liga desse jogo. */
async function teamReply(query: string, appUrl: string | null): Promise<string> {
  const e = escapeTelegramMarkdownV2;
  if (query.trim().length < 2) return e("Escreve o nome da equipa a seguir ao comando, por exemplo: /jogo Benfica");
  await primeClubElo();
  for (let offset = 0; offset < TEAM_DAYS; offset++) {
    const date = footballDateKey(offset);
    const board = await fetchFootballBoardByDateDirect(date, [], { leagueIds: PRIORITY_LEAGUE_IDS, workers: 5, pauseMs: 0 });
    const open = await openDay(date);
    const match = findTeamMatch(addOpenGames({ ...board, feedStatus: "available" }, open.games, date, Date.now(), open.live).matches, query);
    if (!match) continue;
    const ready = match.season ? match : applyHistoricalStrengthToMatch(match, await loadLeagueHistory(match.leagueId).catch(() => []));
    return formatTeamMatch(ready, ready.phase === "pre" ? buildBetTiers({ match: ready }) : null, appUrl);
  }
  return e(`Não encontrei nenhum jogo de “${query.trim()}” nos próximos ${TEAM_DAYS} dias. Confirma o nome ou vê os jogos na app.`);
}

async function handleBotWebhook(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!isAuthorizedWebhook(req, "TELEGRAM_WEBHOOK_SECRET")) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const update = parseJsonBody(req);
  if (update?.callback_query && typeof update.callback_query === "object") {
    const done = await handleCallback(update.callback_query as Callback);
    return res.status(200).json({ ok: true, done });
  }
  const msg = (update?.message ?? update?.channel_post) as
    | { text?: unknown; chat?: { id?: number | string } }
    | undefined;
  const chatIdRaw = msg?.chat?.id !== undefined ? String(msg.chat.id).trim() : "";
  const typed = typeof msg?.text === "string" ? msg.text.trim() : "";
  const textRaw = Object.hasOwn(BUTTONS, typed) ? BUTTONS[typed] : typed;
  // Os botões só fazem sentido numa conversa a dois; num grupo tapavam o teclado a toda a gente.
  const privateChat = !chatIdRaw.startsWith("-");

  if (!CHAT_ID_REGEX.test(chatIdRaw) || !textRaw) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const parsed = parseBotCommand(textRaw);
  if (!parsed.command) return res.status(200).json({ ok: true, ignored: true });

  const store = await hydrateStoreAsync();
  const prev: TelegramSubscriberPrefs = { ...prefsOf(store, chatIdRaw) };

  const e = escapeTelegramMarkdownV2;
  const siteUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  let reply = "";
  let withButtons = false, view: View | null = null;
  const picksReply = parsed.command === "picks" ? await viewText({ kind: "p" }) : null;
  if (parsed.command === "start") {
    prev.active = true;
    prev.updatedAt = new Date().toISOString();
    store.subscribers[chatIdRaw] = prev;
    reply = `*${e("Alertas Marb0r0Bets ativados")}*\n${e("Recebes a lista de jogos às 00:01, um prognóstico por jogo antes de começar, as apostas ao vivo e as múltiplas em cartão e o resumo às 23:59. Com /alertas escolhes os desportos e campeonatos.")}\n\n${helpText()}`;
    withButtons = true;
    await setBotMenu();
  } else if (parsed.command === "stop") {
    prev.active = false;
    prev.updatedAt = new Date().toISOString();
    store.subscribers[chatIdRaw] = prev;
    reply = e("Alertas silenciados. Envia /start quando quiseres reativar.");
  } else if (parsed.command === "alertas") {
    reply = alertsText(prev);
  } else if (parsed.command === "equipas") {
    // Num grupo valem os botões de /alertas, que só os administradores podem mudar.
    if (!privateChat) reply = e("Num grupo não dá para escolher equipas. Fala comigo em privado.");
    else {
      const next = chooseTeams(prev, parsed.text ?? "", new Date().toISOString());
      if (next !== prev) { store.subscribers[chatIdRaw] = next; await noteChange(next).catch(() => undefined); }
      reply = alertsText(next);
    }
  } else if (parsed.command === "ev") {
    if (typeof parsed.value === "number") {
      prev.minEv = parsed.value;
      prev.updatedAt = new Date().toISOString();
      store.subscribers[chatIdRaw] = prev;
      reply = e(`EV mínimo atualizado para +${(parsed.value * 100).toFixed(1)}%.`);
    } else {
      reply = e("Usa: /ev 3 (entre 0 e 30%).");
    }
  } else if (parsed.command === "picks" && picksReply) {
    reply = picksReply;
    view = { kind: "p" };
  } else if (parsed.command === "registo") {
    const [file, seal, sports] = await Promise.all([loadPublicPicks(), loadSeal(null), loadSportPicks()]);
    reply = formatPublicRecord(file, seal?.selo ?? null, siteUrl, sports);
  } else if (parsed.command === "epoca") {
    reply = formatSeason(await loadSeason(), parsed.text ?? "", siteUrl);
  } else if (parsed.command === "modalidades") {
    reply = formatSportPicks(await loadSportPicks(), dayOf(new Date().toISOString()), siteUrl, parsed.text);
    if (!parsed.text) view = { kind: "m" };
  } else if (parsed.command === "contagem") {
    reply = formatCounts(await loadCounts(), dayOf(new Date().toISOString()), siteUrl);
    view = { kind: "c", sport: "tudo" };
  } else if (parsed.command === "duelo") {
    reply = formatDuel(rankClubs(await loadClubs()), parsed.text ?? "", siteUrl);
  } else if (parsed.command === "jogo") {
    reply = await teamReply(parsed.text ?? "", siteUrl);
  } else if (parsed.command === "picks") {
    const appUrl = siteUrl;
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
      .sort((a, b) => b.fairProbPct - a.fairProbPct)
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
    // As mesmas apostas abertas que estão na página Ao vivo, com o mesmo cartão.
    const feed = await conversaTurn().catch(() => null), open = (feed?.apostas ?? []).filter((t) => t.won === undefined && !t.nula).slice(-4);
    let sentNow = 0;
    for (const tip of open) {
      if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
      if (sentNow > 0) await sleep(1100);
      if ((await sendCard(chatIdRaw, tip)).ok) { recordChatSend(store.rateLimits, chatIdRaw); sentNow += 1; }
    }
    if (sentNow) { await persistStoreAsync(store); return res.status(200).json({ ok: true, command: parsed.command, sent: sentNow }); }
    reply = e(feed?.seguidos ? `Ainda não há apostas ao vivo abertas. A seguir ${feed.seguidos} ${feed.seguidos === 1 ? "jogo" : "jogos"}.` : "Não há jogos a decorrer neste momento. Usa /picks para ver os próximos.");
  } else if (parsed.command === "mensagem") {
    // Só a conversa privada do dono, a que está nas variáveis da Vercel. Num grupo qualquer pessoa podia escrever.
    const owner = privateChat && getDefaultChatIds().includes(chatIdRaw), sent = owner ? await postMessage({ id: `tg-${chatIdRaw.slice(-4)}-${Number(update?.update_id) || Date.now()}`, texto: parsed.text }, { from: chatIdRaw }).catch(() => null) : null;
    reply = e(!owner ? "Só o administrador pode escrever mensagens." : sent ? "Publicada na página Ao vivo e enviada a quem segue o bot." : "Escreve o texto a seguir ao comando, até 1000 letras. Exemplo: /mensagem Hoje há jogo grande às 20:15");
  } else if (parsed.command === "multiplas") {
    const today = dayOf(new Date().toISOString()), before = await deliveredCards(), feed = await conversaTurn().catch(() => null), after = await deliveredCards(), has = (sent: typeof after, id: string) => chatIdRaw in (sent[`multi|${id}`]?.chats ?? {});
    // As que acabaram de seguir sozinhas para esta conversa não se repetem.
    const all = (feed?.multiplas ?? []).filter((m) => m.day === today), list = all.filter((m) => has(before, m.id) || !has(after, m.id));
    if (all.length && !list.length) return res.status(200).json({ ok: true, command: parsed.command, sent: 0 });
    let sentNow = 0;
    for (const multi of list) {
      if (!canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR, minIntervalMs: 800 }).allowed) break;
      if (sentNow > 0) await sleep(1100);
      if ((await sendMulti(chatIdRaw, multi)).ok) { recordChatSend(store.rateLimits, chatIdRaw); sentNow += 1; }
    }
    if (sentNow) { await persistStoreAsync(store); return res.status(200).json({ ok: true, command: parsed.command, sent: sentNow }); }
    reply = e("Hoje ainda não há múltiplas. São feitas a partir das 8 da manhã, quando há jogos seguros que cheguem.");
  } else if (parsed.command === "hoje") {
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    const scanResult = await loadFootballCandidatesAsync(store);
    const todayLisbon = lisbonDateKey();
    const todayList = buildPreLiveReadings(scanResult.matches, { onlyLisbonDate: todayLisbon });
    const list =
      todayList.length > 0
        ? todayList
        : buildPreLiveReadings(scanResult.matches);
    const msgs = formatFullDailySlateMessages({
      dateLabel: lisbonShortDateLabel(todayLisbon),
      readings: list,
      valueMatchIds: scanResult.candidates.filter((c) => !c.degraded).map((c) => c.matchId),
      studyMatchesCount: store.studyState?.totalMatches || scanResult.historyCount,
      appUrl,
      picks: dayPicksHeader(await loadPublicPicks().catch(() => null), todayLisbon),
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
      counts: countLines(await loadCounts().catch(() => null), todayLisbon, ["dia", "mes"]),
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
    reply = [
      `*${e(prev.active ? "Alertas ligados" : "Alertas silenciados")}*`,
      e(`Antes do jogo: ${prev.preMatch ? "sim" : "não"}. Ao vivo: ${prev.live ? "sim" : "não"}.`),
      e(prev.active ? "Envia /stop para silenciar." : "Envia /start para voltares a receber."),
      e(`Prognósticos enviados: ${store.trackedPicks.filter((p) => p.settledAt).length} já com resultado, ${store.trackedPicks.filter((p) => !p.settledAt).length} à espera.`),
    ].join("\n");
  } else {
    reply = helpText();
    withButtons = true;
  }

  const changed = parsed.command === "start" || parsed.command === "stop" || (parsed.command === "ev" && typeof parsed.value === "number");
  if (changed) await noteChange(prev).catch(() => undefined);
  // Sem base de dados, a memória partilhada guarda a escolha até o bot a poder passar para lá.
  if (changed && memoryUnknown() && !sharedMemory()) {
    reply = e("A base de dados está em pausa e não consigo guardar a tua escolha. Repete o comando quando ela voltar.");
  }
  await persistStoreAsync(store);
  if (canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: 20, minIntervalMs: 800 }).allowed) {
    const r = await sendTelegramMessage(chatIdRaw, reply, withButtons && privateChat ? { replyMarkup: KEYBOARD } : parsed.command === "alertas" ? { replyMarkup: alertsButtons(prev) } : view ? { replyMarkup: viewButtons(view) } : {});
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
        allowed_updates: UPDATES,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (resp.ok && data.ok) await setBotMenu();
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
  if (action === "webhook") return handleBotWebhook(req, res);
  if (action === "setup-webhook") return handleSetupWebhook(req, res);
  return res.status(404).json({ error: "unknown_telegram_action" });
}
