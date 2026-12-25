/**
 * Como acaba a época: joga muitas vezes os jogos que faltam, com os golos esperados do nosso modelo.
 *
 * Só para campeonatos a duas voltas, em que os jogos que faltam são os pares ainda por jogar. As pontuações vêm dos
 * resultados; castigos de pontos não são conhecidos. Teste na época 2025/26: ver "Fim da época" em docs/AGENT_ARCHITECTURE.md.
 */
import { blendClubElo, clubEloFor, type ClubElo } from "./club-elo.ts";
import { estimateShotStrength, stretchTotal } from "./shot-strength.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

/** Lugares que interessam: `[nome, primeiro, último]`, contados do topo ou do fundo quando negativos. */
export type Zone = { id: string; nome: string; de: number; ate: number };
const zone = (id: string, nome: string, de: number, ate: number): Zone => ({ id, nome, de, ate });
const TITLE = zone("titulo", "Campeão", 1, 1);
export const SEASON_LEAGUES: Record<string, { equipas: number; zonas: Zone[] }> = {
  "por.1": { equipas: 18, zonas: [TITLE, zone("topo", "3 primeiros", 1, 3), zone("descida", "3 últimos", -3, -1)] },
  "eng.1": { equipas: 20, zonas: [TITLE, zone("topo", "4 primeiros", 1, 4), zone("descida", "3 últimos", -3, -1)] },
  "esp.1": { equipas: 20, zonas: [TITLE, zone("topo", "4 primeiros", 1, 4), zone("descida", "3 últimos", -3, -1)] },
  "ita.1": { equipas: 20, zonas: [TITLE, zone("topo", "4 primeiros", 1, 4), zone("descida", "3 últimos", -3, -1)] },
  "ger.1": { equipas: 18, zonas: [TITLE, zone("topo", "4 primeiros", 1, 4), zone("descida", "3 últimos", -3, -1)] },
  "fra.1": { equipas: 18, zonas: [TITLE, zone("topo", "4 primeiros", 1, 4), zone("descida", "3 últimos", -3, -1)] },
  "ned.1": { equipas: 18, zonas: [TITLE, zone("topo", "3 primeiros", 1, 3), zone("descida", "3 últimos", -3, -1)] },
  "tur.1": { equipas: 18, zonas: [TITLE, zone("topo", "3 primeiros", 1, 3), zone("descida", "3 últimos", -3, -1)] },
  "eng.2": { equipas: 24, zonas: [TITLE, zone("topo", "2 primeiros", 1, 2), zone("descida", "3 últimos", -3, -1)] },
  "esp.2": { equipas: 22, zonas: [TITLE, zone("topo", "2 primeiros", 1, 2), zone("descida", "4 últimos", -4, -1)] },
  "ger.2": { equipas: 18, zonas: [TITLE, zone("topo", "2 primeiros", 1, 2), zone("descida", "3 últimos", -3, -1)] },
  "ita.2": { equipas: 20, zonas: [TITLE, zone("topo", "2 primeiros", 1, 2), zone("descida", "3 últimos", -3, -1)] },
};

export type SeasonRow = { equipa: string; jogos: number; pontos: number; golos: number; /** Média de pontos no fim. */ fim: number; zonas: Record<string, number> };
/** Hipóteses de título, segunda a segunda, das equipas que lutaram por ele. */
export type TitleRace = { datas: string[]; equipas: Array<{ nome: string; valores: number[] }> };
export type SeasonFile = { em: string; ligas: Record<string, SeasonRow[]>; corrida?: Record<string, TitleRace> };
/** Subir quando o modelo mudar: as semanas passadas voltam a ser contadas com as contas novas. */
export const RACE_VERSION = 1;
const RACE_TEAMS = 4, WEEK = 7 * 86_400_000;

const SEASON_BREAK_MS = 40 * 86_400_000;
const MIN_PLAYED = 6;

/** Jogos da época em curso: desde a última paragem longa, uma vez por par casa-fora. */
export function currentSeason(history: HistoricalMatchResult[], leagueId: string, at: number): HistoricalMatchResult[] {
  const games = history.filter((g) => g.leagueId === leagueId && Date.parse(g.kickoff) < at).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  let start = 0;
  for (let i = 1; i < games.length; i++) if (Date.parse(games[i].kickoff) - Date.parse(games[i - 1].kickoff) > SEASON_BREAK_MS) start = i;
  const seen = new Set<string>();
  return games.slice(start).filter((g) => { const key = `${g.home}|${g.away}`; return !seen.has(key) && Boolean(seen.add(key)); });
}

/** Sorteio repetível: os mesmos dados dão sempre as mesmas percentagens. */
function generator(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296; };
}
function poisson(mean: number, random: () => number): number {
  const limit = Math.exp(-mean);
  let k = 0, p = random();
  while (p > limit) { k += 1; p *= random(); }
  return k;
}

