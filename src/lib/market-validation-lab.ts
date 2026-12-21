// Permanent Market Comparison & Walk-Forward Validation Lab.
// Browser + Node 22 safe (zero Node-only imports, deterministic seeded bootstrap).

export type ValidationReference =
  | "market_fair"
  | "poisson_dc"
  | "ensemble"
  | "previous_version";

export const VALIDATION_REFERENCES: readonly ValidationReference[] = [
  "market_fair",
  "poisson_dc",
  "ensemble",
  "previous_version",
] as const;

export interface MarketValidationSample {
  id: string;
  kickoffAt: string;
  league: string;
  market: string;
  odds: number;
  outcome: 0 | 1;
  probs: Record<ValidationReference, number>;
  stake?: number;
}

export interface BootstrapCI {
  mean: number;
  low: number;
  high: number;
  level: number;
  iterations: number;
}

export interface PairedBootstrapTestResult {
  candidate: ValidationReference;
  baseline: ValidationReference;
  metric: "brier" | "logLoss";
  n: number;
  meanDelta: number; // candidate - baseline (negative = candidate better)
  ci95: { low: number; high: number };
  pValueTwoSided: number;
  significantImprovement: boolean;
  significantDegradation: boolean;
}

export interface ReferenceMetrics {
  reference: ValidationReference;
  n: number;
  brier: number;
  brierCI: BootstrapCI;
  logLoss: number;
  logLossCI: BootstrapCI;
  roi: number;
  roiCI: BootstrapCI;
  valueBets: number;
  valueRoi: number | null;
  valueRoiCI: BootstrapCI | null;
  calibrationGap: number;
  brierSkillVsMarket: number;
}

export interface WindowEvaluation {
  index: number;
  label: string;
  startAt: string;
  endAt: string;
  n: number;
  references: Record<ValidationReference, { brier: number; logLoss: number; roi: number }>;
  ensembleVsPreviousBrierDelta: number;
  ensembleVsMarketBrierDelta: number;
}

export interface SegmentBreakdown {
  segment: string;
  n: number;
  references: Record<ValidationReference, { brier: number; logLoss: number; roi: number }>;
  ensembleBrierSkillVsMarket: number;
  ensembleVsPreviousBrierDelta: number;
}

export interface PromotionChecks {
  sufficientSample: boolean;
  beatsPreviousSignificantly: boolean;
  doesNotTrailMarketSignificantly: boolean;
  beatsPreviousInMajorityOfWindows: boolean;
  nonNegativeValueEdge: boolean;
}

export interface PromotionDecision {
  decision: "promote" | "hold" | "reject";
  checks: PromotionChecks;
  reasons: string[];
}

export interface MarketValidationLabOptions {
  bootstrapIterations?: number;
  seed?: number;
  windowCount?: number;
  minPromotionSample?: number;
  alpha?: number;
  minValueEdge?: number;
}

export interface MarketValidationLabReport {
  sampleSize: number;
  droppedInvalid: number;
  startAt: string | null;
  endAt: string | null;
  references: Record<ValidationReference, ReferenceMetrics>;
  windows: WindowEvaluation[];
  byLeague: SegmentBreakdown[];
  byMarket: SegmentBreakdown[];
  byOddsBand: SegmentBreakdown[];
  tests: {
    ensembleVsMarketBrier: PairedBootstrapTestResult;
    ensembleVsMarketLogLoss: PairedBootstrapTestResult;
    ensembleVsPreviousBrier: PairedBootstrapTestResult;
    ensembleVsPreviousLogLoss: PairedBootstrapTestResult;
  };
  promotion: PromotionDecision;
}

const EPS = 1e-6;

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(EPS, Math.min(1 - EPS, p));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(sorted.length - 1, base + 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < values.length; i += 1) total += values[i];
  return total / values.length;
}

function brierLoss(prob: number, outcome: 0 | 1): number {
  const diff = clampProb(prob) - outcome;
  return diff * diff;
}

