// Adaptive risk control and capital survival module:
// exposure caps by league/market/correlation, conservative fractional Kelly staking,
// deterministic Monte Carlo drawdown simulation, and automatic strategy suspension.
// Pure browser + Node 22 TypeScript module.

export interface AdaptiveOpenExposure {
  id: string;
  matchId: string;
  league: string;
  market: string;
  stake: number;
  correlationGroup?: string;
}

export interface AdaptiveRiskConfig {
  kellyFraction?: number; // default 0.25 (quarter Kelly)
  maxSingleBetPct?: number; // default 0.02 (2% bankroll)
  maxLeagueExposurePct?: number; // default 0.04 (4%)
  maxMarketExposurePct?: number; // default 0.05 (5%)
  maxCorrelatedExposurePct?: number; // default 0.03 (3%)
  minEdge?: number; // default 0.02
  maxHistoricalDrawdownSuspend?: number; // default 0.22 (22%)
  minStrategySampleForSuspension?: number; // default 40
  suspensionMaxRoi?: number; // default -0.08 (-8%)
  suspensionMaxPValue?: number; // default 0.05
}

export interface AdaptiveRiskInput {
  bankroll: number;
  modelProb: number;
  odds: number;
  league: string;
  market: string;
  matchId: string;
  correlationGroup?: string;
  /** Epistemic/uncertainty multiplier (0..1) applied to stake */
  uncertaintyMultiplier?: number;
  openExposures: AdaptiveOpenExposure[];
  /** Strategy-level recent performance for automatic suspension */
  strategyStats?: {
    sampleSize: number;
    roi: number;
    currentDrawdownPct: number;
    degradationPValue?: number | null;
  };
  config?: AdaptiveRiskConfig;
}

export interface AdaptiveRiskDecision {
  allowed: boolean;
  suspended: boolean;
  rawEdge: number;
  fullKellyPct: number;
  recommendedStakePct: number;
  recommendedStakeEuro: number;
  leagueRemainingEuro: number;
  marketRemainingEuro: number;
  correlatedRemainingEuro: number;
  reasons: string[];
  summary: string;
}

export interface DrawdownSimulationReport {
  runs: number;
  horizonBets: number;
  medianFinalBankroll: number;
  p05FinalBankroll: number;
  medianMaxDrawdownPct: number;
  p95MaxDrawdownPct: number;
  ruinProbability: number;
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

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[idx];
}

