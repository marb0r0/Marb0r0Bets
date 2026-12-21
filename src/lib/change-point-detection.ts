// Automatic change-point detection for team behavioral shifts across a season:
// offensive/defensive tempo, recent vs historical gap, finishing efficiency,
// structural events (new coach, prolonged injury, lineup overhaul), and strength reassessment.
// Pure browser + Node 22 TypeScript module.

export interface TeamMatchObservation {
  date: string;
  goalsFor: number;
  goalsAgainst: number;
  xgFor?: number | null;
  xgAgainst?: number | null;
  /** Optional known structural shock on or just before this match */
  coachChanged?: boolean;
  majorInjury?: boolean;
  tacticalShift?: boolean;
}

export interface MetricShiftDetection {
  metric: "attack_tempo" | "defense_tempo" | "finishing_efficiency";
  historicalMean: number;
  recentMean: number;
  delta: number;
  zScore: number;
  changePointIndex: number | null;
  changePointDate: string | null;
  shifted: boolean;
  direction: "up" | "down" | "stable";
}

export interface TeamChangePointReport {
  team: string;
  sampleSize: number;
  recentWindow: number;
  changePointDetected: boolean;
  structuralEvents: string[];
  attackShift: MetricShiftDetection;
  defenseShift: MetricShiftDetection;
  finishingShift: MetricShiftDetection;
  /** Suggested index from which historical data best represents current team identity */
  effectiveStartIndex: number;
  /** Suggested exponential decay factor (lower = forget older matches faster) */
  recommendedDecayFactor: number;
  /** Reassessed effective attack / defense rates (blending post-change-point regime) */
  reassessedAttackRate: number;
  reassessedDefenseRate: number;
  /** Warning flag telling models not to rely blindly on full-season averages */
  historicalDiscountApplied: number; // 0..0.85
  summary: string;
}

function round(v: number, digits = 3): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function variance(values: number[], mu: number): number {
  if (values.length < 2) return 0.01;
  return values.reduce((s, v) => s + (v - mu) ** 2, 0) / (values.length - 1);
}

/**
 * Finds the split index that maximizes standardized mean shift (with min segment size 4)
 * combined with a Welch-style z-score test.
 */
function detectSeriesShift(
  metric: MetricShiftDetection["metric"],
  dates: string[],
  series: number[],
  recentWindow: number,
  zThreshold: number,
): MetricShiftDetection {
  const n = series.length;
  if (n < 8) {
    const overall = mean(series);
    return {
      metric,
      historicalMean: round(overall),
      recentMean: round(overall),
      delta: 0,
      zScore: 0,
      changePointIndex: null,
      changePointDate: null,
      shifted: false,
      direction: "stable",
    };
  }

  let bestZ = 0;
  let bestIdx: number | null = null;
  let bestHistMean = 0;
  let bestRecMean = 0;
  const minSeg = 4;

  for (let split = minSeg; split <= n - minSeg; split += 1) {
    const hist = series.slice(0, split);
    const rec = series.slice(split);
    const muH = mean(hist);
    const muR = mean(rec);
    const varH = Math.max(0.04, variance(hist, muH));
    const varR = Math.max(0.04, variance(rec, muR));
    const se = Math.sqrt(varH / hist.length + varR / rec.length);
    const z = se > 1e-6 ? (muR - muH) / se : 0;
    if (Math.abs(z) > Math.abs(bestZ)) {
      bestZ = z;
      bestIdx = split;
      bestHistMean = muH;
      bestRecMean = muR;
    }
  }

  // Also check explicit recentWindow vs preceding matches
  const rw = Math.min(recentWindow, Math.floor(n / 2));
  const recentSlice = series.slice(n - rw);
  const priorSlice = series.slice(0, n - rw);
  const muP = mean(priorSlice);
  const muW = mean(recentSlice);
  const seW = Math.sqrt(Math.max(0.04, variance(priorSlice, muP)) / priorSlice.length + Math.max(0.04, variance(recentSlice, muW)) / recentSlice.length);
  const zW = seW > 1e-6 ? (muW - muP) / seW : 0;

  const useWindow = Math.abs(zW) > Math.abs(bestZ);
  const finalZ = useWindow ? zW : bestZ;
  const finalIdx = useWindow ? n - rw : bestIdx;
  const finalHist = useWindow ? muP : bestHistMean;
  const finalRec = useWindow ? muW : bestRecMean;
  const shifted = Math.abs(finalZ) >= zThreshold && Math.abs(finalRec - finalHist) >= 0.35;

  const direction: MetricShiftDetection["direction"] = !shifted
    ? "stable"
    : finalRec > finalHist
      ? "up"
      : "down";

  return {
    metric,
    historicalMean: round(finalHist),
    recentMean: round(finalRec),
    delta: round(finalRec - finalHist),
    zScore: round(finalZ, 2),
    changePointIndex: shifted && finalIdx !== null ? finalIdx : null,
    changePointDate: shifted && finalIdx !== null ? dates[finalIdx] ?? null : null,
    shifted,
    direction,
  };
}

