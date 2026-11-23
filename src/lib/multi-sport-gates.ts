/** Quality gates adaptados por modalidade (extensão multi-desporto). */

export type SportKind = "football" | "tennis" | "basketball" | "esports" | "other";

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
  if (!s || s.includes("futebol") || s.includes("football") || s.includes("soccer"))
    return "football";
  if (s.includes("ténis") || s.includes("tenis") || s.includes("tennis")) return "tennis";
  if (s.includes("basket") || s.includes("nba") || s.includes("basquete")) return "basketball";
  if (s.includes("cs") || s.includes("esport") || s.includes("lol") || s.includes("dota"))
    return "esports";
  return "other";
}

export function getSportGateConfig(sport?: string | null): SportGateConfig {
  return DEFAULTS[resolveSportKind(sport)];
}

export type SportGateInput = {
  sport?: string | null;
  edge: number;
  probability: number;
  historicalMatches: number;
  consensusPct: number | null;
};

export type SportGateResult = {
  pass: boolean;
  config: SportGateConfig;
  cautions: string[];
  reasons: string[];
};

/** Gate genérico por modalidade — complementar ao quality gate de futebol. */
export function applySportQualityGate(input: SportGateInput): SportGateResult {
  const config = getSportGateConfig(input.sport);
  const cautions: string[] = [];
  const reasons: string[] = [];

  if (input.edge < config.minEdge) {
    return {
      pass: false,
      config,
      cautions: [`Edge < ${(config.minEdge * 100).toFixed(1)}% para ${config.label}.`],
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
      `Histórico < ${config.minHistoricalMatches} (${config.label}) — amostra frágil.`
    );
  }
  if (input.consensusPct !== null && input.consensusPct < config.minConsensus) {
    cautions.push(
      `Consenso < ${(config.minConsensus * 100).toFixed(0)}% para ${config.label}.`
    );
  }
  reasons.push(`Gate ${config.label}: edge ${(input.edge * 100).toFixed(1)}%.`);
  return { pass: true, config, cautions, reasons };
}
