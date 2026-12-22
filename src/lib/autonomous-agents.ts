import type { MatchView } from "./football.ts";
import type { AgentLearningState } from "./agent-learning.ts";
import type { MatchEvolutionDiagnostics } from "./evolution-agents.ts";
import { isOutcomeVoter } from "./evolution-agents.ts";
import type { AgentConsensusVote, MatchAgentContext } from "./agent-engine.ts";
import { clamp } from "./autonomous-common.ts";

export { AUTONOMOUS_RUNTIME_SPECS } from "./autonomous-common.ts";
export type { AutonomousRegistryEntry } from "./autonomous-common.ts";
export { buildAutonomousPreMatchAgents } from "./autonomous-prematch.ts";
export type { AutonomousPreMatchInputs } from "./autonomous-prematch.ts";
export { buildAutonomousLiveAgents } from "./autonomous-live.ts";
export type { AutonomousLiveInputs } from "./autonomous-live.ts";

export type PrecisionMetaConsensus = {
  tier: "Máxima Precisão" | "Alta Precisão" | "Moderada" | "Bloqueado";
  topOutcome: "1" | "X" | "2" | null;
  agreeingFamilies: number;
  totalFamiliesWithVote: number;
  decisiveRatio: number;
  trapVetoes: number;
  vetoReasons: string[];
  summary: string;
};

const TRAP_GUARD_AGENT_IDS = new Set([
  "auto-underdog-value-guard",
  "auto-both-score-chaos-guard",
  "auto-no-coinflip-guard",
  "auto-extreme-edge-skeptic",
  "auto-brier-league-guard",
  "auto-league-market-brier-check",
  "auto-anti-trap-meta-supervisor",
  "auto-injury-market-divergence",
  "auto-agent-stats-family-router",
  "auto-live-anti-trap-comeback-veto",
  "auto-live-clock-desync-shield",
  "auto-live-agent-stats-gate",
]);

/**
 * Aggregates executed agent votes across independent families and dedicated anti-trap
 * guardians ("todos a trabalhar para o bem maior") to certify precision tier and detect
 * single-family illusions or trap vetoes before entry.
 */
export function evaluatePrecisionMetaConsensus(params: {
  votes: AgentConsensusVote[];
  decorrelatedConsensus: {
    topOutcome: "1" | "X" | "2" | null;
    weightedConsensusPct: number;
    decisiveFamiliesCount: number;
  };
  reliabilityTotal: number;
  marketGapWarning: boolean;
}): PrecisionMetaConsensus {
  const { votes, decorrelatedConsensus, reliabilityTotal, marketGapWarning } = params;
  const executed = votes.filter((v) => v.status === "executed");
  const decisive = executed.filter(
    (v) => isOutcomeVoter(v) && (v.vote === "1" || v.vote === "X" || v.vote === "2")
  );
  const topOutcome = decorrelatedConsensus.topOutcome;

  const agreeingFamilySet = new Set<string>();
  const allDecisiveFamilySet = new Set<string>();
  const vetoReasons: string[] = [];

  for (const v of decisive) {
    allDecisiveFamilySet.add(v.family);
    if (topOutcome && v.vote === topOutcome) {
      agreeingFamilySet.add(v.family);
    }
  }

  for (const v of executed) {
    if (TRAP_GUARD_AGENT_IDS.has(v.id) && v.vote === "neutro" && v.confidence <= 0.44) {
      vetoReasons.push(`${v.agent}: ${v.reason}`);
    }
  }

  if (marketGapWarning) {
    vetoReasons.push("Divergência estrutural ≥ 20 p.p. entre modelo e mercado.");
  }

  const agreeingCount = topOutcome ? decisive.filter((v) => v.vote === topOutcome).length : 0;
  const decisiveRatio = decisive.length > 0 ? agreeingCount / decisive.length : 0;
  const agreeingFamilies = agreeingFamilySet.size;
  const trapVetoes = vetoReasons.length;

  let tier: PrecisionMetaConsensus["tier"] = "Moderada";
  if (marketGapWarning || trapVetoes >= 3 || !topOutcome || decorrelatedConsensus.weightedConsensusPct < 58) {
    tier = "Bloqueado";
  } else if (
    agreeingFamilies >= 5 &&
    decorrelatedConsensus.weightedConsensusPct >= 78 &&
    decisiveRatio >= 0.78 &&
    trapVetoes === 0 &&
    reliabilityTotal >= 68
  ) {
    tier = "Máxima Precisão";
  } else if (
    agreeingFamilies >= 4 &&
    decorrelatedConsensus.weightedConsensusPct >= 70 &&
    decisiveRatio >= 0.68 &&
    trapVetoes <= 1 &&
    reliabilityTotal >= 58
  ) {
    tier = "Alta Precisão";
  }

  return {
    tier,
    topOutcome,
    agreeingFamilies,
    totalFamiliesWithVote: allDecisiveFamilySet.size,
    decisiveRatio: Number(decisiveRatio.toFixed(3)),
    trapVetoes,
    vetoReasons: vetoReasons.slice(0, 4),
    summary:
      topOutcome
        ? `Meta-Quórum ${tier}: ${agreeingFamilies} famílias em ${topOutcome} (${(decisiveRatio * 100).toFixed(0)}% dos decisivos · ${trapVetoes} veto(s) anti-armadilha).`
        : "Meta-Quórum sem lado dominante; abster até convergência inter-famílias.",
  };
}