function logLossValue(prob: number, outcome: 0 | 1): number {
  const p = clampProb(prob);
  return outcome === 1 ? -Math.log(p) : -Math.log(1 - p);
}

function roiReturn(odds: number, outcome: 0 | 1, stake = 1): number {
  if (stake <= 0) return 0;
  return outcome === 1 ? odds - 1 : -1;
}

function round(value: number, digits = 6): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function oddsBandLabel(odds: number): string {
  if (odds < 1.6) return "<1.60";
  if (odds <= 2.1) return "1.60-2.10";
  if (odds <= 3.0) return "2.10-3.00";
  return ">3.00";
}

export function computeBootstrapCI(
  values: number[],
  options: { iterations?: number; seed?: number; level?: number } = {},
): BootstrapCI {
  const iterations = Math.max(50, Math.floor(options.iterations ?? 400));
  const level = Math.max(0.5, Math.min(0.99, options.level ?? 0.95));
  if (values.length === 0) {
    return { mean: 0, low: 0, high: 0, level, iterations: 0 };
  }
  const observedMean = mean(values);
  if (values.length === 1) {
    return {
      mean: round(observedMean),
      low: round(observedMean),
      high: round(observedMean),
      level,
      iterations: 1,
    };
  }
  const rng = mulberry32(options.seed ?? 42);
  const bootMeans: number[] = new Array(iterations);
  const n = values.length;
  for (let b = 0; b < iterations; b += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const idx = Math.floor(rng() * n);
      sum += values[idx];
    }
    bootMeans[b] = sum / n;
  }
  bootMeans.sort((a, b) => a - b);
  const tail = (1 - level) / 2;
  return {
    mean: round(observedMean),
    low: round(quantile(bootMeans, tail)),
    high: round(quantile(bootMeans, 1 - tail)),
    level,
    iterations,
  };
}

export function pairedBootstrapLossTest(
  candidate: ValidationReference,
  baseline: ValidationReference,
  metric: "brier" | "logLoss",
  candidateLosses: number[],
  baselineLosses: number[],
  options: { iterations?: number; seed?: number; alpha?: number } = {},
): PairedBootstrapTestResult {
  const n = Math.min(candidateLosses.length, baselineLosses.length);
  const alpha = options.alpha ?? 0.05;
  if (n === 0) {
    return {
      candidate,
      baseline,
      metric,
      n: 0,
      meanDelta: 0,
      ci95: { low: 0, high: 0 },
      pValueTwoSided: 1,
      significantImprovement: false,
      significantDegradation: false,
    };
  }

  const deltas: number[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    deltas[i] = candidateLosses[i] - baselineLosses[i];
  }
  const observedDelta = mean(deltas);
  const ci = computeBootstrapCI(deltas, {
    iterations: options.iterations ?? 600,
    seed: options.seed ?? 1337,
    level: 1 - alpha,
  });

  // Two-sided paired bootstrap p-value centered under H0: mean(delta) = 0
  const iterations = Math.max(100, Math.floor(options.iterations ?? 600));
  const rng = mulberry32((options.seed ?? 1337) + 97);
  let extremeCount = 0;
  const absObserved = Math.abs(observedDelta);
  for (let b = 0; b < iterations; b += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const idx = Math.floor(rng() * n);
      sum += deltas[idx] - observedDelta;
    }
    if (Math.abs(sum / n) >= absObserved - 1e-12) {
      extremeCount += 1;
    }
  }
  const pValue = (extremeCount + 1) / (iterations + 1);

  return {
    candidate,
    baseline,
    metric,
    n,
    meanDelta: round(observedDelta),
    ci95: { low: ci.low, high: ci.high },
    pValueTwoSided: round(pValue, 5),
    significantImprovement: observedDelta < 0 && pValue < alpha && ci.high < 0,
    significantDegradation: observedDelta > 0 && pValue < alpha && ci.low > 0,
  };
}

