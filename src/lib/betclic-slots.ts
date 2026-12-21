import betclicSlotsData from "./betclic-slots-data.json" with { type: "json" };

export type SlotVolatility = "Baixa" | "Média" | "Média-Alta" | "Alta" | "Extrema";

export type SlotProvider =
  | "Pragmatic Play"
  | "Play'n GO"
  | "Hacksaw Gaming"
  | "NetEnt"
  | "Amusnet"
  | "Relax Gaming"
  | "Push Gaming"
  | "Nolimit City"
  | "ELK Studios"
  | "Red Tiger"
  | "Big Time Gaming"
  | "Thunderkick";

export type SlotEntry = {
  id: string;
  name: string;
  provider: SlotProvider;
  rtpDefault: number; // percentage e.g. 96.50
  rtpRangeNote: string;
  volatility: SlotVolatility;
  maxWinMultiplier: number;
  hitFrequencyPct: number; // base win frequency %
  bonusFrequencySpins: number; // natural average 1 in N spins
  bonusKind: "Free Spins" | "Feature / Respin" | "Bonus Pick / Free Spins";
  bonusDescription: string;
  anteBetSupported: boolean;
  anteBetCostFactor?: number; // e.g. 1.25 (+25% stake)
  anteBetMultiplier?: number; // e.g. 2.0 (doubles bonus probability)
  dataBasis: "Matemática do fornecedor" | "Amostra agregada de trackers";
  notes: string;
  seasonalTag?: "Natal";
};

export type SlotSessionStats = {
  slotId: string;
  spins: number;
  bonuses: number;
  spinsSinceLastBonus: number;
  totalWagered: number;
  totalBonusReturned: number;
  lastUpdatedAt: string;
};

export type SlotProbabilityBreakdown = {
  effectiveMeanSpins: number;
  perSpinProbability: number; // 0..1
  effectiveSpinCost: number;
  budgetSpins: number;
  budgetEffectiveSpinsWithBase: number;
  budgetBonusProbability: number; // 0..1 strict budget spins
  budgetBonusWithBaseProbability: number; // 0..1 realistic budget churn with base-game wins
  next25SpinsProbability: number;
  next50SpinsProbability: number;
  next100SpinsProbability: number;
  next200SpinsProbability: number;
  next60sProbability: number;
  next5mProbability: number;
  next15mProbability: number;
  expectedBonusesPerHour: number;
  expectedHourlyLossEur: number;
  spinsFor25Pct: number;
  spinsFor50Pct: number;
  spinsFor75Pct: number;
  spinsFor90Pct: number;
  spinsFor95Pct: number;
  recommendedBudget50Pct: number;
  recommendedBudget75Pct: number;
  liveCadenceSpins: number;
  liveElapsedBonusProbability: number;
  expectedSecondsToBonus: number;
  empiricalRate: number | null;
  posteriorPerSpinProbability: number;
  confidenceInterval95: {
    lowerPct: number;
    upperPct: number;
    marginPct: number;
  };
  certaintyScore: number;
  certaintyLabel: "Alta Certeza" | "Certeza Sólida" | "Certeza Moderada" | "Alta Variância";
  certaintySummary: string;
};

export type SlotMonteCarloResult = {
  slotId: string;
  trials: number;
  budget: number;
  effectiveSpinCost: number;
  sessionsWithBonusPct: number;
  avgSpinsPlayed: number;
  medianSpinsToBonus: number | null;
  p90SpinsToBonus: number | null;
  avgBonusesPerSession: number;
  simulatedRtpPct: number;
  buckets: {
    fast: number; // <= 50 spins
    medium: number; // 51..150 spins
    long: number; // 151..300 spins
    veryLongOrNone: number; // > 300 or no bonus before bust
  };
};

export type SlotFidelityAudit = {
  slotId: string;
  fidelityScore: number; // 0..100
  fidelityTier: "Máxima (Oficial + RTP Confirmado)" | "Alta (Dados Oficiais)" | "Sólida (Trackers + RTP Confirmado)" | "Moderada (Estimativa & RTP Variável)";
  dataSourceLabel: SlotEntry["dataBasis"];
  frequencyUncertaintyPct: number;
  meanSpinsConfidenceLow: number;
  meanSpinsConfidenceHigh: number;
  rtpConfirmed: boolean;
  isSingleRtpStudio: boolean;
  rtpStatusLabel: string;
  minPossibleRtp: number;
  maxPossibleRtp: number;
  effectiveRtp: number;
  worstCaseHourlyLossEur: number;
  empiricalSpins: number;
  empiricalSampleLabel: string;
  truthStatement: string;
};

export type SlotRolloverAnalysis = {
  slot: SlotEntry;
  effectiveRtp: number;
  requiredWagering: number;
  requiredSpins: number;
  expectedLoss: number;
  expectedNetValue: number;
  expectedBonuses: number;
  perSpinProbability: number;
};

export type SlotRankingStrategy =
  | "balanced"
  | "fast-bonus"
  | "bankroll-shield"
  | "high-ceiling";

export type RankedSlotEntry = {
  rank: number;
  slot: SlotEntry;
  score: number; // 0..100
  effectiveRtp: number;
  metrics: SlotProbabilityBreakdown;
  session: SlotSessionStats | null;
  verdictLabel: string;
  reason: string;
};

export type BetclicProbeStatus = {
  checkedAt: string;
  betclicLiveFeed: "blocked_403" | "available" | "unreachable";
  httpStatus: number | null;
  note: string;
};

export type SlotSessionRiskMetrics = {
  slotId: string;
  sessionBudget: number;
  effectiveSpinCost: number;
  probHitBonusBeforeBust: number;
  riskOfRuin20SpinsPct: number;
  riskOfRuinSessionPct: number;
  maxSafeBetPerSpinEur: number;
  recommendedStopLossEur: number;
  recommendedTakeProfitEur: number;
  bankrollHealthLabel: "Confortável" | "Moderado" | "Risco Elevado" | "Subcapitalizado";
};

export type SlotCycleTone = "positive" | "info" | "warning" | "neutral";

export type SlotBonusForecast = {
  slotId: string;
  eta: {
    medianEtaSeconds: number;
    meanEtaSeconds: number;
    likelyWindowEndSeconds: number;
    p90EtaSeconds: number;
    medianEtaClock: string;
    meanEtaClock: string;
    likelyWindowEndClock: string;
    p90EtaClock: string;
    bestWindowClockLabel: string;
    next10mProbability: number;
    next30mProbability: number;
  };
  cycle: {
    trackedSpins: number;
    cycleSource: "sessão real" | "ritmo ao segundo";
    cycleProgressPct: number;
    cumulativeProbReached: number;
    spinsRemainingTo50Pct: number;
    spinsRemainingToMean: number;
    spinsRemainingTo75Pct: number;
    spinsRemainingTo90Pct: number;
    secondsRemainingTo75Pct: number;
    zScore: number | null;
    statusLabel: string;
    statusTone: SlotCycleTone;
    statusDetail: string;
  };
  quantity: {
    expectedBonusesInBudget: number;
    likelyBonusesMin: number;
    likelyBonusesMax: number;
    likelyBonusesRangeLabel: string;
    probZeroBonuses: number;
    probAtLeast1Bonus: number;
    probAtLeast2Bonuses: number;
    probAtLeast3Bonuses: number;
    expectedBonusesIn1Hour: number;
    expectedBonusesIn2Hours: number;
    estimatedBonusAvgMult: number;
    estimatedBonusTotalEur: number;
    quantitySummary: string;
  };
};

export const SLOT_SESSIONS_STORAGE_KEY = "marb0ro-bets:betclic-slot-sessions:v1";
export const SLOT_SESSIONS_RESET_AT_KEY = "marb0ro-bets:betclic-slot-sessions-reset-at:v1";
export const SLOT_SESSIONS_DELETED_AT_KEY = "marb0ro-bets:betclic-slot-sessions-deleted-at:v1";
export const SLOT_FAVORITES_STORAGE_KEY = "marb0ro-bets:betclic-slot-favorites:v1";
export const SLOT_FAVORITES_UPDATED_AT_KEY = "marb0ro-bets:betclic-slot-favorites-updated-at:v1";
export const SLOT_RTP_OVERRIDES_STORAGE_KEY = "marb0ro-bets:betclic-slot-rtp-overrides:v1";
export const SLOT_RTP_OVERRIDES_UPDATED_AT_KEY = "marb0ro-bets:betclic-slot-rtp-overrides-updated-at:v1";