export function evaluateAdaptiveRisk(input: AdaptiveRiskInput): AdaptiveRiskDecision {
  const cfg = input.config ?? {};
  const kellyFraction = Math.max(0.05, Math.min(0.5, cfg.kellyFraction ?? 0.25));
  const maxSingleBetPct = Math.max(0.002, Math.min(0.05, cfg.maxSingleBetPct ?? 0.02));
  const maxLeaguePct = cfg.maxLeagueExposurePct ?? 0.04;
  const maxMarketPct = cfg.maxMarketExposurePct ?? 0.05;
  const maxCorrPct = cfg.maxCorrelatedExposurePct ?? 0.03;
  const minEdge = cfg.minEdge ?? 0.02;
  const maxDdSuspend = cfg.maxHistoricalDrawdownSuspend ?? 0.22;
  const minSuspendSample = cfg.minStrategySampleForSuspension ?? 40;
  const suspendRoi = cfg.suspensionMaxRoi ?? -0.08;
  const suspendAlpha = cfg.suspensionMaxPValue ?? 0.05;

  const reasons: string[] = [];
  const bankroll = Number.isFinite(input.bankroll) && input.bankroll > 0 ? input.bankroll : 0;

  if (bankroll <= 0 || !Number.isFinite(input.odds) || input.odds <= 1 || !Number.isFinite(input.modelProb)) {
    return {
      allowed: false,
      suspended: false,
      rawEdge: 0,
      fullKellyPct: 0,
      recommendedStakePct: 0,
      recommendedStakeEuro: 0,
      leagueRemainingEuro: 0,
      marketRemainingEuro: 0,
      correlatedRemainingEuro: 0,
      reasons: ["Parâmetros financeiros inválidos (banca, odd ou probabilidade)."],
      summary: "Bloqueado: dados financeiros inválidos.",
    };
  }

  // 1. Automatic strategy suspension on statistically relevant degradation or deep drawdown
  let suspended = false;
  if (input.strategyStats) {
    const { sampleSize, roi, currentDrawdownPct, degradationPValue } = input.strategyStats;
    const statBad =
      sampleSize >= minSuspendSample
      && roi <= suspendRoi
      && (degradationPValue === undefined || degradationPValue === null || degradationPValue < suspendAlpha);
    const ddBad = currentDrawdownPct >= maxDdSuspend;
    if (statBad || ddBad) {
      suspended = true;
      if (statBad) {
        reasons.push(`Estratégia suspensa: degradação estatística (ROI ${(roi * 100).toFixed(1)}% em ${sampleSize} apostas).`);
      }
      if (ddBad) {
        reasons.push(`Estratégia suspensa: drawdown atual (${(currentDrawdownPct * 100).toFixed(1)}%) atingiu o limite (${(maxDdSuspend * 100).toFixed(1)}%).`);
      }
    }
  }

  const rawEdge = input.modelProb * input.odds - 1;
  const b = input.odds - 1;
  const q = 1 - input.modelProb;
  const fullKellyPct = Math.max(0, (b * input.modelProb - q) / b);

  const openLeague = input.openExposures
    .filter((e) => e.league === input.league)
    .reduce((s, e) => s + Math.max(0, e.stake), 0);
  const openMarket = input.openExposures
    .filter((e) => e.market === input.market)
    .reduce((s, e) => s + Math.max(0, e.stake), 0);
  const corrKey = input.correlationGroup ?? input.matchId;
  const openCorrelated = input.openExposures
    .filter((e) => (e.correlationGroup ?? e.matchId) === corrKey)
    .reduce((s, e) => s + Math.max(0, e.stake), 0);

  const leagueRemainingEuro = Math.max(0, bankroll * maxLeaguePct - openLeague);
  const marketRemainingEuro = Math.max(0, bankroll * maxMarketPct - openMarket);
  const correlatedRemainingEuro = Math.max(0, bankroll * maxCorrPct - openCorrelated);

  if (suspended) {
    return {
      allowed: false,
      suspended: true,
      rawEdge: round(rawEdge),
      fullKellyPct: round(fullKellyPct),
      recommendedStakePct: 0,
      recommendedStakeEuro: 0,
      leagueRemainingEuro: round(leagueRemainingEuro, 2),
      marketRemainingEuro: round(marketRemainingEuro, 2),
      correlatedRemainingEuro: round(correlatedRemainingEuro, 2),
      reasons,
      summary: reasons[0] ?? "Estratégia automaticamente suspensa.",
    };
  }

  if (rawEdge < minEdge) {
    reasons.push(`Edge insuficiente (${(rawEdge * 100).toFixed(1)}% < ${(minEdge * 100).toFixed(1)}%).`);
    return {
      allowed: false,
      suspended: false,
      rawEdge: round(rawEdge),
      fullKellyPct: round(fullKellyPct),
      recommendedStakePct: 0,
      recommendedStakeEuro: 0,
      leagueRemainingEuro: round(leagueRemainingEuro, 2),
      marketRemainingEuro: round(marketRemainingEuro, 2),
      correlatedRemainingEuro: round(correlatedRemainingEuro, 2),
      reasons,
      summary: "Bloqueado: vantagem esperada abaixo do mínimo.",
    };
  }

  const uncMult = Math.max(0, Math.min(1, input.uncertaintyMultiplier ?? 1));
  let stakePct = Math.min(maxSingleBetPct, fullKellyPct * kellyFraction * uncMult);
  let stakeEuro = stakePct * bankroll;

  const capEuro = Math.min(leagueRemainingEuro, marketRemainingEuro, correlatedRemainingEuro);
  if (capEuro <= 0) {
    if (leagueRemainingEuro <= 0) reasons.push(`Limite de exposição da liga ${input.league} esgotado.`);
    if (marketRemainingEuro <= 0) reasons.push(`Limite de exposição do mercado ${input.market} esgotado.`);
    if (correlatedRemainingEuro <= 0) reasons.push("Limite de exposição para apostas correlacionadas esgotado.");
    return {
      allowed: false,
      suspended: false,
      rawEdge: round(rawEdge),
      fullKellyPct: round(fullKellyPct),
      recommendedStakePct: 0,
      recommendedStakeEuro: 0,
      leagueRemainingEuro: round(leagueRemainingEuro, 2),
      marketRemainingEuro: round(marketRemainingEuro, 2),
      correlatedRemainingEuro: round(correlatedRemainingEuro, 2),
      reasons,
      summary: reasons[0] ?? "Bloqueado por limite de exposição.",
    };
  }

  if (stakeEuro > capEuro) {
    stakeEuro = capEuro;
    stakePct = stakeEuro / bankroll;
    reasons.push("Stake limitada pelo teto remanescente de exposição (liga/mercado/correlação).");
  }

  const allowed = stakePct >= 0.001;
  return {
    allowed,
    suspended: false,
    rawEdge: round(rawEdge),
    fullKellyPct: round(fullKellyPct),
    recommendedStakePct: round(stakePct),
    recommendedStakeEuro: round(stakeEuro, 2),
    leagueRemainingEuro: round(leagueRemainingEuro, 2),
    marketRemainingEuro: round(marketRemainingEuro, 2),
    correlatedRemainingEuro: round(correlatedRemainingEuro, 2),
    reasons,
    summary: allowed
      ? `Aprovado: ${(stakePct * 100).toFixed(2)}% da banca (${stakeEuro.toFixed(2)}€) via Kelly fracionado.`
      : "Bloqueado: stake residual demasiado baixa.",
  };
}

