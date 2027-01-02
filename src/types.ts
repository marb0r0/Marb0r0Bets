import type { MatchView } from "./lib/football";

export type Page =
  | "Visão geral"
  | "Jogos e mercados"
  | "Scanner e simulador"
  | "Conversa ao vivo"
  | "Equipas e ligas"
  | "Múltiplas"
  | "Resultados"
  | "Modelos e auditoria"
  | "Dúvidas"
  | "Administração"
  | "As minhas apostas"
  | "1 a 1 milhão";

/** Nome curto de cada página, tal como aparece no menu e no título. */
export const PAGE_LABELS: Record<Page, string> = {
  "Visão geral": "Hoje",
  "Jogos e mercados": "Jogos",
  "Scanner e simulador": "Prognósticos",
  "Conversa ao vivo": "Ao vivo",
  "As minhas apostas": "Apostas",
  "Equipas e ligas": "Equipas",
  "Modelos e auditoria": "Análise avançada",
  "Dúvidas": "Dúvidas",
  "Administração": "Administração",
  "Múltiplas": "Múltiplas",
  "Resultados": "Resultados",
  "1 a 1 milhão": "1 a 1 milhão",
};

export type SlipPick = {
  id: string;
  matchId: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  odds: number;
  probability?: number;
  oddsSource?: "book" | "fair";
  sport?: string;
  /** Início do jogo, quando ele não está na lista de futebol. */
  kickoff?: string;
};

export type ForecastRecord = {
  id: string;
  match: string;
  league: string;
  kickoff: string;
  home: number;
  draw: number;
  away: number;
  result?: "home" | "draw" | "away";
  capturedAt?: string;
  modelVersion?: string;
  markets?: Record<string, { probability: number; outcome?: boolean; odds?: number }>;
};

export type EligiblePick = {
  name: string;
  probability: number;
  odds: number;
  minimumProbability: number;
  selection: string;
};

export function pct(v: number): string {
  return (v * 100).toFixed(1) + "%";
}

export function findBestEligiblePick(match: MatchView): EligiblePick | null {
  if (match.phase !== "pre" || !match.odds) return null;
  const candidates = [
    { key: "1", selection: match.home, odds: match.odds.home },
    { key: "X", selection: "Empate", odds: match.odds.draw },
    { key: "2", selection: match.away, odds: match.odds.away },
  ].flatMap((option) => {
    const market = match.markets.find(
      (item) => item.group === "Resultado" && item.name === option.key
    );
    return market &&
      Number.isFinite(market.probability) &&
      market.probability >= 0 &&
      market.probability <= 1 &&
      Number.isFinite(option.odds) &&
      option.odds > 1.4
      ? [
          {
            name: option.key + " · " + option.selection,
            selection: option.selection,
            probability: market.probability,
            odds: option.odds,
          },
        ]
      : [];
  });
  for (let minimum = 75; minimum >= 1; minimum--) {
    const eligible = candidates.filter(
      (candidate) => candidate.probability * 100 >= minimum
    );
    if (eligible.length) {
      const best = eligible.sort(
        (a, b) => b.probability - a.probability || b.odds - a.odds
      )[0];
      return { ...best, minimumProbability: minimum };
    }
  }
  return null;
}