function isValidSample(sample: MarketValidationSample): boolean {
  if (!sample || !Number.isFinite(sample.odds) || sample.odds <= 1) return false;
  if (sample.outcome !== 0 && sample.outcome !== 1) return false;
  if (!Number.isFinite(Date.parse(sample.kickoffAt))) return false;
  for (const ref of VALIDATION_REFERENCES) {
    const p = sample.probs?.[ref];
    if (typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 1) return false;
  }
  return true;
}

function summarizeReference(
  reference: ValidationReference,
  samples: MarketValidationSample[],
  marketBrierMean: number,
  options: { iterations: number; seed: number; minValueEdge: number },
): ReferenceMetrics {
  const briers: number[] = [];
  const logLosses: number[] = [];
  const rois: number[] = [];
  const valueRois: number[] = [];
  let sumPred = 0;
  let sumOut = 0;

  for (const s of samples) {
    const p = clampProb(s.probs[reference]);
    briers.push(brierLoss(p, s.outcome));
    logLosses.push(logLossValue(p, s.outcome));
    const ret = roiReturn(s.odds, s.outcome, s.stake ?? 1);
    rois.push(ret);
    if (p * s.odds - 1 >= options.minValueEdge) {
      valueRois.push(ret);
    }
    sumPred += p;
    sumOut += s.outcome;
  }

  const refSeed = options.seed + VALIDATION_REFERENCES.indexOf(reference) * 31;
  const brierCI = computeBootstrapCI(briers, { iterations: options.iterations, seed: refSeed + 1 });
  const logLossCI = computeBootstrapCI(logLosses, { iterations: options.iterations, seed: refSeed + 2 });
  const roiCI = computeBootstrapCI(rois, { iterations: options.iterations, seed: refSeed + 3 });
  const valueRoiCI = valueRois.length > 0
    ? computeBootstrapCI(valueRois, { iterations: options.iterations, seed: refSeed + 4 })
    : null;

  const avgBrier = mean(briers);
  const brierSkill = marketBrierMean > EPS ? 1 - avgBrier / marketBrierMean : 0;

  return {
    reference,
    n: samples.length,
    brier: round(avgBrier),
    brierCI,
    logLoss: round(mean(logLosses)),
    logLossCI,
    roi: round(mean(rois), 5),
    roiCI,
    valueBets: valueRois.length,
    valueRoi: valueRois.length > 0 ? round(mean(valueRois), 5) : null,
    valueRoiCI,
    calibrationGap: samples.length > 0 ? round(sumPred / samples.length - sumOut / samples.length, 5) : 0,
    brierSkillVsMarket: round(brierSkill, 5),
  };
}

function summarizeQuickRefs(
  samples: MarketValidationSample[],
): Record<ValidationReference, { brier: number; logLoss: number; roi: number }> {
  const out = {} as Record<ValidationReference, { brier: number; logLoss: number; roi: number }>;
  for (const ref of VALIDATION_REFERENCES) {
    let bSum = 0;
    let lSum = 0;
    let rSum = 0;
    for (const s of samples) {
      const p = clampProb(s.probs[ref]);
      bSum += brierLoss(p, s.outcome);
      lSum += logLossValue(p, s.outcome);
      rSum += roiReturn(s.odds, s.outcome, s.stake ?? 1);
    }
    const n = samples.length || 1;
    out[ref] = {
      brier: round(bSum / n),
      logLoss: round(lSum / n),
      roi: round(rSum / n, 5),
    };
  }
  return out;
}

