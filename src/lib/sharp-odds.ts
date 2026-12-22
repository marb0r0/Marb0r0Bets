/**
 * Compara a Betclic com as casas de referência (Pinnacle e bolsas de apostas).
 *
 * A Pinnacle aceita apostas altas e não expulsa quem ganha, por isso o preço dela é o melhor palpite público.
 * Tirando-lhe a margem fica a probabilidade justa; há valor quando a Betclic paga acima dela.
 */
import { shinDeVigTriple } from "./football.ts";

export type OddsTriple = [home: number, draw: number, away: number];
export type SharpMatch = {
  inicio: string; casa: string; fora: string;
  /** Probabilidades sem margem das casas de referência. */
  justa: OddsTriple; referencias: string[];
  betclic: OddsTriple | null; betclicEm: string | null;
};
export type SharpLeague = { em: string; restantes: number | null; jogos: SharpMatch[] };

/** Ligas da app que a The Odds API publica. */
export const ODDS_LEAGUES: Record<string, string> = {
  "por.1": "soccer_portugal_primeira_liga", "eng.1": "soccer_epl", "eng.2": "soccer_efl_champ", "eng.3": "soccer_england_league1",
  "eng.4": "soccer_england_league2", "eng.fa": "soccer_fa_cup", "esp.1": "soccer_spain_la_liga", "esp.2": "soccer_spain_segunda_division",
  "esp.copa_del_rey": "soccer_spain_copa_del_rey", "ita.1": "soccer_italy_serie_a", "ita.2": "soccer_italy_serie_b",
  "ita.coppa_italia": "soccer_italy_coppa_italia", "ger.1": "soccer_germany_bundesliga", "ger.2": "soccer_germany_bundesliga2",
  "ger.3": "soccer_germany_liga3", "fra.1": "soccer_france_ligue_one", "fra.2": "soccer_france_ligue_two", "ned.1": "soccer_netherlands_eredivisie",
  "bel.1": "soccer_belgium_first_div", "tur.1": "soccer_turkey_super_league", "gre.1": "soccer_greece_super_league", "sco.1": "soccer_spl",
  "aut.1": "soccer_austria_bundesliga", "sui.1": "soccer_switzerland_superleague", "den.1": "soccer_denmark_superliga",
  "nor.1": "soccer_norway_eliteserien", "swe.1": "soccer_sweden_allsvenskan", "pol.1": "soccer_poland_ekstraklasa",
  "bra.1": "soccer_brazil_campeonato", "bra.2": "soccer_brazil_serie_b", "arg.1": "soccer_argentina_primera_division",
  "usa.1": "soccer_usa_mls", "mex.1": "soccer_mexico_ligamx", "jpn.1": "soccer_japan_j_league", "aus.1": "soccer_australia_aleague",
  "sau.1": "soccer_saudi_arabia_pro_league", "uefa.champions": "soccer_uefa_champs_league", "uefa.europa": "soccer_uefa_europa_league",
  "uefa.europa.conf": "soccer_uefa_europa_conference_league",
};

const SHARP: Record<string, string> = { pinnacle: "Pinnacle", betfair_ex_eu: "Betfair Exchange", matchbook: "Matchbook" };
const MAX_SHARP_MARGIN = 0.08;

type RawEvent = {
  commence_time?: string; home_team?: string; away_team?: string;
  bookmakers?: Array<{ key?: string; last_update?: string; markets?: Array<{ key?: string; last_update?: string; outcomes?: Array<{ name?: string; price?: number }> }> }>;
};

