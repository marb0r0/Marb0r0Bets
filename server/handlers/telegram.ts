import { dayOf } from "../../src/lib/day-picks.ts";
import { ptTelegram } from "../../src/pt/texto.ts";
import { matchApiFootballOdds } from "../api-football.ts";
import { lisbonDateKey, lisbonDateOffsetKey, lisbonHourMinute, lisbonShortDateLabel, safeEqualSecret } from "./telegram/helpers.ts";
import { MODEL_EVIDENCE, UNVALIDATED_MODEL_NOTE } from "../../src/lib/model-evidence.ts";
import { applyHistoricalStrengthToMatch, fetchFootballBoardByDateDirect, footballDateKey, type MatchView } from "../../src/lib/football.ts";
import { loadClubs, loadLeagueHistory, loadCounts, loadPublicPicks, loadSeal, loadSeason, loadSportPicks, primeClubElo } from "../dados.ts";
import { addOpenGames, openDay } from "../open-games.ts";
import { buildBetTiers } from "../../src/lib/bet-tiers.ts";
import { rankClubs } from "../../src/lib/duelo.ts";
import { BOT_MENU, BUTTONS, dayPicksHeader, findTeamMatch, countLines, formatCounts, formatDayPicks, formatDuel, formatPublicRecord, formatSeason, formatSportPicks, formatTeamMatch, helpText, KEYBOARD, viewButtons, type View } from "../../src/lib/telegram-escolhas.ts";
import { ensureButtons, handleCallback, UPDATES, viewText, type Callback } from "./telegram/botoes.ts";
import { noteBotTip } from "../conversa.ts";
import { pickLiveCall, pickOvertaking, probabilitiesByMarket, sourceOf, type SentForecast } from "../../src/lib/telegram-forecast.ts";
import { PRIORITY_LEAGUE_IDS } from "../../src/lib/priority-leagues.ts";
import type { QuantFamily } from "../../src/lib/quant-innovations.ts";
import { appendAuditRecord, createPredictionAuditRecord, summarizePredictionAuditArchive } from "../../src/lib/prediction-audit.ts";
import { ALL_AGENT_FAMILIES, shouldAbstainFromPick } from "../../src/lib/pro-agents.ts";
import { runQuantMatrix1024Audit } from "../../src/lib/quant-matrix-1000.ts";
import { formatAutonomousStudyReport } from "../autonomous-study.ts";
import { canSendToChat, computeAlertDedupeKey, escapeTelegramMarkdownV2, evaluateLiveOddsMovement, filterAlertCandidates, formatAudit1024Report, formatDailySummaryAlert, formatFullDailySlateMessages, formatGroupWelcomeCard, formatLearningSummary, formatLiveEdgeAlert, formatLiveReadingAlert, formatPreLiveReadingCard, formatSinglePickCard, getLearnedMinEdgeBoost, getLearningScoreAdjustment, hasActiveTrackedPickForMatch, isValidPublicHttpUrl, parseBotCommand, recordChatSend, type TelegramAlertCandidate, type TelegramLiveEventInput, type TelegramPreLiveReading, type TelegramRichContext, type TelegramSubscriberPrefs } from "../../src/lib/telegram-alerts.ts";
import { hasValidSession, isAuthConfigured, requireSameOrigin } from "../auth.ts";
import { checkRateLimit, getClientAddress, parseJsonBody, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { type TelegramStore, IS_SERVERLESS_VERCEL, CHAT_ID_REGEX, TELEGRAM_MIN_EDGE, TELEGRAM_MIN_EV, TELEGRAM_MIN_HISTORY, DAILY_SLATE_BATCH_SIZE, LIVE_CARDS_BATCH_SIZE, LIVE_MAX_PER_MATCH, AUTO_CHAT_MAX_PER_HOUR, type PersistenceMode, getPersistenceMode, startRunClock, hasTime, PREPARE_BUDGET_MS, SEND_BUDGET_MS, hydrateStoreAsync, persistStoreAsync, memoryUnknown, readHeader, withCarriedState } from "./telegram/store.ts";
import { apiFootballKey } from "../env.ts";
import { type CandidateScanDiagnostics, type CandidateScanResult, lastDecisionScanDiagnostics, todayUtcYyyymmdd, refreshApiFootballOdds, backfillHistoricalResults, loadWorkspaceHistoricalResults, loadFootballCandidatesAsync } from "./telegram/scan.ts";
import { fetchTelegramRichContext, inferMarketCodeFromReading, buildPreLiveReadings, computeLiveForecastSafe, parseRedCardsFromContext, parseShotsOnTargetTotal, buildLiveReading } from "./telegram/reading.ts";
import { computeQuarterKellyForTracking, pushTrackedPickUnique, settleTrackedPicks } from "./telegram/tracking.ts";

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

  // Um prognóstico por jogo antes do apito inicial, seja qual for o mercado.
  const sentBefore = new Set(Object.keys(store.sentKeys));
  const alreadySent = (matchId: string) => sentBefore.has(computeAlertDedupeKey("pre", matchId, "radar"));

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
  const todayReadingsAll = buildPreLiveReadings(scanResult.matches, { onlyLisbonDate: todayLisbon });
  const targetReadingsAll =
    todayReadingsAll.length > 0
      ? todayReadingsAll
      : buildPreLiveReadings(scanResult.matches);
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
      appUrl,
      picks: dayPicksHeader(await loadPublicPicks().catch(() => null), dateKey),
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
    // Vai dentro do resumo que já existia: não é mais uma mensagem.
    const counts = countLines(await loadCounts().catch(() => null), dateKey, ["dia", "mes"]);
    const messages = formatDailySummaryAlert({
      counts,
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
              counts,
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
      if (!hasTime(PREPARE_BUDGET_MS)) break;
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
        if (!hasTime(SEND_BUDGET_MS)) break;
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
              modelProb: card.reading.fairProbPct / 100,
              calibratedProb: card.reading.fairProbPct / 100,
              historicalMatches: card.match.historicalMatches,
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
              probability: Number((card.reading.fairProbPct / 100).toFixed(4)),
              fairOddsProb: Number((card.reading.fairProbPct / 100).toFixed(4)),
              agentSnapshot: card.reading.agentSnapshot,
              auditId: auditRec.auditId,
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
      .filter((p) => passesLearnedPreEdge(p) && !alreadySent(p.matchId) && !hasActiveTrackedPickForMatch(store.trackedPicks, p.matchId, sub.chatId, "pre"))
      .slice(0, DAILY_SLATE_BATCH_SIZE);
    if (filtered.length === 0) continue;

    let subSentCount = 0;
    for (const p of filtered) {
      if (!hasTime(PREPARE_BUDGET_MS)) break;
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
function preMatchForecast(store: TelegramStore, match: MatchView): SentForecast {
  const probabilities = probabilitiesByMarket(match.markets);
  const pick = store.trackedPicks.find((p) => p.matchId === match.id && p.placedPhase === "pre");
  const market = pick && probabilities[pick.market] !== undefined
    ? pick.market
    : (["1", "X", "2"] as const).reduce((best, code) => ((probabilities[code] ?? 0) > (probabilities[best] ?? 0) ? code : best));
  const label = market === "1" ? `Vitória ${match.home}` : market === "2" ? `Vitória ${match.away}` : market === "X" ? "Empate" : market;
  return { market, label, probabilities, count: 0 };
}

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
  let scoreChanges = 0, sent = 0, failed = 0, liveCardsSent = 0;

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

    let eventBadge = "NOVO PROGNÓSTICO NA FRENTE";
    if (previous && previous.score !== score) {
      scoreChanges++;
      const scorer = hs > (previous.homeScore ?? 0) ? match.home : as > (previous.awayScore ?? 0) ? match.away : null;
      eventBadge = scorer ? `GOLO DE ${scorer.toUpperCase()} · NOVO PROGNÓSTICO` : "RESULTADO ALTERADO · NOVO PROGNÓSTICO";
    }
    let sentForecast = previous?.sent;
    let redCards = previous?.redCards ?? null;

    // Só há mensagem quando outro prognóstico passa à frente do último enviado para este jogo.
    if ((sentForecast?.count ?? 0) < LIVE_MAX_PER_MATCH && liveCardsSent < LIVE_CARDS_BATCH_SIZE && hasTime(PREPARE_BUDGET_MS)) {
      const liveCtx = await fetchTelegramRichContext(match);
      const parsedRed = parseRedCardsFromContext(liveCtx);
      if (parsedRed && redCards && (parsedRed.home > redCards.home || parsedRed.away > redCards.away)) {
        eventBadge = `EXPULSÃO · ${(parsedRed.home > redCards.home ? match.home : match.away).toUpperCase()} · NOVO PROGNÓSTICO`;
      }
      redCards = parsedRed ?? redCards;
      const liveForecast = computeLiveForecastSafe(match, liveCtx);
      const nextCall = pickOvertaking({
        match,
        minute,
        homeScore: hs,
        awayScore: as,
        shotsOnTarget: parseShotsOnTargetTotal(liveCtx),
        forecast: liveForecast,
        learning: store.learning,
        sent: sentForecast ?? preMatchForecast(store, match),
      });
      if (nextCall?.market && liveForecast) {
        const text = formatLiveReadingAlert({
          ...buildLiveReading(match, minute, score, liveOdds, {
            eventBadge,
            nextCallLabel: nextCall.label,
            nextCallReason: nextCall.reason,
            liveForecast,
            pressureNote: liveCtx.pressure?.note,
          }),
          context: liveCtx,
        }, appUrl);
        let delivered = 0;
        for (const sub of targets) {
          if (!canSendToChat(store.rateLimits, sub.chatId, Date.now(), { maxPerHour: AUTO_CHAT_MAX_PER_HOUR }).allowed) continue;
          if (sent > 0) await sleep(1100);
          const r = await sendTelegramMessage(sub.chatId, text);
          if (r.ok) {
            recordChatSend(store.rateLimits, sub.chatId);
            store.stats.sentCount++;
            store.stats.lastLiveAt = new Date().toISOString();
            sent++;
            delivered++;
            if (nextCall.market && nextCall.probability !== null) {
              const pickId = `livecall:${match.id}:${nextCall.market}:${sub.chatId}`;
              const liveOdd = liveOdds ? (nextCall.market === "1" ? liveOdds.home : nextCall.market === "2" ? liveOdds.away : 1.0) : 1.0;
              const emittedAt = new Date(now).toISOString();
              const liveProb = nextCall.probability;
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
                probability: nextCall.probability,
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
        if (delivered > 0) {
          if (nextCall.probability !== null) await noteBotTip(match, sourceOf(nextCall.market), nextCall.probability, "Enviada no Telegram.").catch(() => false);
          liveCardsSent++;
          sentForecast = {
            market: nextCall.market,
            label: nextCall.label,
            probabilities: probabilitiesByMarket(liveForecast.markets),
            count: (sentForecast?.count ?? 0) + 1,
          };
        }
      }
    }

    store.liveSnapshots[match.id] = {
      score,
      homeScore: hs,
      awayScore: as,
      phase: "in",
      redCards,
      odds: liveOdds,
      ...(sentForecast ? { sent: sentForecast } : {}),
      updatedAt: now,
    };
  }
  const active=new Set(live.map(m=>m.id));
  for (const [id,snapshot] of Object.entries(store.liveSnapshots)) if (!active.has(id) && now-snapshot.updatedAt>86400000) delete store.liveSnapshots[id];

  await persistStoreAsync(store);
  return {
    ok:true,scanned:live.length,scoreChanges,sent,failed,settled:settlement.settled,persistenceMode,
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
  const [result] = await Promise.all([withCarriedState(req, () => runScheduledLiveScan()), ensureButtons().catch(() => false)]);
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
  const siteUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
  let reply = "";
  let withButtons = false, view: View | null = null;
  const picksReply = parsed.command === "picks" ? await viewText({ kind: "p" }) : null;
  if (parsed.command === "start") {
    prev.active = true;
    prev.updatedAt = new Date().toISOString();
    store.subscribers[chatIdRaw] = prev;
    reply = `*${e("Alertas Marb0r0Bets ativados")}*\n${e("Recebes a lista de jogos às 00:01, um prognóstico por jogo antes de começar, outro ao vivo só se algum lhe passar à frente, e o resumo às 23:59.")}\n\n${helpText()}`;
    withButtons = true;
    await setBotMenu();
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
    const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL);
    await primeClubElo();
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
        const nextCall = pickLiveCall({ match: m, minute, homeScore: hs, awayScore: as, shotsOnTarget: parseShotsOnTargetTotal(ctx), forecast: liveForecast, learning: store.learning });
        // O que o bot envia conta nos resultados da app.
        if (nextCall.market && nextCall.probability !== null) await noteBotTip(m, sourceOf(nextCall.market), nextCall.probability, "Enviada no Telegram.").catch(() => false);
        outLive.push(
          formatLiveReadingAlert(
            {
              ...buildLiveReading(m, minute, score, liveOdds, {
                eventBadge: "AO VIVO · PROGNÓSTICO",
                nextCallLabel: nextCall.label,
                nextCallReason: nextCall.reason,
                liveForecast,
                pressureNote: ctx.pressure?.note,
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

  if (memoryUnknown() && (parsed.command === "start" || parsed.command === "stop" || (parsed.command === "ev" && typeof parsed.value === "number"))) {
    reply = e("A base de dados está em pausa e não consigo guardar a tua escolha. Repete o comando quando ela voltar.");
  }
  await persistStoreAsync(store);
  if (canSendToChat(store.rateLimits, chatIdRaw, Date.now(), { maxPerHour: 20, minIntervalMs: 800 }).allowed) {
    const r = await sendTelegramMessage(chatIdRaw, reply, withButtons && privateChat ? { replyMarkup: KEYBOARD } : view ? { replyMarkup: viewButtons(view) } : {});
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
  if (action === "live-webhook") return handleLiveWebhook(req, res);
  if (action === "webhook") return handleBotWebhook(req, res);
  if (action === "setup-webhook") return handleSetupWebhook(req, res);
  return res.status(404).json({ error: "unknown_telegram_action" });
}
