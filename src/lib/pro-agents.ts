import type { QuantFamily } from "./quant-innovations.ts";

/**
 * Meta-aprendizagem profissional dos 7 agentes especialistas (Online Hedge / Multiplicative Weights).
 * Atualiza os pesos de cada família com base no arrependimento real (Brier score) após cada tip liquidada,
 * com decaimento temporal e limites seguros [0.06, 0.30] para impedir colapso ou overfitting.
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

export type FamilyMetaStats = {
  observations: number;
  brierSum: number;
  regretSum: number;
  emaBrier: number;
  weight: number;
  updatedAt: string;
};

export type ProAgentsMetaState = {
  families: Record<QuantFamily, FamilyMetaStats>;
  totalUpdates: number;
  lastUpdatedAt: string;
};

const WEIGHT_FLOOR = 0.06;
const WEIGHT_CEIL = 0.3;
const HEDGE_ETA = 0.85; // taxa conservadora de aprendizagem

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
      updatedAt: nowIso,
    };
  }
  return { families, totalUpdates: 0, lastUpdatedAt: nowIso };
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
 * Atualiza os pesos das 7 famílias através do algoritmo Online Hedge (multiplicative weights)
 * usando Brier score real após liquidação GREEN/RED.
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
      updatedAt: nowIso,
    };
    const pFam = clamp(familyProbs?.[fam] ?? pEns, 0.02, 0.98);
    const famBrier = (pFam - y) ** 2;
    const regret = famBrier - ensBrier; // >0 = pior que o consenso, <0 = melhor que o consenso
    const decayedObs = prev.observations + 1;
    const alpha = Math.max(0.08, Math.min(0.25, 2 / (decayedObs + 6)));
    const nextEma = prev.emaBrier * (1 - alpha) + famBrier * alpha;
    // Multiplicative weight update penalizando famílias com pior Brier
    const scaledPenalty = Math.exp(-HEDGE_ETA * Math.max(-0.25, Math.min(0.25, regret * 2.5)));
    const candidateW = prev.weight * scaledPenalty;

    state.families[fam] = {
      observations: decayedObs,
      brierSum: Number((prev.brierSum + famBrier).toFixed(5)),
      regretSum: Number((prev.regretSum + regret).toFixed(5)),
      emaBrier: Number(nextEma.toFixed(4)),
      weight: candidateW,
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
