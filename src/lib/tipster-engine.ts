/**
 * Tipster Engine — regras de disciplina profissional para maximizar ROI a longo prazo.
 *
 * Princípios:
 * 1. Menos apostas, mais qualidade
 * 2. Edge real > taxa de acerto isolada
 * 3. Gestão de banca rígida (¼-Kelly com tetos)
 * 4. Só apostar onde o modelo já provou edge histórico
 * 5. Níveis de confiança claros (A+ / A / B / C)
 */

export type ConfidenceGrade = "A+" | "A" | "B" | "C";

export type TipsterConfig = {
  /** Probabilidade mínima do modelo (0–1) */
  minProbability: number;
  /** Edge mínimo (modelo − mercado justo) */
  minEdge: number;
  /** Expected Value mínimo (prob * odds − 1) */
  minExpectedValue: number;
  /** Odd mínima aceite */
  minOdds: number;
  /** Odd máxima aceite (evita caudas longas) */
  maxOdds: number;
  /** Consenso mínimo de agentes decisivos (0–1) */
  minConsensus: number;
  /** Amostra histórica mínima por liga/mercado para considerar elegível */
  minHistoricalSample: number;
  /** ROI histórico mínimo da liga/mercado (ex: 0 = só positivos) */
  minHistoricalRoi: number;
  /** Fração máxima da banca por aposta (ex: 0.015 = 1.5%) */
  maxStakePct: number;
  /** Fração Kelly usada (0.25 = quarter Kelly) */
  kellyFraction: number;
  /** Exposição máxima diária (% da banca) */
  maxDailyExposurePct: number;
};

/** Configuração recomendada para modo tipster profissional */
export const TIPSTER_STRICT: TipsterConfig = {
  minProbability: 0.58,
  minEdge: 0.06,
  minExpectedValue: 0.05,
  minOdds: 1.55,
  maxOdds: 2.40,
  minConsensus: 0.80,
  minHistoricalSample: 30,
  minHistoricalRoi: 0,
  maxStakePct: 0.015,
  kellyFraction: 0.25,
  maxDailyExposurePct: 0.06,
};

/** Configuração mais permissiva (modo exploração / paper) */
export const TIPSTER_STANDARD: TipsterConfig = {
  minProbability: 0.52,
  minEdge: 0.04,
  minExpectedValue: 0.03,
  minOdds: 1.45,
  maxOdds: 3.00,
  minConsensus: 0.75,
  minHistoricalSample: 20,
  minHistoricalRoi: -0.05,
  maxStakePct: 0.02,
  kellyFraction: 0.25,
  maxDailyExposurePct: 0.08,
};

export type GradedCandidate = {
  grade: ConfidenceGrade;
  stakePct: number;
  action: "apostar" | "stake_reduzido" | "observar" | "ignorar";
  reasons: string[];
  cautions: string[];
};

/**
 * Classifica uma oportunidade segundo critérios de tipster profissional.
 */
