import type { HistoricalMatchResult } from "./team-strength.ts";

/**
 * Fase 2 — Laboratório quantitativo.
 * Inspirado em:
 * - martineastwood/penaltyblog (Dixon-Coles time-decay + τ low-score + Elo)
 * - Reymes/football-match-prediction (validação estrita walk-forward comparando modelos)
 * - finite-sample/streamcal (calibração incremental com fator de esquecimento exponencial)
 * - Temperature Scaling (minimiza Log-Loss preservando o ranking das probabilidades)
 */

export type ModelName = "elo" | "poisson" | "dixon_coles" | "hybrid";

export type ModelMetrics = {
  model: ModelName;
  sampleSize: number;
  brierScore: number; // multi-class Brier [0..2], menor é melhor
  logLoss: number; // menor é melhor
  ece: number; // Expected Calibration Error [0..1], menor é melhor
  hitRate: number; // taxa de acerto da classe de maior probabilidade [0..1]
};

export type CalibrationBin = {
  binIndex: number;
  rangeLabel: string;
  weightSum: number;
  meanPredicted: number;
  empiricalRate: number;
  calibrationGap: number;
};

export type QuantLabReport = {
  evaluatedAt: string;
  matchesConsidered: number;
  walkForwardEvaluated: number;
  recommendedTemperature: number; // T em [0.60, 2.20]
  winnerModel: ModelName | null;
  models: ModelMetrics[];
  temperatureImprovementLogLoss: number; // positivo = melhoria real
  streamingBins: CalibrationBin[];
  note: string;
};

const EPS = 1e-6;
const MAX_GOALS = 6;

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;
}

function logFactorial(n: number): number {
  let acc = 0;
  for (let i = 2; i <= n; i += 1) acc += Math.log(i);
  return acc;
}

const LOG_FACT = Array.from({ length: MAX_GOALS + 1 }, (_, i) => logFactorial(i));

function poissonPmf(k: number, lambda: number): number {
  const safeL = clamp(lambda, 0.05, 8);
  return Math.exp(k * Math.log(safeL) - safeL - LOG_FACT[k]);
}

/** Correção exata de baixos resultados Dixon-Coles τ(x,y,λ,μ,ρ). */
export function dixonColesTau(
  homeGoals: number,
  awayGoals: number,
  lambdaHome: number,
  lambdaAway: number,
  rho: number
): number {
  if (homeGoals === 0 && awayGoals === 0) return Math.max(0.05, 1 - lambdaHome * lambdaAway * rho);
  if (homeGoals === 0 && awayGoals === 1) return Math.max(0.05, 1 + lambdaHome * rho);
  if (homeGoals === 1 && awayGoals === 0) return Math.max(0.05, 1 + lambdaAway * rho);
  if (homeGoals === 1 && awayGoals === 1) return Math.max(0.05, 1 - rho);
  return 1;
}

/** Calcula 1X2 através de matriz Poisson com ou sem correção Dixon-Coles. */
export function computeTripleFromLambdas(
  lambdaHome: number,
  lambdaAway: number,
  rho = 0
): { home: number; draw: number; away: number } {
  let pH = 0;
  let pD = 0;
  let pA = 0;
  let total = 0;
  for (let i = 0; i <= MAX_GOALS; i += 1) {
    const pi = poissonPmf(i, lambdaHome);
    for (let j = 0; j <= MAX_GOALS; j += 1) {
      const tau = rho !== 0 ? dixonColesTau(i, j, lambdaHome, lambdaAway, rho) : 1;
      const cell = pi * poissonPmf(j, lambdaAway) * tau;
      total += cell;
      if (i > j) pH += cell;
      else if (i === j) pD += cell;
      else pA += cell;
    }
  }
  const norm = Math.max(EPS, total);
  return { home: pH / norm, draw: pD / norm, away: pA / norm };
}

/** Aplica Temperature Scaling num vetor de probabilidades (preserva ranking). */
export function applyTemperatureScaling(
  probs: { home: number; draw: number; away: number },
  temperature: number
): { home: number; draw: number; away: number } {
  const T = clamp(temperature, 0.55, 2.5);
  const invT = 1 / T;
  const lh = Math.log(clamp(probs.home, EPS, 1)) * invT;
  const ld = Math.log(clamp(probs.draw, EPS, 1)) * invT;
  const la = Math.log(clamp(probs.away, EPS, 1)) * invT;
  const m = Math.max(lh, ld, la);
  const eh = Math.exp(lh - m);
  const ed = Math.exp(ld - m);
  const ea = Math.exp(la - m);
  const s = Math.max(EPS, eh + ed + ea);
  return { home: eh / s, draw: ed / s, away: ea / s };
}

