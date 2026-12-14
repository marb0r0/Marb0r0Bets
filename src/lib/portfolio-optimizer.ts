export type PortfolioCandidate = {
  id: string;
  matchId: string;
  league: string;
  kickoff?: string;
  label?: string;
  probability: number;
  odds: number;
  maxStakePct?: number;
};

export type PortfolioOptimizerConfig = {
  kellyFraction?: number;
  maxSingleStakePct?: number;
  maxTotalExposurePct?: number;
  sameMatchCorr?: number;
  sameLeagueCorr?: number;
  sameTimeWindowCorr?: number;
  ruinDrawdownThreshold?: number;
};

export type PortfolioAllocation = {
  id: string;
  matchId: string;
  league: string;
  label: string;
  probability: number;
  odds: number;
  expectedValue: number;
  standaloneQuarterKellyPct: number;
  recommendedWeightPct: number;
  diversificationDiscountPct: number;
  marginalRiskContribution: number;
};

export type PortfolioCorrelationCluster = {
  key: string;
  kind: "same-match" | "same-league" | "same-window";
  label: string;
  count: number;
  combinedWeightPct: number;
  maxCorrelation: number;
};

export type PortfolioOptimizationResult = {
  allocations: PortfolioAllocation[];
  totalStakePct: number;
  standaloneTotalPct: number;
  expectedReturnPct: number;
  expectedGrowthPct: number;
  portfolioStdDevPct: number;
  sharpeRatio: number;
  effectiveIndependentBets: number;
  analyticalRiskOfRuin25Pct: number;
  correlationClusters: PortfolioCorrelationCluster[];
  concentrationWarning: string | null;
};

const DEFAULT_CONFIG: Required<PortfolioOptimizerConfig> = {
  kellyFraction: 0.25,
  maxSingleStakePct: 0.025,
  maxTotalExposurePct: 0.1,
  sameMatchCorr: 0.45,
  sameLeagueCorr: 0.22,
  sameTimeWindowCorr: 0.12,
  ruinDrawdownThreshold: 0.25,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function pairCorrelation(
  a: PortfolioCandidate,
  b: PortfolioCandidate,
  cfg: Required<PortfolioOptimizerConfig>
): number {
  if (a.matchId === b.matchId) return cfg.sameMatchCorr;
  if (normalizeText(a.league) === normalizeText(b.league) && a.league.trim().length > 0) {
    return cfg.sameLeagueCorr;
  }
  const ta = a.kickoff ? Date.parse(a.kickoff) : NaN;
  const tb = b.kickoff ? Date.parse(b.kickoff) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb) && Math.abs(ta - tb) <= 2 * 60 * 60 * 1000) {
    return cfg.sameTimeWindowCorr;
  }
  return 0;
}

/**
 * Exact Euclidean projection onto the box-constrained simplex:
 * { w in R^n : 0 <= w_i <= upper[i], sum(w_i) <= maxSum }.
 */
function projectBoxSimplex(v: number[], upper: number[], maxSum: number): number[] {
  const n = v.length;
  if (n === 0) return [];
  const clamped = v.map((val, i) => clamp(val, 0, Math.max(0, upper[i])));
  const total = clamped.reduce((acc, x) => acc + x, 0);
  if (total <= maxSum + 1e-12) return clamped;

  let lo = 0;
  let hi = Math.max(0, ...v);
  for (let iter = 0; iter < 48; iter++) {
    const mid = (lo + hi) / 2;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += clamp(v[i] - mid, 0, Math.max(0, upper[i]));
    }
    if (sum > maxSum) lo = mid;
    else hi = mid;
  }
  return v.map((val, i) => clamp(val - hi, 0, Math.max(0, upper[i])));
}