export function detectTeamChangePoints(
  team: string,
  rawObservations: TeamMatchObservation[],
  options: { recentWindow?: number; zThreshold?: number } = {},
): TeamChangePointReport {
  const recentWindow = Math.max(4, Math.floor(options.recentWindow ?? 6));
  const zThreshold = options.zThreshold ?? 1.95;

  const observations = [...rawObservations].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const dates = observations.map((o) => o.date);

  const attackSeries = observations.map((o) =>
    typeof o.xgFor === "number" && Number.isFinite(o.xgFor) ? o.xgFor : o.goalsFor,
  );
  const defenseSeries = observations.map((o) =>
    typeof o.xgAgainst === "number" && Number.isFinite(o.xgAgainst) ? o.xgAgainst : o.goalsAgainst,
  );
  const finishingSeries = observations.map((o) => {
    const xg = typeof o.xgFor === "number" && Number.isFinite(o.xgFor) ? o.xgFor : o.goalsFor;
    return o.goalsFor - xg;
  });

  const attackShift = detectSeriesShift("attack_tempo", dates, attackSeries, recentWindow, zThreshold);
  const defenseShift = detectSeriesShift("defense_tempo", dates, defenseSeries, recentWindow, zThreshold);
  const finishingShift = detectSeriesShift("finishing_efficiency", dates, finishingSeries, recentWindow, zThreshold);

  const structuralEvents: string[] = [];
  let latestEventIdx: number | null = null;
  for (let i = 0; i < observations.length; i += 1) {
    const o = observations[i];
    if (o.coachChanged) {
      structuralEvents.push(`Mudança de treinador (${o.date.slice(0, 10)})`);
      latestEventIdx = i;
    }
    if (o.majorInjury) {
      structuralEvents.push(`Lesão relevante (${o.date.slice(0, 10)})`);
      latestEventIdx = i;
    }
    if (o.tacticalShift) {
      structuralEvents.push(`Alteração tática (${o.date.slice(0, 10)})`);
      latestEventIdx = i;
    }
  }

  const detectedIndices = [
    attackShift.changePointIndex,
    defenseShift.changePointIndex,
    finishingShift.changePointIndex,
    latestEventIdx,
  ].filter((x): x is number => typeof x === "number" && x > 0);

  const changePointDetected = detectedIndices.length > 0;
  // Pick the most recent structural shift as effective regime start
  const effectiveStartIndex = changePointDetected ? Math.max(...detectedIndices) : 0;

  const postSlice = observations.slice(effectiveStartIndex);
  const allAttack = mean(attackSeries);
  const allDefense = mean(defenseSeries);

  const postAttack = mean(attackSeries.slice(effectiveStartIndex));
  const postDefense = mean(defenseSeries.slice(effectiveStartIndex));

  // Empirical Bayes shrinkage so very short post-change segments don't overreact
  const priorWeight = 3;
  const postWeight = postSlice.length;
  const reassessedAttackRate = changePointDetected
    ? round((postAttack * postWeight + allAttack * priorWeight) / (postWeight + priorWeight))
    : round(allAttack);
  const reassessedDefenseRate = changePointDetected
    ? round((postDefense * postWeight + allDefense * priorWeight) / (postWeight + priorWeight))
    : round(allDefense);

  const shiftedCount =
    (attackShift.shifted ? 1 : 0)
    + (defenseShift.shifted ? 1 : 0)
    + (finishingShift.shifted ? 1 : 0);

  const historicalDiscountApplied = changePointDetected
    ? round(Math.min(0.85, 0.35 + shiftedCount * 0.15 + (structuralEvents.length > 0 ? 0.15 : 0)), 2)
    : 0;

  const recommendedDecayFactor = changePointDetected
    ? round(Math.max(0.72, 0.9 - shiftedCount * 0.05), 2)
    : 0.95;

  const summary = changePointDetected
    ? `Mudança estrutural detetada para ${team}: ataque ${attackShift.direction}, defesa ${defenseShift.direction}, finalização ${finishingShift.direction}. Histórico antigo descontado em ${Math.round(historicalDiscountApplied * 100)}%.`
    : `Sem mudança estrutural significativa detetada para ${team}. Identidade da época estável.`;

  return {
    team,
    sampleSize: observations.length,
    recentWindow,
    changePointDetected,
    structuralEvents,
    attackShift,
    defenseShift,
    finishingShift,
    effectiveStartIndex,
    recommendedDecayFactor,
    reassessedAttackRate,
    reassessedDefenseRate,
    historicalDiscountApplied,
    summary,
  };
}
