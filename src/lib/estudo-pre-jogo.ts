/** Estudo de todos os mercados de um jogo antes do apito: junta golos, cantos, cartões e remates e escolhe as melhores hipóteses. */
import { quarterKelly, teamSample } from "./kelly.ts";
import { withLearnedWeights } from "./learned.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";
import { calculateMarketProbabilities, impliedTotalGoals, scoreMatrix, type MatchView } from "./football.ts";
import { runEvolutionAgentsForMatch } from "./evolution-agents.ts";
import { type AgentLearningState } from "./agent-learning.ts";
import { type MatchPropsForecast } from "./props-markets.ts";
import { type AgentConsensusVote, type MatchAgentContext, type CalibrationSnapshot, type PreMatchMarketCategory, type PreMatchMarketOpportunity, type PreMatchMultiMarketStudy } from "./agent-types.ts";

export const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

type StudyInput = {
  forecastAvailable: boolean;
  probabilities: MatchView["modelRaw"] | null;
  blockingFlags: string[];
  match: MatchView;
  propAdjH: number;
  propAdjA: number;
  propWMult: number;
  context: MatchAgentContext | null | undefined;
  allVotes: AgentConsensusVote[];
  resolvedLearning: AgentLearningState | null;
  resolvedAgentWeights: ReturnType<typeof withLearnedWeights>;
  calibration: CalibrationSnapshot | null | undefined;
  modelEdgeValidated: boolean;
  marketGapWarning: boolean;
  hasHistoricalStrength: boolean;
  meetsThreshold75: boolean;
  topOutcomeConsensus: "1" | "X" | "2" | null;
  reliabilityTotal: number;
  shortTeamSample: boolean;
  operationalProbabilities: MatchView["modelRaw"] | null;
  fair: MatchView["modelRaw"] | null;
  evoResult: ReturnType<typeof runEvolutionAgentsForMatch>;
  restAwayUnder72: boolean;
  restHomeUnder72: boolean;
  lineupAdverseAgainst: boolean;
  best: { key: "home" | "draw" | "away" } | undefined;
  propsForecast: MatchPropsForecast | null;
  activeRisks: string[];
};

