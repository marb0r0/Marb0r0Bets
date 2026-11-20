export type MultiSportOutcome = "home" | "away";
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
