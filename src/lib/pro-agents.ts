import type { Quant50Evaluation, QuantFamily } from "./quant-innovations.ts";

/**
 * Meta-aprendizagem profissional dos 7 agentes especialistas (Fase 4 — Inteligência Adaptativa).
 * - Online Hedge (Multiplicative Weights) com penalização reforçada nos agentes que falham
 * - Aprendizagem obrigatória de pós-morte em CADA erro (RED) com classificação da causa raiz
 * - Calibração com fator de esquecimento exponencial (inspirada em finite-sample/streamcal)
 * - Gate de abstinência seletiva (inspirado em Adilmp/jevcal) para evitar entradas frágeis
 */

export const ALL_AGENT_FAMILIES: QuantFamily[] = [
  "mercado",
  "forca_xg",
  "dixon_coles",
  "contexto",
  "ao_vivo",
  "disciplina",
  "meta_aprendizagem",
];

export const DEFAULT_FAMILY_WEIGHTS: Record<QuantFamily, number> = {
  mercado: 0.22,
  forca_xg: 0.18,
  dixon_coles: 0.14,
  contexto: 0.08,
  ao_vivo: 0.16,
  disciplina: 0.1,
  meta_aprendizagem: 0.12,
};

export type ErrorRootCause =
  | "overconfidence"
  | "market_disagreement"
  | "low_sample"
  | "red_card_variance"
  | "draw_trap"
  | "drift_regime"
  | "goal_pace_miss"
  | "variance_normal";

export type AgentErrorLesson = {
  at: string;
  match: string;
  league: string;
  market: string;
  phase: "pre" | "in";
  odds: number;
  ensembleProb: number;
  rootCause: ErrorRootCause;
  worstFamilies: QuantFamily[];
  correctiveAction: string;
};

export type FamilyMetaStats = {
  observations: number;
  brierSum: number;
  regretSum: number;
  emaBrier: number;
  weight: number;
  /** Campos de aprendizagem por erro (Fase 4). */
  errorCount?: number;
  errorStreak?: number;
  maxErrorStreak?: number;
  lastErrorAt?: string | null;
  calibrationBias?: number; // streamcal: pred - actual (+ = sobreconfiante)
  overconfidenceCuts?: number;
  updatedAt: string;
};

export type ProAgentsMetaState = {
  families: Record<QuantFamily, FamilyMetaStats>;
  totalUpdates: number;
  totalErrorsAnalyzed?: number;
  abstentionThreshold?: number; // 0.0..0.35 (sobe com erros seguidos, desce suavemente com GREEN)
  errorLessons?: AgentErrorLesson[];
  lastUpdatedAt: string;
};

const WEIGHT_FLOOR = 0.06;
const WEIGHT_CEIL = 0.3;
const HEDGE_ETA = 0.9; // taxa conservadora com penalização reforçada para erros
const MAX_ERROR_LESSONS = 100;

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;
}

export function createEmptyProAgentsState(nowIso = new Date().toISOString()): ProAgentsMetaState {
  const families = {} as Record<QuantFamily, FamilyMetaStats>;
  for (const fam of ALL_AGENT_FAMILIES) {
    families[fam] = {
      observations: 0,
      brierSum: 0,
      regretSum: 0,
      emaBrier: 0.23,
      weight: DEFAULT_FAMILY_WEIGHTS[fam],
      errorCount: 0,
      errorStreak: 0,
      maxErrorStreak: 0,
      lastErrorAt: null,
      calibrationBias: 0,
      overconfidenceCuts: 0,
      updatedAt: nowIso,
    };
  }
  return {
    families,
    totalUpdates: 0,
    totalErrorsAnalyzed: 0,
    abstentionThreshold: 0,
    errorLessons: [],
    lastUpdatedAt: nowIso,
  };
}

