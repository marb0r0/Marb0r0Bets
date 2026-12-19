/**
 * Modelação estatística avançada para slots Betclic PT:
 * - Nível 2: Modelo Híbrido (regressão combinando hit_frequency, volatilidade e segmentação Bonus Buy)
 * - Cadeias de Markov discretas: matriz fundamental N = (I - Q)^-1 para E[T], DP[T], quantis e distribuição estacionária
 * - Simulação Monte Carlo determinística de alta velocidade (Mulberry32) com IC 95% de Wilson
 * - Nível 3: Inferência Bayesiana HMM (filtro Forward em log-space) com Fator de Bayes para deteção de anomalia vs. RNG i.i.d.
 *
 * Princípio ético e matemático: sob RNG certificado (SRIJ), os spins são independentes (i.i.d.).
 * Estes modelos estimam médias e validam desvios estatísticos — nunca prometem "horários quentes" nem garantias.
 */

import { hashSeed, mulberry32 } from "./prng.ts";
import { normalizeVolatilityKey } from "./slot-enrichment.ts";

export type HybridModelInput = {
  volatility?: string | null;
  hitFrequencyPct?: number | null;
  rtpPct?: number | null;
  maxWinMultiplier?: number | null;
  hasBonusBuy?: boolean | null;
};

export type HybridBonusModelResult = {
  segment: "Bonus Buy" | "Padrão (sem Bonus Buy)" | "Segmentação desconhecida";
  probabilityPerSpin: number;
  expectedSpins: number;
  logOddsComponents: {
    baseVolatilityIntercept: number;
    hitFrequencyTerm: number;
    bonusBuyTerm: number;
    maxWinTerm: number;
    rtpTerm: number;
  };
  usedHitFrequency: boolean;
  formulaSummary: string;
};

const VOL_SPINS_PRIOR: Record<string, number> = {
  low: 120,
  baixa: 120,
  "low-medium": 150,
  medium: 180,
  media: 180,
  "medium-high": 215,
  "media-alta": 215,
  high: 250,
  alta: 250,
  "very high": 300,
  extreme: 350,
  extrema: 350,
};

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function logit(p: number): number {
  const c = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return Math.log(c / (1 - c));
}

/**
 * Nível 2: Modelo Híbrido em escala log-odds calibrado para evitar probabilidades impossíveis.
 * Segmenta explicitamente jogos com/sem Bonus Buy e incorpora elasticidade de hit_frequency.
 */
