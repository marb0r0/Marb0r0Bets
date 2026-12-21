// Exact bivariate Poisson / Dixon-Coles market dependency & joint probability model.
// Prevents treating correlated markets (1X2, Over 1.5, Over 2.5, BTTS) as independent signals
// and computes exact joint probabilities for same-match combinations / parlays.
// Pure browser + Node 22 TypeScript module.

export type CanonicalMarketKey =
  | "1"
  | "X"
  | "2"
  | "1X"
  | "X2"
  | "12"
  | "O1.5"
  | "U1.5"
  | "O2.5"
  | "U2.5"
  | "O3.5"
  | "U3.5"
  | "BTTS_YES"
  | "BTTS_NO"
  | "HOME_O1.5"
  | "AWAY_O1.5";

export interface ScoreMatrix {
  maxGoals: number;
  lambdaHome: number;
  lambdaAway: number;
  rho: number;
  probs: number[][]; // probs[home][away]
}

export interface MarketEdgeSignal {
  matchId: string;
  market: CanonicalMarketKey;
  modelProb: number;
  odds: number;
  edge: number; // modelProb * odds - 1
}

export interface MarketPairDependency {
  marketA: CanonicalMarketKey;
  marketB: CanonicalMarketKey;
  probA: number;
  probB: number;
  jointProb: number;
  independentProb: number;
  /** Ratio P(A∩B) / (P(A)*P(B)); 0 = mutually exclusive, 1 = independent, >1 = positive */
  lift: number;
  /** Phi / Pearson correlation coefficient (-1..+1) */
  correlation: number;
  relationship: "mutually_exclusive" | "negative" | "independent" | "positive" | "strong_positive";
}

export interface DeduplicatedSignalsReport {
  kept: MarketEdgeSignal[];
  suppressed: Array<{
    signal: MarketEdgeSignal;
    correlatedWith: CanonicalMarketKey;
    correlation: number;
    reason: string;
  }>;
  effectiveIndependentSignals: number;
}

export interface SameMatchComboReport {
  markets: CanonicalMarketKey[];
  exactJointProb: number;
  naiveIndependentProb: number;
  correlationRatio: number;
  mutuallyExclusive: boolean;
  fairComboOdds: number | null;
  warning: string | null;
}

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let logFact = 0;
  for (let i = 2; i <= k; i += 1) logFact += Math.log(i);
  return Math.exp(k * Math.log(lambda) - lambda - logFact);
}

function dixonColesTau(h: number, a: number, lh: number, la: number, rho: number): number {
  if (h === 0 && a === 0) return Math.max(0, 1 - lh * la * rho);
  if (h === 0 && a === 1) return Math.max(0, 1 + lh * rho);
  if (h === 1 && a === 0) return Math.max(0, 1 + la * rho);
  if (h === 1 && a === 1) return Math.max(0, 1 - rho);
  return 1;
}

export function buildScoreMatrix(
  lambdaHome: number,
  lambdaAway: number,
  options: { rho?: number; maxGoals?: number } = {},
): ScoreMatrix {
  const lh = Math.max(0.05, Number.isFinite(lambdaHome) ? lambdaHome : 1.35);
  const la = Math.max(0.05, Number.isFinite(lambdaAway) ? lambdaAway : 1.15);
  const rho = Math.max(-0.25, Math.min(0.25, options.rho ?? -0.06));
  const maxGoals = Math.max(6, Math.min(12, Math.floor(options.maxGoals ?? 10)));

  const probs: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    const row: number[] = [];
    const ph = poissonPmf(h, lh);
    for (let a = 0; a <= maxGoals; a += 1) {
      const pa = poissonPmf(a, la);
      const cell = ph * pa * dixonColesTau(h, a, lh, la, rho);
      row.push(cell);
      sum += cell;
    }
    probs.push(row);
  }

  if (sum > 0) {
    for (let h = 0; h <= maxGoals; h += 1) {
      for (let a = 0; a <= maxGoals; a += 1) {
        probs[h][a] /= sum;
      }
    }
  }

  return { maxGoals, lambdaHome: lh, lambdaAway: la, rho, probs };
}

export function matchesMarketEvent(market: CanonicalMarketKey, home: number, away: number): boolean {
  const total = home + away;
  switch (market) {
    case "1":
      return home > away;
    case "X":
      return home === away;
    case "2":
      return away > home;
    case "1X":
      return home >= away;
    case "X2":
      return away >= home;
    case "12":
      return home !== away;
    case "O1.5":
      return total >= 2;
    case "U1.5":
      return total <= 1;
    case "O2.5":
      return total >= 3;
    case "U2.5":
      return total <= 2;
    case "O3.5":
      return total >= 4;
    case "U3.5":
      return total <= 3;
    case "BTTS_YES":
      return home >= 1 && away >= 1;
    case "BTTS_NO":
      return home === 0 || away === 0;
    case "HOME_O1.5":
      return home >= 2;
    case "AWAY_O1.5":
      return away >= 2;
  }
}

export function evaluateMarketProbability(matrix: ScoreMatrix, market: CanonicalMarketKey): number {
  let p = 0;
  for (let h = 0; h <= matrix.maxGoals; h += 1) {
    for (let a = 0; a <= matrix.maxGoals; a += 1) {
      if (matchesMarketEvent(market, h, a)) p += matrix.probs[h][a];
    }
  }
  return round(p, 5);
}

