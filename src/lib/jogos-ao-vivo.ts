/** Jogos a decorrer de todos os desportos, numa só lista para a página Ao vivo. */
import type { MatchView } from "./football.ts";
import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";
import type { MultiSportEvent, OtherSport } from "./multi-sport-types.ts";

export type LiveSport = "football" | OtherSport;
type Side = { name: string; logo: string | null; score: string | null; reds?: number };
export type LiveGame = { id: string; sport: LiveSport; league: string; start: string; phase: "in" | "pre"; ligaId?: string; detail: string; home: Side; away: Side };
/** Uma fonte que ficou parada não deixa um jogo a decorrer para sempre. */
const TOO_LONG = 7 * 3_600_000, SOON = 6 * 3_600_000;

export const footballLive = (m: MatchView): LiveGame => ({
  id: m.id, sport: "football", league: m.league, ligaId: m.leagueId, start: m.kickoff, phase: m.phase === "in" ? "in" : "pre", detail: m.detail,
  home: { name: m.home, logo: m.homeTeam?.logo ?? null, score: m.homeScore === null ? null : String(m.homeScore), reds: m.vermelhos?.[0] ?? 0 },
  away: { name: m.away, logo: m.awayTeam?.logo ?? null, score: m.awayScore === null ? null : String(m.awayScore), reds: m.vermelhos?.[1] ?? 0 },
});
export const sportLive = (e: MultiSportEvent): LiveGame => ({
  id: e.id, sport: e.sport, league: e.competition, start: e.start, phase: e.phase === "in" ? "in" : "pre", detail: e.detail,
  home: { name: e.home, logo: e.homeLogo ?? null, score: e.homeScore }, away: { name: e.away, logo: e.awayLogo ?? null, score: e.awayScore },
});

const RANK = new Map(PRIORITY_LEAGUE_IDS.map((id, i) => [id, id.startsWith("por.") ? -1 : i]));
/** As ligas principais aparecem antes das outras, com as portuguesas à cabeça. */
const rankOf = (g: LiveGame) => (g.ligaId ? RANK.get(g.ligaId) ?? (g.ligaId.startsWith("por.") ? -1 : 99) : 99);
/** A decorrer, o futebol primeiro e depois por ordem de início, e o que começa a seguir, para a lista nunca ficar muda. */
export function liveNow(matches: readonly MatchView[], events: readonly MultiSportEvent[], now: number): { live: LiveGame[]; next: LiveGame[] } {
  const all = [...matches.filter((m) => m.phase !== "post").map(footballLive), ...events.filter((e) => e.phase !== "post").map(sportLive)];
  const unique = [...new Map(all.map((g) => [`${g.sport}:${g.id}`, g])).values()].filter((g) => Number.isFinite(Date.parse(g.start))).sort((a, b) => Number(b.sport === "football") - Number(a.sport === "football") || rankOf(a) - rankOf(b) || a.start.localeCompare(b.start) || a.league.localeCompare(b.league, "pt-PT"));
  return {
    live: unique.filter((g) => g.phase === "in" && now - Date.parse(g.start) < TOO_LONG),
    next: unique.filter((g) => g.phase === "pre" && Date.parse(g.start) > now && Date.parse(g.start) - now < SOON),
  };
}
/** Desportos com jogos, do que tem mais para o que tem menos; o futebol primeiro. */
export function sportsOf(games: readonly LiveGame[]): Array<[LiveSport, number]> {
  const count = new Map<LiveSport, number>();
  for (const g of games) count.set(g.sport, (count.get(g.sport) ?? 0) + 1);
  return [...count].sort((a, b) => Number(b[0] === "football") - Number(a[0] === "football") || b[1] - a[1]);
}
