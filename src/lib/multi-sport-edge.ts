/**
 * Quantitative multi-sport edge, rest/fatigue adjustment, exact Tennis Markov
 * set-to-match conversion, calibrated spread-to-moneyline mapping, and
 * sport-specific value gating.
 *
 * Pure functions — zero network side effects, Node 22 strip-types compatible.
 */

import type { OtherSport } from "./multi-sport.ts";

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

/** Standard Gaussian CDF approximation (Abramowitz & Stegun 7.1.26, max err < 1.5e-7). */
export function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

/** Empirical scoring-margin standard deviation per sport (points/goals/runs). */
export const SPORT_MARGIN_STDDEV: Record<OtherSport, number> = {
  basketball: 12.0,
  "american-football": 13.8,
  hockey: 1.55,
  baseball: 2.85,
  tennis: 3.5,
  mma: 1.0,
  handball: 4.5,
  futsal: 2.6,
  cs2: 4.2,
};

/**
 * Converts a point/goal spread (e.g. homeSpread = -6.5 means home favored by 6.5)
 * into an implied win probability using the calibrated sport margin std-dev.
 */
export function spreadToWinProbability(
  homeSpread: number,
  sport: OtherSport
): number {
  if (!Number.isFinite(homeSpread)) {
    throw new RangeError("Spread inválido.");
  }
  const sigma = SPORT_MARGIN_STDDEV[sport] ?? 10;
  // Expected home margin = -homeSpread
  return clamp(normalCdf(-homeSpread / sigma), 0.01, 0.99);
}

/**
 * Exact Markov conversion from independent set win probability `pSet`
 * into Best-of-3 or Best-of-5 match win probability for Tennis / CS2 maps.
 */
export function tennisMatchProbFromSetProb(
  pSet: number,
  bestOf: 3 | 5 = 3
): number {
  if (!Number.isFinite(pSet) || pSet < 0 || pSet > 1) {
    throw new RangeError("Probabilidade por set deve estar entre 0 e 1.");
  }
  const p = pSet;
  const q = 1 - p;
  if (bestOf === 3) {
    return clamp(p * p * (1 + 2 * q), 0, 1);
  }
  return clamp(p * p * p * (1 + 3 * q + 6 * q * q), 0, 1);
}

/**
 * Exact CS2 series win probability conversion for BO1 / BO3 / BO5 formats
 * applying slight BO1 variance shrinkage toward 50%.
 */
export function cs2SeriesProbFromMapProb(
  pMap: number,
  format: "BO1" | "BO3" | "BO5" = "BO3"
): number {
  if (!Number.isFinite(pMap) || pMap < 0 || pMap > 1) {
    throw new RangeError("Probabilidade por mapa deve estar entre 0 e 1.");
  }
  if (format === "BO1") {
    // Shrink single-map upset risk slightly toward coin flip
    return clamp(0.5 + (pMap - 0.5) * 0.88, 0.05, 0.95);
  }
  return tennisMatchProbFromSetProb(pMap, format === "BO5" ? 5 : 3);
}

export type RestAdjustmentInput = {
  homeWinProb: number;
  sport: OtherSport;
  homeRestDays: number | null;
  awayRestDays: number | null;
  /** True if away team is traveling on a back-to-back night (NBA/NHL). */
  awayBackToBackRoad?: boolean;
  /** Optional minutes/sets fatigue load for tennis players (previous day > 180 min). */
  homeHeavyPreviousMatch?: boolean;
  awayHeavyPreviousMatch?: boolean;
};

export type RestAdjustmentResult = {
  adjustedHomeProb: number;
  adjustedAwayProb: number;
  deltaHomePp: number;
  note: string;
};

/**
 * Applies empirically grounded rest/back-to-back fatigue shifts in log-odds space
 * so probabilities always remain properly bounded in (0, 1).
 */