/**
 * Computes a bounded, calibration-aware Bayesian log-odds probability refinement
 * from enriched autonomous signals ONLY when independent non-baseline evidence
 * (external context, lineup recalc, Elo history, or settled learning history)
 * is present — preserving strict exactness of plain base consensus tests.
 */
export function refinePreMatchProbabilitiesWithAutonomousAgents(params: {
  baseProbabilities: { home: number; draw: number; away: number };
  match: MatchView;
  context?: MatchAgentContext | null;
  evoDiagnostics: MatchEvolutionDiagnostics;
  decorrelatedConsensus: {
    topOutcome: "1" | "X" | "2" | null;
    weightedConsensusPct: number;
    decisiveFamiliesCount: number;
  };
  learningState?: AgentLearningState | null;
  marketGapWarning: boolean;
  blockingFlagsCount: number;
}): {
  probabilities: { home: number; draw: number; away: number };
  adjustmentNote: string | null;
} {
  const {
    baseProbabilities,
    match,
    context,
    evoDiagnostics,
    decorrelatedConsensus,
    learningState,
    marketGapWarning,
    blockingFlagsCount,
  } = params;

  const hasEnrichment = Boolean(
    context?.standings ||
      context?.lastFive ||
      context?.lineMovement ||
      context?.availability ||
      context?.seasonStats ||
      context?.weather ||
      evoDiagnostics.lineupRecalc.status === "executed" ||
      evoDiagnostics.elo?.eligible ||
      (learningState && learningState.settledCount >= 5)
  );

  if (!hasEnrichment || marketGapWarning || blockingFlagsCount > 0) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  // Work in log-probability space (softmax over log(p_i) + delta_i)
  const eps = 1e-6;
  let logH = Math.log(clamp(baseProbabilities.home, eps, 1));
  let logD = Math.log(clamp(baseProbabilities.draw, eps, 1));
  let logA = Math.log(clamp(baseProbabilities.away, eps, 1));

  let sideLogitShift = 0; // positive = Home, negative = Away
  let drawLogitShift = 0;

  // 1. Confirmed lineup recalculation delta
  if (evoDiagnostics.lineupRecalc.status === "executed") {
    const netLineupDelta =
      (evoDiagnostics.lineupRecalc.adjustedHomeXg - match.homeXg) -
      (evoDiagnostics.lineupRecalc.adjustedAwayXg - match.awayXg);
    sideLogitShift += clamp(netLineupDelta * 0.22, -0.09, 0.09);
  }

  // 2. Schedule fatigue (<72h asymmetry)
  const h72 = Boolean(evoDiagnostics.restHome?.under72h);
  const a72 = Boolean(evoDiagnostics.restAway?.under72h);
  if (h72 !== a72) {
    sideLogitShift += a72 ? 0.045 : -0.045;
  }

  // 3. Finishing regression mean-reversion
  if (evoDiagnostics.finishingRegression) {
    const regDiff =
      evoDiagnostics.finishingRegression.regressionXgShiftHome -
      evoDiagnostics.finishingRegression.regressionXgShiftAway;
    sideLogitShift += clamp(regDiff * 0.14, -0.055, 0.055);
  }

  // 4. Verified weather low-scoring draw lift
  if (evoDiagnostics.weather.totalGoalsMultiplier < 0.96) {
    drawLogitShift += 0.05;
  }

  // 5. Derby draw lift
  if (evoDiagnostics.derby.isDerby) {
    drawLogitShift += 0.045;
  }

  // 6. Availability asymmetry (when >= 2 injuries imbalance)
  if (context?.availability) {
    const injDiff = context.availability.awayInjuries - context.availability.homeInjuries;
    if (Math.abs(injDiff) >= 2) {
      sideLogitShift += clamp(injDiff * 0.015, -0.05, 0.05);
    }
  }

  // 6b. Elo strength cross-check nudge (orthogonal rating layer checked in hasEnrichment)
  if (evoDiagnostics.elo?.eligible && evoDiagnostics.elo.matchesTracked >= 12) {
    const eloDiff =
      (evoDiagnostics.elo.eloProbHome - baseProbabilities.home) -
      (evoDiagnostics.elo.eloProbAway - baseProbabilities.away);
    if (Math.abs(eloDiff) <= 0.32) {
      sideLogitShift += clamp(eloDiff * 0.25, -0.045, 0.045);
    }
  }

  // Cap net logit shift strictly so probabilities remain anchored and well-calibrated
  sideLogitShift = clamp(sideLogitShift, -0.14, 0.14);
  drawLogitShift = clamp(drawLogitShift, -0.08, 0.1);

  if (Math.abs(sideLogitShift) < 0.008 && Math.abs(drawLogitShift) < 0.008) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  logH += sideLogitShift * 0.5;
  logA -= sideLogitShift * 0.5;
  logD += drawLogitShift;

  const maxL = Math.max(logH, logD, logA);
  const eH = Math.exp(logH - maxL);
  const eD = Math.exp(logD - maxL);
  const eA = Math.exp(logA - maxL);
  const denom = eH + eD + eA || 1;

  const refined = {
    home: clamp(eH / denom, 0.01, 0.97),
    draw: clamp(eD / denom, 0.01, 0.97),
    away: clamp(eA / denom, 0.01, 0.97),
  };
  const norm = refined.home + refined.draw + refined.away;
  const finalProbs = {
    home: refined.home / norm,
    draw: refined.draw / norm,
    away: refined.away / norm,
  };

  const deltaHomePp = (finalProbs.home - baseProbabilities.home) * 100;
  const deltaDrawPp = (finalProbs.draw - baseProbabilities.draw) * 100;
  const deltaAwayPp = (finalProbs.away - baseProbabilities.away) * 100;
  const maxShiftPp = Math.max(
    Math.abs(deltaHomePp),
    Math.abs(deltaDrawPp),
    Math.abs(deltaAwayPp)
  );
  if (maxShiftPp < 0.15) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  return {
    probabilities: finalProbs,
    adjustmentNote: `Refinamento bayesiano autónomo (${decorrelatedConsensus.decisiveFamiliesCount} famílias): Casa ${deltaHomePp >= 0 ? "+" : ""}${deltaHomePp.toFixed(1)} · X ${deltaDrawPp >= 0 ? "+" : ""}${deltaDrawPp.toFixed(1)} · Fora ${deltaAwayPp >= 0 ? "+" : ""}${deltaAwayPp.toFixed(1)} p.p.`,
  };
}