export function normalizeProAgentsState(raw: unknown, nowIso = new Date().toISOString()): ProAgentsMetaState {
  const base = createEmptyProAgentsState(nowIso);
  const weights = { ...DEFAULT_FAMILY_WEIGHTS };
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<ProAgentsMetaState>;
  if (obj.families && typeof obj.families === "object") {
    for (const fam of ALL_AGENT_FAMILIES) {
      const f = (obj.families as Record<string, Partial<FamilyMetaStats>>)[fam];
      if (!f || typeof f !== "object") continue;
      base.families[fam] = {
        observations: Math.max(0, Number(f.observations ?? 0)),
        brierSum: Math.max(0, Number(f.brierSum ?? 0)),
        regretSum: Number.isFinite(Number(f.regretSum)) ? Number(f.regretSum) : 0,
        emaBrier: clamp(Number(f.emaBrier ?? 0.23), 0.01, 0.99),
        weight: clamp(Number(f.weight ?? DEFAULT_FAMILY_WEIGHTS[fam]), WEIGHT_FLOOR, WEIGHT_CEIL),
        errorCount: Math.max(0, Math.round(Number(f.errorCount ?? 0))),
        errorStreak: Math.max(0, Math.round(Number(f.errorStreak ?? 0))),
        maxErrorStreak: Math.max(0, Math.round(Number(f.maxErrorStreak ?? 0))),
        lastErrorAt: typeof f.lastErrorAt === "string" ? f.lastErrorAt : null,
        calibrationBias: clamp(Number(f.calibrationBias ?? 0), -0.4, 0.4),
        overconfidenceCuts: Math.max(0, Math.round(Number(f.overconfidenceCuts ?? 0))),
        updatedAt: typeof f.updatedAt === "string" ? f.updatedAt : nowIso,
      };
      weights[fam] = base.families[fam].weight;
    }
  }
  const normalizedWeights = renormalizeBoundedWeights(weights);
  for (const fam of ALL_AGENT_FAMILIES) {
    base.families[fam].weight = normalizedWeights[fam];
  }
  base.totalUpdates = Math.max(0, Number(obj.totalUpdates ?? 0));
  base.totalErrorsAnalyzed = Math.max(0, Math.round(Number(obj.totalErrorsAnalyzed ?? 0)));
  base.abstentionThreshold = clamp(Number(obj.abstentionThreshold ?? 0), 0, 0.35);
  base.errorLessons = Array.isArray(obj.errorLessons) ? obj.errorLessons.slice(-MAX_ERROR_LESSONS) : [];
  base.lastUpdatedAt = typeof obj.lastUpdatedAt === "string" ? obj.lastUpdatedAt : nowIso;
  return base;
}

function renormalizeBoundedWeights(weights: Record<QuantFamily, number>): Record<QuantFamily, number> {
  const values = ALL_AGENT_FAMILIES.map((fam) =>
    Number.isFinite(weights[fam]) && weights[fam] > 0 ? weights[fam] : DEFAULT_FAMILY_WEIGHTS[fam]
  );
  let low = Math.min(...values) - WEIGHT_CEIL;
  let high = Math.max(...values) - WEIGHT_FLOOR;

  // Project onto the capped simplex so normalization cannot break either bound.
  for (let i = 0; i < 80; i++) {
    const offset = (low + high) / 2;
    const sum = values.reduce(
      (total, value) => total + clamp(value - offset, WEIGHT_FLOOR, WEIGHT_CEIL),
      0
    );
    if (sum > 1) low = offset;
    else high = offset;
  }

  const bounded = {} as Record<QuantFamily, number>;
  const offset = (low + high) / 2;
  for (let i = 0; i < ALL_AGENT_FAMILIES.length; i++) {
    bounded[ALL_AGENT_FAMILIES[i]] = Number(
      clamp(values[i] - offset, WEIGHT_FLOOR, WEIGHT_CEIL).toFixed(4)
    );
  }
  return bounded;
}

/**
 * Extrai probabilidades reais e distintas por família de agente a partir
 * dos 50 sinais avaliados em `Quant50Evaluation`.
 * Elimina o problema de atribuir exatamente o mesmo Brier a todas as famílias.
 */