export const BETCLIC_PT_SLOTS: SlotEntry[] = betclicSlotsData as SlotEntry[];

export function computeCumulativeBonusProbability(perSpinProbability: number, spins: number): number {
  if (!Number.isFinite(perSpinProbability) || perSpinProbability <= 0 || !Number.isFinite(spins) || spins <= 0) {
    return 0;
  }
  const clampedP = Math.min(1, Math.max(0, perSpinProbability));
  const cleanSpins = Math.max(0, Math.floor(spins));
  if (cleanSpins === 0) return 0;
  return 1 - Math.pow(1 - clampedP, cleanSpins);
}

export function spinsForTargetProbability(perSpinProbability: number, targetProbability: number): number {
  if (!Number.isFinite(perSpinProbability) || perSpinProbability <= 0) return 0;
  if (perSpinProbability >= 1) return 1;
  const target = Math.min(0.999, Math.max(0.01, targetProbability));
  return Math.max(1, Math.ceil(Math.log(1 - target) / Math.log(1 - perSpinProbability)));
}

export function getSlotRtpProfiles(slot: SlotEntry): number[] {
  const base = Number(slot.rtpDefault.toFixed(2));
  if (slot.provider === "Amusnet" || slot.provider === "ELK Studios" || slot.provider === "Thunderkick") {
    return [base];
  }
  if (slot.provider === "Hacksaw Gaming") {
    return Array.from(
      new Set([base, Number((base - 2.0).toFixed(2)), Number((base - 4.0).toFixed(2))])
    );
  }
  return Array.from(
    new Set([base, Number((base - 1.0).toFixed(2)), Number((base - 2.0).toFixed(2))])
  );
}

function estimateBaseGameRetentionShare(slot: SlotEntry, effectiveRtp?: number): number {
  // Base-game RTP recycle factor before hitting a bonus (lower for extreme volatility slots whose RTP sits in bonuses)
  const volatilityBase: Record<SlotVolatility, number> = {
    Baixa: 0.72,
    Média: 0.63,
    "Média-Alta": 0.58,
    Alta: 0.52,
    Extrema: 0.44,
  };
  const baseShare = volatilityBase[slot.volatility] ?? 0.55;
  const rtpUsed = Number.isFinite(effectiveRtp) ? Number(effectiveRtp) : slot.rtpDefault;
  const rtpScale = Math.min(1, Math.max(0.85, rtpUsed / 96.5));
  return Math.min(0.78, Math.max(0.35, baseShare * rtpScale));
}

export function computeSlotBonusMetrics(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
  } = {}
): SlotProbabilityBreakdown {
  const useAnte = Boolean(options.anteBetActive && slot.anteBetSupported && slot.anteBetMultiplier);
  const multiplier = useAnte ? (slot.anteBetMultiplier ?? 1) : 1;
  const costFactor = useAnte ? (slot.anteBetCostFactor ?? 1.25) : 1;

  const effectiveMeanSpins = Math.max(1, slot.bonusFrequencySpins / multiplier);
  const perSpinProbability = Math.min(1, 1 / effectiveMeanSpins);

  const baseBet = Number.isFinite(options.betPerSpin) && (options.betPerSpin ?? 0) > 0
    ? Number(options.betPerSpin)
    : 0.4;
  const effectiveSpinCost = baseBet * costFactor;

  const budget = Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
    ? Number(options.sessionBudget)
    : 20;
  const budgetSpins = Math.max(1, Math.floor(budget / effectiveSpinCost));
  const baseRetention = estimateBaseGameRetentionShare(slot, options.rtpOverride);
  const budgetEffectiveSpinsWithBase = Math.max(
    budgetSpins,
    Math.round(budgetSpins / (1 - baseRetention))
  );
  const budgetBonusProbability = computeCumulativeBonusProbability(perSpinProbability, budgetSpins);
  const budgetBonusWithBaseProbability = computeCumulativeBonusProbability(
    perSpinProbability,
    budgetEffectiveSpinsWithBase
  );

  const spinsFor25Pct = spinsForTargetProbability(perSpinProbability, 0.25);
  const spinsFor50Pct = spinsForTargetProbability(perSpinProbability, 0.5);
  const spinsFor75Pct = spinsForTargetProbability(perSpinProbability, 0.75);
  const spinsFor90Pct = spinsForTargetProbability(perSpinProbability, 0.9);
  const spinsFor95Pct = spinsForTargetProbability(perSpinProbability, 0.95);

  const cadence = Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
    ? Number(options.spinCadenceSeconds)
    : 3;
  const elapsed = Number.isFinite(options.elapsedSeconds) && (options.elapsedSeconds ?? 0) > 0
    ? Math.floor(Number(options.elapsedSeconds))
    : 0;

  const liveCadenceSpins = Math.floor(elapsed / cadence);
  const liveElapsedBonusProbability = computeCumulativeBonusProbability(perSpinProbability, liveCadenceSpins);

  const spinsIn60s = Math.max(1, Math.floor(60 / cadence));
  const spinsIn5m = Math.max(1, Math.floor(300 / cadence));
  const spinsIn15m = Math.max(1, Math.floor(900 / cadence));
  const spinsPerHour = 3600 / cadence;
  const rtpUsed = Number.isFinite(options.rtpOverride) ? Number(options.rtpOverride) : slot.rtpDefault;
  const houseEdge = Math.max(0, 1 - rtpUsed / 100);

  const next60sProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn60s);
  const next5mProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn5m);
  const next15mProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn15m);
  const expectedBonusesPerHour = Number((spinsPerHour * perSpinProbability).toFixed(2));
  const expectedHourlyLossEur = Number((spinsPerHour * effectiveSpinCost * houseEdge).toFixed(2));

  const sessionSpins = options.session?.spins ?? 0;
  const sessionBonuses = options.session?.bonuses ?? 0;
  const empiricalRate = sessionSpins > 0 ? sessionBonuses / sessionSpins : null;

  // Beta-Binomial conjugate Bayesian posterior around certified prior
  const priorAlpha = 2.0;
  const priorBeta = Math.max(2.0, effectiveMeanSpins * priorAlpha - priorAlpha);
  const posteriorPerSpinProbability =
    sessionSpins > 0
      ? Math.min(1, Math.max(0.0005, (priorAlpha + sessionBonuses) / (priorAlpha + priorBeta + sessionSpins)))
      : perSpinProbability;

  // 95% Wilson Score Confidence Interval (empirical-updated when >=10 real spins exist, else data-basis theoretical bound)
  const z95 = 1.96;
  const effectiveSampleN =
    sessionSpins >= 10
      ? priorAlpha + priorBeta + sessionSpins
      : slot.dataBasis === "Matemática do fornecedor"
        ? Math.max(120, effectiveMeanSpins * 6)
        : Math.max(80, effectiveMeanSpins * 2.5);
  const denom = 1 + (z95 * z95) / effectiveSampleN;
  const ciCenter = (posteriorPerSpinProbability + (z95 * z95) / (2 * effectiveSampleN)) / denom;
  const ciHalf =
    (z95 *
      Math.sqrt(
        (posteriorPerSpinProbability * (1 - posteriorPerSpinProbability)) / effectiveSampleN +
          (z95 * z95) / (4 * effectiveSampleN * effectiveSampleN)
      )) /
    denom;
  const lowerPct = Number((Math.max(0, ciCenter - ciHalf) * 100).toFixed(2));
  const upperPct = Number((Math.min(1, ciCenter + ciHalf) * 100).toFixed(2));
  const marginPct = Number(((upperPct - lowerPct) / 2).toFixed(2));

  // Statistical certainty score (0..100) reflecting data quality, volatility convergence, RTP confirmation, and real sample
  const basisPts = slot.dataBasis === "Matemática do fornecedor" ? 36 : 23;
  const volConvergencePts: Record<SlotVolatility, number> = {
    Baixa: 28,
    Média: 24,
    "Média-Alta": 19,
    Alta: 14,
    Extrema: 9,
  };
  const rtpProfiles = getSlotRtpProfiles(slot);
  const rtpConfirmed = Number.isFinite(options.rtpOverride);
  const rtpCertaintyPts = rtpProfiles.length === 1 ? 18 : rtpConfirmed ? 18 : rtpProfiles[0] - rtpProfiles[rtpProfiles.length - 1] >= 3.5 ? 8 : 13;
  const samplePts = Math.min(18, Math.round(sessionSpins * 0.35));
  const certaintyScore = Math.min(
    98,
    Math.max(45, basisPts + (volConvergencePts[slot.volatility] ?? 15) + rtpCertaintyPts + samplePts)
  );
  const certaintyLabel: SlotProbabilityBreakdown["certaintyLabel"] =
    certaintyScore >= 82
      ? "Alta Certeza"
      : certaintyScore >= 70
        ? "Certeza Sólida"
        : certaintyScore >= 58
          ? "Certeza Moderada"
          : "Alta Variância";
  const certaintySummary = `${slot.dataBasis} · IC 95% [${lowerPct.toFixed(2).replace(".", ",")}%; ${upperPct
    .toFixed(2)
    .replace(".", ",")}%]${sessionSpins >= 10 ? ` · Bayes ${sessionSpins} sp reais` : rtpConfirmed ? " · RTP confirmado (i)" : ""}`;

  return {
    effectiveMeanSpins,
    perSpinProbability,
    effectiveSpinCost,
    budgetSpins,
    budgetEffectiveSpinsWithBase,
    budgetBonusProbability,
    budgetBonusWithBaseProbability,
    next25SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 25),
    next50SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 50),
    next100SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 100),
    next200SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 200),
    next60sProbability,
    next5mProbability,
    next15mProbability,
    expectedBonusesPerHour,
    expectedHourlyLossEur,
    spinsFor25Pct,
    spinsFor50Pct,
    spinsFor75Pct,
    spinsFor90Pct,
    spinsFor95Pct,
    recommendedBudget50Pct: Number((spinsFor50Pct * effectiveSpinCost).toFixed(2)),
    recommendedBudget75Pct: Number((spinsFor75Pct * effectiveSpinCost).toFixed(2)),
    liveCadenceSpins,
    liveElapsedBonusProbability,
    expectedSecondsToBonus: Math.round(effectiveMeanSpins * cadence),
    empiricalRate,
    posteriorPerSpinProbability,
    confidenceInterval95: {
      lowerPct,
      upperPct,
      marginPct,
    },
    certaintyScore,
    certaintyLabel,
    certaintySummary,
  };
}

