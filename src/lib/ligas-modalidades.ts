/**
 * Provas das outras modalidades lidas na ESPN, num só sítio: quadro do dia, histórico, Elo, pontos e especialistas.
 * As equipas que se cruzam em várias provas partilham o mesmo `grupo`, para um jogo numa contar em todas.
 */
import { API_SPORTS_LIGADA } from "./fontes.ts";
import type { OtherSport } from "./multi-sport-types.ts";

export type SportLeague = {
  /** Identificador na ESPN e nome do ficheiro do histórico. */
  slug: string;
  sport: OtherSport; espnSport: string; name: string;
  grupo: string;
  /** Meses com jogos. Fora deles nem se pergunta. */
  meses: readonly number[];
  /** Pontos de uma equipa num jogo normal, só para arrancar. */
  media?: number;
  /** Só aparece no quadro do dia, sem histórico nosso. */
  quadro?: true;
  /** Filtro que a ESPN pede para dar todos os jogos universitários. */
  extra?: string;
  /** Jogos por pedido, quando a ESPN corta a lista de um mês inteiro. */
  limite?: number;
  /** Tem jogos a mais para um pedido por mês: lê-se dia a dia, só as duas últimas épocas. */
  diario?: true;
  /** Quando as provas do grupo não partem a época no mesmo mês, conta-se por esta data. */
  epoca?: "verao" | "ano";
};
const INVERNO = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6], ANO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const rugby = (slug: string, name: string, grupo: string, meses: readonly number[]): SportLeague =>
  ({ slug, sport: "rugby", espnSport: "rugby", name, grupo, meses, media: 25, epoca: grupo === "rugbi-selecoes" ? "ano" : "verao" });