export function gradeOpportunity(input: {
  probability: number;
  odds: number;
  edge: number;
  expectedValue: number;
  consensusPct?: number | null;
  historicalMatches?: number;
  leagueRoi?: number | null;
  leagueSample?: number | null;
  reliabilityGrade?: "Baixa" | "Moderada" | "Elevada" | null;
  modelBasis?: "historical-strength" | "recent-form";
  config?: TipsterConfig;
}): GradedCandidate {
  const cfg = input.config ?? TIPSTER_STRICT;
  const reasons: string[] = [];
  const cautions: string[] = [];

  const prob = input.probability;
  const odds = input.odds;
  const edge = input.edge;
  const ev = input.expectedValue;
  const consensus = input.consensusPct ?? null;
  const hist = input.historicalMatches ?? 0;
  const leagueRoi = input.leagueRoi ?? null;
  const leagueSample = input.leagueSample ?? null;
  const reliability = input.reliabilityGrade ?? null;

  // Hard rejects
  if (!Number.isFinite(prob) || !Number.isFinite(odds) || odds <= 1) {
    return { grade: "C", stakePct: 0, action: "ignorar", reasons: [], cautions: ["Dados inválidos"] };
  }
  if (odds < cfg.minOdds || odds > cfg.maxOdds) {
    cautions.push(`Odd fora da zona preferida (${cfg.minOdds}–${cfg.maxOdds})`);
  }
  if (edge < cfg.minEdge) {
    cautions.push(`Edge insuficiente (< ${(cfg.minEdge * 100).toFixed(0)}%)`);
  }
  if (ev < cfg.minExpectedValue) {
    cautions.push(`EV insuficiente (< ${(cfg.minExpectedValue * 100).toFixed(0)}%)`);
  }
  if (prob < cfg.minProbability) {
    cautions.push(`Probabilidade do modelo abaixo do mínimo`);
  }
  if (consensus !== null && consensus < cfg.minConsensus) {
    cautions.push(`Consenso de agentes abaixo de ${(cfg.minConsensus * 100).toFixed(0)}%`);
  }
  if (leagueSample !== null && leagueSample < cfg.minHistoricalSample) {
    cautions.push(`Amostra histórica da liga insuficiente`);
  }
  if (leagueRoi !== null && leagueRoi < cfg.minHistoricalRoi) {
    cautions.push(`ROI histórico da liga/mercado não positivo`);
  }

  // Positive signals
  if (edge >= 0.08) reasons.push(`Edge elevado (+${(edge * 100).toFixed(1)}%)`);
  else if (edge >= cfg.minEdge) reasons.push(`Edge positivo (+${(edge * 100).toFixed(1)}%)`);

  if (ev >= 0.07) reasons.push(`Valor esperado forte (+${(ev * 100).toFixed(1)}%)`);
  else if (ev >= cfg.minExpectedValue) reasons.push(`EV positivo (+${(ev * 100).toFixed(1)}%)`);

  if (consensus !== null && consensus >= 0.85) reasons.push(`Consenso muito alto (${(consensus * 100).toFixed(0)}%)`);
  else if (consensus !== null && consensus >= cfg.minConsensus) reasons.push(`Consenso sólido (${(consensus * 100).toFixed(0)}%)`);

  if (reliability === "Elevada") reasons.push("Fiabilidade do modelo elevada");
  if (input.modelBasis === "historical-strength" && hist >= 25) reasons.push(`Base histórica sólida (${hist} jogos)`);
  if (leagueRoi !== null && leagueRoi > 0.05 && (leagueSample ?? 0) >= cfg.minHistoricalSample) {
    reasons.push(`Liga com ROI histórico positivo (${(leagueRoi * 100).toFixed(1)}%)`);
  }
  if (odds >= cfg.minOdds && odds <= cfg.maxOdds) reasons.push("Odd na zona de melhor risco/recompensa");

  // Grade logic
  const hardFail =
    edge < cfg.minEdge ||
    ev < cfg.minExpectedValue ||
    odds < cfg.minOdds ||
    odds > cfg.maxOdds ||
    prob < cfg.minProbability ||
    (consensus !== null && consensus < cfg.minConsensus) ||
    (leagueRoi !== null && leagueRoi < cfg.minHistoricalRoi && (leagueSample ?? 0) >= cfg.minHistoricalSample);

  if (hardFail) {
    return {
      grade: "C",
      stakePct: 0,
      action: "ignorar",
      reasons,
      cautions: cautions.length ? cautions : ["Não cumpre os filtros mínimos do modo tipster"],
    };
  }

  const isAPlus =
    edge >= 0.08 &&
    ev >= 0.07 &&
    (consensus === null || consensus >= 0.85) &&
    (reliability === "Elevada" || hist >= 30) &&
    (leagueRoi === null || leagueRoi >= 0) &&
    odds >= 1.55 &&
    odds <= 2.25;

  const isA =
    edge >= cfg.minEdge &&
    ev >= cfg.minExpectedValue &&
    (consensus === null || consensus >= cfg.minConsensus) &&
    cautions.length <= 1;

  if (isAPlus) {
    const stake = computeStakePct(prob, odds, cfg, 1.0);
    return {
      grade: "A+",
      stakePct: stake,
      action: "apostar",
      reasons: ["Setup de alta confiança", ...reasons],
      cautions,
    };
  }

  if (isA) {
    const stake = computeStakePct(prob, odds, cfg, 0.7);
    return {
      grade: "A",
      stakePct: stake,
      action: "apostar",
      reasons,
      cautions,
    };
  }

  // B — passa filtros mínimos mas com ressalvas
  const stake = computeStakePct(prob, odds, cfg, 0.4);
  return {
    grade: "B",
    stakePct: stake,
    action: stake > 0 ? "stake_reduzido" : "observar",
    reasons,
    cautions: cautions.length ? cautions : ["Setup aceitável mas não prioritário"],
  };
}

