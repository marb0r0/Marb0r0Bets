// Pure statistical multiple-testing guardrails:
// - Benjamini–Hochberg False Discovery Rate (FDR) adjustment
// - Residual EV/edge verification after Empirical Bayes shrinkage

export interface FdrInput {
  id: string;
  pValue: number;
}

export interface FdrResult {
  id: string;
  pValue: number;
  adjustedPValue: number;
  rank: number;
  significant: boolean;
}

/**
 * Benjamini–Hochberg FDR adjustment when evaluating many leagues/markets simultaneously.
 * Prevents celebrating spurious positive edges caused by multiple comparisons.
 */
export function applyBenjaminiHochbergFdr(
  items: FdrInput[],
  alpha = 0.05
): FdrResult[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeAlpha = Math.min(0.5, Math.max(0.0001, alpha));
  const m = items.length;

  const sorted = items
    .map((item) => ({
      id: item.id,
      pValue: Number.isFinite(item.pValue) ? Math.min(1, Math.max(0, item.pValue)) : 1,
    }))
    .sort((a, b) => a.pValue - b.pValue);

  const rawAdjusted: number[] = sorted.map((item, idx) =>
    Math.min(1, (item.pValue * m) / (idx + 1))
  );

  // Enforce monotonicity backwards from largest to smallest p-value
  for (let i = m - 2; i >= 0; i -= 1) {
    rawAdjusted[i] = Math.min(rawAdjusted[i], rawAdjusted[i + 1]);
  }

  return sorted.map((item, idx) => ({
    id: item.id,
    pValue: Number(item.pValue.toFixed(6)),
    adjustedPValue: Number(rawAdjusted[idx].toFixed(6)),
    rank: idx + 1,
    significant: rawAdjusted[idx] <= safeAlpha,
  }));
}

export interface ShrinkageResidualCheck {
  rawProb: number;
  shrunkProb: number;
  fairMarketProb: number;
  rawEdge: number;
  shrunkEdge: number;
  rawEv: number;
  shrunkEv: number;
  survivesShrinkage: boolean;
  reason: string | null;
}

/**
 * Checks whether an apparent edge/EV survives gentle shrinkage toward the margin-free market.
 */
export function checkResidualEvAfterShrinkage(input: {
  modelProb: number;
  fairMarketProb: number;
  odds: number;
  sampleSize: number;
  minEdge?: number;
  minEv?: number;
  priorStrength?: number;
}): ShrinkageResidualCheck {
  const priorStrength = Math.max(10, input.priorStrength ?? 40);
  const weight = Math.max(0, Math.min(1, input.sampleSize / (input.sampleSize + priorStrength)));
  const shrunkProb = weight * input.modelProb + (1 - weight) * input.fairMarketProb;
  const rawEdge = input.modelProb - input.fairMarketProb;
  const shrunkEdge = shrunkProb - input.fairMarketProb;
  const rawEv = input.modelProb * input.odds - 1;
  const shrunkEv = shrunkProb * input.odds - 1;
  const minEdge = input.minEdge ?? 0.03;
  const minEv = input.minEv ?? 0.02;

  const survives = shrunkEdge >= minEdge && shrunkEv >= minEv;
  const reason = survives
    ? null
    : shrunkEdge < minEdge
      ? `Após shrinkage (${input.sampleSize} jogos), edge cai de ${(rawEdge * 100).toFixed(1)} pp para ${(shrunkEdge * 100).toFixed(1)} pp (< ${(minEdge * 100).toFixed(1)} pp).`
      : `Após shrinkage, EV cai para ${(shrunkEv * 100).toFixed(1)}% (< ${(minEv * 100).toFixed(1)}%).`;

  return {
    rawProb: Number(input.modelProb.toFixed(4)),
    shrunkProb: Number(shrunkProb.toFixed(4)),
    fairMarketProb: Number(input.fairMarketProb.toFixed(4)),
    rawEdge: Number(rawEdge.toFixed(4)),
    shrunkEdge: Number(shrunkEdge.toFixed(4)),
    rawEv: Number(rawEv.toFixed(4)),
    shrunkEv: Number(shrunkEv.toFixed(4)),
    survivesShrinkage: survives,
    reason,
  };
}