export function extractFamilyProbabilitiesFromQuant50(
  baseProb: number,
  q50: Pick<Quant50Evaluation, "signals">
): Record<QuantFamily, number> {
  const pBase = clamp(baseProb, 0.04, 0.96);
  const out = {} as Record<QuantFamily, number>;
  for (const fam of ALL_AGENT_FAMILIES) {
    const famSignals = q50.signals.filter((s) => s.family === fam && s.confidence > 0);
    if (famSignals.length === 0) {
      out[fam] = Number(pBase.toFixed(4));
      continue;
    }
    let weightedDelta = 0;
    let totalConf = 0;
    for (const s of famSignals) {
      weightedDelta += s.delta * s.confidence;
      totalConf += s.confidence;
    }
    const meanShift = totalConf > 0 ? (weightedDelta / totalConf) * 2.2 : 0;
    out[fam] = Number(clamp(pBase + clamp(meanShift, -0.14, 0.14), 0.03, 0.97).toFixed(4));
  }
  return out;
}

/**
 * Atualiza os pesos das 7 famílias através do algoritmo Online Hedge (multiplicative weights)
 * usando Brier score real após liquidação GREEN/RED e fator de esquecimento `streamcal`.
 */
export function updateProAgentsHedge(
  state: ProAgentsMetaState,
  outcome: "GREEN" | "RED",
  ensembleProb: number,
  familyProbs?: Partial<Record<QuantFamily, number>>,
  nowIso = new Date().toISOString()
): ProAgentsMetaState {
  const y = outcome === "GREEN" ? 1 : 0;
  const pEns = clamp(ensembleProb, 0.02, 0.98);
  const ensBrier = (pEns - y) ** 2;

  const nextWeights = {} as Record<QuantFamily, number>;
  for (const fam of ALL_AGENT_FAMILIES) {
    const prev = state.families[fam] ?? {
      observations: 0,
      brierSum: 0,
      regretSum: 0,
      emaBrier: 0.23,
      weight: DEFAULT_FAMILY_WEIGHTS[fam],
      errorCount: 0,
      errorStreak: 0,
      maxErrorStreak: 0,
      lastErrorAt: null,
      calibrationBias: 0,
      overconfidenceCuts: 0,
      updatedAt: nowIso,
    };
    const pFam = clamp(familyProbs?.[fam] ?? pEns, 0.02, 0.98);
    const famBrier = (pFam - y) ** 2;
    const regret = famBrier - ensBrier; // >0 = pior que o consenso, <0 = melhor que o consenso
    const decayedObs = prev.observations + 1;
    const alpha = Math.max(0.08, Math.min(0.25, 2 / (decayedObs + 6)));
    const nextEma = prev.emaBrier * (1 - alpha) + famBrier * alpha;
    // Calibração streaming (streamcal) com esquecimento exponencial
    const prevBias = Number.isFinite(prev.calibrationBias) ? Number(prev.calibrationBias) : 0;
    const nextBias = clamp(prevBias * 0.92 + (pFam - y) * 0.08, -0.4, 0.4);
    // Multiplicative weight update penalizando famílias com pior Brier (mais severo em RED sobreconfiante)
    const errorBoost = outcome === "RED" && pFam >= 0.6 ? 1.4 : 1.0;
    const scaledPenalty = Math.exp(-HEDGE_ETA * errorBoost * Math.max(-0.25, Math.min(0.28, regret * 2.8)));
    const candidateW = prev.weight * scaledPenalty;

    state.families[fam] = {
      ...prev,
      observations: decayedObs,
      brierSum: Number((prev.brierSum + famBrier).toFixed(5)),
      regretSum: Number((prev.regretSum + regret).toFixed(5)),
      emaBrier: Number(nextEma.toFixed(4)),
      weight: candidateW,
      calibrationBias: Number(nextBias.toFixed(4)),
      updatedAt: nowIso,
    };
    nextWeights[fam] = candidateW;
  }

  const normalized = renormalizeBoundedWeights(nextWeights);
  for (const fam of ALL_AGENT_FAMILIES) {
    state.families[fam].weight = normalized[fam];
  }
  state.totalUpdates += 1;
  state.lastUpdatedAt = nowIso;
  return state;
}

