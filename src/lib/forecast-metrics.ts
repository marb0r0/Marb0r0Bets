/**
 * Métricas de previsão 1X2 e utilitários de validação out-of-sample.
 * Funções puras, sem dependências de UI ou de armazenamento.
 */

export type Triple = { home: number; draw: number; away: number };
/** 0 = vitória da casa, 1 = empate, 2 = vitória de fora. */
export type OutcomeIndex = 0 | 1 | 2;

export type ScoredForecast = {
  model: Triple;
  market: Triple;
  outcome: OutcomeIndex;
};

export type ForecastScores = {
  n: number;
  brier: number;
  logLoss: number;
  rps: number;
};

const EPS = 1e-9;

function asArray(t: Triple): [number, number, number] {
  return [t.home, t.draw, t.away];
}

export function isValidTriple(t: Triple | null | undefined): t is Triple {
  if (!t) return false;
  const a = asArray(t);
  if (!a.every((v) => Number.isFinite(v) && v >= 0)) return false;
  const s = a[0] + a[1] + a[2];
  return Math.abs(s - 1) < 1e-3;
}

export function normalizeTriple(t: Triple): Triple {
  const s = t.home + t.draw + t.away;
  if (!Number.isFinite(s) || s <= 0) throw new RangeError("Distribuição inválida.");
  return { home: t.home / s, draw: t.draw / s, away: t.away / s };
}

export function brierTriple(t: Triple, outcome: OutcomeIndex): number {
  const p = asArray(t);
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const o = i === outcome ? 1 : 0;
    sum += (p[i] - o) ** 2;
  }
  return sum;
}

export function logLossTriple(t: Triple, outcome: OutcomeIndex): number {
  return -Math.log(Math.max(EPS, asArray(t)[outcome]));
}

/** Ranked Probability Score (ordinal: casa < empate < fora), normalizado por (K-1)=2. */
export function rpsTriple(t: Triple, outcome: OutcomeIndex): number {
  const p = asArray(t);
  const o: number[] = [0, 0, 0];
  o[outcome] = 1;
  let cumP = 0;
  let cumO = 0;
  let sum = 0;
  for (let i = 0; i < 2; i++) {
    cumP += p[i];
    cumO += o[i];
    sum += (cumP - cumO) ** 2;
  }
  return sum / 2;
}

export function scoreForecasts(rows: Array<{ p: Triple; outcome: OutcomeIndex }>): ForecastScores | null {
  if (rows.length === 0) return null;
  let b = 0;
  let l = 0;
  let r = 0;
  for (const row of rows) {
    b += brierTriple(row.p, row.outcome);
    l += logLossTriple(row.p, row.outcome);
    r += rpsTriple(row.p, row.outcome);
  }
  const n = rows.length;
  return { n, brier: b / n, logLoss: l / n, rps: r / n };
}

/** Pool logarítmico com peso `w` no modelo e `1-w` no mercado. */
export function logPool(model: Triple, market: Triple, w: number): Triple {
  if (!Number.isFinite(w) || w < 0 || w > 1) throw new RangeError("Peso do modelo deve estar entre 0 e 1.");
  const m = asArray(model);
  const k = asArray(market);
  const raw = m.map((v, i) => Math.pow(Math.max(EPS, v), w) * Math.pow(Math.max(EPS, k[i]), 1 - w));
  const total = raw[0] + raw[1] + raw[2];
  return { home: raw[0] / total, draw: raw[1] / total, away: raw[2] / total };
}

/**
 * Procura, numa grelha, o peso do modelo que minimiza o Log Loss do pool logarítmico.
 * Deve ser ajustado apenas com previsões anteriores ao período de teste.
 */
export function fitBlendWeight(
  rows: ScoredForecast[],
  options: { step?: number; minRows?: number } = {}
): { weight: number; logLoss: number; n: number } | null {
  const step = options.step ?? 0.05;
  const minRows = options.minRows ?? 50;
  if (!(step > 0 && step <= 1)) throw new RangeError("Passo da grelha inválido.");
  if (rows.length < minRows) return null;
  let best: { weight: number; logLoss: number } | null = null;
  const steps = Math.round(1 / step);
  for (let i = 0; i <= steps; i++) {
    const w = Math.min(1, i * step);
    let sum = 0;
    for (const row of rows) sum += logLossTriple(logPool(row.model, row.market, w), row.outcome);
    const ll = sum / rows.length;
    if (!best || ll < best.logLoss - 1e-12) best = { weight: w, logLoss: ll };
  }
  return best ? { weight: Number(best.weight.toFixed(4)), logLoss: best.logLoss, n: rows.length } : null;
}

/** PRNG determinístico (mulberry32) para bootstrap reprodutível. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type BootstrapInterval = { mean: number; low: number; high: number; n: number };

/**
 * Intervalo de confiança bootstrap (percentil) para a média de diferenças emparelhadas.
 * Para Log Loss, diferenças negativas (A - B) significam que A é melhor do que B.
 */
export function pairedBootstrapMeanDiff(
  diffs: number[],
  options: { iterations?: number; confidence?: number; seed?: number } = {}
): BootstrapInterval | null {
  const iterations = options.iterations ?? 2000;
  const confidence = options.confidence ?? 0.95;
  const seed = options.seed ?? 12345;
  if (!(confidence > 0 && confidence < 1)) throw new RangeError("Confiança inválida.");
  const clean = diffs.filter((d) => Number.isFinite(d));
  const n = clean.length;
  if (n < 2) return null;
  const rand = seededRandom(seed);
  const means: number[] = new Array(iterations);
  for (let it = 0; it < iterations; it++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += clean[Math.floor(rand() * n)];
    means[it] = s / n;
  }
  means.sort((a, b) => a - b);
  const alpha = (1 - confidence) / 2;
  const lowIdx = Math.max(0, Math.floor(alpha * iterations));
  const highIdx = Math.min(iterations - 1, Math.ceil((1 - alpha) * iterations) - 1);
  const mean = clean.reduce((s, v) => s + v, 0) / n;
  return { mean, low: means[lowIdx], high: means[highIdx], n };
}

/**
 * Fator de encolhimento da stake conforme a amostra disponível (0..1).
 * Com poucos jogos por equipa a estimativa é incerta, logo a stake é reduzida.
 */
export function sampleShrinkFactor(sampleSize: number, fullConfidenceAt = 60): number {
  if (!Number.isFinite(sampleSize) || sampleSize <= 0) return 0;
  if (!(fullConfidenceAt > 0)) throw new RangeError("Amostra de referência inválida.");
  return Math.min(1, sampleSize / fullConfidenceAt);
}
