// Overfitting detection, complexity (Occam) guard, sample-size weight freeze,
// and automatic rollback trigger for model/agent promotions.
// Pure browser + Node 22 TypeScript module.

export interface OverfittingWindowDelta {
  label: string;
  deltaVsBaseline: number; // candidate - baseline (negative = better, positive = worse)
  sampleSize: number;
  pValue?: number;
}

export interface OverfittingLeagueDelta {
  league: string;
  deltaVsBaseline: number; // candidate - baseline (negative = better, positive = worse)
  sampleSize: number;
}

export interface OverfittingGuardOptions {
  minSampleForWeightUpdate?: number;
  maxTrainTestBrierGap?: number;
  maxTrainTestLogLossGap?: number;
  minComplexityAdvantage?: number;
  rollbackMinWindows?: number;
  singleLeagueGainShareThreshold?: number;
  alpha?: number;
}

export interface OverfittingGuardInput {
  sampleSize: number;
  trainBrier: number;
  testBrier: number;
  trainLogLoss?: number;
  testLogLoss?: number;
  windowDeltas?: OverfittingWindowDelta[];
  leagueDeltas?: OverfittingLeagueDelta[];
  complexBrier?: number;
  simpleBrier?: number;
  pairedDegradationPValue?: number;
  meanDeltaVsPrevious?: number;
  options?: OverfittingGuardOptions;
}

export interface OverfittingFlags {
  insufficientSample: boolean;
  periodFlipDetected: boolean;
  trainTestGapExceeded: boolean;
  singleLeagueConcentration: boolean;
  complexityNotJustified: boolean;
  sustainedDegradation: boolean;
}

export interface OverfittingGuardReport {
  riskScore: number; // 0..100
  riskLevel: "low" | "moderate" | "high" | "critical";
  allowWeightUpdate: boolean;
  shouldRollback: boolean;
  preferSimpleModel: boolean;
  flags: OverfittingFlags;
  dominantLeague: string | null;
  trainTestBrierGap: number;
  trainTestLogLossGap: number | null;
  complexityAdvantage: number | null;
  reasons: string[];
  summary: string;
}

