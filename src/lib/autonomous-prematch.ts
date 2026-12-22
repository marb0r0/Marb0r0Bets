import type { MatchView, TeamLineup } from "./football.ts";
import type { AgentLearningState } from "./agent-learning.ts";
import type { MatchEvolutionDiagnostics } from "./evolution-agents.ts";
import type { MatchPropsForecast } from "./props-markets.ts";
import type { AgentConsensusVote, FormMomentum, MatchAgentContext, ReliabilityBreakdown } from "./agent-engine.ts";
import { clamp, pct, pick1X2, waitingVote, executedVote } from "./autonomous-common.ts";

function parseGoalDiffString(val: string | null | undefined): number | null {
  if (!val) return null;
  const cleaned = val.trim().replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseSpreadLineNumber(val: string | null | undefined): number | null {
  if (!val) return null;
  const m = val.match(/([+-]?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && Math.abs(n) <= 10 ? n : null;
}

export function formationAttackIndex(formation: string | null | undefined): number | null {
  if (!formation) return null;
  const parts = formation
    .split(/[^0-9]+/)
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6);
  if (parts.length < 3) return null;
  const defenders = parts[0];
  const attackers = parts.slice(2).reduce((s, x) => s + x, 0);
  // 4-3-3 => att 3, def 4 -> +0.25; 5-4-1 => att 1, def 5 -> -0.6
  return Number(((attackers - defenders * 0.45) * 0.35).toFixed(3));
}

export type AutonomousPreMatchInputs = {
  match: MatchView;
  context?: MatchAgentContext | null;
  formHomeStats: FormMomentum;
  formAwayStats: FormMomentum;
  hasForm: boolean;
  hasHistoricalStrength: boolean;
  forecastAvailable: boolean;
  rawModelProbabilities: { home: number; draw: number; away: number } | null;
  probabilities: { home: number; draw: number; away: number } | null;
  fair: { home: number; draw: number; away: number } | null;
  overround: number | null;
  marketGapWarning: boolean;
  avgModelTvd: number | null;
  kellyFraction: number;
  reliability: ReliabilityBreakdown;
  evoDiagnostics: MatchEvolutionDiagnostics;
  learningState?: AgentLearningState | null;
  propsForecast?: MatchPropsForecast | null;
};

/**
 * Evaluates 100 autonomous conditional pre-match quantitative agents.
 * Every agent operates strictly on real verified signals and emits `waiting`
 * when its required data source is unavailable.
 */
export function buildAutonomousPreMatchAgents(
  input: AutonomousPreMatchInputs
): AgentConsensusVote[] {
  const {
    match,
    context,
    formHomeStats,
    formAwayStats,
    hasForm,
    forecastAvailable,
    rawModelProbabilities,
    probabilities,
    fair,
    overround,
    marketGapWarning,
    avgModelTvd,
    kellyFraction,
    reliability,
    evoDiagnostics,
    learningState,
    propsForecast,
  } = input;

  const over25Prob =
    match.markets?.find((m) => m.name === "Over 2,5")?.probability ?? null;
  const homeOver05 =
    match.markets?.find((m) => m.name === "Casa over 0,5")?.probability ?? null;
  const awayOver05 =
    match.markets?.find((m) => m.name === "Fora over 0,5")?.probability ?? null;
  const effectiveProbs = probabilities ?? rawModelProbabilities;
  const drawPlausiblePre = Boolean(
    effectiveProbs &&
      effectiveProbs.draw >= 0.27 &&
      Math.abs(match.homeXg - match.awayXg) <= 0.28
  );

  const votes: AgentConsensusVote[] = [];

  // ── 1. Modelo de golos (+8) ─────────────────────────────────────────────

  // #1 auto-poisson-share
  if (!forecastAvailable || match.homeXg + match.awayXg <= 0.1) {
    votes.push(waitingVote("auto-poisson-share", "Quota Ofensiva Poisson (Casa/Fora)", "Modelo de golos", "Sem xG pré-jogo válido."));
  } else {
    const share = match.homeXg / (match.homeXg + match.awayXg);
    const vote: "1" | "X" | "2" | "neutro" =
      share >= 0.56 ? "1" : share <= 0.44 ? "2" : drawPlausiblePre && Math.abs(share - 0.5) <= 0.03 ? "X" : "neutro";
    const conf = vote === "X" ? 0.54 : vote === "neutro" ? 0.48 : clamp(0.48 + Math.abs(share - 0.5) * 1.45, 0.52, 0.88);
    votes.push(executedVote("auto-poisson-share", "Quota Ofensiva Poisson (Casa/Fora)", "Modelo de golos", vote, conf, `Quota ofensiva Casa ${pct(share)} vs Fora ${pct(1 - share)}.`));
  }

  // #2 auto-xpts-alignment
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-xpts-alignment", "Expectativa de Pontos (xPTS)", "Modelo de golos", "Sem distribuição 1X2 disponível."));
  } else {
    const hXpts = 3 * effectiveProbs.home + effectiveProbs.draw;
    const aXpts = 3 * effectiveProbs.away + effectiveProbs.draw;
    const diff = hXpts - aXpts;
    const vote: "1" | "X" | "2" | "neutro" =
      diff >= 0.38 ? "1" : diff <= -0.38 ? "2" : drawPlausiblePre && Math.abs(diff) <= 0.16 ? "X" : "neutro";
    const conf = vote === "neutro" ? 0.48 : clamp(0.48 + Math.abs(diff) * 0.22, 0.5, 0.88);
    votes.push(executedVote("auto-xpts-alignment", "Expectativa de Pontos (xPTS)", "Modelo de golos", vote, conf, `xPTS esperado: Casa ${hXpts.toFixed(2)} vs Fora ${aXpts.toFixed(2)} pts/j.`));
  }

  // #3 auto-blowout-margin
  const ahHome15 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Casa -1.5");
  const ahAway15 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Fora -1.5");
  if (!forecastAvailable || !ahHome15 || !ahAway15) {
    votes.push(waitingVote("auto-blowout-margin", "Risco de Diferença >= 2 Golos", "Modelo de golos", "Sem matriz para projetar margem ≥ 2 golos."));
  } else {
    const hCover = ahHome15.effectiveProb;
    const aCover = ahAway15.effectiveProb;
    const vote: "1" | "X" | "2" | "neutro" =
      hCover >= 0.34 && hCover - aCover >= 0.16
        ? "1"
        : aCover >= 0.34 && aCover - hCover >= 0.16
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-blowout-margin", "Risco de Diferença >= 2 Golos", "Modelo de golos", vote, clamp(0.5 + Math.max(hCover, aCover) * 0.55, 0.5, 0.84), `Prob. vitória ≥ 2 golos: Casa ${pct(hCover)} · Fora ${pct(aCover)}.`));
  }

  // #4 auto-zero-zero-guard
  if (!forecastAvailable || !evoDiagnostics.zip) {
    votes.push(waitingVote("auto-zero-zero-guard", "Radar de Empate Nulo (0–0)", "Modelo de golos", "Sem matriz ZIP para avaliar risco de 0–0."));
  } else {
    const poissonZeroZero = Math.exp(-(match.homeXg + match.awayXg));
    const zz = clamp(poissonZeroZero + evoDiagnostics.zip.zeroZeroDeltaPp, 0.01, 0.45);
    const totalXg = match.homeXg + match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      zz >= 0.13 && totalXg <= 2.05
        ? "X"
        : zz <= 0.06 && Math.abs(match.homeXg - match.awayXg) >= 0.6
          ? match.homeXg > match.awayXg
            ? "1"
            : "2"
          : "neutro";
    votes.push(executedVote("auto-zero-zero-guard", "Radar de Empate Nulo (0–0)", "Modelo de golos", vote, vote === "X" ? clamp(0.5 + zz * 1.1, 0.52, 0.72) : 0.62, `Risco de 0–0 ZIP ${pct(zz)} (total esperado ${totalXg.toFixed(2)} g).`));
  }

  // #5 auto-draw-equilibrium
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-draw-equilibrium", "Simetria Tática de Empate", "Modelo de golos", "Sem xG e probabilidade de empate."));
  } else {
    const xgDiffAbs = Math.abs(match.homeXg - match.awayXg);
    const isBalancedDraw = effectiveProbs.draw >= 0.285 && xgDiffAbs <= 0.24;
    const vote: "1" | "X" | "2" | "neutro" = isBalancedDraw ? "X" : "neutro";
    votes.push(executedVote("auto-draw-equilibrium", "Simetria Tática de Empate", "Modelo de golos", vote, isBalancedDraw ? clamp(0.5 + effectiveProbs.draw * 0.45, 0.52, 0.74) : 0.48, `Prob. empate ${pct(effectiveProbs.draw)} · diferença xG ${xgDiffAbs.toFixed(2)}.`));
  }

  // #6 auto-attack-defense-mismatch
  const l5 = context?.lastFive;
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-attack-defense-mismatch", "Desequilíbrio Ataque vs Defesa", "Modelo de golos", "Requer ≥ 3 jogos nos últimos 5 marcadores reais."));
  } else {
    const homeAttackEdge = l5.homeGoalsFor / l5.homeGames - l5.awayGoalsAgainst / l5.awayGames;
    const awayAttackEdge = l5.awayGoalsFor / l5.awayGames - l5.homeGoalsAgainst / l5.homeGames;
    const hTotalEdge = l5.homeGoalsFor / l5.homeGames + l5.awayGoalsAgainst / l5.awayGames;
    const aTotalEdge = l5.awayGoalsFor / l5.awayGames + l5.homeGoalsAgainst / l5.homeGames;
    const mismatch = (hTotalEdge - aTotalEdge) * 0.5 + (homeAttackEdge - awayAttackEdge) * 0.35;
    const vote: "1" | "X" | "2" | "neutro" = mismatch >= 0.55 ? "1" : mismatch <= -0.55 ? "2" : "neutro";
    votes.push(executedVote("auto-attack-defense-mismatch", "Desequilíbrio Ataque vs Defesa", "Modelo de golos", vote, vote === "neutro" ? 0.48 : clamp(0.5 + Math.abs(mismatch) * 0.16, 0.52, 0.85), `Encaixe ataque/defesa L5: índice líquido ${mismatch >= 0 ? "+" : ""}${mismatch.toFixed(2)}.`));
  }

  // #7 auto-scoring-floor
  if (!forecastAvailable || homeOver05 === null || awayOver05 === null) {
    votes.push(waitingVote("auto-scoring-floor", "Capacidade Mínima de Golo (Team >0.5)", "Modelo de golos", "Sem probabilidades de golos por equipa."));
  } else {
    const gap = homeOver05 - awayOver05;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.14 && homeOver05 >= 0.78
        ? "1"
        : gap <= -0.14 && awayOver05 >= 0.78
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-scoring-floor", "Capacidade Mínima de Golo (Team >0.5)", "Modelo de golos", vote, clamp(0.52 + Math.abs(gap) * 0.9, 0.52, 0.82), `Casa >0,5 ${pct(homeOver05)} vs Fora >0,5 ${pct(awayOver05)}.`));
  }

  // #8 auto-multi-market-goals-bias
  if (!forecastAvailable || over25Prob === null) {
    votes.push(waitingVote("auto-multi-market-goals-bias", "Coerência Golos–Resultado (O/U × 1X2)", "Modelo de golos", "Sem projeção Over 2,5 para cruzar com 1X2."));
  } else {
    const diff = match.homeXg - match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      over25Prob >= 0.56 && diff >= 0.45
        ? "1"
        : over25Prob >= 0.56 && diff <= -0.45
          ? "2"
          : over25Prob <= 0.4 && Math.abs(diff) <= 0.25
            ? "X"
            : "neutro";
    votes.push(executedVote("auto-multi-market-goals-bias", "Coerência Golos–Resultado (O/U × 1X2)", "Modelo de golos", vote, clamp(0.52 + Math.abs(diff) * 0.16, 0.52, 0.8), `Over 2,5 ${pct(over25Prob)} com diferença xG ${diff >= 0 ? "+" : ""}${diff.toFixed(2)}.`));
  }

  // ── 2. Forma e contexto (+8) ────────────────────────────────────────────

  // #9 auto-form-momentum-slope
  if (!hasForm || formHomeStats.weightedFormScore === null || formAwayStats.weightedFormScore === null || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-form-momentum-slope", "Inclinação Recente da Forma (3j vs 5j)", "Forma e contexto", "Requer sequência de forma recente completa (3+ jogos)."));
  } else {
    const hSlope = formHomeStats.weightedFormScore - formHomeStats.ppg / 3;
    const aSlope = formAwayStats.weightedFormScore - formAwayStats.ppg / 3;
    const combinedHome = (formHomeStats.weightedFormScore - formAwayStats.weightedFormScore) + (hSlope - aSlope) * 0.7;
    const vote: "1" | "X" | "2" | "neutro" =
      combinedHome >= 0.14 ? "1" : combinedHome <= -0.14 ? "2" : "neutro";
    votes.push(executedVote("auto-form-momentum-slope", "Inclinação Recente da Forma (3j vs 5j)", "Forma e contexto", vote, clamp(0.5 + Math.abs(combinedHome) * 0.45, 0.52, 0.82), `Tendência ponderada: Casa ${hSlope >= 0 ? "+" : ""}${(hSlope * 100).toFixed(0)} p.p. vs Fora ${aSlope >= 0 ? "+" : ""}${(aSlope * 100).toFixed(0)} p.p.`));
  }

  // #10 auto-home-fortress
  if (!hasForm || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-home-fortress", "Fator Casa Consistente", "Forma e contexto", "Sem registo de forma para avaliar fator casa."));
  } else {
    const strongHome = formHomeStats.ppg >= 1.8 && formHomeStats.losses <= 1;
    const vulnerableAway = formAwayStats.ppg <= 1.25;
    const vote: "1" | "X" | "2" | "neutro" =
      strongHome && (vulnerableAway || formHomeStats.ppg - formAwayStats.ppg >= 0.7)
        ? "1"
        : "neutro";
    votes.push(executedVote("auto-home-fortress", "Fator Casa Consistente", "Forma e contexto", vote, vote === "1" ? clamp(0.56 + (formHomeStats.ppg - 1.5) * 0.14, 0.56, 0.82) : 0.48, `Casa ${formHomeStats.ppg.toFixed(2)} pts/j (${formHomeStats.wins}V/${formHomeStats.games}j) vs Fora ${formAwayStats.ppg.toFixed(2)} pts/j.`));
  }

  // #11 auto-away-resilience
  if (!hasForm || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-away-resilience", "Resiliência Forasteira", "Forma e contexto", "Sem forma recente suficiente."));
  } else {
    const strongAway = formAwayStats.ppg >= 1.8 && formAwayStats.losses <= 1;
    const weakHome = formHomeStats.ppg <= 1.3;
    const vote: "1" | "X" | "2" | "neutro" =
      strongAway && (weakHome || formAwayStats.ppg - formHomeStats.ppg >= 0.7)
        ? "2"
        : "neutro";
    votes.push(executedVote("auto-away-resilience", "Resiliência Forasteira", "Forma e contexto", vote, vote === "2" ? clamp(0.56 + (formAwayStats.ppg - 1.5) * 0.14, 0.56, 0.82) : 0.48, `Fora ${formAwayStats.ppg.toFixed(2)} pts/j (${formAwayStats.losses}D) vs Casa ${formHomeStats.ppg.toFixed(2)} pts/j.`));
  }

  // #12 auto-gd-per-match-gap
  if (!l5 || l5.homeGames === 0 || l5.awayGames === 0) {
    votes.push(waitingVote("auto-gd-per-match-gap", "Diferencial de Golos por Jogo (L5)", "Forma e contexto", "A aguardar últimos 5 marcadores da ESPN."));
  } else {
    const hGd = (l5.homeGoalsFor - l5.homeGoalsAgainst) / l5.homeGames;
    const aGd = (l5.awayGoalsFor - l5.awayGoalsAgainst) / l5.awayGames;
    const gap = hGd - aGd;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.45 ? "1" : gap <= -0.45 ? "2" : "neutro";
    votes.push(executedVote("auto-gd-per-match-gap", "Diferencial de Golos por Jogo (L5)", "Forma e contexto", vote, vote === "neutro" ? 0.48 : clamp(0.5 + Math.abs(gap) * 0.16, 0.52, 0.86), `DG/j últimos 5: Casa ${hGd >= 0 ? "+" : ""}${hGd.toFixed(2)} vs Fora ${aGd >= 0 ? "+" : ""}${aGd.toFixed(2)}.`));
  }

  // #13 auto-defensive-tightness
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-defensive-tightness", "Solidez Defensiva Recente", "Forma e contexto", "A aguardar golos sofridos dos últimos 5 jogos."));
  } else {
    const hConcede = l5.homeGoalsAgainst / l5.homeGames;
    const aConcede = l5.awayGoalsAgainst / l5.awayGames;
    const gap = aConcede - hConcede; // positive = home defends better
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.55 ? "1" : gap <= -0.55 ? "2" : hConcede <= 0.8 && aConcede <= 0.8 ? "X" : "neutro";
    votes.push(executedVote("auto-defensive-tightness", "Solidez Defensiva Recente", "Forma e contexto", vote, clamp(0.52 + Math.abs(gap) * 0.16, 0.52, 0.82), `Golos sofridos/j: Casa ${hConcede.toFixed(2)} vs Fora ${aConcede.toFixed(2)}.`));
  }

  // #14 auto-attacking-surge
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-attacking-surge", "Explosão Ofensiva Recente", "Forma e contexto", "A aguardar produção ofensiva recente."));
  } else {
    const hScore = l5.homeGoalsFor / l5.homeGames;
    const aScore = l5.awayGoalsFor / l5.awayGames;
    const gap = hScore - aScore;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.65 && hScore >= 1.6
        ? "1"
        : gap <= -0.65 && aScore >= 1.6
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-attacking-surge", "Explosão Ofensiva Recente", "Forma e contexto", vote, clamp(0.52 + Math.abs(gap) * 0.14, 0.52, 0.84), `Golos marcados/j: Casa ${hScore.toFixed(2)} vs Fora ${aScore.toFixed(2)}.`));
  }

  // #15 auto-season-goal-balance
  const ss = context?.seasonStats;
  const sHgf = parseGoalDiffString(ss?.homeGoals);
  const sHga = parseGoalDiffString(ss?.homeConceded);
  const sAgf = parseGoalDiffString(ss?.awayGoals);
  const sAga = parseGoalDiffString(ss?.awayConceded);
  if (sHgf === null || sHga === null || sAgf === null || sAga === null) {
    votes.push(waitingVote("auto-season-goal-balance", "Balanço Ofensivo/Defensivo da Época", "Forma e contexto", "Estatísticas acumuladas da época indisponíveis."));
  } else {
    const hBal = sHgf - sHga;
    const aBal = sAgf - sAga;
    const net = hBal - aBal;
    const vote: "1" | "X" | "2" | "neutro" = net >= 8 ? "1" : net <= -8 ? "2" : "neutro";
    votes.push(executedVote("auto-season-goal-balance", "Balanço Ofensivo/Defensivo da Época", "Forma e contexto", vote, vote === "neutro" ? 0.48 : clamp(0.52 + Math.min(0.32, Math.abs(net) * 0.008), 0.52, 0.85), `Saldo da época: Casa ${hBal >= 0 ? "+" : ""}${hBal} vs Fora ${aBal >= 0 ? "+" : ""}${aBal}.`));
  }

  // #16 auto-congested-14d-load
  const rh14 = evoDiagnostics.restHome?.gamesLast14d ?? 0;
  const ra14 = evoDiagnostics.restAway?.gamesLast14d ?? 0;
  if (rh14 === 0 && ra14 === 0) {
    votes.push(waitingVote("auto-congested-14d-load", "Carga de Calendário (14 Dias)", "Forma e contexto", "Sem densidade de jogos nos últimos 14 dias."));
  } else {
    const loadDiff = ra14 - rh14; // positive = away played more games recently
    const vote: "1" | "X" | "2" | "neutro" =
      loadDiff >= 2 ? "1" : loadDiff <= -2 ? "2" : "neutro";
    votes.push(executedVote("auto-congested-14d-load", "Carga de Calendário (14 Dias)", "Forma e contexto", vote, vote === "neutro" ? 0.5 : clamp(0.55 + Math.abs(loadDiff) * 0.04, 0.55, 0.72), `Jogos últimos 14d: Casa ${rh14} vs Fora ${ra14}.`));
  }

  // ── 3. Mercados e preços (+6) ───────────────────────────────────────────

  // #17 auto-vig-health
  if (!fair || overround === null) {
    votes.push(waitingVote("auto-vig-health", "Auditoria de Liquidez e Margem", "Mercados e preços", "Sem odds 1X2 completas para medir margem."));
  } else {
    const vigPct = (overround - 1) * 100;
    const topCode = pick1X2(fair.home, fair.draw, fair.away);
    const topFairP = topCode === "1" ? fair.home : topCode === "X" ? fair.draw : fair.away;
    const vote: "1" | "X" | "2" | "neutro" =
      overround <= 1.07 && topFairP >= 0.45 ? topCode : "neutro";
    votes.push(executedVote("auto-vig-health", "Auditoria de Liquidez e Margem", "Mercados e preços", vote, clamp(0.52 + (1.1 - overround) * 2.5, 0.5, 0.78), `Margem ${vigPct.toFixed(1)}% · favorito justo ${topCode} (${pct(topFairP)}).`));
  }

  // #18 auto-favorite-margin-gap
  if (!fair) {
    votes.push(waitingVote("auto-favorite-margin-gap", "Margem Líquida do Favorito Justo", "Mercados e preços", "Sem mercado justo 1X2."));
  } else {
    const sorted = [
      { k: "1" as const, p: fair.home },
      { k: "X" as const, p: fair.draw },
      { k: "2" as const, p: fair.away },
    ].sort((a, b) => b.p - a.p);
    const margin = sorted[0].p - sorted[1].p;
    const vote: "1" | "X" | "2" | "neutro" =
      margin >= 0.10
        ? sorted[0].k
        : sorted[0].k === "X" && margin >= 0.04
          ? "X"
          : sorted[1].k === "X" && fair.draw >= 0.28 && margin <= 0.05
            ? "X"
            : "neutro";
    votes.push(executedVote("auto-favorite-margin-gap", "Margem Líquida do Favorito Justo", "Mercados e preços", vote, vote === "neutro" ? 0.48 : clamp(0.5 + margin * 0.9, 0.5, 0.88), `Diferença 1.º vs 2.º no mercado: +${(margin * 100).toFixed(1)} p.p. (${sorted[0].k}).`));
  }

  // #19 auto-closing-steam-strength
  const lm = context?.lineMovement;
  if (!lm || !lm.openHomeOdds || !lm.closeHomeOdds || !lm.openAwayOdds || !lm.closeAwayOdds) {
    votes.push(waitingVote("auto-closing-steam-strength", "Velocidade do Steam (Abertura→Fecho)", "Mercados e preços", "Sem linha de abertura e fecho completas."));
  } else {
    const hPctMove = (lm.openHomeOdds - lm.closeHomeOdds) / lm.openHomeOdds;
    const aPctMove = (lm.openAwayOdds - lm.closeAwayOdds) / lm.openAwayOdds;
    const netSteam = hPctMove - aPctMove;
    const vote: "1" | "X" | "2" | "neutro" =
      netSteam >= 0.06 ? "1" : netSteam <= -0.06 ? "2" : "neutro";
    votes.push(executedVote("auto-closing-steam-strength", "Velocidade do Steam (Abertura→Fecho)", "Mercados e preços", vote, clamp(0.54 + Math.abs(netSteam) * 1.1, 0.54, 0.86), `Variação relativa abertura→fecho: Casa ${(hPctMove * 100).toFixed(1)}% vs Fora ${(aPctMove * 100).toFixed(1)}%.`));
  }

  // #20 auto-ou-implied-tempo
  if (!lm || lm.overUnderLine === null || !lm.overOdds || !lm.underOdds || lm.overOdds <= 1 || lm.underOdds <= 1) {
    votes.push(waitingVote("auto-ou-implied-tempo", "Pressão da Linha O/U no 1X2", "Mercados e preços", "Sem linha Over/Under publicada pela ESPN."));
  } else {
    const invO = 1 / lm.overOdds;
    const invU = 1 / lm.underOdds;
    const pOver = invO / (invO + invU);
    const xgDiff = match.homeXg - match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      lm.overUnderLine <= 2.25 && (1 - pOver) >= 0.54 && Math.abs(xgDiff) < 0.25
        ? "X"
        : lm.overUnderLine >= 2.5 && pOver >= 0.53 && Math.abs(xgDiff) >= 0.45
          ? xgDiff > 0
            ? "1"
            : "2"
          : "neutro";
    votes.push(executedVote("auto-ou-implied-tempo", "Pressão da Linha O/U no 1X2", "Mercados e preços", vote, clamp(0.52 + Math.abs(pOver - 0.5) * 0.7, 0.52, 0.78), `Linha O/U ${lm.overUnderLine} (Over justo ${pct(pOver)}).`));
  }

  // #21 auto-spread-alignment
  const spreadNum = parseSpreadLineNumber(lm?.spreadLine);
  if (spreadNum === null || !forecastAvailable) {
    votes.push(waitingVote("auto-spread-alignment", "Alinhamento Spread ESPN vs 1X2", "Mercados e preços", "Sem handicap/spread publicado pela ESPN."));
  } else {
    // Negative home spread = home is favored; Pick'em (0 / ±0.25) is neutral, NOT a Draw tip
    const vote: "1" | "X" | "2" | "neutro" =
      spreadNum <= -0.5 ? "1" : spreadNum >= 0.5 ? "2" : "neutro";
    votes.push(executedVote("auto-spread-alignment", "Alinhamento Spread ESPN vs 1X2", "Mercados e preços", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.min(0.28, Math.abs(spreadNum) * 0.14), 0.54, 0.84), vote === "neutro" ? `Spread casa ${lm?.spreadLine} neutro (Pick'em).` : `Spread casa ${lm?.spreadLine} alinha tendência em ${vote}.`));
  }

  // #22 auto-underdog-value-guard
  if (!fair || !evoDiagnostics.shin || !effectiveProbs) {
    votes.push(waitingVote("auto-underdog-value-guard", "Filtro Anti-Armadilha de Zebra", "Mercados e preços", "Requer odds 1X2 e decomposição Shin."));
  } else {
    const shinTop = pick1X2(evoDiagnostics.shin.home, evoDiagnostics.shin.draw, evoDiagnostics.shin.away);
    const modelTop = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const aligned = shinTop === modelTop && !marketGapWarning;
    votes.push(executedVote("auto-underdog-value-guard", "Filtro Anti-Armadilha de Zebra", "Mercados e preços", aligned ? modelTop : "neutro", aligned ? 0.64 : 0.45, aligned ? `Shin (${shinTop}) e modelo (${modelTop}) convergem sem risco de sobrevalorização.` : `Shin (${shinTop}) diverge ou alerta risco de favorito público.`));
  }

  // ── 4. Tática e alinhamentos (+6) ───────────────────────────────────────

  const st = context?.standings;
  const hasStandingsPpg = Boolean(
    st && st.homePoints !== null && st.awayPoints !== null && st.homePlayed && st.awayPlayed && st.homePlayed > 0 && st.awayPlayed > 0
  );

  // #23 auto-ppg-pace-gap
  if (!hasStandingsPpg || !st) {
    votes.push(waitingVote("auto-ppg-pace-gap", "Ritmo de Pontuação da Época (PPG Tabela)", "Tática e alinhamentos", "Requer pontos e jogos disputados na tabela oficial."));
  } else {
    const hPpg = st.homePoints! / st.homePlayed!;
    const aPpg = st.awayPoints! / st.awayPlayed!;
    const gap = hPpg - aPpg;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.32 ? "1" : gap <= -0.32 ? "2" : "neutro";
    votes.push(executedVote("auto-ppg-pace-gap", "Ritmo de Pontuação da Época (PPG Tabela)", "Tática e alinhamentos", vote, vote === "neutro" ? 0.48 : clamp(0.5 + Math.abs(gap) * 0.25, 0.52, 0.88), `PPG liga: Casa ${hPpg.toFixed(2)} pts/j vs Fora ${aPpg.toFixed(2)} pts/j.`));
  }

  // #24 auto-table-tier-gap
  if (!st || st.homeRank === null || st.awayRank === null) {
    votes.push(waitingVote("auto-table-tier-gap", "Separação de Escalões na Tabela", "Tática e alinhamentos", "A aguardar posições oficiais na tabela."));
  } else {
    const rankGap = st.awayRank - st.homeRank; // positive = home higher in table
    const vote: "1" | "X" | "2" | "neutro" =
      rankGap >= 5 ? "1" : rankGap <= -5 ? "2" : "neutro";
    votes.push(executedVote("auto-table-tier-gap", "Separação de Escalões na Tabela", "Tática e alinhamentos", vote, vote === "neutro" ? 0.48 : clamp(0.52 + Math.abs(rankGap) * 0.022, 0.52, 0.85), `Diferença de tabela: #${st.homeRank} vs #${st.awayRank} (${rankGap >= 0 ? "+" : ""}${rankGap} pos.).`));
  }

  // #25 auto-standings-gd-trend
  const hTabGd = parseGoalDiffString(st?.homeDiff);
  const aTabGd = parseGoalDiffString(st?.awayDiff);
  if (!st || hTabGd === null || aTabGd === null) {
    votes.push(waitingVote("auto-standings-gd-trend", "Tendência Líquida de Saldo na Liga", "Tática e alinhamentos", "Sem saldo de golos oficial da classificação."));
  } else {
    const hPg = (st.homePlayed ?? 10) > 0 ? hTabGd / (st.homePlayed ?? 10) : hTabGd / 15;
    const aPg = (st.awayPlayed ?? 10) > 0 ? aTabGd / (st.awayPlayed ?? 10) : aTabGd / 15;
    const gap = hPg - aPg;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.35 ? "1" : gap <= -0.35 ? "2" : "neutro";
    votes.push(executedVote("auto-standings-gd-trend", "Tendência Líquida de Saldo na Liga", "Tática e alinhamentos", vote, vote === "neutro" ? 0.48 : clamp(0.5 + Math.abs(gap) * 0.22, 0.52, 0.86), `DG/j tabela: Casa ${hPg >= 0 ? "+" : ""}${hPg.toFixed(2)} vs Fora ${aPg >= 0 ? "+" : ""}${aPg.toFixed(2)}.`));
  }

  // #26 auto-midtable-draw-trap
  if (!st || st.homeRank === null || st.awayRank === null || !hasStandingsPpg) {
    votes.push(waitingVote("auto-midtable-draw-trap", "Armadilha de Equilíbrio a Meio da Tabela", "Tática e alinhamentos", "Requer tabela e ritmo de pontos."));
  } else {
    const rankClose = Math.abs(st.homeRank - st.awayRank) <= 3;
    const ppgClose = Math.abs(st.homePoints! / st.homePlayed! - st.awayPoints! / st.awayPlayed!) <= 0.22;
    const midBand = Math.min(st.homeRank, st.awayRank) >= 5;
    const vote: "1" | "X" | "2" | "neutro" = rankClose && ppgClose && midBand ? "X" : "neutro";
    votes.push(executedVote("auto-midtable-draw-trap", "Armadilha de Equilíbrio a Meio da Tabela", "Tática e alinhamentos", vote, vote === "X" ? 0.58 : 0.48, vote === "X" ? `Duelo equilibrado #${st.homeRank} vs #${st.awayRank} com PPG idêntico.` : `Sem simetria de meio da tabela (#${st.homeRank} vs #${st.awayRank}).`));
  }

  // #27 auto-formation-tempo-bias
  const hFormIdx = formationAttackIndex(context?.lineups?.home?.formation);
  const aFormIdx = formationAttackIndex(context?.lineups?.away?.formation);
  if (hFormIdx === null || aFormIdx === null) {
    votes.push(waitingVote("auto-formation-tempo-bias", "Perfil Tático das Formações Oficiais", "Tática e alinhamentos", "A aguardar desenhos táticos oficiais do 11 inicial."));
  } else {
    const gap = hFormIdx - aFormIdx;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.28 ? "1" : gap <= -0.28 ? "2" : "neutro";
    votes.push(executedVote("auto-formation-tempo-bias", "Perfil Tático das Formações Oficiais", "Tática e alinhamentos", vote, clamp(0.52 + Math.abs(gap) * 0.28, 0.52, 0.72), `Esquemas ${context?.lineups?.home?.formation} vs ${context?.lineups?.away?.formation}.`));
  }

  // #28 auto-tactical-counter-fit
  if (!context?.lineups?.home && !context?.lineups?.away) {
    votes.push(waitingVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", "Requer onzes iniciais publicados para avaliar perfil tático."));
  } else if (!l5) {
    votes.push(waitingVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", "Requer últimos 5 marcadores para cruzar com o onze."));
  } else {
    const hStarters = context.lineups?.home?.starters ?? [];
    const aStarters = context.lineups?.away?.starters ?? [];
    const countAtt = (list: TeamLineup["starters"]) =>
      list.filter((p) => /^(f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(p.position.trim())).length;
    const attEdge = countAtt(hStarters) - countAtt(aStarters);
    const l5Edge = (l5.homeGoalsFor - l5.awayGoalsFor) / Math.max(1, l5.homeGames);
    const composite = attEdge * 0.35 + l5Edge * 0.45;
    const vote: "1" | "X" | "2" | "neutro" =
      composite >= 0.45 ? "1" : composite <= -0.45 ? "2" : "neutro";
    votes.push(executedVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", vote, clamp(0.52 + Math.abs(composite) * 0.14, 0.52, 0.76), `Frente ofensiva ${countAtt(hStarters)} vs ${countAtt(aStarters)} avançados.`));
  }

  // ── 5. Jogadores e disponibilidade (+4) ────────────────────────────────

  const av = context?.availability;

  // #29 auto-injury-severity-ratio
  if (!av) {
    votes.push(waitingVote("auto-injury-severity-ratio", "Rácio de Baixas Médicas (Casa/Fora)", "Jogadores e disponibilidade", "Lista clínica ainda não consultada."));
  } else {
    const hBase = Math.max(18, av.homeRosterCount || 22);
    const aBase = Math.max(18, av.awayRosterCount || 22);
    const hPct = av.homeInjuries / hBase;
    const aPct = av.awayInjuries / aBase;
    const diff = aPct - hPct;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 0.08 ? "1" : diff <= -0.08 ? "2" : "neutro";
    votes.push(executedVote("auto-injury-severity-ratio", "Rácio de Baixas Médicas (Casa/Fora)", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.abs(diff) * 0.9, 0.54, 0.78), `Impacto clínico: Casa ${av.homeInjuries}/${hBase} vs Fora ${av.awayInjuries}/${aBase}.`));
  }

  // #30 auto-lineup-attack-delta
  if (evoDiagnostics.lineupRecalc.status !== "executed") {
    votes.push(waitingVote("auto-lineup-attack-delta", "Impacto Ofensivo do Onze Confirmado", "Jogadores e disponibilidade", "Sem onzes oficiais confirmados pré-jogo."));
  } else {
    const netDelta =
      (evoDiagnostics.lineupRecalc.adjustedHomeXg - match.homeXg) -
      (evoDiagnostics.lineupRecalc.adjustedAwayXg - match.awayXg);
    const vote: "1" | "X" | "2" | "neutro" =
      netDelta >= 0.08 ? "1" : netDelta <= -0.08 ? "2" : "neutro";
    votes.push(executedVote("auto-lineup-attack-delta", "Impacto Ofensivo do Onze Confirmado", "Jogadores e disponibilidade", vote, clamp(0.54 + Math.abs(netDelta) * 0.6, 0.54, 0.78), `Delta de xG no 11: ${netDelta >= 0 ? "+" : ""}${netDelta.toFixed(2)}.`));
  }

  // #31 auto-bench-impact-depth
  if (evoDiagnostics.benchDepth.status !== "executed") {
    votes.push(waitingVote("auto-bench-impact-depth", "Qualidade de Opções no Banco", "Jogadores e disponibilidade", "Banco de suplentes ainda não publicado."));
  } else {
    const bd = evoDiagnostics.benchDepth;
    const diff = bd.homeDepth - bd.awayDepth;
    const vote: "1" | "X" | "2" | "neutro" =
      bd.edgeSide !== "neutro"
        ? bd.edgeSide
        : diff >= 1.5
          ? "1"
          : diff <= -1.5
            ? "2"
            : "neutro";
    votes.push(executedVote("auto-bench-impact-depth", "Qualidade de Opções no Banco", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.61, bd.note));
  }

  // #32 auto-roster-continuity
  if (!av || (av.homeRosterCount === 0 && av.awayRosterCount === 0)) {
    votes.push(waitingVote("auto-roster-continuity", "Estabilidade de Plantel & Ausências", "Jogadores e disponibilidade", "Contagem oficial de convocados indisponível."));
  } else {
    const healthyEdge =
      (av.awayInjuries >= 3 && av.homeInjuries <= 1) ||
      av.homeRosterCount - av.awayRosterCount >= 4;
    const awayEdge =
      (av.homeInjuries >= 3 && av.awayInjuries <= 1) ||
      av.awayRosterCount - av.homeRosterCount >= 4;
    const vote: "1" | "X" | "2" | "neutro" =
      healthyEdge && !awayEdge ? "1" : awayEdge && !healthyEdge ? "2" : "neutro";
    votes.push(executedVote("auto-roster-continuity", "Estabilidade de Plantel & Ausências", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.6, `Convocados: ${av.homeRosterCount} casa / ${av.awayRosterCount} fora (${av.homeInjuries} vs ${av.awayInjuries} baixas).`));
  }

  // ── 6. Risco e decisão (+2) ────────────────────────────────────────────

  // #33 auto-tail-edge-guard
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-tail-edge-guard", "Controlo de Risco de Cauda & Odd Mínima", "Risco e decisão", "Sem distribuição de probabilidades válida."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const topP = topC === "1" ? effectiveProbs.home : topC === "X" ? effectiveProbs.draw : effectiveProbs.away;
    const tailOk = !marketGapWarning && topP >= 0.52 && reliability.total >= 55;
    votes.push(executedVote("auto-tail-edge-guard", "Controlo de Risco de Cauda & Odd Mínima", "Risco e decisão", tailOk ? topC : "neutro", tailOk ? clamp(topP, 0.52, 0.85) : 0.45, tailOk ? `Risco de cauda controlado em ${topC} (${pct(topP)}; fiabilidade ${reliability.total}/100).` : "Exposição lateral ou confiança abaixo do patamar mínimo."));
  }

  // #34 auto-kelly-risk-sizing
  if (!forecastAvailable || avgModelTvd === null) {
    votes.push(waitingVote("auto-kelly-risk-sizing", "Filtro de Exposição Kelly & Dispersão", "Risco e decisão", "Sem dispersão inter-modelos calculada."));
  } else {
    const topC = effectiveProbs ? pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away) : "neutro";
    const tightAgreement = avgModelTvd <= 0.055 && !marketGapWarning && kellyFraction > 0 && topC !== "neutro";
    votes.push(executedVote("auto-kelly-risk-sizing", "Filtro de Exposição Kelly & Dispersão", "Risco e decisão", tightAgreement ? topC : "neutro", tightAgreement ? clamp(0.75 - avgModelTvd * 2, 0.54, 0.82) : 0.45, `Dispersão inter-modelos TVD=${(avgModelTvd * 100).toFixed(1)} p.p. · Kelly=${(kellyFraction * 100).toFixed(1)}%.`));
  }

  // ── 7. Aprendizagem e validação (+2) ───────────────────────────────────

  // #35 auto-brier-league-guard
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", "Sem previsão 1X2 ativa para auditar."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const bias = learningState?.leagueMarketBias?.[`${match.league}|${topC}`];
    if (bias && bias.status === "sobreconfiante" && bias.resolved >= 6) {
      votes.push(executedVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", "neutro", 0.4, `Veto histórico em ${match.league} (${topC}): Brier ${bias.brier.toFixed(3)}, gap ${bias.calibrationGapPp} p.p.`));
    } else if (!bias || bias.resolved < 8) {
      votes.push(executedVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", "neutro", 0.5, `Amostra local em acumulação para ${match.league} (${topC}): auditoria neutra sem eco cego.`));
    } else {
      votes.push(executedVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", topC, bias.status === "subavaliado" ? 0.72 : 0.62, `Histórico local ${match.league} (${topC}): ${bias.resolved}j, Brier ${bias.brier.toFixed(3)}.`));
    }
  }

  // #36 auto-multi-model-quorum
  if (!forecastAvailable || !rawModelProbabilities) {
    votes.push(waitingVote("auto-multi-model-quorum", "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", "Aprendizagem e validação", "Sem matriz de modelos base."));
  } else {
    const modelTops: Array<"1" | "X" | "2"> = [
      pick1X2(rawModelProbabilities.home, rawModelProbabilities.draw, rawModelProbabilities.away),
    ];
    if (evoDiagnostics.zip) {
      modelTops.push(pick1X2(evoDiagnostics.zip.zipHome, evoDiagnostics.zip.zipDraw, evoDiagnostics.zip.zipAway));
    }
    if (evoDiagnostics.elo?.eligible) {
      modelTops.push(pick1X2(evoDiagnostics.elo.eloProbHome, evoDiagnostics.elo.eloProbDraw, evoDiagnostics.elo.eloProbAway));
    }
    if (evoDiagnostics.shin) {
      modelTops.push(pick1X2(evoDiagnostics.shin.home, evoDiagnostics.shin.draw, evoDiagnostics.shin.away));
    }
    const counts = { "1": 0, X: 0, "2": 0 };
    for (const c of modelTops) counts[c]++;
    const bestPair = (["1", "X", "2"] as const).map((k) => ({ k, n: counts[k] })).sort((a, b) => b.n - a.n)[0];
    const quorum = modelTops.length >= 2 && bestPair.n >= Math.ceil(modelTops.length * 0.75);
    votes.push(executedVote("auto-multi-model-quorum", "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", "Aprendizagem e validação", quorum ? bestPair.k : "neutro", quorum ? clamp(0.56 + bestPair.n * 0.06, 0.58, 0.86) : 0.45, `Quórum de ${bestPair.n}/${modelTops.length} modelos estruturais em ${bestPair.k}.`));
  }

  // ── Expansão +44 Especialistas Pré-Jogo (Total Pré = 80) ────────────────

  const bttsYesProb = match.markets?.find((m) => m.name === "BTTS — Sim")?.probability ?? null;
  const homeCleanProb = match.markets?.find((m) => m.name === "Casa sem sofrer")?.probability ?? null;
  const awayCleanProb = match.markets?.find((m) => m.name === "Fora sem sofrer")?.probability ?? null;
  const doubleChance1X = match.markets?.find((m) => m.name === "1X")?.probability ?? (effectiveProbs ? effectiveProbs.home + effectiveProbs.draw : null);
  const doubleChanceX2 = match.markets?.find((m) => m.name === "X2")?.probability ?? (effectiveProbs ? effectiveProbs.away + effectiveProbs.draw : null);

  // #37 auto-dixon-coles-lowscore
  if (!forecastAvailable || !evoDiagnostics.zip) {
    votes.push(waitingVote("auto-dixon-coles-lowscore", "Correção Dixon–Coles em Placares Baixos", "Modelo de golos", "Sem matriz de baixa pontuação disponível."));
  } else {
    const lowTotal = match.homeXg + match.awayXg <= 2.2;
    const xgDiff = match.homeXg - match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      lowTotal && drawPlausiblePre && Math.abs(xgDiff) <= 0.18
        ? "X"
        : lowTotal && xgDiff >= 0.42
          ? "1"
          : lowTotal && xgDiff <= -0.42
            ? "2"
            : "neutro";
    votes.push(executedVote("auto-dixon-coles-lowscore", "Correção Dixon–Coles em Placares Baixos", "Modelo de golos", vote, vote === "neutro" ? 0.48 : 0.62, `Regime placar baixo (${(match.homeXg + match.awayXg).toFixed(2)} xG total · ρ=-0,10).`));
  }

  // #38 auto-skellam-win-margin
  if (!forecastAvailable || match.homeXg + match.awayXg <= 0.1) {
    votes.push(waitingVote("auto-skellam-win-margin", "Distribuição Skellam de Margem Líquida", "Modelo de golos", "Sem xG para projetar margem Skellam."));
  } else {
    const muDiff = match.homeXg - match.awayXg;
    const skellamSigma = Math.sqrt(Math.max(0.2, match.homeXg + match.awayXg));
    const z = muDiff / skellamSigma;
    const vote: "1" | "X" | "2" | "neutro" = z >= 0.36 ? "1" : z <= -0.36 ? "2" : drawPlausiblePre && Math.abs(z) <= 0.12 ? "X" : "neutro";
    votes.push(executedVote("auto-skellam-win-margin", "Distribuição Skellam de Margem Líquida", "Modelo de golos", vote, vote === "neutro" ? 0.48 : clamp(0.54 + Math.abs(z) * 0.25, 0.54, 0.86), `Z-score Skellam = ${z >= 0 ? "+" : ""}${z.toFixed(2)} (μ=${muDiff.toFixed(2)}, σ=${skellamSigma.toFixed(2)}).`));
  }

  // #39 auto-home-clean-sheet-shield
  if (!forecastAvailable || homeCleanProb === null || awayCleanProb === null) {
    votes.push(waitingVote("auto-home-clean-sheet-shield", "Assimetria de Baliza Inviolada", "Modelo de golos", "Sem probabilidades de baliza inviolada."));
  } else {
    const csGap = homeCleanProb - awayCleanProb;
    const vote: "1" | "X" | "2" | "neutro" =
      csGap >= 0.14 && match.homeXg >= 1.2
        ? "1"
        : csGap <= -0.14 && match.awayXg >= 1.2
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-home-clean-sheet-shield", "Assimetria de Baliza Inviolada", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.abs(csGap) * 0.7, 0.55, 0.8), `Baliza inviolada: Casa ${pct(homeCleanProb)} vs Fora ${pct(awayCleanProb)}.`));
  }

  // #40 auto-both-score-chaos-guard
  if (!forecastAvailable || bttsYesProb === null || !effectiveProbs) {
    votes.push(waitingVote("auto-both-score-chaos-guard", "Filtro Anti-Caos BTTS em Favoritos", "Modelo de golos", "Sem probabilidade de Ambas Marcam."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const highChaos = bttsYesProb >= 0.62 && Math.abs(effectiveProbs.home - effectiveProbs.away) < 0.22;
    const vote: "1" | "X" | "2" | "neutro" =
      highChaos ? "neutro" : topC !== "X" && bttsYesProb <= 0.46 && Math.max(effectiveProbs.home, effectiveProbs.away) >= 0.52 ? topC : "neutro";
    votes.push(executedVote("auto-both-score-chaos-guard", "Filtro Anti-Caos BTTS em Favoritos", "Modelo de golos", vote, highChaos ? 0.42 : vote === "neutro" ? 0.5 : 0.65, `BTTS ${pct(bttsYesProb)} · risco de golo encaixado ${highChaos ? "elevado (veto)" : "controlado"}.`));
  }

  // #41 auto-goal-dominance-ratio
  if (!forecastAvailable || match.homeXg <= 0 || match.awayXg <= 0) {
    votes.push(waitingVote("auto-goal-dominance-ratio", "Rácio Estrutural de Domínio xG", "Modelo de golos", "Requer xG positivo em ambos os lados."));
  } else {
    const ratio = match.homeXg / Math.max(0.15, match.awayXg);
    const vote: "1" | "X" | "2" | "neutro" = ratio >= 1.5 ? "1" : ratio <= 0.67 ? "2" : "neutro";
    votes.push(executedVote("auto-goal-dominance-ratio", "Rácio Estrutural de Domínio xG", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.abs(Math.log(ratio)) * 0.24, 0.55, 0.86), `Rácio xG Casa/Fora = ${ratio.toFixed(2)}×.`));
  }

  // #42 auto-double-chance-safety
  if (!forecastAvailable || doubleChance1X === null || doubleChanceX2 === null || !effectiveProbs) {
    votes.push(waitingVote("auto-double-chance-safety", "Segurança Estrutural Dupla Hipótese (1X/X2)", "Modelo de golos", "Sem distribuição de dupla hipótese."));
  } else {
    const vote: "1" | "X" | "2" | "neutro" =
      doubleChance1X >= 0.8 && effectiveProbs.home >= effectiveProbs.draw + 0.18
        ? "1"
        : doubleChanceX2 >= 0.8 && effectiveProbs.away >= effectiveProbs.draw + 0.18
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-double-chance-safety", "Segurança Estrutural Dupla Hipótese (1X/X2)", "Modelo de golos", vote, vote === "neutro" ? 0.48 : clamp(Math.max(doubleChance1X, doubleChanceX2) - 0.1, 0.58, 0.85), `Proteção 1X=${pct(doubleChance1X)} · X2=${pct(doubleChanceX2)}.`));
  }

  // #43 auto-elo-poisson-confluence
  if (!forecastAvailable || !evoDiagnostics.elo?.eligible || !effectiveProbs) {
    votes.push(waitingVote("auto-elo-poisson-confluence", "Confluência Elo Histórico × Poisson", "Modelo de golos", "Requer histórico Elo elegível na divisão."));
  } else {
    const eloTop = pick1X2(evoDiagnostics.elo.eloProbHome, evoDiagnostics.elo.eloProbDraw, evoDiagnostics.elo.eloProbAway);
    const poisTop = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const aligned = eloTop === poisTop && !(eloTop === "X" && !drawPlausiblePre);
    votes.push(executedVote("auto-elo-poisson-confluence", "Confluência Elo Histórico × Poisson", "Modelo de golos", aligned ? poisTop : "neutro", aligned ? 0.69 : 0.44, aligned ? `Elo (${evoDiagnostics.elo.homeElo} vs ${evoDiagnostics.elo.awayElo}) converge com Poisson em ${poisTop}.` : `Elo (${eloTop}) diverge do Poisson (${poisTop}).`));
  }

  // #44 auto-zip-draw-inflation
  if (!forecastAvailable || !evoDiagnostics.zip) {
    votes.push(waitingVote("auto-zip-draw-inflation", "Inflação Zero-Inflated (ZIP) de Empates", "Modelo de golos", "Sem análise ZIP de excesso de zeros."));
  } else {
    const zipDraw = evoDiagnostics.zip.zipDraw;
    const vote: "1" | "X" | "2" | "neutro" =
      drawPlausiblePre && zipDraw >= 0.305 && evoDiagnostics.zip.zeroZeroDeltaPp >= 0.015
        ? "X"
        : zipDraw <= 0.21 && Math.abs(evoDiagnostics.zip.zipHome - evoDiagnostics.zip.zipAway) >= 0.24
          ? evoDiagnostics.zip.zipHome > evoDiagnostics.zip.zipAway ? "1" : "2"
          : "neutro";
    votes.push(executedVote("auto-zip-draw-inflation", "Inflação Zero-Inflated (ZIP) de Empates", "Modelo de golos", vote, vote === "neutro" ? 0.49 : 0.62, `Empate ZIP ${pct(zipDraw)} (Δ0–0 ${(evoDiagnostics.zip.zeroZeroDeltaPp * 100).toFixed(1)} p.p.).`));
  }

  // #45 auto-first-goal-leverage
  if (!forecastAvailable || homeOver05 === null || awayOver05 === null) {
    votes.push(waitingVote("auto-first-goal-leverage", "Vantagem de Primeiro Golo Esperado", "Modelo de golos", "Sem taxas individuais de golo."));
  } else {
    const hRate = match.homeXg;
    const aRate = match.awayXg;
    const pHomeFirst = hRate + aRate > 0 ? (hRate / (hRate + aRate)) * (1 - Math.exp(-(hRate + aRate))) : 0.5;
    const vote: "1" | "X" | "2" | "neutro" =
      pHomeFirst >= 0.59 ? "1" : pHomeFirst <= 0.33 && aRate > hRate * 1.35 ? "2" : "neutro";
    votes.push(executedVote("auto-first-goal-leverage", "Vantagem de Primeiro Golo Esperado", "Modelo de golos", vote, vote === "neutro" ? 0.5 : clamp(0.52 + Math.abs(pHomeFirst - 0.46) * 0.65, 0.54, 0.8), `Prob. 1.º golo: Casa ${pct(pHomeFirst)}.`));
  }

  // #46 auto-variance-coefficient-golos
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-variance-coefficient-golos", "Controlo de Variância & Dispersão Weibull", "Modelo de golos", "Sem shape Weibull de ritmo de golos."));
  } else {
    const shape = evoDiagnostics.weibullShape;
    const lowChaos = shape >= 1.03 && Math.max(effectiveProbs.home, effectiveProbs.away) >= 0.54;
    const fav = effectiveProbs.home >= effectiveProbs.away ? "1" : "2";
    const vote: "1" | "X" | "2" | "neutro" = lowChaos ? fav : "neutro";
    votes.push(executedVote("auto-variance-coefficient-golos", "Controlo de Variância & Dispersão Weibull", "Modelo de golos", vote, vote === "neutro" ? 0.48 : 0.61, `Forma Weibull k=${shape.toFixed(2)} (${shape >= 1 ? "ritmo estável" : "sobre-disperso"}).`));
  }

  // +7 Forma e contexto
  // #47 auto-win-rate-asymmetry
  if (!hasForm || formHomeStats.games < 3 || formAwayStats.games < 3) {
    votes.push(waitingVote("auto-win-rate-asymmetry", "Assimetria de Taxa de Vitória Recente", "Forma e contexto", "Requer ≥ 3 jogos na forma recente."));
  } else {
    const hWr = formHomeStats.wins / formHomeStats.games;
    const aWr = formAwayStats.wins / formAwayStats.games;
    const gap = hWr - aWr;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.34 ? "1" : gap <= -0.34 ? "2" : "neutro";
    votes.push(executedVote("auto-win-rate-asymmetry", "Assimetria de Taxa de Vitória Recente", "Forma e contexto", vote, vote === "neutro" ? 0.48 : clamp(0.53 + Math.abs(gap) * 0.35, 0.54, 0.82), `Taxa de vitórias: Casa ${pct(hWr)} vs Fora ${pct(aWr)}.`));
  }

  // #48 auto-loss-resistance-index
  if (!hasForm || formHomeStats.games < 3 || formAwayStats.games < 3) {
    votes.push(waitingVote("auto-loss-resistance-index", "Índice de Invencibilidade & Pontos Seguros", "Forma e contexto", "Sem amostra mínima de derrotas."));
  } else {
    const hUnbeaten = 1 - formHomeStats.losses / formHomeStats.games;
    const aUnbeaten = 1 - formAwayStats.losses / formAwayStats.games;
    const gap = hUnbeaten - aUnbeaten;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.34 ? "1" : gap <= -0.34 ? "2" : "neutro";
    votes.push(executedVote("auto-loss-resistance-index", "Índice de Invencibilidade & Pontos Seguros", "Forma e contexto", vote, vote === "neutro" ? 0.48 : clamp(0.54 + Math.abs(gap) * 0.3, 0.54, 0.8), `Invencibilidade: Casa ${pct(hUnbeaten)} vs Fora ${pct(aUnbeaten)}.`));
  }

  // #49 auto-form-streak-polarity
  if (!hasForm || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-form-streak-polarity", "Polaridade de Sequência Ativa", "Forma e contexto", "Requer sequência W/D/L recente."));
  } else {
    const netPpg = formHomeStats.ppg - formAwayStats.ppg;
    const vote: "1" | "X" | "2" | "neutro" = netPpg >= 0.85 ? "1" : netPpg <= -0.85 ? "2" : "neutro";
    votes.push(executedVote("auto-form-streak-polarity", "Polaridade de Sequência Ativa", "Forma e contexto", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.abs(netPpg) * 0.12, 0.54, 0.84), `Diferença recente: ${netPpg >= 0 ? "+" : ""}${netPpg.toFixed(2)} pts/jogo.`));
  }

  // #50 auto-recent-attack-defense-l5
  if (!l5 || l5.homeGames < 4 || l5.awayGames < 4) {
    votes.push(waitingVote("auto-recent-attack-defense-l5", "Cruzamento L5 Ofensivo vs Defensivo", "Forma e contexto", "Requer ≥ 4 jogos nos últimos 5 marcadores."));
  } else {
    const hPow = (l5.homeGoalsFor / l5.homeGames) - (l5.homeGoalsAgainst / l5.homeGames);
    const aPow = (l5.awayGoalsFor / l5.awayGames) - (l5.awayGoalsAgainst / l5.awayGames);
    const edge = hPow - aPow;
    const vote: "1" | "X" | "2" | "neutro" = edge >= 0.75 ? "1" : edge <= -0.75 ? "2" : "neutro";
    votes.push(executedVote("auto-recent-attack-defense-l5", "Cruzamento L5 Ofensivo vs Defensivo", "Forma e contexto", vote, vote === "neutro" ? 0.48 : clamp(0.54 + Math.abs(edge) * 0.14, 0.54, 0.85), `Potência líquida L5: ${edge >= 0 ? "+" : ""}${edge.toFixed(2)} g/j.`));
  }

  // #51 auto-clean-sheet-l5-trend
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-clean-sheet-l5-trend", "Disciplina Defensiva Últimos 5 Jogos", "Forma e contexto", "A aguardar registo defensivo L5."));
  } else {
    const hDef = l5.homeGoalsAgainst / l5.homeGames;
    const aDef = l5.awayGoalsAgainst / l5.awayGames;
    const vote: "1" | "X" | "2" | "neutro" =
      hDef <= 0.85 && aDef >= 1.55 ? "1" : aDef <= 0.85 && hDef >= 1.55 ? "2" : "neutro";
    votes.push(executedVote("auto-clean-sheet-l5-trend", "Disciplina Defensiva Últimos 5 Jogos", "Forma e contexto", vote, vote === "neutro" ? 0.49 : 0.64, `Média sofrida L5: Casa ${hDef.toFixed(2)} vs Fora ${aDef.toFixed(2)} g/j.`));
  }

  // #52 auto-rest-recovery-edge
  const rhHours = evoDiagnostics.restHome?.hoursSinceLastGame ?? null;
  const raHours = evoDiagnostics.restAway?.hoursSinceLastGame ?? null;
  if (rhHours === null || raHours === null) {
    votes.push(waitingVote("auto-rest-recovery-edge", "Diferencial de Recuperação (<72h vs Descanso)", "Forma e contexto", "Sem histórico temporal recente para calcular descanso."));
  } else {
    const hTired = Boolean(evoDiagnostics.restHome?.under72h);
    const aTired = Boolean(evoDiagnostics.restAway?.under72h);
    const vote: "1" | "X" | "2" | "neutro" =
      !hTired && aTired ? "1" : hTired && !aTired ? "2" : "neutro";
    votes.push(executedVote("auto-rest-recovery-edge", "Diferencial de Recuperação (<72h vs Descanso)", "Forma e contexto", vote, vote === "neutro" ? 0.5 : 0.61, `Descanso: Casa ${Math.round(rhHours)}h vs Fora ${Math.round(raHours)}h.`));
  }

  // #53 auto-h2h-derby-stability
  if (evoDiagnostics.h2h.total < 2) {
    votes.push(waitingVote("auto-h2h-derby-stability", "Estabilidade Histórica H2H & Clássicos", "Forma e contexto", "Sem ≥ 2 confrontos diretos recentes na base."));
  } else {
    const h2h = evoDiagnostics.h2h;
    const drawShare = h2h.draws / h2h.total;
    const hShare = h2h.homeWins / h2h.total;
    const aShare = h2h.awayWins / h2h.total;
    const vote: "1" | "X" | "2" | "neutro" =
      (evoDiagnostics.derby.isDerby || drawShare >= 0.45) && drawPlausiblePre
        ? "X"
        : hShare >= 0.66 && h2h.total >= 3
          ? "1"
          : aShare >= 0.66 && h2h.total >= 3
            ? "2"
            : "neutro";
    votes.push(executedVote("auto-h2h-derby-stability", "Estabilidade Histórica H2H & Clássicos", "Forma e contexto", vote, vote === "neutro" ? 0.49 : 0.6, h2h.note));
  }

  // +7 Mercados e preços
  // #54 auto-shin-favorite-longshot-filter
  if (!fair || !evoDiagnostics.shin) {
    votes.push(waitingVote("auto-shin-favorite-longshot-filter", "Correção Shin de Viés Favorito–Azarão", "Mercados e preços", "Sem decomposição Shin das odds."));
  } else {
    const shinTop = pick1X2(evoDiagnostics.shin.home, evoDiagnostics.shin.draw, evoDiagnostics.shin.away);
    const shinP = shinTop === "1" ? evoDiagnostics.shin.home : shinTop === "X" ? evoDiagnostics.shin.draw : evoDiagnostics.shin.away;
    const vote: "1" | "X" | "2" | "neutro" = shinP >= 0.5 && !(shinTop === "X" && !drawPlausiblePre) ? shinTop : "neutro";
    votes.push(executedVote("auto-shin-favorite-longshot-filter", "Correção Shin de Viés Favorito–Azarão", "Mercados e preços", vote, vote === "neutro" ? 0.49 : clamp(shinP, 0.54, 0.86), `Shin real: ${pct(evoDiagnostics.shin.home)} / ${pct(evoDiagnostics.shin.draw)} / ${pct(evoDiagnostics.shin.away)}.`));
  }

  // #55 auto-implied-odds-tier
  if (!match.odds || !effectiveProbs) {
    votes.push(waitingVote("auto-implied-odds-tier", "Qualificação de Patamar de Odd (>1,40)", "Mercados e preços", "Sem cotações 1X2 publicadas."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const topOdd = topC === "1" ? match.odds.home : topC === "X" ? match.odds.draw : match.odds.away;
    const validPrice = Number.isFinite(topOdd) && topOdd > 1.4 && topOdd <= 3.8;
    votes.push(executedVote("auto-implied-odds-tier", "Qualificação de Patamar de Odd (>1,40)", "Mercados e preços", validPrice ? topC : "neutro", validPrice ? 0.6 : 0.45, `Odd alvo em ${topC} @ ${topOdd.toFixed(2)} (${validPrice ? "faixa ideal 1,41–3,80" : "fora da faixa de precisão"}).`));
  }

  // #56 auto-market-model-convergence
  if (!fair || !effectiveProbs) {
    votes.push(waitingVote("auto-market-model-convergence", "Convergência Justa Modelo–Mercado", "Mercados e preços", "Sem mercado justo para validar convergência."));
  } else {
    const maxGap = Math.max(
      Math.abs(effectiveProbs.home - fair.home),
      Math.abs(effectiveProbs.draw - fair.draw),
      Math.abs(effectiveProbs.away - fair.away)
    );
    const mTop = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const fTop = pick1X2(fair.home, fair.draw, fair.away);
    const tightOk = mTop === fTop && maxGap <= 0.09 && !marketGapWarning;
    votes.push(executedVote("auto-market-model-convergence", "Convergência Justa Modelo–Mercado", "Mercados e preços", tightOk ? mTop : "neutro", tightOk ? 0.68 : 0.44, `Convergência ${mTop}=${fTop} · desvio máx. ${(maxGap * 100).toFixed(1)} p.p.`));
  }

  // #57 auto-ev-threshold-margin
  if (!fair || !match.odds || !effectiveProbs) {
    votes.push(waitingVote("auto-ev-threshold-margin", "Auditor de Margem EV Líquida (+2%)", "Mercados e preços", "Sem odds e probabilidades simultâneas."));
  } else {
    const candidates = [
      { k: "1" as const, edge: effectiveProbs.home - fair.home, ev: effectiveProbs.home * match.odds.home - 1 },
      { k: "X" as const, edge: effectiveProbs.draw - fair.draw, ev: effectiveProbs.draw * match.odds.draw - 1 },
      { k: "2" as const, edge: effectiveProbs.away - fair.away, ev: effectiveProbs.away * match.odds.away - 1 },
    ].sort((a, b) => b.ev - a.ev);
    const best = candidates[0];
    const pass = best.edge >= 0.03 && best.ev >= 0.02 && best.edge <= 0.19;
    votes.push(executedVote("auto-ev-threshold-margin", "Auditor de Margem EV Líquida (+2%)", "Mercados e preços", pass ? best.k : "neutro", pass ? clamp(0.56 + best.ev * 1.4, 0.56, 0.82) : 0.46, `Melhor EV: ${best.k} com +${(best.ev * 100).toFixed(1)}% (edge ${(best.edge * 100).toFixed(1)} p.p.).`));
  }

  // #58 auto-fair-draw-compression
  if (!fair) {
    votes.push(waitingVote("auto-fair-draw-compression", "Compressão de Preço do Empate Justo", "Mercados e preços", "Sem preço justo 1X2."));
  } else {
    const vote: "1" | "X" | "2" | "neutro" =
      drawPlausiblePre && fair.draw >= 0.295 && Math.abs(fair.home - fair.away) <= 0.08 ? "X" : "neutro";
    votes.push(executedVote("auto-fair-draw-compression", "Compressão de Preço do Empate Justo", "Mercados e preços", vote, vote === "X" ? 0.6 : 0.48, `Empate justo de mercado em ${pct(fair.draw)}.`));
  }

  // #59 auto-spread-implied-dominance
  if (spreadNum === null) {
    votes.push(waitingVote("auto-spread-implied-dominance", "Dominância Implícita do Handicap Asiático", "Mercados e preços", "Sem linha handicap numérica."));
  } else {
    const vote: "1" | "X" | "2" | "neutro" =
      spreadNum <= -0.75 ? "1" : spreadNum >= 0.75 ? "2" : "neutro";
    votes.push(executedVote("auto-spread-implied-dominance", "Dominância Implícita do Handicap Asiático", "Mercados e preços", vote, vote === "neutro" ? 0.49 : clamp(0.58 + Math.min(0.24, Math.abs(spreadNum) * 0.1), 0.58, 0.84), `Linha handicap ${spreadNum > 0 ? `+${spreadNum}` : spreadNum}.`));
  }

  // #60 auto-steam-persistence-check
  if (!lm || !lm.openHomeOdds || !lm.closeHomeOdds || !lm.openAwayOdds || !lm.closeAwayOdds) {
    votes.push(waitingVote("auto-steam-persistence-check", "Confirmação Unidirecional de Linha", "Mercados e preços", "Sem abertura e fecho completos para validar steam."));
  } else {
    const hDrop = (lm.openHomeOdds - lm.closeHomeOdds) / lm.openHomeOdds;
    const aDrop = (lm.openAwayOdds - lm.closeAwayOdds) / lm.openAwayOdds;
    const clearHome = hDrop >= 0.045 && aDrop <= -0.025;
    const clearAway = aDrop >= 0.045 && hDrop <= -0.025;
    const vote: "1" | "X" | "2" | "neutro" = clearHome ? "1" : clearAway ? "2" : "neutro";
    votes.push(executedVote("auto-steam-persistence-check", "Confirmação Unidirecional de Linha", "Mercados e preços", vote, vote === "neutro" ? 0.49 : 0.68, `Movimento cruzado Casa ${(hDrop * 100).toFixed(1)}% vs Fora ${(aDrop * 100).toFixed(1)}%.`));
  }

  // +5 Tática e alinhamentos
  // #61 auto-standings-ppg-dominance
  if (!hasStandingsPpg || !st || st.homeRank === null || st.awayRank === null) {
    votes.push(waitingVote("auto-standings-ppg-dominance", "Dominância Combinada PPG + Posição", "Tática e alinhamentos", "Requer tabela com posição e pontos."));
  } else {
    const hPpg = st.homePoints! / st.homePlayed!;
    const aPpg = st.awayPoints! / st.awayPlayed!;
    const rankDiff = st.awayRank - st.homeRank;
    const ppgDiff = hPpg - aPpg;
    const vote: "1" | "X" | "2" | "neutro" =
      rankDiff >= 4 && ppgDiff >= 0.35 ? "1" : rankDiff <= -4 && ppgDiff <= -0.35 ? "2" : "neutro";
    votes.push(executedVote("auto-standings-ppg-dominance", "Dominância Combinada PPG + Posição", "Tática e alinhamentos", vote, vote === "neutro" ? 0.49 : clamp(0.58 + Math.abs(ppgDiff) * 0.22, 0.58, 0.86), `#${st.homeRank} (${hPpg.toFixed(2)}) vs #${st.awayRank} (${aPpg.toFixed(2)}).`));
  }

  // #62 auto-goal-diff-rank-harmony
  if (!st || hTabGd === null || aTabGd === null || st.homeRank === null || st.awayRank === null) {
    votes.push(waitingVote("auto-goal-diff-rank-harmony", "Coerência Ranking × Diferencial de Golos", "Tática e alinhamentos", "Sem saldo de golos e ranking na tabela."));
  } else {
    const gdEdge = hTabGd - aTabGd;
    const rEdge = st.awayRank - st.homeRank;
    const vote: "1" | "X" | "2" | "neutro" =
      gdEdge >= 8 && rEdge >= 3 ? "1" : gdEdge <= -8 && rEdge <= -3 ? "2" : "neutro";
    votes.push(executedVote("auto-goal-diff-rank-harmony", "Coerência Ranking × Diferencial de Golos", "Tática e alinhamentos", vote, vote === "neutro" ? 0.48 : 0.66, `Saldo acumulado ${hTabGd >= 0 ? "+" : ""}${hTabGd} vs ${aTabGd >= 0 ? "+" : ""}${aTabGd}.`));
  }

  // #63 auto-tactical-motivation-stakes
  if (evoDiagnostics.motivation.status !== "executed") {
    votes.push(waitingVote("auto-tactical-motivation-stakes", "Urgência Competitiva & Objetivos de Tabela", "Tática e alinhamentos", evoDiagnostics.motivation.note));
  } else {
    votes.push(executedVote("auto-tactical-motivation-stakes", "Urgência Competitiva & Objetivos de Tabela", "Tática e alinhamentos", evoDiagnostics.motivation.vote, evoDiagnostics.motivation.confidence, evoDiagnostics.motivation.note));
  }

  // #64 auto-two-leg-tie-context
  if (!evoDiagnostics.twoLeg.isSecondLeg || evoDiagnostics.twoLeg.homeAggregateLead === null) {
    votes.push(waitingVote("auto-two-leg-tie-context", "Gestão de Eliminatória em 2.ª Mão", "Tática e alinhamentos", "Jogo não identificado como 2.ª mão eliminatória."));
  } else {
    const agg = evoDiagnostics.twoLeg.homeAggregateLead;
    const vote: "1" | "X" | "2" | "neutro" = agg <= -1 && agg >= -2 ? "1" : agg >= 1 && agg <= 2 ? "2" : "neutro";
    votes.push(executedVote("auto-two-leg-tie-context", "Gestão de Eliminatória em 2.ª Mão", "Tática e alinhamentos", vote, vote === "neutro" ? 0.5 : 0.6, evoDiagnostics.twoLeg.note));
  }

  // #65 auto-weather-goal-drag
  if (evoDiagnostics.weather.status !== "executed") {
    votes.push(waitingVote("auto-weather-goal-drag", "Atrito Meteorológico na Produção de Golos", "Tática e alinhamentos", evoDiagnostics.weather.note));
  } else {
    const mult = evoDiagnostics.weather.totalGoalsMultiplier;
    const vote: "1" | "X" | "2" | "neutro" = mult < 0.94 && drawPlausiblePre ? "X" : "neutro";
    votes.push(executedVote("auto-weather-goal-drag", "Atrito Meteorológico na Produção de Golos", "Tática e alinhamentos", vote, vote === "X" ? 0.58 : 0.5, evoDiagnostics.weather.note));
  }

  // +4 Jogadores e disponibilidade
  // #66 auto-lineup-xg-recalc-delta
  if (evoDiagnostics.lineupRecalc.status !== "executed") {
    votes.push(waitingVote("auto-lineup-xg-recalc-delta", "Desvio xG Pós-Anúncio do 11 Inicial", "Jogadores e disponibilidade", "Onzes oficiais ainda não publicados."));
  } else {
    const hShift = evoDiagnostics.lineupRecalc.adjustedHomeXg - match.homeXg;
    const aShift = evoDiagnostics.lineupRecalc.adjustedAwayXg - match.awayXg;
    const net = hShift - aShift;
    const vote: "1" | "X" | "2" | "neutro" = net >= 0.06 ? "1" : net <= -0.06 ? "2" : "neutro";
    votes.push(executedVote("auto-lineup-xg-recalc-delta", "Desvio xG Pós-Anúncio do 11 Inicial", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.64, evoDiagnostics.lineupRecalc.note));
  }

  // #67 auto-injury-market-divergence
  if (!av || !effectiveProbs) {
    votes.push(waitingVote("auto-injury-market-divergence", "Cruzamento Baixas Clínicas vs Preço", "Jogadores e disponibilidade", "Requer boletim de lesões."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const injAgainstFav =
      (topC === "1" && av.homeInjuries - av.awayInjuries >= 3) ||
      (topC === "2" && av.awayInjuries - av.homeInjuries >= 3);
    const vote: "1" | "X" | "2" | "neutro" = injAgainstFav ? "neutro" : topC !== "X" && Math.abs(av.awayInjuries - av.homeInjuries) >= 2 ? (av.awayInjuries > av.homeInjuries ? "1" : "2") : "neutro";
    votes.push(executedVote("auto-injury-market-divergence", "Cruzamento Baixas Clínicas vs Preço", "Jogadores e disponibilidade", vote, injAgainstFav ? 0.42 : 0.58, injAgainstFav ? `Alerta: favorito ${topC} apresenta excesso de baixas (${av.homeInjuries} vs ${av.awayInjuries}).` : `Baixas equilibradas ou favoráveis (${av.homeInjuries} vs ${av.awayInjuries}).`));
  }

  // #68 auto-squad-depth-resilience
  if (evoDiagnostics.benchDepth.status !== "executed") {
    votes.push(waitingVote("auto-squad-depth-resilience", "Resiliência do Banco sob Desgaste", "Jogadores e disponibilidade", "Requer composição de suplentes publicada."));
  } else {
    const bd = evoDiagnostics.benchDepth;
    const vote: "1" | "X" | "2" | "neutro" = bd.edgeSide !== "neutro" ? bd.edgeSide : "neutro";
    votes.push(executedVote("auto-squad-depth-resilience", "Resiliência do Banco sob Desgaste", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.59, `Profundidade banco: Casa ${bd.homeDepth} vs Fora ${bd.awayDepth}.`));
  }

  // #69 auto-finishing-regression-guard
  if (!evoDiagnostics.finishingRegression || (evoDiagnostics.finishingRegression.homeStatus === "sem_dados" && evoDiagnostics.finishingRegression.awayStatus === "sem_dados")) {
    votes.push(waitingVote("auto-finishing-regression-guard", "Guarda de Regressão de Finalização", "Jogadores e disponibilidade", "Requer últimos 5 jogos para calcular regressão xG."));
  } else {
    const reg = evoDiagnostics.finishingRegression;
    const netShift = reg.regressionXgShiftHome - reg.regressionXgShiftAway;
    const vote: "1" | "X" | "2" | "neutro" = netShift >= 0.14 ? "1" : netShift <= -0.14 ? "2" : "neutro";
    votes.push(executedVote("auto-finishing-regression-guard", "Guarda de Regressão de Finalização", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.62, reg.note));
  }

  // +6 Risco e decisão
  // #70 auto-no-coinflip-guard
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-no-coinflip-guard", "Veto Anti-Coinflip (Margem Insuficiente)", "Risco e decisão", "Sem probabilidades pré-jogo."));
  } else {
    const sorted = [effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away].sort((a, b) => b - a);
    const gap = sorted[0] - sorted[1];
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const clear = gap >= 0.11 && !(topC === "X" && !drawPlausiblePre);
    votes.push(executedVote("auto-no-coinflip-guard", "Veto Anti-Coinflip (Margem Insuficiente)", "Risco e decisão", clear ? topC : "neutro", clear ? clamp(0.55 + gap * 0.7, 0.55, 0.86) : 0.42, `Separação 1.º vs 2.º = ${(gap * 100).toFixed(1)} p.p. (${clear ? "sinal nítido" : "zona coinflip vetada"}).`));
  }

  // #71 auto-extreme-edge-skeptic
  if (!forecastAvailable || !fair || !effectiveProbs) {
    votes.push(waitingVote("auto-extreme-edge-skeptic", "Cepticismo de Edge Extremo (Anti-Erro)", "Risco e decisão", "Requer comparação modelo vs mercado justo."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const gap =
      topC === "1"
        ? Math.abs(effectiveProbs.home - fair.home)
        : topC === "X"
          ? Math.abs(effectiveProbs.draw - fair.draw)
          : Math.abs(effectiveProbs.away - fair.away);
    const ok = !marketGapWarning && gap <= 0.16 && reliability.total >= 60;
    votes.push(executedVote("auto-extreme-edge-skeptic", "Cepticismo de Edge Extremo (Anti-Erro)", "Risco e decisão", ok ? topC : "neutro", ok ? 0.63 : 0.41, ok ? `Divergência controlada (${(gap * 100).toFixed(1)} p.p.) sem risco oculto.` : `Alerta anti-erro: divergência de ${(gap * 100).toFixed(1)} p.p. ou fiabilidade baixa.`));
  }

  // #72 auto-historical-sample-floor
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-historical-sample-floor", "Piso Mínimo de Amostra Histórica", "Risco e decisão", "Sem avaliação de amostra."));
  } else {
    const solid = !evoDiagnostics.shortSample.needsShrinkage && match.historicalMatches >= 12;
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    votes.push(executedVote("auto-historical-sample-floor", "Piso Mínimo de Amostra Histórica", "Risco e decisão", solid && !(topC === "X" && !drawPlausiblePre) ? topC : "neutro", solid ? 0.62 : 0.45, evoDiagnostics.shortSample.note));
  }

  // #73 auto-consensus-convergence-audit
  if (!forecastAvailable || !match.consensus) {
    votes.push(waitingVote("auto-consensus-convergence-audit", "Auditoria de Convergência Pré-Jogo", "Risco e decisão", "Sem objeto de consenso pré-jogo."));
  } else {
    const aligned = match.consensus.sameFavorite && match.consensus.marketAgreement >= 0.78 && !marketGapWarning;
    const vote: "1" | "X" | "2" | "neutro" =
      aligned && !(match.consensus.topOutcome === "X" && !drawPlausiblePre) ? match.consensus.topOutcome : "neutro";
    votes.push(executedVote("auto-consensus-convergence-audit", "Auditoria de Convergência Pré-Jogo", "Risco e decisão", vote, aligned ? 0.67 : 0.46, `Alinhamento mercado/modelo ${pct(match.consensus.marketAgreement)}.`));
  }

  // #74 auto-entropy-precision-gate
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-entropy-precision-gate", "Porta de Entropia de Shannon (Clareza)", "Risco e decisão", "Sem distribuição de probabilidades."));
  } else {
    const probs = [effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away].map((x) => clamp(x, 1e-6, 1));
    const entropy = -probs.reduce((s, p) => s + p * Math.log(p), 0) / Math.log(3); // 0..1
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const clear = entropy <= 0.89 && !(topC === "X" && !drawPlausiblePre);
    votes.push(executedVote("auto-entropy-precision-gate", "Porta de Entropia de Shannon (Clareza)", "Risco e decisão", clear ? topC : "neutro", clear ? clamp(1 - entropy * 0.35, 0.55, 0.85) : 0.43, `Entropia normalizada ${(entropy * 100).toFixed(1)}% (${clear ? "alta clareza" : "alta incerteza"}).`));
  }

  // #75 auto-kelly-fraction-stability
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-kelly-fraction-stability", "Estabilidade Fracional de Banca", "Risco e decisão", "Sem fração Kelly calculada."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const stable = kellyFraction >= 0.004 && kellyFraction <= 0.05 && !marketGapWarning;
    votes.push(executedVote("auto-kelly-fraction-stability", "Estabilidade Fracional de Banca", "Risco e decisão", stable ? topC : "neutro", stable ? 0.64 : 0.47, `Fração ¼-Kelly ${(kellyFraction * 100).toFixed(2)}% · ${stable ? "zona ótima de banca" : "sem entrada recomendada"}.`));
  }

  // +5 Aprendizagem e validação
  // #76 auto-league-market-brier-check
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-league-market-brier-check", "Verificação de Calibração Liga × Mercado", "Aprendizagem e validação", "Sem previsão pré-jogo para auditar."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const bias = learningState?.leagueMarketBias?.[`${match.league}|${topC}`];
    const blocked = bias?.status === "sobreconfiante" && bias.resolved >= 6;
    const validated = bias && bias.resolved >= 6 && !blocked && bias.brier <= 0.23;
    votes.push(executedVote("auto-league-market-brier-check", "Verificação de Calibração Liga × Mercado", "Aprendizagem e validação", blocked ? "neutro" : validated ? topC : "neutro", blocked ? 0.4 : validated ? 0.68 : 0.5, blocked ? `Mercado ${topC} em ${match.league} bloqueado por sobreconfiança.` : validated ? `Liga × mercado validado (${bias.resolved}j, Brier ${bias.brier.toFixed(3)}).` : `A aguardar ≥ 6 jogos liquidados em ${match.league} (${topC}).`));
  }

  // #77 auto-global-brier-momentum
  if (!forecastAvailable || !learningState || learningState.settledCount < 5 || !effectiveProbs) {
    votes.push(waitingVote("auto-global-brier-momentum", "Tendência Global da Janela Brier", "Aprendizagem e validação", "Requer ≥ 5 jogos liquidados no histórico fechado."));
  } else {
    const brier = learningState.recentWindowBrier ?? learningState.baselineBrier ?? 0.25;
    const healthy = brier <= 0.235;
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    votes.push(executedVote("auto-global-brier-momentum", "Tendência Global da Janela Brier", "Aprendizagem e validação", healthy && !(topC === "X" && !drawPlausiblePre) ? topC : "neutro", healthy ? 0.63 : 0.43, `Brier recente ${brier.toFixed(3)} (${learningState.settledCount} resolvidos).`));
  }

  // #78 auto-temperature-scaling-guard
  if (!forecastAvailable || !learningState || learningState.settledCount < 10 || !effectiveProbs) {
    votes.push(waitingVote("auto-temperature-scaling-guard", "Supervisor de Escala de Temperatura", "Aprendizagem e validação", "Temperatura empírica requer ≥ 10 liquidações."));
  } else {
    const temp = learningState.temperature;
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const calibrated = !learningState.temperatureActive || (temp >= 0.85 && temp <= 1.25);
    votes.push(executedVote("auto-temperature-scaling-guard", "Supervisor de Escala de Temperatura", "Aprendizagem e validação", calibrated && !(topC === "X" && !drawPlausiblePre) ? topC : "neutro", calibrated ? 0.62 : 0.44, `T = ${temp.toFixed(2)} (${learningState.temperatureActive ? "compressão ativa" : "identidade"}).`));
  }

  // #79 auto-specialist-weight-alignment
  if (!forecastAvailable || !learningState?.agentWeightsPre || Object.keys(learningState.agentWeightsPre).length === 0 || !effectiveProbs) {
    votes.push(waitingVote("auto-specialist-weight-alignment", "Alinhamento com Pesos Reforçados", "Aprendizagem e validação", "Ainda sem pesos Brier individuais aprendidos."));
  } else {
    const reinforced = Object.entries(learningState.agentWeightsPre).filter(([, w]) => w >= 1.08).map(([id]) => id);
    const reinforcedVotes = votes.filter((v) => reinforced.includes(v.id) && v.status === "executed" && v.vote !== "neutro");
    const counts = { "1": 0, X: 0, "2": 0 };
    for (const v of reinforcedVotes) if (v.vote === "1" || v.vote === "X" || v.vote === "2") counts[v.vote]++;
    const best = (["1", "X", "2"] as const).map((k) => ({ k, n: counts[k] })).sort((a, b) => b.n - a.n)[0];
    const ok = reinforcedVotes.length >= 2 && best.n >= Math.ceil(reinforcedVotes.length * 0.67);
    votes.push(executedVote("auto-specialist-weight-alignment", "Alinhamento com Pesos Reforçados", "Aprendizagem e validação", ok ? best.k : "neutro", ok ? 0.68 : 0.5, `${reinforcedVotes.length} agentes reforçados votaram (${best.n} em ${best.k}).`));
  }

  // #80 auto-anti-trap-meta-supervisor
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-anti-trap-meta-supervisor", "Meta-Supervisor Anti-Armadilha", "Aprendizagem e validação", "Sem probabilidade pré-jogo para meta-auditoria."));
  } else {
    const decisiveSoFar = votes.filter((v) => v.status === "executed" && v.vote !== "neutro");
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const aligned = decisiveSoFar.filter((v) => v.vote === topC).length;
    const ratio = decisiveSoFar.length > 0 ? aligned / decisiveSoFar.length : 0;
    const trapFree = !marketGapWarning && reliability.total >= 58 && ratio >= 0.68 && !(topC === "X" && !drawPlausiblePre);
    votes.push(executedVote("auto-anti-trap-meta-supervisor", "Meta-Supervisor Anti-Armadilha", "Aprendizagem e validação", trapFree ? topC : "neutro", trapFree ? clamp(0.58 + ratio * 0.25, 0.58, 0.88) : 0.42, `Meta-quórum ${aligned}/${decisiveSoFar.length} (${(ratio * 100).toFixed(0)}%) · fiabilidade ${reliability.total}/100.`));
  }

  // ── Expansão +10 Especialistas Multi-Mercado & Estatísticas (Total Pré = 90) ──

  // #81 auto-corners-setpiece-pace
  if (
    !propsForecast?.corners?.available ||
    propsForecast.corners.expectedHome === null ||
    propsForecast.corners.expectedAway === null ||
    propsForecast.corners.expectedTotal === null
  ) {
    votes.push(waitingVote("auto-corners-setpiece-pace", "Cantos & Pressão de Flanco", "Modelo de golos", "Sem base histórica/xG suficiente para cantos."));
  } else {
    const c = propsForecast.corners;
    const hExp = c.expectedHome!;
    const aExp = c.expectedAway!;
    const tExp = c.expectedTotal!;
    const diff = hExp - aExp;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 1.6 ? "1" : diff <= -1.6 ? "2" : "neutro";
    votes.push(executedVote("auto-corners-setpiece-pace", "Cantos & Pressão de Flanco", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.abs(diff) * 0.05, 0.54, 0.8), `Cantos esp. ${tExp.toFixed(1)} (${hExp.toFixed(1)}–${aExp.toFixed(1)}).`));
  }

  // #82 auto-sot-finishing-volume
  if (
    !propsForecast?.shotsOnTarget?.available ||
    propsForecast.shotsOnTarget.expectedHome === null ||
    propsForecast.shotsOnTarget.expectedAway === null ||
    propsForecast.shotsOnTarget.expectedTotal === null
  ) {
    votes.push(waitingVote("auto-sot-finishing-volume", "Volume & Enquadramento de Remates", "Modelo de golos", "Sem projeção de remates enquadrados disponível."));
  } else {
    const sot = propsForecast.shotsOnTarget;
    const hExp = sot.expectedHome!;
    const aExp = sot.expectedAway!;
    const tExp = sot.expectedTotal!;
    const diff = hExp - aExp;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 1.2 ? "1" : diff <= -1.2 ? "2" : "neutro";
    votes.push(executedVote("auto-sot-finishing-volume", "Volume & Enquadramento de Remates", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.abs(diff) * 0.06, 0.54, 0.82), `Remates enq. esp. ${tExp.toFixed(1)} (${hExp.toFixed(1)}–${aExp.toFixed(1)}).`));
  }

  // #83 auto-corner-differential-pressure
  const cornerSampleGames = propsForecast?.corners
    ? Math.min(propsForecast.corners.sampleMatches.home, propsForecast.corners.sampleMatches.away)
    : 0;
  if (
    !propsForecast?.corners?.available ||
    propsForecast.corners.expectedHome === null ||
    propsForecast.corners.expectedAway === null ||
    propsForecast.corners.expectedTotal === null ||
    cornerSampleGames < 3
  ) {
    votes.push(waitingVote("auto-corner-differential-pressure", "Assimetria de Cantos Pró/Contra", "Forma e contexto", "Requer ≥ 3 jogos por equipa com registo real de cantos."));
  } else {
    const c = propsForecast.corners;
    const diff = c.expectedHome! - c.expectedAway!;
    const tExp = c.expectedTotal!;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 1.4 && tExp >= 8.2 ? "1" : diff <= -1.4 && tExp >= 8.2 ? "2" : "neutro";
    votes.push(executedVote("auto-corner-differential-pressure", "Assimetria de Cantos Pró/Contra", "Forma e contexto", vote, vote === "neutro" ? 0.49 : 0.61, `Pressão de cantos (${c.sampleMatches.home}+${c.sampleMatches.away}j reais): dif. ${diff >= 0 ? "+" : ""}${diff.toFixed(1)}.`));
  }

  // #84 auto-double-chance-draw-shield
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-double-chance-draw-shield", "Escudo de Dupla Hipótese 1X/X2", "Mercados e preços", "Sem probabilidades 1X2 para blindagem."));
  } else {
    const p1X = effectiveProbs.home + effectiveProbs.draw;
    const pX2 = effectiveProbs.away + effectiveProbs.draw;
    const vote: "1" | "X" | "2" | "neutro" =
      effectiveProbs.home >= 0.65 && p1X >= 0.84
        ? "1"
        : effectiveProbs.away >= 0.65 && pX2 >= 0.84
          ? "2"
          : "neutro";
    const bestSide = p1X >= pX2 ? `1X (${pct(p1X)})` : `X2 (${pct(pX2)})`;
    votes.push(executedVote("auto-double-chance-draw-shield", "Escudo de Dupla Hipótese 1X/X2", "Mercados e preços", vote, vote === "neutro" ? 0.5 : clamp(Math.max(p1X, pX2) * 0.85, 0.58, 0.84), `Proteção dupla hipótese líder: ${bestSide}.`));
  }

  // #85 auto-handicap-spread-value
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-handicap-spread-value", "Leitura de Spread & Handicap Asiático", "Mercados e preços", "Sem xG pré-jogo para estimar spread asiático."));
  } else {
    const xgDiff = match.homeXg - match.awayXg;
    const dnbHome = effectiveProbs.home / Math.max(0.01, effectiveProbs.home + effectiveProbs.away);
    const dnbAway = 1 - dnbHome;
    const vote: "1" | "X" | "2" | "neutro" =
      xgDiff >= 0.72 && effectiveProbs.home >= 0.56
        ? "1"
        : xgDiff <= -0.72 && effectiveProbs.away >= 0.56
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-handicap-spread-value", "Leitura de Spread & Handicap Asiático", "Mercados e preços", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.abs(xgDiff) * 0.14, 0.55, 0.84), `DNB Casa ${pct(dnbHome)} / Fora ${pct(dnbAway)} · dif. xG ${xgDiff >= 0 ? "+" : ""}${xgDiff.toFixed(2)}.`));
  }

  // #86 auto-cards-discipline-tension
  if (
    !propsForecast?.cards?.available ||
    propsForecast.cards.expectedHome === null ||
    propsForecast.cards.expectedAway === null ||
    propsForecast.cards.expectedTotal === null
  ) {
    votes.push(waitingVote("auto-cards-discipline-tension", "Índice de Disciplina & Cartões", "Tática e alinhamentos", "Sem projeção disciplinar disponível."));
  } else {
    const cd = propsForecast.cards;
    const hExp = cd.expectedHome!;
    const aExp = cd.expectedAway!;
    const tExp = cd.expectedTotal!;
    const highTension = tExp >= 4.9;
    const topC = effectiveProbs ? pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away) : "neutro";
    const vote: "1" | "X" | "2" | "neutro" = highTension || topC === "neutro" ? "neutro" : topC === "X" && !drawPlausiblePre ? "neutro" : topC;
    votes.push(executedVote("auto-cards-discipline-tension", "Índice de Disciplina & Cartões", "Tática e alinhamentos", vote, highTension ? 0.44 : 0.56, `Cartões esp. ${tExp.toFixed(1)} (${hExp.toFixed(1)}–${aExp.toFixed(1)})${highTension ? " · tensão alta" : ""}.`));
  }

  // #87 auto-card-referee-derby-multiplier
  const cardSampleGames = propsForecast?.cards
    ? Math.min(propsForecast.cards.sampleMatches.home, propsForecast.cards.sampleMatches.away)
    : 0;
  if (
    !propsForecast?.cards?.available ||
    propsForecast.cards.expectedTotal === null ||
    (!evoDiagnostics.derby.isDerby && cardSampleGames < 3)
  ) {
    votes.push(waitingVote("auto-card-referee-derby-multiplier", "Multiplicador de Tensão & Dérbi em Cartões", "Tática e alinhamentos", "Requer contexto de dérbi ou ≥ 3 jogos com cartões."));
  } else {
    const tExp = propsForecast.cards.expectedTotal!;
    const chaosCards = evoDiagnostics.derby.isDerby && tExp >= 4.7;
    const vote: "1" | "X" | "2" | "neutro" = chaosCards && drawPlausiblePre ? "X" : "neutro";
    votes.push(executedVote("auto-card-referee-derby-multiplier", "Multiplicador de Tensão & Dérbi em Cartões", "Tática e alinhamentos", vote, chaosCards ? 0.56 : 0.5, `${evoDiagnostics.derby.isDerby ? "Dérbi · " : ""}tensão disciplinar ${tExp.toFixed(1)} amarelos.`));
  }

  // #88 auto-goalscorer-xg-concentration
  const scorerPlayers = propsForecast?.goalscorers?.players ?? [];
  if (!propsForecast?.goalscorers?.available || scorerPlayers.length === 0) {
    votes.push(waitingVote("auto-goalscorer-xg-concentration", "Concentração de xG nos Marcadores", "Jogadores e disponibilidade", "Sem líderes/marcadores publicados no jogo."));
  } else {
    const homeSum = scorerPlayers.filter((p) => p.playerInfo?.side === "home").slice(0, 2).reduce((s, p) => s + p.probability, 0);
    const awaySum = scorerPlayers.filter((p) => p.playerInfo?.side === "away").slice(0, 2).reduce((s, p) => s + p.probability, 0);
    const gap = homeSum - awaySum;
    const vote: "1" | "X" | "2" | "neutro" = gap >= 0.16 ? "1" : gap <= -0.16 ? "2" : "neutro";
    const topName = scorerPlayers[0] ? `${scorerPlayers[0].selection} (${pct(scorerPlayers[0].probability)})` : "—";
    votes.push(executedVote("auto-goalscorer-xg-concentration", "Concentração de xG nos Marcadores", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.55 + Math.abs(gap) * 0.4, 0.55, 0.8), `Principal marcador: ${topName} · dif. top-2 ${gap >= 0 ? "+" : ""}${(gap * 100).toFixed(0)} p.p.`));
  }

  // #89 auto-agent-stats-family-router
  if (!forecastAvailable || !effectiveProbs || !learningState || learningState.preSettledCount < 5 || Object.keys(learningState.agentStats).length === 0) {
    votes.push(waitingVote("auto-agent-stats-family-router", "Roteador por Estatística Empírica das Famílias", "Aprendizagem e validação", "Requer ≥ 5 jogos pré-jogo liquidados com estatísticas por agente."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const alignedStats = votes
      .filter((v) => v.status === "executed" && v.vote === topC)
      .map((v) => learningState.agentStats[`pre:${v.id}`])
      .filter((st): st is NonNullable<typeof st> => Boolean(st && st.resolved >= 3));
    if (alignedStats.length === 0) {
      votes.push(executedVote("auto-agent-stats-family-router", "Roteador por Estatística Empírica das Famílias", "Aprendizagem e validação", "neutro", 0.5, "Sem amostra mínima (≥3j) nos agentes alinhados neste jogo."));
    } else {
      const avgHit = alignedStats.reduce((s, st) => s + st.hitRate, 0) / alignedStats.length;
      const avgBrier = alignedStats.reduce((s, st) => s + st.brier, 0) / alignedStats.length;
      const veto = avgHit < 0.45 || avgBrier > 0.27;
      const strong = !veto && alignedStats.length >= 3 && avgHit >= 0.58 && avgBrier <= 0.225;
      votes.push(executedVote("auto-agent-stats-family-router", "Roteador por Estatística Empírica das Famílias", "Aprendizagem e validação", veto ? "neutro" : strong && !(topC === "X" && !drawPlausiblePre) ? topC : "neutro", veto ? 0.41 : strong ? clamp(0.56 + (avgHit - 0.5) * 0.6, 0.56, 0.86) : 0.5, `${alignedStats.length} agentes em ${topC}: acerto médio ${(avgHit * 100).toFixed(0)}%, Brier ${avgBrier.toFixed(3)}.`));
    }
  }

  // #90 auto-specialist-brier-selector
  if (!forecastAvailable || !effectiveProbs || !learningState || Object.keys(learningState.marketSpecialistStats).length === 0) {
    votes.push(waitingVote("auto-specialist-brier-selector", "Seletor Calibrado de Especialistas Multi-Mercado", "Aprendizagem e validação", "Sem histórico liquidado de especialistas multi-mercado."));
  } else {
    const allSpecs = Object.values(learningState.marketSpecialistStats).filter((s) => s.phase === "pre");
    const leagueSpecs = allSpecs.filter((s) => s.league === match.league);
    const pool = leagueSpecs.length > 0 ? leagueSpecs : allSpecs;
    const validated = pool.filter((s) => s.status === "validada").length;
    const degraded = pool.filter((s) => s.status === "degradada").length;
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const ok = pool.length > 0 && degraded <= validated && !(topC === "X" && !drawPlausiblePre);
    votes.push(executedVote("auto-specialist-brier-selector", "Seletor Calibrado de Especialistas Multi-Mercado", "Aprendizagem e validação", ok && validated >= 1 ? topC : "neutro", degraded > validated ? 0.43 : validated >= 1 ? 0.65 : 0.51, `Especialistas ${leagueSpecs.length > 0 ? match.league : "globais"}: ${validated} validados / ${degraded} degradados.`));
  }

  // ── Expansão +10 Especialistas Dedicados Multi-Mercado (Total Pré-Jogo = 100) ──

  // #91 auto-asian-ah-quarter-split
  const ahHome05 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Casa -0.5");
  const ahAway05 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Fora -0.5");
  const ahHome10 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Casa -1.0");
  const ahAway10 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Fora -1.0");
  const ahDnbHome = evoDiagnostics.asianHandicaps.find((a) => a.line === "Casa 0.0 (DNB)");
  const ahDnbAway = evoDiagnostics.asianHandicaps.find((a) => a.line === "Fora 0.0 (DNB)");
  if (!forecastAvailable || !ahHome05 || !ahAway05 || !ahHome10 || !ahAway10 || !ahDnbHome || !ahDnbAway) {
    votes.push(waitingVote("auto-asian-ah-quarter-split", "Decomposição Asiática Quarto (-0.25/-0.75)", "Mercados e preços", "Sem matriz completa de handicap asiático para decompor quartos."));
  } else {
    const hQ25 = (ahDnbHome.effectiveProb + ahHome05.effectiveProb) / 2;
    const aQ25 = (ahDnbAway.effectiveProb + ahAway05.effectiveProb) / 2;
    const hQ75 = (ahHome05.effectiveProb + ahHome10.effectiveProb) / 2;
    const aQ75 = (ahAway05.effectiveProb + ahAway10.effectiveProb) / 2;
    const vote: "1" | "X" | "2" | "neutro" =
      hQ75 >= 0.56 ? "1" : aQ75 >= 0.56 ? "2" : hQ25 >= 0.68 && ahDnbHome.effectiveProb >= 0.66 ? "1" : aQ25 >= 0.68 && ahDnbAway.effectiveProb >= 0.66 ? "2" : "neutro";
    votes.push(executedVote("auto-asian-ah-quarter-split", "Decomposição Asiática Quarto (-0.25/-0.75)", "Mercados e preços", vote, vote === "neutro" ? 0.5 : clamp(Math.max(hQ25, aQ25, hQ75, aQ75), 0.54, 0.86), `AH -0.25: Casa ${pct(hQ25)} / Fora ${pct(aQ25)} · AH -0.75: Casa ${pct(hQ75)} / Fora ${pct(aQ75)}.`));
  }

  // #92 auto-european-handicap-ceiling
  const ehHMinus1 = match.markets?.find((m) => m.name === "Casa -1")?.probability ?? null;
  const ehAMinus1 = match.markets?.find((m) => m.name === "Fora -1")?.probability ?? null;
  if (!forecastAvailable || ehHMinus1 === null || ehAMinus1 === null) {
    votes.push(waitingVote("auto-european-handicap-ceiling", "Teto de Handicap Europeu (-1/+1)", "Modelo de golos", "Sem probabilidades de handicap europeu na matriz."));
  } else {
    const vote: "1" | "X" | "2" | "neutro" =
      ehHMinus1 >= 0.36 && ehHMinus1 - ehAMinus1 >= 0.18 ? "1" : ehAMinus1 >= 0.36 && ehAMinus1 - ehHMinus1 >= 0.18 ? "2" : "neutro";
    votes.push(executedVote("auto-european-handicap-ceiling", "Teto de Handicap Europeu (-1/+1)", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.max(ehHMinus1, ehAMinus1) * 0.45, 0.55, 0.83), `HE Casa -1 ${pct(ehHMinus1)} vs HE Fora -1 ${pct(ehAMinus1)}.`));
  }

  // #93 auto-team-total-over15-edge
  const homeO15 = match.markets?.find((m) => m.name === "Casa over 1,5")?.probability ?? null;
  const awayO15 = match.markets?.find((m) => m.name === "Fora over 1,5")?.probability ?? null;
  if (!forecastAvailable || homeO15 === null || awayO15 === null) {
    votes.push(waitingVote("auto-team-total-over15-edge", "Produção Ofensiva Individual (+1,5 Golos)", "Modelo de golos", "Sem linhas individuais +1,5 golos disponíveis."));
  } else {
    const gap = homeO15 - awayO15;
    const vote: "1" | "X" | "2" | "neutro" =
      homeO15 >= 0.54 && gap >= 0.18 ? "1" : awayO15 >= 0.54 && gap <= -0.18 ? "2" : "neutro";
    votes.push(executedVote("auto-team-total-over15-edge", "Produção Ofensiva Individual (+1,5 Golos)", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.max(homeO15, awayO15) * 0.35, 0.54, 0.84), `Casa +1,5g ${pct(homeO15)} vs Fora +1,5g ${pct(awayO15)}.`));
  }

  // #94 auto-win-to-nil-specialist
  const hWtn = match.markets?.find((m) => m.name === "Casa vence sem sofrer")?.probability ?? null;
  const aWtn = match.markets?.find((m) => m.name === "Fora vence sem sofrer")?.probability ?? null;
  if (!forecastAvailable || hWtn === null || aWtn === null) {
    votes.push(waitingVote("auto-win-to-nil-specialist", "Especialista Vitória Sem Sofrer (Win to Nil)", "Modelo de golos", "Sem probabilidades de vitória a zero na matriz."));
  } else {
    const vote: "1" | "X" | "2" | "neutro" =
      hWtn >= 0.33 && hWtn - aWtn >= 0.15 ? "1" : aWtn >= 0.33 && aWtn - hWtn >= 0.15 ? "2" : "neutro";
    votes.push(executedVote("auto-win-to-nil-specialist", "Especialista Vitória Sem Sofrer (Win to Nil)", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.max(hWtn, aWtn) * 0.5, 0.54, 0.82), `Vitória sem sofrer: Casa ${pct(hWtn)} vs Fora ${pct(aWtn)}.`));
  }

  // #95 auto-btts-symmetry-profile
  const bttsYes = match.markets?.find((m) => m.name === "BTTS — Sim")?.probability ?? null;
  if (!forecastAvailable || bttsYes === null || homeOver05 === null || awayOver05 === null || !effectiveProbs) {
    votes.push(waitingVote("auto-btts-symmetry-profile", "Perfil de Simetria Ambas Marcam (BTTS)", "Modelo de golos", "Sem perfil completo BTTS + golos individuais."));
  } else {
    const highExchange = bttsYes >= 0.58 && homeOver05 >= 0.72 && awayOver05 >= 0.72;
    const lockedLow = bttsYes <= 0.38 && Math.abs(match.homeXg - match.awayXg) >= 0.65;
    const vote: "1" | "X" | "2" | "neutro" =
      lockedLow
        ? effectiveProbs.home > effectiveProbs.away ? "1" : "2"
        : highExchange && drawPlausiblePre && Math.abs(effectiveProbs.home - effectiveProbs.away) <= 0.08
          ? "X"
          : "neutro";
    votes.push(executedVote("auto-btts-symmetry-profile", "Perfil de Simetria Ambas Marcam (BTTS)", "Modelo de golos", vote, vote === "neutro" ? 0.5 : 0.61, `BTTS Sim ${pct(bttsYes)} · Casa>0,5 ${pct(homeOver05)} · Fora>0,5 ${pct(awayOver05)}.`));
  }

  // #96 auto-espn-total-line-ev
  const over15 = match.markets?.find((m) => m.name === "Over 1,5")?.probability ?? null;
  const over35 = match.markets?.find((m) => m.name === "Over 3,5")?.probability ?? null;
  if (!forecastAvailable || !lm || lm.overUnderLine === null || !lm.overOdds || !lm.underOdds || over25Prob === null) {
    votes.push(waitingVote("auto-espn-total-line-ev", "Edge na Linha Over/Under Oficial ESPN", "Mercados e preços", "Aguardar linha Over/Under publicada com odds e matriz de golos."));
  } else {
    const line = lm.overUnderLine;
    const modelOverP =
      line <= 2.0 && over15 !== null
        ? over15
        : line >= 3.25 && over35 !== null
          ? over35
          : over25Prob;
    const fairOverSum = 1 / lm.overOdds + 1 / lm.underOdds;
    const fairOver = fairOverSum > 0 ? (1 / lm.overOdds) / fairOverSum : 0.5;
    const gapOver = modelOverP - fairOver;
    const favSide = effectiveProbs ? (effectiveProbs.home > effectiveProbs.away + 0.14 ? "1" : effectiveProbs.away > effectiveProbs.home + 0.14 ? "2" : "neutro") : "neutro";
    const vote: "1" | "X" | "2" | "neutro" =
      gapOver >= 0.045 && favSide !== "neutro" ? favSide : gapOver <= -0.05 && drawPlausiblePre ? "X" : "neutro";
    votes.push(executedVote("auto-espn-total-line-ev", "Edge na Linha Over/Under Oficial ESPN", "Mercados e preços", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.abs(gapOver) * 1.4, 0.54, 0.79), `Linha O/U ${line}: Modelo ${pct(modelOverP)} vs Justo ${pct(fairOver)}.`));
  }

  // #97 auto-corners-line-over-under
  if (!propsForecast?.corners?.available || propsForecast.corners.expectedTotal === null) {
    votes.push(waitingVote("auto-corners-line-over-under", "Auditor de Linha Over/Under de Cantos", "Forma e contexto", "Sem histórico real de cantos ESPN para projetar total."));
  } else {
    const c = propsForecast.corners;
    const cornersExp = c.expectedTotal!;
    const topC = c.lines[0];
    const diff = (c.expectedHome ?? 0) - (c.expectedAway ?? 0);
    const vote: "1" | "X" | "2" | "neutro" = diff >= 1.8 ? "1" : diff <= -1.8 ? "2" : "neutro";
    votes.push(executedVote("auto-corners-line-over-under", "Auditor de Linha Over/Under de Cantos", "Forma e contexto", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.abs(diff) * 0.05, 0.54, 0.78), `Cantos esp. ${cornersExp.toFixed(1)} (${c.expectedHome?.toFixed(1) ?? "?"}–${c.expectedAway?.toFixed(1) ?? "?"})${topC ? ` · ${topC.selection} ${pct(topC.probability)}` : ""}.`));
  }

  // #98 auto-sot-efficiency-edge
  if (!propsForecast?.shotsOnTarget?.available || propsForecast.shotsOnTarget.expectedHome === null || propsForecast.shotsOnTarget.expectedAway === null) {
    votes.push(waitingVote("auto-sot-efficiency-edge", "Eficiência de Remates Enquadrados Pré-Jogo", "Tática e alinhamentos", "Sem histórico real de remates enquadrados ESPN."));
  } else {
    const s = propsForecast.shotsOnTarget;
    const diff = s.expectedHome! - s.expectedAway!;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 1.4 ? "1" : diff <= -1.4 ? "2" : "neutro";
    votes.push(executedVote("auto-sot-efficiency-edge", "Eficiência de Remates Enquadrados Pré-Jogo", "Tática e alinhamentos", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.abs(diff) * 0.06, 0.54, 0.8), `Remates enq. esp.: ${s.expectedHome!.toFixed(1)} vs ${s.expectedAway!.toFixed(1)} (${s.expectedTotal?.toFixed(1) ?? "—"} total).`));
  }

  // #99 auto-cards-foul-aggression-pre
  if (!propsForecast?.cards?.available || propsForecast.cards.expectedHome === null || propsForecast.cards.expectedAway === null || propsForecast.cards.expectedTotal === null) {
    votes.push(waitingVote("auto-cards-foul-aggression-pre", "Exposição a Cartões por Pressão & Atrito", "Tática e alinhamentos", "Sem histórico disciplinar de cartões ESPN."));
  } else {
    const cd = propsForecast.cards;
    const cardsExp = cd.expectedTotal!;
    const topC = cd.lines[0];
    const diff = cd.expectedAway! - cd.expectedHome!;
    const vote: "1" | "X" | "2" | "neutro" = cardsExp >= 5.2 && drawPlausiblePre ? "X" : diff >= 0.9 ? "1" : diff <= -0.9 ? "2" : "neutro";
    votes.push(executedVote("auto-cards-foul-aggression-pre", "Exposição a Cartões por Pressão & Atrito", "Tática e alinhamentos", vote, vote === "neutro" ? 0.49 : 0.58, `Cartões esp. ${cardsExp.toFixed(1)}${topC ? ` · ${topC.selection} ${pct(topC.probability)}` : ""}.`));
  }

  // #100 auto-scorer-anytime-value
  if (!propsForecast?.goalscorers?.available || propsForecast.goalscorers.players.length === 0) {
    votes.push(waitingVote("auto-scorer-anytime-value", "Perfil de Valor em Marcador a Qualquer Momento", "Jogadores e disponibilidade", "Sem onze/marcadores ESPN para estimar probabilidade individual."));
  } else {
    const topPlayers = propsForecast.goalscorers.players;
    const lead = topPlayers[0];
    const sideVote = lead?.playerInfo?.side === "home" ? "1" : lead?.playerInfo?.side === "away" ? "2" : "neutro";
    const vote: "1" | "X" | "2" | "neutro" = lead && lead.probability >= 0.36 ? sideVote : "neutro";
    votes.push(executedVote("auto-scorer-anytime-value", "Perfil de Valor em Marcador a Qualquer Momento", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.52 + lead.probability * 0.45, 0.54, 0.8), `${topPlayers.slice(0, 2).map((p) => `${p.selection} (${pct(p.probability)})`).join(" · ")}.`));
  }

  return votes;
}
