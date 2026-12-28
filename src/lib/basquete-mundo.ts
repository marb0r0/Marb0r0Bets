import { tidyName } from "./nome-equipa.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";

/** Campeonatos de basquetebol que a ESPN não dá, pela ordem em que interessam a quem está em Portugal. */
export type WorldLeague = { id: string; name: string };
export const WORLD_LEAGUES: ReadonlyArray<WorldLeague> = [
  { id: "liga-portuguesa-de-basquetebol", name: "Liga Betclic Masculina" }, { id: "portugal-basketball-cup", name: "Taça de Portugal" }, { id: "portugal-lpb-cup", name: "Taça Hugo dos Santos" },
  { id: "euroleague", name: "EuroLiga" }, { id: "eurocup-basketball", name: "EuroCup" }, { id: "basketball-champions-league", name: "Liga dos Campeões de basquetebol" },
  { id: "fiba-europe-cup", name: "Taça FIBA Europa" }, { id: "europe-cup", name: "Taça FIBA Europa" },
  { id: "liga-asociacion-de-clubs-de-baloncesto", name: "Liga ACB, Espanha" }, { id: "lega-basket-serie-a", name: "Liga de Itália" }, { id: "basketball-bundesliga", name: "Bundesliga, Alemanha" },
  { id: "ligue-nationale-de-basket-pro-a", name: "Liga de França" }, { id: "greek-basket-league", name: "Liga da Grécia" }, { id: "basketbol-super-ligi", name: "Liga da Turquia" }, { id: "adriatic-basketball-association-league", name: "Liga Adriática" },
  { id: "israel-basketball-league", name: "Liga de Israel" }, { id: "lietuvos-krepsinio-lyga", name: "Liga da Lituânia" }, { id: "polska-liga-koszykowk", name: "Liga da Polónia" }, { id: "austrian-basketball-superliga", name: "Liga da Áustria" },
  { id: "novo-basquete-brasil", name: "NBB, Brasil" }, { id: "argentina-liga-nacional", name: "Liga da Argentina" }, { id: "national-basketball-league", name: "NBL, Austrália" },
  { id: "chinese-basketball-association", name: "CBA, China" }, { id: "bleague-premier", name: "B.League, Japão" }, { id: "korean-basketball-league", name: "KBL, Coreia do Sul" },
];
export const WORLD_NAMES: ReadonlySet<string> = new Set(WORLD_LEAGUES.map((l) => l.name));

const NAMES: Record<string, string> = { "Lisboa e Benfica": "Benfica", "CD Povoa": "Póvoa", "Porto": "FC Porto", "Vitoria SC": "Vitória SC", "Ovarense Aerosoles": "Ovarense", "UD Oliveirense": "Oliveirense", "Turk Telekom": "Türk Telekom" };
/** Nome curto e em português, sem o que a fonte acrescenta. */
export const worldTeam = (name: string): string => (Object.prototype.hasOwnProperty.call(NAMES, name) ? NAMES[name] : name.replace(/\s+B\.?C\.?$/, "").trim());

export type WorldGame = {
  id: string; liga: string; nome: string; inicio: string; casa: string; fora: string; logoCasa: string | null; logoFora: string | null;
  slugCasa: string; slugFora: string; fase: "pre" | "in" | "post"; detalhe: string; pontos: [number, number] | null;
};
/** Época de basquetebol: começa em agosto. */
export const worldSeason = (iso: string): string => { const d = new Date(iso); return String(d.getUTCFullYear() + (d.getUTCMonth() >= 7 ? 1 : 0)); };

export const worldEvent = (g: WorldGame): MultiSportEvent => ({
  id: g.id, sport: "basketball", competition: g.nome, leagueKey: g.liga, slugs: [g.slugCasa, g.slugFora], home: tidyName(g.casa), away: tidyName(g.fora), start: g.inicio, phase: g.fase, detail: g.detalhe,
  homeScore: g.pontos ? String(g.pontos[0]) : null, awayScore: g.pontos ? String(g.pontos[1]) : null, homeLogo: g.logoCasa, awayLogo: g.logoFora, odds: null, analysis: null,
});