export function computeHybridBonusModel(input: HybridModelInput): HybridBonusModelResult {
  const volKey = normalizeVolatilityKey(input.volatility);
  const priorSpins = VOL_SPINS_PRIOR[volKey] ?? 200;
  const baseVolatilityIntercept = logit(1 / priorSpins);

  // Termo de hit_frequency (referência neutra: 25% hit rate)
  let hitFrequencyTerm = 0;
  const usedHitFrequency =
    typeof input.hitFrequencyPct === "number" &&
    Number.isFinite(input.hitFrequencyPct) &&
    input.hitFrequencyPct > 0 &&
    input.hitFrequencyPct <= 80;
  if (usedHitFrequency) {
    const hf = Math.max(5, Math.min(55, input.hitFrequencyPct as number));
    // Em slots, maior hit_frequency correlaciona ligeiramente com bónus mais frequentes
    hitFrequencyTerm = Math.max(-0.32, Math.min(0.32, 0.36 * Math.log(hf / 25)));
  }

  // Segmentação Bonus Buy (jogos com compra de bónus tendem a ter volatilidade natural ligeiramente maior)
  let bonusBuyTerm = 0;
  let segment: HybridBonusModelResult["segment"] = "Segmentação desconhecida";
  if (input.hasBonusBuy === true) {
    segment = "Bonus Buy";
    bonusBuyTerm = -0.08;
  } else if (input.hasBonusBuy === false) {
    segment = "Padrão (sem Bonus Buy)";
    bonusBuyTerm = 0.04;
  }

  // Termo de teto máximo (max win elevado exige bónus mais espaçados para conservar o RTP)
  let maxWinTerm = 0;
  if (typeof input.maxWinMultiplier === "number" && Number.isFinite(input.maxWinMultiplier) && input.maxWinMultiplier > 0) {
    const ratio = Math.max(200, Math.min(100_000, input.maxWinMultiplier)) / 5000;
    maxWinTerm = Math.max(-0.26, Math.min(0.22, -0.14 * Math.log(ratio)));
  }

  // Termo de RTP (RTP mais alto deixa ligeiramente mais margem para features)
  let rtpTerm = 0;
  if (typeof input.rtpPct === "number" && Number.isFinite(input.rtpPct) && input.rtpPct >= 85 && input.rtpPct <= 99.5) {
    rtpTerm = Math.max(-0.08, Math.min(0.08, 0.025 * (input.rtpPct - 96)));
  }

  const z = baseVolatilityIntercept + hitFrequencyTerm + bonusBuyTerm + maxWinTerm + rtpTerm;
  const prob = Math.max(1 / 600, Math.min(1 / 25, sigmoid(z)));
  const expectedSpins = Math.round(1 / prob);

  return {
    segment,
    probabilityPerSpin: Number(prob.toFixed(6)),
    expectedSpins,
    logOddsComponents: {
      baseVolatilityIntercept: Number(baseVolatilityIntercept.toFixed(4)),
      hitFrequencyTerm: Number(hitFrequencyTerm.toFixed(4)),
      bonusBuyTerm: Number(bonusBuyTerm.toFixed(4)),
      maxWinTerm: Number(maxWinTerm.toFixed(4)),
      rtpTerm: Number(rtpTerm.toFixed(4)),
    },
    usedHitFrequency,
    formulaSummary: `logit(p) = ${baseVolatilityIntercept.toFixed(2)} (vol) ${hitFrequencyTerm >= 0 ? "+" : ""}${hitFrequencyTerm.toFixed(2)} (hit_freq) ${bonusBuyTerm >= 0 ? "+" : ""}${bonusBuyTerm.toFixed(2)} (bonus_buy) ${maxWinTerm >= 0 ? "+" : ""}${maxWinTerm.toFixed(2)} (max_win) ${rtpTerm >= 0 ? "+" : ""}${rtpTerm.toFixed(2)} (rtp)`,
  };
}

export type SlotMarkovAnalysis = {
  baseToRespinProb: number;
  baseToBonusProb: number;
  respinContinueProb: number;
  respinToBonusProb: number;
  retriggerProb: number;
  expectedSpinsToBonus: number;
  stdDevSpinsToBonus: number;
  quantiles: {
    p25: number;
    median: number;
    p75: number;
    p90: number;
  };
  stationaryDistribution: {
    basePct: number;
    respinPct: number;
    bonusEntryPct: number;
    retriggerPct: number;
  };
  effectiveBonusTriggerRate: number;
};

/**
 * Cadeia de Markov discreta de 4 estados:
 * 0 = Base, 1 = Respin/Cascata, 2 = Bónus (absorvente na análise de espera), 3 = Retrigger.
 * Resolve exatamente a matriz fundamental N = (I - Q)^-1 para os 2 estados transientes (0 e 1).
 */