export function computeMarketPairDependency(
  matrix: ScoreMatrix,
  marketA: CanonicalMarketKey,
  marketB: CanonicalMarketKey,
): MarketPairDependency {
  let pA = 0;
  let pB = 0;
  let pAB = 0;
  for (let h = 0; h <= matrix.maxGoals; h += 1) {
    for (let a = 0; a <= matrix.maxGoals; a += 1) {
      const cell = matrix.probs[h][a];
      const inA = matchesMarketEvent(marketA, h, a);
      const inB = matchesMarketEvent(marketB, h, a);
      if (inA) pA += cell;
      if (inB) pB += cell;
      if (inA && inB) pAB += cell;
    }
  }

  const independentProb = pA * pB;
  const denom = Math.sqrt(Math.max(1e-12, pA * (1 - pA) * pB * (1 - pB)));
  const correlation = denom > 1e-9 ? (pAB - independentProb) / denom : 0;
  const lift = independentProb > 1e-9 ? pAB / independentProb : 0;

  let relationship: MarketPairDependency["relationship"] = "independent";
  if (pAB <= 1e-9) relationship = "mutually_exclusive";
  else if (correlation >= 0.45) relationship = "strong_positive";
  else if (correlation >= 0.12) relationship = "positive";
  else if (correlation <= -0.12) relationship = "negative";

  return {
    marketA,
    marketB,
    probA: round(pA, 5),
    probB: round(pB, 5),
    jointProb: round(pAB, 5),
    independentProb: round(independentProb, 5),
    lift: round(lift, 4),
    correlation: round(correlation, 4),
    relationship,
  };
}

/**
 * Evaluates exact joint probability for a same-match combination (parlay / bet builder),
 * avoiding the naive `p1 * p2 * 0.8` fallacy.
 */
export function evaluateSameMatchCombination(
  matrix: ScoreMatrix,
  markets: CanonicalMarketKey[],
): SameMatchComboReport {
  if (markets.length === 0) {
    return {
      markets: [],
      exactJointProb: 0,
      naiveIndependentProb: 0,
      correlationRatio: 0,
      mutuallyExclusive: false,
      fairComboOdds: null,
      warning: null,
    };
  }

  let exactJointProb = 0;
  for (let h = 0; h <= matrix.maxGoals; h += 1) {
    for (let a = 0; a <= matrix.maxGoals; a += 1) {
      if (markets.every((m) => matchesMarketEvent(m, h, a))) {
        exactJointProb += matrix.probs[h][a];
      }
    }
  }

  const naiveIndependentProb = markets.reduce(
    (acc, m) => acc * evaluateMarketProbability(matrix, m),
    1,
  );
  const correlationRatio = naiveIndependentProb > 1e-9 ? exactJointProb / naiveIndependentProb : 0;
  const mutuallyExclusive = exactJointProb <= 1e-9;
  const fairComboOdds = mutuallyExclusive ? null : round(1 / exactJointProb, 3);

  let warning: string | null = null;
  if (mutuallyExclusive) {
    warning = "Combinação impossível: os mercados selecionados são mutuamente exclusivos.";
  } else if (correlationRatio > 1.15) {
    warning = `Correlação positiva forte (${(correlationRatio * 100 - 100).toFixed(0)}% acima do produto independente).`;
  } else if (correlationRatio < 0.85) {
    warning = `Correlação negativa forte (${(100 - correlationRatio * 100).toFixed(0)}% abaixo do produto independente).`;
  }

  return {
    markets: [...markets],
    exactJointProb: round(exactJointProb, 5),
    naiveIndependentProb: round(naiveIndependentProb, 5),
    correlationRatio: round(correlationRatio, 4),
    mutuallyExclusive,
    fairComboOdds,
    warning,
  };
}

/**
 * Prevents double-counting correlated market signals on the same match as independent bets.
 */
export function deduplicateCorrelatedSignals(
  matrix: ScoreMatrix,
  signals: MarketEdgeSignal[],
  maxAbsCorrelation = 0.45,
): DeduplicatedSignalsReport {
  const sorted = [...signals].sort((a, b) => b.edge - a.edge);
  const kept: MarketEdgeSignal[] = [];
  const suppressed: DeduplicatedSignalsReport["suppressed"] = [];

  for (const candidate of sorted) {
    let blockedBy: { market: CanonicalMarketKey; corr: number } | null = null;
    for (const existing of kept) {
      if (existing.matchId !== candidate.matchId) continue;
      const dep = computeMarketPairDependency(matrix, existing.market, candidate.market);
      if (Math.abs(dep.correlation) >= maxAbsCorrelation || dep.relationship === "mutually_exclusive") {
        blockedBy = { market: existing.market, corr: dep.correlation };
        break;
      }
    }
    if (blockedBy) {
      suppressed.push({
        signal: candidate,
        correlatedWith: blockedBy.market,
        correlation: blockedBy.corr,
        reason: `Correlacionado com ${blockedBy.market} (r=${blockedBy.corr.toFixed(2)}); evita dupla contagem do mesmo sinal.`,
      });
    } else {
      kept.push(candidate);
    }
  }

  // Approximate effective independent signals using eigenvalue-like 1 / (1 + avg|r|)
  let sumAbsCorr = 0;
  let pairCount = 0;
  for (let i = 0; i < kept.length; i += 1) {
    for (let j = i + 1; j < kept.length; j += 1) {
      if (kept[i].matchId !== kept[j].matchId) continue;
      sumAbsCorr += Math.abs(computeMarketPairDependency(matrix, kept[i].market, kept[j].market).correlation);
      pairCount += 1;
    }
  }
  const avgCorr = pairCount > 0 ? sumAbsCorr / pairCount : 0;
  const effectiveIndependentSignals = kept.length > 0
    ? round(kept.length / (1 + avgCorr * Math.max(0, kept.length - 1)), 2)
    : 0;

  return { kept, suppressed, effectiveIndependentSignals };
}
