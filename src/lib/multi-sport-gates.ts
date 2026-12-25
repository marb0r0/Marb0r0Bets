/** Quality gates adaptados por modalidade. */

export type SportKind =
  | "football"
  | "tennis"
  | "basketball"
  | "hockey"
  | "baseball"
  | "american-football"
  | "mma"
  | "handball"
  | "futsal"
  | "esports"
  | "other";

export type SportGateConfig = {
  sport: SportKind;
  minEdge: number;
  minProbability: number;
  minHistoricalMatches: number;
  minConsensus: number;
  label: string;
};

const DEFAULTS: Record<SportKind, SportGateConfig> = {
  football: {
    sport: "football",
    minEdge: 0.04,
    minProbability: 0.52,
    minHistoricalMatches: 20,
    minConsensus: 0.55,
    label: "Futebol",
  },
  tennis: {
    sport: "tennis",
    minEdge: 0.035,
    minProbability: 0.55,
    minHistoricalMatches: 15,
    minConsensus: 0.6,
    label: "Ténis",
  },
  basketball: {
    sport: "basketball",
    minEdge: 0.03,
    minProbability: 0.53,
    minHistoricalMatches: 18,
    minConsensus: 0.55,
    label: "Basquetebol",
  },
  hockey: {
    sport: "hockey",
    minEdge: 0.035,
    minProbability: 0.53,
    minHistoricalMatches: 18,
    minConsensus: 0.58,
    label: "Hóquei no Gelo",
  },
  baseball: {
    sport: "baseball",
    minEdge: 0.03,
    minProbability: 0.54,
    minHistoricalMatches: 20,
    minConsensus: 0.58,
    label: "Basebol",
  },
  "american-football": {
    sport: "american-football",
    minEdge: 0.035,
    minProbability: 0.53,
    minHistoricalMatches: 10,
    minConsensus: 0.58,
    label: "Futebol Americano",
  },
  mma: {
    sport: "mma",
    minEdge: 0.045,
    minProbability: 0.56,
    minHistoricalMatches: 8,
    minConsensus: 0.62,
    label: "MMA / UFC",
  },
  handball: {
    sport: "handball",
    minEdge: 0.04,
    minProbability: 0.54,
    minHistoricalMatches: 12,
    minConsensus: 0.58,
    label: "Andebol",
  },
  futsal: {
    sport: "futsal",
    minEdge: 0.04,
    minProbability: 0.54,
    minHistoricalMatches: 12,
    minConsensus: 0.58,
    label: "Futsal",
  },
  esports: {
    sport: "esports",
    minEdge: 0.05,
    minProbability: 0.55,
    minHistoricalMatches: 12,
    minConsensus: 0.62,
    label: "Esports",
  },
  other: {
    sport: "other",
    minEdge: 0.05,
    minProbability: 0.55,
    minHistoricalMatches: 25,
    minConsensus: 0.6,
    label: "Outro",
  },
};

export function resolveSportKind(input?: string | null): SportKind {
  const s = (input || "").toLowerCase();
  if (/rugby|australian-football|volleyball|lacrosse/.test(s)) return "other";
  if (s.includes("american-football") || s.includes("nfl") || s.includes("college-football"))
    return "american-football";
  if (!s || s.includes("futebol") || s.includes("football") || s.includes("soccer") || s.includes("premier league"))
    return "football";
  if (s.includes("ténis") || s.includes("tenis") || s.includes("tennis") || s.includes("atp") || s.includes("wta"))
    return "tennis";
  if (s.includes("basket") || s.includes("nba") || s.includes("wnba") || s.includes("basquete"))
    return "basketball";
  if (s.includes("hockey") || s.includes("nhl") || s.includes("hóquei") || s.includes("hoquei"))
    return "hockey";
  if (s.includes("baseball") || s.includes("mlb") || s.includes("basebol"))
    return "baseball";
  if (s.includes("mma") || s.includes("ufc"))
    return "mma";
  if (s.includes("handball") || s.includes("andebol"))
    return "handball";
  if (s.includes("futsal"))
    return "futsal";
  if (s.includes("cs") || s.includes("esport") || s.includes("lol") || s.includes("dota"))
    return "esports";
  return "other";
}