export function analyzeSlotMarkovChain(params: {
  bonusProbPerSpin: number;
  hitFrequencyPct?: number | null;
  respinContinueProb?: number;
  retriggerProb?: number;
}): SlotMarkovAnalysis {
  const targetP = Math.max(1 / 700, Math.min(0.25, params.bonusProbPerSpin));
  const hf =
    typeof params.hitFrequencyPct === "number" && Number.isFinite(params.hitFrequencyPct)
      ? Math.max(5, Math.min(60, params.hitFrequencyPct)) / 100
      : 0.25;

  // Probabilidade de entrar em estado de respin/cascata num spin de base
  const pBaseToRespin = Math.max(0.02, Math.min(0.32, hf * 0.45));
  const rContinue = Math.max(0.05, Math.min(0.55, params.respinContinueProb ?? 0.22));
  const retrigger = Math.max(0.01, Math.min(0.35, params.retriggerProb ?? 0.12));

  // Ajusta p(base->bonus) e p(respin->bonus) de forma que a taxa efetiva por spin convirja para targetP
  const bonusBoostInRespin = 1.6;
  const weightBase = 1 - pBaseToRespin;
  const weightRespin = pBaseToRespin / Math.max(0.1, 1 - rContinue);
  const denom = Math.max(1e-6, weightBase + bonusBoostInRespin * weightRespin);
  const pBaseToBonus = Math.max(1e-5, Math.min(0.25, targetP / denom));
  const pRespinToBonus = Math.max(1e-5, Math.min(0.35, pBaseToBonus * bonusBoostInRespin));

  // Sub-matriz transiente Q (2x2):
  // [q00, q01] = [1 - p01 - p02, p01]
  // [q10, q11] = [1 - r - p12,   r  ]
  const q00 = Math.max(0, 1 - pBaseToRespin - pBaseToBonus);
  const q01 = pBaseToRespin;
  const q10 = Math.max(0, 1 - rContinue - pRespinToBonus);
  const q11 = rContinue;

  // M = I - Q
  const m00 = 1 - q00;
  const m01 = -q01;
  const m10 = -q10;
  const m11 = 1 - q11;
  const det = Math.max(1e-12, m00 * m11 - m01 * m10);

  // N = M^-1
  const n00 = m11 / det;
  const n01 = -m01 / det;
  const n10 = -m10 / det;
  const n11 = m00 / det;

  // E[T] = N * 1
  const t0 = n00 + n01;
  const t1 = n10 + n11;

  // Var[T] = (2N - I) * t - t^2 (element-wise)
  const v0 = (2 * n00 - 1) * t0 + 2 * n01 * t1 - t0 * t0;
  const stdDev = Math.sqrt(Math.max(0, v0));

  // Quantis exatos por propagação da distribuição v_k = v_{k-1} * Q (iniciando em Base)
  let s0 = 1;
  let s1 = 0;
  let cdf = 0;
  const maxSteps = Math.min(5000, Math.max(1200, Math.ceil(t0 * 4)));
  let p25 = maxSteps;
  let median = maxSteps;
  let p75 = maxSteps;
  let p90 = maxSteps;
  let found25 = false;
  let found50 = false;
  let found75 = false;
  let found90 = false;

  for (let step = 1; step <= maxSteps; step++) {
    const absorbedNow = s0 * pBaseToBonus + s1 * pRespinToBonus;
    cdf += absorbedNow;
    if (!found25 && cdf >= 0.25) { p25 = step; found25 = true; }
    if (!found50 && cdf >= 0.5) { median = step; found50 = true; }
    if (!found75 && cdf >= 0.75) { p75 = step; found75 = true; }
    if (!found90 && cdf >= 0.9) { p90 = step; found90 = true; break; }
    const next0 = s0 * q00 + s1 * q10;
    const next1 = s0 * q01 + s1 * q11;
    s0 = next0;
    s1 = next1;
  }

  // Distribuição estacionária ergódica (4 estados: Base, Respin, Bonus, Retrigger)
  // Bonus (2) -> Retrigger (3) com prob retrigger, senão -> Base (0)
  // Retrigger (3) -> Retrigger (3) com prob retrigger*0.6, senão -> Base (0)
  let pi = [0.7, 0.25, 0.04, 0.01];
  for (let iter = 0; iter < 500; iter++) {
    const next = [
      pi[0] * q00 + pi[1] * q10 + pi[2] * (1 - retrigger) + pi[3] * (1 - retrigger * 0.6),
      pi[0] * q01 + pi[1] * q11,
      pi[0] * pBaseToBonus + pi[1] * pRespinToBonus,
      pi[2] * retrigger + pi[3] * (retrigger * 0.6),
    ];
    const diff =
      Math.abs(next[0] - pi[0]) +
      Math.abs(next[1] - pi[1]) +
      Math.abs(next[2] - pi[2]) +
      Math.abs(next[3] - pi[3]);
    pi = next;
    if (diff < 1e-10) break;
  }

  return {
    baseToRespinProb: Number(pBaseToRespin.toFixed(5)),
    baseToBonusProb: Number(pBaseToBonus.toFixed(6)),
    respinContinueProb: Number(rContinue.toFixed(4)),
    respinToBonusProb: Number(pRespinToBonus.toFixed(6)),
    retriggerProb: Number(retrigger.toFixed(4)),
    expectedSpinsToBonus: Number(t0.toFixed(1)),
    stdDevSpinsToBonus: Number(stdDev.toFixed(1)),
    quantiles: { p25, median, p75, p90 },
    stationaryDistribution: {
      basePct: Number((pi[0] * 100).toFixed(2)),
      respinPct: Number((pi[1] * 100).toFixed(2)),
      bonusEntryPct: Number((pi[2] * 100).toFixed(3)),
      retriggerPct: Number((pi[3] * 100).toFixed(3)),
    },
    effectiveBonusTriggerRate: Number(pi[2].toFixed(6)),
  };
}

