/**
 * Especialistas do voleibol: dizem quanto o Elo devia subir ou descer num jogo. Homens e mulheres ensinam os mesmos
 * pesos, como os dois circuitos do ténis. Só entram em uso se, em jogos que não conheciam, errarem menos do que o Elo.
 */
import { calendarGap, newCalendar, type CalendarNotes } from "./conselho-modalidades.ts";
import { logit, type ChanceCouncil } from "./conselho-tenis.ts";
import { normalCdf } from "./distribuicoes.ts";
import { eloKey } from "./elo.ts";

export type VolleyExpert = { id: string; nome: string; ve: string };
export const VOLLEY_EXPERTS: readonly VolleyExpert[] = [
  { id: "firme", nome: "Certeza do Elo", ve: "se o Elo costuma exagerar ou ficar curto" },
  { id: "calendario", nome: "Calendário", ve: "sets ganhos e perdidos à luz do que cada adversário vale hoje" },
  { id: "vitorias", nome: "Vitórias da época", ve: "quem tem ganhado mais ou menos do que o Elo espera" },
  { id: "pontos", nome: "Pontos por set", ve: "pontos ganhos e perdidos em cada set, à luz do que cada adversário vale hoje" },
];
type Season = [wins: number, losses: number, last: number];
export type VolleyState = { calendario: CalendarNotes; /** Soma dos erros da diferença de sets e jogos medidos. */ erro: [sum: number, n: number]; epoca: Record<string, Season>; /** O mesmo calendário, mas com os pontos por set. */ pontos?: CalendarNotes; erroPontos?: [sum: number, n: number] };
export const newVolley = (): VolleyState => ({ calendario: newCalendar(), erro: [0, 0], epoca: {}, pontos: newCalendar(), erroPontos: [0, 0] });
export type VolleyMatch = { at: number; home: string; away: string; neutral?: boolean };

const BREAK = 60 * 86_400_000, FIRST_SD = 1.9;
const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
/** Depois de uma paragem longa começa outra época. */
const season = (state: VolleyState, key: string, at: number): Season => { const x = own(state.epoca, key); return x && at - x[2] < BREAK ? x : [0, 0, at]; };
const gapIn = (notes: CalendarNotes | undefined, match: VolleyMatch): number | null => calendarGap(notes, eloKey(match.home), eloKey(match.away), match.neutral);
/** Pontos por set de cada equipa. */
export const pointsPerSet = (points: readonly [number, number] | null | undefined, sets: number): [home: number, away: number] | null => (points && sets ? [points[0] / sets, points[1] / sets] : null);

export function volleyValues(state: VolleyState, match: VolleyMatch, p: number): number[] {
  const base = logit(p), gap = gapIn(state.calendario, match), [sum, n] = state.erro, points = gapIn(state.pontos, match), [missed, seen] = state.erroPontos ?? [0, 0], sd = n > 50 ? Math.sqrt(sum / n) : FIRST_SD;
  const rate = ([won, lost]: Season) => Math.log((won + 3) / (lost + 3));
  return [base, gap === null ? 0 : logit(normalCdf(gap / sd)) - base, rate(season(state, eloKey(match.home), match.at)) - rate(season(state, eloKey(match.away), match.at)) - base, points === null || seen < 50 ? 0 : logit(normalCdf(points / Math.sqrt(missed / seen))) - base];
}
export function volleyLearn(state: VolleyState, match: VolleyMatch & { hs: number; as: number; /** Pontos somados de todos os sets. */ pontos?: readonly [number, number] | null }): void {
  const gap = gapIn(state.calendario, match), points = gapIn(state.pontos, match), each = pointsPerSet(match.pontos, match.hs + match.as), won = match.hs > match.as;
  if (gap !== null) { state.erro[0] += (match.hs - match.as - gap) ** 2; state.erro[1] += 1; }
  if (points !== null && each && state.erroPontos) { state.erroPontos[0] += (each[0] - each[1] - points) ** 2; state.erroPontos[1] += 1; }
  for (const [name, win] of [[match.home, won], [match.away, !won]] as const) {
    const key = eloKey(name), [w, l] = season(state, key, match.at);
    state.epoca[key] = [w + Number(win), l + Number(!win), match.at];
  }
}

export type PublishedVolley = { conselho: ChanceCouncil; estados?: Record<string, VolleyState> };
/** Só vão as equipas que ainda jogam e, se o conselho não estiver em uso, só a prova. */
export function publishVolley(conselho: ChanceCouncil, states: Record<string, VolleyState>): PublishedVolley {
  if (!conselho.ativo) return { conselho };
  const r = (v: number) => Number(v.toFixed(3));
  return { conselho, estados: Object.fromEntries(Object.entries(states).map(([league, s]): [string, VolleyState] => {
    const oldest = Math.max(0, ...Object.values(s.epoca).map((x) => x[2])) - 400 * 86_400_000, alive = new Set(Object.entries(s.epoca).filter(([, x]) => x[2] >= oldest).map(([k]) => k));
    const slim = ({ media, casa, equipas }: CalendarNotes): CalendarNotes => ({ media: r(media), casa: r(casa), equipas: Object.fromEntries(Object.entries(equipas).filter(([k]) => alive.has(k)).map(([k, [o, d]]) => [k, [r(o), r(d)]])) });
    return [league, {
      calendario: slim(s.calendario), ...(s.pontos && s.erroPontos ? { pontos: slim(s.pontos), erroPontos: [r(s.erroPontos[0]), s.erroPontos[1]] as [number, number] } : {}),
      erro: [r(s.erro[0]), s.erro[1]], epoca: Object.fromEntries(Object.entries(s.epoca).filter(([k]) => alive.has(k))),
    }];
  })) };
}
export type VolleyOpinion = VolleyExpert & { empurra: number };
/** `null` quando não está em uso ou falta uma das equipas. */
export function volleyView(data: PublishedVolley | undefined, league: string, match: VolleyMatch, p: number): { p: number; opinioes: VolleyOpinion[] } | null {
  const state = data?.estados && own(data.estados, league);
  if (!data?.conselho.ativo || !state || gapIn(state.calendario, match) === null) return null;
  const values = volleyValues(state, match, p), opinioes = VOLLEY_EXPERTS.map((e, i) => ({ ...e, empurra: values[i] * (data.conselho.pesos[i] ?? 0) })).filter((o) => o.empurra !== 0);
  return { p: 1 / (1 + Math.exp(-logit(p) - opinioes.reduce((s, o) => s + o.empurra, 0))), opinioes };
}
