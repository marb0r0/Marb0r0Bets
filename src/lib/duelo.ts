/** "E se jogassem?": dois clubes quaisquer, com a força que o ranking lhes dá. */
import { clubEloXg, clubGap, type ClubEloFile } from "./club-elo.ts";
import { scoreMatrix, summarize } from "./football.ts";
import { SHOT_STRENGTH_RHO } from "./shot-strength.ts";

export const CLUB_COUNTRIES: Record<string, string> = {
  por: "Portugal", eng: "Inglaterra", esp: "Espanha", ita: "Itália", ger: "Alemanha", fra: "França", ned: "Países Baixos", bel: "Bélgica", tur: "Turquia", sco: "Escócia", gre: "Grécia", aut: "Áustria",
  den: "Dinamarca", nor: "Noruega", swe: "Suécia", rus: "Rússia", bra: "Brasil", arg: "Argentina", mex: "México", usa: "Estados Unidos", col: "Colômbia", uru: "Uruguai", chi: "Chile", ecu: "Equador",
  par: "Paraguai", per: "Peru", aus: "Austrália", jpn: "Japão", ksa: "Arábia Saudita", chn: "China", ind: "Índia", rsa: "África do Sul",
};
const MIN_GAMES = 15;
export type RankedClub = { code: string; name: string; elo: number; place: number };
export const rankClubs = (file: ClubEloFile | null): RankedClub[] => Object.entries(file?.clubes ?? {}).flatMap(([key, [elo, games]]) => {
  const cut = key.indexOf("|"), code = key.slice(0, cut);
  return games >= MIN_GAMES && CLUB_COUNTRIES[code] ? [{ code, name: key.slice(cut + 1), elo }] : [];
}).sort((a, b) => b.elo - a.elo).map((club, i) => ({ ...club, place: i + 1 }));

export const plainName = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** O nome certo primeiro, depois o que começa assim, depois o mais forte. */
export function findClubs(clubs: RankedClub[], query: string): RankedClub[] {
  const wanted = plainName(query);
  if (wanted.length < 2) return [];
  const rank = (name: string) => { const n = plainName(name); return n === wanted ? 0 : n.startsWith(`${wanted} `) || ` ${n} `.includes(` ${wanted} `) ? 1 : n.includes(wanted) ? 2 : 9; };
  return clubs.map((club) => ({ club, r: rank(club.name) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || a.club.place - b.club.place).map((x) => x.club);
}

export function duel(home: Pick<RankedClub, "elo">, away: Pick<RankedClub, "elo">, neutral: boolean) {
  const [xh, xa] = clubEloXg({ gap: clubGap(home.elo, away.elo, neutral), games: [99, 99] });
  const matrix = scoreMatrix(xh, xa, SHOT_STRENGTH_RHO), result = summarize(matrix);
  const scores = matrix.flatMap((row, h) => row.map((p, a) => ({ score: `${h}–${a}`, p }))).sort((a, b) => b.p - a.p).slice(0, 3);
  return { ...result, golos: [xh, xa] as [number, number], scores };
}
