// Red Team Predictor — Independent adversarial challenger.
// Its job is NOT to find bets, but to prove why a proposed recommendation could be WRONG.
// Pure browser + Node 22 TypeScript module.

import type { UncertaintyDecompositionResult } from "./epistemic-uncertainty.ts";
import type { DataFreshnessReport } from "./data-freshness.ts";
import type { ScenarioForecastReport } from "./scenario-forecast.ts";
import type { CounterfactualAuditReport } from "./counterfactual-explainability.ts";
import type { TeamChangePointReport } from "./change-point-detection.ts";

export interface RedTeamObjection {
  code:
    | "CONTRADICTORY_DATA"
    | "FRAGILE_SCENARIO"
    | "OVERCONFIDENCE"
    | "COUNTERFACTUAL_FRAGILITY"
    | "UNEXPLAINED_MARKET_GAP"
    | "STALE_CRITICAL_DATA"
    | "CORRELATED_DUPLICATION"
    | "STRUCTURAL_CHANGE_UNACCOUNTED"
    | "RISK_SUSPENDED";
  severity: "low" | "medium" | "high" | "critical";
  message: string;
}

export interface RedTeamInput {
  modelProb: number;
  marketFairProb?: number | null;
  offeredOdds: number;
  /** True if opposing data signals clearly contradict the pick (e.g. poor xG vs win streak) */
  contradictorySignals?: string[];
  /** True if this pick duplicates an already selected correlated market on the same match */
  isCorrelatedDuplicate?: boolean;
  /** Optional confirmation of news explaining a huge divergence from market */
  hasConfirmedTeamNews?: boolean;
  /** Whether risk control suspended this strategy */
  riskSuspended?: boolean;
  uncertainty?: UncertaintyDecompositionResult;
  freshness?: DataFreshnessReport;
  scenarios?: ScenarioForecastReport;
  counterfactual?: CounterfactualAuditReport;
  homeChangePoint?: TeamChangePointReport;
  awayChangePoint?: TeamChangePointReport;
}

export interface RedTeamVerdict {
  verdict: "approved" | "reduced_stake" | "rejected";
  redTeamRiskScore: number; // 0..100
  stakeMultiplier: number; // 0..1
  objections: RedTeamObjection[];
  summary: string;
}

