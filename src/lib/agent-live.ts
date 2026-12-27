import { isRetiredAgent } from "./agent-evidence.ts";
import { describePressure } from "./match-pressure.ts";
import { calculateLiveForecast, calculateMarketProbabilities, isFullTimeMarketSettled, scoreMatrix, type LiveTelemetrySnapshot, type MatchDetail, type MatchView } from "./football.ts";
import { decorrelateAgentVotes } from "./evolution-agents.ts";
import { loadHistoricalResults } from "./historical-ledger.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import { loadAgentLearningState, type AgentLearningState } from "./agent-learning.ts";
import { buildAutonomousLiveAgents } from "./autonomous-agents.ts";
import { buildMatchPropsForecast, type MatchPropsForecast } from "./props-markets.ts";
import { detectLiveAgentPhase } from "./agent-engine.ts";
import { type AgentConsensusVote, type MatchAgentContext, type LiveReliabilityBreakdown, type LiveSupervisorDecision, type LiveMarketCategory, type LiveMarketOpportunity, type LiveMatchStudy, type LiveMatchAgentReport } from "./agent-types.ts";
import { pct, analyzeForm } from "./agent-prematch.ts";

export type LiveAgentOptions = {
  previousTelemetry?: LiveTelemetrySnapshot | null;
  degradedLiveCategories?: string[];
  learningState?: AgentLearningState | null;
};

/** O cartão, a análise e o registo pedem o mesmo estudo do mesmo jogo: faz-se uma vez por cada atualização. */
const studied = new WeakMap<MatchView, { key: unknown[]; report: LiveMatchAgentReport }>();
export function runLiveMatchAgents(
  match: MatchView,
  detail?: MatchDetail | null,
  context?: MatchAgentContext | null,
  familyWeights?: Record<string, number>,
  options?: LiveAgentOptions
): LiveMatchAgentReport {
  const key = [detail ?? null, context ?? null, familyWeights ?? null, options?.previousTelemetry ?? null, options?.degradedLiveCategories?.join("|") ?? "", options?.learningState ?? null];
  const kept = studied.get(match);
  if (kept && kept.key.every((value, i) => value === key[i])) return kept.report;
  const report = studyLiveMatch(match, detail, context, familyWeights, options);
  studied.set(match, { key, report });
  return report;
}

