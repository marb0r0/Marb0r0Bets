/**
 * Pontos que cada equipa deve marcar: ataque e defesa atualizados jogo a jogo, com a vantagem de jogar em casa.
 * O mesmo cálculo serve para uma liga americana inteira e para o basquetebol europeu, onde as equipas se cruzam
 * em várias provas e cada campeonato tem o seu ritmo.
 */
import { councilOpinions, councilValues, type PublishedCouncil, type SportOpinion } from "./conselho-modalidades.ts";
import type { PublishedVolley } from "./conselho-voleibol.ts";
import type { PublishedTennis } from "./conselho-tenis.ts";
import type { GoalShape, Rhythm, ScoreRhythm, SetShape } from "./distribuicoes.ts";
import { eloKey } from "./elo.ts";
import { sportLeague } from "./ligas-modalidades.ts";

export type PointsGame = { league: string; at: number; home: string; away: string; hs: number; as: number; season: string; neutral?: boolean; titulares?: readonly [home: string, away: string] | null; batidas?: readonly [home: number, away: number] | null };
export type PointsTeam = { o: number; d: number; n: number; epoca: string; ultimo: number; forma: string };
export type PointsModel = {
  k: number; carry: number;
  casa: number; jogos: number;
  ligas: Record<string, { media: number; n: number }>;
  equipas: Record<string, PointsTeam>;
  /** Somas dos erros em jogos que o modelo não conhecia: total, margem e pontos de uma equipa. */
  erros: { n: number; total: number; margem: number; equipa: number };
};
export type PointsForecast = { home: number; away: number; games: number };

/** Jogos por equipa antes de a previsão contar. */
export const MIN_TEAM_GAMES = 8;

export const newPointsModel = (k: number, carry: number): PointsModel =>
  ({ k, carry, casa: 0, jogos: 0, ligas: {}, equipas: {}, erros: { n: 0, total: 0, margem: 0, equipa: 0 } });

const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);

export function forecastPoints(model: PointsModel, league: string, home: string, away: string, neutral = false, season?: string): PointsForecast | null {
  const h = own(model.equipas, eloKey(home)), a = own(model.equipas, eloKey(away)), l = own(model.ligas, league);
  if (!h || !a || !l || h === a) return null;
  // Uma época nova aproxima as equipas da média até haver jogos.
  const fade = (team: PointsTeam) => (season !== undefined && team.epoca !== season ? model.carry : 1);
  const edge = neutral ? 0 : model.casa / 2, fh = fade(h), fa = fade(a);
  return { home: Math.max(0.2, l.media + h.o * fh + a.d * fa + edge), away: Math.max(0.2, l.media + a.o * fa + h.d * fh - edge), games: Math.min(h.n, a.n) };
}

/** Prevê um jogo já acabado sem o conhecer e só depois aprende com ele. */
export function learnGame(model: PointsModel, game: PointsGame): PointsForecast | null {
  const team = (name: string): PointsTeam => {
    const key = eloKey(name);
    const found = own(model.equipas, key) ?? (model.equipas[key] = { o: 0, d: 0, n: 0, epoca: game.season, ultimo: 0, forma: "" });
    if (found.epoca !== game.season) { found.o *= model.carry; found.d *= model.carry; found.epoca = game.season; found.forma = ""; }
    return found;
  };
  const h = team(game.home), a = team(game.away);
  if (h === a) return null;
  const l = own(model.ligas, game.league) ?? (model.ligas[game.league] = { media: sportLeague(game.league)?.media ?? (game.hs + game.as) / 2, n: 0 });
  const seen = forecastPoints(model, game.league, game.home, game.away, game.neutral)!;
  const dh = game.hs - seen.home, da = game.as - seen.away;
  if (seen.games >= MIN_TEAM_GAMES) {
    const e = model.erros;
    e.n += 1; e.total += (dh + da) ** 2; e.margem += (dh - da) ** 2; e.equipa += (dh ** 2 + da ** 2) / 2;
  }
  // Uma equipa nova aprende depressa nos primeiros jogos.
  const step = (t: PointsTeam) => Math.max(model.k, 1 / (t.n + 12)) ;
  const sh = step(h), sa = step(a);
  h.o += sh * dh; a.d += sa * dh; a.o += sa * da; h.d += sh * da;
  l.media += Math.max(0.004, 0.5 / (l.n + 10)) * (dh + da) / 2;
  if (!game.neutral) model.casa += Math.max(0.004, 0.5 / (model.jogos + 25)) * (dh - da);
  l.n += 1; model.jogos += 1;
  for (const [t, won] of [[h, game.hs > game.as], [a, game.as > game.hs]] as const) {
    t.n += 1; t.ultimo = game.at;
    if (game.hs !== game.as) t.forma = (t.forma + (won ? "V" : "D")).slice(-5);
  }
  return seen;
}