/**
 * Classifica a causa raiz de um erro (RED) para aprendizagem direcionada por agente.
 */
export function classifyErrorRootCause(input: {
  market: string;
  ensembleProb: number;
  fairOddsProb?: number | null;
  historicalMatches?: number;
  homeScore?: number;
  awayScore?: number;
  driftScore?: number;
  hadRedCard?: boolean;
}): ErrorRootCause {
  if (input.hadRedCard) return "red_card_variance";
  if ((input.historicalMatches ?? 30) < 15) return "low_sample";
  if ((input.driftScore ?? 0) >= 0.52) return "drift_regime";
  const m = input.market.trim().toLowerCase();
  if (
    (m === "1" || m === "2") &&
    typeof input.homeScore === "number" &&
    typeof input.awayScore === "number" &&
    input.homeScore === input.awayScore
  ) {
    return "draw_trap";
  }
  if (
    typeof input.fairOddsProb === "number" &&
    Number.isFinite(input.fairOddsProb) &&
    input.ensembleProb - input.fairOddsProb >= 0.08
  ) {
    return "market_disagreement";
  }
  if (input.ensembleProb >= 0.65) return "overconfidence";
  if (/^(over|under|btts)/i.test(m)) return "goal_pace_miss";
  return "variance_normal";
}

function correctiveActionForCause(cause: ErrorRootCause): string {
  switch (cause) {
    case "overconfidence":
      return "Aumentar temperatura T e reduzir peso dos agentes que sobre-estimaram acima de 65%.";
    case "market_disagreement":
      return "Reforçar peso de mercado justo (Shin) e exigir maior consenso antes de contrariar odds.";
    case "low_sample":
      return "Subir mínimo de amostra histórica e restringir stake nesta liga.";
    case "red_card_variance":
      return "Variância de expulsão registada — penalização atenuada para evitar overfitting.";
    case "draw_trap":
      return "Priorizar proteção 1X/X2 ou DNB em jogos equilibrados com risco de empate.";
    case "drift_regime":
      return "Mudança de regime ativa — acelerar esquecimento (streamcal) e elevar abstinência.";
    case "goal_pace_miss":
      return "Rever projeção de xG/remates à baliza antes de novas linhas de golos.";
    default:
      return "Ajuste suave Hedge aplicado; variância normal monitorizada.";
  }
}

/**
 * Aprendizagem obrigatória pós-morte executada em TODA liquidação GREEN/RED.
 * Em RED: identifica os piores agentes, penaliza os seus pesos, incrementa
 * errorStreak, grava a lição em `errorLessons` e aperta o gate de abstinência.
 * Em GREEN: reduz suavemente `errorStreak` e `abstentionThreshold`.
 */