function buildSegments(
  samples: MarketValidationSample[],
  keyFn: (sample: MarketValidationSample) => string,
): SegmentBreakdown[] {
  const groups = new Map<string, MarketValidationSample[]>();
  for (const s of samples) {
    const key = keyFn(s) || "Desconhecido";
    const list = groups.get(key);
    if (list) list.push(s);
    else groups.set(key, [s]);
  }
  return Array.from(groups.entries())
    .map(([segment, list]) => {
      const refs = summarizeQuickRefs(list);
      const bss = refs.market_fair.brier > EPS
        ? 1 - refs.ensemble.brier / refs.market_fair.brier
        : 0;
      return {
        segment,
        n: list.length,
        references: refs,
        ensembleBrierSkillVsMarket: round(bss, 5),
        ensembleVsPreviousBrierDelta: round(refs.ensemble.brier - refs.previous_version.brier),
      };
    })
    .sort((a, b) => b.n - a.n || a.segment.localeCompare(b.segment));
}

export function runMarketValidationLab(
  inputSamples: MarketValidationSample[],
  options: MarketValidationLabOptions = {},
): MarketValidationLabReport {
  const iterations = Math.max(50, Math.floor(options.bootstrapIterations ?? 400));
  const seed = options.seed ?? 2026;
  const minPromotionSample = Math.max(30, Math.floor(options.minPromotionSample ?? 150));
  const alpha = options.alpha ?? 0.05;
  const minValueEdge = options.minValueEdge ?? 0.02;

  const valid = inputSamples.filter(isValidSample);
  const droppedInvalid = inputSamples.length - valid.length;
  valid.sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));

  const marketBriers = valid.map((s) => brierLoss(s.probs.market_fair, s.outcome));
  const marketBrierMean = mean(marketBriers);

  const references = {} as Record<ValidationReference, ReferenceMetrics>;
  for (const ref of VALIDATION_REFERENCES) {
    references[ref] = summarizeReference(ref, valid, marketBrierMean, {
      iterations,
      seed,
      minValueEdge,
    });
  }

  // Chronological non-overlapping walk-forward windows
  const desiredWindows = Math.max(1, Math.floor(options.windowCount ?? 4));
  const actualWindows = valid.length === 0 ? 0 : Math.min(desiredWindows, Math.max(1, Math.floor(valid.length / 10)));
  const windows: WindowEvaluation[] = [];
  if (actualWindows > 0) {
    const baseSize = Math.floor(valid.length / actualWindows);
    const remainder = valid.length % actualWindows;
    let cursor = 0;
    for (let w = 0; w < actualWindows; w += 1) {
      const size = baseSize + (w < remainder ? 1 : 0);
      const slice = valid.slice(cursor, cursor + size);
      cursor += size;
      const refs = summarizeQuickRefs(slice);
      windows.push({
        index: w + 1,
        label: `W${w + 1}`,
        startAt: slice[0].kickoffAt,
        endAt: slice[slice.length - 1].kickoffAt,
        n: slice.length,
        references: refs,
        ensembleVsPreviousBrierDelta: round(refs.ensemble.brier - refs.previous_version.brier),
        ensembleVsMarketBrierDelta: round(refs.ensemble.brier - refs.market_fair.brier),
      });
    }
  }

  const ensBrier = valid.map((s) => brierLoss(s.probs.ensemble, s.outcome));
  const ensLog = valid.map((s) => logLossValue(s.probs.ensemble, s.outcome));
  const prevBrier = valid.map((s) => brierLoss(s.probs.previous_version, s.outcome));
  const prevLog = valid.map((s) => logLossValue(s.probs.previous_version, s.outcome));
  const mktLog = valid.map((s) => logLossValue(s.probs.market_fair, s.outcome));

  const tests = {
    ensembleVsMarketBrier: pairedBootstrapLossTest(
      "ensemble",
      "market_fair",
      "brier",
      ensBrier,
      marketBriers,
      { iterations, seed: seed + 101, alpha },
    ),
    ensembleVsMarketLogLoss: pairedBootstrapLossTest(
      "ensemble",
      "market_fair",
      "logLoss",
      ensLog,
      mktLog,
      { iterations, seed: seed + 102, alpha },
    ),
    ensembleVsPreviousBrier: pairedBootstrapLossTest(
      "ensemble",
      "previous_version",
      "brier",
      ensBrier,
      prevBrier,
      { iterations, seed: seed + 103, alpha },
    ),
    ensembleVsPreviousLogLoss: pairedBootstrapLossTest(
      "ensemble",
      "previous_version",
      "logLoss",
      ensLog,
      prevLog,
      { iterations, seed: seed + 104, alpha },
    ),
  };

  const improvedWindows = windows.filter((w) => w.ensembleVsPreviousBrierDelta < 0).length;
  const nonNegativeValueEdge =
    references.ensemble.valueBets === 0
      ? true
      : (references.ensemble.valueRoi ?? 0) >= 0;
  const checks: PromotionChecks = {
    sufficientSample: valid.length >= minPromotionSample,
    beatsPreviousSignificantly:
      tests.ensembleVsPreviousBrier.significantImprovement
      || tests.ensembleVsPreviousLogLoss.significantImprovement,
    doesNotTrailMarketSignificantly:
      !tests.ensembleVsMarketBrier.significantDegradation
      && !tests.ensembleVsMarketLogLoss.significantDegradation,
    beatsPreviousInMajorityOfWindows:
      windows.length > 0 && improvedWindows > windows.length / 2,
    nonNegativeValueEdge,
  };

  const reasons: string[] = [];
  if (!checks.sufficientSample) {
    reasons.push(`Amostra insuficiente (${valid.length}/${minPromotionSample}) para promover.`);
  }
  if (tests.ensembleVsPreviousBrier.significantDegradation || tests.ensembleVsPreviousLogLoss.significantDegradation) {
    reasons.push("A nova versão degrada significativamente face à versão anterior.");
  } else if (!checks.beatsPreviousSignificantly) {
    reasons.push("Melhoria face à versão anterior não é estatisticamente significativa (IC 95% inclui 0 ou p >= 0.05).");
  }
  if (!checks.doesNotTrailMarketSignificantly) {
    reasons.push("O ensemble perde de forma estatisticamente significativa para o mercado sem margem.");
  }
  if (!checks.beatsPreviousInMajorityOfWindows) {
    reasons.push(`Não supera a versão anterior na maioria das janelas walk-forward (${improvedWindows}/${windows.length}).`);
  }
  if (!checks.nonNegativeValueEdge) {
    reasons.push("ROI nas entradas de valor é negativo.");
  }

  let decision: PromotionDecision["decision"] = "hold";
  if (
    tests.ensembleVsPreviousBrier.significantDegradation
    || tests.ensembleVsPreviousLogLoss.significantDegradation
    || (!checks.doesNotTrailMarketSignificantly && checks.sufficientSample)
  ) {
    decision = "reject";
  } else if (
    checks.sufficientSample
    && checks.beatsPreviousSignificantly
    && checks.doesNotTrailMarketSignificantly
    && checks.beatsPreviousInMajorityOfWindows
    && checks.nonNegativeValueEdge
  ) {
    decision = "promote";
    reasons.push("Aprovado: supera a versão anterior com significância estatística e estabilidade temporal.");
  }

  return {
    sampleSize: valid.length,
    droppedInvalid,
    startAt: valid.length > 0 ? valid[0].kickoffAt : null,
    endAt: valid.length > 0 ? valid[valid.length - 1].kickoffAt : null,
    references,
    windows,
    byLeague: buildSegments(valid, (s) => s.league),
    byMarket: buildSegments(valid, (s) => s.market),
    byOddsBand: buildSegments(valid, (s) => oddsBandLabel(s.odds)),
    tests,
    promotion: {
      decision,
      checks: {
        sufficientSample: checks.sufficientSample,
        beatsPreviousSignificantly: checks.beatsPreviousSignificantly,
        doesNotTrailMarketSignificantly: checks.doesNotTrailMarketSignificantly,
        beatsPreviousInMajorityOfWindows: checks.beatsPreviousInMajorityOfWindows,
        nonNegativeValueEdge: checks.nonNegativeValueEdge,
      },
      reasons,
    },
  };
}