export function simulateSeason(history: HistoricalMatchResult[], leagueId: string, at: number, options: { runs?: number; elo?: (home: string, away: string) => ClubElo | null } = {}): SeasonRow[] | null {
  const league = SEASON_LEAGUES[leagueId];
  if (!league) return null;
  const { runs = 5000, elo = (home, away) => clubEloFor(leagueId, home, away) } = options;
  const played = currentSeason(history, leagueId, at), teams = [...new Set(played.flatMap((g) => [g.home, g.away]))].sort();
  const n = teams.length, index = new Map(teams.map((name, i) => [name, i]));
  if (n !== league.equipas || played.length >= n * (n - 1)) return null;
  const points = new Float64Array(n), diff = new Float64Array(n), games = new Uint16Array(n), scored = new Float64Array(n), done = new Set<number>();
  for (const g of played) {
    const h = index.get(g.home)!, a = index.get(g.away)!, d = g.homeGoals - g.awayGoals;
    points[h] += d > 0 ? 3 : d === 0 ? 1 : 0; points[a] += d < 0 ? 3 : d === 0 ? 1 : 0;
    diff[h] += d; diff[a] -= d; scored[h] += g.homeGoals; scored[a] += g.awayGoals; games[h] += 1; games[a] += 1; done.add(h * n + a);
  }
  if (Math.min(...games) < MIN_PLAYED) return null;
  const rows = history.filter((g) => g.leagueId === leagueId && Date.parse(g.kickoff) < at), kickoff = new Date(at).toISOString();
  const left: Array<[home: number, away: number, xh: number, xa: number]> = [];
  for (let h = 0; h < n; h++) for (let a = 0; a < n; a++) {
    if (h === a || done.has(h * n + a)) continue;
    const e = estimateShotStrength(rows, { leagueId, kickoff, home: teams[h], away: teams[a] });
    if (e.homeXg === null || e.awayXg === null) return null;
    const club = elo(teams[h], teams[a]);
    const [xh, xa] = stretchTotal(...(club ? blendClubElo(leagueId, e.homeXg, e.awayXg, club) : [e.homeXg, e.awayXg] as [number, number]));
    left.push([h, a, xh, xa]);
  }
  const random = generator(played.length * 7919 + Math.round(points.reduce((s, v) => s + v, 0)));
  const counts = league.zonas.map(() => new Uint32Array(n)), total = new Float64Array(n), p = new Float64Array(n), d = new Float64Array(n), s = new Float64Array(n), order = Array.from({ length: n }, (_, i) => i);
  for (let run = 0; run < runs; run++) {
    p.set(points); d.set(diff); s.set(scored);
    for (const [h, a, xh, xa] of left) {
      const gh = poisson(xh, random), ga = poisson(xa, random);
      p[h] += gh > ga ? 3 : gh === ga ? 1 : 0; p[a] += ga > gh ? 3 : gh === ga ? 1 : 0;
      d[h] += gh - ga; d[a] += ga - gh; s[h] += gh; s[a] += ga;
    }
    order.sort((x, y) => p[y] - p[x] || d[y] - d[x] || s[y] - s[x]);
    for (let i = 0; i < n; i++) total[i] += p[i];
    league.zonas.forEach(({ de, ate }, z) => { for (let r = de > 0 ? de - 1 : n + de; r <= (ate > 0 ? ate - 1 : n + ate); r++) counts[z][order[r]] += 1; });
  }
  return teams.map((equipa, i): SeasonRow => ({
    equipa, jogos: games[i], pontos: points[i], golos: diff[i], fim: Number((total[i] / runs).toFixed(1)),
    zonas: Object.fromEntries(league.zonas.map((z, k) => [z.id, Number((counts[k][i] / runs).toFixed(3))])),
  })).sort((x, y) => y.pontos - x.pontos || y.golos - x.golos);
}

/** Todas as equipas de uma semana, para se poder escolher depois quem aparece. */
export type RacePoint = Record<string, number>;
export type RaceStore = { v: number; ligas: Record<string, Record<string, RacePoint>> };

/** Segundas-feiras da época em curso, até agora. */
export function raceDates(history: HistoricalMatchResult[], leagueId: string, now: number): number[] {
  const season = currentSeason(history, leagueId, now);
  if (!season.length) return [];
  const first = Date.parse(season[0].kickoff), monday = Math.ceil((first - 4 * 86_400_000) / WEEK) * WEEK + 4 * 86_400_000;
  const dates: number[] = [];
  for (let at = monday; at < now; at += WEEK) dates.push(at);
  return dates;
}

/** Junta as semanas guardadas à previsão de hoje. Cada semana foi calculada só com os jogos até essa data. */
export function titleRace(points: Record<string, RacePoint>, dates: number[], today: SeasonRow[], now: number): TitleRace | null {
  const weeks = dates.map((at) => new Date(at).toISOString().slice(0, 10)).filter((d) => points[d]);
  if (weeks.length < 2) return null;
  const last = Object.fromEntries(today.map((r) => [r.equipa, r.zonas.titulo ?? 0]));
  const all = [...weeks.map((d) => points[d]), last], best = (name: string) => Math.max(...all.map((p) => p[name] ?? 0));
  const names = Object.keys(last).filter((name) => best(name) >= 0.05).sort((a, b) => last[b] - last[a] || best(b) - best(a)).slice(0, RACE_TEAMS);
  return names.length ? { datas: [...weeks, new Date(now).toISOString().slice(0, 10)], equipas: names.map((nome) => ({ nome, valores: all.map((p) => p[nome] ?? 0) })) } : null;
}