export function runSlotMonteCarlo(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    rtpOverride?: number;
    trials?: number;
    rng?: () => number;
  } = {}
): SlotMonteCarloResult {
  const trials = Math.min(10000, Math.max(200, Math.floor(options.trials ?? 2000)));
  const metrics = computeSlotBonusMetrics(slot, options);
  const rng = options.rng ?? Math.random;
  const budget = Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
    ? Number(options.sessionBudget)
    : 20;
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const spinCost = metrics.effectiveSpinCost;
  const pBonus = metrics.perSpinProbability;
  const pBaseHit = Math.min(0.65, Math.max(0.08, slot.hitFrequencyPct / 100));
  const baseShare = estimateBaseGameRetentionShare(slot, effectiveRtp);
  const bonusRtpShare = Math.max(0.04, effectiveRtp / 100 - baseShare);
  const bonusMeanMult = Math.max(1.5, bonusRtpShare / Math.max(0.0005, pBonus));
  // Conditional on !bonus (prob 1 - pBonus), hitting base occurs with pBaseHit
  const avgWinOnBaseHit = baseShare / Math.max(0.01, (1 - pBonus) * pBaseHit);

  let sessionsWithBonus = 0;
  let totalSpinsAll = 0;
  let totalBonusesAll = 0;
  let totalWageredAll = 0;
  let totalReturnedAll = 0;
  const firstBonusSpins: number[] = [];
  const buckets = { fast: 0, medium: 0, long: 0, veryLongOrNone: 0 };

  for (let t = 0; t < trials; t++) {
    let bank = budget;
    let spins = 0;
    let bonuses = 0;
    let firstAt: number | null = null;
    const maxSafetySpins = Math.max(4000, metrics.budgetEffectiveSpinsWithBase * 6);

    while (bank >= spinCost - 1e-9 && spins < maxSafetySpins) {
      spins += 1;
      bank -= spinCost;
      totalWageredAll += spinCost;

      if (rng() < pBonus) {
        bonuses += 1;
        if (firstAt === null) firstAt = spins;
        // Exact mean-preserving skewed bonus payout distribution: E[0.25 + 0.75 * Exp(1)] = 1.0
        const expTail = -Math.log(Math.max(1e-6, 1 - rng()));
        const bonusPayoutFactor = bonusMeanMult * (0.25 + 0.75 * expTail);
        const payout = spinCost * bonusPayoutFactor;
        bank += payout;
        totalReturnedAll += payout;
      } else if (rng() < pBaseHit) {
        // Exact mean-preserving skewed base payout: E[0.4 + 1.8 * u^2] = 0.4 + 1.8/3 = 1.0
        const u = rng();
        const payoutMult = avgWinOnBaseHit * (0.4 + 1.8 * u * u);
        const payout = spinCost * payoutMult;
        bank += payout;
        totalReturnedAll += payout;
      }
    }

    totalSpinsAll += spins;
    totalBonusesAll += bonuses;
    if (firstAt !== null) {
      sessionsWithBonus += 1;
      firstBonusSpins.push(firstAt);
      if (firstAt <= 50) buckets.fast += 1;
      else if (firstAt <= 150) buckets.medium += 1;
      else if (firstAt <= 300) buckets.long += 1;
      else buckets.veryLongOrNone += 1;
    } else {
      buckets.veryLongOrNone += 1;
    }
  }

  firstBonusSpins.sort((a, b) => a - b);
  const medianSpinsToBonus =
    firstBonusSpins.length > 0
      ? firstBonusSpins[Math.floor(firstBonusSpins.length * 0.5)]
      : null;
  const p90SpinsToBonus =
    firstBonusSpins.length > 0
      ? firstBonusSpins[Math.min(firstBonusSpins.length - 1, Math.floor(firstBonusSpins.length * 0.9))]
      : null;
  const simulatedRtpPct =
    totalWageredAll > 0 ? Number(((totalReturnedAll / totalWageredAll) * 100).toFixed(2)) : 0;

  return {
    slotId: slot.id,
    trials,
    budget,
    effectiveSpinCost: spinCost,
    sessionsWithBonusPct: sessionsWithBonus / trials,
    avgSpinsPlayed: Math.round(totalSpinsAll / trials),
    medianSpinsToBonus,
    p90SpinsToBonus,
    avgBonusesPerSession: Number((totalBonusesAll / trials).toFixed(2)),
    simulatedRtpPct,
    buckets,
  };
}

export function formatSlotProbabilityPct(probability: number, decimals = 2): string {
  if (!Number.isFinite(probability) || probability <= 0) return "0,00%";
  const pctValue = Math.min(100, Math.max(0, probability * 100));
  return `${pctValue.toFixed(decimals).replace(".", ",")}%`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function sanitizeSlotFavorites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0))
  ).slice(0, 200);
}

