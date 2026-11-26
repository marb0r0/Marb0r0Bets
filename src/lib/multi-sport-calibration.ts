export type MultiSportOutcome = "home" | "away";
export type MultiSportAgentSnapshotVote = {
  id: string;
  family: string;
  vote: "home" | "away";
  confidence: number;
};

export type MultiSportForecastRecord = {
  id: string;
  sport: string;
  competition: string;
  eventId: string;
  kickoff: string;
  forecastAt: string;
  modelVersion: string;
  sampleRole: "out_of_sample";
  probabilityHome: number;
  probabilityAway: number;
  marketProbabilityHome?: number | null;
  result?: MultiSportOutcome;
  agentVotesSummary?: MultiSportAgentSnapshotVote[];
};

export type BinaryForecastMetrics = {
  observations: number;
  brier: number | null;
  logLoss: number | null;
  accuracy: number | null;
};

export type MultiSportValidationReport = {
  sport: string;
  competition: string | null;
  model: BinaryForecastMetrics;
  market: BinaryForecastMetrics;
  eligible: boolean;
  reason: string;
};

const validProbability = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

export function isValidMultiSportForecast(value: unknown): value is MultiSportForecastRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<MultiSportForecastRecord>;
  if (
    typeof row.id !== "string" || !row.id ||
    typeof row.sport !== "string" || !row.sport ||
    typeof row.competition !== "string" || !row.competition ||
    typeof row.eventId !== "string" || !row.eventId ||
    typeof row.modelVersion !== "string" || !row.modelVersion ||
    row.sampleRole !== "out_of_sample" ||
    !Number.isFinite(Date.parse(row.kickoff ?? "")) ||
    !Number.isFinite(Date.parse(row.forecastAt ?? "")) ||
    Date.parse(row.forecastAt!) >= Date.parse(row.kickoff!)
  ) return false;
  if (!validProbability(row.probabilityHome) || !validProbability(row.probabilityAway)) return false;
  if (Math.abs(row.probabilityHome + row.probabilityAway - 1) > 0.005) return false;
  if (row.marketProbabilityHome !== undefined && row.marketProbabilityHome !== null &&
      !validProbability(row.marketProbabilityHome)) return false;
  return row.result === undefined || row.result === "home" || row.result === "away";
}

/** Convert two-way decimal odds to a margin-free probability. */
export function deVigTwoWayOdds(homeOdds: number, awayOdds: number): {
  home: number; away: number; overround: number;
} | null {
  if (![homeOdds, awayOdds].every(value => Number.isFinite(value) && value > 1)) return null;
  const rawHome = 1 / homeOdds;
  const rawAway = 1 / awayOdds;
  const overround = rawHome + rawAway;
  if (overround < 1 || overround > 1.25) return null;
  return { home: rawHome / overround, away: rawAway / overround, overround };
}

export function calculateBinaryForecastMetrics(
  records: MultiSportForecastRecord[],
  probabilityKey: "probabilityHome" | "marketProbabilityHome" = "probabilityHome"
): BinaryForecastMetrics {
  const resolved = records.filter(record =>
    isValidMultiSportForecast(record) &&
    (record.result === "home" || record.result === "away") &&
    validProbability(record[probabilityKey])
  );
  if (!resolved.length) return { observations: 0, brier: null, logLoss: null, accuracy: null };
  const n = resolved.length;
  let brier = 0, logLoss = 0, correct = 0;
  for (const record of resolved) {
    const pHome = record[probabilityKey] as number;
    const actualHome = record.result === "home";
    const actualProbability = actualHome ? pHome : 1 - pHome;
    brier += (pHome - (actualHome ? 1 : 0)) ** 2;
    logLoss -= Math.log(Math.max(1e-6, Math.min(1 - 1e-6, actualProbability)));
    if ((pHome >= 0.5) === actualHome) correct++;
  }
  return { observations: n, brier: brier / n, logLoss: logLoss / n, accuracy: correct / n };
}

/**
 * A model is eligible only when it beats the de-vigged market on both Brier
 * and log-loss, using at least minSample genuinely out-of-sample settled events.
 */
export function evaluateMultiSportValidation(
  records: MultiSportForecastRecord[],
  options: { minSample?: number; sport?: string; competition?: string } = {}
): MultiSportValidationReport[] {
  const minSample = options.minSample ?? 100;
  if (!Number.isInteger(minSample) || minSample < 1) throw new RangeError("Amostra mínima inválida.");
  const valid = records.filter(isValidMultiSportForecast).filter(record =>
    record.result !== undefined &&
    (!options.sport || record.sport === options.sport) &&
    (!options.competition || record.competition === options.competition)
  );
  const groups = new Map<string, MultiSportForecastRecord[]>();
  for (const record of valid) {
    const key = JSON.stringify([record.sport, options.competition ? record.competition : null]);
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => {
    const [sport, competition] = JSON.parse(key) as [string, string | null];
    const model = calculateBinaryForecastMetrics(group, "probabilityHome");
    const marketRecords = group.filter(record => validProbability(record.marketProbabilityHome));
    const market = calculateBinaryForecastMetrics(marketRecords, "marketProbabilityHome");
    const comparableModel = calculateBinaryForecastMetrics(
      group.filter(record => validProbability(record.marketProbabilityHome)),
      "probabilityHome"
    );
    const enough = model.observations >= minSample && market.observations >= minSample;
    const beatsMarket = enough &&
      comparableModel.brier !== null && market.brier !== null &&
      comparableModel.logLoss !== null && market.logLoss !== null &&
      comparableModel.brier < market.brier &&
      comparableModel.logLoss < market.logLoss;
    return {
      sport, competition, model, market, eligible: beatsMarket,
      reason: !enough
        ? `Amostra insuficiente: são necessárias pelo menos ${minSample} previsões resolvidas e comparáveis com o mercado.`
        : beatsMarket
          ? "O modelo supera o mercado sem margem em Brier e Log Loss na amostra fora da amostra."
          : "O modelo ainda não demonstrou desempenho superior ao mercado sem margem nas duas métricas."
    };
  }).sort((a, b) => a.sport.localeCompare(b.sport) || (a.competition ?? "").localeCompare(b.competition ?? ""));
}

