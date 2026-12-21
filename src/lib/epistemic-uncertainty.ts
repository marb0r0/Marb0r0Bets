// Epistemic vs Aleatoric uncertainty decomposition.
// Aleatoric = intrinsic match unpredictability (even with perfect info).
// Epistemic = model ignorance (small sample, model disagreement, poor data quality, unfamiliar context).
// Pure browser + Node 22 TypeScript module.

export interface UncertaintyDecompositionInput {
  /** Final probability estimate for the selection (0..1) */
  probability: number;
  /** Individual probability predictions across models / agent families (0..1) */
  modelPredictions: number[];
  /** Historical sample count available for the teams / matchup */
  sampleSize: number;
  /** Data quality score (0..1, where 1 = complete fresh data) */
  dataQualityScore: number;
  /** True if one or both teams are newly promoted or in a sparsely modeled context */
  isNewlyPromotedOrNovel?: boolean;
  /** Number of games played in current season by the less-observed team */
  currentSeasonMatches?: number;
  /** Absolute divergence between model consensus and fair market probability */
  marketDivergenceAbs?: number | null;
}

export interface UncertaintyDecompositionOptions {
  /** Minimum sample considered fully informative for epistemic scaling */
  targetSampleSize?: number;
  /** Epistemic score above which recommendation stake is reduced */
  cautionThreshold?: number;
  /** Epistemic score above which recommendation is blocked */
  blockThreshold?: number;
}

export interface UncertaintyDecompositionResult {
  /** Intrinsic randomness of the event (0..1, normalized binary entropy) */
  aleatoricUncertainty: number;
  /** Reducible model ignorance (0..1) */
  epistemicUncertainty: number;
  /** Combined uncertainty metric (0..1) */
  totalUncertainty: number;
  /** Dominant source of uncertainty */
  dominantSource: "aleatoric" | "epistemic" | "balanced" | "low";
  /** Disagreement std-dev across models */
  modelDisagreementStd: number;
  /** Breakdown of epistemic uncertainty drivers (each 0..1) */
  drivers: {
    modelDisagreement: number;
    sampleScarcity: number;
    dataQualityDeficit: number;
    contextNovelty: number;
    unexplainedMarketGap: number;
  };
  /** Suggested confidence multiplier (0..1) */
  confidenceMultiplier: number;
  /** Suggested stake multiplier (0..1) */
  stakeMultiplier: number;
  /** True when epistemic uncertainty is too high to emit an operational pick */
  blockRecommendation: boolean;
  /** Risk classification */
  level: "low" | "moderate" | "high" | "critical";
  summary: string;
}

