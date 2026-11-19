/**
 * Qualidade de prognósticos dos agentes.
 *
 * Objetivos:
 * 1) Consenso ponderado (não basta maioria — peso por fiabilidade histórica)
 * 2) Blend adaptativo modelo vs mercado (quando o mercado é mais fiável, não forçar o modelo)
 * 3) Shrinkage de probabilidade em amostras pequenas
 * 4) Regras claras de abstenção (menos tips falsas = melhor ROI)
 */

export type OutcomeSide = "home" | "draw" | "away";

export type ProbabilityTriple = {
  home: number;
  draw: number;
  away: number;
};

export type AgentVote = {
  agentId: string;
  /** Família do agente (forma, golos, tática, mercado, …) */
  family?: string;
  side: OutcomeSide;
  /** Confiança interna 0–1 se existir */
  confidence?: number;
  /** Peso histórico 0–1 (ex.: accuracy / inverse brier). Default 0.5 */
  reliability?: number;
};

export type ConsensusResult = {
  /** 0–1: fração ponderada no lado vencedor */
  consensusPct: number;
  side: OutcomeSide | null;
  weightedVotes: number;
  rawVotes: number;
  distribution: Record<OutcomeSide, number>;
  /** true se consenso suficiente para tipster A+ */
  strong: boolean;
  /** true se há empate ou dispersão alta */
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

/** Distância de variação total entre duas distribuições. */
export function totalVariation(a: ProbabilityTriple, b: ProbabilityTriple): number {
  return (
    0.5 *
    (Math.abs(a.home - b.home) + Math.abs(a.draw - b.draw) + Math.abs(a.away - b.away))
  );
}

/**
 * Consenso ponderado de votos de agentes.
 * reliability default 0.5; confidence multiplica o peso.
 */
export function computeWeightedConsensus(
  votes: AgentVote[],
  {
    strongThreshold = 0.72,
    minVotes = 3,
  }: { strongThreshold?: number; minVotes?: number } = {}
): ConsensusResult {
  const distribution: Record<OutcomeSide, number> = { home: 0, draw: 0, away: 0 };
  let weightedVotes = 0;

  for (const v of votes) {
    const rel = clamp01(v.reliability ?? 0.5);
    const conf = clamp01(v.confidence ?? 0.7);
    const w = rel * (0.4 + 0.6 * conf);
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
      note: votes.length < minVotes
        ? `Poucos votos (${votes.length} < ${minVotes}) — consenso frágil.`
        : "Sem peso útil nos votos.",
    };
  }

  // normalizar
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
        ? `Consenso fragmentado — lidera ${best} com apenas ${(consensusPct * 100).toFixed(0)}%.`
        : `Consenso moderado em ${best} (${(consensusPct * 100).toFixed(0)}%).`,
  };
}

/**
 * Blend adaptativo modelo ↔ mercado.
 * Quanto maior a TVD e quanto mais fraca a amostra histórica, mais peso no mercado.
 */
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

  // Base: mais histórico → mais confiança no modelo
  let modelW = historicalMatches >= 40 ? 0.62 : historicalMatches >= 20 ? 0.52 : historicalMatches >= 8 ? 0.42 : 0.32;

  // Se o modelo diverge muito do mercado, reduzir peso do modelo (possível info omitida)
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

/**
 * Shrinkage: puxa probabilidade da seleção para o mercado quando a amostra é pequena.
 * Reduz overconfidence típica de modelos com form recente curta.
 */
export function shrinkProbability(
  modelProb: number,
  marketProb: number | null,
  historicalMatches: number,
  {
    fullSample = 35,
  }: { fullSample?: number } = {}
): number {
  const p = clamp01(modelProb);
  if (marketProb === null || !Number.isFinite(marketProb)) return p;
  const m = clamp01(marketProb);
  const w = clamp01(historicalMatches / fullSample);
  // w=1 → confia no modelo; w=0 → 50/50 modelo-mercado (nunca só mercado para não apagar edge)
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
};

export type QualityGateResult = {
  pass: boolean;
  adjustedProbability: number;
  reasons: string[];
  cautions: string[];
};

/**
 * Portão de qualidade antes de emitir prognóstico acionável.
 * Aplica shrinkage e regras de abstenção tipster.
 */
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
      `Probabilidade ajustada ${(input.probability * 100).toFixed(1)}% → ${(adjusted * 100).toFixed(1)}% (shrinkage por amostra).`
    );
  }

  // Recomputar edge/EV com probabilidade ajustada se tivermos mercado
  let edge = input.edge;
  if (input.marketFairProb !== null) {
    edge = adjusted - input.marketFairProb;
  }

  if (edge < 0.04) {
    return {
      pass: false,
      adjustedProbability: adjusted,
      reasons,
      cautions: [...cautions, "Edge residual < 4% após ajuste — sem valor suficiente."],
    };
  }

  if (input.consensusPct !== null && input.consensusPct < 0.55) {
    cautions.push("Consenso de agentes abaixo de 55% — elevar cautela.");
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

  return {
    pass: true,
    adjustedProbability: adjusted,
    reasons,
    cautions,
  };
}

/**
 * Constrói mapa matchId → consensusPct a partir de votos por jogo.
 * Para ligar ao DecisionScanner / buildDecisionScan({ consensusMap }).
 */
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
 * Converte accuracy/brier histórico num peso de fiabilidade 0–1.
 */
export function reliabilityFromScore(input: {
  observations: number;
  accuracy?: number | null;
  brier?: number | null;
}): number {
  if (!input.observations || input.observations < 5) return 0.4;
  let score = 0.5;
  if (typeof input.accuracy === "number" && Number.isFinite(input.accuracy)) {
    // 33% random → ~0.35; 55% → ~0.7
    score = 0.25 + clamp01((input.accuracy - 0.33) / 0.35) * 0.55;
  }
  if (typeof input.brier === "number" && Number.isFinite(input.brier)) {
    // brier baixo é bom; 0.22 típico, 0.15 bom
    const brierScore = clamp01((0.28 - input.brier) / 0.15);
    score = 0.5 * score + 0.5 * (0.3 + 0.5 * brierScore);
  }
  // mais observações → confiar mais no score
  const nFactor = clamp01(input.observations / 40);
  return clamp01(0.35 * (1 - nFactor) + score * nFactor);
}