export function recordAgentErrorPostMortem(
  state: ProAgentsMetaState,
  input: {
    outcome: "GREEN" | "RED";
    match: string;
    league: string;
    market: string;
    phase: "pre" | "in";
    odds: number;
    ensembleProb: number;
    fairOddsProb?: number | null;
    familyProbs?: Partial<Record<QuantFamily, number>>;
    historicalMatches?: number;
    homeScore?: number;
    awayScore?: number;
    driftScore?: number;
    hadRedCard?: boolean;
    nowIso?: string;
  }
): { rootCause: ErrorRootCause | null; worstFamilies: QuantFamily[]; lesson: AgentErrorLesson | null } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  state.errorLessons = Array.isArray(state.errorLessons) ? state.errorLessons : [];
  const prevAbstain = clamp(state.abstentionThreshold ?? 0, 0, 0.35);

  if (input.outcome === "GREEN") {
    // Recuperação suave quando acerta
    for (const fam of ALL_AGENT_FAMILIES) {
      const f = state.families[fam];
      if (!f) continue;
      f.errorStreak = Math.max(0, (f.errorStreak ?? 0) - 1);
      f.updatedAt = nowIso;
    }
    state.abstentionThreshold = Number(clamp(prevAbstain - 0.015, 0, 0.35).toFixed(4));
    state.lastUpdatedAt = nowIso;
    return { rootCause: null, worstFamilies: [], lesson: null };
  }

  // outcome === "RED" -> Pós-morte obrigatório!
  const rootCause = classifyErrorRootCause({
    market: input.market,
    ensembleProb: input.ensembleProb,
    fairOddsProb: input.fairOddsProb,
    historicalMatches: input.historicalMatches,
    homeScore: input.homeScore,
    awayScore: input.awayScore,
    driftScore: input.driftScore,
    hadRedCard: input.hadRedCard,
  });

  const pEns = clamp(input.ensembleProb, 0.02, 0.98);
  const scored: Array<{ fam: QuantFamily; pFam: number; brier: number }> = [];
  for (const fam of ALL_AGENT_FAMILIES) {
    const pFam = clamp(input.familyProbs?.[fam] ?? pEns, 0.02, 0.98);
    scored.push({ fam, pFam, brier: pFam ** 2 }); // y=0 -> brier = p^2
  }
  scored.sort((a, b) => b.brier - a.brier);
  const worstBrier = scored[0]?.brier ?? 0;
  const hasSpread = scored[0] && scored[scored.length - 1] && scored[0].brier - scored[scored.length - 1].brier > 0.008;
  const worstFamilies = hasSpread
    ? scored.filter((s) => worstBrier - s.brier <= 0.015).map((s) => s.fam).slice(0, 3)
    : scored.slice(0, 2).map((s) => s.fam);

  // Penalização adicional nas famílias culpadas (mais leve se foi apenas cartão vermelho)
  const severity = rootCause === "red_card_variance" ? 0.35 : rootCause === "overconfidence" ? 1.0 : 0.7;
  const nextW = {} as Record<QuantFamily, number>;
  for (const fam of ALL_AGENT_FAMILIES) {
    const f = state.families[fam];
    if (!f) continue;
    const isOffender = worstFamilies.includes(fam);
    if (isOffender) {
      f.errorCount = (f.errorCount ?? 0) + 1;
      f.errorStreak = (f.errorStreak ?? 0) + 1;
      f.maxErrorStreak = Math.max(f.maxErrorStreak ?? 0, f.errorStreak);
      f.lastErrorAt = nowIso;
      if (rootCause === "overconfidence") {
        f.overconfidenceCuts = (f.overconfidenceCuts ?? 0) + 1;
      }
      f.weight = f.weight * (1 - 0.06 * severity);
    }
    f.updatedAt = nowIso;
    nextW[fam] = f.weight;
  }
  const normalized = renormalizeBoundedWeights(nextW);
  for (const fam of ALL_AGENT_FAMILIES) {
    state.families[fam].weight = normalized[fam];
  }

  state.totalErrorsAnalyzed = (state.totalErrorsAnalyzed ?? 0) + 1;
  const abstainBump = rootCause === "red_card_variance" ? 0.005 : rootCause === "overconfidence" || rootCause === "drift_regime" ? 0.035 : 0.02;
  state.abstentionThreshold = Number(clamp(prevAbstain + abstainBump, 0, 0.35).toFixed(4));

  const lesson: AgentErrorLesson = {
    at: nowIso,
    match: input.match,
    league: input.league,
    market: input.market,
    phase: input.phase,
    odds: Number((Number.isFinite(input.odds) ? input.odds : 1).toFixed(2)),
    ensembleProb: Number(pEns.toFixed(3)),
    rootCause,
    worstFamilies,
    correctiveAction: correctiveActionForCause(rootCause),
  };
  state.errorLessons.push(lesson);
  if (state.errorLessons.length > MAX_ERROR_LESSONS) {
    state.errorLessons = state.errorLessons.slice(-MAX_ERROR_LESSONS);
  }
  state.lastUpdatedAt = nowIso;

  return { rootCause, worstFamilies, lesson };
}