function round(value: number, digits = 5): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function detectOverfittingAndRollback(
  input: OverfittingGuardInput,
): OverfittingGuardReport {
  const opts = input.options ?? {};
  const minSampleForWeightUpdate = Math.max(10, Math.floor(opts.minSampleForWeightUpdate ?? 35));
  const maxTrainTestBrierGap = opts.maxTrainTestBrierGap ?? 0.025;
  const maxTrainTestLogLossGap = opts.maxTrainTestLogLossGap ?? 0.06;
  const minComplexityAdvantage = opts.minComplexityAdvantage ?? 0.002;
  const rollbackMinWindows = Math.max(2, Math.floor(opts.rollbackMinWindows ?? 2));
  const singleLeagueShare = opts.singleLeagueGainShareThreshold ?? 0.75;
  const alpha = opts.alpha ?? 0.05;

  const reasons: string[] = [];
  let riskScore = 0;

  // 1. Sample size guard (blocks automatic weight updates)
  const insufficientSample = input.sampleSize < minSampleForWeightUpdate;
  if (insufficientSample) {
    riskScore += 20;
    reasons.push(`Amostra insuficiente (${input.sampleSize}/${minSampleForWeightUpdate}): atualização automática de pesos congelada.`);
  }

  // 2. Train-vs-test generalization gap
  const trainTestBrierGap = round(input.testBrier - input.trainBrier);
  const trainTestLogLossGap =
    typeof input.trainLogLoss === "number" && typeof input.testLogLoss === "number"
      ? round(input.testLogLoss - input.trainLogLoss)
      : null;

  const brierGapBad = trainTestBrierGap > maxTrainTestBrierGap;
  const logLossGapBad = trainTestLogLossGap !== null && trainTestLogLossGap > maxTrainTestLogLossGap;
  const trainTestGapExceeded = brierGapBad || logLossGapBad;
  if (trainTestGapExceeded) {
    riskScore += 30;
    if (brierGapBad) {
      reasons.push(`Diferença excessiva treino/teste em Brier (+${trainTestBrierGap.toFixed(4)} > ${maxTrainTestBrierGap.toFixed(4)}).`);
    }
    if (logLossGapBad && trainTestLogLossGap !== null) {
      reasons.push(`Diferença excessiva treino/teste em Log-Loss (+${trainTestLogLossGap.toFixed(4)} > ${maxTrainTestLogLossGap.toFixed(4)}).`);
    }
  }

  // 3. Period-to-period flip & sustained degradation
  const validWindows = (input.windowDeltas ?? []).filter((w) => w.sampleSize > 0);
  const improvedWindows = validWindows.filter((w) => w.deltaVsBaseline < -0.0005);
  const worsenedWindows = validWindows.filter((w) => w.deltaVsBaseline > 0.0005);
  const periodFlipDetected = improvedWindows.length >= 1 && worsenedWindows.length >= 1;
  if (periodFlipDetected) {
    riskScore += 20;
    reasons.push(
      `Instabilidade temporal: melhora em ${improvedWindows.length} janela(s) e piora em ${worsenedWindows.length} janela(s).`,
    );
  }

  // Check consecutive trailing degraded windows or statistically significant degradation
  let trailingWorsened = 0;
  for (let i = validWindows.length - 1; i >= 0; i -= 1) {
    if (validWindows[i].deltaVsBaseline > 0.0005) trailingWorsened += 1;
    else break;
  }
  const statisticallySustainedWindowDegradation =
    trailingWorsened >= rollbackMinWindows
    && validWindows.slice(validWindows.length - trailingWorsened).reduce((acc, w) => acc + w.sampleSize, 0) >= minSampleForWeightUpdate;
  const statisticallySignificantOverallDegradation =
    typeof input.pairedDegradationPValue === "number"
    && input.pairedDegradationPValue < alpha
    && (input.meanDeltaVsPrevious ?? 0) > 0;
  const sustainedDegradation =
    statisticallySustainedWindowDegradation || statisticallySignificantOverallDegradation;
  if (sustainedDegradation) {
    riskScore += 35;
    reasons.push("Degradação estatisticamente sustentada face à versão anterior: rollback recomendado.");
  }

  // 4. Single-league over-specialization
  const validLeagues = (input.leagueDeltas ?? []).filter((l) => l.sampleSize >= 5);
  let singleLeagueConcentration = false;
  let dominantLeague: string | null = null;
  if (validLeagues.length >= 2) {
    const weightedGains = validLeagues.map((l) => ({
      league: l.league,
      gain: -l.deltaVsBaseline * l.sampleSize, // positive = improvement
      delta: l.deltaVsBaseline,
    }));
    const positiveGains = weightedGains.filter((x) => x.gain > 0);
    const totalPositiveGain = positiveGains.reduce((sum, x) => sum + x.gain, 0);
    const othersWorseOrFlat = positiveGains.length < validLeagues.length;
    if (totalPositiveGain > 0 && othersWorseOrFlat) {
      positiveGains.sort((a, b) => b.gain - a.gain);
      const top = positiveGains[0];
      const share = top.gain / totalPositiveGain;
      const otherNetGain = weightedGains
        .filter((x) => x.league !== top.league)
        .reduce((sum, x) => sum + x.gain, 0);
      if (share >= singleLeagueShare && otherNetGain <= 0) {
        singleLeagueConcentration = true;
        dominantLeague = top.league;
        riskScore += 20;
        reasons.push(
          `Sobre-especialização numa única competição (${top.league} explica ${(share * 100).toFixed(0)}% dos ganhos positivos; restantes competições sem ganho).`,
        );
      }
    }
  }

  // 5. Occam complexity check (complex vs simpler baseline)
  const complexityAdvantage =
    typeof input.complexBrier === "number" && typeof input.simpleBrier === "number"
      ? round(input.simpleBrier - input.complexBrier) // positive = complex is better
      : null;
  const complexityNotJustified =
    complexityAdvantage !== null && complexityAdvantage < minComplexityAdvantage;
  if (complexityNotJustified && complexityAdvantage !== null) {
    riskScore += 15;
    reasons.push(
      `Modelo complexo não supera o modelo simples pela margem mínima (vantagem ${complexityAdvantage.toFixed(4)} < ${minComplexityAdvantage.toFixed(4)}).`,
    );
  }

  riskScore = Math.max(0, Math.min(100, riskScore));
  const riskLevel: OverfittingGuardReport["riskLevel"] =
    riskScore >= 70
      ? "critical"
      : riskScore >= 45
        ? "high"
        : riskScore >= 20
          ? "moderate"
          : "low";

  const shouldRollback = sustainedDegradation;
  const preferSimpleModel = complexityNotJustified || (trainTestGapExceeded && complexityAdvantage !== null && complexityAdvantage <= minComplexityAdvantage * 2);
  const allowWeightUpdate = !insufficientSample && !shouldRollback && !trainTestGapExceeded && !singleLeagueConcentration;

  const summary = shouldRollback
    ? "Rollback automático recomendado por degradação sustentada."
    : !allowWeightUpdate
      ? "Atualização automática de pesos bloqueada pelo guarda de sobreajustamento."
      : preferSimpleModel
        ? "Preferir o modelo simples até o complexo provar ganho fora da amostra."
        : "Sem sinais críticos de sobreajustamento.";

  return {
    riskScore,
    riskLevel,
    allowWeightUpdate,
    shouldRollback,
    preferSimpleModel,
    flags: {
      insufficientSample,
      periodFlipDetected,
      trainTestGapExceeded,
      singleLeagueConcentration,
      complexityNotJustified,
      sustainedDegradation,
    },
    dominantLeague,
    trainTestBrierGap,
    trainTestLogLossGap,
    complexityAdvantage,
    reasons,
    summary,
  };
}
