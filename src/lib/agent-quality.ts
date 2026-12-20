/**
 * Qualidade de prognósticos dos agentes (+ refineEngineConsensusPct para scanner).
 *
 * Melhorias 2026-11:
 * - reliabilityFromScore mais conservador em amostras pequenas
 * - buildFamilyReliabilityMap para pesos dinâmicos por família
 * - quality gate com thresholds históricos mais claros
 *
 * Melhorias 2026-12:
 * - applyQualityGate alinhado a docs/FORECAST_QUALITY_GATES.md
 *   (≥30 jogos, edge residual ≥4%, EV ≥2%)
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

/** Limiares alinhados a docs/FORECAST_QUALITY_GATES.md */
export const QUALITY_GATE_THRESHOLDS = {
  /** Amostra mínima de jogos históricos da liga para tip "apostar". */
  minHistoricalMatches: 30,
  /** Edge residual mínimo após shrinkage (prob calibrada − mercado justo). */
  minEdge: 0.04,
  /** EV mínimo na probabilidade operacional. */
  minExpectedValue: 0.02,
  /** Consenso abaixo deste valor gera cautela (não bloqueia sozinho). */
  cautionConsensusPct: 0.55,
  /** Consenso forte. */
  strongConsensusPct: 0.72,
} as const;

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

export function computeWeightedConsensus(
  votes: AgentVote[],
  {
    strongThreshold = 0.72,
    minVotes = 3,
  }: { strongThreshold?: number; minVotes?: number } = {}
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
    // Penaliza concentração excessiva na mesma família (anti-herding)
    const antiHerd = share > 0.4 ? 0.55 + 0.45 * (0.4 / share) : 1;
    const w = rel * (0.35 + 0.65 * conf) * antiHerd;
    if (w <= 0) continue;
    distribution[v.side] += w;
    weightedVotes += w;
  }

  if (weightedVotes <= 0 || votes.length < minVotes) {
    return {
      consensusPct: 0,
      side: null,
      weightedVotes,
      rawVotes: votes.length,
      distribution,
      strong: false,
      fractured: true,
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
  const fractured = consensusPct - second < 0.12;
  const strong = consensusPct >= strongThreshold && !fractured;

  return {
    consensusPct,
    side: best,
    weightedVotes,
    rawVotes: votes.length,
    distribution,
    strong,
    fractured,
    note: strong
      ? `Consenso forte em ${best} (${(consensusPct * 100).toFixed(0)}% ponderado).`
      : fractured
        ? `Consenso fragmentado — lidera ${best} com ${(consensusPct * 100).toFixed(0)}%.`
        : `Consenso moderado em ${best} (${(consensusPct * 100).toFixed(0)}%).`,
  };
}

function defaultFamilyReliability(family: string): number {
  const f = family.toLowerCase();
  if (f.includes("mercado") || f.includes("market") || f.includes("line")) return 0.62;
  if (f.includes("forma") || f.includes("form")) return 0.58;
  if (f.includes("gol") || f.includes("xg") || f.includes("poisson")) return 0.56;
  if (f.includes("hist") || f.includes("força") || f.includes("strength")) return 0.55;
  return 0.5;
}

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
    historicalMatches >= 40 ? 0.62 : historicalMatches >= 20 ? 0.52 : historicalMatches >= 8 ? 0.42 : 0.32;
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
  /** Optional decimal odds so EV is verified on the shrunk probability (not raw model prob). */
  odds?: number | null;
  /** Optional threshold overrides for non-strict/standard scan profiles; defaults match QUALITY_GATE_THRESHOLDS. */
  thresholds?: {
    minHistoricalMatches?: number;
    minEdge?: number;
    minExpectedValue?: number;
  };
};

export type QualityGateResult = {
  pass: boolean;
  adjustedProbability: number;
  residualEdge?: number;
  residualExpectedValue?: number;
  reasons: string[];
  cautions: string[];
};

