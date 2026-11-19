/**
 * Qualidade de prognósticos dos agentes — v2
 *
 * 1) Consenso ponderado por fiabilidade × confiança × diversidade de famílias
 * 2) Penalização de herding (muitos votos da mesma família)
 * 3) Entropy / dispersão: exige margem clara sobre o 2.º lugar
 * 4) Blend adaptativo modelo ↔ mercado
 * 5) Shrinkage em amostras pequenas
 * 6) Portão de qualidade com calibração e alinhamento de mercado
 */

export type OutcomeSide = "home" | "draw" | "away";

export type ProbabilityTriple = {
  home: number;
  draw: number;
  away: number;
};

export type AgentVote = {
  agentId: string;
  family?: string;
  side: OutcomeSide;
  confidence?: number;
  reliability?: number;
};

export type ConsensusResult = {
  consensusPct: number;
  side: OutcomeSide | null;
  weightedVotes: number;
  rawVotes: number;
  distribution: Record<OutcomeSide, number>;
  strong: boolean;
  fractured: boolean;
  diversityScore: number;
  entropy: number;
  familySpread: number;
  note: string;
};

export type BlendResult = {
  blended: ProbabilityTriple;
  modelWeight: number;
  marketWeight: number;
  tvd: number | null;
  note: string;
};

const SIDE_KEYS: OutcomeSide[] = ["home", "draw", "away"];

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