/** Aplica Temperature Scaling numa probabilidade binária (0..1). */
export function applyBinaryTemperatureScaling(prob: number, temperature: number): number {
  const p = clamp(prob, 0.01, 0.99);
  const T = clamp(temperature, 0.55, 2.5);
  const logit = Math.log(p / (1 - p));
  return Number((1 / (1 + Math.exp(-logit / T))).toFixed(4));
}

export type TripleObservation = {
  probs: { home: number; draw: number; away: number };
  actual: 0 | 1 | 2; // 0=home, 1=draw, 2=away
};

/** Ajusta scalar T minimizando Log-Loss multi-classe (busca em grelha + refinamento). */
export function fitTemperatureScaling(observations: TripleObservation[]): {
  temperature: number;
  baseLogLoss: number;
  scaledLogLoss: number;
} {
  if (observations.length < 15) {
    return { temperature: 1, baseLogLoss: 0, scaledLogLoss: 0 };
  }
  const evalLL = (T: number) => {
    let sum = 0;
    for (const o of observations) {
      const scaled = applyTemperatureScaling(o.probs, T);
      const pActual = o.actual === 0 ? scaled.home : o.actual === 1 ? scaled.draw : scaled.away;
      sum += -Math.log(clamp(pActual, EPS, 1));
    }
    return sum / observations.length;
  };
  const baseLogLoss = evalLL(1);
  let bestT = 1;
  let bestLL = baseLogLoss;
  for (let t = 0.65; t <= 2.2; t += 0.05) {
    const ll = evalLL(t);
    if (ll < bestLL) {
      bestLL = ll;
      bestT = t;
    }
  }
  // Fine local pass
  for (let t = Math.max(0.55, bestT - 0.05); t <= Math.min(2.5, bestT + 0.05); t += 0.01) {
    const ll = evalLL(t);
    if (ll < bestLL) {
      bestLL = ll;
      bestT = t;
    }
  }
  return {
    temperature: Number(bestT.toFixed(2)),
    baseLogLoss: Number(baseLogLoss.toFixed(4)),
    scaledLogLoss: Number(bestLL.toFixed(4)),
  };
}

/**
 * Calibração incremental por bins com fator de esquecimento exponencial
 * (padrão finite-sample/streamcal) — prioriza erros recentes sobre regimes antigos.
 */
export function computeStreamingCalibrationBins(
  observations: Array<{ prob: number; outcome: 0 | 1 }>,
  forgettingFactor = 0.96,
  numBins = 5
): CalibrationBin[] {
  const gamma = clamp(forgettingFactor, 0.85, 0.995);
  const wSum = new Array<number>(numBins).fill(0);
  const pSum = new Array<number>(numBins).fill(0);
  const ySum = new Array<number>(numBins).fill(0);

  for (const obs of observations) {
    const p = clamp(obs.prob, 0.01, 0.99);
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor(p * numBins)));
    for (let b = 0; b < numBins; b += 1) {
      wSum[b] *= gamma;
      pSum[b] *= gamma;
      ySum[b] *= gamma;
    }
    wSum[idx] += 1;
    pSum[idx] += p;
    ySum[idx] += obs.outcome;
  }

  return Array.from({ length: numBins }, (_, i) => {
    const lo = Math.round((i / numBins) * 100);
    const hi = Math.round(((i + 1) / numBins) * 100);
    const w = wSum[i];
    const meanPredicted = w > 1e-6 ? pSum[i] / w : (i + 0.5) / numBins;
    const empiricalRate = w > 1e-6 ? ySum[i] / w : meanPredicted;
    return {
      binIndex: i,
      rangeLabel: `${lo}-${hi}%`,
      weightSum: Number(w.toFixed(2)),
      meanPredicted: Number(meanPredicted.toFixed(4)),
      empiricalRate: Number(empiricalRate.toFixed(4)),
      calibrationGap: Number((meanPredicted - empiricalRate).toFixed(4)),
    };
  });
}

function summarizeModelMetrics(model: ModelName, obs: TripleObservation[]): ModelMetrics {
  if (obs.length === 0) {
    return { model, sampleSize: 0, brierScore: 0, logLoss: 0, ece: 0, hitRate: 0 };
  }
  let brier = 0;
  let ll = 0;
  let hits = 0;
  const binObs: Array<{ prob: number; outcome: 0 | 1 }> = [];

  for (const o of obs) {
    const pArr = [o.probs.home, o.probs.draw, o.probs.away];
    const yArr = [o.actual === 0 ? 1 : 0, o.actual === 1 ? 1 : 0, o.actual === 2 ? 1 : 0];
    for (let k = 0; k < 3; k += 1) brier += (pArr[k] - yArr[k]) ** 2;
    ll += -Math.log(clamp(pArr[o.actual], EPS, 1));
    const predIdx = pArr[0] >= pArr[1] && pArr[0] >= pArr[2] ? 0 : pArr[1] >= pArr[2] ? 1 : 2;
    if (predIdx === o.actual) hits += 1;
    binObs.push({ prob: pArr[predIdx], outcome: predIdx === o.actual ? 1 : 0 });
  }

  const bins = computeStreamingCalibrationBins(binObs, 0.99, 5);
  const totalW = bins.reduce((s, b) => s + b.weightSum, 0) || 1;
  const ece = bins.reduce((s, b) => s + (b.weightSum / totalW) * Math.abs(b.calibrationGap), 0);

  return {
    model,
    sampleSize: obs.length,
    brierScore: Number((brier / obs.length).toFixed(4)),
    logLoss: Number((ll / obs.length).toFixed(4)),
    ece: Number(ece.toFixed(4)),
    hitRate: Number((hits / obs.length).toFixed(4)),
  };
}