export const SPORT_LEAGUES: readonly SportLeague[] = [
  { slug: "nba", sport: "basketball", espnSport: "basketball", name: "NBA", grupo: "nba", meses: [10, 11, 12, 1, 2, 3, 4, 5, 6], media: 112 },
  { slug: "wnba", sport: "basketball", espnSport: "basketball", name: "WNBA", grupo: "wnba", meses: [5, 6, 7, 8, 9, 10], media: 82 },
  { slug: "nba-development", sport: "basketball", espnSport: "basketball", name: "NBA G League", grupo: "nba-development", meses: [11, 12, 1, 2, 3, 4], media: 113 },
  { slug: "mens-college-basketball", sport: "basketball", espnSport: "basketball", name: "NCAA Masculino", grupo: "ncaa-m", meses: [11, 12, 1, 2, 3, 4], media: 75, extra: "groups=50", limite: 300, diario: true },
  { slug: "womens-college-basketball", sport: "basketball", espnSport: "basketball", name: "NCAA Feminino", grupo: "ncaa-f", meses: [11, 12, 1, 2, 3, 4], media: 65, extra: "groups=50", limite: 300, diario: true },
  { slug: "nhl", sport: "hockey", espnSport: "hockey", name: "NHL", grupo: "nhl", meses: [10, 11, 12, 1, 2, 3, 4, 5, 6], media: 3.1 },
  { slug: "mens-college-hockey", sport: "hockey", espnSport: "hockey", name: "NCAA Hóquei", grupo: "mens-college-hockey", meses: [10, 11, 12, 1, 2, 3, 4], media: 2.9 },
  { slug: "nfl", sport: "american-football", espnSport: "football", name: "NFL", grupo: "nfl", meses: [9, 10, 11, 12, 1, 2], media: 22 },
  { slug: "college-football", sport: "american-football", espnSport: "football", name: "NCAA Football", grupo: "college-football", meses: [8, 9, 10, 11, 12, 1], media: 27, extra: "groups=80", limite: 300 },
  { slug: "mlb", sport: "baseball", espnSport: "baseball", name: "MLB", grupo: "mlb", meses: [3, 4, 5, 6, 7, 8, 9, 10, 11], media: 4.5 },
  rugby("270559", "Top 14, França", "rugbi-clubes", INVERNO), rugby("267979", "Premiership, Inglaterra", "rugbi-clubes", INVERNO), rugby("270557", "United Rugby Championship", "rugbi-clubes", INVERNO),
  rugby("271937", "Taça dos Campeões de râguebi", "rugbi-clubes", [12, 1, 4, 5]), rugby("272073", "Challenge Cup de râguebi", "rugbi-clubes", [12, 1, 4, 5]), rugby("242041", "Super Rugby", "rugbi-sul", [2, 3, 4, 5, 6]),
  rugby("180659", "Seis Nações", "rugbi-selecoes", [2, 3]), rugby("244293", "Rugby Championship", "rugbi-selecoes", [7, 8, 9, 10]), rugby("289234", "Jogos de seleções", "rugbi-selecoes", [6, 7, 8, 9, 10, 11]), rugby("164205", "Mundial de râguebi", "rugbi-selecoes", [9, 10, 11]),
  { slug: "3", sport: "rugby", espnSport: "rugby-league", name: "NRL, Austrália", grupo: "nrl", meses: [3, 4, 5, 6, 7, 8, 9, 10], quadro: true },
  { slug: "afl", sport: "australian-football", espnSport: "australian-football", name: "AFL", grupo: "afl", meses: [3, 4, 5, 6, 7, 8, 9], media: 82 },
  { slug: "womens-college-volleyball", sport: "volleyball", espnSport: "volleyball", name: "NCAA Voleibol feminino", grupo: "womens-college-volleyball", meses: [8, 9, 10, 11, 12] },
  { slug: "mens-college-volleyball", sport: "volleyball", espnSport: "volleyball", name: "NCAA Voleibol masculino", grupo: "mens-college-volleyball", meses: [1, 2, 3, 4, 5] },
  { slug: "nll", sport: "lacrosse", espnSport: "lacrosse", name: "NLL, lacrosse", grupo: "nll", meses: [11, 12, 1, 2, 3, 4, 5], media: 11 },
  { slug: "pll", sport: "lacrosse", espnSport: "lacrosse", name: "PLL, lacrosse", grupo: "pll", meses: [6, 7, 8, 9], media: 11 },
  { slug: "atp", sport: "tennis", espnSport: "tennis", name: "ATP", grupo: "atp", meses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { slug: "wta", sport: "tennis", espnSport: "tennis", name: "WTA", grupo: "wta", meses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { slug: "ufc", sport: "mma", espnSport: "mma", name: "UFC", grupo: "ufc", meses: ANO, quadro: true },
  { slug: "pfl", sport: "mma", espnSport: "mma", name: "PFL", grupo: "pfl", meses: ANO, quadro: true },
];
/** Ordem dos separadores. Andebol, futsal, CS2 e o voleibol europeu vêm de outras fontes e não têm provas aqui. */
export const SPORT_ORDER: readonly OtherSport[] = ["basketball", "american-football", "tennis", "hockey", "baseball", "rugby", "volleyball", "handball", "futsal", "mma", "lacrosse", "australian-football", "cs2"];
const MONTH = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** O que dizer num separador sem jogos: a altura do ano em que os há, ou que ainda não há fonte. */
export function emptySport(sport: OtherSport, day: string): string {
  const own = SPORT_LEAGUES.filter((l) => l.sport === sport);
  if (sport === "handball") return API_SPORTS_LIGADA ? "Sem jogos de andebol neste dia. Mostramos ontem, hoje e amanhã." : "Sem jogos de andebol neste dia.";
  if (!own.length) return "Ainda não temos jogos desta modalidade.";
  const months = new Set(own.flatMap((l) => l.meses)), now = Number(day.slice(4, 6));
  if (months.has(now)) return "Não há jogos deste desporto neste dia. Escolhe outro dia em cima.";
  let next = now; while (!months.has(next)) next = (next % 12) + 1;
  return `Fora de época. Os jogos voltam em ${MONTH[next - 1]}.`;
}
const BY_SLUG = new Map(SPORT_LEAGUES.map((l) => [l.slug, l]));
export const sportLeague = (slug: string): SportLeague | null => BY_SLUG.get(slug) ?? null;
/** Provas com histórico nosso. */
export const HISTORY_LEAGUES = SPORT_LEAGUES.filter((l) => !l.quadro);
export const TEAM_GROUPS = [...new Set(HISTORY_LEAGUES.filter((l) => l.sport !== "tennis").map((l) => l.grupo))];
export const leaguesOf = (group: string): SportLeague[] => HISTORY_LEAGUES.filter((l) => l.grupo === group);
/** Grupo de uma prova; as que não são da ESPN ficam com o próprio nome. */
export const groupOfLeague = (slug: string): string => BY_SLUG.get(slug)?.grupo ?? slug;
/** Provas com jogos no mês do dia pedido (AAAA-MM-DD). O ténis acaba o ano nos últimos dias de dezembro. */
export function leaguesOnDay(day: string): SportLeague[] {
  const month = Number(day.slice(5, 7)), late = month === 12 && Number(day.slice(8, 10)) >= 24;
  return SPORT_LEAGUES.filter((l) => l.meses.includes(month) || (late && l.sport === "tennis"));
}
/** Época de um jogo: a da ESPN, exceto onde as provas do grupo a partem em datas diferentes. */
export function seasonOf(league: SportLeague, at: number, season: string): string {
  if (!league.epoca) return season;
  const date = new Date(at), year = date.getUTCFullYear();
  return String(league.epoca === "ano" || date.getUTCMonth() < 6 ? year : year + 1);
}