export function adjustMultiSportForRest(input: RestAdjustmentInput): RestAdjustmentResult {
  const baseP = clamp(input.homeWinProb, 0.02, 0.98);
  let logitShift = 0;
  const notes: string[] = [];

  const isHighLoad = input.sport === "basketball" || input.sport === "hockey" || input.sport === "handball";
  if (isHighLoad && input.homeRestDays !== null && input.awayRestDays !== null) {
    const restDiff = clamp(input.homeRestDays - input.awayRestDays, -4, 4);
    if (input.homeRestDays === 0 && input.awayRestDays >= 1) {
      logitShift -= 0.14;
      notes.push("Casa em Back-to-Back (−descanso)");
    } else if (input.awayRestDays === 0 && input.homeRestDays >= 1) {
      logitShift += input.awayBackToBackRoad ? 0.21 : 0.15;
      notes.push(input.awayBackToBackRoad ? "Fora em B2B com viagem" : "Fora em Back-to-Back");
    } else if (Math.abs(restDiff) >= 2) {
      logitShift += restDiff * 0.03;
      notes.push(`Diferencial de descanso (${restDiff > 0 ? "+" : ""}${restDiff}d)`);
    }
  }

  if (input.sport === "tennis") {
    if (input.homeHeavyPreviousMatch && !input.awayHeavyPreviousMatch) {
      logitShift -= 0.16;
      notes.push("Casa com carga pesada na véspera");
    } else if (input.awayHeavyPreviousMatch && !input.homeHeavyPreviousMatch) {
      logitShift += 0.16;
      notes.push("Fora com carga pesada na véspera");
    }
  }

  const baseLogit = Math.log(baseP / (1 - baseP));
  const adjustedHomeProb = clamp(1 / (1 + Math.exp(-(baseLogit + logitShift))), 0.02, 0.98);
  const deltaHomePp = +((adjustedHomeProb - baseP) * 100).toFixed(2);

  return {
    adjustedHomeProb: +adjustedHomeProb.toFixed(4),
    adjustedAwayProb: +(1 - adjustedHomeProb).toFixed(4),
    deltaHomePp,
    note: notes.length ? notes.join(" · ") : "Sem ajuste relevante de descanso.",
  };
}

export type MultiSportValueGateResult = {
  sport: OtherSport;
  modelProb: number;
  odds: number;
  fairOdds: number;
  edge: number;
  expectedValue: number;
  minRequiredEdge: number;
  verdict: "apostar" | "stake_reduzido" | "evitar";
  reason: string;
};

/** Variance-adjusted edge thresholds per sport to avoid chasing noisy signals. */
export const SPORT_MIN_EDGE: Record<OtherSport, number> = {
  basketball: 0.03,
  "american-football": 0.035,
  tennis: 0.035,
  handball: 0.04,
  futsal: 0.045,
  hockey: 0.045,
  baseball: 0.05,
  mma: 0.055,
  cs2: 0.05,
};

/**
 * Evaluates whether a multi-sport moneyline price clears sport-specific
 * variance gates and model-vs-market divergence limits.
 */
export function evaluateMultiSportValueGate(
  sport: OtherSport,
  modelProb: number,
  decimalOdds: number,
  options: { marketFairProb?: number; familyQuorum?: number; maxDivergence?: number } = {}
): MultiSportValueGateResult {
  const p = clamp(modelProb, 0.01, 0.99);
  const odds = Math.max(1.01, decimalOdds);
  const fairOdds = +(1 / p).toFixed(2);
  const ref = options.marketFairProb ?? 1 / odds;
  const edge = +(p - ref).toFixed(4);
  const ev = +(p * odds - 1).toFixed(4);
  const minRequiredEdge = SPORT_MIN_EDGE[sport] ?? 0.04;
  const maxDivergence = options.maxDivergence ?? 0.14;

  if (Math.abs(p - ref) > maxDivergence) {
    return {
      sport,
      modelProb: +p.toFixed(4),
      odds,
      fairOdds,
      edge,
      expectedValue: ev,
      minRequiredEdge,
      verdict: "evitar",
      reason: `Divergência extrema (${(Math.abs(p - ref) * 100).toFixed(1)} pp) — confirmar baixas/alinhamentos.`,
    };
  }

  if (ev <= 0 || edge < minRequiredEdge) {
    return {
      sport,
      modelProb: +p.toFixed(4),
      odds,
      fairOdds,
      edge,
      expectedValue: ev,
      minRequiredEdge,
      verdict: "evitar",
      reason: `Edge ${(edge * 100).toFixed(1)}% abaixo do limiar de ${(minRequiredEdge * 100).toFixed(1)}% para ${sport}.`,
    };
  }

  if (options.familyQuorum !== undefined && options.familyQuorum < 3) {
    return {
      sport,
      modelProb: +p.toFixed(4),
      odds,
      fairOdds,
      edge,
      expectedValue: ev,
      minRequiredEdge,
      verdict: "stake_reduzido",
      reason: `Valor positivo (+${(ev * 100).toFixed(1)}% EV) mas quórum baixo (${options.familyQuorum}/6 famílias).`,
    };
  }

  return {
    sport,
    modelProb: +p.toFixed(4),
    odds,
    fairOdds,
    edge,
    expectedValue: ev,
    minRequiredEdge,
    verdict: edge >= minRequiredEdge + 0.02 ? "apostar" : "stake_reduzido",
    reason: `Edge líquido (+${(edge * 100).toFixed(1)} pp) e EV +${(ev * 100).toFixed(1)}% validados para ${sport}.`,
  };
}