function teamKey(leagueId: string, name: string): string {
  return `${leagueId.toLowerCase()}::${name.trim().toLowerCase()}`;
}

/**
 * Executa comparação estritamente walk-forward (zero look-ahead leakage)
 * entre 4 modelos reais: Elo, Poisson, Dixon-Coles (τ) e Híbrido.
 */
export function runQuantLabComparison(
  history: HistoricalMatchResult[],
  options: { maxMatches?: number; warmupMatches?: number; nowIso?: string } = {}
): QuantLabReport {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const maxMatches = Math.max(80, Math.min(800, options.maxMatches ?? 500));
  const sorted = [...history]
    .filter(
      (r) =>
        r &&
        Number.isFinite(Date.parse(r.kickoff)) &&
        Number.isInteger(r.homeGoals) &&
        Number.isInteger(r.awayGoals)
    )
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

  const slice = sorted.length > maxMatches ? sorted.slice(sorted.length - maxMatches) : sorted;
  const warmup = options.warmupMatches ?? Math.max(25, Math.floor(slice.length * 0.25));

  if (slice.length < 40) {
    return {
      evaluatedAt: nowIso,
      matchesConsidered: slice.length,
      walkForwardEvaluated: 0,
      recommendedTemperature: 1,
      winnerModel: null,
      models: [],
      temperatureImprovementLogLoss: 0,
      streamingBins: [],
      note: `Amostra insuficiente (${slice.length}/40 jogos) para validação walk-forward.`,
    };
  }

  // Online states updated STRICTLY AFTER predicting each match
  const elo = new Map<string, number>();
  const stats = new Map<string, { gf: number; ga: number; n: number; lastTs: number }>();
  let globalGoals = 0;
  let globalMatches = 0;
  let homeAdvGoals = 0;

  const eloObs: TripleObservation[] = [];
  const poissonObs: TripleObservation[] = [];
  const dcObs: TripleObservation[] = [];
  const hybridObs: TripleObservation[] = [];
  const topClassStream: Array<{ prob: number; outcome: 0 | 1 }> = [];

  const decayHalfLifeMs = 120 * 86_400_000;
  const dcRho = -0.09; // correção clássica Dixon-Coles para empates baixos

  for (let i = 0; i < slice.length; i += 1) {
    const m = slice[i];
    const ts = Date.parse(m.kickoff);
    const hk = teamKey(m.leagueId, m.home);
    const ak = teamKey(m.leagueId, m.away);
    const rH = elo.get(hk) ?? 1500;
    const rA = elo.get(ak) ?? 1500;

    if (i >= warmup && globalMatches >= 20) {
      const actual: 0 | 1 | 2 = m.homeGoals > m.awayGoals ? 0 : m.homeGoals === m.awayGoals ? 1 : 2;

      // 1. Elo baseline
      const diff = rH + 55 - rA;
      const winExp = 1 / (1 + Math.pow(10, -diff / 400));
      const pDrawElo = clamp(0.28 - 0.16 * Math.abs(diff / 400), 0.14, 0.31);
      const pHomeElo = clamp((1 - pDrawElo) * winExp, 0.03, 0.92);
      const pAwayElo = clamp(1 - pDrawElo - pHomeElo, 0.03, 0.92);
      const sE = pHomeElo + pDrawElo + pAwayElo;
      const pElo = { home: pHomeElo / sE, draw: pDrawElo / sE, away: pAwayElo / sE };

      // 2. Time-decay Poisson with shrinkage toward league/global average
      const avgTeamGoals = Math.max(0.8, globalGoals / (2 * globalMatches));
      const adv = clamp(homeAdvGoals / globalMatches, 0.05, 0.45);
      const sh = stats.get(hk) ?? { gf: 0, ga: 0, n: 0, lastTs: ts };
      const sa = stats.get(ak) ?? { gf: 0, ga: 0, n: 0, lastTs: ts };
      const prior = 6;
      const hAtk = (sh.gf + prior * avgTeamGoals) / (sh.n + prior) / avgTeamGoals;
      const hDef = (sh.ga + prior * avgTeamGoals) / (sh.n + prior) / avgTeamGoals;
      const aAtk = (sa.gf + prior * avgTeamGoals) / (sa.n + prior) / avgTeamGoals;
      const aDef = (sa.ga + prior * avgTeamGoals) / (sa.n + prior) / avgTeamGoals;

      const lamH = clamp((avgTeamGoals + adv * 0.5) * hAtk * aDef, 0.25, 4.2);
      const lamA = clamp((avgTeamGoals - adv * 0.5) * aAtk * hDef, 0.2, 3.8);

      const pPoi = computeTripleFromLambdas(lamH, lamA, 0);
      const pDc = computeTripleFromLambdas(lamH, lamA, dcRho);

      // 3. Hybrid blend (Dixon-Coles 65% + Elo 35%)
      const pHyb = {
        home: 0.65 * pDc.home + 0.35 * pElo.home,
        draw: 0.65 * pDc.draw + 0.35 * pElo.draw,
        away: 0.65 * pDc.away + 0.35 * pElo.away,
      };

      eloObs.push({ probs: pElo, actual });
      poissonObs.push({ probs: pPoi, actual });
      dcObs.push({ probs: pDc, actual });
      hybridObs.push({ probs: pHyb, actual });

      const arr = [pHyb.home, pHyb.draw, pHyb.away];
      const predIdx = arr[0] >= arr[1] && arr[0] >= arr[2] ? 0 : arr[1] >= arr[2] ? 1 : 2;
      topClassStream.push({ prob: arr[predIdx], outcome: predIdx === actual ? 1 : 0 });
    }

    // Update online states AFTER prediction (zero leakage)
    const outcomeH = m.homeGoals > m.awayGoals ? 1 : m.homeGoals === m.awayGoals ? 0.5 : 0;
    const expH = 1 / (1 + Math.pow(10, -(rH + 55 - rA) / 400));
    const goalMarginMult = 1 + 0.15 * Math.min(3, Math.abs(m.homeGoals - m.awayGoals));
    const kFactor = 20 * goalMarginMult;
    elo.set(hk, rH + kFactor * (outcomeH - expH));
    elo.set(ak, rA + kFactor * (expH - outcomeH));

    const prevH = stats.get(hk) ?? { gf: 0, ga: 0, n: 0, lastTs: ts };
    const wH = Math.exp(-Math.max(0, ts - prevH.lastTs) / decayHalfLifeMs);
    stats.set(hk, {
      gf: prevH.gf * wH + m.homeGoals,
      ga: prevH.ga * wH + m.awayGoals,
      n: prevH.n * wH + 1,
      lastTs: ts,
    });

    const prevA = stats.get(ak) ?? { gf: 0, ga: 0, n: 0, lastTs: ts };
    const wA = Math.exp(-Math.max(0, ts - prevA.lastTs) / decayHalfLifeMs);
    stats.set(ak, {
      gf: prevA.gf * wA + m.awayGoals,
      ga: prevA.ga * wA + m.homeGoals,
      n: prevA.n * wA + 1,
      lastTs: ts,
    });

    globalGoals += m.homeGoals + m.awayGoals;
    globalMatches += 1;
    homeAdvGoals += m.homeGoals - m.awayGoals;
  }

  const models: ModelMetrics[] = [
    summarizeModelMetrics("elo", eloObs),
    summarizeModelMetrics("poisson", poissonObs),
    summarizeModelMetrics("dixon_coles", dcObs),
    summarizeModelMetrics("hybrid", hybridObs),
  ].sort((a, b) => a.logLoss - b.logLoss || a.brierScore - b.brierScore);

  const winnerModel = models[0]?.sampleSize > 0 ? models[0].model : null;
  const tempFit = fitTemperatureScaling(hybridObs);
  const improvement = Number((tempFit.baseLogLoss - tempFit.scaledLogLoss).toFixed(4));
  const streamingBins = computeStreamingCalibrationBins(topClassStream, 0.96, 5);

  return {
    evaluatedAt: nowIso,
    matchesConsidered: slice.length,
    walkForwardEvaluated: hybridObs.length,
    recommendedTemperature: tempFit.temperature,
    winnerModel,
    models,
    temperatureImprovementLogLoss: improvement,
    streamingBins,
    note: winnerModel
      ? `Melhor modelo walk-forward: ${winnerModel} (Log-Loss ${models[0].logLoss.toFixed(3)}, Brier ${models[0].brierScore.toFixed(3)}, T=${tempFit.temperature.toFixed(2)}).`
      : "A acumular jogos para comparar modelos.",
  };
}