export function isMultiSportRecommendationEligible(
  report: MultiSportValidationReport | null | undefined,
  modelProbability: number,
  marketProbability: number,
  decimalOdds: number,
  minimumEdge = 0.03,
  minimumExpectedValue = 0.02
): boolean {
  if (!report?.eligible || !validProbability(modelProbability) ||
      !validProbability(marketProbability) || !Number.isFinite(decimalOdds) || decimalOdds <= 1) return false;
  const edge = modelProbability - marketProbability;
  const expectedValue = modelProbability * decimalOdds - 1;
  return edge >= minimumEdge && expectedValue >= minimumExpectedValue;
}

export type MultiSportCalibrationAdjustment = {
  sport: string;
  sample: number;
  brier: number | null;
  marketBrier: number | null;
  shrinkageTowardCenter: number;
  calibrationApplied: boolean;
  note: string | null;
};

/**
 * Computes conservative probability shrinkage toward 0.50 when accumulated
 * out-of-sample records show empirical overconfidence vs realized frequency or market.
 */
export function computeMultiSportCalibrationAdjustment(
  records: MultiSportForecastRecord[],
  sport: string
): MultiSportCalibrationAdjustment {
  const settled = records.filter(
    (record) =>
      isValidMultiSportForecast(record) &&
      record.sport === sport &&
      (record.result === "home" || record.result === "away")
  );
  if (settled.length < 12) {
    return {
      sport,
      sample: settled.length,
      brier: null,
      marketBrier: null,
      shrinkageTowardCenter: 0,
      calibrationApplied: false,
      note: null,
    };
  }

  const modelMetrics = calculateBinaryForecastMetrics(settled, "probabilityHome");
  const marketComparable = settled.filter((r) => validProbability(r.marketProbabilityHome));
  const marketMetrics = calculateBinaryForecastMetrics(marketComparable, "marketProbabilityHome");

  let favProbSum = 0;
  let favWinSum = 0;
  for (const r of settled) {
    const pFav = Math.max(r.probabilityHome, r.probabilityAway);
    const favWon =
      (r.probabilityHome >= r.probabilityAway && r.result === "home") ||
      (r.probabilityAway > r.probabilityHome && r.result === "away");
    favProbSum += pFav;
    favWinSum += favWon ? 1 : 0;
  }
  const overconfPp = ((favProbSum - favWinSum) / settled.length) * 100;
  const worseThanMarket =
    modelMetrics.brier !== null &&
    marketMetrics.brier !== null &&
    marketComparable.length >= 10 &&
    modelMetrics.brier > marketMetrics.brier + 0.008;

  if (overconfPp >= 5 || worseThanMarket) {
    const strength = Math.min(0.28, Math.max(0.08, (overconfPp / 100) * 1.4 + (worseThanMarket ? 0.08 : 0)));
    return {
      sport,
      sample: settled.length,
      brier: modelMetrics.brier,
      marketBrier: marketMetrics.brier,
      shrinkageTowardCenter: Number(strength.toFixed(3)),
      calibrationApplied: true,
      note: `Calibração ${sport} (${settled.length}j): compressão ${(strength * 100).toFixed(0)}% por sobreconfiança histórica`,
    };
  }

  return {
    sport,
    sample: settled.length,
    brier: modelMetrics.brier,
    marketBrier: marketMetrics.brier,
    shrinkageTowardCenter: 0,
    calibrationApplied: false,
    note: null,
  };
}

export type MultiSportCalibrationBucket = {
  label: string;
  minProb: number;
  maxProb: number;
  count: number;
  avgPredicted: number | null;
  realizedRate: number | null;
  gapPp: number | null;
};

export function computeMultiSportConfidenceBuckets(
  records: MultiSportForecastRecord[],
  sport?: string
): MultiSportCalibrationBucket[] {
  const ranges = [
    { label: "50%–58%", minProb: 0.5, maxProb: 0.58 },
    { label: "58%–66%", minProb: 0.58, maxProb: 0.66 },
    { label: "66%–76%", minProb: 0.66, maxProb: 0.76 },
    { label: "76%+", minProb: 0.76, maxProb: 1.01 },
  ];
  const settled = records.filter(
    (r) =>
      isValidMultiSportForecast(r) &&
      (r.result === "home" || r.result === "away") &&
      (!sport || r.sport === sport)
  );
  return ranges.map((range) => {
    const items = settled.filter((r) => {
      const pFav = Math.max(r.probabilityHome, r.probabilityAway);
      return pFav >= range.minProb && pFav < range.maxProb;
    });
    if (!items.length) {
      return { ...range, count: 0, avgPredicted: null, realizedRate: null, gapPp: null };
    }
    let predSum = 0;
    let winSum = 0;
    for (const r of items) {
      const homeFav = r.probabilityHome >= r.probabilityAway;
      predSum += homeFav ? r.probabilityHome : r.probabilityAway;
      const hit = (homeFav && r.result === "home") || (!homeFav && r.result === "away");
      if (hit) winSum++;
    }
    const avgPredicted = predSum / items.length;
    const realizedRate = winSum / items.length;
    return {
      ...range,
      count: items.length,
      avgPredicted,
      realizedRate,
      gapPp: Number(((realizedRate - avgPredicted) * 100).toFixed(1)),
    };
  });
}