/**
 * Gate de abstinência seletiva (Fase 4 — inspirado em Adilmp/jevcal).
 * Decide se é matematicamente mais sensato ABSTER-SE de um jogo ruidoso
 * com base em: entropia, discordância entre os 7 agentes, drift de regime,
 * sobreconfiança/erros seguidos e incerteza contextual.
 */
export function shouldAbstainFromPick(
  state: ProAgentsMetaState,
  input: {
    modelProb: number;
    fairOddsProb?: number | null;
    familyProbs?: Partial<Record<QuantFamily, number>>;
    driftScore?: number | null;
    historicalMatches?: number;
    uncertaintyBoost?: number;
    edge?: number | null;
  }
): { abstain: boolean; riskScore: number; reasons: string[] } {
  const reasons: string[] = [];
  let riskScore = 0;

  // 1. Discordância entre agentes
  if (input.familyProbs) {
    const vals = Object.values(input.familyProbs).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (vals.length >= 3) {
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length;
      const std = Math.sqrt(variance);
      if (std >= 0.065) {
        riskScore += 0.25;
        reasons.push(`Alta discordância entre agentes (σ=${(std * 100).toFixed(1)} pp)`);
      }
    }
  }

  // 2. Drift de regime estatístico
  if (typeof input.driftScore === "number" && input.driftScore >= 0.55) {
    riskScore += 0.22;
    reasons.push("Regime da liga em mudança (drift elevado)");
  }

  // 3. Incerteza contextual (ausências/dérbi/taça/fadiga da Fase 3)
  if (typeof input.uncertaintyBoost === "number" && input.uncertaintyBoost > 0) {
    riskScore += Math.min(0.25, input.uncertaintyBoost);
    if (input.uncertaintyBoost >= 0.08) reasons.push("Incerteza contextual elevada (ausências/taça/dérbi)");
  }

  // 4. Sequência de erros nos agentes principais
  const maxStreak = Math.max(0, ...ALL_AGENT_FAMILIES.map((fam) => state.families[fam]?.errorStreak ?? 0));
  if (maxStreak >= 3) {
    riskScore += Math.min(0.25, (maxStreak - 2) * 0.08);
    reasons.push(`Sequência de erros ativa (${maxStreak} seguidos)`);
  }

  // 5. Divergência extrema contra mercado eficiente (sinal comum de erro de modelo)
  if (typeof input.fairOddsProb === "number" && input.modelProb - input.fairOddsProb >= 0.14) {
    riskScore += 0.24;
    reasons.push("Divergência excessiva vs odd justa (risco de erro de modelo)");
  }

  // 6. Amostra muito curta
  if (typeof input.historicalMatches === "number" && input.historicalMatches < 12) {
    riskScore += 0.25;
    reasons.push("Amostra histórica curta (<12 jogos)");
  }

  const adaptive = clamp(state.abstentionThreshold ?? 0, 0, 0.35);
  const effectiveThreshold = Math.max(0.32, 0.56 - adaptive * 0.65);
  const edgeRelief = typeof input.edge === "number" && input.edge >= 0.06 ? 0.08 : 0;
  const finalRisk = Number(clamp(riskScore - edgeRelief, 0, 1).toFixed(3));

  return {
    abstain: finalRisk >= effectiveThreshold,
    riskScore: finalRisk,
    reasons,
  };
}

/**
 * Limite inferior do intervalo de confiança de Wilson (95% z=1.645 unilateral).
 * Impede confundir sorte em 5-10 jogos com verdadeira taxa >= 65%.
 */
export function wilsonLowerBound(wins: number, total: number, z = 1.645): number {
  if (total <= 0) return 0;
  const p = clamp(wins / total, 0, 1);
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Number(clamp((center - margin) / denom, 0, 1).toFixed(4));
}

