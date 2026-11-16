import type { HistoricalMatchResult } from "./team-strength";

export type HistoricalTeamStats = {
  leagueId: string;
  team: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  homePlayed: number;
  awayPlayed: number;
  homeWins: number;
  homeDraws: number;
  homeLosses: number;
  awayWins: number;
  awayDraws: number;
  awayLosses: number;
  homeGoalsFor: number;
  homeGoalsAgainst: number;
  awayGoalsFor: number;
  awayGoalsAgainst: number;
  cleanSheets: number;
  failedToScore: number;
  goalsForPerMatch: number;
  goalsAgainstPerMatch: number;
  recentForm: Array<"W" | "D" | "L">;
  lastMatch: string;
};

type MutableStats = Omit<HistoricalTeamStats, "goalsForPerMatch" | "goalsAgainstPerMatch" | "recentForm" | "lastMatch"> & {
  form: Array<"W" | "D" | "L">;
  latest: number;
};

function key(value: string): string {
  return value.normalize("NFKC").trim().replace(/\\s+/g, " ").toLocaleLowerCase("en");
}

function isValid(row: HistoricalMatchResult): boolean {
  return Boolean(row && typeof row.leagueId === "string" && row.leagueId.trim()
    && typeof row.home === "string" && row.home.trim()
    && typeof row.away === "string" && row.away.trim()
    && key(row.home) !== key(row.away)
    && Number.isFinite(Date.parse(row.kickoff))
    && Number.isInteger(row.homeGoals) && row.homeGoals >= 0 && row.homeGoals <= 30
    && Number.isInteger(row.awayGoals) && row.awayGoals >= 0 && row.awayGoals <= 30);
}

/** Builds descriptive league tables from confirmed results only. */
export function buildHistoricalTeamTable(
  records: HistoricalMatchResult[],
  leagueId: string
): HistoricalTeamStats[] {
  if (typeof leagueId !== "string" || !leagueId.trim()) return [];
  const matches = records.filter(isValid)
    .filter(row => row.leagueId === leagueId)
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const teams = new Map<string, MutableStats>();

  const get = (name: string): MutableStats => {
    const id = key(name);
    let stats = teams.get(id);
    if (!stats) {
      stats = {
        leagueId, team: name.trim(), played: 0, wins: 0, draws: 0, losses: 0,
        goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0,
        homePlayed: 0, awayPlayed: 0, homeWins: 0, homeDraws: 0, homeLosses: 0,
        awayWins: 0, awayDraws: 0, awayLosses: 0, homeGoalsFor: 0, homeGoalsAgainst: 0,
        awayGoalsFor: 0, awayGoalsAgainst: 0, cleanSheets: 0, failedToScore: 0,
        form: [], latest: 0
      };
      teams.set(id, stats);
    }
    return stats;
  };

  for (const match of matches) {
    const time = Date.parse(match.kickoff);
    const home = get(match.home);
    const away = get(match.away);
    home.played++; away.played++;
    home.homePlayed++; away.awayPlayed++;
    home.goalsFor += match.homeGoals; home.goalsAgainst += match.awayGoals;
    away.goalsFor += match.awayGoals; away.goalsAgainst += match.homeGoals;
    home.homeGoalsFor += match.homeGoals; home.homeGoalsAgainst += match.awayGoals;
    away.awayGoalsFor += match.awayGoals; away.awayGoalsAgainst += match.homeGoals;
    if (match.awayGoals === 0) home.cleanSheets++;
    if (match.homeGoals === 0) away.cleanSheets++;
    if (match.homeGoals === 0) home.failedToScore++;
    if (match.awayGoals === 0) away.failedToScore++;

    if (match.homeGoals > match.awayGoals) {
      home.wins++; home.points += 3; away.losses++; home.homeWins++; away.awayLosses++;
      home.form.push("W"); away.form.push("L");
    } else if (match.homeGoals < match.awayGoals) {
      away.wins++; away.points += 3; home.losses++; away.awayWins++; home.homeLosses++;
      home.form.push("L"); away.form.push("W");
    } else {
      home.draws++; away.draws++; home.points++; away.points++; home.homeDraws++; away.awayDraws++;
      home.form.push("D"); away.form.push("D");
    }
    home.latest = Math.max(home.latest, time);
    away.latest = Math.max(away.latest, time);
  }

  return [...teams.values()].map(stats => ({
    leagueId: stats.leagueId,
    team: stats.team,
    played: stats.played,
    wins: stats.wins,
    draws: stats.draws,
    losses: stats.losses,
    goalsFor: stats.goalsFor,
    goalsAgainst: stats.goalsAgainst,
    goalDifference: stats.goalsFor - stats.goalsAgainst,
    points: stats.points,
    homePlayed: stats.homePlayed,
    awayPlayed: stats.awayPlayed,
    homeWins: stats.homeWins, homeDraws: stats.homeDraws, homeLosses: stats.homeLosses,
    awayWins: stats.awayWins, awayDraws: stats.awayDraws, awayLosses: stats.awayLosses,
    homeGoalsFor: stats.homeGoalsFor, homeGoalsAgainst: stats.homeGoalsAgainst,
    awayGoalsFor: stats.awayGoalsFor, awayGoalsAgainst: stats.awayGoalsAgainst,
    cleanSheets: stats.cleanSheets,
    failedToScore: stats.failedToScore,
    goalsForPerMatch: Number((stats.goalsFor / stats.played).toFixed(2)),
    goalsAgainstPerMatch: Number((stats.goalsAgainst / stats.played).toFixed(2)),
    recentForm: stats.form.slice(-5),
    lastMatch: new Date(stats.latest).toISOString()
  })).sort((a, b) =>
    b.points - a.points || b.goalDifference - a.goalDifference
    || b.goalsFor - a.goalsFor || a.team.localeCompare(b.team, "pt")
  );
}
