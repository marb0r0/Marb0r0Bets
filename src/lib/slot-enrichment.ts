/**
 * Motor em 5 fases para enriquecimento de slots Betclic PT e estimativa em camadas
 * da probabilidade de bónus (sempre sob RNG independente, sem garantias).
 *
 * Fase 1: Normalização e geração de slug.
 * Fase 2: Match exato e fuzzy com bases públicas (slot.report API / Hugging Face slreport/slot-database).
 * Fase 3: Estimativa em camadas (Camada 1 heurística de volatilidade + Camada 2 ajuste por hit_frequency/RTP/max_win/bonus_buy + atualização bayesiana Beta-Binomial quando há sessão real).
 * Fase 4: Contrato padronizado para endpoint interno cacheado (/api/betclic-slots?lookup=...).
 * Fase 5: Calibração empírica de desvio por provedor/volatilidade com shrinkage.
 */

export type ExternalSlotRecord = {
  name: string;
  slug?: string | null;
  provider?: string | null;
  rtp?: number | null;
  volatility?: string | null;
  maxWin?: number | null;
  grid?: string | null;
  paylines?: number | null;
  mechanic?: string | null;
  features?: string | null;
  hasBonusBuy?: boolean | null;
  hasJackpot?: boolean | null;
  hitFrequencyPct?: number | null;
  source: "slot.report API" | "slreport/slot-database (Hugging Face)" | "Catálogo local Betclic PT";
};

export type SlotMatchResult = {
  record: ExternalSlotRecord | null;
  matchType: "exact" | "fuzzy" | "none";
  confidence: number; // 0..1
};

export type BonusConfidenceLevel = "Baixa" | "Média" | "Alta";

export type LayeredBonusEstimate = {
  normalizedName: string;
  slug: string;
  probabilidade_bonus_estimada: number; // 0..1 per spin
  um_em_n_spins: number;
  intervalo_spins: { min: number; max: number };
  nivel_confianca: BonusConfidenceLevel;
  camada:
    | "Camada 1 — Heurística de volatilidade"
    | "Camada 2 — Calibrada por metadados públicos"
    | "Camada 2+ — Bayesiana com amostra real";
  fonte_dados: string;
  fatores: string[];
  avisoRng: string;
};

export type SlotEnrichmentApiResponse = {
  query: string;
  normalizedName: string;
  slug: string;
  cached: boolean;
  fetchedAt: string;
  match: SlotMatchResult;
  estimate: LayeredBonusEstimate;
};

/** Fase 1: limpa acentos, marcas registadas, pontuação e espaços extra. */
export function normalizeSlotName(name: string): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Fase 1: converte o nome do jogo num slug compatível com slot.report. */
export function toSlotSlug(name: string): string {
  return normalizeSlotName(name).replace(/\s+/g, "-");
}

function tokenize(normalized: string): string[] {
  return normalized.split(" ").filter(Boolean);
}

function bigrams(str: string): string[] {
  const s = str.replace(/\s+/g, " ");
  if (s.length < 2) return s ? [s] : [];
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    out.push(s.slice(i, i + 2));
  }
  return out;
}

/** Similaridade combinada (tokens Jaccard + bigramas Dice) entre 0 e 1. */
export function slotMatchSimilarity(queryName: string, candidateName: string): number {
  const a = normalizeSlotName(queryName);
  const b = normalizeSlotName(candidateName);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  let interTokens = 0;
  for (const t of ta) {
    if (tb.has(t)) interTokens += 1;
  }
  const unionTokens = ta.size + tb.size - interTokens;
  const jaccard = unionTokens > 0 ? interTokens / unionTokens : 0;

  const ba = bigrams(a);
  const bb = bigrams(b);
  const counts = new Map<string, number>();
  for (const g of ba) counts.set(g, (counts.get(g) ?? 0) + 1);
  let interBi = 0;
  for (const g of bb) {
    const c = counts.get(g) ?? 0;
    if (c > 0) {
      interBi += 1;
      counts.set(g, c - 1);
    }
  }
  const dice = ba.length + bb.length > 0 ? (2 * interBi) / (ba.length + bb.length) : 0;

  let score = 0.55 * jaccard + 0.45 * dice;
  // Penalize extra variant words like "Dice", "Roulette", "Scratch" when query doesn't ask for them
  const variantPenaltyWords = ["dice", "roulette", "scratch", "live", "pachi", "slingo", "blackjack"];
  for (const word of variantPenaltyWords) {
    if (tb.has(word) && !ta.has(word)) {
      score *= 0.82;
    }
  }
  return Math.max(0, Math.min(1, Number(score.toFixed(4))));
}