export type HighAccuracySelection = {
  selectionLabel: string;
  market: string;
  estimatedProb: number;
  meetsTarget65: boolean;
  escalatedToProtected: boolean;
  estimatedOdd: number | null;
  rationale: string;
};

/**
 * Selecionador de Alta Precisão (alvo operacional >= 65% de probabilidade estimada).
 * Honestidade matemática: NENHUM modelo garante >=65% todos os dias por causa da variância;
 * esta função simplesmente prefere linhas protegidas (1X/X2/DNB) sempre que a vitória seca <65%.
 */
export function selectHighAccuracyLine(input: {
  home: string;
  away: string;
  bestKey: "1" | "X" | "2";
  modelTriple: { home: number; draw: number; away: number };
  odds1x2?: { home: number; draw: number; away: number } | null;
  targetProb?: number;
}): HighAccuracySelection {
  const target = clamp(input.targetProb ?? 0.65, 0.55, 0.85);
  const { home, draw, away } = input.modelTriple;
  const sum = Math.max(1e-6, home + draw + away);
  const pH = home / sum;
  const pD = draw / sum;
  const pA = away / sum;

  if (input.bestKey === "1") {
    if (pH >= target) {
      return {
        selectionLabel: `${input.home} (1)`,
        market: "1",
        estimatedProb: Number(pH.toFixed(4)),
        meetsTarget65: true,
        escalatedToProtected: false,
        estimatedOdd: input.odds1x2?.home ?? null,
        rationale: `Vitória direta já acima do alvo (${Math.round(pH * 100)}%).`,
      };
    }
    const p1X = pH + pD;
    const estOdd =
      input.odds1x2 && input.odds1x2.home > 1 && input.odds1x2.draw > 1
        ? Number((1 / (1 / input.odds1x2.home + 1 / input.odds1x2.draw)).toFixed(2))
        : null;
    return {
      selectionLabel: `${input.home} ou Empate (1X)`,
      market: "1X",
      estimatedProb: Number(p1X.toFixed(4)),
      meetsTarget65: p1X >= target,
      escalatedToProtected: true,
      estimatedOdd: estOdd,
      rationale: `Subiu para 1X (${Math.round(p1X * 100)}%) porque vitória seca (${Math.round(pH * 100)}%) < ${Math.round(target * 100)}%.`,
    };
  }

  if (input.bestKey === "2") {
    if (pA >= target) {
      return {
        selectionLabel: `${input.away} (2)`,
        market: "2",
        estimatedProb: Number(pA.toFixed(4)),
        meetsTarget65: true,
        escalatedToProtected: false,
        estimatedOdd: input.odds1x2?.away ?? null,
        rationale: `Vitória fora já acima do alvo (${Math.round(pA * 100)}%).`,
      };
    }
    const pX2 = pA + pD;
    const estOdd =
      input.odds1x2 && input.odds1x2.away > 1 && input.odds1x2.draw > 1
        ? Number((1 / (1 / input.odds1x2.away + 1 / input.odds1x2.draw)).toFixed(2))
        : null;
    return {
      selectionLabel: `${input.away} ou Empate (X2)`,
      market: "X2",
      estimatedProb: Number(pX2.toFixed(4)),
      meetsTarget65: pX2 >= target,
      escalatedToProtected: true,
      estimatedOdd: estOdd,
      rationale: `Subiu para X2 (${Math.round(pX2 * 100)}%) porque vitória fora (${Math.round(pA * 100)}%) < ${Math.round(target * 100)}%.`,
    };
  }

  return {
    selectionLabel: "Empate (X)",
    market: "X",
    estimatedProb: Number(pD.toFixed(4)),
    meetsTarget65: pD >= target,
    escalatedToProtected: false,
    estimatedOdd: input.odds1x2?.draw ?? null,
    rationale: `Leitura direta de empate (${Math.round(pD * 100)}%).`,
  };
}
