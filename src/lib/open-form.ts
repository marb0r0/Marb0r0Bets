import type { TeamPastGame } from "./football.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

/** Últimos cinco jogos da equipa no campeonato, a partir do histórico já descarregado. */
export function lastGamesFromHistory(rows: HistoricalMatchResult[], leagueId: string, team: string, before: string): TeamPastGame[] {
  const limit = Date.parse(before);
  return rows
    .filter((r) => r.leagueId === leagueId && (r.home === team || r.away === team) && Date.parse(r.kickoff) < limit)
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .slice(0, 5)
    .map((r) => {
      const atHome = r.home === team, goalsFor = atHome ? r.homeGoals : r.awayGoals, goalsAgainst = atHome ? r.awayGoals : r.homeGoals;
      return {
        id: `${r.kickoff}:${r.home}`, date: r.kickoff, competition: "", opponent: atHome ? r.away : r.home, opponentLogo: null,
        atHome, goalsFor, goalsAgainst, result: goalsFor > goalsAgainst ? "W" : goalsFor < goalsAgainst ? "L" : "D",
      };
    });
}