/** Fase 2: match exato ou fuzzy com preferência opcional pelo provedor. */
export function matchSlotMetadata(
  slotName: string,
  provider: string | null | undefined,
  candidates: ExternalSlotRecord[],
  minFuzzyScore = 0.62,
): SlotMatchResult {
  const normQuery = normalizeSlotName(slotName);
  const normProvider = provider ? normalizeSlotName(provider) : "";
  if (!normQuery || !candidates.length) {
    return { record: null, matchType: "none", confidence: 0 };
  }

  let best: { record: ExternalSlotRecord; score: number; exact: boolean } | null = null;
  for (const candidate of candidates) {
    const normCand = normalizeSlotName(candidate.name);
    if (!normCand) continue;
    const isExact = normCand === normQuery;
    let score = isExact ? 1 : slotMatchSimilarity(normQuery, normCand);
    if (normProvider && candidate.provider) {
      const candProv = normalizeSlotName(candidate.provider);
      if (candProv === normProvider) {
        score = Math.min(1, score + (isExact ? 0 : 0.06));
      } else if (score < 0.99) {
        score *= 0.88;
      }
    }
    if (!best || score > best.score || (score === best.score && isExact && !best.exact)) {
      best = { record: candidate, score, exact: isExact };
    }
  }

  if (!best) return { record: null, matchType: "none", confidence: 0 };
  if (best.exact) {
    return { record: best.record, matchType: "exact", confidence: 1 };
  }
  if (best.score >= minFuzzyScore) {
    return { record: best.record, matchType: "fuzzy", confidence: Number(best.score.toFixed(4)) };
  }
  return { record: null, matchType: "none", confidence: Number(best.score.toFixed(4)) };
}

/** Mapa base da Camada 1 alinhado com os padrões da indústria (1 em 100 a 1 em 350 spins). */
export const VOLATILITY_BASE_BONUS_SPINS: Record<string, number> = {
  low: 120,
  baixa: 120,
  "low-medium": 150,
  medium: 180,
  media: 180,
  "medium-high": 215,
  "media-alta": 215,
  high: 250,
  alta: 250,
  "very high": 300,
  extreme: 350,
  extrema: 350,
};

