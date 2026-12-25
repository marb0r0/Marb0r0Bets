/** As apostas de cada jogo das outras modalidades, gravadas até ao início e nunca mudadas depois: é a elas que o acompanhamento se refere. */
import type { SportTierBet } from "./apostas-modalidades.ts";
import { betTest } from "./apostas-modalidades.ts";
import { TIERS, type TierId } from "./bet-tiers.ts";
import type { Cell } from "./distribuicoes.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";

type Row = [tier: 0 | 1 | 2, market: string, title: string, probability: number, odds: number, casa?: 1];
export type DayBets = { em: string; jogos: Record<string, { i: string; c: string; f: string; b: Row[] }> };
export type FollowedBet = { tier: TierId; market: string; title: string; selection: string; probability: number; odds: number };
const KEEP = 40 * 3_600_000;

/** Até ao início valem as contas mais recentes; a partir daí o que ficou gravado já não muda. */
export function updateDayBets(before: DayBets | null, events: MultiSportEvent[], tiersOf: (event: MultiSportEvent) => Record<TierId, SportTierBet[]> | null, now: number): DayBets {
  const jogos = Object.fromEntries(Object.entries(before?.jogos ?? {}).filter(([, g]) => Date.parse(g.i) > now - KEEP));
  for (const event of events) {
    if (event.phase !== "pre" || !(Date.parse(event.start) > now)) continue;
    const tiers = tiersOf(event);
    const b = tiers ? TIERS.flatMap(({ id }, at) => tiers[id].map((bet): Row => [at as 0 | 1 | 2, bet.market, bet.title, Number(bet.probability.toFixed(3)), Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), ...(bet.bookOdds !== null ? [1] as [1] : [])] as Row)) : [];
    if (b.length) jogos[event.id] = { i: event.start, c: event.home, f: event.away, b };
  }
  return { em: new Date(now).toISOString(), jogos };
}
/** Nas apostas de vencedor a seleção é a equipa; nas outras é o próprio texto. */
export const selectionOf = (market: string, title: string): string => /^Vencedor · (.+)$/.exec(market)?.[1] ?? title;
export const betsOfGame = (file: DayBets | null, id: string): FollowedBet[] =>
  (file && Object.prototype.hasOwnProperty.call(file.jogos, id) ? file.jogos[id].b : []).map(([tier, market, title, probability, odds]) => ({ tier: TIERS[tier].id, market, title, selection: selectionOf(market, title), probability, odds }));

export type BetState = { state: "ganha" | "perdida" } | { state: "aberta"; probability: number };
/** Como vai uma aposta: já decidida, ou a hipótese que ainda tem com o marcador de agora. */
export function followBet(bet: Pick<FollowedBet, "market" | "selection">, event: Pick<MultiSportEvent, "home" | "away" | "sport" | "phase" | "homeScore" | "awayScore">, cells: Cell[]): BetState | null {
  const test = betTest(bet, event.home, event.away);
  if (!test || !cells.length) return null;
  let yes = 0, no = 0;
  for (const c of cells) {
    const won = test(c.sh === undefined ? { hs: c.h, as: c.a } : { hs: c.sh, as: c.sa!, parciais: [c.h, c.a] });
    if (won === true) yes += c.p; else if (won === false) no += c.p;
  }
  if (!(yes + no > 0)) return null;
  // Com o marcador a correr só está decidida se nenhum resultado possível a mudar, por mais estranho que seja.
  const h = Number(event.homeScore), a = Number(event.awayScore);
  const far = event.phase !== "post" && cells[0].sh === undefined && Number.isFinite(h) && Number.isFinite(a) ? [[h, a], [h + 1, a], [h, a + 1], [h + 400, a], [h, a + 400], [h + 400, a + 400], [h + 401, a + 400], [h + 400, a + 401]].map(([hs, as]) => test({ hs, as })).filter((x) => x !== null) : null;
  const sure = far ? new Set(far).size === 1 && far.length > 0 : yes < 1e-6 || no < 1e-6;
  if (sure) return { state: (far ? far[0] : yes > no) ? "ganha" : "perdida" };
  return { state: "aberta", probability: Math.min(0.99, Math.max(0.01, yes / (yes + no))) };
}
