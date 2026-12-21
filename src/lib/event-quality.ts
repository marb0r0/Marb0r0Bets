// Event Quality Index (0-100) and strict abstention ("não apostar") gate.
// Forces abstention when data quality is insufficient even if model probability is high.
// Pure browser + Node 22 TypeScript module.

export interface EventQualityInput {
  /** Model estimated probability for the proposed selection (0..1) */
  modelProb: number;
  /** De-vigged market fair probability for the selection (0..1), if available */
  marketFairProb?: number | null;
  /** Minutes elapsed since core stats/odds were last updated */
  dataAgeMinutes?: number | null;
  /** Total historical matches available for these teams / matchup */
  historicalMatches: number;
  /** Disagreement / standard deviation across models or agents (0..0.5) */
  modelUncertaintyStd?: number | null;
  /** Whether confirmed injury / absence / lineup information is available */
  hasAbsenceInfo: boolean;
  /** Whether lineup is officially confirmed */
  hasConfirmedLineup?: boolean;
  /** Whether absence/news explains a large divergence from the market */
  hasConfirmedTeamNews?: boolean;
  /** Number of active bookmakers quoting this market */
  bookCount: number;
  /** Number of stale bookmaker quotes detected */
  staleBookCount?: number;
  /** Whether an abnormal/volatile odds move is active right now */
  volatileOddsMove?: boolean;
  /** Absolute closing/recent movement magnitude in fair probability points */
  recentOddsMoveAbs?: number | null;
  /** Historical sample count in this exact league × market */
  leagueMarketSamples: number;
  /** Historical Brier Skill Score vs market in this league × market (null if unknown) */
  leagueMarketBrierSkill?: number | null;
  /** Whether core fixture/market odds data is missing */
  missingCoreData?: boolean;
}

export interface EventQualityComponents {
  dataFreshness: number; // 0..15
  historicalSample: number; // 0..20
  modelMarketDivergence: number; // 0..15
  modelUncertainty: number; // 0..15
  absenceInfo: number; // 0..10
  oddsStability: number; // 0..10
  leagueMarketHistory: number; // 0..15
}

export type EventQualityTier = "A" | "B" | "C" | "BLOQUEADO";