export function normalizeVolatilityKey(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function formatVolatilityPt(raw?: string | null): string {
  const k = normalizeVolatilityKey(raw);
  if (k === "low" || k === "baixa") return "Baixa";
  if (k === "low-medium") return "Baixa-Média";
  if (k === "medium" || k === "media") return "Média";
  if (k === "medium-high" || k === "media-alta") return "Média-Alta";
  if (k === "high" || k === "alta") return "Alta";
  if (k === "very high") return "Muito Alta";
  if (k === "extreme" || k === "extrema") return "Extrema";
  return "Desconhecida";
}

/**
 * Fase 3: Estimativa em camadas da probabilidade de bónus num único spin.
 * - Camada 1: Heurística de volatilidade (1/120 a 1/350, fallback 1/200).
 * - Camada 2: Ajuste leve usando hit_frequency, max_win, has_bonus_buy e RTP se disponíveis.
 * - Camada 2+ (opcional): Atualização bayesiana Beta-Binomial quando há spins/bónus reais observados.
 */
export function estimateBonusProbabilityLayered(input: {
  name: string;
  volatility?: string | null;
  rtp?: number | null;
  hitFrequencyPct?: number | null;
  maxWin?: number | null;
  hasBonusBuy?: boolean | null;
  knownBonusFrequencySpins?: number | null;
  providerBiasMultiplier?: number | null;
  empirical?: { spins: number; bonuses: number } | null;
  sourceLabel?: string;
}): LayeredBonusEstimate {
  const normalizedName = normalizeSlotName(input.name);
  const slug = toSlotSlug(input.name);
  const volKey = normalizeVolatilityKey(input.volatility);
  const hasKnownBase =
    typeof input.knownBonusFrequencySpins === "number" &&
    Number.isFinite(input.knownBonusFrequencySpins) &&
    input.knownBonusFrequencySpins >= 20 &&
    input.knownBonusFrequencySpins <= 800;

  let baseSpins = hasKnownBase
    ? (input.knownBonusFrequencySpins as number)
    : (VOLATILITY_BASE_BONUS_SPINS[volKey] ?? 200);
  const fatores: string[] = [];
  if (hasKnownBase) {
    fatores.push(`Frequência base de referência: 1 em ${Math.round(baseSpins)} spins.`);
  } else if (VOLATILITY_BASE_BONUS_SPINS[volKey]) {
    fatores.push(`Prior de volatilidade (${formatVolatilityPt(input.volatility)}): 1 em ${baseSpins} spins.`);
  } else {
    fatores.push("Sem volatilidade confirmada — fallback médio da indústria (1 em 200 spins).");
  }

  let hasLayer2Signal = hasKnownBase;
  let adjustedSpins = baseSpins;

  if (
    !hasKnownBase &&
    typeof input.hitFrequencyPct === "number" &&
    Number.isFinite(input.hitFrequencyPct) &&
    input.hitFrequencyPct > 0 &&
    input.hitFrequencyPct <= 80
  ) {
    hasLayer2Signal = true;
    // Higher hit frequency modestly correlates with slightly shorter feature drought, bounded carefully
    const hfFactor = Math.max(0.84, Math.min(1.18, 25 / Math.max(10, Math.min(45, input.hitFrequencyPct))));
    adjustedSpins *= hfFactor;
    fatores.push(`Hit frequency observada (${input.hitFrequencyPct.toFixed(1)}%) → fator ×${hfFactor.toFixed(2)}.`);
  }

  if (
    !hasKnownBase &&
    typeof input.maxWin === "number" &&
    Number.isFinite(input.maxWin) &&
    input.maxWin > 0
  ) {
    if (input.maxWin >= 15000) {
      adjustedSpins *= 1.12;
      fatores.push(`Teto elevado (${input.maxWin.toLocaleString("pt-PT")}x) → bónus tende a ser mais raro (+12%).`);
    } else if (input.maxWin <= 2000) {
      adjustedSpins *= 0.9;
      fatores.push(`Teto moderado (${input.maxWin.toLocaleString("pt-PT")}x) → bónus tende a ser mais frequente (-10%).`);
    }
  }

  if (!hasKnownBase && input.hasBonusBuy === true) {
    hasLayer2Signal = true;
    adjustedSpins *= 1.06;
    fatores.push("Inclui compra de bónus (Bonus Buy) → perfil típico ligeiramente mais espaçado (+6%).");
  }

  if (
    typeof input.rtp === "number" &&
    Number.isFinite(input.rtp) &&
    input.rtp >= 85 &&
    input.rtp <= 99.5
  ) {
    fatores.push(`RTP registado: ${input.rtp.toFixed(2)}%.`);
  }

  if (
    typeof input.providerBiasMultiplier === "number" &&
    Number.isFinite(input.providerBiasMultiplier) &&
    input.providerBiasMultiplier >= 0.7 &&
    input.providerBiasMultiplier <= 1.4
  ) {
    adjustedSpins *= input.providerBiasMultiplier;
    fatores.push(`Ajuste empírico por provedor: ×${input.providerBiasMultiplier.toFixed(2)}.`);
  }

  adjustedSpins = Math.max(25, Math.min(700, adjustedSpins));
  let prob = 1 / adjustedSpins;
  let camada: LayeredBonusEstimate["camada"] = hasLayer2Signal
    ? "Camada 2 — Calibrada por metadados públicos"
    : "Camada 1 — Heurística de volatilidade";
  let nivel_confianca: BonusConfidenceLevel = hasLayer2Signal ? "Média" : "Baixa";

  // Fase 5: Beta-Binomial Bayesian posterior update with pseudo-sample strength = 350 spins
  if (
    input.empirical &&
    Number.isFinite(input.empirical.spins) &&
    input.empirical.spins > 0 &&
    Number.isFinite(input.empirical.bonuses) &&
    input.empirical.bonuses >= 0
  ) {
    const priorWeight = 350;
    const alpha0 = priorWeight * prob;
    const beta0 = priorWeight * (1 - prob);
    const alphaPost = alpha0 + input.empirical.bonuses;
    const betaPost = beta0 + Math.max(0, input.empirical.spins - input.empirical.bonuses);
    prob = alphaPost / (alphaPost + betaPost);
    adjustedSpins = 1 / Math.max(1e-6, prob);
    if (input.empirical.spins >= 250) {
      camada = "Camada 2+ — Bayesiana com amostra real";
      nivel_confianca = "Alta";
    } else if (input.empirical.spins >= 60) {
      camada = "Camada 2+ — Bayesiana com amostra real";
      nivel_confianca = "Média";
    }
    fatores.push(
      `Atualização bayesiana: ${input.empirical.bonuses} bónus em ${input.empirical.spins} spins reais.`,
    );
  }

  const um_em_n_spins = Math.max(1, Math.round(adjustedSpins));
  const spread = nivel_confianca === "Alta" ? 0.14 : nivel_confianca === "Média" ? 0.24 : 0.35;

  return {
    normalizedName,
    slug,
    probabilidade_bonus_estimada: Number(prob.toFixed(6)),
    um_em_n_spins,
    intervalo_spins: {
      min: Math.max(15, Math.round(um_em_n_spins * (1 - spread))),
      max: Math.round(um_em_n_spins * (1 + spread)),
    },
    nivel_confianca,
    camada,
    fonte_dados: input.sourceLabel || "Heurística de indústria (sem match externo)",
    fatores,
    avisoRng:
      "A probabilidade exata de bónus é segredo comercial do fornecedor. Cada spin é um evento RNG independente (sem garantia nem horário quente).",
  };
}

/**
 * Fase 5: calcula fator de correção com shrinkage quando existem spins reais suficientes
 * para comparar a frequência observada vs. estimada num provedor.
 */
export function computeProviderCalibrationBias(
  observations: Array<{ estimatedProbPerSpin: number; spins: number; bonuses: number }>,
  minSpins = 100,
): { multiplier: number; observedRate: number | null; expectedRate: number | null; totalSpins: number; eligible: boolean } {
  let totalSpins = 0;
  let totalBonuses = 0;
  let expectedBonuses = 0;
  for (const obs of observations) {
    if (
      !Number.isFinite(obs.spins) ||
      obs.spins <= 0 ||
      !Number.isFinite(obs.bonuses) ||
      obs.bonuses < 0 ||
      !Number.isFinite(obs.estimatedProbPerSpin) ||
      obs.estimatedProbPerSpin <= 0
    ) {
      continue;
    }
    totalSpins += obs.spins;
    totalBonuses += obs.bonuses;
    expectedBonuses += obs.spins * obs.estimatedProbPerSpin;
  }
  if (totalSpins < minSpins || expectedBonuses <= 0) {
    return {
      multiplier: 1,
      observedRate: totalSpins > 0 ? totalBonuses / totalSpins : null,
      expectedRate: totalSpins > 0 ? expectedBonuses / totalSpins : null,
      totalSpins,
      eligible: false,
    };
  }
  // Shrinkage pseudo-weight = 400 spins so noisy small samples stay conservative
  const shrink = totalSpins / (totalSpins + 400);
  const rawRatio = expectedBonuses / Math.max(0.5, totalBonuses);
  const boundedRaw = Math.max(0.7, Math.min(1.4, rawRatio));
  const multiplier = Number((1 + shrink * (boundedRaw - 1)).toFixed(4));
  return {
    multiplier,
    observedRate: Number((totalBonuses / totalSpins).toFixed(6)),
    expectedRate: Number((expectedBonuses / totalSpins).toFixed(6)),
    totalSpins,
    eligible: true,
  };
}