export function runRedTeamChallenge(input: RedTeamInput): RedTeamVerdict {
  const objections: RedTeamObjection[] = [];
  let score = 0;

  // 1. Risk suspension hard stop
  if (input.riskSuspended) {
    objections.push({
      code: "RISK_SUSPENDED",
      severity: "critical",
      message: "Estratégia suspensa pelo controlo adaptativo de risco.",
    });
    score += 100;
  }

  // 2. Stale critical data
  if (input.freshness?.blockRecommendation) {
    objections.push({
      code: "STALE_CRITICAL_DATA",
      severity: "critical",
      message: `Informação crítica desatualizada: ${input.freshness.criticalStaleSources.join(", ")}.`,
    });
    score += 55;
  }

  // 3. Epistemic uncertainty / overconfidence
  if (input.uncertainty?.blockRecommendation) {
    objections.push({
      code: "OVERCONFIDENCE",
      severity: "critical",
      message: `Incerteza epistemológica crítica (${Math.round(input.uncertainty.epistemicUncertainty * 100)}%).`,
    });
    score += 50;
  } else if (input.uncertainty && input.uncertainty.epistemicUncertainty >= 0.42) {
    objections.push({
      code: "OVERCONFIDENCE",
      severity: "medium",
      message: `Incerteza epistemológica elevada (${Math.round(input.uncertainty.epistemicUncertainty * 100)}%) sugere excesso de confiança.`,
    });
    score += 20;
  }

  // 4. Unexplained divergence vs market
  if (typeof input.marketFairProb === "number" && Number.isFinite(input.marketFairProb)) {
    const gap = Math.abs(input.modelProb - input.marketFairProb);
    if (gap > 0.20 && !input.hasConfirmedTeamNews) {
      objections.push({
        code: "UNEXPLAINED_MARKET_GAP",
        severity: "critical",
        message: `Divergência extrema vs mercado (${(gap * 100).toFixed(1)} pp) sem notícia confirmada que a explique.`,
      });
      score += 45;
    } else if (gap > 0.14 && !input.hasConfirmedTeamNews) {
      objections.push({
        code: "UNEXPLAINED_MARKET_GAP",
        severity: "high",
        message: `Divergência forte vs mercado (${(gap * 100).toFixed(1)} pp) pode refletir informação ausente no modelo.`,
      });
      score += 25;
    }
  }

  // 5. Fragile assumptions across scenarios
  if (input.scenarios?.blockRecommendation) {
    objections.push({
      code: "FRAGILE_SCENARIO",
      severity: "critical",
      message: `Aposta colapsa em cenários alternativos (amplitude ${(input.scenarios.spread * 100).toFixed(1)} pp).`,
    });
    score += 45;
  } else if (input.scenarios?.fragilePick) {
    objections.push({
      code: "FRAGILE_SCENARIO",
      severity: "medium",
      message: `Previsão sensível a cenários não confirmados (amplitude ${(input.scenarios.spread * 100).toFixed(1)} pp).`,
    });
    score += 20;
  }

  // 6. Counterfactual fragility (edge disappears on tiny perturbation)
  if (input.counterfactual?.anySmallPerturbationFlipsAction) {
    objections.push({
      code: "COUNTERFACTUAL_FRAGILITY",
      severity: "high",
      message: "Uma pequena perturbação (<=5 pp) numa variável principal elimina a vantagem esperada.",
    });
    score += 30;
  }

  // 7. Contradictory evidence
  if (input.contradictorySignals && input.contradictorySignals.length > 0) {
    objections.push({
      code: "CONTRADICTORY_DATA",
      severity: input.contradictorySignals.length >= 2 ? "high" : "medium",
      message: `Sinais contraditórios detetados: ${input.contradictorySignals.join("; ")}.`,
    });
    score += input.contradictorySignals.length >= 2 ? 28 : 15;
  }

  // 8. Correlated signal duplication
  if (input.isCorrelatedDuplicate) {
    objections.push({
      code: "CORRELATED_DUPLICATION",
      severity: "high",
      message: "Mercado altamente correlacionado com outra entrada já ativa no mesmo jogo.",
    });
    score += 30;
  }

  // 9. Recent structural change-point making old priors risky
  const homeShift = input.homeChangePoint?.changePointDetected ?? false;
  const awayShift = input.awayChangePoint?.changePointDetected ?? false;
  if (homeShift || awayShift) {
    const teams = [
      homeShift ? input.homeChangePoint?.team : null,
      awayShift ? input.awayChangePoint?.team : null,
    ].filter(Boolean);
    objections.push({
      code: "STRUCTURAL_CHANGE_UNACCOUNTED",
      severity: homeShift && awayShift ? "high" : "medium",
      message: `Mudança estrutural recente em ${teams.join(" e ")}: médias históricas podem não representar o momento atual.`,
    });
    score += homeShift && awayShift ? 25 : 12;
  }

  const redTeamRiskScore = Math.max(0, Math.min(100, Math.round(score)));
  const hasCritical = objections.some((o) => o.severity === "critical");

  let verdict: RedTeamVerdict["verdict"] = "approved";
  let stakeMultiplier = 1.0;

  if (hasCritical || redTeamRiskScore >= 60) {
    verdict = "rejected";
    stakeMultiplier = 0;
  } else if (redTeamRiskScore >= 25) {
    verdict = "reduced_stake";
    stakeMultiplier = Number(Math.max(0.3, 1 - redTeamRiskScore / 95).toFixed(2));
  }

  const summary =
    verdict === "rejected"
      ? `RED TEAM REJEITOU (${redTeamRiskScore}/100): ${objections[0]?.message ?? "risco excessivo."}`
      : verdict === "reduced_stake"
        ? `RED TEAM APROVOU COM STAKE REDUZIDA ×${stakeMultiplier.toFixed(2)} (${redTeamRiskScore}/100): ${objections.length} objeção(ões).`
        : `RED TEAM APROVOU (${redTeamRiskScore}/100): não encontrou falhas relevantes nos pressupostos.`;

  return {
    verdict,
    redTeamRiskScore,
    stakeMultiplier,
    objections,
    summary,
  };
}