export interface EventQualityResult {
  score: number; // 0..100
  tier: EventQualityTier;
  abstain: boolean;
  blockers: string[];
  warnings: string[];
  components: EventQualityComponents;
  recommendation: string;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function evaluateEventQuality(
  input: EventQualityInput,
  options: {
    minScoreToBet?: number;
    minHistoricalMatches?: number;
    maxDataAgeMinutes?: number;
    maxUnexplainedDivergence?: number;
    minBookCount?: number;
  } = {},
): EventQualityResult {
  const minScoreToBet = options.minScoreToBet ?? 55;
  const minHistoricalMatches = options.minHistoricalMatches ?? 15;
  const maxDataAgeMinutes = options.maxDataAgeMinutes ?? 180;
  const maxUnexplainedDivergence = options.maxUnexplainedDivergence ?? 0.25;
  const minBookCount = options.minBookCount ?? 2;

  const blockers: string[] = [];
  const warnings: string[] = [];

  // Hard blocker: missing core data
  if (input.missingCoreData || !Number.isFinite(input.modelProb) || input.modelProb <= 0 || input.modelProb >= 1) {
    blockers.push("Dados essenciais em falta ou probabilidade do modelo inválida.");
  }

  // 1. Data freshness (0..15)
  let dataFreshness = 10;
  if (typeof input.dataAgeMinutes === "number" && Number.isFinite(input.dataAgeMinutes)) {
    const age = Math.max(0, input.dataAgeMinutes);
    if (age <= 15) dataFreshness = 15;
    else if (age <= 45) dataFreshness = 12;
    else if (age <= 90) dataFreshness = 8;
    else if (age <= maxDataAgeMinutes) dataFreshness = 4;
    else {
      dataFreshness = 0;
      blockers.push(`Dados/odds desatualizados (${Math.round(age)} min > ${maxDataAgeMinutes} min).`);
    }
  } else {
    warnings.push("Idade dos dados não reportada.");
    dataFreshness = 6;
  }

  // 2. Historical match count (0..20)
  const hist = Math.max(0, Math.floor(input.historicalMatches || 0));
  let historicalSample = 0;
  if (hist < minHistoricalMatches) {
    historicalSample = round((hist / Math.max(1, minHistoricalMatches)) * 6);
    blockers.push(`Histórico insuficiente (${hist} jogos < ${minHistoricalMatches}).`);
  } else if (hist < 30) {
    historicalSample = 10;
    warnings.push(`Amostra histórica moderada (${hist} jogos).`);
  } else if (hist < 60) {
    historicalSample = 15;
  } else {
    historicalSample = 20;
  }

  // 3. Model vs market divergence (0..15)
  let modelMarketDivergence = 8;
  if (typeof input.marketFairProb === "number" && Number.isFinite(input.marketFairProb) && input.marketFairProb > 0 && input.marketFairProb < 1) {
    const div = Math.abs(input.modelProb - input.marketFairProb);
    if (div <= 0.08) modelMarketDivergence = 15;
    else if (div <= 0.14) modelMarketDivergence = 12;
    else if (div <= 0.20) {
      modelMarketDivergence = 6;
      warnings.push(`Divergência elevada modelo vs mercado (${(div * 100).toFixed(1)} pp).`);
    } else if (div <= maxUnexplainedDivergence) {
      modelMarketDivergence = 3;
      warnings.push(`Divergência muito elevada modelo vs mercado (${(div * 100).toFixed(1)} pp).`);
    } else {
      modelMarketDivergence = 0;
      if (!input.hasConfirmedTeamNews) {
        blockers.push(
          `Divergência extrema não explicada modelo vs mercado (${(div * 100).toFixed(1)} pp > ${(maxUnexplainedDivergence * 100).toFixed(0)} pp).`,
        );
      } else {
        warnings.push(`Divergência extrema (${(div * 100).toFixed(1)} pp) justificada por notícia confirmada.`);
      }
    }
  } else {
    warnings.push("Sem probabilidade justa de mercado para validar divergência.");
    modelMarketDivergence = 5;
  }

  // 4. Model uncertainty (0..15)
  let modelUncertainty = 9;
  if (typeof input.modelUncertaintyStd === "number" && Number.isFinite(input.modelUncertaintyStd)) {
    const std = Math.max(0, input.modelUncertaintyStd);
    if (std <= 0.04) modelUncertainty = 15;
    else if (std <= 0.07) modelUncertainty = 12;
    else if (std <= 0.11) {
      modelUncertainty = 7;
      warnings.push(`Incerteza moderada entre modelos (σ ${(std * 100).toFixed(1)} pp).`);
    } else if (std <= 0.15) {
      modelUncertainty = 3;
      warnings.push(`Forte desacordo entre modelos (σ ${(std * 100).toFixed(1)} pp).`);
    } else {
      modelUncertainty = 0;
      blockers.push(`Incerteza excessiva entre modelos (σ ${(std * 100).toFixed(1)} pp).`);
    }
  } else {
    warnings.push("Dispersão entre modelos não disponível.");
    modelUncertainty = 7;
  }

  // 5. Absence / injury / lineup info (0..10)
  let absenceInfo = 0;
  if (input.hasAbsenceInfo && input.hasConfirmedLineup) {
    absenceInfo = 10;
  } else if (input.hasAbsenceInfo) {
    absenceInfo = 7;
  } else {
    absenceInfo = 2;
    warnings.push("Sem informação confirmada de ausências/lesões.");
  }

  // 6. Odds stability & bookmaker depth (0..10)
  const books = Math.max(0, Math.floor(input.bookCount || 0));
  const stale = Math.max(0, Math.floor(input.staleBookCount ?? 0));
  const freshBooks = Math.max(0, books - stale);
  let oddsStability = 0;
  if (books > 0 && freshBooks === 0) {
    blockers.push("Todas as odds recebidas estão desatualizadas.");
    oddsStability = 0;
  } else if (freshBooks < minBookCount) {
    oddsStability = 2;
    warnings.push(`Poucas casas com cotação fresca (${freshBooks}/${minBookCount}).`);
  } else if (freshBooks >= 5) {
    oddsStability = 10;
  } else {
    oddsStability = 7;
  }
  if (input.volatileOddsMove) {
    oddsStability = Math.max(0, oddsStability - 4);
    warnings.push("Movimento de odds volátil/anormal detetado.");
  }
  if (typeof input.recentOddsMoveAbs === "number" && input.recentOddsMoveAbs > 0.08) {
    oddsStability = Math.max(0, oddsStability - 3);
    warnings.push(`Deslocação forte nas odds (${(input.recentOddsMoveAbs * 100).toFixed(1)} pp).`);
  }

  // 7. Historical league × market performance (0..15)
  const lmSamples = Math.max(0, Math.floor(input.leagueMarketSamples || 0));
  const bss = input.leagueMarketBrierSkill ?? null;
  let leagueMarketHistory = 6;
  if (lmSamples >= 30 && bss !== null) {
    if (bss < -0.05) {
      leagueMarketHistory = 0;
      blockers.push(
        `Histórico negativo nesta competição/mercado (BSS ${(bss * 100).toFixed(1)}% em ${lmSamples} jogos).`,
      );
    } else if (bss < 0) {
      leagueMarketHistory = 5;
      warnings.push(`Desempenho abaixo do mercado nesta liga/mercado (BSS ${(bss * 100).toFixed(1)}%).`);
    } else if (bss < 0.02) {
      leagueMarketHistory = 10;
    } else {
      leagueMarketHistory = 15;
    }
  } else if (lmSamples >= 10) {
    leagueMarketHistory = 8;
    warnings.push(`Poucos registos nesta liga/mercado (${lmSamples}/30).`);
  } else {
    leagueMarketHistory = 4;
    warnings.push(`Sem histórico consolidado nesta liga/mercado (${lmSamples} jogos).`);
  }

  const components: EventQualityComponents = {
    dataFreshness: clamp(dataFreshness, 0, 15),
    historicalSample: clamp(historicalSample, 0, 20),
    modelMarketDivergence: clamp(modelMarketDivergence, 0, 15),
    modelUncertainty: clamp(modelUncertainty, 0, 15),
    absenceInfo: clamp(absenceInfo, 0, 10),
    oddsStability: clamp(oddsStability, 0, 10),
    leagueMarketHistory: clamp(leagueMarketHistory, 0, 15),
  };

  const score = round(
    components.dataFreshness
      + components.historicalSample
      + components.modelMarketDivergence
      + components.modelUncertainty
      + components.absenceInfo
      + components.oddsStability
      + components.leagueMarketHistory,
    1,
  );

  const abstain = blockers.length > 0 || score < minScoreToBet;
  let tier: EventQualityTier;
  if (blockers.length > 0) tier = "BLOQUEADO";
  else if (score >= 70) tier = "A";
  else if (score >= minScoreToBet) tier = "B";
  else tier = "C";

  const recommendation = abstain
    ? `NÃO APOSTAR — ${blockers[0] ?? `índice de qualidade insuficiente (${score}/100 < ${minScoreToBet}).`}`
    : tier === "A"
      ? `Qualidade alta (${score}/100): elegível para operação normal.`
      : `Qualidade aceitável (${score}/100): operar com cautela/stake reduzida.`;

  return {
    score,
    tier,
    abstain,
    blockers,
    warnings,
    components,
    recommendation,
  };
}
