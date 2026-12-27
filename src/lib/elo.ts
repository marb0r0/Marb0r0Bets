/**
 * Elo para as outras modalidades: margem de vitória, descanso e, no ténis, piso.
 *
 * Os parâmetros de partida foram medidos em jogos que o modelo não conhecia (docs/AGENT_ARCHITECTURE.md).
 * A recolha volta a escolher entre poucas alternativas com os jogos mais antigos e mede nos mais recentes
 * contra o método anterior (percentagem de vitórias). Só entra em uso onde provou ser melhor.
 */
import { pairedBootstrapMeanDiff } from "./forecast-metrics.ts";

export type Surface = "piso rápido" | "terra batida" | "relva";
export type EloGame = {
  at: number;
  home: string; away: string;
  homeScore: number; awayScore: number;
  /** Época: as equipas aproximam-se da média ao mudar. */
  season: string;
  neutral?: boolean;
  surface?: Surface | null;
};
export type EloParams = { k: number; home: number; carry: number; rest: number };
export type EloTeam = { r: number; n: number; ultimo: number; epoca: string; pisos?: Partial<Record<Surface, [rating: number, matches: number]>> };
export type EloLeague = {
  modelo: "equipas" | "tenis";
  jogos: number; parametros: EloParams; participantes: Record<string, EloTeam>;
  teste: EloTest | null;
};
export type EloTest = {
  n: number; desde: string;
  /** Log Loss: menos é melhor. */
  perda: number; perdaAnterior: number;
  diferenca: number; intervalo: [number, number];
  provado: boolean;
};
export type EloFile = { em: string; ligas: Record<string, EloLeague> };

const DAY = 86_400_000;
export const ELO_START: Record<string, EloParams> = {
  nba: { k: 10, home: 65, carry: 0.65, rest: 45 },
  wnba: { k: 14, home: 55, carry: 0.6, rest: 30 },
  nfl: { k: 20, home: 45, carry: 0.6, rest: 30 },
  nhl: { k: 6, home: 35, carry: 0.7, rest: 20 },
  mlb: { k: 4, home: 24, carry: 0.67, rest: 0 },
  "nba-development": { k: 12, home: 45, carry: 0.4, rest: 20 },
  "ncaa-m": { k: 22, home: 65, carry: 0.6, rest: 0 },
  "ncaa-f": { k: 24, home: 60, carry: 0.6, rest: 0 },
  "mens-college-hockey": { k: 14, home: 45, carry: 0.6, rest: 0 },
  "college-football": { k: 30, home: 55, carry: 0.6, rest: 0 },
  "rugbi-clubes": { k: 20, home: 80, carry: 0.8, rest: 0 },
  "rugbi-sul": { k: 20, home: 60, carry: 0.7, rest: 0 },
  "rugbi-selecoes": { k: 30, home: 50, carry: 0.95, rest: 0 },
  afl: { k: 18, home: 50, carry: 0.7, rest: 0 },
  nll: { k: 14, home: 40, carry: 0.6, rest: 0 },
  pll: { k: 14, home: 0, carry: 0.6, rest: 0 },
  "womens-college-volleyball": { k: 40, home: 45, carry: 0.6, rest: 0 },
  "mens-college-volleyball": { k: 40, home: 45, carry: 0.6, rest: 0 },
  andebol: { k: 14, home: 60, carry: 0.75, rest: 0 },
  voleibol: { k: 28, home: 40, carry: 0.7, rest: 0 },
  "voleibol-f": { k: 28, home: 40, carry: 0.7, rest: 0 },
  atp: { k: 250, home: 0, carry: 1, rest: 0 },
  wta: { k: 250, home: 0, carry: 1, rest: 0 },
};
export const isTennis = (league: string) => league === "atp" || league === "wta";
/** Um torneio misto traz as duas provas em ambos os circuitos: cada um fica só com a sua. */
export const isOwnSingles = (league: string, slug: string | undefined) => slug === (league === "wta" ? "womens-singles" : "mens-singles");
export const eloKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const expected = (gap: number) => 1 / (1 + 10 ** (-gap / 400));
const daysOff = (team: EloTeam, at: number) => (team.ultimo ? Math.min(3, Math.max(0, (at - team.ultimo) / DAY)) : 3);

/** Diferença de rating a favor da casa, já com casa e descanso. */
function gap(h: EloTeam, a: EloTeam, game: { at: number; neutral?: boolean }, p: EloParams): number {
  const tired = (team: EloTeam) => (daysOff(team, game.at) < 1.5 ? 1 : 0);
  return h.r - a.r + (game.neutral ? 0 : p.home) + p.rest * (tired(a) - tired(h));
}