export function getSportGateConfig(sport?: string | null): SportGateConfig {
  return DEFAULTS[resolveSportKind(sport)];
}

export type WalkForwardEvidence = {
  sampleSize: number;
  brier: number;
  marketBrier: number;
  logLoss: number;
  marketLogLoss: number;
};

export type SportGateInput = {
  sport?: string | null;
  edge: number;
  probability: number;
  historicalMatches: number;
  consensusPct: number | null;
  odds?: number | null;
  /** Divergência absoluta modelo vs mercado justo (0..1) */
  marketDivergenceAbs?: number | null;
  /** Obrigatório para desbloquear picks multi-desporto (n>=100, superior ao mercado em walk-forward). */
  walkForwardEvidence?: WalkForwardEvidence | null;
};

export type SportGateResult = {
  pass: boolean;
  lockedMultiSport: boolean;
  config: SportGateConfig;
  cautions: string[];
  reasons: string[];
};

export function hasValidMultiSportEvidence(ev?: WalkForwardEvidence | null): boolean {
  if (!ev) return false;
  return (
    Number.isFinite(ev.sampleSize) &&
    ev.sampleSize >= 100 &&
    Number.isFinite(ev.brier) &&
    Number.isFinite(ev.marketBrier) &&
    Number.isFinite(ev.logLoss) &&
    Number.isFinite(ev.marketLogLoss) &&
    ev.brier < ev.marketBrier &&
    ev.logLoss < ev.marketLogLoss
  );
}

export function applySportQualityGate(input: SportGateInput): SportGateResult {
  const config = getSportGateConfig(input.sport);
  const cautions: string[] = [];
  const reasons: string[] = [];

  // P0: manter bloqueio multi-desporto até superioridade ao mercado sem margem (n>=100, walk-forward)
  if (config.sport !== "football" && !hasValidMultiSportEvidence(input.walkForwardEvidence)) {
    return {
      pass: false,
      lockedMultiSport: true,
      config,
      cautions: [
        `${config.label} bloqueado (P0): requer validação walk-forward com n≥100 e Brier/LogLoss superiores ao mercado sem margem.`,
      ],
      reasons,
    };
  }

  // Regras reforçadas de fronteira P0
  if (typeof input.odds === "number" && Number.isFinite(input.odds) && input.odds < 1.4) {
    return {
      pass: false,
      lockedMultiSport: false,
      config,
      cautions: [`Odd ${input.odds.toFixed(2)} abaixo do mínimo operacional (1.40).`],
      reasons,
    };
  }
  if (
    typeof input.marketDivergenceAbs === "number" &&
    Number.isFinite(input.marketDivergenceAbs) &&
    input.marketDivergenceAbs >= 0.2
  ) {
    return {
      pass: false,
      lockedMultiSport: false,
      config,
      cautions: [
        `Divergência extrema modelo vs mercado (${(input.marketDivergenceAbs * 100).toFixed(1)} pp ≥ 20 pp).`,
      ],
      reasons,
    };
  }
  if (input.probability < config.minProbability) {
    cautions.push(
      `Probabilidade abaixo do mínimo ${(config.minProbability * 100).toFixed(0)}% (${config.label}).`
    );
  }
  if (input.historicalMatches < config.minHistoricalMatches) {
    cautions.push(
      `Amostra histórica insuficiente (${input.historicalMatches} < ${config.minHistoricalMatches} para ${config.label}).`
    );
  }
  if (input.consensusPct !== null && input.consensusPct < config.minConsensus) {
    cautions.push(`Consenso < ${(config.minConsensus * 100).toFixed(0)}% para ${config.label}.`);
  }
  if (input.historicalMatches < config.minHistoricalMatches) {
    return {
      pass: false,
      lockedMultiSport: false,
      config,
      cautions,
      reasons,
    };
  }
  if (input.edge < config.minEdge) {
    return {
      pass: false,
      lockedMultiSport: false,
      config,
      cautions: [`Edge < ${(config.minEdge * 100).toFixed(1)}% para ${config.label}.`, ...cautions],
      reasons,
    };
  }
  reasons.push(`Gate ${config.label}: edge ${(input.edge * 100).toFixed(1)}%.`);
  return { pass: true, lockedMultiSport: false, config, cautions, reasons };
}
