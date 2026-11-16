export type HistoricalMatchResult = {
  leagueId: string;
  kickoff: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
};

export type TeamStrengthFixture = {
  leagueId: string;
  kickoff: string;
  home: string;
  away: string;
};

export type HistoricalStrengthOptions = {
  minLeagueMatches?: number;
  minTeamMatches?: number;
  priorWeight?: number;
  maxTeamMatches?: number;
};

export type HistoricalStrengthEstimate = {
  eligible: boolean;
  reason: string | null;
  leagueMatches: number;
  homeMatches: number;
  awayMatches: number;
  homeAttack: number | null;
  homeDefence: number | null;
  awayAttack: number | null;
  awayDefence: number | null;
  homeXg: number | null;
  awayXg: number | null;
};

type TeamTotals = { played: number; scored: number; conceded: number };

const emptyEstimate = (reason: string, leagueMatches = 0, homeMatches = 0, awayMatches = 0): HistoricalStrengthEstimate => ({
  eligible: false, reason, leagueMatches, homeMatches, awayMatches,
  homeAttack: null, homeDefence: null, awayAttack: null, awayDefence: null,
  homeXg: null, awayXg: null
});

function validResult(row: HistoricalMatchResult): boolean {
  return Boolean(row && typeof row.leagueId === "string" && row.leagueId.trim()
    && typeof row.home === "string" && row.home.trim()
    && typeof row.away === "string" && row.away.trim()
    && row.home !== row.away
    && Number.isFinite(Date.parse(row.kickoff))
    && Number.isInteger(row.homeGoals) && row.homeGoals >= 0 && row.homeGoals <= 30
    && Number.isInteger(row.awayGoals) && row.awayGoals >= 0 && row.awayGoals <= 30);
}

/**
 * Estimates team-specific scoring and conceding strengths from verified past scores.
 * Only same-league results strictly before kickoff are considered; unresolved,
 * malformed and future records are ignored. This helper is deliberately separate
 * from the live forecast until a reliable historical-results feed is connected.
 */
export function estimateHistoricalTeamStrength(
  records: HistoricalMatchResult[],
  fixture: TeamStrengthFixture,
  options: HistoricalStrengthOptions = {}
): HistoricalStrengthEstimate {
  const minLeagueMatches = options.minLeagueMatches ?? 8;
  const minTeamMatches = options.minTeamMatches ?? 3;
  const priorWeight = options.priorWeight ?? 5;
  const maxTeamMatches = options.maxTeamMatches ?? 20;
  if (!Number.isInteger(minLeagueMatches) || minLeagueMatches < 1
    || !Number.isInteger(minTeamMatches) || minTeamMatches < 1
    || !Number.isFinite(priorWeight) || priorWeight < 0
    || !Number.isInteger(maxTeamMatches) || maxTeamMatches < 1) {
    throw new RangeError("Parâmetros de histórico inválidos.");
  }
  const fixtureTime = Date.parse(fixture.kickoff);
  if (!fixture || !fixture.leagueId?.trim() || !fixture.home?.trim() || !fixture.away?.trim()
    || fixture.home === fixture.away || !Number.isFinite(fixtureTime)) {
    return emptyEstimate("Jogo de referência inválido.");
  }

  const past = records.filter(validResult)
    .filter(row => row.leagueId === fixture.leagueId && Date.parse(row.kickoff) < fixtureTime)
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
  const leagueMatches = past.length;
  if (leagueMatches < minLeagueMatches) {
    return emptyEstimate("Histórico da liga insuficiente.", leagueMatches);
  }

  const leagueHomeAverage = past.reduce((sum, row) => sum + row.homeGoals, 0) / leagueMatches;
  const leagueAwayAverage = past.reduce((sum, row) => sum + row.awayGoals, 0) / leagueMatches;
  const leagueTeamAverage = past.reduce((sum, row) => sum + row.homeGoals + row.awayGoals, 0) / (2 * leagueMatches);
  if (leagueHomeAverage <= 0 || leagueAwayAverage <= 0 || leagueTeamAverage <= 0) {
    return emptyEstimate("Médias de golos da liga inválidas.", leagueMatches);
  }

  const totalsFor = (team: string): TeamTotals[] => past
    .filter(row => row.home === team || row.away === team)
    .slice(0, maxTeamMatches)
    .map(row => row.home === team
      ? { played: 1, scored: row.homeGoals, conceded: row.awayGoals }
      : { played: 1, scored: row.awayGoals, conceded: row.homeGoals });
  const homeRows = totalsFor(fixture.home);
  const awayRows = totalsFor(fixture.away);
  const homeMatches = homeRows.length;
  const awayMatches = awayRows.length;
  if (homeMatches < minTeamMatches || awayMatches < minTeamMatches) {
    return emptyEstimate("Histórico individual das equipas insuficiente.", leagueMatches, homeMatches, awayMatches);
  }

  const average = (rows: TeamTotals[], key: "scored" | "conceded") =>
    rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
  const shrink = (raw: number, sample: number) => 1 + (raw - 1) * sample / (sample + priorWeight);
  const homeAttack = shrink(average(homeRows, "scored") / leagueTeamAverage, homeMatches);
  const homeDefence = shrink(average(homeRows, "conceded") / leagueTeamAverage, homeMatches);
  const awayAttack = shrink(average(awayRows, "scored") / leagueTeamAverage, awayMatches);
  const awayDefence = shrink(average(awayRows, "conceded") / leagueTeamAverage, awayMatches);
  const homeXg = leagueHomeAverage * homeAttack * awayDefence;
  const awayXg = leagueAwayAverage * awayAttack * homeDefence;

  if (![homeAttack, homeDefence, awayAttack, awayDefence, homeXg, awayXg].every(Number.isFinite)
    || homeXg <= 0 || awayXg <= 0 || homeXg > 10 || awayXg > 10) {
    return emptyEstimate("Estimativa histórica fora dos limites válidos.", leagueMatches, homeMatches, awayMatches);
  }
  return {
    eligible: true, reason: null, leagueMatches, homeMatches, awayMatches,
    homeAttack, homeDefence, awayAttack, awayDefence,
    homeXg: Number(homeXg.toFixed(3)), awayXg: Number(awayXg.toFixed(3))
  };
}