function tennisRating(player: EloTeam, surface: Surface | null | undefined): number {
  const own = surface ? player.pisos?.[surface] : undefined;
  if (!own) return player.r;
  // Metade do peso é do piso quando há jogos que cheguem nele.
  const weight = 0.5 * Math.min(1, own[1] / 15);
  return (1 - weight) * player.r + weight * own[0];
}

export function eloProbability(
  league: Pick<EloLeague, "modelo" | "parametros">, home: EloTeam, away: EloTeam,
  game: { at: number; neutral?: boolean; surface?: Surface | null },
): number {
  if (league.modelo === "tenis") return expected(tennisRating(home, game.surface) - tennisRating(away, game.surface));
  return expected(gap(home, away, game, league.parametros));
}

export type EloForecast = { at: number; p: number; previous: number | null; won: 0 | 1 | 0.5; matches: number };

/** Percorre os jogos por ordem: cada previsão só conhece os anteriores. */
export function runElo(league: string, games: EloGame[], params: EloParams): { participantes: Record<string, EloTeam>; previsoes: EloForecast[] } {
  const tennis = isTennis(league);
  const teams = new Map<string, EloTeam>();
  const record = new Map<string, [wins: number, games: number]>();
  const previsoes: EloForecast[] = [];
  const get = (name: string, season: string): EloTeam => {
    const id = eloKey(name);
    let team = teams.get(id);
    if (!team) teams.set(id, (team = { r: 1500, n: 0, ultimo: 0, epoca: season }));
    if (team.epoca !== season) { team.r = 1500 + (team.r - 1500) * params.carry; team.epoca = season; }
    return team;
  };
  for (const game of [...games].sort((a, b) => a.at - b.at)) {
    const h = get(game.home, game.season), a = get(game.away, game.season);
    if (h === a) continue;
    const p = eloProbability({ modelo: tennis ? "tenis" : "equipas", parametros: params }, h, a, game);
    const margin = game.homeScore - game.awayScore;
    const won = margin > 0 ? 1 : margin < 0 ? 0 : 0.5;
    const season = tennis ? "" : game.season;
    const past = (name: string) => record.get(`${eloKey(name)}|${season}`) ?? [0, 0];
    const [hw, hg] = past(game.home), [aw, ag] = past(game.away);
    previsoes.push({ at: game.at, p, previous: winRateForecast(hw, hg, aw, ag, tennis), won, matches: Math.min(h.n, a.n) });
    record.set(`${eloKey(game.home)}|${season}`, [hw + won, hg + 1]);
    record.set(`${eloKey(game.away)}|${season}`, [aw + 1 - won, ag + 1]);

    if (tennis) {
      const step = (n: number) => params.k / (n + 5) ** 0.4;
      const surprise = won - expected(h.r - a.r);
      const surface = game.surface;
      if (surface) {
        const own = (player: EloTeam): [number, number] => ((player.pisos ??= {})[surface] ??= [player.r, 0]);
        const hs = own(h), as = own(a);
        const s = won - expected(hs[0] - as[0]);
        hs[0] += step(hs[1]) * s; as[0] -= step(as[1]) * s;
        hs[1] += 1; as[1] += 1;
      }
      h.r += step(h.n) * surprise; a.r -= step(a.n) * surprise;
    } else {
      const lead = gap(h, a, game, params) * (margin >= 0 ? 1 : -1);
      // Vencer por mais conta mais, e menos quando já se era muito favorito.
      const size = margin === 0 ? 1 : Math.log(Math.abs(margin) + 1) * (2.2 / (lead * 0.001 + 2.2));
      const change = params.k * size * (won - p);
      h.r += change; a.r -= change;
    }
    h.n += 1; a.n += 1;
    h.ultimo = game.at; a.ultimo = game.at;
  }
  return { participantes: Object.fromEntries(teams), previsoes };
}

/** O método anterior: Log5 com a percentagem de vitórias, encolhido com pouca amostra. */
export function winRateForecast(hw: number, hg: number, aw: number, ag: number, tennis = false): number | null {
  if (hg < 8 || ag < 8) return null;
  const clamp = (v: number) => Math.min(0.9, Math.max(0.1, v));
  const pa = clamp(hw / hg + (tennis ? 0 : 0.035)), pb = clamp(aw / ag);
  const raw = (pa - pa * pb) / (pa + pb - 2 * pa * pb);
  const n = Math.min(hg, ag);
  return 0.5 + (raw - 0.5) * (n / (n + 14));
}

const loss = (p: number, won: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return -(won * Math.log(q) + (1 - won) * Math.log(1 - q));
};
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const round = (v: number, d = 4) => Number(v.toFixed(d));

const MIN_GAMES = 400, MIN_TEST = 200;

