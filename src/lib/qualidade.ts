/** Qualidade das escolhas gravadas: erro, preço face ao fecho, deriva e avisos. Só usa o registo público. */
import { TIERS, type TierId } from "./bet-tiers.ts";
import { betKind, marketKey, realOdd, type SavedPick } from "./day-picks.ts";
import { probabilityError, teamSample } from "./kelly.ts";
import { MARKET_RHO, type MatchView } from "./football.ts";
import type { PriceRow } from "./market-strength.ts";
import { calculateMarketProbabilities, scoreMatrix } from "./matriz-golos.ts";

/** Metade da largura do intervalo de 95%: depende dos jogos que conhecemos da equipa com menos histórico. Com odds conta o mercado. */
export function probabilityMargin(probability: number, match: Pick<MatchView, "odds" | "historicalMatches" | "historicalHomeMatches" | "historicalAwayMatches">): number {
  const error = probabilityError(probability, match.odds ? 1e6 : Math.max(1, teamSample(match)));
  return Math.min(1.96 * error, probability, 1 - probability);
}

/** Hipótese que as odds de fecho 1X2 davam a esta aposta; `null` nos outros mercados. */
export function closingChance(market: string, fair: readonly [number, number, number] | null): number | null {
  if (!fair) return null;
  const [h, d, a] = fair;
  return ({ "1": h, X: d, "2": a, "1X": h + d, X2: d + a, "12": h + a } as Record<string, number>)[market] ?? null;
}

/** A mesma conta nos mercados de golos, com a diferença e o total de golos que as odds de fecho implicavam. */
export function closingGoalsChance(market: string, row: PriceRow | undefined): number | null {
  if (!row || row[5] !== 1 || row[3] === null || row[4] === null) return null;
  const home = Math.max(0.05, (row[4] + row[3]) / 2), away = Math.max(0.05, (row[4] - row[3]) / 2), p = calculateMarketProbabilities(scoreMatrix(home, away, MARKET_RHO)).find((m) => m.name === market)?.probability;
  return p !== undefined && p > 0 && p < 1 ? p : null;
}

export type PickQuality = {
  nome: string; casos: number; certas: number; previstas: number;
  /** Erro quadrático e logarítmico: menos é melhor. `base`: o erro de quem dissesse sempre a média. */
  brier: number; brierBase: number; perda: number;
  /** Retorno por unidade à odd da casa, só nas que tinham odd de casa. */
  retorno: { casos: number; valor: number } | null;
  /** Valor da odd aceite face à odd de fecho sem margem. Positivo: preço melhor do que o final. */
  fecho: { casos: number; valor: number } | null;
  /** Desvios-padrão entre o que aconteceu e o previsto. Abaixo de −2,5 a confiança é demais. */
  desvio: number;
};
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);

export function measure(nome: string, picks: SavedPick[]): PickQuality | null {
  const done = picks.filter((p) => p.won !== undefined);
  if (!done.length) return null;
  const hit = (p: SavedPick) => Number(p.won), won = done.reduce((s, p) => s + hit(p), 0), expected = done.reduce((s, p) => s + p.probability, 0), rate = won / done.length;
  const booked = done.filter((p) => realOdd(p) !== null), closed = booked.filter((p) => typeof p.fechoP === "number");
  return {
    nome, casos: done.length, certas: won, previstas: expected,
    brier: mean(done.map((p) => (hit(p) - p.probability) ** 2)), brierBase: rate * (1 - rate),
    perda: mean(done.map((p) => -Math.log(Math.max(1e-6, p.won ? p.probability : 1 - p.probability)))),
    retorno: booked.length ? { casos: booked.length, valor: mean(booked.map((p) => (p.won ? realOdd(p)! - 1 : -1))) } : null,
    fecho: closed.length ? { casos: closed.length, valor: mean(closed.map((p) => realOdd(p)! * p.fechoP! - 1)) } : null,
    desvio: (won - expected) / Math.sqrt(Math.max(1e-9, done.reduce((s, p) => s + p.probability * (1 - p.probability), 0))),
  };
}

const MIN_ALERT = 60, ALERT = -2.5, RECENT_DAYS = 14;
/** Categorias que têm acertado claramente menos do que dizem. Continuam gravadas, para se ver quando recuperam. */
export const tiersUnderWatch = (picks: SavedPick[]): TierId[] => TIERS.flatMap(({ id }) => {
  const q = measure(id, picks.filter((p) => p.tier === id && !p.grande && !p.mais));
  return q && q.casos >= MIN_ALERT && q.desvio < ALERT ? [id] : [];
});

export function qualityReport(picks: SavedPick[], now = Date.now()) {
  const kinds = new Map<string, SavedPick[]>();
  for (const p of picks) kinds.set(betKind(marketKey(p)), [...(kinds.get(betKind(marketKey(p))) ?? []), p]);
  const categorias = [...TIERS.map(({ id, name }) => measure(name, picks.filter((p) => p.tier === id && !p.grande && !p.mais))), measure("Mais jogos, odd desde 1,50", picks.filter((p) => p.mais)), measure("Odds de 2 a 4", picks.filter((p) => p.grande))].flatMap((q) => (q ? [q] : []));
  const mercados = [...kinds].flatMap(([name, list]) => { const q = measure(name, list); return q ? [q] : []; }).sort((a, b) => b.casos - a.casos);
  const recentes = measure("Últimos 14 dias", picks.filter((p) => now - Date.parse(p.kickoff) <= RECENT_DAYS * 86_400_000));
  const avisos = [...categorias, ...mercados].filter((q) => q.casos >= MIN_ALERT).flatMap((q) => [
    ...(q.desvio < ALERT ? [`${q.nome}: acerta menos do que promete (${q.certas} em ${q.casos}, previstas ${Math.round(q.previstas)}).`] : []),
    ...(q.fecho && q.fecho.casos >= MIN_ALERT && q.fecho.valor < -0.03 ? [`${q.nome}: as odds aceites têm ficado piores do que as de fecho.`] : []),
  ]);
  return { categorias, mercados, recentes, avisos };
}