export function isValidTriple(p: ProbabilityTriple | null | undefined): p is ProbabilityTriple {
  if (!p) return false;
  const vals = [p.home, p.draw, p.away];
  if (vals.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return false;
  return Math.abs(vals.reduce((a, b) => a + b, 0) - 1) <= 0.02;
}

export function normalizeTriple(p: ProbabilityTriple): ProbabilityTriple {
  const s = p.home + p.draw + p.away;
  if (!Number.isFinite(s) || s <= 0) return { home: 1 / 3, draw: 1 / 3, away: 1 / 3 };
  return { home: p.home / s, draw: p.draw / s, away: p.away / s };
}

export function totalVariation(a: ProbabilityTriple, b: ProbabilityTriple): number {
  return (
    0.5 *
    (Math.abs(a.home - b.home) + Math.abs(a.draw - b.draw) + Math.abs(a.away - b.away))
  );
}

/** Shannon entropy normalizada 0–1 sobre distribuição de lados. */
export function normalizedEntropy(dist: Record<OutcomeSide, number>): number {
  let h = 0;
  for (const k of SIDE_KEYS) {
    const p = dist[k];
    if (p > 1e-12) h -= p * Math.log(p);
  }
  return clamp01(h / Math.log(3));
}

/**
 * Diversidade de famílias: 1 = todas as famílias distintas e equilibradas;
 * 0 = tudo da mesma família (herding).
 */
export function familyDiversityScore(votes: AgentVote[]): number {
  if (votes.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const v of votes) {
    const f = (v.family || "unknown").toLowerCase();
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const n = votes.length;
  const unique = counts.size;
  // Simpson inverse-ish: 1 - sum (share^2)
  let herfindahl = 0;
  for (const c of counts.values()) herfindahl += (c / n) ** 2;
  const balance = 1 - herfindahl; // 0 mono, ~0.66–0.75 bem espalhado em 3–4 famílias
  const uniqueFactor = clamp01(unique / Math.min(6, Math.max(3, n)));
  return clamp01(0.55 * balance + 0.45 * uniqueFactor);
}

/**
 * Consenso ponderado v2.
 * - Peso = reliability × (0.35 + 0.65×confidence) × diversityBoost da família
 * - Famílias sobre-representadas perdem peso (anti-herding)
 * - strong exige margem ≥12pp vs 2º, entropy baixa, diversidade mínima
 */
export function computeWeightedConsensus(
  votes: AgentVote[],
  {
    strongThreshold = 0.72,
    minVotes = 3,
    minDiversityForStrong = 0.28,
  }: { strongThreshold?: number; minVotes?: number; minDiversityForStrong?: number } = {}
): ConsensusResult {
  const distribution: Record<OutcomeSide, number> = { home: 0, draw: 0, away: 0 };
  let weightedVotes = 0;

  const familyCounts = new Map<string, number>();
  for (const v of votes) {
    const f = (v.family || "unknown").toLowerCase();
    familyCounts.set(f, (familyCounts.get(f) ?? 0) + 1);
  }
  const n = Math.max(1, votes.length);

  for (const v of votes) {
    const rel = clamp01(v.reliability ?? 0.5);
    const conf = clamp01(v.confidence ?? 0.7);
    const f = (v.family || "unknown").toLowerCase();
    const share = (familyCounts.get(f) ?? 1) / n;
    // Se >40% dos votos vêm da mesma família, reduzir peso desses votos
    const antiHerd = share > 0.4 ? 0.55 + 0.45 * (0.4 / share) : 1;
    const w = rel * (0.35 + 0.65 * conf) * antiHerd;
    if (w <= 0) continue;
    distribution[v.side] += w;
    weightedVotes += w;
  }

  const diversityScore = familyDiversityScore(votes);
  const familySpread = familyCounts.size / Math.max(1, n);

  if (weightedVotes <= 0 || votes.length < minVotes) {
    return {
      consensusPct: 0,
      side: null,
      weightedVotes,
      rawVotes: votes.length,
      distribution,
      strong: false,
      fractured: true,
      diversityScore,
      entropy: 1,
      familySpread,
      note:
        votes.length < minVotes
          ? `Poucos votos (${votes.length} < ${minVotes}) — consenso frágil.`
          : "Sem peso útil nos votos.",
    };
  }

  for (const k of SIDE_KEYS) distribution[k] /= weightedVotes;

  let best: OutcomeSide = "home";
  for (const k of SIDE_KEYS) {
    if (distribution[k] > distribution[best]) best = k;
  }
  const consensusPct = distribution[best];
  const second = SIDE_KEYS.filter((k) => k !== best).reduce(
    (m, k) => Math.max(m, distribution[k]),
    0
  );
  const margin = consensusPct - second;
  const entropy = normalizedEntropy(distribution);
  const fractured = margin < 0.12 || entropy > 0.92;
  const strong =
    consensusPct >= strongThreshold &&
    !fractured &&
    diversityScore >= minDiversityForStrong &&
    margin >= 0.12;

  return {
    consensusPct,
    side: best,
    weightedVotes,
    rawVotes: votes.length,
    distribution,
    strong,
    fractured,
    diversityScore,
    entropy,
    familySpread,
    note: strong
      ? `Consenso forte em ${best} (${(consensusPct * 100).toFixed(0)}% · div ${(diversityScore * 100).toFixed(0)}% · margem ${(margin * 100).toFixed(0)}pp).`
      : fractured
        ? `Consenso fragmentado — lidera ${best} ${(consensusPct * 100).toFixed(0)}% (entropia ${(entropy * 100).toFixed(0)}%).`
        : diversityScore < minDiversityForStrong
          ? `Consenso moderado em ${best} mas famílias concentradas (div ${(diversityScore * 100).toFixed(0)}%).`
          : `Consenso moderado em ${best} (${(consensusPct * 100).toFixed(0)}%).`,
  };
}

/**
 * Converte votos do agent-engine (vote 1/X/2) para AgentVote com reliability por família.
 */
export function engineVotesToAgentVotes(
  votes: Array<{
    id?: string;
    agent?: string;
    family?: string;
    vote: "1" | "X" | "2" | "neutro";
    confidence?: number;
  }>,
  familyReliability?: Record<string, number>
): AgentVote[] {
  const out: AgentVote[] = [];
  for (const v of votes) {
    if (v.vote === "neutro") continue;
    const side: OutcomeSide = v.vote === "1" ? "home" : v.vote === "X" ? "draw" : "away";
    const fam = (v.family || "geral").toLowerCase();
    out.push({
      agentId: v.id || v.agent || fam,
      family: fam,
      side,
      confidence: v.confidence,
      reliability: familyReliability?.[fam] ?? defaultFamilyReliability(fam),
    });
  }
  return out;
}

function defaultFamilyReliability(family: string): number {
  // Priors: mercado e forma costumam ser mais estáveis que narrativa tática sem dados
  const f = family.toLowerCase();
  if (f.includes("mercado") || f.includes("market") || f.includes("line")) return 0.62;
  if (f.includes("forma") || f.includes("form")) return 0.58;
  if (f.includes("gol") || f.includes("xg") || f.includes("poisson")) return 0.56;
  if (f.includes("hist") || f.includes("força") || f.includes("strength")) return 0.55;
  if (f.includes("tát") || f.includes("tactic") || f.includes("linha")) return 0.48;
  if (f.includes("les") || f.includes("injury")) return 0.5;
  return 0.5;
}

/** Recompute consensusPct 0–1 from engine votes using v2 quality. */
export function refineEngineConsensusPct(
  votes: Array<{
    id?: string;
    agent?: string;
    family?: string;
    vote: "1" | "X" | "2" | "neutro";
    confidence?: number;
  }>,
  familyReliability?: Record<string, number>
): ConsensusResult {
  return computeWeightedConsensus(engineVotesToAgentVotes(votes, familyReliability));
}

export function adaptiveModelMarketBlend(
  model: ProbabilityTriple,
  market: ProbabilityTriple | null,
  {
    historicalMatches = 0,
    maxModelWeight = 0.7,
  }: { historicalMatches?: number; maxModelWeight?: number } = {}
): BlendResult {
  const m = normalizeTriple(model);
  if (!market || !isValidTriple(market)) {
    return {
      blended: m,
      modelWeight: 1,
      marketWeight: 0,
      tvd: null,
      note: "Sem mercado justo — usa só o modelo.",
    };
  }
  const mk = normalizeTriple(market);
  const tvd = totalVariation(m, mk);

  let modelW =
    historicalMatches >= 40
      ? 0.62
      : historicalMatches >= 20
        ? 0.52
        : historicalMatches >= 8
          ? 0.42
          : 0.32;

  if (tvd >= 0.2) modelW *= 0.55;
  else if (tvd >= 0.12) modelW *= 0.75;
  else if (tvd <= 0.05) modelW = Math.min(maxModelWeight, modelW + 0.08);

  modelW = Math.min(maxModelWeight, Math.max(0.2, modelW));
  const marketW = 1 - modelW;

  const blended = normalizeTriple({
    home: modelW * m.home + marketW * mk.home,
    draw: modelW * m.draw + marketW * mk.draw,
    away: modelW * m.away + marketW * mk.away,
  });

  return {
    blended,
    modelWeight: modelW,
    marketWeight: marketW,
    tvd,
    note: `Blend modelo ${(modelW * 100).toFixed(0)}% / mercado ${(marketW * 100).toFixed(0)}% (TVD ${((tvd ?? 0) * 100).toFixed(1)}%).`,
  };
}

export function shrinkProbability(
  modelProb: number,
  marketProb: number | null,
  historicalMatches: number,
  { fullSample = 35 }: { fullSample?: number } = {}
): number {
  const p = clamp01(modelProb);
  if (marketProb === null || !Number.isFinite(marketProb)) return p;
  const m = clamp01(marketProb);
  const w = clamp01(historicalMatches / fullSample);
  return w * p + (1 - w) * (0.55 * p + 0.45 * m);
}

export type QualityGateInput = {
  probability: number;
  marketFairProb: number | null;
  edge: number;
  expectedValue: number;
  consensusPct: number | null;
  historicalMatches: number;
  supervisorDecision?: "abster" | "observar" | "acompanhar" | null;
  /** 0–1 diversity from consensus v2 */
  diversityScore?: number | null;
  /** true if consensus marked strong */
  consensusStrong?: boolean | null;
};

export type QualityGateResult = {
  pass: boolean;
  adjustedProbability: number;
  reasons: string[];
  cautions: string[];
};

export function applyQualityGate(input: QualityGateInput): QualityGateResult {
  const reasons: string[] = [];
  const cautions: string[] = [];

  if (input.supervisorDecision === "abster") {
    return {
      pass: false,
      adjustedProbability: input.probability,
      reasons: [],
      cautions: ["Supervisor recomenda abstenção — não emitir tip."],
    };
  }

  const adjusted = shrinkProbability(
    input.probability,
    input.marketFairProb,
    input.historicalMatches
  );

  if (adjusted < input.probability - 0.02) {
    cautions.push(
      `Probabilidade ajustada ${(input.probability * 100).toFixed(1)}% → ${(adjusted * 100).toFixed(1)}% (shrinkage).`
    );
  }

  let edge = input.edge;
  if (input.marketFairProb !== null) {
    edge = adjusted - input.marketFairProb;
  }

  // Edge mínimo sobe se consenso fraco ou diversidade baixa
  let minEdge = 0.04;
  if (input.consensusPct !== null && input.consensusPct < 0.6) minEdge = 0.055;
  if (input.diversityScore !== null && input.diversityScore !== undefined && input.diversityScore < 0.25) {
    minEdge = Math.max(minEdge, 0.05);
  }

  if (edge < minEdge) {
    return {
      pass: false,
      adjustedProbability: adjusted,
      reasons,
      cautions: [...cautions, `Edge residual < ${(minEdge * 100).toFixed(0)}% após ajuste — sem valor.`],
    };
  }

  if (input.consensusPct !== null && input.consensusPct < 0.55) {
    cautions.push("Consenso de agentes abaixo de 55% — elevar cautela.");
  }
  if (input.diversityScore !== null && input.diversityScore !== undefined && input.diversityScore < 0.25) {
    cautions.push("Baixa diversidade de famílias de agentes — possível herding.");
  }
  if (input.historicalMatches < 12) {
    cautions.push("Histórico local < 12 jogos — amostra frágil.");
  }
  if (input.supervisorDecision === "observar") {
    cautions.push("Supervisor em modo observar — stake reduzido ou só registo.");
  }

  reasons.push(`Edge ${(edge * 100).toFixed(1)}% com probabilidade calibrada.`);
  if (input.consensusPct !== null && input.consensusPct >= 0.72) {
    reasons.push(`Consenso agentes ${(input.consensusPct * 100).toFixed(0)}%.`);
  }
  if (input.consensusStrong) {
    reasons.push("Consenso classificado como forte (margem + diversidade)."
    );
  }

  return {
    pass: true,
    adjustedProbability: adjusted,
    reasons,
    cautions,
  };
}

export function buildConsensusMap(
  votesByMatch: Record<string, AgentVote[]>,
  options?: { strongThreshold?: number; minVotes?: number }
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const [matchId, votes] of Object.entries(votesByMatch)) {
    const c = computeWeightedConsensus(votes, options);
    if (c.side && c.consensusPct > 0) map[matchId] = c.consensusPct;
  }
  return map;
}

/** Mapa matchId → ConsensusResult completo (para UI / gate). */
export function buildConsensusDetails(
  votesByMatch: Record<string, AgentVote[]>,
  options?: { strongThreshold?: number; minVotes?: number }
): Record<string, ConsensusResult> {
  const map: Record<string, ConsensusResult> = {};
  for (const [matchId, votes] of Object.entries(votesByMatch)) {
    map[matchId] = computeWeightedConsensus(votes, options);
  }
  return map;
}

export function reliabilityFromScore(input: {
  observations: number;
  accuracy?: number | null;
  brier?: number | null;
}): number {
  if (!input.observations || input.observations < 5) return 0.4;
  let score = 0.5;
  if (typeof input.accuracy === "number" && Number.isFinite(input.accuracy)) {
    score = 0.25 + clamp01((input.accuracy - 0.33) / 0.35) * 0.55;
  }
  if (typeof input.brier === "number" && Number.isFinite(input.brier)) {
    const brierScore = clamp01((0.28 - input.brier) / 0.15);
    score = 0.5 * score + 0.5 * (0.3 + 0.5 * brierScore);
  }
  const nFactor = clamp01(input.observations / 40);
  return clamp01(0.35 * (1 - nFactor) + score * nFactor);
}
