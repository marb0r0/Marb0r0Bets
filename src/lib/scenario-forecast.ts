// Scenario-based probability forecasting:
// evaluates weighted alternative realities (e.g., habitual XI, key striker absent, heavy rotation)
// to measure sensitivity to unconfirmed pre-match information.
// Pure browser + Node 22 TypeScript module.

export interface ForecastScenarioInput {
  id: string;
  label: string;
  /** Probability of this scenario occurring (will be normalized across all scenarios) */
  weight: number;
  /** Predicted outcome probability under this scenario (0..1) */
  probability: number;
  confirmed?: boolean;
  notes?: string;
}

export interface EvaluatedScenario {
  id: string;
  label: string;
  normalizedWeight: number;
  probability: number;
  evAtOdds: number | null;
  hasPositiveEdge: boolean | null;
  confirmed: boolean;
}

export interface ScenarioForecastReport {
  scenarios: EvaluatedScenario[];
  expectedProb: number;
  minProb: number;
  maxProb: number;
  spread: number;
  stdDev: number;
  /** 0..1 normalized sensitivity (high = prediction heavily depends on unconfirmed scenario) */
  sensitivityIndex: number;
  /** Weighted fraction of scenarios that retain positive EV at offered odds */
  edgeSurvivalRate: number | null;
  worstCaseEv: number | null;
  fragilePick: boolean;
  blockRecommendation: boolean;
  recommendation: string;
}

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(0.001, Math.min(0.999, p));
}

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function evaluateScenarioForecast(
  rawScenarios: ForecastScenarioInput[],
  options: {
    offeredOdds?: number | null;
    maxAcceptableSpread?: number;
    minEdgeSurvivalRate?: number;
    maxFragileSpread?: number;
  } = {},
): ScenarioForecastReport {
  const maxAcceptableSpread = options.maxAcceptableSpread ?? 0.12;
  const maxFragileSpread = options.maxFragileSpread ?? 0.18;
  const minEdgeSurvivalRate = options.minEdgeSurvivalRate ?? 0.65;
  const odds =
    typeof options.offeredOdds === "number" && Number.isFinite(options.offeredOdds) && options.offeredOdds > 1
      ? options.offeredOdds
      : null;

  const valid = rawScenarios.filter(
    (s) => s && Number.isFinite(s.weight) && s.weight > 0 && Number.isFinite(s.probability),
  );
  if (valid.length === 0) {
    return {
      scenarios: [],
      expectedProb: 0.5,
      minProb: 0.5,
      maxProb: 0.5,
      spread: 0,
      stdDev: 0,
      sensitivityIndex: 1,
      edgeSurvivalRate: odds !== null ? 0 : null,
      worstCaseEv: odds !== null ? -0.5 : null,
      fragilePick: true,
      blockRecommendation: true,
      recommendation: "Sem cenários válidos para avaliar sensibilidade.",
    };
  }

  const totalW = valid.reduce((s, x) => s + x.weight, 0);
  const scenarios: EvaluatedScenario[] = valid.map((s) => {
    const nw = s.weight / totalW;
    const p = clampProb(s.probability);
    const ev = odds !== null ? p * odds - 1 : null;
    return {
      id: s.id,
      label: s.label,
      normalizedWeight: round(nw),
      probability: round(p),
      evAtOdds: ev !== null ? round(ev) : null,
      hasPositiveEdge: ev !== null ? ev > 0 : null,
      confirmed: Boolean(s.confirmed),
    };
  });

  const expectedProb = scenarios.reduce((s, x) => s + x.normalizedWeight * x.probability, 0);
  const probs = scenarios.map((s) => xNum(s.probability));
  const minProb = Math.min(...probs);
  const maxProb = Math.max(...probs);
  const spread = maxProb - minProb;
  const variance = scenarios.reduce(
    (s, x) => s + x.normalizedWeight * (x.probability - expectedProb) ** 2,
    0,
  );
  const stdDev = Math.sqrt(Math.max(0, variance));

  // If a scenario is explicitly confirmed with dominant weight, sensitivity drops accordingly
  const hasConfirmed = scenarios.some((s) => s.confirmed && s.normalizedWeight >= 0.85);
  const sensitivityIndex = hasConfirmed
    ? round(Math.min(0.25, spread / 0.25))
    : round(Math.min(1, spread / 0.22));

  let edgeSurvivalRate: number | null = null;
  let worstCaseEv: number | null = null;
  if (odds !== null) {
    edgeSurvivalRate = round(
      scenarios.reduce((sum, s) => sum + (s.hasPositiveEdge ? s.normalizedWeight : 0), 0),
    );
    worstCaseEv = round(minProb * odds - 1);
  }

  const fragilePick =
    spread > maxAcceptableSpread
    || (edgeSurvivalRate !== null && edgeSurvivalRate < minEdgeSurvivalRate);
  const blockRecommendation =
    !hasConfirmed
    && (spread >= maxFragileSpread || (edgeSurvivalRate !== null && edgeSurvivalRate < 0.45));

  const recommendation = blockRecommendation
    ? `Bloqueado por fragilidade de cenário (amplitude ${(spread * 100).toFixed(1)} pp${edgeSurvivalRate !== null ? `, edge sobrevive em ${(edgeSurvivalRate * 100).toFixed(0)}% dos cenários` : ""}).`
    : fragilePick
      ? `Previsão sensível a informação não confirmada (amplitude ${(spread * 100).toFixed(1)} pp): aguardar confirmação ou reduzir stake.`
      : `Previsão robusta entre cenários (amplitude ${(spread * 100).toFixed(1)} pp).`;

  return {
    scenarios,
    expectedProb: round(expectedProb),
    minProb: round(minProb),
    maxProb: round(maxProb),
    spread: round(spread),
    stdDev: round(stdDev),
    sensitivityIndex,
    edgeSurvivalRate,
    worstCaseEv,
    fragilePick,
    blockRecommendation,
    recommendation,
  };
}

function xNum(v: number): number {
  return Number.isFinite(v) ? v : 0.5;
}