const EPS = 1e-6;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round(value: number, digits = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function binaryEntropyNormalized(prob: number): number {
  const p = Math.max(EPS, Math.min(1 - EPS, prob));
  const entropy = -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
  return clamp01(entropy);
}

function stddev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function decomposeUncertainty(
  input: UncertaintyDecompositionInput,
  options: UncertaintyDecompositionOptions = {},
): UncertaintyDecompositionResult {
  const targetSample = Math.max(15, Math.floor(options.targetSampleSize ?? 60));
  const cautionThreshold = options.cautionThreshold ?? 0.35;
  const blockThreshold = options.blockThreshold ?? 0.6;

  // 1. Aleatoric uncertainty (normalized binary Shannon entropy: 1.0 at p=0.5, 0 at p=0/1)
  const validProb = Number.isFinite(input.probability) && input.probability > 0 && input.probability < 1
    ? input.probability
    : 0.5;
  const aleatoricUncertainty = round(binaryEntropyNormalized(validProb));

  // 2. Epistemic uncertainty drivers
  const validModels = (input.modelPredictions ?? []).filter(
    (p) => typeof p === "number" && Number.isFinite(p) && p > 0 && p < 1,
  );
  const modelDisagreementStd = validModels.length >= 2 ? stddev(validModels) : 0.12;
  // Disagreement std of 0.15 or higher saturates this driver at 1.0
  const modelDisagreement = clamp01(modelDisagreementStd / 0.15);

  const n = Math.max(0, Math.floor(input.sampleSize || 0));
  const sampleScarcity = clamp01(1 - Math.sqrt(Math.min(n, targetSample) / targetSample));

  const dq = clamp01(input.dataQualityScore);
  const dataQualityDeficit = clamp01(1 - dq);

  let contextNovelty = 0;
  if (input.isNewlyPromotedOrNovel) contextNovelty += 0.55;
  if (typeof input.currentSeasonMatches === "number" && Number.isFinite(input.currentSeasonMatches)) {
    const seasonGames = Math.max(0, input.currentSeasonMatches);
    if (seasonGames < 10) {
      contextNovelty += clamp01((10 - seasonGames) / 10) * 0.45;
    }
  }
  contextNovelty = clamp01(contextNovelty);

  const marketGap =
    typeof input.marketDivergenceAbs === "number" && Number.isFinite(input.marketDivergenceAbs)
      ? Math.abs(input.marketDivergenceAbs)
      : 0;
  // Divergences up to 0.08 are normal; >0.25 indicates high epistemic suspicion
  const unexplainedMarketGap = marketGap <= 0.08 ? 0 : clamp01((marketGap - 0.08) / 0.18);

  const epistemicRaw =
    modelDisagreement * 0.30
    + sampleScarcity * 0.25
    + dataQualityDeficit * 0.20
    + contextNovelty * 0.15
    + unexplainedMarketGap * 0.10;
  const epistemicUncertainty = round(clamp01(epistemicRaw));

  const totalUncertainty = round(clamp01(0.45 * aleatoricUncertainty + 0.55 * epistemicUncertainty));

  const blockRecommendation = epistemicUncertainty >= blockThreshold;

  const diff = epistemicUncertainty - aleatoricUncertainty;
  let dominantSource: UncertaintyDecompositionResult["dominantSource"] = "balanced";
  if (totalUncertainty < 0.25) dominantSource = "low";
  else if (blockRecommendation || diff > 0.12) dominantSource = "epistemic";
  else if (diff < -0.12) dominantSource = "aleatoric";

  const level: UncertaintyDecompositionResult["level"] = blockRecommendation
    ? "critical"
    : epistemicUncertainty >= 0.48
      ? "high"
      : epistemicUncertainty >= cautionThreshold
        ? "moderate"
        : "low";

  const confidenceMultiplier = blockRecommendation
    ? 0
    : round(Math.max(0.3, 1 - epistemicUncertainty * 0.9), 3);

  const stakeMultiplier = blockRecommendation
    ? 0
    : epistemicUncertainty < cautionThreshold
      ? round(1 - epistemicUncertainty * 0.25, 3)
      : round(Math.max(0.25, 1 - (epistemicUncertainty - cautionThreshold) * 2.2 - 0.1), 3);

  const summary = blockRecommendation
    ? `Incerteza epistemológica crítica (${(epistemicUncertainty * 100).toFixed(0)}%): recomendação bloqueada por falta de conhecimento fiável.`
    : level === "high"
      ? `Incerteza epistemológica elevada (${(epistemicUncertainty * 100).toFixed(0)}%): confiança e stake fortemente reduzidas.`
      : dominantSource === "aleatoric"
        ? `Incerteza sobretudo aleatória (${(aleatoricUncertainty * 100).toFixed(0)}%): jogo equilibrado, mas modelo bem informado.`
        : `Incerteza controlada (epistemológica ${(epistemicUncertainty * 100).toFixed(0)}%, aleatória ${(aleatoricUncertainty * 100).toFixed(0)}%).`;

  return {
    aleatoricUncertainty,
    epistemicUncertainty,
    totalUncertainty,
    dominantSource,
    modelDisagreementStd: round(modelDisagreementStd),
    drivers: {
      modelDisagreement: round(modelDisagreement),
      sampleScarcity: round(sampleScarcity),
      dataQualityDeficit: round(dataQualityDeficit),
      contextNovelty: round(contextNovelty),
      unexplainedMarketGap: round(unexplainedMarketGap),
    },
    confidenceMultiplier,
    stakeMultiplier,
    blockRecommendation,
    level,
    summary,
  };
}