/** Quarter-Kelly com teto de segurança */
export function computeStakePct(
  probability: number,
  odds: number,
  config: TipsterConfig = TIPSTER_STRICT,
  multiplier = 1
): number {
  if (!Number.isFinite(probability) || !Number.isFinite(odds) || odds <= 1) return 0;
  const b = odds - 1;
  const fullKelly = (probability * b - (1 - probability)) / b;
  if (!Number.isFinite(fullKelly) || fullKelly <= 0) return 0;
  const fractional = fullKelly * config.kellyFraction * multiplier;
  return Math.min(config.maxStakePct, Math.max(0, fractional));
}

export type BankrollState = {
  bankroll: number;
  dailyStaked: number;
  openExposure: number;
};

export type StakeDecision = {
  allowed: boolean;
  stakeAmount: number;
  stakePct: number;
  reason: string;
};

/**
 * Decide o stake final respeitando tetos diários e de exposição.
 */
export function decideStake(
  graded: GradedCandidate,
  state: BankrollState,
  config: TipsterConfig = TIPSTER_STRICT
): StakeDecision {
  if (graded.action === "ignorar" || graded.grade === "C" || graded.stakePct <= 0) {
    return { allowed: false, stakeAmount: 0, stakePct: 0, reason: "Oportunidade rejeitada pelo filtro tipster" };
  }
  if (!Number.isFinite(state.bankroll) || state.bankroll <= 0) {
    return { allowed: false, stakeAmount: 0, stakePct: 0, reason: "Banca inválida" };
  }

  const desiredPct = graded.stakePct;
  const desiredAmount = state.bankroll * desiredPct;

  const remainingDaily = Math.max(0, state.bankroll * config.maxDailyExposurePct - state.dailyStaked);
  const remainingExposure = Math.max(0, state.bankroll * config.maxDailyExposurePct - state.openExposure);

  const capped = Math.min(desiredAmount, remainingDaily, remainingExposure);

  if (capped < state.bankroll * 0.002) {
    return {
      allowed: false,
      stakeAmount: 0,
      stakePct: 0,
      reason: "Exposição diária ou aberta esgotada — proteger banca",
    };
  }

  return {
    allowed: true,
    stakeAmount: Math.round(capped * 100) / 100,
    stakePct: capped / state.bankroll,
    reason:
      graded.grade === "A+"
        ? "Stake normal (confiança máxima)"
        : graded.grade === "A"
          ? "Stake normal"
          : "Stake reduzido (confiança moderada)",
  };
}

/** Estrutura para tracking de Closing Line Value */
export type ClvRecord = {
  betId: string;
  matchId: string;
  market: string;
  selection: string;
  capturedOdds: number;
  closingOdds: number | null;
  /** CLV = capturedOdds / closingOdds − 1  (positivo = batemos a closing) */
  clv: number | null;
  capturedAt: string;
  closedAt?: string;
};

export function computeClv(capturedOdds: number, closingOdds: number | null | undefined): number | null {
  if (!Number.isFinite(capturedOdds) || capturedOdds <= 1) return null;
  if (closingOdds === null || closingOdds === undefined || !Number.isFinite(closingOdds) || closingOdds <= 1) {
    return null;
  }
  return capturedOdds / closingOdds - 1;
}

export type ClvSummary = {
  observations: number;
  averageClv: number | null;
  positiveClvRate: number | null;
  totalClvUnits: number;
};

export function summarizeClv(records: ClvRecord[]): ClvSummary {
  const withClv = records.filter((r) => r.clv !== null && Number.isFinite(r.clv));
  if (!withClv.length) {
    return { observations: 0, averageClv: null, positiveClvRate: null, totalClvUnits: 0 };
  }
  const total = withClv.reduce((s, r) => s + (r.clv as number), 0);
  const positive = withClv.filter((r) => (r.clv as number) > 0).length;
  return {
    observations: withClv.length,
    averageClv: total / withClv.length,
    positiveClvRate: positive / withClv.length,
    totalClvUnits: total,
  };
}

/** Labels amigáveis para UI */
export function gradeLabel(grade: ConfidenceGrade): string {
  switch (grade) {
    case "A+":
      return "A+ · Confiança máxima";
    case "A":
      return "A · Apostar";
    case "B":
      return "B · Stake reduzido / observar";
    case "C":
      return "C · Ignorar";
  }
}

export function gradeColorClass(grade: ConfidenceGrade): string {
  switch (grade) {
    case "A+":
      return "grade-aplus";
    case "A":
      return "grade-a";
    case "B":
      return "grade-b";
    case "C":
      return "grade-c";
  }
}