export type FastMonteCarloResult = {
  spinsSimulated: number;
  bonusesHit: number;
  observedRate: number;
  observedOneInN: number | null;
  wilson95RateLow: number;
  wilson95RateHigh: number;
  wilson95SpinsLow: number | null;
  wilson95SpinsHigh: number | null;
  observedMeanWaitSpins: number | null;
  observedMedianWaitSpins: number | null;
  observedP90WaitSpins: number | null;
  markovExpectedSpins: number;
  markovDeltaPct: number | null;
  seed: number;
  durationMs: number;
};

/**
 * Simulação Monte Carlo determinística usando a mesma Cadeia de Markov (Mulberry32).
 * Corre 25.000–250.000 spins em poucos milissegundos com IC 95% de Wilson.
 */
export function runFastSlotMonteCarlo(params: {
  markov: SlotMarkovAnalysis;
  spins?: number;
  seed?: string | number;
}): FastMonteCarloResult {
  const startMs = Date.now();
  const spins = Math.max(1_000, Math.min(250_000, Math.floor(params.spins ?? 25_000)));
  const numericSeed = hashSeed(params.seed ?? "marb0ro-slot-mc-v1");
  const rng = mulberry32(numericSeed);
  const m = params.markov;

  let state: 0 | 1 = 0; // 0 = base, 1 = respin
  let bonusesHit = 0;
  let spinsSinceBonus = 0;
  const waits: number[] = [];

  for (let i = 0; i < spins; i++) {
    spinsSinceBonus += 1;
    const u = rng();
    if (state === 0) {
      if (u < m.baseToBonusProb) {
        bonusesHit += 1;
        waits.push(spinsSinceBonus);
        spinsSinceBonus = 0;
        state = 0;
      } else if (u < m.baseToBonusProb + m.baseToRespinProb) {
        state = 1;
      } else {
        state = 0;
      }
    } else {
      if (u < m.respinToBonusProb) {
        bonusesHit += 1;
        waits.push(spinsSinceBonus);
        spinsSinceBonus = 0;
        state = 0;
      } else if (u < m.respinToBonusProb + m.respinContinueProb) {
        state = 1;
      } else {
        state = 0;
      }
    }
  }

  const pHat = bonusesHit / spins;
  const z = 1.959963984540054;
  const z2 = z * z;
  const denom = 1 + z2 / spins;
  const centre = (pHat + z2 / (2 * spins)) / denom;
  const margin = (z * Math.sqrt((pHat * (1 - pHat) + z2 / (4 * spins)) / spins)) / denom;
  const low = Math.max(0, centre - margin);
  const high = Math.min(1, centre + margin);

  let observedMeanWaitSpins: number | null = null;
  let observedMedianWaitSpins: number | null = null;
  let observedP90WaitSpins: number | null = null;
  if (waits.length > 0) {
    observedMeanWaitSpins = Number(
      (waits.reduce((sum, w) => sum + w, 0) / waits.length).toFixed(1),
    );
    const sorted = [...waits].sort((a, b) => a - b);
    observedMedianWaitSpins = sorted[Math.floor(0.5 * (sorted.length - 1))];
    observedP90WaitSpins = sorted[Math.floor(0.9 * (sorted.length - 1))];
  }

  const observedOneInN = bonusesHit > 0 ? Math.round(spins / bonusesHit) : null;
  const markovDeltaPct =
    observedOneInN !== null && m.expectedSpinsToBonus > 0
      ? Number((((observedOneInN - m.expectedSpinsToBonus) / m.expectedSpinsToBonus) * 100).toFixed(1))
      : null;

  return {
    spinsSimulated: spins,
    bonusesHit,
    observedRate: Number(pHat.toFixed(6)),
    observedOneInN,
    wilson95RateLow: Number(low.toFixed(6)),
    wilson95RateHigh: Number(high.toFixed(6)),
    wilson95SpinsLow: high > 0 ? Math.round(1 / high) : null,
    wilson95SpinsHigh: low > 0 ? Math.round(1 / low) : null,
    observedMeanWaitSpins,
    observedMedianWaitSpins,
    observedP90WaitSpins,
    markovExpectedSpins: m.expectedSpinsToBonus,
    markovDeltaPct,
    seed: numericSeed,
    durationMs: Date.now() - startMs,
  };
}