export function optimizeSimultaneousPortfolio(
  candidates: PortfolioCandidate[],
  config: PortfolioOptimizerConfig = {}
): PortfolioOptimizationResult {
  const cfg: Required<PortfolioOptimizerConfig> = { ...DEFAULT_CONFIG, ...config };
  const valid = candidates.filter(
    (c) =>
      Number.isFinite(c.probability) &&
      Number.isFinite(c.odds) &&
      c.probability > 0.01 &&
      c.probability < 0.99 &&
      c.odds > 1.01
  );

  if (valid.length === 0) {
    return {
      allocations: [],
      totalStakePct: 0,
      standaloneTotalPct: 0,
      expectedReturnPct: 0,
      expectedGrowthPct: 0,
      portfolioStdDevPct: 0,
      sharpeRatio: 0,
      effectiveIndependentBets: 0,
      analyticalRiskOfRuin25Pct: 0,
      correlationClusters: [],
      concentrationWarning: null,
    };
  }

  const n = valid.length;
  const probs = valid.map((c) => clamp(c.probability, 0.01, 0.99));
  const odds = valid.map((c) => Math.max(1.01, c.odds));
  const mu = probs.map((p, i) => p * odds[i] - 1);
  const b = odds.map((o) => o - 1);
  const sigma = probs.map((p, i) => Math.sqrt(p * (1 - p)) * odds[i]);

  const upperBounds = valid.map((c, i) => {
    if (mu[i] <= 0) return 0;
    const cap = Number.isFinite(c.maxStakePct) && (c.maxStakePct ?? 0) > 0
      ? Math.min(cfg.maxSingleStakePct, Number(c.maxStakePct))
      : cfg.maxSingleStakePct;
    return Math.max(0, cap);
  });

  const standaloneQuarter = valid.map((_, i) => {
    if (mu[i] <= 0) return 0;
    const raw = cfg.kellyFraction * (mu[i] / b[i]);
    return clamp(raw, 0, upperBounds[i]);
  });

  const corr: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const trueCov: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const optCov: number[][] = Array.from({ length: n }, () => Array(n).fill(0));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const rho = i === j ? 1 : pairCorrelation(valid[i], valid[j], cfg);
      corr[i][j] = rho;
      trueCov[i][j] = rho * sigma[i] * sigma[j];
      // Align diagonal optimization curvature with binary Kelly denominator (b_i),
      // while coupling off-diagonal entries by correlation across binary scales.
      optCov[i][j] =
        i === j
          ? Math.max(b[i], 1e-4)
          : rho * Math.sqrt(Math.max(b[i], 1e-4) * Math.max(b[j], 1e-4));
    }
  }

  // Projected gradient ascent maximizing:
  // J(w) = mu^T w - (1 / (2 * kellyFraction)) * w^T optCov w
  // subject to 0 <= w_i <= upperBounds[i], sum(w_i) <= maxTotalExposurePct.
  let w = projectBoxSimplex(standaloneQuarter, upperBounds, cfg.maxTotalExposurePct);
  const invKelly = 1 / Math.max(0.05, cfg.kellyFraction);

  // Estimate Lipschitz step size from Frobenius norm of Hessian (invKelly * optCov)
  let frobSq = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const h = invKelly * optCov[i][j];
      frobSq += h * h;
    }
  }
  const lipschitz = Math.max(1, Math.sqrt(frobSq));
  const stepSize = 0.85 / lipschitz;

  for (let iter = 0; iter < 220; iter++) {
    const grad = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (upperBounds[i] <= 0) {
        grad[i] = -1;
        continue;
      }
      let covDot = 0;
      for (let j = 0; j < n; j++) {
        covDot += optCov[i][j] * w[j];
      }
      grad[i] = mu[i] - invKelly * covDot;
    }
    const nextRaw = w.map((wi, i) => wi + stepSize * grad[i]);
    const next = projectBoxSimplex(nextRaw, upperBounds, cfg.maxTotalExposurePct);
    let maxDiff = 0;
    for (let i = 0; i < n; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(next[i] - w[i]));
    }
    w = next;
    if (maxDiff < 1e-8) break;
  }

  // Clean floating noise below 0.0001%
  w = w.map((wi) => (wi < 1e-6 ? 0 : Number(wi.toFixed(6))));

  const totalStakePct = w.reduce((acc, x) => acc + x, 0);
  const standaloneTotalPct = standaloneQuarter.reduce((acc, x) => acc + x, 0);
  const expectedReturnPct = w.reduce((acc, wi, i) => acc + wi * mu[i], 0);

  let portfolioVariance = 0;
  const marginalCov = new Array<number>(n).fill(0);
  let corrQuad = 0;
  for (let i = 0; i < n; i++) {
    let rowCov = 0;
    for (let j = 0; j < n; j++) {
      rowCov += trueCov[i][j] * w[j];
      corrQuad += w[i] * corr[i][j] * w[j];
    }
    marginalCov[i] = rowCov;
    portfolioVariance += w[i] * rowCov;
  }

  const portfolioStdDevPct = Math.sqrt(Math.max(0, portfolioVariance));
  const expectedGrowthPct = expectedReturnPct - 0.5 * portfolioVariance;
  const sharpeRatio = portfolioStdDevPct > 1e-9 ? expectedReturnPct / portfolioStdDevPct : 0;
  const effectiveIndependentBets =
    corrQuad > 1e-12 ? clamp((totalStakePct * totalStakePct) / corrQuad, 1, n) : 0;

  let analyticalRiskOfRuin25Pct = 0;
  if (totalStakePct > 1e-6 && portfolioVariance > 1e-12) {
    if (expectedReturnPct <= 0) {
      analyticalRiskOfRuin25Pct = 1;
    } else {
      const exponent = (-2 * expectedReturnPct * cfg.ruinDrawdownThreshold) / portfolioVariance;
      analyticalRiskOfRuin25Pct = clamp(Math.exp(exponent), 0, 1);
    }
  }

  const allocations: PortfolioAllocation[] = valid.map((c, i) => {
    const st = standaloneQuarter[i];
    const rec = w[i];
    const discountPct = st > 1e-6 ? clamp((st - rec) / st, 0, 1) : 0;
    const riskContrib =
      portfolioVariance > 1e-12 ? clamp((rec * marginalCov[i]) / portfolioVariance, 0, 1) : 0;
    return {
      id: c.id,
      matchId: c.matchId,
      league: c.league,
      label: c.label ?? c.matchId,
      probability: probs[i],
      odds: odds[i],
      expectedValue: Number(mu[i].toFixed(4)),
      standaloneQuarterKellyPct: Number(st.toFixed(5)),
      recommendedWeightPct: Number(rec.toFixed(5)),
      diversificationDiscountPct: Number(discountPct.toFixed(4)),
      marginalRiskContribution: Number(riskContrib.toFixed(4)),
    };
  });

  // Correlation clusters summary
  const clusterMap = new Map<string, PortfolioCorrelationCluster>();
  const activeIndices = valid
    .map((_, idx) => idx)
    .filter((idx) => w[idx] > 1e-5);

  const matchGroups = new Map<string, number[]>();
  const leagueGroups = new Map<string, number[]>();
  for (const idx of activeIndices) {
    const mKey = valid[idx].matchId;
    const lKey = normalizeText(valid[idx].league);
    matchGroups.set(mKey, [...(matchGroups.get(mKey) ?? []), idx]);
    if (lKey) leagueGroups.set(lKey, [...(leagueGroups.get(lKey) ?? []), idx]);
  }
  for (const [mKey, idxs] of matchGroups.entries()) {
    if (idxs.length >= 2) {
      const combined = idxs.reduce((acc, idx) => acc + w[idx], 0);
      clusterMap.set(`match:${mKey}`, {
        key: `match:${mKey}`,
        kind: "same-match",
        label: valid[idxs[0]].label?.split("·")[0]?.trim() || mKey,
        count: idxs.length,
        combinedWeightPct: Number(combined.toFixed(5)),
        maxCorrelation: cfg.sameMatchCorr,
      });
    }
  }
  for (const [lKey, idxs] of leagueGroups.entries()) {
    if (idxs.length >= 2) {
      const combined = idxs.reduce((acc, idx) => acc + w[idx], 0);
      clusterMap.set(`league:${lKey}`, {
        key: `league:${lKey}`,
        kind: "same-league",
        label: valid[idxs[0]].league,
        count: idxs.length,
        combinedWeightPct: Number(combined.toFixed(5)),
        maxCorrelation: cfg.sameLeagueCorr,
      });
    }
  }

  const correlationClusters = Array.from(clusterMap.values()).sort(
    (a, b) => b.combinedWeightPct - a.combinedWeightPct
  );

  const activeCount = activeIndices.length;
  let concentrationWarning: string | null = null;
  if (correlationClusters.some((c) => c.kind === "same-match")) {
    concentrationWarning =
      "Múltiplas pernas no mesmo jogo detetadas — pesos penalizados pela matriz de covariância (ρ=0,45).";
  } else if (activeCount >= 3 && effectiveIndependentBets < activeCount * 0.78) {
    concentrationWarning = `Concentração correlacionada: ${activeCount} entradas equivalem a ${effectiveIndependentBets.toFixed(1)} apostas independentes.`;
  } else if (standaloneTotalPct > cfg.maxTotalExposurePct + 1e-4) {
    concentrationWarning = `Exposição conjunta limitada ao teto de ${(cfg.maxTotalExposurePct * 100).toFixed(1)}% (vs ${(standaloneTotalPct * 100).toFixed(1)}% individual).`;
  }

  return {
    allocations,
    totalStakePct: Number(totalStakePct.toFixed(5)),
    standaloneTotalPct: Number(standaloneTotalPct.toFixed(5)),
    expectedReturnPct: Number(expectedReturnPct.toFixed(6)),
    expectedGrowthPct: Number(expectedGrowthPct.toFixed(6)),
    portfolioStdDevPct: Number(portfolioStdDevPct.toFixed(6)),
    sharpeRatio: Number(sharpeRatio.toFixed(3)),
    effectiveIndependentBets: Number(effectiveIndependentBets.toFixed(2)),
    analyticalRiskOfRuin25Pct: Number(analyticalRiskOfRuin25Pct.toFixed(4)),
    correlationClusters,
    concentrationWarning,
  };
}
