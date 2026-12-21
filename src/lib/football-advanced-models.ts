// Pure football modeling helpers (Dixon-Coles compatible, ZERO invented data).
// Every model returns explicit availability flags when required inputs are absent.

export type OptionalMetricResult<T> =
  | { available: true; value: T }
  | { available: false; reason: string };

/** Separates non-penalty xG (open play) from penalty xG (~0.78 per penalty awarded). */
export function computeNpxgAdjustedRate(input: {
  totalXg?: number | null;
  penalties?: number | null;
  minutesPlayed?: number | null;
  xgPerPenalty?: number;
}): OptionalMetricResult<{ npxg: number; npxgPer90: number; penaltySharePct: number }> {
  if (typeof input.totalXg !== "number" || !Number.isFinite(input.totalXg) || input.totalXg < 0) {
    return { available: false, reason: "xG total indisponível." };
  }
  const minutes = input.minutesPlayed ?? 90;
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return { available: false, reason: "Minutos jogados inválidos." };
  }
  const penalties = typeof input.penalties === "number" && input.penalties > 0 ? input.penalties : 0;
  const xgPerPen = input.xgPerPenalty ?? 0.78;
  const penXg = penalties * xgPerPen;
  const npxg = Math.max(0, input.totalXg - penXg);
  const npxgPer90 = (npxg / minutes) * 90;
  const penaltySharePct = input.totalXg > 0 ? Math.min(100, (Math.min(input.totalXg, penXg) / input.totalXg) * 100) : 0;
  return {
    available: true,
    value: {
      npxg: Number(npxg.toFixed(3)),
      npxgPer90: Number(npxgPer90.toFixed(3)),
      penaltySharePct: Number(penaltySharePct.toFixed(1)),
    },
  };
}

/** Goalkeeper shot-stopping dependence (PSxG - goals allowed) adjusted when backup starts. */
export function computeGoalkeeperDependenceIndex(input: {
  psxgAllowed?: number | null;
  goalsAllowed?: number | null;
  shotsFaced?: number | null;
  starterChanged?: boolean;
  priorStrength?: number;
}): OptionalMetricResult<{
  rawPrevented: number;
  shrunkPreventedPerMatch: number;
  expectedGoalsAdjustmentFactor: number;
}> {
  if (
    typeof input.psxgAllowed !== "number" ||
    typeof input.goalsAllowed !== "number" ||
    !Number.isFinite(input.psxgAllowed) ||
    !Number.isFinite(input.goalsAllowed)
  ) {
    return { available: false, reason: "Dados de PSxG indisponíveis." };
  }
  const shots = typeof input.shotsFaced === "number" && input.shotsFaced > 0 ? input.shotsFaced : 0;
  const prior = Math.max(20, input.priorStrength ?? 60);
  const rawPrevented = input.psxgAllowed - input.goalsAllowed;
  const shrinkageWeight = shots / (shots + prior);
  const baseFactor = input.starterChanged ? 0.25 : 1;
  const shrunk = rawPrevented * shrinkageWeight * baseFactor;
  // Mild multiplicative adjustment bounded to [0.90, 1.12]
  const expectedGoalsAdjustmentFactor = Math.min(1.12, Math.max(0.9, 1 - shrunk * 0.02));
  return {
    available: true,
    value: {
      rawPrevented: Number(rawPrevented.toFixed(3)),
      shrunkPreventedPerMatch: Number((shrunk / Math.max(1, shots / 4)).toFixed(4)),
      expectedGoalsAdjustmentFactor: Number(expectedGoalsAdjustmentFactor.toFixed(4)),
    },
  };
}

/** Combines open-play and set-piece scoring intensities as independent Poisson processes. */
export function computeSetPieceSplitRates(input: {
  openPlayXgPer90?: number | null;
  setPieceXgPer90?: number | null;
  opponentSetPieceConcededFactor?: number | null;
}): OptionalMetricResult<{
  openPlayLambda: number;
  setPieceLambda: number;
  totalLambda: number;
  setPieceSharePct: number;
}> {
  if (
    typeof input.openPlayXgPer90 !== "number" ||
    typeof input.setPieceXgPer90 !== "number" ||
    !Number.isFinite(input.openPlayXgPer90) ||
    !Number.isFinite(input.setPieceXgPer90) ||
    input.openPlayXgPer90 < 0 ||
    input.setPieceXgPer90 < 0
  ) {
    return { available: false, reason: "Separação bolas paradas vs jogo corrido indisponível." };
  }
  const defFactor =
    typeof input.opponentSetPieceConcededFactor === "number" &&
    Number.isFinite(input.opponentSetPieceConcededFactor) &&
    input.opponentSetPieceConcededFactor > 0
      ? Math.min(1.5, Math.max(0.6, input.opponentSetPieceConcededFactor))
      : 1;
  const openPlayLambda = input.openPlayXgPer90;
  const setPieceLambda = input.setPieceXgPer90 * defFactor;
  const totalLambda = openPlayLambda + setPieceLambda;
  return {
    available: true,
    value: {
      openPlayLambda: Number(openPlayLambda.toFixed(3)),
      setPieceLambda: Number(setPieceLambda.toFixed(3)),
      totalLambda: Number(totalLambda.toFixed(3)),
      setPieceSharePct: totalLambda > 0 ? Number(((setPieceLambda / totalLambda) * 100).toFixed(1)) : 0,
    },
  };
}

