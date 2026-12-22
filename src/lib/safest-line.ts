import { forecastProbabilities, type MatchView } from "./football.ts";
import { buildHighAccuracyCorePicks } from "./high-accuracy.ts";

export type SafestLine = { label: string; probability: number; fairOdds: number };

export type Favourite = { side: "home" | "draw" | "away"; code: "1" | "X" | "2"; probability: number };

export function favouriteOf(p: { home: number; draw: number; away: number }): Favourite {
  if (p.home >= p.draw && p.home >= p.away) return { side: "home", code: "1", probability: p.home };
  return p.away >= p.draw ? { side: "away", code: "2", probability: p.away } : { side: "draw", code: "X", probability: p.draw };
}

/** Escreve o mercado como se diz: "Over 1,5" passa a "Mais de 1,5 golos". */
export const readableSelection = (selection: string): string =>
  selection
    .replace(/^Over (.+)$/, "Mais de $1 golos")
    .replace(/^Under (.+)$/, "Menos de $1 golos")
    .replace(/ \+1 \(incl\. empate\)$/, " não perde por 2 ou mais")
    .replace(/ marca ≥1 golo$/, " marca pelo menos 1 golo")
    .replace(/ (?:ou Empate|or Empate)( \(.*\))?$/i, " ou empate");

/** Sem odds e sem histórico da liga, a estimativa usa só cinco jogos e não chega para recomendar nada. */
export const hasReliableForecast = (match: MatchView): boolean =>
  Boolean(match.consensus) || match.modelSource === "historical-strength";

/** A linha mais provável no mesmo sentido do favorito: a app e o Telegram mostram a mesma. */
export function safestLine(match: MatchView, now = Date.now()): SafestLine | null {
  if (match.phase !== "pre" || !hasReliableForecast(match)) return null;
  const forecast = forecastProbabilities(match);
  const { side, code } = favouriteOf(forecast);
  // Nada a favor do adversário: contradizia o prognóstico principal.
  const against = side === "home" ? /^(2|X2|12|Fora .*)$/ : side === "away" ? /^(1|1X|12|Casa .*)$/ : /^(1|2|12|Casa .*|Fora .*)$/;
  const pick = buildHighAccuracyCorePicks([match], { now, minProbability: 0.74, maxPerMatch: 99 }).picks
    .find((item) => item.market !== code && !against.test(item.market));
  const line = pick
    ? {
        label: readableSelection(pick.selection),
        // A dupla hipótese é a soma das percentagens que o cartão mostra.
        probability: /^(1X|X2)$/.test(pick.market) ? forecast[side] + forecast.draw : pick.probability,
      }
    : side === "draw"
      ? null
      : { label: `${match[side]} ou empate`, probability: forecast[side] + forecast.draw };
  return line ? { ...line, fairOdds: 1 / line.probability } : null;
}