export function simulateDrawdown(input: {
  initialBankroll: number;
  winProb: number;
  odds: number;
  stakePct: number;
  horizonBets?: number;
  runs?: number;
  ruinThresholdPct?: number;
  seed?: number;
}): DrawdownSimulationReport {
  const initialBankroll = Math.max(1, input.initialBankroll);
  const p = Math.max(0.01, Math.min(0.99, input.winProb));
  const odds = Math.max(1.01, input.odds);
  const stakePct = Math.max(0.001, Math.min(0.2, input.stakePct));
  const horizonBets = Math.max(10, Math.floor(input.horizonBets ?? 200));
  const runs = Math.max(50, Math.floor(input.runs ?? 500));
  const ruinFloor = initialBankroll * (1 - (input.ruinThresholdPct ?? 0.5));
  const rng = mulberry32(input.seed ?? 2026);

  const finals: number[] = [];
  const maxDds: number[] = [];
  let ruinCount = 0;

  for (let r = 0; r < runs; r += 1) {
    let bank = initialBankroll;
    let peak = initialBankroll;
    let maxDd = 0;
    let ruined = false;

    for (let i = 0; i < horizonBets; i += 1) {
      const stake = bank * stakePct;
      if (rng() < p) bank += stake * (odds - 1);
      else bank -= stake;
      if (bank > peak) peak = bank;
      const dd = peak > 0 ? (peak - bank) / peak : 1;
      if (dd > maxDd) maxDd = dd;
      if (bank <= ruinFloor) {
        ruined = true;
        break;
      }
    }
    if (ruined) ruinCount += 1;
    finals.push(bank);
    maxDds.push(maxDd);
  }

  finals.sort((a, b) => a - b);
  maxDds.sort((a, b) => a - b);

  return {
    runs,
    horizonBets,
    medianFinalBankroll: round(quantile(finals, 0.5), 2),
    p05FinalBankroll: round(quantile(finals, 0.05), 2),
    medianMaxDrawdownPct: round(quantile(maxDds, 0.5) * 100, 2),
    p95MaxDrawdownPct: round(quantile(maxDds, 0.95) * 100, 2),
    ruinProbability: round(ruinCount / runs, 4),
  };
}
