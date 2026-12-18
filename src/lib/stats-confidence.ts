import { mulberry32 } from "./prng.ts";

export interface ConfidenceInterval {
  mean: number;
  lower: number;
  upper: number;
  sampleSize: number;
  iterations: number;
  confidence: number;
}

/** Deterministic bootstrap confidence interval for an arithmetic mean. */
export function computeBootstrapCI(
  values: number[],
  options?: { iterations?: number; confidence?: number; seed?: number }
): ConfidenceInterval | null {
  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 2) return null;

  const iterations = Math.max(100, Math.min(10_000, Math.floor(options?.iterations ?? 1000)));
  const confidence = Math.max(0.5, Math.min(0.99, options?.confidence ?? 0.95));
  const rand = mulberry32(options?.seed ?? 42);

  const mean = clean.reduce((sum, v) => sum + v, 0) / n;
  const samples = new Float64Array(iterations);
  for (let i = 0; i < iterations; i++) {
    let total = 0;
    for (let j = 0; j < n; j++) {
      total += clean[Math.floor(rand() * n)];
    }
    samples[i] = total / n;
  }
  samples.sort();

  const alpha = (1 - confidence) / 2;
  const loIdx = Math.max(0, Math.min(iterations - 1, Math.floor(alpha * iterations)));
  const hiIdx = Math.max(0, Math.min(iterations - 1, Math.ceil((1 - alpha) * iterations) - 1));
  return {
    mean,
    lower: samples[loIdx],
    upper: samples[hiIdx],
    sampleSize: n,
    iterations,
    confidence,
  };
}

/** Error function approximation (Abramowitz & Stegun 7.1.26) for two-sided p-values. */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-absX * absX);
  return sign * y;
}

/** One-sample z-score and two-sided normal p-value testing mean != 0 (e.g. CLV edge). */
export function computeMeanZTest(values: number[]): {
  mean: number;
  stdDev: number;
  stdError: number;
  zScore: number;
  pValue: number;
  sampleSize: number;
} | null {
  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 2) return null;
  const mean = clean.reduce((sum, v) => sum + v, 0) / n;
  const variance = clean.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1);
  const stdDev = Math.sqrt(Math.max(0, variance));
  const stdError = stdDev / Math.sqrt(n);
  if (stdError <= 0) {
    return { mean, stdDev, stdError: 0, zScore: 0, pValue: 1, sampleSize: n };
  }
  const zScore = mean / stdError;
  const pValue = Math.max(0, Math.min(1, 1 - erf(Math.abs(zScore) / Math.SQRT2)));
  return { mean, stdDev, stdError, zScore, pValue, sampleSize: n };
}

/** Sharpe and Sortino ratios per-bet return series. */
export function computeRiskAdjustedRatios(returns: number[]): {
  sharpe: number;
  sortino: number;
  meanReturn: number;
  volatility: number;
  downsideDeviation: number;
} | null {
  const clean = returns.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 2) return null;
  const meanReturn = clean.reduce((sum, v) => sum + v, 0) / n;
  const variance = clean.reduce((sum, v) => sum + (v - meanReturn) ** 2, 0) / (n - 1);
  const volatility = Math.sqrt(Math.max(0, variance));
  const downsideSq = clean.reduce((sum, v) => sum + (v < 0 ? v * v : 0), 0) / n;
  const downsideDeviation = Math.sqrt(Math.max(0, downsideSq));
  return {
    sharpe: volatility > 0 ? meanReturn / volatility : 0,
    sortino: downsideDeviation > 0 ? meanReturn / downsideDeviation : 0,
    meanReturn,
    volatility,
    downsideDeviation,
  };
}

/** Expected Calibration Error (ECE) over equal-width probability bins. */
export function computeExpectedCalibrationError(
  predictions: Array<{ probability: number; outcome: 0 | 1 }>,
  numBins = 10
): number | null {
  const valid = predictions.filter(
    (p) =>
      Number.isFinite(p.probability) &&
      p.probability >= 0 &&
      p.probability <= 1 &&
      (p.outcome === 0 || p.outcome === 1)
  );
  if (valid.length === 0) return null;
  const bins = Math.max(2, Math.min(20, Math.floor(numBins)));
  const sums = new Array<{ count: number; probSum: number; outSum: number }>(bins);
  for (let i = 0; i < bins; i++) sums[i] = { count: 0, probSum: 0, outSum: 0 };

  for (const p of valid) {
    const idx = Math.min(bins - 1, Math.floor(p.probability * bins));
    sums[idx].count += 1;
    sums[idx].probSum += p.probability;
    sums[idx].outSum += p.outcome;
  }

  let ece = 0;
  for (const bin of sums) {
    if (bin.count === 0) continue;
    const avgProb = bin.probSum / bin.count;
    const avgOut = bin.outSum / bin.count;
    ece += (bin.count / valid.length) * Math.abs(avgProb - avgOut);
  }
  return ece;
}