function studyLiveMatch(
  match: MatchView,
  detail?: MatchDetail | null,
  _context?: MatchAgentContext | null,
  familyWeights?: Record<string, number>,
  options?: LiveAgentOptions
): LiveMatchAgentReport {
  let resolvedLearning: AgentLearningState | null = options?.learningState ?? null;
  if (!resolvedLearning && typeof window !== "undefined") {
    try {
      resolvedLearning = loadAgentLearningState(window.localStorage);
    } catch {
      resolvedLearning = null;
    }
  }
  const phaseId = detectLiveAgentPhase(match.detail);
  const fc = calculateLiveForecast(
    match,
    detail?.statistics,
    detail?.timeline,
    detail?.lineups,
    options?.previousTelemetry
  );
  const tel = fc?.telemetrySummary;
  const minute = fc?.minute ?? null;
  const degradedLiveCategories = options?.degradedLiveCategories ?? [];

  const hasForm =
    analyzeForm(match.formHome).games >= 3 && analyzeForm(match.formAway).games >= 3;
  const hasHist = match.modelSource === "historical-strength" && match.historicalMatches >= 8;

  const pick1X2 = (h: number, d: number, a: number): "1" | "X" | "2" =>
    h >= d && h >= a ? "1" : d >= a ? "X" : "2";
  const scoreDiff = fc ? fc.score.home - fc.score.away : 0;
  const canVoteLiveWin = (side: "1" | "2"): boolean => {
    if (!fc || fc.varFreezeAlert || fc.scoreReconciled === false) return false;
    if (side === "1") {
      if (scoreDiff <= -2) return false;
      if (fc.minute >= 60 && scoreDiff < 0 && fc.probabilities.home < 0.18) return false;
      return fc.probabilities.home >= 0.14;
    }
    if (scoreDiff >= 2) return false;
    if (fc.minute >= 60 && scoreDiff > 0 && fc.probabilities.away < 0.18) return false;
    return fc.probabilities.away >= 0.14;
  };
  const gateLiveVote = (v: "1" | "X" | "2" | "neutro"): "1" | "X" | "2" | "neutro" => {
    if (!fc || fc.varFreezeAlert || fc.scoreReconciled === false) return "neutro";
    if (v === "1" || v === "2") return canVoteLiveWin(v) ? v : "neutro";
    if (v === "X" && Math.abs(scoreDiff) >= 2 && fc.probabilities.draw < 0.18) return "neutro";
    return v;
  };

  let liveHistForProps: HistoricalMatchResult[] = [];
  if (typeof window !== "undefined") {
    try {
      liveHistForProps = loadHistoricalResults(window.localStorage);
    } catch {
      liveHistForProps = [];
    }
  }
  const livePropsForecast: MatchPropsForecast | null = buildMatchPropsForecast({
    match,
    historicalResults: liveHistForProps,
    adjustedXg: fc ? fc.remainingXg : null,
    lineups: detail?.lineups ?? _context?.lineups ?? null,
    liveDetail: detail ?? null,
    scorerLeaders: _context?.scorerLeaders ?? null,
    standings: _context?.standings
      ? { homeRank: _context.standings.homeRank, awayRank: _context.standings.awayRank }
      : null,
  });

  const everyVote: AgentConsensusVote[] = [
    (() => {
      if (!hasHist && !hasForm && match.priorSource !== "odds") {
        return {
          id: "live-prior",
          agent: "Prior Pré-Jogo (Dixon–Coles)",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem histórico nem forma mínima para sustentar o prior pré-jogo.",
        };
      }
      const prior = match.priorSource === "odds" ? match.model : match.modelRaw;
      const pCode = pick1X2(prior.home, prior.draw, prior.away);
      const xgDiff = match.homeXg - match.awayXg;
      const st = _context?.standings;
      const priorRaw: "1" | "X" | "2" | "neutro" =
        Math.abs(xgDiff) < 0.2 ? (prior.draw >= 0.27 ? "X" : "neutro") : pCode;
      const stalePre =
        Boolean(fc && fc.minute >= 60 && ((scoreDiff >= 2 && priorRaw !== "1") || (scoreDiff <= -2 && priorRaw !== "2")));
      const priorVote = stalePre ? ("neutro" as const) : fc ? gateLiveVote(priorRaw) : priorRaw;
      const rankAdvantageHome =
        st?.homeRank != null && st?.awayRank != null ? st.awayRank - st.homeRank : 0;
      const alignedWithTable =
        (priorVote === "1" && rankAdvantageHome >= 4) ||
        (priorVote === "2" && rankAdvantageHome <= -4);
      const tableStr =
        st?.homeRank != null && st?.awayRank != null ? ` · Tabela #${st.homeRank} vs #${st.awayRank}` : "";
      return {
        id: "live-prior",
        agent: "Prior Pré-Jogo (Dixon–Coles)",
        family: "Modelo de golos",
        status: "executed" as const,
        vote: priorVote,
        confidence: priorVote === "neutro" ? 0.45 : Math.min(0.84, (hasHist ? 0.72 : 0.52) + (alignedWithTable ? 0.04 : 0)),
        reason: match.priorSource === "odds"
          ? `Odds antes do jogo: golos esperados ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`
          : hasHist
          ? `Base histórica (${match.historicalMatches}j): xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`
          : `Base de forma recente: xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLiveXg && !tel.hasShotsOnTarget && !tel.hasTotalShots)) {
        return {
          id: "live-xg-pace",
          agent: "Ritmo Ofensivo Live (xG / Remates)",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar xG ao vivo ou remates publicados pela ESPN.",
        };
      }
      const pair = tel.liveXg ?? tel.shotsOnTarget ?? tel.totalShots!;
      const scale = tel.liveXg ? 1 : tel.shotsOnTarget ? 0.3 : 0.1;
      const diff = (pair.home - pair.away) * scale;
      const vote = gateLiveVote(
        diff >= 0.35
          ? "1"
          : diff <= -0.35
            ? "2"
            : scoreDiff === 0 && fc.probabilities.draw >= 0.27 && Math.abs(diff) <= 0.14
              ? "X"
              : "neutro"
      );
      const label = tel.liveXg
        ? `xG ${pair.home.toFixed(2)}–${pair.away.toFixed(2)}`
        : tel.shotsOnTarget
          ? `Rem. enquadrados ${pair.home}–${pair.away}`
          : `Remates ${pair.home}–${pair.away}`;
      return {
        id: "live-xg-pace",
        agent: "Ritmo Ofensivo Live (xG / Remates)",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.9, (tel.liveXg ? 0.62 : 0.54) + Math.min(0.26, Math.abs(diff) * 0.22)),
        reason: `${label} ao min. ${fc.minute}'.`,
      };
    })(),
    (() => {
      const pressure = detail?.pressure ?? null;
      if (fc && pressure?.recentTilt != null && pressure.lastMinute >= 10) {
        const recent = pressure.recentTilt;
        const xgGap = pressure.recentXg.home - pressure.recentXg.away;
        const vote = gateLiveVote(recent >= 0.62 && xgGap > -0.1 ? "1" : recent <= 0.38 && xgGap < 0.1 ? "2" : "neutro");
        return {
          id: "live-pressure",
          agent: "Pressão Territorial & Cantos",
          family: "Ritmo live",
          status: "executed" as const,
          vote,
          confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.5 + Math.abs(recent - 0.5) * 0.7),
          reason: `${describePressure(pressure, match.home, match.away)}. Golos esperados nesse período: ${pressure.recentXg.home.toFixed(2)}–${pressure.recentXg.away.toFixed(2)}. Bolas recuperadas no campo adversário: ${pressure.home.highRegains}–${pressure.away.highRegains}.`,
        };
      }
      if (!fc || !tel || (!tel.hasCorners && !tel.hasPossession)) {
        return {
          id: "live-pressure",
          agent: "Pressão Territorial & Cantos",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Cantos e posse ainda indisponíveis.",
        };
      }
      const cornerGap = tel.corners ? tel.corners.home - tel.corners.away : 0;
      const possGap = tel.possession ? (tel.possession.home - tel.possession.away) / 10 : 0;
      const recentMomShift =
        fc.recentMomentum?.dominantSide === "home"
          ? 0.9
          : fc.recentMomentum?.dominantSide === "away"
            ? -0.9
            : 0;
      const pressureScore = cornerGap * 0.65 + possGap * 0.5 + recentMomShift;
      const vote = gateLiveVote(
        pressureScore >= 2.2 ? "1" : pressureScore <= -2.2 ? "2" : "neutro"
      );
      return {
        id: "live-pressure",
        agent: "Pressão Territorial & Cantos",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.55 + Math.abs(pressureScore) * 0.05),
        reason: [
          tel.corners ? `Cantos ${tel.corners.home}–${tel.corners.away}` : "",
          tel.possession ? `Posse ${tel.possession.home}%–${tel.possession.away}%` : "",
          fc.recentMomentum ? fc.recentMomentum.summary : fc.momentumNote ?? "",
        ]
          .filter(Boolean)
          .join(" · "),
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-gamestate",
          agent: "Estado do Marcador & Prob. 1X2",
          family: "Risco e decisão",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Marcador ou relógio oficial indisponível.",
        };
      }
      const pCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const pTop = Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      return {
        id: "live-gamestate",
        agent: "Estado do Marcador & Prob. 1X2",
        family: "Risco e decisão",
        status: "executed" as const,
        vote: pCode,
        confidence: pTop,
        reason: `${fc.score.home}–${fc.score.away} (${fc.minute}') · Poisson condicionado aponta ${pCode} (${pct(pTop)}).`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar estado disciplinar.",
        };
      }
      const redFactorHome = fc.liveFactors?.some((f) => f.includes("Expulsão casa"));
      const redFactorAway = fc.liveFactors?.some((f) => f.includes("Expulsão fora"));
      const riskH = fc.secondYellowRisk?.home ?? 0;
      const riskA = fc.secondYellowRisk?.away ?? 0;
      if (redFactorHome) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("2"),
          confidence: 0.76,
          reason: "Superioridade numérica do visitante por expulsão da casa.",
        };
      }
      if (redFactorAway) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("1"),
          confidence: 0.76,
          reason: "Superioridade numérica da casa por expulsão do visitante.",
        };
      }
      if (riskH >= 3 && riskA < 2) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("2"),
          confidence: 0.6,
          reason: `${riskH} titulares da casa amarelados em campo (risco 2.º amarelo).`,
        };
      }
      if (riskA >= 3 && riskH < 2) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("1"),
          confidence: 0.6,
          reason: `${riskA} titulares do visitante amarelados em campo (risco 2.º amarelo).`,
        };
      }
      const hasDisciplineEvidence = Boolean(tel?.hasLineups || tel?.hasTimeline);
      return {
        id: "live-discipline",
        agent: "Disciplina & Risco 2.º Amarelo",
        family: "Jogadores e disponibilidade",
        status: hasDisciplineEvidence ? ("executed" as const) : ("waiting" as const),
        vote: "neutro" as const,
        confidence: hasDisciplineEvidence ? 0.5 : 0,
        reason:
          hasDisciplineEvidence
            ? `Sem expulsões; amarelados ativos ${riskH} casa / ${riskA} fora.`
            : "Sem eventos disciplinares carregados.",
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLineups && !tel.hasTimeline)) {
        return {
          id: "live-tactics-subs",
          agent: "Substituições Táticas & Banco",
          family: "Tática e alinhamentos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Onzes ou substituições ainda indisponíveis.",
        };
      }
      const subPushHome = fc.liveFactors?.some((f) => f.includes("Subs ofensivas casa"));
      const subPushAway = fc.liveFactors?.some((f) => f.includes("Subs ofensivas fora"));
      const vote = gateLiveVote(subPushHome ? "1" : subPushAway ? "2" : "neutro");
      return {
        id: "live-tactics-subs",
        agent: "Substituições Táticas & Banco",
        family: "Tática e alinhamentos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : 0.62,
        reason:
          fc.liveFactors?.filter((f) => f.includes("Subs") || f.includes("fecha")).join(" · ") ||
          `Banco e substituições monitorizadas ao min. ${fc.minute}'.`,
      };
    })(),
    (() => {
      if (!fc || !fc.nextGoal) {
        return {
          id: "live-next-goal",
          agent: "Modelo de Próximo Golo (Hazard)",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar intensidade restante.",
        };
      }
      const ng = fc.nextGoal;
      const leaderCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const nextVote = gateLiveVote(
        ng.drawNone >= 0.52
          ? leaderCode
          : ng.home >= ng.away + 0.08
            ? "1"
            : ng.away >= ng.home + 0.08
              ? "2"
              : "neutro"
      );
      return {
        id: "live-next-goal",
        agent: "Modelo de Próximo Golo (Hazard)",
        family: "Modelo de golos",
        status: "executed" as const,
        vote: nextVote,
        confidence: nextVote === "neutro" ? 0.5 : Math.max(0.55, Math.min(0.88, Math.max(ng.home, ng.away, ng.drawNone))),
        reason: `Próx. golo: Casa ${pct(ng.home)} · Sem golo ${pct(ng.drawNone)} · Fora ${pct(ng.away)}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-integrity-var",
          agent: "Auditoria VAR & Telemetria Live",
          family: "Aprendizagem e validação",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Bloqueado: relógio não numérico ou marcador em falta.",
        };
      }
      if (fc.varFreezeAlert || fc.scoreReconciled === false || fc.minute >= 90) {
        return {
          id: "live-integrity-var",
          agent: "Auditoria VAR & Telemetria Live",
          family: "Aprendizagem e validação",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: fc.varFreezeAlert
            ? "Veto preventivo: revisão VAR recente ativa."
            : fc.scoreReconciled === false
              ? "Veto preventivo: marcador em dessincronização com a timeline."
              : "Tempo regulamentar atingido (90'+).",
        };
      }
      const pCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const trust = fc.liveTrustScore ?? 50;
      return {
        id: "live-integrity-var",
        agent: "Auditoria VAR & Telemetria Live",
        family: "Aprendizagem e validação",
        status: "executed" as const,
        vote: trust >= 48 ? pCode : "neutro",
        confidence: trust / 100,
        reason: `Telemetria ${trust}/100 (${fc.liveTrustGrade ?? "Moderada"}) · ${fc.volatilityLevel ?? "Controlada"}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLiveXg && !tel.hasShotsOnTarget && !tel.hasTotalShots)) {
        return {
          id: "live-shots-efficiency",
          agent: "Eficiência de Remates & Perigo Real",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar remates ou xG ao vivo para avaliar eficiência.",
        };
      }
      const hShots = Math.max(1, tel.totalShots?.home ?? tel.shotsOnTarget?.home ?? 1);
      const aShots = Math.max(1, tel.totalShots?.away ?? tel.shotsOnTarget?.away ?? 1);
      const hQual = tel.liveXg ? tel.liveXg.home / hShots : (tel.shotsOnTarget?.home ?? 0) / hShots;
      const aQual = tel.liveXg ? tel.liveXg.away / aShots : (tel.shotsOnTarget?.away ?? 0) / aShots;
      const effDiff = (tel.shotsOnTarget ? (tel.shotsOnTarget.home - tel.shotsOnTarget.away) * 0.14 : 0) + (hQual - aQual);
      const vote = gateLiveVote(effDiff >= 0.25 ? "1" : effDiff <= -0.25 ? "2" : "neutro");
      return {
        id: "live-shots-efficiency",
        agent: "Eficiência de Remates & Perigo Real",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Number(Math.min(0.84, 0.54 + Math.abs(effDiff) * 0.22).toFixed(3)),
        reason: tel.liveXg
          ? `Perigo/remate: Casa ${(tel.liveXg.home / hShots).toFixed(2)} xG/rem vs Fora ${(tel.liveXg.away / aShots).toFixed(2)}.`
          : `Enquadramento ${tel.shotsOnTarget?.home ?? 0}/${hShots} vs ${tel.shotsOnTarget?.away ?? 0}/${aShots}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-goals-window",
          agent: "Especialista de Totais & Janela de Golos",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar projeção restante ao vivo.",
        };
      }
      const remTotal = fc.remainingXg.home + fc.remainingXg.away;
      const goalGap = fc.remainingXg.home - fc.remainingXg.away;
      const over05Rem = fc.remainingMarkets?.over05Remaining ?? 0.5;
      const vote = gateLiveVote(
        over05Rem <= 0.42 && fc.score.home === fc.score.away
          ? "X"
          : goalGap >= 0.35 && remTotal >= 1.05
            ? "1"
            : goalGap <= -0.35 && remTotal >= 1.05
              ? "2"
              : "neutro"
      );
      return {
        id: "live-goals-window",
        agent: "Especialista de Totais & Janela de Golos",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(over05Rem, 1 - over05Rem, 0.52).toFixed(3)),
        reason: `Janela restante: ${remTotal.toFixed(2)} xG · +0,5 golos rest. ${pct(over05Rem)}${fc.addedMinutesEstimate ? ` (+${fc.addedMinutesEstimate}' est.)` : ""}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasCorners && !tel.hasFouls)) {
        return {
          id: "live-setpiece-corners",
          agent: "Bolas Paradas & Pressão de Cantos",
          family: "Tática e alinhamentos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Cantos e faltas ainda indisponíveis.",
        };
      }
      const cH = tel.corners?.home ?? 0;
      const cA = tel.corners?.away ?? 0;
      const cDiff = cH - cA;
      const vote = gateLiveVote(cDiff >= 3 ? "1" : cDiff <= -3 ? "2" : "neutro");
      return {
        id: "live-setpiece-corners",
        agent: "Bolas Paradas & Pressão de Cantos",
        family: "Tática e alinhamentos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Number(Math.min(0.82, 0.54 + Math.abs(cDiff) * 0.04).toFixed(3)),
        reason: `Cantos ${cH}–${cA}${tel.fouls ? ` · faltas ${tel.fouls.home}–${tel.fouls.away}` : ""}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-btts-cleansheet",
          agent: "Especialista Live BTTS & Baliza a Zeros",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar matriz ao vivo para BTTS e baliza a zeros.",
        };
      }
      const hCs = fc.markets.find((m) => m.name === "Casa sem sofrer")?.probability ?? 0;
      const aCs = fc.markets.find((m) => m.name === "Fora sem sofrer")?.probability ?? 0;
      const bttsP = fc.markets.find((m) => m.name === "BTTS — Sim")?.probability ?? 0;
      const vote: "1" | "X" | "2" | "neutro" =
        fc.score.home >= fc.score.away && hCs >= 0.6 && fc.remainingXg.away <= 0.42
          ? "1"
          : fc.score.away >= fc.score.home && aCs >= 0.6 && fc.remainingXg.home <= 0.42
            ? "2"
            : "neutro";
      return {
        id: "live-btts-cleansheet",
        agent: "Especialista Live BTTS & Baliza a Zeros",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(bttsP, hCs, aCs, 0.52).toFixed(3)),
        reason: `BTTS live ${pct(bttsP)} · Baliza zeros Casa ${pct(hCs)} / Fora ${pct(aCs)}.`,
      };
    })(),
    ...buildAutonomousLiveAgents({
      match,
      fc,
      detail,
      context: _context,
      hasHist,
      hasForm,
      learningState: resolvedLearning,
      livePropsForecast,
    }),
  ];
  const votes = everyVote.filter((v) => !isRetiredAgent(v.id));

  const liveFamilyWeights =
    familyWeights ??
    (resolvedLearning && Object.keys(resolvedLearning.familyWeightsLive).length > 0
      ? resolvedLearning.familyWeightsLive
      : undefined);
  const liveAgentWeights = resolvedLearning?.agentWeightsLive;
  const consensus = decorrelateAgentVotes(votes, liveFamilyWeights, liveAgentWeights);
  const executedAgents = votes.filter((v) => v.status === "executed").length;
  // Os votos explicam o jogo; a probabilidade é a do modelo medido (docs/AGENT_ARCHITECTURE.md).
  const effectiveFc = fc;

  const telemetryScore = !fc || !tel
    ? 0
    : tel.hasLiveXg
      ? 30
      : tel.hasShotsOnTarget
        ? 22
        : tel.hasTotalShots || tel.hasCorners || tel.hasPossession
          ? 14
          : 6;
  const priorScore = hasHist ? (match.historicalMatches >= 30 ? 20 : 14) : hasForm ? 7 : 0;
  const maturityScore =
    minute === null
      ? 0
      : minute >= 90
        ? 10
        : fc?.isHalfTime || (minute >= 25 && minute <= 85)
          ? 20
          : minute >= 15
            ? 14
            : 7;
  const syncScore = (tel?.hasLineups ? 8 : 0) + (tel?.hasTimeline ? 7 : 0);
  const integrityScore = !fc
    ? 0
    : (fc.scoreReconciled !== false ? 8 : 0) + (!fc.varFreezeAlert ? 7 : 0);
  const reliabilityTotal = Math.max(
    0,
    Math.min(100, telemetryScore + priorScore + maturityScore + syncScore + integrityScore)
  );
  const reliabilityBreakdown: LiveReliabilityBreakdown = {
    telemetryScore,
    priorScore,
    maturityScore,
    syncScore,
    integrityScore,
    total: reliabilityTotal,
    grade:
      reliabilityTotal >= 72 ? "Elevada" : reliabilityTotal >= 48 ? "Moderada" : "Baixa",
  };

  const blockers: string[] = [];
  const cautions: string[] = [];
  if (!fc) blockers.push("Relógio oficial ou marcador inválido para projeção Poisson.");
  if (fc?.varFreezeAlert) blockers.push("Congelamento VAR ativo nos últimos minutos.");
  if (fc?.scoreReconciled === false) blockers.push("Marcador e timeline de golos em dessincronização.");
  if (fc && fc.minute >= 90) blockers.push("Jogo em descontos finais / concluído.");

  if (fc && fc.minute < 15) cautions.push("Amostra inicial (<15') sujeita a elevada variância.");
  if (fc && !tel?.hasLiveXg && !tel?.hasShotsOnTarget) {
    cautions.push("Sem xG nem remates enquadrados ao vivo; modelo depende do prior pré-jogo.");
  }
  if (!hasHist) cautions.push("Prior baseado apenas em forma recente (<8 jogos históricos).");
  if (consensus.fractured) cautions.push("Consenso live dividido entre agentes.");
  if (fc && (fc.secondYellowRisk?.home ?? 0) >= 3) cautions.push("Equipa da casa com ≥3 amarelados em campo.");
  if (fc && (fc.secondYellowRisk?.away ?? 0) >= 3) cautions.push("Equipa visitante com ≥3 amarelados em campo.");

  let supervisor: LiveSupervisorDecision;
  if (blockers.length > 0) {
    supervisor = {
      decision: "abster",
      headline: "Abster ao vivo — integridade / janela encerrada",
      reason: blockers[0],
      blockers,
      cautions,
      recommendedAction: "Não executar entrada enquanto existir revisão VAR, dessincronização ou fim de jogo.",
    };
  } else if (
    reliabilityTotal < 55 ||
    (!tel?.hasLiveXg && !tel?.hasShotsOnTarget) ||
    consensus.fractured ||
    !fc
  ) {
    supervisor = {
      decision: "observar",
      headline: "Observar ao vivo — aguardar confirmação",
      reason:
        !tel?.hasLiveXg && !tel?.hasShotsOnTarget
          ? "Telemetria ofensiva ao vivo insuficiente; manter acompanhamento."
          : consensus.fractured
            ? "Agentes live sem maioria clara; aguardar consolidação do ritmo."
            : `Fiabilidade live ${reliabilityTotal}/100 abaixo do limiar para acompanhamento ativo.`,
      blockers,
      cautions,
      recommendedAction: "Comparar probabilidades justas com mercado externo antes de qualquer ação.",
    };
  } else {
    supervisor = {
      decision: "acompanhar",
      headline: consensus.topOutcome
        ? `Os agentes apontam para ${consensus.topOutcome === "1" ? match.home : consensus.topOutcome === "2" ? match.away : "o empate"} (${consensus.weightedConsensusPct.toFixed(0)}% de acordo)`
        : "Os agentes não estão de acordo",
      reason: `Fiabilidade dos dados: ${reliabilityTotal} em 100. Marcador e acontecimentos confirmados.`,
      blockers,
      cautions,
      recommendedAction: "Referência justa do modelo ativa (sem odds live de bookmaker verificadas no feed).",
    };
  }

  type CandidateInternal = LiveMarketOpportunity & {
    eqKey: string;
    conflictKey: string;
  };

  const evaluateLiveMatchStudy = (): LiveMatchStudy | null => {
    if (!fc) return null;
    const h = fc.score.home;
    const a = fc.score.away;
    const totalScore = h + a;
    const goalDiff = h - a;
    const min = fc.minute;

    const blockersList = blockers.slice();
    if (blockersList.length > 0) {
      return {
        status: "bloqueado",
        blockedReason: blockersList[0],
        tacticalState: fc.varFreezeAlert
          ? "Revisão VAR em curso"
          : fc.scoreReconciled === false
            ? "Dessincronização marcador/timeline"
            : "Reta final regulamentar (90'+)",
        paceLabel: "Equilibrado",
        paceRatio: 1,
        bestPick: null,
        topOpportunities: [],
        studySummary: `Estudo live em pausa: ${blockersList[0]}`,
        keyDrivers: blockersList,
      };
    }

    const baseHomeRem = fc.baselineRemainingXg?.home ?? Math.max(0.01, match.homeXg * (fc.remainingCurveFraction ?? 0.5));
    const baseAwayRem = fc.baselineRemainingXg?.away ?? Math.max(0.01, match.awayXg * (fc.remainingCurveFraction ?? 0.5));
    const baseFuture = scoreMatrix(baseHomeRem, baseAwayRem, -0.1, 10);
    const baseFinal = Array.from({ length: h + 11 }, () => Array.from({ length: a + 11 }, () => 0));
    let baseOver05Rem = 0;
    let baseOver15Rem = 0;
    let baseHomeGoalRem = 0;
    let baseAwayGoalRem = 0;
    let baseHomeRestWin = 0;
    let baseDrawRest = 0;
    let baseAwayRestWin = 0;
    baseFuture.forEach((row, hg) =>
      row.forEach((p, ag) => {
        baseFinal[h + hg][a + ag] += p;
        if (hg + ag >= 1) baseOver05Rem += p;
        if (hg + ag >= 2) baseOver15Rem += p;
        if (hg >= 1) baseHomeGoalRem += p;
        if (ag >= 1) baseAwayGoalRem += p;
        if (hg > ag) baseHomeRestWin += p;
        else if (hg === ag) baseDrawRest += p;
        else baseAwayRestWin += p;
      })
    );
    const baseMarkets = calculateMarketProbabilities(baseFinal);
    const baseMap = new Map(baseMarkets.map((m) => [m.name, m.probability]));
    const baseTotalRem = Math.max(0.05, baseHomeRem + baseAwayRem);
    const liveTotalRem = fc.remainingXg.home + fc.remainingXg.away;
    const paceRatio = fc.attackPace ?? 1;
    const paceLabel: LiveMatchStudy["paceLabel"] =
      paceRatio >= 1.24 ? "Frenético" : paceRatio >= 1.07 ? "Aberto" : paceRatio <= 0.84 ? "Fechado" : "Equilibrado";

    const homeAdvantageLive = fc.remainingXg.home - fc.remainingXg.away;
    const redHome = Boolean(fc.liveFactors?.some((f) => f.includes("Expulsão casa")));
    const redAway = Boolean(fc.liveFactors?.some((f) => f.includes("Expulsão fora")));
    const defLockHome = Boolean(fc.liveFactors?.some((f) => f.includes("Casa fecha com subs")));
    const defLockAway = Boolean(fc.liveFactors?.some((f) => f.includes("Fora fecha com subs")));
    const shotsPair = tel?.shotsOnTarget ?? tel?.totalShots ?? null;
    const xgRatioText = tel?.liveXg
      ? `xG live ${tel.liveXg.home.toFixed(2)}–${tel.liveXg.away.toFixed(2)}`
      : tel?.shotsOnTarget
        ? `remates enquadrados ${tel.shotsOnTarget.home}–${tel.shotsOnTarget.away}`
        : tel?.totalShots
          ? `remates ${tel.totalShots.home}–${tel.totalShots.away}`
          : "sem telemetria detalhada de remates";

    const tacticalState =
      goalDiff === 0
        ? h === 0
          ? paceLabel === "Fechado" && min >= 50
            ? "Nulo tático fechado com baixa produção ofensiva"
            : Math.abs(homeAdvantageLive) >= 0.25
              ? `${homeAdvantageLive > 0 ? match.home : match.away} domina o 0–0 (${xgRatioText})`
              : `Empate sem golos em ritmo ${paceLabel.toLowerCase()} (${xgRatioText})`
          : `Empate com golos (${h}–${a}) e tendência ${paceLabel.toLowerCase()} (${xgRatioText})`
        : Math.abs(goalDiff) === 1
          ? goalDiff > 0
            ? homeAdvantageLive >= 0.15
              ? `${match.home} controla vantagem mínima (${h}–${a}) e cria mais (${xgRatioText})`
              : `${match.away} em desvantagem mínima a pressionar pelo empate (${xgRatioText})`
            : homeAdvantageLive <= -0.15
              ? `${match.away} controla vantagem mínima (${h}–${a}) fora (${xgRatioText})`
              : `${match.home} em desvantagem mínima a empurrar o jogo (${xgRatioText})`
          : goalDiff >= 2
            ? `${match.home} com vantagem confortável (${h}–${a}) · ${defLockHome || paceLabel === "Fechado" ? "gestão de ritmo" : "jogo aberto"}`
            : `${match.away} com vantagem confortável (${h}–${a}) · ${defLockAway || paceLabel === "Fechado" ? "gestão de ritmo" : "jogo aberto"}`;

    const hRank = _context?.standings?.homeRank ?? null;
    const aRank = _context?.standings?.awayRank ?? null;
    const rankGapHome = hRank !== null && aRank !== null ? aRank - hRank : 0; // positive => home higher in table
    const injDiffHome = _context?.availability
      ? _context.availability.awayInjuries - _context.availability.homeInjuries
      : 0; // positive => away has more injuries
    const recentMom = fc.recentMomentum ?? null;

    const keyDrivers: string[] = [
      `Ritmo ${paceLabel.toLowerCase()} (×${paceRatio.toFixed(2)} vs o esperado antes do jogo)`,
      ...(recentMom ? [recentMom.summary] : []),
      ...(tel?.liveXg ? [`xG ao vivo: ${tel.liveXg.home.toFixed(2)} – ${tel.liveXg.away.toFixed(2)}`] : []),
      ...(tel?.shotsOnTarget ? [`Remates enquadrados: ${tel.shotsOnTarget.home} – ${tel.shotsOnTarget.away}`] : []),
      ...(tel?.corners ? [`Cantos: ${tel.corners.home} – ${tel.corners.away}`] : []),
      ...(hRank && aRank && Math.abs(rankGapHome) >= 5
        ? [`Tabela oficial: #${hRank} vs #${aRank}`]
        : []),
      ...(Math.abs(injDiffHome) >= 2 && _context?.availability
        ? [`Baixas: ${_context.availability.homeInjuries} casa / ${_context.availability.awayInjuries} fora`]
        : []),
      ...(fc.liveFactors?.filter((f) => !f.includes("VAR") && !f.includes("sincronização") && !f.startsWith("Últimos ")) ?? []),
    ].slice(0, 6);

    const voteHome = votes.filter((v) => v.status === "executed" && v.vote === "1").length;
    const voteDraw = votes.filter((v) => v.status === "executed" && v.vote === "X").length;
    const voteAway = votes.filter((v) => v.status === "executed" && v.vote === "2").length;
    const sideVotesLeader =
      consensus.topOutcome && consensus.weightedConsensusPct >= 55 ? consensus.topOutcome : null;

    const computeLiveAgentStatsBacking = (
      category: LiveMarketCategory,
      eqKey: string,
      marketName: string,
    ): { delta: number; alignedCount: number; avgHitRate: number | null; tag: string | null } => {
      const executed = votes.filter((v) => v.status === "executed");
      const wantHome = eqKey.includes("-1") || eqKey.includes("home") || eqKey.includes("h1") || /^Casa\b/i.test(marketName);
      const wantAway = eqKey.includes("-2") || eqKey.includes("away") || eqKey.includes("a1") || /^Fora\b/i.test(marketName);
      const liveSpecByCat: Partial<Record<LiveMarketCategory, Set<string>>> = {
        "Total de golos": new Set(["live-goals-window", "auto-live-over-remaining", "auto-live-over15-rem-pace", "auto-live-btts-remaining-window"]),
        "Ambas marcam": new Set(["live-btts-cleansheet", "auto-live-btts-remaining-window", "auto-live-clean-sheet-hold"]),
        "Cantos": new Set(["auto-live-corners-velocity", "auto-live-corners-race-advantage", "live-setpiece-corners", "auto-live-box-pressure", "auto-live-danger-ratio"]),
        "Remates enquadrados": new Set(["auto-live-sot-conversion-gap", "auto-live-sot-precision", "auto-live-shot-volume"]),
        "Cartões": new Set(["auto-live-cards-escalation", "auto-live-cards-over-threshold", "auto-live-discipline-card-trap", "auto-live-foul-aggression", "auto-live-disciplinary-suspension-risk"]),
        "Jogador a marcar": new Set(["auto-live-scorer-threat-active", "auto-live-goalscorer-on-pitch", "auto-live-sub-offensive-delta"]),
        "Handicap europeu": new Set(["auto-live-handicap-margin-hold", "auto-live-asian-handicap-cover", "auto-live-cushion-lock", "auto-live-projected-margin"]),
        "Dupla hipótese": new Set(["auto-live-draw-decay-clock", "auto-live-clean-sheet-hold", "auto-live-asian-handicap-cover", "auto-live-cushion-lock"]),
      };
      const catSet = liveSpecByCat[category];
      const aligned = executed.filter((v) => {
        if (catSet?.has(v.id)) {
          if (wantHome) return v.vote === "1" || v.vote === "neutro";
          if (wantAway) return v.vote === "2" || v.vote === "neutro";
          return true;
        }
        if (wantHome) return v.vote === "1";
        if (wantAway) return v.vote === "2";
        return v.id === "auto-live-agent-stats-gate" || v.id === "auto-live-category-calibrator";
      });
      if (!aligned.length) return { delta: 0, alignedCount: 0, avgHitRate: null, tag: null };
      const emp = aligned
        .map((v) => resolvedLearning?.agentStats?.[`live:${v.id}`])
        .filter((st): st is NonNullable<typeof st> => Boolean(st && st.resolved >= 2));
      let delta = 0;
      let avgHitRate: number | null = null;
      if (emp.length > 0) {
        const hit = emp.reduce((s, st) => s + st.hitRate, 0) / emp.length;
        avgHitRate = Number(hit.toFixed(4));
        delta = Math.max(-6, Math.min(6, Math.round((hit - 0.52) * 32)));
      }
      const tag =
        avgHitRate !== null
          ? `Agentes live ${aligned.length} (${(avgHitRate * 100).toFixed(0)}% acerto)`
          : aligned.length >= 3
            ? `${aligned.length} agentes live alinhados`
            : null;
      return { delta, alignedCount: aligned.length, avgHitRate, tag };
    };

    const addCandidate = (
      list: CandidateInternal[],
      cfg: {
        id: string;
        market: string;
        selection: string;
        category: LiveMarketCategory;
        probability: number;
        baselineProbability: number;
        eqKey: string;
        conflictKey: string;
        specificity?: number;
        minProbability?: number;
        thesis: string;
        backingFactors: string[];
        evidenceBonus?: number;
      }
    ) => {
      const catBias = resolvedLearning?.liveCategoryBias?.[cfg.category];
      const lmBias = resolvedLearning?.leagueMarketBias?.[`${match.league}|${cfg.market}`];
      const liveSpecStats = Object.values(resolvedLearning?.marketSpecialistStats ?? {}).filter(
        (stat) =>
          stat.phase === "live" &&
          stat.league === match.league &&
          stat.market === cfg.market
      );
      const specDegraded = liveSpecStats.some((stat) => stat.status === "degradada");
      if (specDegraded && !["1", "X", "2"].includes(cfg.market)) return;
      const bestValidatedSpec = liveSpecStats
        .filter((stat) => stat.status === "validada")
        .sort((a, b) => b.learnedWeight - a.learnedWeight)[0];
      const agentStatsBacking = computeLiveAgentStatsBacking(cfg.category, cfg.eqKey, cfg.market);
      const combinedMult =
        (catBias ? catBias.probMultiplier : 1) *
        (lmBias && (lmBias.status === "sobreconfiante" || lmBias.status === "subavaliado")
          ? lmBias.probMultiplier
          : 1);
      const p = cfg.probability * combinedMult;
      const minProb = cfg.minProbability ?? 0.42;
      if (!Number.isFinite(p) || p < minProb || p > 0.89) return;
      const shift = p - cfg.baselineProbability;
      // Sweet spot around 0.56-0.78 balances strong hit likelihood with meaningful non-trivial pricing
      const convictionPts =
        p <= 0.78
          ? 20 + ((p - 0.42) / 0.36) * 18
          : Math.max(15, 38 - ((p - 0.78) / 0.11) * 14);
      const shiftPts = Math.max(-7, Math.min(18, shift * 115));
      const specPts = cfg.specificity ?? 8;
      const evidencePts = Math.max(-6, Math.min(18, cfg.evidenceBonus ?? 0));
      const maturityPts = min >= 25 ? 8 : min >= 15 ? 4 : 0;
      const isDegradedCat = degradedLiveCategories.includes(cfg.category);
      const degradationPenalty = (isDegradedCat ? 14 : 0) + (specDegraded ? 10 : 0);
      const learnedCatAdj = catBias ? catBias.scoreAdjustment : 0;
      const learnedSpecAdj = bestValidatedSpec ? (bestValidatedSpec.learnedWeight - 1) * 45 : 0;
      const lateGoalFreezeAdj =
        min >= 68 &&
        recentMom?.paceShift === "travou" &&
        (cfg.market.startsWith("Over") || cfg.market.startsWith("Mais "))
          ? -5
          : min >= 68 &&
              recentMom?.paceShift === "travou" &&
              (cfg.market.startsWith("Under") || cfg.market.startsWith("Menos ") || cfg.id === "rem-no-more")
            ? 4
            : 0;
      const totalRaw =
        convictionPts +
        shiftPts +
        specPts +
        evidencePts +
        maturityPts +
        learnedCatAdj +
        learnedSpecAdj +
        agentStatsBacking.delta +
        lateGoalFreezeAdj -
        degradationPenalty;
      const studyScore = Math.max(20, Math.min(98, Math.round(totalRaw)));
      const confidenceLabel: LiveMarketOpportunity["confidenceLabel"] =
        studyScore >= 72 && p >= 0.56 ? "Forte" : studyScore >= 58 ? "Consistente" : "Moderado";

      const learnedTag = [
        ...(catBias?.status === "penalizado"
          ? [`Categoria "${cfg.category}" penalizada por histórico de erros`]
          : catBias?.status === "reforçado"
            ? [`Categoria "${cfg.category}" reforçada por acerto live`]
            : []),
        ...(bestValidatedSpec
          ? [`Especialista live validado em ${match.league}`]
          : []),
      ];

      list.push({
        id: cfg.id,
        market: cfg.market,
        selection: cfg.selection,
        category: cfg.category,
        probability: Number(p.toFixed(4)),
        fairOdds: p > 0.02 ? Number((1 / p).toFixed(2)) : null,
        baselineProbability: Number(cfg.baselineProbability.toFixed(4)),
        liveShiftPp: Number((shift * 100).toFixed(1)),
        studyScore,
        confidenceLabel,
        thesis: cfg.thesis,
        backingFactors: [
          ...cfg.backingFactors,
          ...(agentStatsBacking.tag ? [agentStatsBacking.tag] : []),
          ...(isDegradedCat ? [`Categoria ${cfg.category} em cautela live`] : []),
          ...learnedTag,
        ].slice(0, 4),
        supportingAgentsCount: agentStatsBacking.alignedCount,
        supportingAgentHitRate: agentStatsBacking.avgHitRate,
        eqKey: cfg.eqKey,
        conflictKey: cfg.conflictKey,
      });
    };

    const candidates: CandidateInternal[] = [];

    // 1. Full-Time 1X2 & Double Chance
    const side1Prob = fc.probabilities.home;
    const sideXProb = fc.probabilities.draw;
    const side2Prob = fc.probabilities.away;
    const side1Base = baseMap.get("1") ?? side1Prob;
    const sideXBase = baseMap.get("X") ?? sideXProb;
    const side2Base = baseMap.get("2") ?? side2Prob;

    addCandidate(candidates, {
      id: "ft-1",
      market: "1",
      selection: `Vitória ${match.home}`,
      category: "Resultado",
      probability: side1Prob,
      baselineProbability: side1Base,
      eqKey: "res-1",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (homeAdvantageLive >= 0.2 ? 6 : homeAdvantageLive <= -0.15 ? -5 : 0) +
        (redAway ? 6 : redHome ? -8 : 0) +
        (recentMom?.dominantSide === "home" ? 4 : recentMom?.dominantSide === "away" ? -3 : 0) +
        (rankGapHome >= 6 ? 2 : rankGapHome <= -6 ? -2 : 0) +
        (injDiffHome >= 2 ? 2 : injDiffHome <= -2 ? -2 : 0) +
        (sideVotesLeader === "1" || voteHome >= 3 ? 5 : 0),
      thesis:
        goalDiff > 0
          ? `${match.home} lidera ${h}–${a} aos ${min}' e mantém superioridade nas projeções finais (${xgRatioText}).`
          : `${match.home} gera maior perigo restante (xG rest. ${fc.remainingXg.home.toFixed(2)} vs ${fc.remainingXg.away.toFixed(2)}) para assegurar os 3 pontos.`,
      backingFactors: [
        xgRatioText,
        ...(recentMom?.dominantSide === "home" ? [recentMom.summary] : []),
        ...(hRank && aRank && rankGapHome >= 5 ? [`Tabela #${hRank} vs #${aRank}`] : []),
        ...(redAway ? ["Superioridade numérica"] : []),
        ...(fc.momentumNote?.includes("casa") && !recentMom ? [fc.momentumNote] : []),
      ].slice(0, 3),
    });

    addCandidate(candidates, {
      id: "ft-2",
      market: "2",
      selection: `Vitória ${match.away}`,
      category: "Resultado",
      probability: side2Prob,
      baselineProbability: side2Base,
      eqKey: "res-2",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (homeAdvantageLive <= -0.2 ? 6 : homeAdvantageLive >= 0.15 ? -5 : 0) +
        (redHome ? 6 : redAway ? -8 : 0) +
        (recentMom?.dominantSide === "away" ? 4 : recentMom?.dominantSide === "home" ? -3 : 0) +
        (rankGapHome <= -6 ? 2 : rankGapHome >= 6 ? -2 : 0) +
        (injDiffHome <= -2 ? 2 : injDiffHome >= 2 ? -2 : 0) +
        (sideVotesLeader === "2" || voteAway >= 3 ? 5 : 0),
      thesis:
        goalDiff < 0
          ? `${match.away} vence ${h}–${a} aos ${min}' e tem ${pct(fc.probabilities.away)} de hipótese de segurar o resultado (${xgRatioText}).`
          : `${match.away} tem ${pct(fc.probabilities.away)} de hipótese de vencer (${xgRatioText}).`,
      backingFactors: [
        xgRatioText,
        ...(recentMom?.dominantSide === "away" ? [recentMom.summary] : []),
        ...(hRank && aRank && rankGapHome <= -5 ? [`Tabela #${hRank} vs #${aRank}`] : []),
        ...(redHome ? ["Superioridade numérica"] : []),
        ...(fc.momentumNote?.includes("fora") && !recentMom ? [fc.momentumNote] : []),
      ].slice(0, 3),
    });

    addCandidate(candidates, {
      id: "ft-x",
      market: "X",
      selection: "Empate",
      category: "Resultado",
      probability: sideXProb,
      baselineProbability: sideXBase,
      eqKey: "res-x",
      conflictKey: "side-outcome",
      specificity: 11,
      evidenceBonus:
        (goalDiff === 0 && paceLabel === "Fechado" ? 8 : goalDiff === 0 ? 4 : -2) +
        (min >= 60 && goalDiff === 0 ? 4 : 0) +
        (sideVotesLeader === "X" || voteDraw >= 3 ? 4 : 0),
      thesis:
        goalDiff === 0
          ? `Igualdade ${h}–${a} aos ${min}' com ritmo ${paceLabel.toLowerCase()} e baixa probabilidade de rutura até ao apito final.`
          : `Tendência de equilíbrio no período restante pode reconduzir o encontro ao empate.`,
      backingFactors: [`Relógio ${min}'`, `Ritmo ${paceLabel.toLowerCase()}`, xgRatioText],
    });

    // Double Chance (only when NOT practically guaranteed by a 2-goal lead)
    const dc1x = side1Prob + sideXProb;
    const dcx2 = sideXProb + side2Prob;
    if (goalDiff <= 0 && dc1x <= 0.87) {
      addCandidate(candidates, {
        id: "ft-1x",
        market: "1X",
        selection: `${match.home} ou Empate`,
        category: "Dupla hipótese",
        probability: dc1x,
        baselineProbability: baseMap.get("1X") ?? dc1x,
        eqKey: "dc-1x",
        conflictKey: "side-outcome",
        specificity: 8,
        evidenceBonus: (homeAdvantageLive >= 0.08 ? 4 : 0) + (redAway ? 4 : 0),
        thesis: `${match.home} sustenta segurança defensiva/ofensiva para não perder nos minutos restantes (${xgRatioText}).`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }
    if (goalDiff >= 0 && dcx2 <= 0.87) {
      addCandidate(candidates, {
        id: "ft-x2",
        market: "X2",
        selection: `Empate ou ${match.away}`,
        category: "Dupla hipótese",
        probability: dcx2,
        baselineProbability: baseMap.get("X2") ?? dcx2,
        eqKey: "dc-x2",
        conflictKey: "side-outcome",
        specificity: 8,
        evidenceBonus: (homeAdvantageLive <= -0.08 ? 4 : 0) + (redHome ? 4 : 0),
        thesis: `${match.away} divide ou domina a iniciativa live (${xgRatioText}) e protege bem os dois cenários (X ou 2).`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 2. Dynamic Open Total Goals Lines (NEVER settled lines, NEVER trivial Over 0,5 / Under 4,5)
    for (const line of [1.5, 2.5, 3.5, 4.5]) {
      const lineStr = line.toFixed(1).replace(".", ",");
      const overName = `Over ${lineStr}`;
      const underName = `Under ${lineStr}`;
      const overMarket = fc.markets.find((m) => m.name === overName);
      const underMarket = fc.markets.find((m) => m.name === underName);
      const goalsNeeded = Math.floor(line) + 1 - totalScore;

      if (overMarket && !isFullTimeMarketSettled(overName, h, a) && goalsNeeded >= 1 && goalsNeeded <= 3) {
        const isTooEarly = line === 1.5 && totalScore === 0 && min < 30;
        if (!isTooEarly) {
          const baseP = baseMap.get(overName) ?? overMarket.probability;
          addCandidate(candidates, {
            id: `ft-over-${line}`,
            market: overName,
            selection: `Mais de ${lineStr} golos no jogo`,
            category: "Total de golos",
            probability: overMarket.probability,
            baselineProbability: baseP,
            eqKey: goalsNeeded === 1 ? "next-total-goal" : `total-${line}`,
            conflictKey: `total-${line}`,
            specificity: goalsNeeded === 1 ? 12 : 11,
            evidenceBonus:
              (paceRatio >= 1.15 ? 7 : paceRatio <= 0.85 ? -6 : 1) +
              (recentMom?.paceShift === "acelerou" ? 4 : recentMom?.paceShift === "travou" ? -4 : 0) +
              (goalsNeeded === 1 && liveTotalRem >= 0.85 ? 5 : 0) +
              (min >= 72 && (fc.addedMinutesEstimate ?? 0) >= 7 ? 3 : 0) +
              (redHome || redAway ? 3 : 0),
            thesis: `Com ${h}–${a} aos ${min}', faltam ${goalsNeeded} golo(s) num jogo em ritmo ${paceLabel.toLowerCase()} (${liveTotalRem.toFixed(2)} xG restante).`,
            backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, `xG rest. total ${liveTotalRem.toFixed(2)}`, xgRatioText],
          });
        }
      }

      if (underMarket && !isFullTimeMarketSettled(underName, h, a) && !(line === 4.5 && totalScore <= 2)) {
        const baseP = baseMap.get(underName) ?? underMarket.probability;
        const margin = Math.floor(line) - totalScore;
        addCandidate(candidates, {
          id: `ft-under-${line}`,
          market: underName,
          selection: `Menos de ${lineStr} golos no jogo`,
          category: "Total de golos",
          probability: underMarket.probability,
          baselineProbability: baseP,
          eqKey: margin === 0 ? "no-more-goals" : margin === 1 ? "rem-under-15" : `total-${line}`,
          conflictKey: `total-${line}`,
          specificity: margin <= 1 ? 11 : 7,
          evidenceBonus:
            (paceRatio <= 0.88 ? 7 : paceRatio >= 1.18 ? -6 : 0) +
            (recentMom?.paceShift === "travou" ? 4 : recentMom?.paceShift === "acelerou" ? -4 : 0) +
            (defLockHome || defLockAway ? 5 : 0),
          thesis: `Produção restante contida (${liveTotalRem.toFixed(2)} xG) favorece controlo até final abaixo de ${lineStr} golos.`,
          backingFactors: [`Ritmo ${paceLabel.toLowerCase()}`, `xG rest. ${liveTotalRem.toFixed(2)}`, xgRatioText],
        });
      }
    }

    // 3. Rest-of-Match Goals & Tempo Markets (specifically tailored to live window!)
    const rem = fc.remainingMarkets;
    if (rem) {
      if (min >= 45 || rem.over05Remaining <= 0.82) {
        addCandidate(candidates, {
          id: "rem-over05",
          market: "Mais 0,5 golos restantes",
          selection: "Pelo menos +1 golo até ao apito final",
          category: "Golos restantes",
          probability: rem.over05Remaining,
          baselineProbability: baseOver05Rem,
          eqKey: "next-total-goal",
          conflictKey: "rem-goals",
          // Slightly lower specificity early on so Over 0,5/Mais 0,5 doesn't win by default when 1X2 or Over 2,5 is clearer
          specificity: min >= 55 ? 10 : 5,
          evidenceBonus:
            (paceRatio >= 1.16 ? 7 : paceRatio <= 0.86 ? -6 : 0) +
            (Math.abs(goalDiff) === 1 && min >= 62 ? 4 : 0),
          thesis: `Projeção de ${liveTotalRem.toFixed(2)} xG nos últimos ${Math.max(1, 90 - min)}' sustenta novo golo até ao fim.`,
          backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, xgRatioText, ...(fc.addedMinutesEstimate ? [`+${fc.addedMinutesEstimate}' descontos est.`] : [])],
        });
      }

      if (rem.over15Remaining >= 0.46) {
        addCandidate(candidates, {
          id: "rem-over15",
          market: "Mais 1,5 golos restantes",
          selection: "+2 golos no tempo restante",
          category: "Golos restantes",
          probability: rem.over15Remaining,
          baselineProbability: baseOver15Rem,
          eqKey: `total-${totalScore + 1.5}`,
          conflictKey: "rem-goals",
          specificity: 10,
          evidenceBonus: paceRatio >= 1.25 ? 8 : -2,
          thesis: `Jogo partido (${paceLabel.toLowerCase()}, ${liveTotalRem.toFixed(2)} xG rest.) com margem clara para 2+ golos adicionais.`,
          backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, xgRatioText],
        });
      }

      if (min >= 52 && rem.under15Remaining <= 0.87) {
        addCandidate(candidates, {
          id: "rem-under15",
          market: "Menos 1,5 golos restantes",
          selection: "Máximo 1 golo até ao fim",
          category: "Golos restantes",
          probability: rem.under15Remaining,
          baselineProbability: 1 - baseOver15Rem,
          eqKey: "rem-under-15",
          conflictKey: "rem-goals",
          specificity: 11,
          evidenceBonus:
            (paceRatio <= 0.9 ? 7 : paceRatio >= 1.2 ? -6 : 0) +
            (defLockHome || defLockAway || Math.abs(goalDiff) >= 3 ? 5 : 0),
          thesis: `Tempo restante curto (${90 - min}') e intensidade controlada (${liveTotalRem.toFixed(2)} xG) limitam o teto de golos restantes.`,
          backingFactors: [`xG rest. ${liveTotalRem.toFixed(2)}`, `Ritmo ${paceLabel.toLowerCase()}`],
        });
      }

      if (min >= 68 && rem.under05Remaining >= 0.45 && rem.under05Remaining <= 0.86) {
        addCandidate(candidates, {
          id: "rem-no-more",
          market: "Sem mais golos até ao fim",
          selection: `Mantém ${h}–${a} até ao apito final`,
          category: "Golos restantes",
          probability: rem.under05Remaining,
          baselineProbability: 1 - baseOver05Rem,
          eqKey: "no-more-goals",
          conflictKey: "rem-goals",
          specificity: 12,
          evidenceBonus:
            (paceLabel === "Fechado" ? 8 : paceRatio <= 0.9 ? 4 : -6) +
            (defLockHome || defLockAway ? 5 : 0),
          thesis: `Baixa ameaça ofensiva após os ${min}' (${liveTotalRem.toFixed(2)} xG rest.) aponta para bloqueio do marcador em ${h}–${a}.`,
          backingFactors: [`Minuto ${min}'`, `xG rest. ${liveTotalRem.toFixed(2)}`, xgRatioText],
        });
      }

      // Winner of Rest of Match (resets current score virtually to 0-0)
      addCandidate(candidates, {
        id: "rest-home",
        market: "Casa vence o resto do jogo",
        selection: `${match.home} faz melhor parcial daqui até ao fim`,
        category: "Restante do jogo",
        probability: rem.homeRestWin,
        baselineProbability: baseHomeRestWin,
        eqKey: "rest-1",
        conflictKey: "rest-side",
        specificity: 11,
        evidenceBonus:
          (homeAdvantageLive >= 0.25 ? 7 : 0) + (redAway ? 6 : 0) + (goalDiff < 0 && homeAdvantageLive > 0.15 ? 4 : 0),
        thesis: `${match.home} tem nítida vantagem de criação no momento (${fc.remainingXg.home.toFixed(2)} vs ${fc.remainingXg.away.toFixed(2)} xG rest.), mesmo descontando o placar atual.`,
        backingFactors: [xgRatioText, ...(redAway ? ["Expulsão adversária"] : [])],
      });

      addCandidate(candidates, {
        id: "rest-away",
        market: "Fora vence o resto do jogo",
        selection: `${match.away} faz melhor parcial daqui até ao fim`,
        category: "Restante do jogo",
        probability: rem.awayRestWin,
        baselineProbability: baseAwayRestWin,
        eqKey: "rest-2",
        conflictKey: "rest-side",
        specificity: 11,
        evidenceBonus:
          (homeAdvantageLive <= -0.25 ? 7 : 0) + (redHome ? 6 : 0) + (goalDiff > 0 && homeAdvantageLive < -0.15 ? 4 : 0),
        thesis: `${match.away} produz mais perigo nesta fase (${fc.remainingXg.away.toFixed(2)} vs ${fc.remainingXg.home.toFixed(2)} xG rest.) para vencer o parcial restante.`,
        backingFactors: [xgRatioText, ...(redHome ? ["Expulsão da casa"] : [])],
      });
    }

    // 4. BTTS (only when still unsettled!)
    const bttsYes = fc.markets.find((m) => m.name === "BTTS — Sim");
    const bttsNo = fc.markets.find((m) => m.name === "BTTS — Não");
    if (bttsYes && !isFullTimeMarketSettled("BTTS — Sim", h, a)) {
      addCandidate(candidates, {
        id: "ft-btts-yes",
        market: "BTTS — Sim",
        selection: "Ambas as equipas marcam",
        category: "Ambas marcam",
        probability: bttsYes.probability,
        baselineProbability: baseMap.get("BTTS — Sim") ?? bttsYes.probability,
        eqKey: h > 0 ? "away-scores" : a > 0 ? "home-scores" : "btts-yes",
        conflictKey: "btts",
        specificity: 12,
        evidenceBonus:
          (fc.remainingXg.home >= 0.45 && fc.remainingXg.away >= 0.45 ? 6 : 0) +
          (h === 1 && a === 0 && fc.remainingXg.away >= 0.55 ? 6 : 0) +
          (a === 1 && h === 0 && fc.remainingXg.home >= 0.55 ? 6 : 0),
        thesis:
          h > 0 && a === 0
            ? `${match.home} já marcou e ${match.away} mantém perigo vivo (${fc.remainingXg.away.toFixed(2)} xG rest.) para responder.`
            : a > 0 && h === 0
              ? `${match.away} já faturou e ${match.home} pressiona forte (${fc.remainingXg.home.toFixed(2)} xG rest.) pelo golo.`
              : `Duas equipas com ameaça ofensiva ativa (${xgRatioText}) favorecem golos nos dois lados.`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }
    if (bttsNo && !isFullTimeMarketSettled("BTTS — Não", h, a)) {
      addCandidate(candidates, {
        id: "ft-btts-no",
        market: "BTTS — Não",
        selection: "Pelo menos uma baliza a zeros",
        category: "Ambas marcam",
        probability: bttsNo.probability,
        baselineProbability: baseMap.get("BTTS — Não") ?? bttsNo.probability,
        eqKey: h > 0 && a === 0 ? "home-cs" : a > 0 && h === 0 ? "away-cs" : "btts-no",
        conflictKey: "btts",
        specificity: 10,
        evidenceBonus:
          (Math.min(fc.remainingXg.home, fc.remainingXg.away) <= 0.35 ? 6 : -3) +
          (paceLabel === "Fechado" ? 4 : 0),
        thesis: `Uma das equipas cria muito pouco (${Math.min(fc.remainingXg.home, fc.remainingXg.away).toFixed(2)} xG rest.), protegendo o Ambas Não Marcam.`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 5. Team Goals & Clean Sheet (open only)
    const teamMarkets = [
      {
        name: "Casa over 0,5",
        selection: `${match.home} marca pelo menos 1 golo`,
        category: "Golos por equipa" as const,
        eqKey: "home-scores",
        conflictKey: "away-clean",
        baseP: baseMap.get("Casa over 0,5"),
        ev: fc.remainingXg.home >= 0.75 ? 5 : 0,
        thesis: `${match.home} com produção ofensiva clara (${fc.remainingXg.home.toFixed(2)} xG rest.) para chegar ao golo.`,
      },
      {
        name: "Casa over 1,5",
        selection: `${match.home} marca 2+ golos`,
        category: "Golos por equipa" as const,
        eqKey: "home-2plus",
        conflictKey: "home-goals-high",
        baseP: baseMap.get("Casa over 1,5"),
        ev: (h === 1 && fc.remainingXg.home >= 0.65) || fc.remainingXg.home >= 1.2 ? 6 : 0,
        thesis:
          h === 1
            ? `${match.home} já tem 1 golo e mantém bom caudal (${xgRatioText}) para marcar o segundo.`
            : `Superioridade ofensiva da casa (${fc.remainingXg.home.toFixed(2)} xG rest.) aponta para 2+ golos.`,
      },
      {
        name: "Fora over 0,5",
        selection: `${match.away} marca pelo menos 1 golo`,
        category: "Golos por equipa" as const,
        eqKey: "away-scores",
        conflictKey: "home-clean",
        baseP: baseMap.get("Fora over 0,5"),
        ev: fc.remainingXg.away >= 0.75 ? 5 : 0,
        thesis: `${match.away} cria oportunidades suficientes (${fc.remainingXg.away.toFixed(2)} xG rest.) para faturar fora.`,
      },
      {
        name: "Fora over 1,5",
        selection: `${match.away} marca 2+ golos`,
        category: "Golos por equipa" as const,
        eqKey: "away-2plus",
        conflictKey: "away-goals-high",
        baseP: baseMap.get("Fora over 1,5"),
        ev: (a === 1 && fc.remainingXg.away >= 0.65) || fc.remainingXg.away >= 1.2 ? 6 : 0,
        thesis:
          a === 1
            ? `${match.away} já marcou e explora bem os espaços (${xgRatioText}) rumo ao segundo golo.`
            : `Forte ritmo atacante do visitante (${fc.remainingXg.away.toFixed(2)} xG rest.).`,
      },
      {
        name: "Casa sem sofrer",
        selection: `${match.home} mantém baliza inviolada`,
        category: "Baliza inviolada" as const,
        eqKey: "home-cs",
        conflictKey: "home-clean",
        baseP: baseMap.get("Casa sem sofrer"),
        ev: fc.remainingXg.away <= 0.35 || (shotsPair ? shotsPair.away <= 1 : false) ? 7 : -2,
        thesis: `Ataque visitante muito travado (${fc.remainingXg.away.toFixed(2)} xG rest. · ${xgRatioText}) sustenta baliza a zeros da casa.`,
      },
      {
        name: "Fora sem sofrer",
        selection: `${match.away} mantém baliza inviolada`,
        category: "Baliza inviolada" as const,
        eqKey: "away-cs",
        conflictKey: "away-clean",
        baseP: baseMap.get("Fora sem sofrer"),
        ev: fc.remainingXg.home <= 0.35 || (shotsPair ? shotsPair.home <= 1 : false) ? 7 : -2,
        thesis: `Equipa da casa com pouca profundidade (${fc.remainingXg.home.toFixed(2)} xG rest. · ${xgRatioText}) favorece baliza inviolada visitante.`,
      },
      {
        name: "Casa vence sem sofrer",
        selection: `${match.home} vence sem sofrer golos`,
        category: "Baliza inviolada" as const,
        eqKey: "home-win-cs",
        conflictKey: "side-outcome",
        baseP: baseMap.get("Casa vence sem sofrer"),
        ev: (a === 0 && fc.remainingXg.away <= 0.38 && fc.remainingXg.home >= 0.45) ? 7 : 0,
        thesis: `${match.home} controla sem conceder (${fc.remainingXg.away.toFixed(2)} xG sofrido rest.) para vencer a zero.`,
      },
      {
        name: "Fora vence sem sofrer",
        selection: `${match.away} vence sem sofrer golos`,
        category: "Baliza inviolada" as const,
        eqKey: "away-win-cs",
        conflictKey: "side-outcome",
        baseP: baseMap.get("Fora vence sem sofrer"),
        ev: (h === 0 && fc.remainingXg.home <= 0.38 && fc.remainingXg.away >= 0.45) ? 7 : 0,
        thesis: `${match.away} domina sem sofrer ameaça clara (${fc.remainingXg.home.toFixed(2)} xG rest.) rumo ao triunfo sem golos sofridos.`,
      },
    ];

    for (const tm of teamMarkets) {
      const mObj = fc.markets.find((m) => m.name === tm.name);
      if (!mObj || isFullTimeMarketSettled(tm.name, h, a)) continue;
      addCandidate(candidates, {
        id: `tm-${tm.eqKey}`,
        market: tm.name,
        selection: tm.selection,
        category: tm.category,
        probability: mObj.probability,
        baselineProbability: tm.baseP ?? mObj.probability,
        eqKey: tm.eqKey,
        conflictKey: tm.conflictKey,
        specificity: 10,
        evidenceBonus: tm.ev,
        thesis: tm.thesis,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 6. European Handicap -1 when one side clearly dominates
    for (const ehName of ["Casa -1", "Fora -1"] as const) {
      const mObj = fc.markets.find((m) => m.name === ehName);
      if (!mObj) continue;
      const isHome = ehName === "Casa -1";
      addCandidate(candidates, {
        id: isHome ? "eh-home-m1" : "eh-away-m1",
        market: ehName,
        selection: isHome ? `${match.home} vence por 2+ golos` : `${match.away} vence por 2+ golos`,
        category: "Handicap europeu",
        probability: mObj.probability,
        baselineProbability: baseMap.get(ehName) ?? mObj.probability,
        eqKey: isHome ? "eh-h1" : "eh-a1",
        conflictKey: "side-outcome",
        specificity: 11,
        evidenceBonus: isHome
          ? (homeAdvantageLive >= 0.35 || redAway ? 7 : 0)
          : (homeAdvantageLive <= -0.35 || redHome ? 7 : 0),
        thesis: isHome
          ? `${match.home} demonstra margem clara em campo (${xgRatioText}) para cumprir diferença ≥ 2 golos.`
          : `${match.away} superioriza-se de forma expressiva (${xgRatioText}) para construir vantagem de 2+ golos.`,
        backingFactors: [xgRatioText, ...(isHome && redAway ? ["Expulsão fora"] : !isHome && redHome ? ["Expulsão casa"] : [])],
      });
    }

    // 7. Next Goal (Hazard) when one side shows clear next-goal dominance
    if (fc.nextGoal) {
      const basePNone = Math.exp(-baseTotalRem);
      const basePAny = 1 - basePNone;
      const baseNextHome = baseTotalRem > 1e-6 ? basePAny * (baseHomeRem / baseTotalRem) : 0;
      const baseNextAway = baseTotalRem > 1e-6 ? basePAny * (baseAwayRem / baseTotalRem) : 0;
      if (fc.nextGoal.home >= fc.nextGoal.away + 0.12 && fc.nextGoal.home >= 0.44) {
        addCandidate(candidates, {
          id: "ng-home",
          market: `Próximo golo: ${match.home}`,
          selection: `${match.home} marca o próximo golo do jogo`,
          category: "Próximo golo",
          probability: fc.nextGoal.home,
          baselineProbability: baseNextHome,
          eqKey: "next-goal-home",
          conflictKey: "next-goal",
          specificity: 11,
          evidenceBonus: homeAdvantageLive >= 0.3 ? 6 : 2,
          thesis: `Pressão de perigo favorecendo ${match.home} (${xgRatioText}) coloca o próximo golo mais provável na baliza visitante.`,
          backingFactors: [`Fair @${fc.nextGoal.fairHomeOdds ?? "—"}`, xgRatioText],
        });
      }
      if (fc.nextGoal.away >= fc.nextGoal.home + 0.12 && fc.nextGoal.away >= 0.44) {
        addCandidate(candidates, {
          id: "ng-away",
          market: `Próximo golo: ${match.away}`,
          selection: `${match.away} marca o próximo golo do jogo`,
          category: "Próximo golo",
          probability: fc.nextGoal.away,
          baselineProbability: baseNextAway,
          eqKey: "next-goal-away",
          conflictKey: "next-goal",
          specificity: 11,
          evidenceBonus: homeAdvantageLive <= -0.3 ? 6 : 2,
          thesis: `${match.away} apresenta taxa instantânea de golo mais alta (${xgRatioText}) para marcar o próximo lance.`,
          backingFactors: [`Fair @${fc.nextGoal.fairAwayOdds ?? "—"}`, xgRatioText],
        });
      }
    }

    // 8. Live Props Markets (Cantos, Remates enquadrados, Cartões, Jogador a marcar)
    if (livePropsForecast) {
      for (const prop of livePropsForecast.allHighlights) {
        const isScorer = prop.category === "Jogador a marcar";
        if (prop.settledLive) continue;
        if (!isScorer && prop.probability < 0.6) continue;
        if (isScorer && prop.probability < 0.42) continue;
        addCandidate(candidates, {
          id: `live-prop-${prop.id}`,
          market: prop.market,
          selection: prop.selection,
          category: prop.category,
          probability: prop.probability,
          baselineProbability: isScorer ? 0.35 : 0.52,
          eqKey: `live-prop-${prop.category}-${prop.scope}`,
          conflictKey: isScorer ? `live-prop-scorer-${prop.playerInfo?.side ?? "x"}` : `live-prop-${prop.category}-${prop.scope}`,
          specificity: isScorer ? 9 : 10,
          minProbability: isScorer ? 0.42 : 0.6,
          evidenceBonus: prop.probability >= 0.68 ? 5 : 2,
          thesis: `${prop.selection} em ritmo ao vivo (${prop.basis}).`,
          backingFactors: [
            prop.basis,
            ...(prop.liveProgress ? [`Atual ${prop.liveProgress.current} -> Proj. ${prop.liveProgress.projectedTotal}`] : []),
          ],
        });
      }
    }

    const sorted = candidates
      .slice()
      .sort((x, y) => y.studyScore - x.studyScore || y.liveShiftPp - x.liveShiftPp || y.probability - x.probability);

    // Deduplicate equivalents & contradictory pairs for clean diverse topOpportunities
    const picked: CandidateInternal[] = [];
    const usedEq = new Set<string>();
    const usedConflict = new Set<string>();
    const usedCategories = new Set<LiveMarketCategory>();

    for (const c of sorted) {
      if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
      if (picked.length > 0 && usedCategories.has(c.category)) continue;
      picked.push(c);
      usedEq.add(c.eqKey);
      usedConflict.add(c.conflictKey);
      usedCategories.add(c.category);
      if (picked.length >= 4) break;
    }

    // Backfill up to 3 if strict category diversity left room
    if (picked.length < 3) {
      for (const c of sorted) {
        if (picked.some((p) => p.id === c.id)) continue;
        if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
        picked.push(c);
        usedEq.add(c.eqKey);
        usedConflict.add(c.conflictKey);
        if (picked.length >= 3) break;
      }
    }

    const toPublic = ({ eqKey: _e, conflictKey: _c, ...rest }: CandidateInternal): LiveMarketOpportunity => rest;
    const publicList = picked.map(toPublic);
    const bestPick = publicList[0] ?? null;

    const status: LiveMatchStudy["status"] =
      supervisor.decision === "acompanhar" ? "ativo" : "cautela";

    const studySummary = bestPick
      ? `Estudo do jogo (${min}' · ${h}–${a}): ${tacticalState}. Melhor mercado identificado — ${bestPick.market} (${pct(bestPick.probability)}${bestPick.fairOdds ? `, odd justa @${bestPick.fairOdds.toFixed(2)}` : ""}).`
      : `Estudo do jogo (${min}' · ${h}–${a}): ${tacticalState}. Sem mercado aberto com margem de convicção suficiente neste instante.`;

    return {
      status,
      blockedReason: null,
      tacticalState,
      paceLabel,
      paceRatio,
      bestPick,
      topOpportunities: publicList,
      studySummary,
      keyDrivers,
    };
  };

  const liveStudy = evaluateLiveMatchStudy();

  // Build non-settled, genuinely informative fair live markets reference table
  const fairLiveMarkets: LiveMatchAgentReport["fairLiveMarkets"] = effectiveFc
    ? [
        ...(
          [
            { name: "1", probability: effectiveFc.probabilities.home },
            { name: "X", probability: effectiveFc.probabilities.draw },
            { name: "2", probability: effectiveFc.probabilities.away },
          ] as const
        ).map((m) => ({
          name: m.name,
          probability: m.probability,
          fairOdds: m.probability > 0.02 ? Number((1 / m.probability).toFixed(2)) : null,
          tag: "Resultado final (modelo)",
        })),
        ...effectiveFc.markets
          .filter(
            (m) =>
              ["Over 1,5", "Over 2,5", "Under 2,5", "Over 3,5", "BTTS — Sim", "BTTS — Não", "Casa -1", "Fora -1"].includes(m.name) &&
              !isFullTimeMarketSettled(m.name, effectiveFc.score.home, effectiveFc.score.away) &&
              m.probability > 0.05 &&
              m.probability < 0.96
          )
          .slice(0, 4)
          .map((m) => ({
            name: m.name,
            probability: m.probability,
            fairOdds: m.probability > 0.02 ? Number((1 / m.probability).toFixed(2)) : null,
            tag: "Mercado aberto (modelo)",
          })),
        ...(effectiveFc.remainingMarkets
          ? [
              {
                name: "Mais 0,5 golos restantes",
                probability: effectiveFc.remainingMarkets.over05Remaining,
                fairOdds:
                  effectiveFc.remainingMarkets.over05Remaining > 0.02
                    ? Number((1 / effectiveFc.remainingMarkets.over05Remaining).toFixed(2))
                    : null,
                tag: "Restante do jogo (modelo)",
              },
              {
                name: "Menos 1,5 golos restantes",
                probability: effectiveFc.remainingMarkets.under15Remaining,
                fairOdds:
                  effectiveFc.remainingMarkets.under15Remaining > 0.02
                    ? Number((1 / effectiveFc.remainingMarkets.under15Remaining).toFixed(2))
                    : null,
                tag: "Restante do jogo (modelo)",
              },
            ]
          : []),
      ]
    : [];

  return {
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    league: match.league,
    detail: match.detail || (fc ? `Min. ${fc.minute}` : "Ao vivo"),
    minute,
    phaseId,
    forecast: effectiveFc,
    modelSource: hasHist ? "historical-strength" : "recent-form",
    historicalMatches: hasHist ? match.historicalMatches : 0,
    votes,
    executedAgents,
    totalAgents: votes.length,
    consensus,
    reliabilityBreakdown,
    reliabilityScore: reliabilityTotal,
    supervisor,
    liveStudy,
    propsForecast: livePropsForecast,
    fairLiveMarkets,
  };
}
