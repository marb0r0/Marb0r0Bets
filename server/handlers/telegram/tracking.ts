import { tipKey, type LiveTip } from "../../../src/lib/conversa.ts";
import type { deliveredCards } from "../../telegram-cartoes.ts";
import { MODEL_EVIDENCE } from "../../../src/lib/model-evidence.ts";
import { fetchFootballBoardByDateDirect, type MatchView } from "../../../src/lib/football.ts";
import { PRIORITY_LEAGUE_IDS } from "../../../src/lib/priority-leagues.ts";
import type { QuantFamily } from "../../../src/lib/quant-innovations.ts";
import { settleAuditArchiveByPickId } from "../../../src/lib/prediction-audit.ts";
import { recordAgentErrorPostMortem, updateProAgentsHedge } from "../../../src/lib/pro-agents.ts";
import { canSendToChat, evaluateTrackedPickOutcome, formatLearningSummary, formatPickResultAlert, recordChatSend, recordLearningOutcome, type TelegramTrackedPick } from "../../../src/lib/telegram-alerts.ts";
import { getTargetSubscribers, sleep, sendTelegramMessage } from "../telegram.ts";
import { type TelegramStore, AUTO_CHAT_MAX_PER_HOUR, hasTime, SEND_BUDGET_MS } from "./store.ts";
import { utcYyyymmddOffset, loadWorkspaceHistoricalResults } from "./scan.ts";

export function computeQuarterKellyForTracking(probability: number, odds: number): number | null {
  if (!MODEL_EVIDENCE.validated || !Number.isFinite(probability) || !Number.isFinite(odds) || odds <= 1) return null;
  const b = odds - 1;
  const fullKelly = (b * probability - (1 - probability)) / b;
  if (fullKelly <= 0) return null;
  return Number(Math.min(3, Math.max(0.25, fullKelly * 0.25 * 100)).toFixed(2));
}

export function pushTrackedPickUnique(store: TelegramStore, pick: TelegramTrackedPick): void {
  if (!store.trackedPicks.some((p) => p.id === pick.id)) {
    store.trackedPicks.push(pick);
  }
}

/**
 * Liquida automaticamente prognósticos guardados (pré-live e ao vivo)
 * enviando 🟢 GREEN / 🔴 RED / ⚪ VOID como reply direto à mensagem original
 * e alimentando o motor de aprendizagem contínua.
 */
export async function settleTrackedPicks(
  store: TelegramStore,
  matches: MatchView[],
  options?: { fetchYesterdayIfMissing?: boolean; appUrl?: string | null }
): Promise<{ checked: number; settled: number }> {
  // As apostas da página Ao vivo já se fecham com o próprio cartão.
  const pending = (store.trackedPicks ?? []).filter((p) => !p.settledAt && !p.id.startsWith(LIVE_ID));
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
    if (!hasTime(SEND_BUDGET_MS)) break;
    const match = byId.get(pick.matchId);
    if (!match || (match.phase !== "in" && match.phase !== "post")) continue;
    // Jogo adiado ou cancelado: sem marcador não há resultado a fechar.
    if (match.homeScore === null || match.awayScore === null) continue;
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
  if (settled > 0 && hasTime(SEND_BUDGET_MS) && decidedTotal >= store.learning.lastReportAtCount + 10) {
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

const LIVE_ID = "vivo:";
/** Junta ao registo do bot as apostas ao vivo que seguiram em cartão, para contarem no resumo do dia e na aprendizagem. */
export function trackLiveCards(store: TelegramStore, tips: readonly LiveTip[], sent: Awaited<ReturnType<typeof deliveredCards>>): void {
  for (const tip of tips) {
    const card = sent[tipKey(tip)];
    if (!card || tip.sport) continue;
    for (const [chatId, messageId] of Object.entries(card.chats)) {
      const id = `${LIVE_ID}${tipKey(tip)}:${chatId}`;
      pushTrackedPickUnique(store, {
        id, chatId, messageId, matchId: tip.matchId, leagueId: "", league: tip.liga, home: tip.casa_.nome, away: tip.fora_.nome, market: tip.market, selection: `${tip.casa_.nome} vs ${tip.fora_.nome} · ${tip.title}`,
        odds: tip.casa ? tip.odds : 1, probability: tip.probability, stakeUnits: null, placedAt: tip.em, placedPhase: "in", placedMinute: Number.parseInt(tip.minuto, 10) || null, placedScore: `${tip.ao[0]}-${tip.ao[1]}`, settledAt: null, outcome: null,
      });
      const pick = store.trackedPicks.find((p) => p.id === id);
      if (!pick || pick.settledAt || (tip.won === undefined && !tip.nula)) continue;
      pick.outcome = tip.nula ? "VOID" : tip.won ? "GREEN" : "RED";
      pick.settledAt = tip.fim ?? new Date().toISOString();
      recordLearningOutcome(store.learning, pick, pick.outcome, pick.settledAt);
    }
  }
}
