/**
 * Elo de clubes que junta campeonatos, taças e provas europeias.
 *
 * O modelo das equipas só compara equipas do mesmo campeonato: numa taça ou na Champions quase não tinha dados.
 * Aqui cada jogo de qualquer prova conta, e o nível de partida vem do campeonato. Parâmetros escolhidos nos primeiros
 * 55% dos jogos recolhidos e medidos nos restantes; ver "Elo de clubes" em docs/AGENT_ARCHITECTURE.md.
 */
import type { HistoricalMatchResult } from "./team-strength.ts";

const K = 32;
const HOME_POINTS = 65;
/** Golos de diferença que valem 400 pontos. */
const GOALS_PER_400 = 2.3;
/** Peso do Elo na diferença entre equipas, quando o modelo do campeonato também tem dados. */
const LEAGUE_WEIGHT = 0.3, CUP_WEIGHT = 0.65;
/** Total de golos quando só há Elo: sobe com a diferença de nível. */
const BASE_TOTAL = 2.65, TOTAL_PER_GAP = 0.6;
const MIN_REST = 0.35;
export const MIN_ELO_GAMES = 5;

const LEVEL: Record<string, number> = {
  "eng.1": 1800, "eng.2": 1600, "eng.3": 1460, "eng.4": 1360, "eng.5": 1260, "esp.1": 1750, "esp.2": 1540, "ger.1": 1745, "ger.2": 1530,
  "ita.1": 1745, "ita.2": 1510, "fra.1": 1690, "fra.2": 1480, "por.1": 1560, "ned.1": 1580, "ned.2": 1330, "bel.1": 1560, "tur.1": 1530,
  "aut.1": 1480, "sco.1": 1430, "sco.2": 1230, "gre.1": 1500, "den.1": 1480, "nor.1": 1470, "swe.1": 1430, "rus.1": 1520,
  "bra.1": 1650, "bra.2": 1480, "arg.1": 1600, "mex.1": 1530, "usa.1": 1480, "col.1": 1480, "uru.1": 1450, "chi.1": 1420, "ecu.1": 1500, "par.1": 1470, "per.1": 1380,
  "aus.1": 1400, "jpn.1": 1520, "ksa.1": 1520, "chn.1": 1350, "ind.1": 1200, "rsa.1": 1350,
};
/** Clubes que só aparecem nas taças: abaixo do último escalão com campeonato recolhido. */
const LOWER: Record<string, number> = { por: 1300, fra: 1300, ita: 1330, esp: 1350, ger: 1350, eng: 1130, uefa: 1470, conmebol: 1470 };
const SOUTH_AMERICA = new Set(["bra", "arg", "col", "uru", "chi", "ecu", "par", "per"]);
const OTHER_CONTINENTS = new Set([...SOUTH_AMERICA, "mex", "usa", "aus", "jpn", "ksa", "chn", "ind", "rsa"]);

/** Só provas de clubes seniores masculinos: "Arsenal" também é o nome da equipa feminina. */
const CUPS = new Set([
  "por.taca.portugal", "eng.fa", "eng.league_cup", "eng.charity", "esp.copa_del_rey", "esp.super_cup", "ita.coppa_italia", "ita.super_cup", "ger.dfb_pokal", "ger.super_cup",
  "fra.coupe_de_france", "fra.super_cup", "ned.cup", "ned.supercup", "sco.tennents", "sco.cis", "bra.copa_do_brazil", "bra.supercopa_do_brazil", "arg.copa", "arg.supercopa",
  "arg.trofeo_de_la_campeones", "chi.copa_chi", "chi.super_cup", "col.copa", "col.superliga", "ksa.kings.cup", "mex.campeon",
  "uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.champions_qual", "uefa.europa_qual", "uefa.europa.conf_qual", "uefa.super_cup", "conmebol.libertadores", "conmebol.sudamericana",
]);
export const isClubCup = (leagueId: string): boolean => CUPS.has(leagueId);
export const hasClubElo = (leagueId: string): boolean => leagueId in LEVEL || CUPS.has(leagueId);

/** "país|clube" → [pontos, jogos]. Os homónimos de países diferentes ficam separados. */
export type ClubEloFile = { em: string; clubes: Record<string, [elo: number, jogos: number]> };
export type ClubElo = { /** Diferença esperada em golos, com o fator casa. */ gap: number; games: [home: number, away: number] };

const countryOf = (leagueId: string) => leagueId.split(".")[0];
const isInternational = (country: string) => country === "uefa" || country === "conmebol";

