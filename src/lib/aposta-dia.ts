/**
 * Aposta do dia: uma só, igual para todos, com odd real e de um campeonato conhecido.
 *
 * Regra: vitória de uma equipa com odd entre 1,20 e 1,60, mas só quando alguma casa paga pelo menos o preço justo. Primeiro
 * procura-se até 1,40; só sem nenhuma se vai até 1,60. Em cada faixa, a que paga melhor. Ver "Aposta do dia" em docs/AGENT_ARCHITECTURE.md. Sem jogo que a cumpra não há aposta.
 */
import { tierOf, type TierBet } from "./bet-tiers.ts";
import { dayOf, settlePick, type SavedPick } from "./day-picks.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";

export const DAY_BET_LEAGUES: ReadonlySet<string> = new Set([
  "por.1", "eng.1", "eng.2", "esp.1", "esp.2", "ita.1", "ger.1", "fra.1", "ned.1", "bel.1", "sco.1", "tur.1", "uefa.champions", "uefa.europa", "uefa.europa.conf",
]);
const MIN_ODDS = 1.2, SAFE_ODDS = 1.4, MAX_ODDS = 1.6;
/** Abaixo disto a casa cobra demais: mais vale um dia sem aposta. */
const MIN_VALUE = 0.95;
/** Um preço muito acima dos outros costuma ser um erro da casa ou outra aposta. */
const MAX_OVER = 1.06;
/** Se até aqui ninguém conseguiu comparar casas, escolhe-se com o preço que há. */
const LAST_CALL = 90 * 60_000;
/** Certas em cada 100 e retorno médio por euro, em 900 dias de julho de 2018 a setembro de 2026, com odds reais. */
export const DAY_BET_HITS = 74, DAY_BET_RETURN = 0.02;
/** Melhor preço de cada aposta entre as casas comparadas: `jogo|aposta`. */
export type DayPrices = Readonly<Record<string, { casa: string; odd: number }>>;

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

/** O preço mais alto em que se pode acreditar. */
function withBest(bet: DayBet, prices: DayPrices): DayBet {
  const best = prices[`${bet.matchId}|${bet.market}`];
  if (!best || !(best.odd > bet.odds) || best.odd > bet.odds * MAX_OVER) return bet;
  const odds = Number(best.odd.toFixed(2));
  return { ...bet, odds, livro: best.casa, tier: tierOf(odds) };
}
/** Primeiro as de odd mais baixa, que acertam mais; dentro de cada faixa, a que paga melhor. */
const byValue = (a: DayBet, b: DayBet) => Number(a.odds > SAFE_ODDS) - Number(b.odds > SAFE_ODDS) || b.probability * b.odds - a.probability * a.odds || b.probability - a.probability || a.matchId.localeCompare(b.matchId);

/** As vitórias mais perto do preço justo: são estas que vale a pena comparar entre casas. */
export function dayBetCandidates(matches: readonly MatchView[], day: string, now: number, most = 3): DayBet[] {
  const all = matches
    .filter((m) => m.phase === "pre" && DAY_BET_LEAGUES.has(m.leagueId) && Date.parse(m.kickoff) > now && dayOf(m.kickoff) === day)
    .flatMap((m) => (["1", "2"] as const).flatMap((market) => { const bet = priced(m, market); return bet && bet.odds >= MIN_ODDS / MAX_OVER && bet.odds <= MAX_ODDS && bet.odds * bet.probability >= MIN_VALUE ? [bet] : []; }))
    .sort(byValue), low = all.filter((b) => b.odds <= SAFE_ODDS);
  // As duas faixas são comparadas: se nenhuma das mais seguras pagar o justo, já há preço para as outras.
  return [...low.slice(0, most), ...all.slice(low.length).slice(0, most)];
}

export function chooseDayBet(matches: readonly MatchView[], day: string, now: number, prices: DayPrices = {}): DayBet | null {
  const candidates = dayBetCandidates(matches, day, now), inside = (b: DayBet) => b.odds >= MIN_ODDS && b.odds <= MAX_ODDS;
  const compared = candidates.every((b) => prices[`${b.matchId}|${b.market}`]), late = candidates.some((b) => Date.parse(b.kickoff) - now <= LAST_CALL);
  // Com comparações por fazer ainda pode aparecer uma melhor; só perto do primeiro jogo se decide com as que há.
  if (!compared && !late) return null;
  const fair = candidates.map((b) => withBest(b, prices)).filter((b) => inside(b) && b.odds * b.probability >= 1).sort(byValue)[0];
  if (fair) return fair;
  // Comparou-se e nenhuma casa paga o justo: hoje não há aposta. Sem comparação, decide-se perto do primeiro jogo.
  if (candidates.some((b) => prices[`${b.matchId}|${b.market}`])) return null;
  return candidates.filter(inside)[0] ?? null;
}

/**
 * Escolhe a de hoje uma vez e não a troca: até ao apito só acompanha a odd. Só um jogo adiado dá lugar a outra.
 */
export function updateDayBets(saved: readonly DayBet[], matches: readonly MatchView[], voided: ReadonlySet<string>, now: number, keepDays: number, prices: DayPrices = {}): DayBet[] {
  const byId = new Map(matches.map((m) => [m.id, m])), today = dayOf(new Date(now).toISOString());
  const kept = saved.filter((p) => Date.parse(p.kickoff) > now - keepDays * 86_400_000 && (p.won !== undefined || !voided.has(p.matchId))).map((p): DayBet => {
    const match = byId.get(p.matchId);
    if (match?.phase === "pre" && Date.parse(match.kickoff) > now && dayOf(match.kickoff) === p.day) {
      const fresh = priced(match, p.market as "1" | "2");
      if (!fresh) return p;
      const best = withBest(fresh, prices);
      // Sem nova comparação, fica o preço da casa onde foi escolhida.
      return best.livro === fresh.livro && p.livro !== fresh.livro && p.odds > fresh.odds ? { ...fresh, odds: p.odds, livro: p.livro, tier: p.tier } : best;
    }
    return settlePick(p, match);
  });
  const fresh = kept.some((p) => p.day === today) ? null : chooseDayBet(matches, today, now, prices);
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