/** Reduz a resposta da The Odds API ao que a app usa. */
export function readSharpOdds(payload: unknown): SharpMatch[] {
  if (!Array.isArray(payload)) return [];
  return (payload as RawEvent[]).flatMap((event): SharpMatch[] => {
    const { home_team: casa, away_team: fora, commence_time: inicio } = event;
    if (!casa || !fora || !inicio || !Number.isFinite(Date.parse(inicio))) return [];
    const read = (key: string): { odds: OddsTriple; at: string | null } | null => {
      const book = event.bookmakers?.find((b) => b.key === key);
      const market = book?.markets?.find((m) => m.key === "h2h");
      const price = (name: string) => Number(market?.outcomes?.find((o) => o.name === name)?.price);
      const odds: OddsTriple = [price(casa), price("Draw"), price(fora)];
      return odds.every((o) => o > 1 && o <= 1000) ? { odds, at: market?.last_update ?? book?.last_update ?? null } : null;
    };
    const fair: OddsTriple[] = [], referencias: string[] = [];
    for (const [key, name] of Object.entries(SHARP)) {
      const found = read(key);
      if (!found) continue;
      const implied = found.odds.map((o) => 1 / o);
      const margin = implied.reduce((s, p) => s + p, 0) - 1;
      // Uma bolsa sem dinheiro mostra preços largos: não serve de referência.
      if (margin > MAX_SHARP_MARGIN || margin < -0.03) continue;
      fair.push(margin > 0.001 ? shinDeVigTriple(implied[0], implied[1], implied[2]) : implied.map((p) => p / (1 + margin)) as OddsTriple);
      referencias.push(name);
      if (key === "pinnacle") break;
    }
    if (!fair.length) return [];
    const mean = [0, 1, 2].map((i) => fair.reduce((s, f) => s + f[i], 0) / fair.length);
    const total = mean[0] + mean[1] + mean[2];
    const betclic = read("betclic_fr");
    return [{
      inicio, casa, fora, referencias,
      justa: mean.map((p) => Number((p / total).toFixed(5))) as OddsTriple,
      betclic: betclic?.odds ?? null, betclicEm: betclic?.at ?? null,
    }];
  });
}

const NOISE = new Set(["fc", "cf", "sc", "ac", "afc", "cd", "ud", "sl", "cp", "rc", "as", "ss", "ssc", "us", "fk", "sk", "bk", "if", "club", "de", "da", "do", "la", "the", "1", "04", "05", "1899", "1909"]);
const words = (name: string) => {
  const all = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const useful = all.filter((w) => !NOISE.has(w));
  return useful.length ? useful : all;
};
/** Parte das palavras do nome mais curto que também está no outro (0 a 1). "Man" e "Manchester" contam como iguais. */
export function nameSimilarity(a: string, b: string): number {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  if (!short.length) return 0;
  const same = (x: string, y: string) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)));
  return short.filter((w) => long.some((v) => same(w, v))).length / short.length;
}

/** O jogo da app nas odds de referência: mesma hora e nomes parecidos, sem dúvida entre dois. */
export function findSharpMatch(game: { home: string; away: string; kickoff: string }, list: SharpMatch[]): SharpMatch | null {
  const at = Date.parse(game.kickoff);
  const scored = list
    .filter((m) => Math.abs(Date.parse(m.inicio) - at) <= 3 * 3_600_000)
    .map((m) => ({ m, score: nameSimilarity(game.home, m.casa) + nameSimilarity(game.away, m.fora) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 1) return null;
  return scored[1] && scored[1].score >= scored[0].score ? null : scored[0].m;
}

export type SharpValue = { side: 0 | 1 | 2; odd: number; probability: number; ev: number };
/** Acima disto costuma ser uma odd desatualizada ou de outro jogo, e não uma oportunidade. */
export const SUSPICIOUS_EV = 0.15;
export function sharpValues(match: SharpMatch, betclic: OddsTriple | null = match.betclic, minimum = 0.02): SharpValue[] {
  if (!betclic) return [];
  return ([0, 1, 2] as const)
    .map((side) => ({ side, odd: betclic[side], probability: match.justa[side], ev: match.justa[side] * betclic[side] - 1 }))
    .filter((v) => v.ev >= minimum && v.ev < SUSPICIOUS_EV)
    .sort((a, b) => b.ev - a.ev);
}