export type BayesianHmmAnomalyResult = {
  spinsObserved: number;
  bonusesObserved: number;
  expectedBonusesUnderNull: number;
  posteriorProbs: {
    lowerRate: number;
    baselineIid: number;
    higherRate: number;
  };
  bayesFactorAltVsNull: number;
  verdict: "amostra_insuficiente" | "consistente_rng" | "variancia_notavel" | "anomalia_estatistica";
  explanation: string;
  disclaimer: string;
};

function logBinomProb(k: number, n: number, p: number): number {
  const safeP = Math.max(1e-7, Math.min(1 - 1e-7, p));
  return k * Math.log(safeP) + (n - k) * Math.log(1 - safeP);
}

/**
 * Nível 3: Inferência Bayesiana HMM / Regime sobre a sequência observada.
 * Compara a hipótese nula (RNG certificado i.i.d. à taxa base) contra dois regimes
 * alternativos (0,65× e 1,55×) usando Fator de Bayes exato.
 * Em slots reguladas, serve para auditar desvios/anomalias — nunca para prometer "máquina quente".
 */
export function evaluateBayesianHmmAnomaly(params: {
  baseProbPerSpin: number;
  spins: number;
  bonuses: number;
  /** Opcional: sequência binária explícita (0 = sem bónus, 1 = bónus) para filtro HMM Forward */
  spinSequence?: Array<0 | 1>;
}): BayesianHmmAnomalyResult {
  const pBase = Math.max(1e-5, Math.min(0.4, params.baseProbPerSpin));
  const spins = Math.max(0, Math.floor(params.spins));
  const bonuses = Math.max(0, Math.min(spins, Math.floor(params.bonuses)));
  const expectedBonusesUnderNull = Number((spins * pBase).toFixed(2));
  const disclaimer =
    "Sob RNG certificado (SRIJ), cada spin é independente (i.i.d.). Este teste bayesiano avalia apenas se a amostra observada desvia do esperado por variância ou possível erro de parâmetro — não prevê o próximo spin.";

  if (spins < 30) {
    return {
      spinsObserved: spins,
      bonusesObserved: bonuses,
      expectedBonusesUnderNull,
      posteriorProbs: { lowerRate: 0.15, baselineIid: 0.7, higherRate: 0.15 },
      bayesFactorAltVsNull: 1,
      verdict: "amostra_insuficiente",
      explanation: `Apenas ${spins} spins registados (<30). Com amostras pequenas, a variância domina completamente.`,
      disclaimer,
    };
  }

  // Priors conservadores favorecendo o RNG certificado i.i.d. (70% base, 15% cada regime alternativo)
  const pLow = Math.max(1e-5, pBase * 0.65);
  const pHigh = Math.min(0.45, pBase * 1.55);

  let logLikLow: number;
  let logLikBase: number;
  let logLikHigh: number;

  if (params.spinSequence && params.spinSequence.length >= 30) {
    // Filtro Forward em log-space para a sequência explícita (captura transições suaves de regime)
    const seq = params.spinSequence;
    const states = [pLow, pBase, pHigh];
    const logPost = [Math.log(0.15), Math.log(0.7), Math.log(0.15)];
    for (const obs of seq) {
      for (let s = 0; s < 3; s++) {
        const p = states[s];
        logPost[s] += obs === 1 ? Math.log(Math.max(1e-7, p)) : Math.log(Math.max(1e-7, 1 - p));
      }
    }
    logLikLow = logPost[0] - Math.log(0.15);
    logLikBase = logPost[1] - Math.log(0.7);
    logLikHigh = logPost[2] - Math.log(0.15);
  } else {
    logLikLow = logBinomProb(bonuses, spins, pLow);
    logLikBase = logBinomProb(bonuses, spins, pBase);
    logLikHigh = logBinomProb(bonuses, spins, pHigh);
  }

  const logPrior = [Math.log(0.15), Math.log(0.7), Math.log(0.15)];
  const logJoint = [logPrior[0] + logLikLow, logPrior[1] + logLikBase, logPrior[2] + logLikHigh];
  const maxLog = Math.max(...logJoint);
  const expJoint = logJoint.map((v) => Math.exp(v - maxLog));
  const norm = expJoint[0] + expJoint[1] + expJoint[2];
  const posteriorProbs = {
    lowerRate: Number((expJoint[0] / norm).toFixed(4)),
    baselineIid: Number((expJoint[1] / norm).toFixed(4)),
    higherRate: Number((expJoint[2] / norm).toFixed(4)),
  };

  // Fator de Bayes: média ponderada das hipóteses alternativas vs hipótese nula i.i.d.
  const logAltAvg = Math.log(0.5 * Math.exp(logLikLow - maxLog) + 0.5 * Math.exp(logLikHigh - maxLog)) + maxLog;
  const bayesFactorAltVsNull = Number(Math.max(0.01, Math.min(999, Math.exp(logAltAvg - logLikBase))).toFixed(2));

  let verdict: BayesianHmmAnomalyResult["verdict"] = "consistente_rng";
  let explanation = `Amostra consistente com o RNG i.i.d. esperado (${bonuses} bónus observados vs ${expectedBonusesUnderNull} esperados; BF=${bayesFactorAltVsNull}).`;
  if (bayesFactorAltVsNull >= 10) {
    verdict = "anomalia_estatistica";
    explanation = `Desvio estatístico forte (BF=${bayesFactorAltVsNull} ≥ 10; ${bonuses} vs ${expectedBonusesUnderNull} esperados). Pode indicar variância extrema rara ou frequência base diferente da estimada — não implica continuidade futura.`;
  } else if (bayesFactorAltVsNull >= 3) {
    verdict = "variancia_notavel";
    explanation = `Variância moderada (BF=${bayesFactorAltVsNull}; ${bonuses} vs ${expectedBonusesUnderNull} esperados). Ainda compatível com oscilações normais de curto/médio prazo.`;
  }

  return {
    spinsObserved: spins,
    bonusesObserved: bonuses,
    expectedBonusesUnderNull,
    posteriorProbs,
    bayesFactorAltVsNull,
    verdict,
    explanation,
    disclaimer,
  };
}
