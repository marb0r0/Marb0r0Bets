/**
 * Aposta do dia: uma só, igual para todos, com odd real e de um campeonato conhecido.
 *
 * Regra: vitória de uma equipa com odd entre 1,25 e 1,60, no jogo em que a casa cobra menos margem. Entre as regras
 * medidas foi a que menos perdeu; ver "Aposta do dia" em docs/AGENT_ARCHITECTURE.md. Sem jogo que a cumpra não há aposta.
 */
import { tierOf, type TierBet } from "./bet-tiers.ts";
import { dayOf, settlePick, type SavedPick } from "./day-picks.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";

export const DAY_BET_LEAGUES: ReadonlySet<string> = new Set([
  "por.1", "eng.1", "eng.2", "esp.1", "esp.2", "ita.1", "ger.1", "fra.1", "ned.1", "bel.1", "sco.1", "tur.1", "uefa.champions", "uefa.europa", "uefa.europa.conf",
]);
const MIN_ODDS = 1.25, MAX_ODDS = 1.6;
/** Abaixo disto a casa cobra demais: mais vale um dia sem aposta. */
const MIN_VALUE = 0.95;
/** Certas em cada 100 e retorno médio por euro, em 1473 dias de julho de 2018 a setembro de 2026, com odds reais. */
export const DAY_BET_HITS = 70, DAY_BET_RETURN = -0.02;

export type DayBet = SavedPick & { liga: string; livro: string };

const priced = (match: MatchView, market: "1" | "2"): DayBet | null => {
  if (!match.odds) return null;
  const chance = forecastProbabilities(match), home = market === "1", odds = home ? match.odds.home : match.odds.away, probability = home ? chance.home : chance.away;
  if (!(odds > 1) || !(probability > 0 && probability < 1)) return null;
  return {
    day: dayOf(match.kickoff), tier: tierOf(odds), matchId: match.id, match: `${match.home} – ${match.away}`, kickoff: match.kickoff, market, title: `${home ? match.home : match.away} vence`,
    probability: Number(probability.toFixed(4)), odds: Number(odds.toFixed(2)), casa: true, liga: match.league, livro: match.book ?? "a casa",
  };
};

export function chooseDayBet(matches: readonly MatchView[], day: string, now: number): DayBet | null {
  const options = matches
    .filter((m) => m.phase === "pre" && DAY_BET_LEAGUES.has(m.leagueId) && Date.parse(m.kickoff) > now && dayOf(m.kickoff) === day)
    .flatMap((m) => (["1", "2"] as const).flatMap((market) => { const bet = priced(m, market); return bet && bet.odds >= MIN_ODDS && bet.odds <= MAX_ODDS && bet.odds * bet.probability >= MIN_VALUE ? [bet] : []; }));
  return options.sort((a, b) => b.probability * b.odds - a.probability * a.odds || b.probability - a.probability || a.matchId.localeCompare(b.matchId))[0] ?? null;
}

/**
 * Escolhe a de hoje uma vez e não a troca: até ao apito só acompanha a odd. Só um jogo adiado dá lugar a outra.
 */
export function updateDayBets(saved: readonly DayBet[], matches: readonly MatchView[], voided: ReadonlySet<string>, now: number, keepDays: number): DayBet[] {
  const byId = new Map(matches.map((m) => [m.id, m])), today = dayOf(new Date(now).toISOString());
  const kept = saved.filter((p) => Date.parse(p.kickoff) > now - keepDays * 86_400_000 && (p.won !== undefined || !voided.has(p.matchId))).map((p): DayBet => {
    const match = byId.get(p.matchId);
    if (match?.phase === "pre" && Date.parse(match.kickoff) > now && dayOf(match.kickoff) === p.day) return priced(match, p.market as "1" | "2") ?? p;
    return settlePick(p, match);
  });
  const fresh = kept.some((p) => p.day === today) ? null : chooseDayBet(matches, today, now);
  return fresh ? [...kept, fresh] : kept;
}

/** O que se mostra num dia: a aposta desse dia e a última já decidida antes dela. */
export function dayBetView(list: readonly DayBet[], day: string): { bet: DayBet | null; last: DayBet | null } {
  const done = list.filter((p) => p.won !== undefined && p.day < day).sort((a, b) => b.day.localeCompare(a.day));
  return { bet: list.find((p) => p.day === day) ?? null, last: done[0] ?? null };
}

/** A melhor odd à vista e se chega ao mínimo que a nossa conta pede. */
export function dayBetPrice(bet: Pick<DayBet, "odds" | "livro" | "probability">, best?: { casa: string; odd: number } | null): { odd: number; casa: string; chega: boolean } {
  const top = best && best.odd > bet.odds ? { odd: best.odd, casa: best.casa } : { odd: bet.odds, casa: bet.livro };
  return { ...top, chega: Number(top.odd.toFixed(2)) >= Number((1 / bet.probability).toFixed(2)) };
}
/** Compensa quando a odd paga mais do que a probabilidade pede. */
export const paysOff = ({ odds, probability }: Pick<SavedPick, "odds" | "probability">): boolean => odds * probability > 1;
/** A mesma aposta no formato que o boletim e as explicações usam. */
export const asTierBet = ({ market, title, probability, odds }: SavedPick): TierBet => ({ id: market, market, title, selection: title, probability, fairOdds: 1 / probability, bookOdds: odds, fromAgents: false, score: 0 });
