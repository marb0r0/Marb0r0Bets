/**
 * Ranking de oportunidades já filtradas pelos quality gates.
 * Não cria edge: só ordena picks elegíveis por qualidade operacional
 * (EV, grau, amostra e banda de odd preferida por tipsters).
 */

export type OpportunityGrade = "A+" | "A" | "B" | "C";

export type OpportunityInput = {
  expectedValue: number;
  edge: number;
  odds: number;
  historicalMatches: number;
  grade: OpportunityGrade;
};

const GRADE_WEIGHT: Record<OpportunityGrade, number> = {
  "A+": 1,
  A: 0.88,
  B: 0.68,
  C: 0.4,
};

/** Prefer 1.50–2.80. Longshots and near-even prices are usable but rank lower. */
export function oddsBandFactor(odds: number): number {
  if (!Number.isFinite(odds) || odds <= 1) return 0;
  if (odds >= 1.5 && odds <= 2.8) return 1;
  if (odds > 2.8 && odds <= 4) return 0.78;
  if (odds > 1.4 && odds < 1.5) return 0.82;
  return 0.55;
}

export function sampleDepthFactor(historicalMatches: number): number {
  if (!Number.isFinite(historicalMatches) || historicalMatches <= 0) return 0.4;
  return Math.min(1, 0.55 + historicalMatches / 180);
}

export function opportunityQualityScore(input: OpportunityInput): number {
  const ev = Number.isFinite(input.expectedValue) ? Math.max(0, input.expectedValue) : 0;
  const edge = Number.isFinite(input.edge) ? Math.max(0, input.edge) : 0;
  const grade = GRADE_WEIGHT[input.grade] ?? 0.4;
  const score = (ev * 0.72 + edge * 0.28) * grade * oddsBandFactor(input.odds) * sampleDepthFactor(input.historicalMatches);
  return Number(score.toFixed(6));
}

export function compareOpportunities(a: OpportunityInput, b: OpportunityInput): number {
  const delta = opportunityQualityScore(b) - opportunityQualityScore(a);
  if (delta !== 0) return delta;
  return b.expectedValue - a.expectedValue || b.edge - a.edge;
}