export function loadSlotFavorites(storage: Storage): string[] {
  try {
    const raw = storage.getItem(SLOT_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSlotFavorites(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveSlotFavorites(storage: Storage, ids: string[], updatedAt?: string): void {
  try {
    storage.setItem(SLOT_FAVORITES_STORAGE_KEY, JSON.stringify(sanitizeSlotFavorites(ids)));
    storage.setItem(SLOT_FAVORITES_UPDATED_AT_KEY, updatedAt ?? new Date().toISOString());
  } catch {
    // ignore storage errors
  }
}

export function loadSlotSessions(storage: Storage): Record<string, SlotSessionStats> {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, SlotSessionStats> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== "object") continue;
      const item = v as Partial<SlotSessionStats>;
      if (typeof item.slotId !== "string" || !item.slotId) continue;
      out[k] = {
        slotId: item.slotId,
        spins: Number.isFinite(item.spins) ? Math.max(0, Math.floor(Number(item.spins))) : 0,
        bonuses: Number.isFinite(item.bonuses) ? Math.max(0, Math.floor(Number(item.bonuses))) : 0,
        spinsSinceLastBonus: Number.isFinite(item.spinsSinceLastBonus)
          ? Math.max(0, Math.floor(Number(item.spinsSinceLastBonus)))
          : 0,
        totalWagered: Number.isFinite(item.totalWagered) ? Math.max(0, Number(item.totalWagered)) : 0,
        totalBonusReturned: Number.isFinite(item.totalBonusReturned)
          ? Math.max(0, Number(item.totalBonusReturned))
          : 0,
        lastUpdatedAt: typeof item.lastUpdatedAt === "string" ? item.lastUpdatedAt : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSlotSessionsResetAt(storage: Storage): string | null {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_RESET_AT_KEY);
    return typeof raw === "string" && Number.isFinite(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function saveSlotSessionsResetAt(storage: Storage, iso: string | null): void {
  try {
    if (iso && Number.isFinite(Date.parse(iso))) {
      storage.setItem(SLOT_SESSIONS_RESET_AT_KEY, iso);
    } else {
      storage.removeItem(SLOT_SESSIONS_RESET_AT_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadSlotSessionsDeletedAt(storage: Storage): Record<string, string> {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_DELETED_AT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === "string" && k.trim() && typeof v === "string" && Number.isFinite(Date.parse(v))) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSlotSessionsDeletedAt(storage: Storage, map: Record<string, string>): void {
  try {
    storage.setItem(SLOT_SESSIONS_DELETED_AT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeSlotSessionDeletes(
  local: Record<string, string>,
  remote: unknown
): Record<string, string> {
  const merged: Record<string, string> = { ...local };
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return merged;
  for (const [k, v] of Object.entries(remote as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const rTime = Date.parse(v);
    if (!Number.isFinite(rTime)) continue;
    const lTime = merged[k] ? Date.parse(merged[k]) : NaN;
    if (!Number.isFinite(lTime) || rTime > lTime) {
      merged[k] = v;
    }
  }
  return merged;
}

export function saveSlotSessions(storage: Storage, sessions: Record<string, SlotSessionStats>): void {
  try {
    storage.setItem(SLOT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeSlotSessions(
  local: Record<string, SlotSessionStats>,
  remote: unknown,
  resetAt?: string | null,
  deletedAt?: Record<string, string>
): Record<string, SlotSessionStats> {
  const resetMs = resetAt ? Date.parse(resetAt) : NaN;
  const isDeleted = (slotId: string, updatedAt: string | undefined): boolean => {
    const t = Date.parse(String(updatedAt ?? ""));
    if (Number.isFinite(resetMs) && (!Number.isFinite(t) || t <= resetMs)) return true;
    const delStr = deletedAt?.[slotId];
    const delMs = delStr ? Date.parse(delStr) : NaN;
    if (Number.isFinite(delMs) && (!Number.isFinite(t) || t <= delMs)) return true;
    return false;
  };

  const merged: Record<string, SlotSessionStats> = {};
  for (const [slotId, val] of Object.entries(local)) {
    if (!isDeleted(slotId, val.lastUpdatedAt)) {
      merged[slotId] = val;
    }
  }
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return merged;
  for (const [slotId, val] of Object.entries(remote as Record<string, unknown>)) {
    if (!val || typeof val !== "object") continue;
    const r = val as Partial<SlotSessionStats>;
    if (typeof r.slotId !== "string" || !r.slotId) continue;
    if (isDeleted(slotId, r.lastUpdatedAt)) continue;
    const prev = merged[slotId];
    const rTime = Date.parse(String(r.lastUpdatedAt ?? ""));
    const lTime = prev ? Date.parse(String(prev.lastUpdatedAt ?? "")) : NaN;
    if (!prev || (!Number.isFinite(lTime) && Number.isFinite(rTime)) || (Number.isFinite(rTime) && rTime > lTime)) {
      merged[slotId] = {
        slotId: r.slotId,
        spins: Number.isFinite(r.spins) ? Math.max(0, Math.floor(Number(r.spins))) : 0,
        bonuses: Number.isFinite(r.bonuses) ? Math.max(0, Math.floor(Number(r.bonuses))) : 0,
        spinsSinceLastBonus: Number.isFinite(r.spinsSinceLastBonus)
          ? Math.max(0, Math.floor(Number(r.spinsSinceLastBonus)))
          : 0,
        totalWagered: Number.isFinite(r.totalWagered) ? Math.max(0, Number(r.totalWagered)) : 0,
        totalBonusReturned: Number.isFinite(r.totalBonusReturned) ? Math.max(0, Number(r.totalBonusReturned)) : 0,
        lastUpdatedAt: typeof r.lastUpdatedAt === "string" ? r.lastUpdatedAt : new Date().toISOString(),
      };
    }
  }
  return merged;
}

export function sanitizeSlotRtpOverrides(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k !== "string" || !k.trim()) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 80 && n <= 99.5) {
      out[k] = Number(n.toFixed(2));
    }
  }
  return out;
}

export function loadSlotRtpOverrides(storage: Storage): Record<string, number> {
  try {
    const raw = storage.getItem(SLOT_RTP_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeSlotRtpOverrides(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

export function saveSlotRtpOverrides(
  storage: Storage,
  overrides: Record<string, number>,
  updatedAt?: string
): void {
  try {
    storage.setItem(
      SLOT_RTP_OVERRIDES_STORAGE_KEY,
      JSON.stringify(sanitizeSlotRtpOverrides(overrides))
    );
    storage.setItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY, updatedAt ?? new Date().toISOString());
  } catch {
    // ignore storage quota errors
  }
}

export function computeRolloverAnalysis(
  slot: SlotEntry,
  options: {
    bonusAmount: number;
    rolloverMultiplier: number;
    contributionPct: number;
    betPerSpin: number;
    anteBetActive?: boolean;
    rtpOverride?: number;
  }
): SlotRolloverAnalysis {
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const bonus = Math.max(1, Number(options.bonusAmount) || 40);
  const rolloverMult = Math.max(1, Number(options.rolloverMultiplier) || 25);
  const contrib = Math.min(100, Math.max(5, Number(options.contributionPct) || 100));
  const bet = Math.max(0.1, Number(options.betPerSpin) || 0.4);

  const metrics = computeSlotBonusMetrics(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: bet,
    rtpOverride: effectiveRtp,
  });

  const requiredWagering = Number(((bonus * rolloverMult) / (contrib / 100)).toFixed(2));
  const requiredSpins = Math.ceil(requiredWagering / metrics.effectiveSpinCost);
  const houseEdge = Math.max(0, 1 - effectiveRtp / 100);
  const expectedLoss = Number((requiredWagering * houseEdge).toFixed(2));
  const expectedNetValue = Number((bonus - expectedLoss).toFixed(2));
  const expectedBonuses = Number((requiredSpins * metrics.perSpinProbability).toFixed(1));

  return {
    slot,
    effectiveRtp,
    requiredWagering,
    requiredSpins,
    expectedLoss,
    expectedNetValue,
    expectedBonuses,
    perSpinProbability: metrics.perSpinProbability,
  };
}

export function computeSessionZScore(
  observedBonuses: number,
  observedSpins: number,
  perSpinProbability: number
): number | null {
  if (
    !Number.isFinite(observedSpins) ||
    observedSpins <= 0 ||
    !Number.isFinite(perSpinProbability) ||
    perSpinProbability <= 0 ||
    perSpinProbability >= 1
  ) {
    return null;
  }
  const expected = observedSpins * perSpinProbability;
  const variance = observedSpins * perSpinProbability * (1 - perSpinProbability);
  if (variance <= 0) return null;
  return Number(((observedBonuses - expected) / Math.sqrt(variance)).toFixed(2));
}

export function buildSlotSessionsCsv(
  slots: SlotEntry[],
  sessions: Record<string, SlotSessionStats>,
  rtpOverrides: Record<string, number>
): string {
  const header = [
    "Slot",
    "Fornecedor",
    "RTP_%",
    "Prob_Teorica_Bonus_%",
    "Spins_Registados",
    "Bonus_Saidos",
    "Taxa_Real_%",
    "Desvio_Sigma",
    "Total_Apostado_EUR",
    "Total_Retorno_Bonus_EUR",
    "Saldo_Liquido_EUR",
    "Ultima_Atualizacao",
  ].join(";");

  const rows = Object.values(sessions)
    .filter((s) => s.spins > 0)
    .sort((a, b) => b.spins - a.spins)
    .map((session) => {
      const slot = slots.find((item) => item.id === session.slotId);
      if (!slot) return null;
      const rtp = rtpOverrides[slot.id] ?? slot.rtpDefault;
      const p = 1 / slot.bonusFrequencySpins;
      const emp = session.bonuses / session.spins;
      const z = computeSessionZScore(session.bonuses, session.spins, p);
      const net = session.totalBonusReturned - session.totalWagered;
      return [
        `"${slot.name.replace(/"/g, '""')}"`,
        `"${slot.provider}"`,
        rtp.toFixed(2),
        (p * 100).toFixed(2),
        String(session.spins),
        String(session.bonuses),
        (emp * 100).toFixed(2),
        z === null ? "" : z.toFixed(2),
        session.totalWagered.toFixed(2),
        session.totalBonusReturned.toFixed(2),
        net.toFixed(2),
        session.lastUpdatedAt,
      ].join(";");
    })
    .filter((row): row is string => Boolean(row));

  return [header, ...rows].join("\n");
}

const VOLATILITY_SAFETY_SCORE: Record<SlotVolatility, number> = {
  Baixa: 1.0,
  Média: 0.82,
  "Média-Alta": 0.64,
  Alta: 0.42,
  Extrema: 0.22,
};

export function rankSlotsForCurrentMoment(
  slots: SlotEntry[],
  options: {
    strategy?: SlotRankingStrategy;
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverrides?: Record<string, number>;
    sessions?: Record<string, SlotSessionStats>;
  } = {}
): RankedSlotEntry[] {
  const strategy = options.strategy ?? "balanced";
  const budget = Math.max(1, Number(options.sessionBudget) || 20);
  const bet = Math.max(0.1, Number(options.betPerSpin) || 0.4);
  const rtpMap = options.rtpOverrides ?? {};
  const sessionMap = options.sessions ?? {};

  const maxLogWin = Math.log10(25000);
  const minLogWin = Math.log10(500);

  const scored = slots.map((slot) => {
    const effectiveRtp = rtpMap[slot.id] ?? slot.rtpDefault;
    const session = sessionMap[slot.id] ?? null;
    const metrics = computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: bet,
      sessionBudget: budget,
      elapsedSeconds: options.elapsedSeconds,
      spinCadenceSeconds: options.spinCadenceSeconds,
      rtpOverride: effectiveRtp,
      session,
    });

    // Normalized pillars (0..1)
    const rtpScore = Math.min(1, Math.max(0, (effectiveRtp - 92.5) / 5.5));
    // Log scale bonus probability per spin (from ~0.2% to ~5.5%)
    const probPct = Math.min(8, Math.max(0.18, metrics.perSpinProbability * 100));
    const bonusFreqScore = Math.min(
      1,
      Math.max(0, (Math.log10(probPct) - Math.log10(0.18)) / (Math.log10(5.5) - Math.log10(0.18)))
    );
    // Bankroll survivability vs target 50% bonus threshold
    const coverageRatio = metrics.budgetEffectiveSpinsWithBase / Math.max(1, metrics.spinsFor50Pct);
    const bankrollFitScore = Math.min(
      1,
      0.55 * metrics.budgetBonusWithBaseProbability + 0.45 * Math.min(1, coverageRatio / 1.4)
    );
    const volSafetyScore = VOLATILITY_SAFETY_SCORE[slot.volatility] ?? 0.5;
    const maxWinScore = Math.min(
      1,
      Math.max(
        0,
        (Math.log10(Math.max(500, slot.maxWinMultiplier)) - minLogWin) / (maxLogWin - minLogWin)
      )
    );

    // Slight nudge for live cadence window progress (keeps score subtly sensitive to active window without claiming fake RNG shifts)
    const liveWindowScore = Math.min(1, metrics.liveElapsedBonusProbability);

    let raw = 0;
    if (strategy === "fast-bonus") {
      raw =
        0.52 * bonusFreqScore +
        0.26 * bankrollFitScore +
        0.14 * rtpScore +
        0.08 * liveWindowScore;
    } else if (strategy === "bankroll-shield") {
      raw =
        0.46 * rtpScore +
        0.26 * volSafetyScore +
        0.22 * bankrollFitScore +
        0.06 * bonusFreqScore;
    } else if (strategy === "high-ceiling") {
      raw =
        0.42 * maxWinScore +
        0.26 * rtpScore +
        0.18 * bankrollFitScore +
        0.14 * bonusFreqScore;
    } else {
      // balanced
      raw =
        0.34 * bonusFreqScore +
        0.32 * rtpScore +
        0.26 * bankrollFitScore +
        0.08 * volSafetyScore;
    }

    // Small penalty if a slot has no true Free Spins when hunting bonuses in fast-bonus mode
    if (strategy === "fast-bonus" && slot.bonusKind === "Feature / Respin") {
      raw *= 0.88;
    }

    const score = Math.round(Math.min(99, Math.max(12, raw * 100)) * 10) / 10;

    let verdictLabel = "Boa opção atual";
    if (metrics.budgetBonusWithBaseProbability >= 0.85 && effectiveRtp >= 96.4) {
      verdictLabel = "Encaixe ideal para a tua banca";
    } else if (metrics.perSpinProbability >= 0.014) {
      verdictLabel = "Entrada rápida em bónus";
    } else if (effectiveRtp >= 96.7) {
      verdictLabel = "Maior retorno teórico (RTP)";
    } else if (slot.maxWinMultiplier >= 10000 && metrics.budgetBonusWithBaseProbability < 0.45) {
      verdictLabel = "Alto teto · exige banca maior";
    } else if (slot.maxWinMultiplier >= 10000) {
      verdictLabel = "Equilíbrio teto & banca";
    }

    const reason = `RTP ${effectiveRtp.toFixed(2).replace(".", ",")}% · ${formatSlotProbabilityPct(
      metrics.perSpinProbability,
      2
    )}/spin (1 em ${Math.round(metrics.effectiveMeanSpins)}) · Banca €${budget} dá ${formatSlotProbabilityPct(
      metrics.budgetBonusWithBaseProbability,
      1
    )} de prob. estimada`;

    return {
      slot,
      score,
      effectiveRtp,
      metrics,
      session,
      verdictLabel,
      reason,
    };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.effectiveRtp - a.effectiveRtp ||
      b.metrics.perSpinProbability - a.metrics.perSpinProbability
  );

  return scored.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));
}

const BETCLIC_BET_PRESETS_EUR = [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0];

export function computeSlotSessionRiskMetrics(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    rtpOverride?: number;
  } = {}
): SlotSessionRiskMetrics {
  const budget =
    Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
      ? Number(options.sessionBudget)
      : 20;
  const bet =
    Number.isFinite(options.betPerSpin) && (options.betPerSpin ?? 0) > 0
      ? Number(options.betPerSpin)
      : 0.4;

  const metrics = computeSlotBonusMetrics(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: bet,
    sessionBudget: budget,
    rtpOverride: options.rtpOverride,
  });

  const useAnte = Boolean(options.anteBetActive && slot.anteBetSupported && slot.anteBetMultiplier);
  const costFactor = useAnte ? (slot.anteBetCostFactor ?? 1.25) : 1;
  const baseRetention = estimateBaseGameRetentionShare(slot, options.rtpOverride);

  const probHitBonusBeforeBust = Number(
    Math.min(1, Math.max(0, metrics.budgetBonusWithBaseProbability)).toFixed(4)
  );
  const riskOfRuinSessionPct = Number(
    Math.min(1, Math.max(0, 1 - probHitBonusBeforeBust)).toFixed(4)
  );
  const riskOfRuin20SpinsPct =
    metrics.budgetSpins <= 20 ? riskOfRuinSessionPct : 0;

  let maxSafeBetPerSpinEur = 0.1;
  // Só é apresentada como limite prudente uma aposta que dê pelo menos 75% de hipótese de bónus
  // antes de esgotar a banca e que não passe de 2% da banca por spin.
  const targetEffectiveSpins = metrics.spinsFor75Pct;
  for (const preset of BETCLIC_BET_PRESETS_EUR) {
    const spinCost = preset * costFactor;
    const strictSpins = Math.floor(budget / spinCost);
    const effectiveSpins = Math.max(
      strictSpins,
      Math.round(strictSpins / (1 - baseRetention))
    );
    if (effectiveSpins >= targetEffectiveSpins && spinCost <= budget * 0.02 + 1e-9) {
      maxSafeBetPerSpinEur = preset;
    }
  }

  const stopLossRatio =
    slot.volatility === "Extrema" || slot.volatility === "Alta" ? 0.55 : 0.65;
  const takeProfitMult =
    slot.volatility === "Extrema" ? 2.2 : slot.volatility === "Alta" ? 1.8 : 1.5;

  const bankrollHealthLabel: SlotSessionRiskMetrics["bankrollHealthLabel"] =
    probHitBonusBeforeBust >= 0.72
      ? "Confortável"
      : probHitBonusBeforeBust >= 0.5
        ? "Moderado"
        : probHitBonusBeforeBust >= 0.3
          ? "Risco Elevado"
          : "Subcapitalizado";

  return {
    slotId: slot.id,
    sessionBudget: budget,
    effectiveSpinCost: Number(metrics.effectiveSpinCost.toFixed(2)),
    probHitBonusBeforeBust,
    riskOfRuin20SpinsPct,
    riskOfRuinSessionPct,
    maxSafeBetPerSpinEur,
    recommendedStopLossEur: Number(Math.max(1, Math.min(budget, budget * stopLossRatio)).toFixed(2)),
    recommendedTakeProfitEur: Number((budget * takeProfitMult).toFixed(2)),
    bankrollHealthLabel,
  };
}

export function formatLisbonTimeClock(epochMs: number, includeSeconds = false): string {
  const safeMs = Number.isFinite(epochMs) ? epochMs : Date.now();
  return new Intl.DateTimeFormat("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? { second: "2-digit" } : {}),
    hour12: false,
    timeZone: "Europe/Lisbon",
  }).format(new Date(safeMs));
}

function poissonQuantile(lambda: number, targetCdf: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  let pmf = Math.exp(-lambda);
  let cdf = pmf;
  if (cdf >= targetCdf) return 0;
  for (let k = 1; k <= 250; k++) {
    pmf = (pmf * lambda) / k;
    cdf += pmf;
    if (cdf >= targetCdf) return k;
  }
  return 250;
}

export function reclockSlotBonusForecast(
  forecast: SlotBonusForecast,
  nowMs: number
): SlotBonusForecast {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const medianEtaClock = formatLisbonTimeClock(safeNow + forecast.eta.medianEtaSeconds * 1000);
  const meanEtaClock = formatLisbonTimeClock(safeNow + forecast.eta.meanEtaSeconds * 1000);
  const likelyWindowEndClock = formatLisbonTimeClock(
    safeNow + forecast.eta.likelyWindowEndSeconds * 1000
  );
  const p90EtaClock = formatLisbonTimeClock(safeNow + forecast.eta.p90EtaSeconds * 1000);
  const bestWindowClockLabel =
    medianEtaClock === likelyWindowEndClock
      ? medianEtaClock
      : `${medianEtaClock}–${likelyWindowEndClock}`;

  return {
    ...forecast,
    eta: {
      ...forecast.eta,
      medianEtaClock,
      meanEtaClock,
      likelyWindowEndClock,
      p90EtaClock,
      bestWindowClockLabel,
    },
  };
}

export function computeSlotBonusForecast(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
    nowMs?: number;
    metrics?: SlotProbabilityBreakdown;
  } = {}
): SlotBonusForecast {
  const cadence =
    Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
      ? Number(options.spinCadenceSeconds)
      : 3;
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();

  const metrics =
    options.metrics ??
    computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: options.betPerSpin,
      sessionBudget: options.sessionBudget,
      elapsedSeconds: options.elapsedSeconds,
      spinCadenceSeconds: cadence,
      rtpOverride: effectiveRtp,
      session: options.session,
    });

  const p = metrics.perSpinProbability;
  const meanSpins = metrics.effectiveMeanSpins;

  // ETA distribution from current moment under active cadence
  const medianEtaSeconds = Math.max(Math.round(cadence), Math.round(metrics.spinsFor50Pct * cadence));
  const meanEtaSeconds = Math.max(medianEtaSeconds, Math.round(meanSpins * cadence));
  const likelyWindowEndSeconds = Math.max(
    meanEtaSeconds,
    Math.round(metrics.spinsFor75Pct * cadence)
  );
  const p90EtaSeconds = Math.max(
    likelyWindowEndSeconds,
    Math.round(metrics.spinsFor90Pct * cadence)
  );

  const medianEtaClock = formatLisbonTimeClock(nowMs + medianEtaSeconds * 1000);
  const meanEtaClock = formatLisbonTimeClock(nowMs + meanEtaSeconds * 1000);
  const likelyWindowEndClock = formatLisbonTimeClock(nowMs + likelyWindowEndSeconds * 1000);
  const p90EtaClock = formatLisbonTimeClock(nowMs + p90EtaSeconds * 1000);
  const bestWindowClockLabel =
    medianEtaClock === likelyWindowEndClock
      ? medianEtaClock
      : `${medianEtaClock}–${likelyWindowEndClock}`;

  const next10mProbability = computeCumulativeBonusProbability(p, Math.max(1, Math.floor(600 / cadence)));
  const next30mProbability = computeCumulativeBonusProbability(p, Math.max(1, Math.floor(1800 / cadence)));

  // Cycle situation tracking toward bonus
  const hasRealSession = Boolean(options.session && options.session.spins > 0);
  const trackedSpins = hasRealSession
    ? Math.max(0, options.session!.spinsSinceLastBonus)
    : metrics.liveCadenceSpins;
  const cycleSource: SlotBonusForecast["cycle"]["cycleSource"] = hasRealSession
    ? "sessão real"
    : "ritmo ao segundo";
  const cycleProgressPct = Math.max(0, Math.round((trackedSpins / Math.max(1, meanSpins)) * 100));
  const cumulativeProbReached = computeCumulativeBonusProbability(p, trackedSpins);
  const spinsRemainingTo50Pct = Math.max(0, metrics.spinsFor50Pct - trackedSpins);
  const spinsRemainingToMean = Math.max(0, Math.round(meanSpins) - trackedSpins);
  const spinsRemainingTo75Pct = Math.max(0, metrics.spinsFor75Pct - trackedSpins);
  const spinsRemainingTo90Pct = Math.max(0, metrics.spinsFor90Pct - trackedSpins);
  const secondsRemainingTo75Pct = Math.round(spinsRemainingTo75Pct * cadence);
  const zScore =
    hasRealSession && options.session!.spins >= 15
      ? computeSessionZScore(options.session!.bonuses, options.session!.spins, p)
      : null;

  let statusLabel = "Fase Inicial (0%–25%)";
  let statusTone: SlotCycleTone = "neutral";
  if (zScore !== null && zScore >= 1.25) {
    statusLabel = `Ritmo Quente (+${zScore.toFixed(1)}σ)`;
    statusTone = "positive";
  } else if (cycleProgressPct >= 90) {
    statusLabel = "Seca Extrema (≥90%)";
    statusTone = "warning";
  } else if (cycleProgressPct >= 75) {
    statusLabel = "Zona Crítica (75%–90%)";
    statusTone = "warning";
  } else if (cycleProgressPct >= 50) {
    statusLabel = "Janela Ativa (50%–75%)";
    statusTone = "positive";
  } else if (cycleProgressPct >= 25) {
    statusLabel = "Em Aproximação (25%–50%)";
    statusTone = "info";
  }

  const wildGuaranteeNote =
    slot.id === "book-of-99" ? " · 99 Wilds garante entrada" : "";
  const statusDetail =
    trackedSpins > 0
      ? `${trackedSpins} sp (${cycleSource}) · ${
          spinsRemainingToMean > 0
            ? `Faltam ~${spinsRemainingToMean} sp p/ média`
            : `Ultrapassou média em +${trackedSpins - Math.round(meanSpins)} sp`
        } · RNG ${formatSlotProbabilityPct(p, 2)}/sp${wildGuaranteeNote}`
      : `Início de ciclo (0 sp) · Média 1 em ${Math.round(meanSpins)} sp · Meta 75%: ${metrics.spinsFor75Pct} sp${wildGuaranteeNote}`;

  // Poisson bonus quantity over active bankroll & hourly horizons + analytical payout pool
  const lambda = Math.max(0, metrics.budgetEffectiveSpinsWithBase * p);
  const expectedBonusesInBudget = Number(lambda.toFixed(2));
  const expNegLambda = Math.exp(-lambda);
  const probZeroBonuses = Number(Math.min(1, Math.max(0, expNegLambda)).toFixed(4));
  const probAtLeast1Bonus = Number(Math.min(1, Math.max(0, 1 - expNegLambda)).toFixed(4));
  const probAtLeast2Bonuses = Number(
    Math.min(1, Math.max(0, 1 - expNegLambda * (1 + lambda))).toFixed(4)
  );
  const probAtLeast3Bonuses = Number(
    Math.min(1, Math.max(0, 1 - expNegLambda * (1 + lambda + (lambda * lambda) / 2))).toFixed(4)
  );

  const likelyBonusesMin = poissonQuantile(lambda, 0.15);
  const likelyBonusesMax = Math.max(likelyBonusesMin, poissonQuantile(lambda, 0.85));
  const likelyBonusesRangeLabel =
    likelyBonusesMin === likelyBonusesMax
      ? likelyBonusesMin === 0 && lambda >= 0.35
        ? "0–1"
        : `${likelyBonusesMin}`
      : `${likelyBonusesMin}–${likelyBonusesMax}`;

  const expectedBonusesIn1Hour = Number(metrics.expectedBonusesPerHour.toFixed(2));
  const expectedBonusesIn2Hours = Number((metrics.expectedBonusesPerHour * 2).toFixed(2));

  const baseShare = estimateBaseGameRetentionShare(slot, effectiveRtp);
  const bonusRtpShare = Math.max(0.04, effectiveRtp / 100 - baseShare);
  const estimatedBonusAvgMult = Math.round(
    Math.min(400, Math.max(2, bonusRtpShare / Math.max(0.0005, p)))
  );
  const estimatedBonusTotalEur = Number(
    (expectedBonusesInBudget * estimatedBonusAvgMult * metrics.effectiveSpinCost).toFixed(2)
  );

  const quantitySummary = `${expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus méd. na banca (faixa ${likelyBonusesRangeLabel}) · ~${estimatedBonusAvgMult}x/bónus (${expectedBonusesIn1Hour.toFixed(1).replace(".", ",")}/h)`;

  return {
    slotId: slot.id,
    eta: {
      medianEtaSeconds,
      meanEtaSeconds,
      likelyWindowEndSeconds,
      p90EtaSeconds,
      medianEtaClock,
      meanEtaClock,
      likelyWindowEndClock,
      p90EtaClock,
      bestWindowClockLabel,
      next10mProbability,
      next30mProbability,
    },
    cycle: {
      trackedSpins,
      cycleSource,
      cycleProgressPct,
      cumulativeProbReached,
      spinsRemainingTo50Pct,
      spinsRemainingToMean,
      spinsRemainingTo75Pct,
      spinsRemainingTo90Pct,
      secondsRemainingTo75Pct,
      zScore,
      statusLabel,
      statusTone,
      statusDetail,
    },
    quantity: {
      expectedBonusesInBudget,
      likelyBonusesMin,
      likelyBonusesMax,
      likelyBonusesRangeLabel,
      probZeroBonuses,
      probAtLeast1Bonus,
      probAtLeast2Bonuses,
      probAtLeast3Bonuses,
      expectedBonusesIn1Hour,
      expectedBonusesIn2Hours,
      estimatedBonusAvgMult,
      estimatedBonusTotalEur,
      quantitySummary,
    },
  };
}

export function computeSlotFidelityAudit(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
    metrics?: SlotProbabilityBreakdown;
  } = {}
): SlotFidelityAudit {
  const cadence =
    Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
      ? Number(options.spinCadenceSeconds)
      : 3;
  const rtpProfiles = getSlotRtpProfiles(slot);
  const isSingleRtpStudio = rtpProfiles.length === 1;
  const rtpConfirmed = Number.isFinite(options.rtpOverride);
  const effectiveRtp = rtpConfirmed ? Number(options.rtpOverride) : slot.rtpDefault;
  const minPossibleRtp = rtpProfiles[rtpProfiles.length - 1] ?? slot.rtpDefault;
  const maxPossibleRtp = rtpProfiles[0] ?? slot.rtpDefault;

  const metrics =
    options.metrics ??
    computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: options.betPerSpin,
      spinCadenceSeconds: cadence,
      rtpOverride: rtpConfirmed ? effectiveRtp : undefined,
      session: options.session,
    });

  const empiricalSpins = options.session?.spins ?? 0;
  const lowerProb = Math.max(0.0005, metrics.confidenceInterval95.lowerPct / 100);
  const upperProb = Math.min(1, Math.max(lowerProb, metrics.confidenceInterval95.upperPct / 100));
  const meanSpinsConfidenceLow = Math.max(1, Math.round(1 / upperProb));
  const meanSpinsConfidenceHigh = Math.max(meanSpinsConfidenceLow, Math.round(1 / lowerProb));

  const baseFreqUncertainty = slot.dataBasis === "Matemática do fornecedor" ? 6 : 18;
  const sampleReduction = Math.min(8, Math.round(empiricalSpins / 40));
  const frequencyUncertaintyPct = Math.max(3, baseFreqUncertainty - sampleReduction);

  const sourcePts = slot.dataBasis === "Matemática do fornecedor" ? 50 : 32;
  const rtpPts = isSingleRtpStudio || rtpConfirmed ? 32 : maxPossibleRtp - minPossibleRtp >= 3.5 ? 12 : 20;
  const empPts = Math.min(18, Math.round((empiricalSpins / 120) * 18));
  const fidelityScore = Math.min(100, Math.max(44, sourcePts + rtpPts + empPts));

  const fidelityTier: SlotFidelityAudit["fidelityTier"] =
    slot.dataBasis === "Matemática do fornecedor" && (isSingleRtpStudio || rtpConfirmed)
      ? "Máxima (Oficial + RTP Confirmado)"
      : slot.dataBasis === "Matemática do fornecedor"
        ? "Alta (Dados Oficiais)"
        : isSingleRtpStudio || rtpConfirmed
          ? "Sólida (Trackers + RTP Confirmado)"
          : "Moderada (Estimativa & RTP Variável)";

  const rtpStatusLabel = isSingleRtpStudio
    ? "RTP fixo (perfil único)"
    : rtpConfirmed
      ? "Confirmado no menu (i)"
      : "Por confirmar no (i) na Betclic";

  const worstCaseRtp = isSingleRtpStudio || rtpConfirmed ? effectiveRtp : minPossibleRtp;
  const spinsPerHour = 3600 / cadence;
  const worstCaseHourlyLossEur = Number(
    (spinsPerHour * metrics.effectiveSpinCost * Math.max(0, 1 - worstCaseRtp / 100)).toFixed(2)
  );

  const empiricalSampleLabel =
    empiricalSpins >= 100
      ? `Calibração sólida (${empiricalSpins} sp reais)`
      : empiricalSpins >= 15
        ? `Bayes ativo (${empiricalSpins} sp reais)`
        : empiricalSpins > 0
          ? `Amostra curta (${empiricalSpins}/15 sp)`
          : "Sem amostra real registada";

  const truthStatement =
    slot.dataBasis === "Matemática do fornecedor" && (isSingleRtpStudio || rtpConfirmed)
      ? `Dados oficiais do estúdio e RTP confirmado (${effectiveRtp.toFixed(2).replace(".", ",")}%). Incerteza restante deve-se exclusivamente à aleatoriedade RNG certificada SRIJ.`
      : slot.dataBasis === "Matemática do fornecedor"
        ? `Frequência oficial do estúdio (±${frequencyUncertaintyPct}%), mas a Betclic pode usar RTP entre ${minPossibleRtp.toFixed(2).replace(".", ",")}% e ${maxPossibleRtp.toFixed(2).replace(".", ",")}%. Confirma no ícone (i) da slot.`
        : `Frequência estimada por trackers (±${frequencyUncertaintyPct}% → 1 em ${meanSpinsConfidenceLow}–${meanSpinsConfidenceHigh} sp)${!isSingleRtpStudio && !rtpConfirmed ? ` e RTP variável (${minPossibleRtp.toFixed(2).replace(".", ",")}–${maxPossibleRtp.toFixed(2).replace(".", ",")}%)` : ""}. Regista spins reais para afinar Bayes.`;

  return {
    slotId: slot.id,
    fidelityScore,
    fidelityTier,
    dataSourceLabel: slot.dataBasis,
    frequencyUncertaintyPct,
    meanSpinsConfidenceLow,
    meanSpinsConfidenceHigh,
    rtpConfirmed,
    isSingleRtpStudio,
    rtpStatusLabel,
    minPossibleRtp,
    maxPossibleRtp,
    effectiveRtp,
    worstCaseHourlyLossEur,
    empiricalSpins,
    empiricalSampleLabel,
    truthStatement,
  };
}

export type AnteBetComparison = {
  supported: boolean;
  baseCostPerExpectedBonusEur: number;
  anteCostPerExpectedBonusEur: number | null;
  costDeltaPct: number | null;
  bonusProbGainRatio: number | null;
  hourlyLossDeltaEur: number;
  verdict: "vantajosa" | "neutra" | "ineficiente" | "indisponivel";
  summary: string;
};

/**
 * Mathematically compares base game vs Ante Bet cost per expected bonus,
 * frequency gain, and expected hourly loss under independent RNG.
 */
export function compareAnteBetEfficiency(
  slot: SlotEntry,
  options: { betPerSpin?: number; sessionBudget?: number; rtpOverride?: number } = {}
): AnteBetComparison {
  const base = computeSlotBonusMetrics(slot, { ...options, anteBetActive: false });
  const baseCostPerBonus = +(base.effectiveSpinCost * base.effectiveMeanSpins).toFixed(2);
  if (!slot.anteBetSupported || !slot.anteBetCostFactor || !slot.anteBetMultiplier) {
    return {
      supported: false,
      baseCostPerExpectedBonusEur: baseCostPerBonus,
      anteCostPerExpectedBonusEur: null,
      costDeltaPct: null,
      bonusProbGainRatio: null,
      hourlyLossDeltaEur: 0,
      verdict: "indisponivel",
      summary: "Esta slot não suporta Aposta Ante.",
    };
  }
  const ante = computeSlotBonusMetrics(slot, { ...options, anteBetActive: true });
  const anteCostPerBonus = +(ante.effectiveSpinCost * ante.effectiveMeanSpins).toFixed(2);
  const costDeltaPct = baseCostPerBonus > 0 ? +(((anteCostPerBonus - baseCostPerBonus) / baseCostPerBonus) * 100).toFixed(1) : 0;
  const hourlyLossDeltaEur = +(ante.expectedHourlyLossEur - base.expectedHourlyLossEur).toFixed(2);
  const verdict: AnteBetComparison["verdict"] =
    costDeltaPct <= -10
      ? "vantajosa"
      : costDeltaPct <= 5
        ? "neutra"
        : "ineficiente";
  return {
    supported: true,
    baseCostPerExpectedBonusEur: baseCostPerBonus,
    anteCostPerExpectedBonusEur: anteCostPerBonus,
    costDeltaPct,
    bonusProbGainRatio: slot.anteBetMultiplier,
    hourlyLossDeltaEur,
    verdict,
    summary:
      verdict === "vantajosa"
        ? `Ante reduz custo esperado por bónus em ${Math.abs(costDeltaPct).toFixed(1)}% (atenção: aumenta perda/h em €${hourlyLossDeltaEur.toFixed(2)}).`
        : verdict === "neutra"
          ? `Ante mantém custo por bónus próximo (${costDeltaPct > 0 ? "+" : ""}${costDeltaPct.toFixed(1)}%), mas sobe perda/h em €${hourlyLossDeltaEur.toFixed(2)}.`
          : `Ante encarece cada bónus esperado em +${costDeltaPct.toFixed(1)}% — preferir jogo base.`,
  };
}

export type BonusHuntBreakEvenResult = {
  totalInvestedEur: number;
  returnedSoFarEur: number;
  remainingNeededEur: number;
  totalRemainingStakeEur: number;
  requiredAverageMultiplierX: number;
  status: "lucro_garantido" | "exequivel" | "exigente" | "muito_dificil";
  summary: string;
};

/**
 * Computes the exact average bonus multiplier (x) required across remaining
 * unopened bonuses to break even on a Bonus Hunt budget.
 */
export function computeBonusHuntBreakEven(
  remainingBonuses: Array<{ betPerSpinEur: number }>,
  totalInvestedEur: number,
  returnedSoFarEur = 0
): BonusHuntBreakEvenResult {
  const invested = Math.max(0, Number.isFinite(totalInvestedEur) ? totalInvestedEur : 0);
  const returned = Math.max(0, Number.isFinite(returnedSoFarEur) ? returnedSoFarEur : 0);
  const remainingNeededEur = Math.max(0, +(invested - returned).toFixed(2));
  const totalRemainingStakeEur = +remainingBonuses
    .reduce((acc, b) => acc + (Number.isFinite(b.betPerSpinEur) && b.betPerSpinEur > 0 ? b.betPerSpinEur : 0), 0)
    .toFixed(2);

  if (remainingNeededEur <= 0) {
    return {
      totalInvestedEur: invested,
      returnedSoFarEur: returned,
      remainingNeededEur: 0,
      totalRemainingStakeEur,
      requiredAverageMultiplierX: 0,
      status: "lucro_garantido",
      summary: "Investimento já recuperado — todos os bónus restantes são lucro líquido.",
    };
  }
  const reqX = totalRemainingStakeEur > 0 ? +(remainingNeededEur / totalRemainingStakeEur).toFixed(1) : Infinity;
  const status: BonusHuntBreakEvenResult["status"] =
    !Number.isFinite(reqX) || reqX > 150
      ? "muito_dificil"
      : reqX > 90
        ? "exigente"
        : "exequivel";

  return {
    totalInvestedEur: invested,
    returnedSoFarEur: returned,
    remainingNeededEur,
    totalRemainingStakeEur,
    requiredAverageMultiplierX: reqX,
    status,
    summary: Number.isFinite(reqX)
      ? `Média necessária de ${reqX.toFixed(1).replace(".", ",")}x nos ${remainingBonuses.length} bónus por abrir para break-even.`
      : "Sem bónus restantes suficientes para cobrir o défice.",
  };
}

export type OptimalSlotSessionPlan = {
  slotId: string;
  slotName: string;
  sessionBudgetEur: number;
  recommendedBetPerSpinEur: number;
  expectedSpins: number;
  expectedLossPerHourEur: number;
  stopLossEur: number;
  takeProfitEur: number;
  probBonusBeforeBustPct: number;
  riskOfZeroBonusPct: number;
  rngDisclaimer: string;
};

/**
 * Generates a disciplined, volatility-aware slot session plan obeying
 * strict independent RNG mathematics (zero gambler's fallacy).
 */
export function computeOptimalSlotSessionPlan(
  slot: SlotEntry,
  options: { sessionBudgetEur?: number; rtpOverride?: number; anteBetActive?: boolean } = {}
): OptimalSlotSessionPlan {
  const budget = Math.max(5, Number.isFinite(options.sessionBudgetEur) ? Number(options.sessionBudgetEur) : 20);
  const risk = computeSlotSessionRiskMetrics(slot, {
    sessionBudget: budget,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
    betPerSpin: 0.2,
  });
  const bestBet = risk.maxSafeBetPerSpinEur;
  const finalMetrics = computeSlotBonusMetrics(slot, {
    sessionBudget: budget,
    betPerSpin: bestBet,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
  });
  const finalRisk = computeSlotSessionRiskMetrics(slot, {
    sessionBudget: budget,
    betPerSpin: bestBet,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
  });

  return {
    slotId: slot.id,
    slotName: slot.name,
    sessionBudgetEur: +budget.toFixed(2),
    recommendedBetPerSpinEur: bestBet,
    expectedSpins: finalMetrics.budgetEffectiveSpinsWithBase,
    expectedLossPerHourEur: +finalMetrics.expectedHourlyLossEur.toFixed(2),
    stopLossEur: finalRisk.recommendedStopLossEur,
    takeProfitEur: finalRisk.recommendedTakeProfitEur,
    probBonusBeforeBustPct: +(finalRisk.probHitBonusBeforeBust * 100).toFixed(1),
    riskOfZeroBonusPct: +(finalRisk.riskOfRuinSessionPct * 100).toFixed(1),
    rngDisclaimer: "Cada spin é independente (RNG certificado SRIJ). O plano protege a banca, mas não altera a margem da casa.",
  };
}