type Ratings = Map<string, { elo: number; games: number }>;
class Book {
  readonly ratings: Ratings;
  private countries = new Map<string, Set<string>>();
  constructor(entries: Iterable<[string, { elo: number; games: number }]> = []) {
    this.ratings = new Map(entries);
    for (const key of this.ratings.keys()) this.index(key);
  }
  private index(key: string) {
    const cut = key.indexOf("|"), name = key.slice(cut + 1), set = this.countries.get(name) ?? new Set<string>();
    set.add(key.slice(0, cut));
    this.countries.set(name, set);
  }
  keyOf(leagueId: string, name: string): string {
    const country = countryOf(leagueId);
    if (!isInternational(country)) return `${country}|${name}`;
    const own = [...(this.countries.get(name) ?? [])].filter((c) => !isInternational(c) && (country === "conmebol" ? SOUTH_AMERICA.has(c) : !OTHER_CONTINENTS.has(c)));
    // Entre homónimos do mesmo continente, quem joga lá fora costuma ser o mais forte.
    const best = own.map((c) => `${c}|${name}`).sort((a, b) => this.ratings.get(b)!.elo - this.ratings.get(a)!.elo)[0];
    return best ?? `${country}|${name}`;
  }
  get(leagueId: string, name: string, levelOf?: Map<string, number>) {
    const key = this.keyOf(leagueId, name), country = countryOf(leagueId);
    return { key, value: this.ratings.get(key) ?? { elo: levelOf?.get(key) ?? LEVEL[leagueId] ?? LOWER[country] ?? 1250, games: 0 } };
  }
  set(key: string, value: { elo: number; games: number }) {
    if (!this.ratings.has(key)) { this.ratings.set(key, value); this.index(key); } else this.ratings.set(key, value);
  }
}

const gapOf = (home: number, away: number, neutral: boolean) => ((home + (neutral ? 0 : HOME_POINTS) - away) / 400) * GOALS_PER_400;

/** Percorre os jogos por ordem. `before` recebe o Elo que se conhecia antes de cada um. */
export function buildClubElo(history: HistoricalMatchResult[], now: string, before?: (game: HistoricalMatchResult, elo: ClubElo) => void): ClubEloFile {
  const games = history.filter((g) => hasClubElo(g.leagueId) && Number.isFinite(Date.parse(g.kickoff))).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  // Um clube começa no nível do campeonato em que joga, mesmo que apareça primeiro numa taça.
  const levels = new Map<string, number>();
  for (const g of games) {
    const level = LEVEL[g.leagueId];
    if (level === undefined) continue;
    for (const name of [g.home, g.away]) { const key = `${countryOf(g.leagueId)}|${name}`; if (!levels.has(key)) levels.set(key, level); }
  }
  const book = new Book([...levels].map(([key, elo]) => [key, { elo, games: 0 }]));
  for (const g of games) {
    const home = book.get(g.leagueId, g.home, levels), away = book.get(g.leagueId, g.away, levels);
    before?.(g, { gap: gapOf(home.value.elo, away.value.elo, false), games: [home.value.games, away.value.games] });
    const expected = 1 / (1 + 10 ** (-(home.value.elo + HOME_POINTS - away.value.elo) / 400));
    const diff = g.homeGoals - g.awayGoals, margin = Math.abs(diff);
    const weight = margin < 2 ? 1 : margin === 2 ? 1.5 : (11 + margin) / 8;
    const change = K * weight * ((diff > 0 ? 1 : diff === 0 ? 0.5 : 0) - expected);
    book.set(home.key, { elo: home.value.elo + change, games: home.value.games + 1 });
    book.set(away.key, { elo: away.value.elo - change, games: away.value.games + 1 });
  }
  return { em: now, clubes: Object.fromEntries([...book.ratings].filter(([, v]) => v.games > 0).map(([key, v]) => [key, [Math.round(v.elo), v.games]])) };
}

let current: Book | null = null, loaded = "";
/** O servidor e a recolha carregam-no antes de lerem os jogos; os jogos chegam à app já com o Elo. */
export function setClubElo(file: ClubEloFile | null): void {
  if (file && file.em === loaded && current) return;
  const entries = file && typeof file.clubes === "object" && file.clubes ? Object.entries(file.clubes) : [];
  const valid = entries.filter(([key, v]) => key.includes("|") && Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]));
  current = valid.length ? new Book(valid.map(([key, [elo, games]]) => [key, { elo, games }])) : null;
  loaded = current ? file!.em : "";
}
export function clubEloFor(leagueId: string, home: string, away: string, neutral = false): ClubElo | null {
  if (!current || !hasClubElo(leagueId)) return null;
  const h = current.get(leagueId, home).value, a = current.get(leagueId, away).value;
  // Sem nenhum jogo conhecido de ambas, o Elo não diz nada que a média não diga.
  return h.games + a.games ? { gap: Number(gapOf(h.elo, a.elo, neutral).toFixed(3)), games: [h.games, a.games] } : null;
}

const split = (total: number, gap: number): [number, number] => {
  const sum = Math.max(total, Math.abs(gap) + MIN_REST);
  return [(sum + gap) / 2, (sum - gap) / 2];
};
/** Diferença esperada em golos entre dois clubes quaisquer, mesmo que nunca se tenham encontrado. */
export const clubGap = (home: number, away: number, neutral: boolean): number => gapOf(home, away, neutral);

/** Junta o Elo aos golos esperados do campeonato. O total não muda, salvo se a diferença não couber nele. */
export const blendClubElo = (leagueId: string, homeXg: number, awayXg: number, elo: ClubElo): [number, number] => {
  const weight = isClubCup(leagueId) ? CUP_WEIGHT : LEAGUE_WEIGHT;
  return split(homeXg + awayXg, (1 - weight) * (homeXg - awayXg) + weight * elo.gap);
};
/** Golos esperados só com o Elo, para as taças em que o modelo do campeonato não tem dados. */
export const clubEloXg = (elo: ClubElo): [number, number] => split(BASE_TOTAL + TOTAL_PER_GAP * Math.abs(elo.gap), elo.gap);