export function evaluatePreMatchStudy({ forecastAvailable, probabilities, blockingFlags, match, propAdjH, propAdjA, propWMult, context, allVotes, resolvedLearning, resolvedAgentWeights, calibration, modelEdgeValidated, marketGapWarning, hasHistoricalStrength, meetsThreshold75, topOutcomeConsensus, reliabilityTotal, shortTeamSample, operationalProbabilities, fair, evoResult, restAwayUnder72, restHomeUnder72, lineupAdverseAgainst, best, propsForecast, activeRisks }: StudyInput): PreMatchMultiMarketStudy | null {
  if (!forecastAvailable || !probabilities) return null;
  if (blockingFlags.length > 0) {
    return {
      status: "bloqueado",
      blockedReason: blockingFlags[0],
      adjustedXg: {
        home: Number(match.homeXg.toFixed(2)),
        away: Number(match.awayXg.toFixed(2)),
        total: Number((match.homeXg + match.awayXg).toFixed(2)),
      },
      tacticalProfile: "Bloqueado por qualidade de dados insuficiente",
      bestPick: null,
      topOpportunities: [],
      studySummary: `Estudo pré-jogo bloqueado: ${blockingFlags[0]}`,
      keyDrivers: blockingFlags,
      ouEvaluation: null,
    };
  }

  const adjH = propAdjH;
  const adjA = propAdjA;
  const wMult = propWMult;
  const adjTotal = adjH + adjA;
  const adjMatrix = scoreMatrix(adjH, adjA, -0.1, 10);
  const adjMarkets = calculateMarketProbabilities(adjMatrix);
  const adjMap = new Map(adjMarkets.map((m) => [m.name, m.probability]));

  const matrixOuLine = (line: number): { over: number; under: number } => {
    const frac = Number((line - Math.floor(line)).toFixed(2));
    const evalWhole = (k: number) => {
      let pOver = 0;
      let pUnder = 0;
      for (let h = 0; h < adjMatrix.length; h++) {
        for (let a = 0; a < adjMatrix[h].length; a++) {
          const p = adjMatrix[h][a];
          if (h + a > k) pOver += p;
          else if (h + a < k) pUnder += p;
        }
      }
      const nonPush = pOver + pUnder;
      return nonPush > 0.05 ? { over: pOver / nonPush, under: pUnder / nonPush } : { over: 0.5, under: 0.5 };
    };
    const evalHalf = (halfFloor: number) => {
      let pOver = 0;
      for (let h = 0; h < adjMatrix.length; h++) {
        for (let a = 0; a < adjMatrix[h].length; a++) {
          if (h + a > halfFloor) pOver += adjMatrix[h][a];
        }
      }
      return { over: pOver, under: 1 - pOver };
    };
    if (Math.abs(frac - 0.5) < 0.05) return evalHalf(Math.floor(line));
    if (frac < 0.05) return evalWhole(Math.round(line));
    if (Math.abs(frac - 0.25) < 0.05) {
      const w = evalWhole(Math.floor(line));
      const h = evalHalf(Math.floor(line));
      return { over: (w.over + h.over) * 0.5, under: (w.under + h.under) * 0.5 };
    }
    // .75 quarter line
    const h = evalHalf(Math.floor(line));
    const w = evalWhole(Math.ceil(line));
    return { over: (h.over + w.over) * 0.5, under: (h.under + w.under) * 0.5 };
  };

  const lm = context?.lineMovement;
  let ouEvaluation: PreMatchMultiMarketStudy["ouEvaluation"] = null;
  if (lm && lm.overUnderLine !== null && lm.overOdds && lm.underOdds && lm.overOdds > 1 && lm.underOdds > 1) {
    const probsOu = matrixOuLine(lm.overUnderLine);
    const ouInv = 1 / lm.overOdds + 1 / lm.underOdds;
    if (ouInv >= 0.98 && ouInv <= 1.2) {
      ouEvaluation = {
        line: lm.overUnderLine,
        overProb: Number(probsOu.over.toFixed(4)),
        underProb: Number(probsOu.under.toFixed(4)),
        overOdds: lm.overOdds,
        underOdds: lm.underOdds,
        overEv: Number((probsOu.over * lm.overOdds - 1).toFixed(4)),
        underEv: Number((probsOu.under * lm.underOdds - 1).toFixed(4)),
      };
    }
  }

  type PreCand = PreMatchMarketOpportunity & { eqKey: string; conflictKey: string };
  const candidates: PreCand[] = [];
  const steamAgainstSide = (side: "home" | "draw" | "away") => {
    if (!lm) return false;
    const open = side === "home" ? lm.openHomeOdds : side === "draw" ? lm.openDrawOdds : lm.openAwayOdds;
    const close = side === "home" ? lm.closeHomeOdds : side === "draw" ? lm.closeDrawOdds : lm.closeAwayOdds;
    if (!open || !close || open <= 1 || close <= 1) return false;
    return (open - close) / open <= -0.05;
  };
  const steamSupportSide = (side: "home" | "draw" | "away") => {
    if (!lm) return false;
    const open = side === "home" ? lm.openHomeOdds : side === "draw" ? lm.openDrawOdds : lm.openAwayOdds;
    const close = side === "home" ? lm.closeHomeOdds : side === "draw" ? lm.closeDrawOdds : lm.closeAwayOdds;
    if (!open || !close || open <= 1 || close <= 1) return false;
    return (open - close) / open >= 0.04;
  };

  const computePreAgentStatsBacking = (
    category: PreMatchMarketCategory,
    eqKey: string,
    marketName: string,
  ): { delta: number; alignedCount: number; avgHitRate: number | null; tag: string | null } => {
    const executed = allVotes.filter((v) => v.status === "executed");
    const wantHome = eqKey.includes("home") || eqKey.includes("dnb-home") || eqKey.includes("ah-home") || /^Casa\b/i.test(marketName);
    const wantAway = eqKey.includes("away") || eqKey.includes("dnb-away") || eqKey.includes("ah-away") || /^Fora\b/i.test(marketName);
    const specialistIdsByCat: Record<PreMatchMarketCategory, Set<string>> = {
      "Resultado": new Set(["auto-multi-model-quorum", "auto-consensus-convergence-audit", "auto-agent-stats-family-router", "auto-espn-total-line-ev"]),
      "Dupla hipótese": new Set(["auto-double-chance-draw-shield", "auto-double-chance-safety", "auto-loss-resistance-index"]),
      "Handicap asiático": new Set(["handicap-dnb-specialist", "auto-handicap-spread-value", "auto-asian-ah-quarter-split", "auto-spread-implied-dominance", "auto-skellam-win-margin"]),
      "Handicap europeu": new Set(["handicap-dnb-specialist", "auto-handicap-spread-value", "auto-european-handicap-ceiling", "auto-blowout-margin"]),
      "Total de golos": new Set(["goals-totals-master", "auto-multi-market-goals-bias", "auto-ou-implied-tempo", "auto-espn-total-line-ev", "auto-scoring-floor", "auto-dixon-coles-lowscore"]),
      "Ambas marcam": new Set(["btts-clean-sheet", "auto-btts-symmetry-profile", "auto-both-score-chaos-guard", "auto-home-clean-sheet-shield"]),
      "Golos por equipa": new Set(["goals-totals-master", "auto-team-total-over15-edge", "auto-scoring-floor", "auto-attack-defense-mismatch"]),
      "Baliza inviolada": new Set(["btts-clean-sheet", "auto-win-to-nil-specialist", "auto-home-clean-sheet-shield", "auto-clean-sheet-l5-trend"]),
      "Cantos": new Set(["auto-corners-setpiece-pace", "auto-corner-differential-pressure", "auto-corners-line-over-under"]),
      "Remates enquadrados": new Set(["auto-sot-finishing-volume", "auto-sot-efficiency-edge", "xg-diff", "auto-attack-defense-mismatch"]),
      "Cartões": new Set(["auto-cards-discipline-tension", "auto-card-referee-derby-multiplier", "auto-cards-foul-aggression-pre"]),
      "Jogador a marcar": new Set(["auto-goalscorer-xg-concentration", "auto-scorer-anytime-value", "auto-lineup-xg-recalc-delta", "auto-finishing-regression-guard", "availability"]),
    };
    const catSpecSet = specialistIdsByCat[category] ?? new Set<string>();
    const aligned = executed.filter((v) => {
      if (catSpecSet.has(v.id)) {
        if (wantHome) return v.vote === "1" || v.vote === "neutro";
        if (wantAway) return v.vote === "2" || v.vote === "neutro";
        return true;
      }
      if (category === "Dupla hipótese") {
        if (marketName === "1X") return v.vote === "1" || v.vote === "X";
        if (marketName === "X2") return v.vote === "2" || v.vote === "X";
        if (marketName === "12") return v.vote === "1" || v.vote === "2";
      }
      if (wantHome) return v.vote === "1";
      if (wantAway) return v.vote === "2";
      return false;
    });
    if (!aligned.length) {
      return { delta: 0, alignedCount: 0, avgHitRate: null, tag: null };
    }
    const statEntries = aligned
      .map((v) => ({
        vote: v,
        stat: resolvedLearning?.agentStats?.[`pre:${v.id}`],
        weight: resolvedAgentWeights[v.id] ?? 1,
        famWeight: resolvedLearning?.familyWeightsPre?.[(v.family || "geral").toLowerCase()] ?? 1,
      }));
    const empirical = statEntries.filter((e) => e.stat && e.stat.resolved >= 3);
    let delta = 0;
    let avgHitRate: number | null = null;
    if (empirical.length > 0) {
      const wSum = empirical.reduce((s, e) => s + Math.min(1, (e.stat!.resolved) / 10), 0) || 1;
      const hitWeighted = empirical.reduce((s, e) => s + e.stat!.hitRate * Math.min(1, e.stat!.resolved / 10), 0) / wSum;
      const brierWeighted = empirical.reduce((s, e) => s + e.stat!.brier * Math.min(1, e.stat!.resolved / 10), 0) / wSum;
      avgHitRate = Number(hitWeighted.toFixed(4));
      const brierScoreDelta = (0.225 - brierWeighted) * 42;
      const hitScoreDelta = (hitWeighted - 0.52) * 28;
      delta = Math.max(-7, Math.min(7, Math.round(brierScoreDelta * 0.55 + hitScoreDelta * 0.45)));
    } else {
      const avgCombinedW = statEntries.reduce((s, e) => s + e.weight * 0.6 + e.famWeight * 0.4, 0) / statEntries.length;
      delta = Math.max(-3, Math.min(3, Math.round((avgCombinedW - 1) * 14)));
    }
    const tag =
      avgHitRate !== null
        ? `Agentes ${aligned.length} (${(avgHitRate * 100).toFixed(0)}% acerto empírico)`
        : aligned.length >= 4
          ? `${aligned.length} agentes alinhados`
          : null;
    return { delta, alignedCount: aligned.length, avgHitRate, tag };
  };

  const pushCand = (cfg: {
    id: string;
    market: string;
    selection: string;
    category: PreMatchMarketCategory;
    probability: number;
    bookOdds: number | null;
    marketImpliedProbability: number | null;
    eqKey: string;
    conflictKey: string;
    specificity?: number;
    evidenceBonus?: number;
    minProbability?: number;
    thesis: string;
    backingFactors: string[];
    cautionFlags?: string[];
  }) => {
    const lmBias = resolvedLearning?.leagueMarketBias?.[`${match.league}|${cfg.market}`];
    const calBiasMult =
      lmBias && (lmBias.status === "sobreconfiante" || lmBias.status === "subavaliado")
        ? lmBias.probMultiplier
        : 1;
    const matchingSpecialists = Object.values(
      resolvedLearning?.marketSpecialistStats ?? {}
    ).filter(
      (s) => s.phase === "pre" && s.league === match.league && s.market === cfg.market
    );
    if (matchingSpecialists.some((s) => s.status === "degradada")) {
      return;
    }
    const validatedSpecialists = matchingSpecialists.filter((s) => s.status === "validada");
    const avgSpecWeight = validatedSpecialists.length
      ? validatedSpecialists.reduce((sum, s) => sum + s.learnedWeight, 0) /
        validatedSpecialists.length
      : 1;
    const specDelta = validatedSpecialists.length
      ? Math.max(-6, Math.min(6, Math.round((avgSpecWeight - 1) * 45)))
      : 0;
    const agentStatsBacking = computePreAgentStatsBacking(cfg.category, cfg.eqKey, cfg.market);

    const prob = Math.max(0.01, Math.min(0.95, cfg.probability * calBiasMult));
    const minProb = cfg.minProbability ?? 0.44;
    if (!Number.isFinite(prob) || prob < minProb || prob > 0.89) return;
    const edge =
      cfg.marketImpliedProbability !== null ? prob - cfg.marketImpliedProbability : null;
    const expectedValue = cfg.bookOdds !== null ? prob * cfg.bookOdds - 1 : null;
    const degraded = Boolean(
      calibration?.degradedMarkets?.some(
        (d) =>
          d.trim() === cfg.market ||
          (d.includes(`(${cfg.market})`) && d.toLowerCase().includes(match.league.toLowerCase()))
      )
    );
    if (degraded) return;
    const kellyPct =
      modelEdgeValidated && !marketGapWarning && cfg.bookOdds && expectedValue !== null && expectedValue >= 0.02 && (edge ?? 0) >= 0.025
        ? Number((quarterKelly(prob, cfg.bookOdds, { matches: teamSample(match) }) * 100).toFixed(1))
        : 0;

    const convPts =
      prob <= 0.78
        ? 24 + ((prob - 0.44) / 0.34) * 18
        : Math.max(18, 42 - ((prob - 0.78) / 0.11) * 14);
    const evPts =
      expectedValue !== null && expectedValue > 0 && (edge ?? 0) >= 0.02
        ? Math.min(18, expectedValue * 110)
        : expectedValue !== null && expectedValue < -0.04
          ? -8
          : 0;
    const samplePts = hasHistoricalStrength
      ? match.historicalMatches >= 60
        ? 14
        : match.historicalMatches >= 30
          ? 11
          : 7
      : -6;
    const consensusSideAlign =
      (cfg.eqKey.includes("home") && meetsThreshold75 && topOutcomeConsensus === "1") ||
      (cfg.eqKey.includes("away") && meetsThreshold75 && topOutcomeConsensus === "2") ||
      (cfg.eqKey.includes("draw") && meetsThreshold75 && topOutcomeConsensus === "X")
        ? 8
        : 0;
    const trustPts = reliabilityTotal >= 72 ? 8 : reliabilityTotal >= 50 ? 4 : -4;
    const trapPenalty =
      (shortTeamSample ? 7 : 0) +
      (marketGapWarning ? 14 : 0) +
      (lmBias?.status === "sobreconfiante" ? 8 : 0) +
      ((cfg.cautionFlags?.length ?? 0) * 4);

    const studyScore = Math.max(
      20,
      Math.min(
        98,
        Math.round(
          convPts +
            evPts +
            samplePts +
            (cfg.specificity ?? 8) +
            (cfg.evidenceBonus ?? 0) +
            consensusSideAlign +
            trustPts +
            specDelta +
            agentStatsBacking.delta -
            trapPenalty
        )
      )
    );
    const confidenceLabel: PreMatchMarketOpportunity["confidenceLabel"] =
      studyScore >= 78 && (prob >= 0.62 || (expectedValue ?? 0) >= 0.05)
        ? "Elite"
        : studyScore >= 68
          ? "Forte"
          : studyScore >= 56
            ? "Consistente"
            : "Moderado";

    candidates.push({
      id: cfg.id,
      market: cfg.market,
      selection: cfg.selection,
      category: cfg.category,
      probability: Number(prob.toFixed(4)),
      fairOdds: Number((1 / prob).toFixed(2)),
      bookOdds: cfg.bookOdds,
      marketImpliedProbability:
        cfg.marketImpliedProbability !== null ? Number(cfg.marketImpliedProbability.toFixed(4)) : null,
      edge: edge !== null ? Number(edge.toFixed(4)) : null,
      expectedValue: expectedValue !== null ? Number(expectedValue.toFixed(4)) : null,
      kellyPct,
      studyScore,
      confidenceLabel,
      thesis: cfg.thesis,
      backingFactors: [
        ...cfg.backingFactors,
        ...(agentStatsBacking.tag ? [agentStatsBacking.tag] : []),
        ...(specDelta >= 2 ? [`Especialista validado (+${specDelta} pts)`] : []),
      ].slice(0, 4),
      cautionFlags: [
        ...(cfg.cautionFlags ?? []),
        ...(lmBias?.status === "sobreconfiante" ? [`Calibração histórica em cautela (${cfg.market})`] : []),
        ...(agentStatsBacking.delta <= -4 ? ["Agentes desta categoria com acerto recente abaixo do ideal"] : []),
      ].slice(0, 3),
      supportingAgentsCount: agentStatsBacking.alignedCount,
      supportingAgentHitRate: agentStatsBacking.avgHitRate,
      eqKey: cfg.eqKey,
      conflictKey: cfg.conflictKey,
    });
  };

  // 1. 1X2 & Double Chance (using operational ensemble when odds exist, plus model/Shin EV)
  const studyProbs = operationalProbabilities ?? probabilities;
  const p1 = studyProbs.home;
  const pX = studyProbs.draw;
  const p2 = studyProbs.away;
  const fair1X = fair ? fair.home + fair.draw : null;
  const fairX2 = fair ? fair.draw + fair.away : null;
  const fair12 = fair ? fair.home + fair.away : null;

  pushCand({
    id: "pre-1",
    market: "1",
    selection: `Vitória ${match.home}`,
    category: "Resultado",
    probability: p1,
    bookOdds: match.odds?.home ?? null,
    marketImpliedProbability: evoResult.diagnostics.shin?.home ?? fair?.home ?? null,
    eqKey: "side-home-win",
    conflictKey: "side-outcome",
    specificity: 12,
    evidenceBonus:
      (steamSupportSide("home") ? 5 : steamAgainstSide("home") ? -6 : 0) +
      (restAwayUnder72 && !restHomeUnder72 ? 4 : restHomeUnder72 && !restAwayUnder72 ? -5 : 0) +
      (lineupAdverseAgainst && best?.key === "home" ? -5 : 0),
    thesis: `${match.home} projeta ${adjH.toFixed(2)} xG vs ${adjA.toFixed(2)} com força em casa e consenso alinhado.`,
    backingFactors: [
      `xG ajustado ${adjH.toFixed(2)}–${adjA.toFixed(2)}`,
      ...(hasHistoricalStrength ? [`Histórico ${match.historicalMatches}j`] : []),
      ...(steamSupportSide("home") ? ["Steam favorável casa"] : []),
    ],
    cautionFlags: [
      ...(steamAgainstSide("home") ? ["Steam contra vitória da casa"] : []),
      ...(restHomeUnder72 && !restAwayUnder72 ? ["Fadiga <72h na casa"] : []),
    ],
  });

  pushCand({
    id: "pre-2",
    market: "2",
    selection: `Vitória ${match.away}`,
    category: "Resultado",
    probability: p2,
    bookOdds: match.odds?.away ?? null,
    marketImpliedProbability: evoResult.diagnostics.shin?.away ?? fair?.away ?? null,
    eqKey: "side-away-win",
    conflictKey: "side-outcome",
    specificity: 12,
    evidenceBonus:
      (steamSupportSide("away") ? 5 : steamAgainstSide("away") ? -6 : 0) +
      (restHomeUnder72 && !restAwayUnder72 ? 4 : restAwayUnder72 && !restHomeUnder72 ? -5 : 0) +
      (lineupAdverseAgainst && best?.key === "away" ? -5 : 0),
    thesis: `${match.away} apresenta superioridade fora (${adjA.toFixed(2)} xG vs ${adjH.toFixed(2)}) para assegurar os 3 pontos.`,
    backingFactors: [
      `xG ajustado ${adjH.toFixed(2)}–${adjA.toFixed(2)}`,
      ...(hasHistoricalStrength ? [`Histórico ${match.historicalMatches}j`] : []),
      ...(steamSupportSide("away") ? ["Steam favorável fora"] : []),
    ],
    cautionFlags: [
      ...(steamAgainstSide("away") ? ["Steam contra vitória visitante"] : []),
      ...(restAwayUnder72 && !restHomeUnder72 ? ["Fadiga <72h fora"] : []),
    ],
  });

  pushCand({
    id: "pre-1x",
    market: "1X",
    selection: `${match.home} ou Empate`,
    category: "Dupla hipótese",
    probability: p1 + pX,
    bookOdds: null,
    marketImpliedProbability: fair1X,
    eqKey: "side-home-dc",
    conflictKey: "side-outcome",
    specificity: 9,
    evidenceBonus: (evoResult.diagnostics.derby.isDerby && p1 >= p2 ? 4 : 0) + (steamAgainstSide("home") ? -4 : 0),
    thesis: `${match.home} protege vitória e empate (${pct(p1 + pX)}) face a um visitante com produção ofensiva limitada (${adjA.toFixed(2)} xG).`,
    backingFactors: [`Probabilidade combinada ${pct(p1 + pX)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
    cautionFlags: steamAgainstSide("home") ? ["Queda de confiança na linha casa"] : [],
  });

  pushCand({
    id: "pre-x2",
    market: "X2",
    selection: `Empate ou ${match.away}`,
    category: "Dupla hipótese",
    probability: pX + p2,
    bookOdds: null,
    marketImpliedProbability: fairX2,
    eqKey: "side-away-dc",
    conflictKey: "side-outcome",
    specificity: 9,
    evidenceBonus: (evoResult.diagnostics.derby.isDerby && p2 >= p1 ? 4 : 0) + (steamAgainstSide("away") ? -4 : 0),
    thesis: `${match.away} evita a derrota com boa margem (${pct(pX + p2)}), cobrindo equilíbrio e triunfo visitante.`,
    backingFactors: [`Probabilidade combinada ${pct(pX + p2)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
    cautionFlags: steamAgainstSide("away") ? ["Queda de confiança na linha fora"] : [],
  });

  pushCand({
    id: "pre-12",
    market: "12",
    selection: `${match.home} ou ${match.away} (Sem empate)`,
    category: "Dupla hipótese",
    probability: p1 + p2,
    bookOdds: null,
    marketImpliedProbability: fair12,
    eqKey: "side-12",
    conflictKey: "side-outcome",
    specificity: 7,
    evidenceBonus: adjTotal >= 2.8 ? 3 : -4,
    thesis: `Tendência aberta (${adjTotal.toFixed(2)} xG) reduz probabilidade de igualdade até final.`,
    backingFactors: [`Probabilidade 12: ${pct(p1 + p2)}`],
  });

  // 2. Asian Handicaps (DNB 0.0 & +/- 1.0)
  const dnbHome = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa 0.0 (DNB)");
  const dnbAway = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora 0.0 (DNB)");
  const ahHomeMinus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa -1.0");
  const ahHomePlus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa +1.0");
  const ahAwayMinus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora -1.0");
  const ahAwayPlus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora +1.0");
  if (dnbHome) {
    pushCand({
      id: "pre-dnb-home",
      market: "Casa 0.0 (DNB)",
      selection: `${match.home} (Empate devolve)`,
      category: "Handicap asiático",
      probability: dnbHome.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: fair && (fair.home + fair.away) > 0 ? fair.home / (fair.home + fair.away) : null,
      eqKey: "dnb-home",
      conflictKey: "side-outcome",
      specificity: 11,
      evidenceBonus: (steamSupportSide("home") ? 4 : 0) + (evoResult.diagnostics.elo?.eligible && evoResult.diagnostics.elo.eloDiff >= 70 ? 4 : 0),
      thesis: `Excluindo o empate, ${match.home} detém ${pct(dnbHome.effectiveProb)} de superioridade estrutural no encontro.`,
      backingFactors: [`DNB Casa ${pct(dnbHome.effectiveProb)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
    });
  }
  if (dnbAway) {
    pushCand({
      id: "pre-dnb-away",
      market: "Fora 0.0 (DNB)",
      selection: `${match.away} (Empate devolve)`,
      category: "Handicap asiático",
      probability: dnbAway.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: fair && (fair.home + fair.away) > 0 ? fair.away / (fair.home + fair.away) : null,
      eqKey: "dnb-away",
      conflictKey: "side-outcome",
      specificity: 11,
      evidenceBonus: (steamSupportSide("away") ? 4 : 0) + (evoResult.diagnostics.elo?.eligible && evoResult.diagnostics.elo.eloDiff <= -70 ? 4 : 0),
      thesis: `No cenário DNB (empate anulado), ${match.away} lidera com ${pct(dnbAway.effectiveProb)} de probabilidade.`,
      backingFactors: [`DNB Fora ${pct(dnbAway.effectiveProb)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
    });
  }
  if (ahHomeMinus1 && ahHomeMinus1.effectiveProb >= 0.48) {
    pushCand({
      id: "pre-ah-home-m1",
      market: "Casa -1.0 (AH)",
      selection: `${match.home} vence por 2+ (1 golo devolve)`,
      category: "Handicap asiático",
      probability: ahHomeMinus1.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "ah-home-m1",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus: (adjH - adjA >= 1.1 ? 5 : 0) + (steamSupportSide("home") ? 3 : 0),
      thesis: `Diferencial ofensivo (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG) projeta triunfo confortável com proteção de reembolso na margem mínima.`,
      backingFactors: [`AH -1.0 efetivo ${pct(ahHomeMinus1.effectiveProb)}`, `Justa @${ahHomeMinus1.fairOdds.toFixed(2)}`],
    });
  }
  if (ahHomePlus1 && ahHomePlus1.effectiveProb >= 0.56 && ahHomePlus1.effectiveProb <= 0.86) {
    pushCand({
      id: "pre-ah-home-p1",
      market: "Casa +1.0 (AH)",
      selection: `${match.home} +1.0 (derrota por 1 devolve)`,
      category: "Handicap asiático",
      probability: ahHomePlus1.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "ah-home-p1",
      conflictKey: "side-outcome",
      specificity: 9,
      evidenceBonus: p1 + pX >= 0.65 ? 3 : 0,
      thesis: `Proteção asiática Casa +1.0 oferece margem defensiva sólida (${pct(ahHomePlus1.effectiveProb)} efetiva).`,
      backingFactors: [`AH +1.0 efetivo ${pct(ahHomePlus1.effectiveProb)}`, `Justa @${ahHomePlus1.fairOdds.toFixed(2)}`],
    });
  }
  if (ahAwayMinus1 && ahAwayMinus1.effectiveProb >= 0.48) {
    pushCand({
      id: "pre-ah-away-m1",
      market: "Fora -1.0 (AH)",
      selection: `${match.away} vence por 2+ (1 golo devolve)`,
      category: "Handicap asiático",
      probability: ahAwayMinus1.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "ah-away-m1",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus: (adjA - adjH >= 1.0 ? 5 : 0) + (steamSupportSide("away") ? 3 : 0),
      thesis: `Superioridade visitante (${adjA.toFixed(2)} vs ${adjH.toFixed(2)} xG) projeta margem de 2+ golos com reembolso na vitória pela mínima.`,
      backingFactors: [`AH Fora -1.0 efetivo ${pct(ahAwayMinus1.effectiveProb)}`, `Justa @${ahAwayMinus1.fairOdds.toFixed(2)}`],
    });
  }
  if (ahAwayPlus1 && ahAwayPlus1.effectiveProb >= 0.56 && ahAwayPlus1.effectiveProb <= 0.86) {
    pushCand({
      id: "pre-ah-away-p1",
      market: "Fora +1.0 (AH)",
      selection: `${match.away} +1.0 (derrota por 1 devolve)`,
      category: "Handicap asiático",
      probability: ahAwayPlus1.effectiveProb,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "ah-away-p1",
      conflictKey: "side-outcome",
      specificity: 9,
      evidenceBonus: pX + p2 >= 0.65 ? 3 : 0,
      thesis: `Proteção asiática Fora +1.0 oferece margem defensiva sólida (${pct(ahAwayPlus1.effectiveProb)} efetiva).`,
      backingFactors: [`AH Fora +1.0 efetivo ${pct(ahAwayPlus1.effectiveProb)}`, `Justa @${ahAwayPlus1.fairOdds.toFixed(2)}`],
    });
  }

  // 3. Totals (1.5, 2.5, 3.5 + ESPN Over/Under Line +EV when available)
  if (ouEvaluation) {
    const ouLabel = String(ouEvaluation.line).replace(".", ",");
    const invTotal = 1 / ouEvaluation.overOdds + 1 / ouEvaluation.underOdds;
    const fairOver = (1 / ouEvaluation.overOdds) / invTotal;
    const fairUnder = (1 / ouEvaluation.underOdds) / invTotal;
    pushCand({
      id: "pre-espn-over",
      market: `Over ${ouLabel} (ESPN)`,
      selection: `Mais de ${ouLabel} golos @ ${ouEvaluation.overOdds.toFixed(2)}`,
      category: "Total de golos",
      probability: ouEvaluation.overProb,
      bookOdds: ouEvaluation.overOdds,
      marketImpliedProbability: fairOver,
      eqKey: `total-${ouLabel}-over`,
      conflictKey: `total-${ouLabel}`,
      specificity: 13,
      evidenceBonus: (ouEvaluation.overEv >= 0.03 ? 8 : 0) + (wMult < 0.94 ? -6 : 0),
      thesis: `Projeção de ${adjTotal.toFixed(2)} golos vs linha ESPN ${ouLabel} gera ${ouEvaluation.overEv >= 0 ? `EV +${(ouEvaluation.overEv * 100).toFixed(1)}%` : `prob. ${pct(ouEvaluation.overProb)}`}.`,
      backingFactors: [`Total ajustado ${adjTotal.toFixed(2)}g`, `Fair @${(1 / ouEvaluation.overProb).toFixed(2)} vs Book @${ouEvaluation.overOdds.toFixed(2)}`],
      cautionFlags: wMult < 0.94 ? ["Clima adverso reduz ritmo de golos"] : [],
    });
    pushCand({
      id: "pre-espn-under",
      market: `Under ${ouLabel} (ESPN)`,
      selection: `Menos de ${ouLabel} golos @ ${ouEvaluation.underOdds.toFixed(2)}`,
      category: "Total de golos",
      probability: ouEvaluation.underProb,
      bookOdds: ouEvaluation.underOdds,
      marketImpliedProbability: fairUnder,
      eqKey: `total-${ouLabel}-under`,
      conflictKey: `total-${ouLabel}`,
      specificity: 13,
      evidenceBonus: (ouEvaluation.underEv >= 0.03 ? 8 : 0) + (wMult < 0.95 ? 4 : 0),
      thesis: `Produção contida (${adjTotal.toFixed(2)} xG) abaixo da linha ESPN ${ouLabel} oferece ${ouEvaluation.underEv >= 0 ? `EV +${(ouEvaluation.underEv * 100).toFixed(1)}%` : `prob. ${pct(ouEvaluation.underProb)}`}.`,
      backingFactors: [`Total ajustado ${adjTotal.toFixed(2)}g`, `Fair @${(1 / ouEvaluation.underProb).toFixed(2)} vs Book @${ouEvaluation.underOdds.toFixed(2)}`],
    });
  }

  const h2hGoalsBias =
    evoResult.diagnostics.h2h.total >= 3 && evoResult.diagnostics.h2h.avgGoals !== null
      ? evoResult.diagnostics.h2h.avgGoals >= 3.0
        ? 1
        : evoResult.diagnostics.h2h.avgGoals <= 1.9
          ? -1
          : 0
      : 0;

  for (const tCfg of [
    { name: "Over 1,5", sel: "Mais de 1,5 golos", conflict: "total-1.5", spec: 8 },
    { name: "Over 2,5", sel: "Mais de 2,5 golos", conflict: "total-2.5", spec: 11 },
    { name: "Under 2,5", sel: "Menos de 2,5 golos", conflict: "total-2.5", spec: 11 },
    { name: "Under 3,5", sel: "Menos de 3,5 golos", conflict: "total-3.5", spec: 8 },
  ]) {
    const p = adjMap.get(tCfg.name);
    if (p === undefined) continue;
    const isOver = tCfg.name.startsWith("Over");
    pushCand({
      id: `pre-${tCfg.conflict}-${isOver ? "o" : "u"}`,
      market: tCfg.name,
      selection: tCfg.sel,
      category: "Total de golos",
      probability: p,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: `total-${tCfg.name}`,
      conflictKey: tCfg.conflict,
      specificity: tCfg.spec,
      evidenceBonus: isOver
        ? (adjTotal >= 2.85 && wMult >= 0.97 ? 4 : wMult < 0.93 ? -5 : 0) + (h2hGoalsBias > 0 ? 2 : 0)
        : (adjTotal <= 2.15 || wMult < 0.94 ? 4 : 0) + (h2hGoalsBias < 0 ? 2 : 0),
      thesis: isOver
        ? `Cadência ofensiva (${adjTotal.toFixed(2)} xG total ajustado) sustenta ${tCfg.name}.`
        : `Estrutura defensiva e teto de golos (${adjTotal.toFixed(2)} xG) apoiam ${tCfg.name}.`,
      backingFactors: [`xG total ajustado ${adjTotal.toFixed(2)}`, `Modelo ${pct(p)}`],
      cautionFlags: isOver && wMult < 0.93 ? ["Chuva/vento pode travar finalizações"] : [],
    });
  }

  // 4. BTTS & Clean Sheet & Team Goals
  const pBttsYes = adjMap.get("BTTS — Sim");
  const pBttsNo = adjMap.get("BTTS — Não");
  if (pBttsYes !== undefined) {
    pushCand({
      id: "pre-btts-yes",
      market: "BTTS — Sim",
      selection: "Ambas as equipas marcam",
      category: "Ambas marcam",
      probability: pBttsYes,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "btts-yes",
      conflictKey: "btts",
      specificity: 11,
      evidenceBonus: (adjH >= 1.15 && adjA >= 1.05 ? 5 : 0) + (h2hGoalsBias > 0 ? 2 : 0),
      thesis: `Ambas com produção relevante (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG) favorecem golos nas duas balizas.`,
      backingFactors: [`xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`, `Prob. BTTS ${pct(pBttsYes)}`],
    });
  }
  if (pBttsNo !== undefined) {
    pushCand({
      id: "pre-btts-no",
      market: "BTTS — Não",
      selection: "Pelo menos uma baliza a zeros",
      category: "Ambas marcam",
      probability: pBttsNo,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "btts-no",
      conflictKey: "btts",
      specificity: 10,
      evidenceBonus: Math.min(adjH, adjA) <= 0.78 ? 5 : -2,
      thesis: `Assimetria ofensiva/defensiva reduz probabilidade de golo simultâneo das duas equipas.`,
      backingFactors: [`Menor xG ${Math.min(adjH, adjA).toFixed(2)}`, `Prob. BTTS Não ${pct(pBttsNo)}`],
    });
  }

  const pHomeOver05 = adjMap.get("Casa over 0,5");
  const pHomeOver15 = adjMap.get("Casa over 1,5");
  const pAwayOver05 = adjMap.get("Fora over 0,5");
  const pAwayOver15 = adjMap.get("Fora over 1,5");
  const pHomeCs = adjMap.get("Casa sem sofrer");
  const pAwayCs = adjMap.get("Fora sem sofrer");

  if (pHomeOver05 !== undefined && adjH >= 1.1) {
    pushCand({
      id: "pre-home-o05",
      market: "Casa over 0,5",
      selection: `${match.home} marca ≥1 golo`,
      category: "Golos por equipa",
      probability: pHomeOver05,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "home-scores",
      conflictKey: "away-cs",
      specificity: 8,
      thesis: `${match.home} gera ${adjH.toFixed(2)} xG esperados, alta probabilidade de faturar em casa.`,
      backingFactors: [`xG casa ${adjH.toFixed(2)}`, `Prob. ${pct(pHomeOver05)}`],
    });
  }
  if (pHomeOver15 !== undefined && adjH >= 1.45) {
    pushCand({
      id: "pre-home-o15",
      market: "Casa over 1,5",
      selection: `${match.home} marca 2+ golos`,
      category: "Golos por equipa",
      probability: pHomeOver15,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "home-2plus",
      conflictKey: "home-goals-cap",
      specificity: 10,
      thesis: `Caudal ofensivo da casa (${adjH.toFixed(2)} xG) projeta 2 ou mais golos.`,
      backingFactors: [`xG casa ${adjH.toFixed(2)}`, `Prob. ${pct(pHomeOver15)}`],
    });
  }
  if (pAwayOver05 !== undefined && adjA >= 1.05) {
    pushCand({
      id: "pre-away-o05",
      market: "Fora over 0,5",
      selection: `${match.away} marca ≥1 golo`,
      category: "Golos por equipa",
      probability: pAwayOver05,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "away-scores",
      conflictKey: "home-cs",
      specificity: 8,
      thesis: `${match.away} com produção (${adjA.toFixed(2)} xG) sólida para marcar fora de casa.`,
      backingFactors: [`xG fora ${adjA.toFixed(2)}`, `Prob. ${pct(pAwayOver05)}`],
    });
  }
  if (pAwayOver15 !== undefined && adjA >= 1.45) {
    pushCand({
      id: "pre-away-o15",
      market: "Fora over 1,5",
      selection: `${match.away} marca 2+ golos`,
      category: "Golos por equipa",
      probability: pAwayOver15,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "away-2plus",
      conflictKey: "away-goals-cap",
      specificity: 10,
      thesis: `Visitante com forte produção (${adjA.toFixed(2)} xG) sustenta 2 ou mais golos.`,
      backingFactors: [`xG fora ${adjA.toFixed(2)}`, `Prob. ${pct(pAwayOver15)}`],
    });
  }
  if (pHomeCs !== undefined && pHomeCs >= 0.44) {
    pushCand({
      id: "pre-home-cs",
      market: "Casa sem sofrer",
      selection: `${match.home} mantém baliza inviolada`,
      category: "Baliza inviolada",
      probability: pHomeCs,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "home-cs",
      conflictKey: "home-cs",
      specificity: 10,
      evidenceBonus: adjA <= 0.72 ? 5 : 0,
      thesis: `Visitante com baixa ameaça (${adjA.toFixed(2)} xG) favorece baliza a zeros de ${match.home}.`,
      backingFactors: [`xG sofrido est. ${adjA.toFixed(2)}`, `Prob. ${pct(pHomeCs)}`],
    });
  }
  if (pAwayCs !== undefined && pAwayCs >= 0.44) {
    pushCand({
      id: "pre-away-cs",
      market: "Fora sem sofrer",
      selection: `${match.away} mantém baliza inviolada`,
      category: "Baliza inviolada",
      probability: pAwayCs,
      bookOdds: null,
      marketImpliedProbability: null,
      eqKey: "away-cs",
      conflictKey: "away-cs",
      specificity: 10,
      evidenceBonus: adjH <= 0.72 ? 5 : 0,
      thesis: `Ataque caseiro travado (${adjH.toFixed(2)} xG) sustenta baliza inviolada de ${match.away}.`,
      backingFactors: [`xG casa est. ${adjH.toFixed(2)}`, `Prob. ${pct(pAwayCs)}`],
    });
  }

  // Props markets: Corners, Shots on Target, Yellow Cards & Goalscorer (strict real ESPN telemetry)
  if (propsForecast) {
    for (const prop of propsForecast.allHighlights) {
      const isScorer = prop.category === "Jogador a marcar";
      if (!isScorer && prop.probability < 0.58) continue;
      if (isScorer && prop.probability < 0.34) continue;
      pushCand({
        id: `pre-prop-${prop.id}`,
        market: prop.market,
        selection: prop.selection,
        category: prop.category,
        probability: prop.probability,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: `prop-${prop.category}-${prop.scope}`,
        conflictKey:
          prop.category === "Jogador a marcar"
            ? `prop-scorer-${prop.playerInfo?.side ?? "x"}`
            : `prop-${prop.category}-${prop.scope}`,
        specificity: isScorer ? 9 : 10,
        minProbability: isScorer ? 0.34 : 0.58,
        evidenceBonus: prop.probability >= 0.68 ? 4 : 1,
        thesis: `${prop.selection} · média projetada ${prop.expectedValueMean.toFixed(2)} (${prop.basis}).`,
        backingFactors: [prop.basis, `Justa @${prop.fairOdds.toFixed(2)}`],
      });
    }
  }

  const sorted = candidates
    .slice()
    .sort((a, b) => b.studyScore - a.studyScore || (b.expectedValue ?? -1) - (a.expectedValue ?? -1) || b.probability - a.probability);

  const picked: PreCand[] = [];
  const usedEq = new Set<string>();
  const usedConflict = new Set<string>();
  const usedCats = new Set<PreMatchMarketCategory>();

  for (const c of sorted) {
    if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
    if (picked.length > 0 && usedCats.has(c.category)) continue;
    picked.push(c);
    usedEq.add(c.eqKey);
    usedConflict.add(c.conflictKey);
    usedCats.add(c.category);
    if (picked.length >= 4) break;
  }
  if (picked.length < 4) {
    for (const c of sorted) {
      if (picked.some((p) => p.id === c.id)) continue;
      if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
      picked.push(c);
      usedEq.add(c.eqKey);
      usedConflict.add(c.conflictKey);
      if (picked.length >= 4) break;
    }
  }

  const publish = ({ eqKey: _e, conflictKey: _c, ...rest }: PreCand): PreMatchMarketOpportunity => {
    const corrected = calibrateMarketProbability("study", rest.market, rest.probability, impliedTotalGoals(match.marketTotal) !== null);
    if (corrected === null) return { ...rest, calibrated: false };
    const expectedValue = rest.bookOdds !== null ? Number((corrected * rest.bookOdds - 1).toFixed(4)) : null;
    return {
      ...rest,
      calibrated: true,
      probability: Number(corrected.toFixed(4)),
      fairOdds: Number((1 / corrected).toFixed(2)),
      edge: rest.marketImpliedProbability !== null ? Number((corrected - rest.marketImpliedProbability).toFixed(4)) : null,
      expectedValue,
      kellyPct: expectedValue !== null && expectedValue >= 0.02 ? rest.kellyPct : 0,
    };
  };
  const topOpportunities = picked.map(publish);
  const propOpportunities = sorted
    .filter((c, index) => c.eqKey.startsWith("prop-") && sorted.findIndex((other) => other.eqKey === c.eqKey) === index)
    .map(publish);
  const bestPick = topOpportunities[0] ?? null;

  const tacticalProfile =
    adjTotal >= 2.95
      ? `Perfil aberto e ofensivo (${adjTotal.toFixed(2)} xG)`
      : adjTotal <= 2.1
        ? `Perfil fechado e tático (${adjTotal.toFixed(2)} xG)`
        : Math.abs(adjH - adjA) >= 0.65
          ? `Desequilíbrio claro a favor de ${adjH > adjA ? match.home : match.away}`
          : `Equilíbrio competitivo (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG)`;

  const keyDrivers: string[] = [
    `xG ajustado ${adjH.toFixed(2)} – ${adjA.toFixed(2)} (total ${adjTotal.toFixed(2)})`,
    ...(ouEvaluation ? [`Linha ESPN ${ouEvaluation.line}: O ${ouEvaluation.overOdds.toFixed(2)} / U ${ouEvaluation.underOdds.toFixed(2)}`] : []),
    ...(evoResult.diagnostics.lineupRecalc.status === "executed" ? ["Onzes iniciais integrados"] : []),
    ...(evoResult.diagnostics.elo?.eligible ? [`Elo ${evoResult.diagnostics.elo.homeElo} vs ${evoResult.diagnostics.elo.awayElo}`] : []),
    ...(restHomeUnder72 && !restAwayUnder72 ? [`Fadiga <72h em ${match.home}`] : restAwayUnder72 && !restHomeUnder72 ? [`Fadiga <72h em ${match.away}`] : []),
    ...(evoResult.diagnostics.weather.totalGoalsMultiplier < 1 ? ["Clima adverso ajustado"] : []),
  ].slice(0, 5);

  const status: PreMatchMultiMarketStudy["status"] =
    marketGapWarning || reliabilityTotal < 52 || activeRisks.length >= 3
      ? "cautela"
      : "ativo";

  return {
    status,
    blockedReason: null,
    adjustedXg: {
      home: Number(adjH.toFixed(2)),
      away: Number(adjA.toFixed(2)),
      total: Number(adjTotal.toFixed(2)),
    },
    tacticalProfile,
    bestPick,
    topOpportunities,
    propOpportunities,
    studySummary: bestPick
      ? `${tacticalProfile}. Principal oportunidade: ${bestPick.market} (${pct(bestPick.probability)}${bestPick.expectedValue !== null ? `, EV ${bestPick.expectedValue >= 0 ? "+" : ""}${(bestPick.expectedValue * 100).toFixed(1)}%` : ""}).`
      : `${tacticalProfile}. Sem mercado pré-jogo com margem suficiente acima dos filtros.`,
    keyDrivers,
    ouEvaluation,
  };
}