/** O que segue para o ecrã: só o que é preciso para prever e as medidas do erro. */
export type PointsLeague = Pick<PointsModel, "k" | "carry" | "casa" | "ligas" | "equipas"> & {
  desvio: { total: number; margem: number; equipa: number };
  /** Acertos medidos por nível de aposta, em jogos que o modelo não conhecia. */
  medido: Partial<Record<string, { n: number; previsto: number; certo: number }>>;
  conselho?: PublishedCouncil;
  /** Desportos de poucos golos: como se distribuem os resultados. */
  forma?: GoalShape;
  /** Como costuma acabar um jogo que já vai a meio. */
  ritmo?: Rhythm;
  /** Nos desportos de golos e no futebol americano: como se marca em cada altura e com cada vantagem. */
  golos?: ScoreRhythm;
  /** Ténis e voleibol: como se joga um set, por piso. */
  sets?: Partial<Record<string, SetShape>>;
  /** Nome da equipa na app e o nome dela na fonte dos resultados. */
  nomes?: Record<string, string>;
};
/** Andebol português: tem modelo próprio, feito com os resultados da federação. */
export const HANDBALL_PT = "andebol-pt";
/** Voleibol português: força das equipas pelos resultados da federação; a forma dos sets é a da prova medida ao lado. */
export const VOLLEY_PT = { voleibol: { liga: "voleibol-pt", irma: "mens-college-volleyball" }, "voleibol-f": { liga: "voleibol-f-pt", irma: "womens-college-volleyball" } } as const;
export type PointsFile = { em: string; ligas: Record<string, PointsLeague>; tenis?: PublishedTennis; voleibol?: PublishedVolley };
/** Todo o basquetebol fora da América partilha as mesmas equipas. */
export const WORLD = "basquete";
/** Provas lidas noutra fonte. O voleibol joga-se com as mesmas regras do universitário, que já foi medido. */
const ELSEWHERE: Record<string, string> = { andebol: "andebol", [HANDBALL_PT]: HANDBALL_PT, "voleibol-pt": "voleibol-pt", "voleibol-f-pt": "voleibol-f-pt", voleibol: "mens-college-volleyball", "voleibol-f": "womens-college-volleyball" };
export const pointsGroup = (league: string): string => own(ELSEWHERE, league) ?? sportLeague(league)?.grupo ?? WORLD;

export const deviations = (model: PointsModel) => {
  const { n, total, margem, equipa } = model.erros, sd = (sum: number) => Number(Math.sqrt(sum / Math.max(1, n)).toFixed(3));
  return { total: sd(total), margem: sd(margem), equipa: sd(equipa) };
};
export function publishModel(model: PointsModel, medido: PointsLeague["medido"], oldest: number): PointsLeague {
  const r = (v: number) => Number(v.toFixed(3));
  return {
    k: model.k, carry: model.carry, casa: r(model.casa), desvio: deviations(model), medido,
    ligas: Object.fromEntries(Object.entries(model.ligas).map(([id, l]) => [id, { media: r(l.media), n: l.n }])),
    equipas: Object.fromEntries(Object.entries(model.equipas).filter(([, t]) => t.ultimo >= oldest).map(([id, t]) => [id, { ...t, o: r(t.o), d: r(t.d) }])),
  };
}

let current: PointsFile | null = null;
export function setPoints(file: PointsFile | null): void { current = file; }
export type PointsView = PointsForecast & { sd: PointsLeague["desvio"]; formHome: string; formAway: string; lastHome: number; lastAway: number; mean: number; forma?: GoalShape; opinioes: SportOpinion[] };
/** Previsão para um jogo por disputar. `null` quando falta histórico de uma das equipas. */
export function pointsView(league: string, home: string, away: string, at: number, neutral = false, titulares: readonly [home: string, away: string] | null = null): PointsView | null {
  const data = current ? own(current.ligas, pointsGroup(league)) : undefined;
  if (!data) return null;
  const seen = forecastPoints({ ...data, jogos: 0, erros: { n: 0, total: 0, margem: 0, equipa: 0 } }, league, home, away, neutral);
  const h = own(data.equipas, eloKey(home)), a = own(data.equipas, eloKey(away));
  if (!seen || !h || !a || seen.games < MIN_TEAM_GAMES || !(data.desvio.total > 0)) return null;
  const mean = data.ligas[league].media * 2, council = data.conselho;
  const opinioes = council?.estado && Number.isFinite(at)
    ? councilOpinions(council.resultado, council.sport, councilValues(council.estado, { league, at, home, away, neutral, titulares }, { ...council, home: seen.home, away: seen.away, mean, edge: data.casa })) : [];
  // Os especialistas corrigem a margem e o total; cada equipa fica com metade de cada correção.
  const push = (tipo: SportOpinion["tipo"]) => opinioes.reduce((s, o) => s + (o.tipo === tipo ? o.pontos : 0), 0) / 2, margin = push("margem"), total = push("total");
  return { ...seen, home: Math.max(0.2, seen.home + total + margin), away: Math.max(0.2, seen.away + total - margin), opinioes, forma: data.forma, sd: data.desvio, formHome: h.forma, formAway: a.forma, lastHome: h.ultimo, lastAway: a.ultimo, mean };
}
/** Forma de uma equipa, mesmo quando ainda não há jogos que cheguem para prever. */
export function teamForm(league: string, name: string): PointsTeam | null {
  return (current && own(own(current.ligas, pointsGroup(league))?.equipas ?? {}, eloKey(name))) || null;
}
export const leagueData = (league: string): PointsLeague | null => (current && (own(current.ligas, league) ?? own(current.ligas, pointsGroup(league)))) || null;
export const measuredTiers = (league: string): PointsLeague["medido"] | null =>
  (current && (own(current.ligas, league) ?? own(current.ligas, pointsGroup(league)))?.medido) || null;
/** O que está carregado: a página dos agentes mostra a prova de cada modalidade. */
export const pointsFile = (): PointsFile | null => current;
export const tennisCouncil = (): PublishedTennis | undefined => current?.tenis;
export const volleyCouncil = (): PublishedVolley | undefined => current?.voleibol;