export function applyQualityGate(input: QualityGateInput): QualityGateResult {
  const reasons: string[] = [];
  const cautions: string[] = [];
  const T = QUALITY_GATE_THRESHOLDS;
  const minHistoricalMatches =
    typeof input.thresholds?.minHistoricalMatches === "number" &&
    Number.isFinite(input.thresholds.minHistoricalMatches)
      ? input.thresholds.minHistoricalMatches
      : T.minHistoricalMatches;
  const minEdge =
    typeof input.thresholds?.minEdge === "number" &&
    Number.isFinite(input.thresholds.minEdge)
      ? input.thresholds.minEdge
      : T.minEdge;
  const minExpectedValue =
    typeof input.thresholds?.minExpectedValue === "number" &&
    Number.isFinite(input.thresholds.minExpectedValue)
      ? input.thresholds.minExpectedValue
      : T.minExpectedValue;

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
  if (input.marketFairProb !== null) edge = adjusted - input.marketFairProb;

  const hasValidOdds = typeof input.odds === "number" && Number.isFinite(input.odds) && input.odds > 1;
  const effectiveEv = hasValidOdds ? adjusted * (input.odds as number) - 1 : input.expectedValue;

  // P0: amostra histórica insuficiente → não passa (docs: ≥30 jogos da liga por defeito)
  if (input.historicalMatches < minHistoricalMatches) {
    return {
      pass: false,
      adjustedProbability: adjusted,
      residualEdge: edge,
      residualExpectedValue: effectiveEv,
      reasons,
      cautions: [
        ...cautions,
        `Histórico local ${input.historicalMatches} < ${minHistoricalMatches} jogos — amostra insuficiente para tip "apostar".`,
      ],
    };
  }

  // Edge residual após shrinkage
  if (edge < minEdge) {
    return {
      pass: false,
      adjustedProbability: adjusted,
      residualEdge: edge,
      residualExpectedValue: effectiveEv,
      reasons,
      cautions: [
        ...cautions,
        `Edge residual < ${(minEdge * 100).toFixed(1)}% após ajuste — sem valor suficiente.`,
      ],
    };
  }

  // EV mínimo operacional na probabilidade ajustada (nunca apenas na crua)
  if (!Number.isFinite(effectiveEv) || effectiveEv < minExpectedValue) {
    return {
      pass: false,
      adjustedProbability: adjusted,
      residualEdge: edge,
      residualExpectedValue: effectiveEv,
      reasons,
      cautions: [
        ...cautions,
        `EV ${Number.isFinite(effectiveEv) ? (effectiveEv * 100).toFixed(1) : "n/d"}% < ${(minExpectedValue * 100).toFixed(1)}% após shrinkage — sem valor esperado suficiente.`,
      ],
    };
  }

  if (input.consensusPct !== null && input.consensusPct < T.cautionConsensusPct) {
    cautions.push(
      `Consenso de agentes abaixo de ${(T.cautionConsensusPct * 100).toFixed(0)}% — elevar cautela.`
    );
  }

  if (input.supervisorDecision === "observar") {
    cautions.push("Supervisor em modo observar — stake reduzido ou só registo.");
  }

  reasons.push(`Edge ${(edge * 100).toFixed(1)}% com probabilidade calibrada.`);
  reasons.push(`EV ${(effectiveEv * 100).toFixed(1)}%.`);
  if (input.consensusPct !== null && input.consensusPct >= T.strongConsensusPct) {
    reasons.push(`Consenso agentes ${(input.consensusPct * 100).toFixed(0)}%.`);
  }
  reasons.push(`Amostra histórica sólida (${input.historicalMatches} jogos).`);

  return {
    pass: true,
    adjustedProbability: adjusted,
    residualEdge: edge,
    residualExpectedValue: effectiveEv,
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

/**
 * Converte score histórico de um agente/família em reliability [0,1].
 * Mais conservador em amostras pequenas (<15) e penaliza Brier elevado.
 */
export function reliabilityFromScore(input: {
  observations: number;
  accuracy?: number | null;
  brier?: number | null;
}): number {
  if (!input.observations || input.observations < 5) return 0.38;
  if (input.observations < 10) return 0.42;

  let score = 0.5;
  if (typeof input.accuracy === "number" && Number.isFinite(input.accuracy)) {
    // accuracy de ~0.33 (aleatório 1X2) → baixo; 0.55+ → bom
    score = 0.22 + clamp01((input.accuracy - 0.33) / 0.32) * 0.58;
  }
  if (typeof input.brier === "number" && Number.isFinite(input.brier)) {
    // Brier ~0.22–0.24 bom para 1X2; >0.30 fraco
    const brierScore = clamp01((0.3 - input.brier) / 0.14);
    score = 0.45 * score + 0.55 * (0.28 + 0.52 * brierScore);
  }

  // Fator de amostra: só confia plenamente com ≥40 observações
  const nFactor = clamp01(input.observations / 40);
  const blended = 0.32 * (1 - nFactor) + score * nFactor;
  return clamp01(Math.max(0.35, Math.min(0.82, blended)));
}

export type AgentScoreLike = {
  observations: number;
  accuracy?: number | null;
  brier?: number | null;
};

/**
 * Constrói mapa família → reliability a partir de scores agregados.
 * Famílias sem score suficiente mantêm o default conservador.
 */
export function buildFamilyReliabilityMap(
  scoresByFamily: Record<string, AgentScoreLike>,
  {
    minObservations = 8,
  }: { minObservations?: number } = {}
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const [family, score] of Object.entries(scoresByFamily)) {
    const key = family.toLowerCase().trim();
    if (!key) continue;
    if (!score || score.observations < minObservations) {
      map[key] = defaultFamilyReliability(key);
      continue;
    }
    map[key] = reliabilityFromScore(score);
  }
  return map;
}

/**
 * Aplica reliability dinâmica aos votos do motor (quando existirem scores).
 */
export function applyDynamicReliabilityToVotes(
  votes: Array<{
    id?: string;
    agent?: string;
    family?: string;
    vote: "1" | "X" | "2" | "neutro";
    confidence?: number;
  }>,
  scoresByFamily: Record<string, AgentScoreLike>
): AgentVote[] {
  const familyMap = buildFamilyReliabilityMap(scoresByFamily);
  return engineVotesToAgentVotes(votes, familyMap);
}