/** Rest days and fixture congestion multiplier (gentle, empirically bounded). */
export function computeRestAndCongestionFactor(input: {
  daysSinceLastMatch?: number | null;
  matchesInLast14Days?: number | null;
}): OptionalMetricResult<{ multiplier: number; label: string }> {
  if (
    typeof input.daysSinceLastMatch !== "number" ||
    !Number.isFinite(input.daysSinceLastMatch) ||
    input.daysSinceLastMatch < 0
  ) {
    return { available: false, reason: "Dias de descanso indisponíveis." };
  }
  let mult = 1;
  let label = "Descanso normal";
  if (input.daysSinceLastMatch <= 2) {
    mult -= 0.05;
    label = "Recuperação curta (≤2d)";
  } else if (input.daysSinceLastMatch === 3) {
    mult -= 0.025;
    label = "Recuperação apertada (3d)";
  } else if (input.daysSinceLastMatch >= 10) {
    mult -= 0.01;
    label = "Possível falta de ritmo (≥10d)";
  }
  const congestion = input.matchesInLast14Days ?? 0;
  if (Number.isFinite(congestion) && congestion >= 4) {
    mult -= 0.03;
    label = "Congestão de calendário (≥4 jogos/14d)";
  }
  return {
    available: true,
    value: {
      multiplier: Number(Math.min(1.02, Math.max(0.9, mult)).toFixed(4)),
      label,
    },
  };
}

/** Exponential time-decay weighted form score per league (decay calibrated by half-life in days). */
export function computeLeagueDecayForm(
  matches: Array<{ daysAgo: number; points: number }>,
  halfLifeDays = 60
): OptionalMetricResult<{ weightedPointsPerMatch: number; effectiveSampleSize: number }> {
  if (!Array.isArray(matches) || matches.length === 0) {
    return { available: false, reason: "Sem jogos históricos para forma com decay." };
  }
  const safeHalfLife = Math.max(7, halfLifeDays);
  const lambda = Math.log(2) / safeHalfLife;
  let wSum = 0;
  let w2Sum = 0;
  let wpSum = 0;
  for (const m of matches) {
    if (!Number.isFinite(m.daysAgo) || m.daysAgo < 0 || !Number.isFinite(m.points)) continue;
    const w = Math.exp(-lambda * m.daysAgo);
    wSum += w;
    w2Sum += w * w;
    wpSum += w * m.points;
  }
  if (wSum <= 0) return { available: false, reason: "Amostra inválida." };
  const effectiveSampleSize = w2Sum > 0 ? (wSum * wSum) / w2Sum : 0;
  return {
    available: true,
    value: {
      weightedPointsPerMatch: Number((wpSum / wSum).toFixed(4)),
      effectiveSampleSize: Number(effectiveSampleSize.toFixed(1)),
    },
  };
}

/** Empirical Bayes shrunk home advantage specific to a competition and season. */
export function computeHomeAdvantageByLeague(input: {
  homeGoalDiffTotal: number;
  matchesCount: number;
  globalPriorDiff?: number;
  priorMatches?: number;
}): { homeGoalAdvantage: number; weightOnLeague: number } {
  const globalPrior = input.globalPriorDiff ?? 0.28;
  const priorMatches = Math.max(20, input.priorMatches ?? 80);
  const n = Math.max(0, Number.isFinite(input.matchesCount) ? input.matchesCount : 0);
  const obsMean = n > 0 ? input.homeGoalDiffTotal / n : globalPrior;
  const weightOnLeague = n / (n + priorMatches);
  const shrunk = weightOnLeague * obsMean + (1 - weightOnLeague) * globalPrior;
  return {
    homeGoalAdvantage: Number(shrunk.toFixed(4)),
    weightOnLeague: Number(weightOnLeague.toFixed(4)),
  };
}