/** Escolhe parâmetros com os 60% mais antigos, mede nos 40% mais recentes e devolve os ratings de hoje. */
export function buildEloLeague(league: string, games: EloGame[]): EloLeague {
  const start = ELO_START[league] ?? ELO_START.nba;
  const sorted = [...games].sort((a, b) => a.at - b.at);
  const cut = sorted[Math.floor(sorted.length * 0.6)]?.at ?? 0;
  let best = start;
  let teste: EloTest | null = null;
  if (sorted.length >= MIN_GAMES) {
    const older = sorted.filter((g) => g.at < cut);
    // O primeiro terço serve só para os ratings assentarem.
    const settled = older[Math.floor(older.length / 3)]?.at ?? 0;
    const score = (p: EloParams) => mean(runElo(league, older, p).previsoes.filter((f) => f.at >= settled).map((f) => loss(f.p, f.won)));
    let lowest = score(start);
    const options: Array<Partial<EloParams>> = isTennis(league)
      ? [0.7, 0.85, 1.2].map((x) => ({ k: start.k * x }))
      : [
          ...[0.5, 0.75, 1.4, 2].map((x) => ({ k: start.k * x })),
          ...[0.5, 0.75, 1.25].map((x) => ({ home: start.home * x })),
          ...[0.5, 0.8].map((carry) => ({ carry })),
          ...[0, 0.5, 1.5].map((x) => ({ rest: start.rest * x })),
        ];
    for (const option of options) {
      const next = { ...best, ...option };
      const value = score(next);
      if (value < lowest - 1e-4) { lowest = value; best = next; }
    }
    const measured = runElo(league, sorted, best).previsoes.filter((f) => f.at >= cut && f.previous !== null);
    const diff = pairedBootstrapMeanDiff(measured.map((f) => loss(f.p, f.won) - loss(f.previous!, f.won)), { iterations: 1000 });
    if (diff && measured.length >= MIN_TEST) {
      teste = {
        n: measured.length, desde: new Date(cut).toISOString().slice(0, 10),
        perda: round(mean(measured.map((f) => loss(f.p, f.won)))), perdaAnterior: round(mean(measured.map((f) => loss(f.previous!, f.won)))),
        diferenca: round(diff.mean), intervalo: [round(diff.low), round(diff.high)], provado: diff.high < 0,
      };
    }
  }
  const { participantes } = runElo(league, sorted, best);
  const recent = (sorted[sorted.length - 1]?.at ?? 0) - 400 * DAY;
  return {
    modelo: isTennis(league) ? "tenis" : "equipas", jogos: sorted.length,
    parametros: { k: round(best.k, 1), home: round(best.home, 1), carry: best.carry, rest: round(best.rest, 1) },
    participantes: Object.fromEntries(Object.entries(participantes).filter(([, t]) => t.ultimo >= recent).map(([id, t]) => [id, {
      ...t, r: round(t.r, 1),
      ...(t.pisos ? { pisos: Object.fromEntries(Object.entries(t.pisos).map(([s, [r, n]]) => [s, [round(r, 1), n]])) as EloTeam["pisos"] } : {}),
    }])),
    teste,
  };
}

/** Piso pelo nome do torneio; sem nome conhecido, pela altura do ano em que a relva e a terra dominam. */
export function tennisSurface(tournament: string, at: number): Surface {
  const name = eloKey(tournament);
  if (/wimbledon|halle|queen|eastbourne|hertogenbosch|libema|mallorca|bad homburg|berlin|nottingham|newport|birmingham|boss open|grass/.test(name)) return "relva";
  if (/roland garros|french open|monte carlo|madrid|rome|italian|internazionali|barcelona|hamburg|munich|bmw open|estoril|geneva|lyon|marrakech|houston|bucharest|buenos aires|rio |cordoba|santiago|bastad|gstaad|kitzbuhel|umag|charleston|strasbourg|rabat|bogota|palermo|prague|iasi|budapest|lausanne|clay/.test(`${name} `)) return "terra batida";
  if (/open|masters|finals|indoor|cup/.test(name)) return "piso rápido";
  const month = new Date(at).getUTCMonth() + 1;
  return month === 6 ? "relva" : month === 4 || month === 5 ? "terra batida" : "piso rápido";
}

let current: EloFile | null = null;
export function setElo(file: EloFile | null): void { current = file; }

export type EloView = { home: number; away: number; matches: number; test: EloTest };
/** Previsão do Elo para um jogo por começar, só nas ligas onde provou ser melhor. */
export function eloForecast(league: string, game: { home: string; away: string; at: number; surface?: Surface | null }): EloView | null {
  const data = current?.ligas[league];
  const test = data?.teste;
  const home = data?.participantes[eloKey(game.home)], away = data?.participantes[eloKey(game.away)];
  if (!data || !test?.provado || !home || !away || home === away) return null;
  const matches = Math.min(home.n, away.n);
  if (matches < 15 || !Number.isFinite(game.at)) return null;
  const p = Math.min(0.97, Math.max(0.03, eloProbability(data, home, away, game)));
  return { home: round(p), away: round(1 - p), matches, test };
}
