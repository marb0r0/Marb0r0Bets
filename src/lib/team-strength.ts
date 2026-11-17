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
  halfLifeDays?: number;
  ridge?: number;
  iterations?: number;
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

const emptyEstimate = (reason: string, leagueMatches = 0, homeMatches = 0, awayMatches = 0): HistoricalStrengthEstimate => ({
  eligible: false, reason, leagueMatches, homeMatches, awayMatches,
  homeAttack: null, homeDefence: null, awayAttack: null, awayDefence: null,
  homeXg: null, awayXg: null
});

function teamKey(value: string): string {\n  return value.normalize("NFKC").trim().replace(/\\s+/g, " ").toLocaleLowerCase("en");\n}\n\nfunction leagueKey(value: string): string {\n  return value.normalize("NFKC").trim().toLocaleLowerCase("en");\n}\n\nfunction validResult(row: HistoricalMatchResult): boolean {
  return Boolean(row && typeof row.leagueId === "string" && row.leagueId.trim()
    && typeof row.home === "string" && row.home.trim()
    && typeof row.away === "string" && row.away.trim()
    && teamKey(row.home) !== teamKey(row.away)
    && Number.isFinite(Date.parse(row.kickoff))
    && Number.isInteger(row.homeGoals) && row.homeGoals >= 0 && row.homeGoals <= 30
    && Number.isInteger(row.awayGoals) && row.awayGoals >= 0 && row.awayGoals <= 30);
}

/**
 * Estimates opponent-adjusted attack and defensive-weakness ratings from verified
 * prior scores. Same-league matches strictly before kickoff only are considered;
 * recent matches receive more weight and ridge regularization shrinks sparse ratings.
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
  const halfLifeDays = options.halfLifeDays ?? 180;
  const ridge = options.ridge ?? Math.max(0.01, priorWeight / 40);
  const iterations = options.iterations ?? 500;
  if (!Number.isInteger(minLeagueMatches) || minLeagueMatches < 1
    || !Number.isInteger(minTeamMatches) || minTeamMatches < 1
    || !Number.isFinite(priorWeight) || priorWeight < 0
    || !Number.isInteger(maxTeamMatches) || maxTeamMatches < 1
    || !Number.isFinite(halfLifeDays) || halfLifeDays <= 0
    || !Number.isFinite(ridge) || ridge < 0
    || !Number.isInteger(iterations) || iterations < 1 || iterations > 5000) {
    throw new RangeError("Parâmetros de histórico inválidos.");
  }
  const fixtureTime = Date.parse(fixture.kickoff);
  if (!fixture || !fixture.leagueId?.trim() || !fixture.home?.trim() || !fixture.away?.trim()
    || teamKey(fixture.home) === teamKey(fixture.away) || !Number.isFinite(fixtureTime)) {
    return emptyEstimate("Jogo de referência inválido.");
  }

  const past = records.filter(validResult)
    .filter(row => leagueKey(row.leagueId) === leagueKey(fixture.leagueId) && Date.parse(row.kickoff) < fixtureTime)
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
  const leagueMatches = past.length;
  if (leagueMatches < minLeagueMatches) {
    return emptyEstimate("Histórico da liga insuficiente.", leagueMatches);
  }

  // Exponential time decay prevents old seasons from outweighing current form.
  const weighted = past.map(row => {
    const ageDays = Math.max(0, (fixtureTime - Date.parse(row.kickoff)) / 86_400_000);
    const weight = Math.pow(0.5, ageDays / halfLifeDays);
    return { row, weight };
  });
  const weightTotal = weighted.reduce((sum, item) => sum + item.weight, 0);
  if (!Number.isFinite(weightTotal) || weightTotal <= 0) {
    return emptyEstimate("Peso temporal do histórico inválido.", leagueMatches);
  }
  const leagueHomeAverage = weighted.reduce((sum, item) => sum + item.row.homeGoals * item.weight, 0) / weightTotal;
  const leagueAwayAverage = weighted.reduce((sum, item) => sum + item.row.awayGoals * item.weight, 0) / weightTotal;
  const leagueTeamAverage = (leagueHomeAverage + leagueAwayAverage) / 2;
  if (leagueHomeAverage <= 0 || leagueAwayAverage <= 0 || leagueTeamAverage <= 0) {
    return emptyEstimate("Médias de golos da liga inválidas.", leagueMatches);
  }

  const teamCounts = new Map<string, number>();
  for (const { row } of weighted) {
    teamCounts.set(teamKey(row.home), (teamCounts.get(teamKey(row.home)) ?? 0) + 1);
    teamCounts.set(teamKey(row.away), (teamCounts.get(teamKey(row.away)) ?? 0) + 1);
  }
  const homeMatches = Math.min(teamCounts.get(teamKey(fixture.home)) ?? 0, maxTeamMatches);
  const awayMatches = Math.min(teamCounts.get(teamKey(fixture.away)) ?? 0, maxTeamMatches);
  if (homeMatches < minTeamMatches || awayMatches < minTeamMatches) {
    return emptyEstimate("Histórico individual das equipas insuficiente.", leagueMatches, homeMatches, awayMatches);
  }

  // Fit venue-specific attack and defensive-weakness ratings jointly:
  // home-team home attack/defence and away-team away attack/defence.
  // This avoids treating a team's home performance as interchangeable with away form.
  const homeAttacks = new Map<string, number>();
  const homeDefences = new Map<string, number>();
  const awayAttacks = new Map<string, number>();
  const awayDefences = new Map<string, number>();
  for (const team of teamCounts.keys()) {
    homeAttacks.set(team, 0);
    homeDefences.set(team, 0);
    awayAttacks.set(team, 0);
    awayDefences.set(team, 0);
  }
  const step = 0.045;
  for (let iteration = 0; iteration < iterations; iteration++) {
    const homeAttackGradient = new Map<string, number>();
    const homeDefenceGradient = new Map<string, number>();
    const awayAttackGradient = new Map<string, number>();
    const awayDefenceGradient = new Map<string, number>();
    for (const team of teamCounts.keys()) {
      homeAttackGradient.set(team, 0);
      homeDefenceGradient.set(team, 0);
      awayAttackGradient.set(team, 0);
      awayDefenceGradient.set(team, 0);
    }
    for (const { row, weight } of weighted) {
      const homeAttack = homeAttacks.get(teamKey(row.home)) ?? 0;
      const awayDefence = awayDefences.get(teamKey(row.away)) ?? 0;
      const awayAttack = awayAttacks.get(teamKey(row.away)) ?? 0;
      const homeDefence = homeDefences.get(teamKey(row.home)) ?? 0;
      const expectedHome = leagueHomeAverage * Math.exp(Math.max(-2, Math.min(2, homeAttack + awayDefence)));
      const expectedAway = leagueAwayAverage * Math.exp(Math.max(-2, Math.min(2, awayAttack + homeDefence)));
      const homeError = (expectedHome - row.homeGoals) * weight / weightTotal;
      const awayError = (expectedAway - row.awayGoals) * weight / weightTotal;
      homeAttackGradient.set(teamKey(row.home), (homeAttackGradient.get(teamKey(row.home)) ?? 0) + homeError);
      awayDefenceGradient.set(teamKey(row.away), (awayDefenceGradient.get(teamKey(row.away)) ?? 0) + homeError);
      awayAttackGradient.set(teamKey(row.away), (awayAttackGradient.get(teamKey(row.away)) ?? 0) + awayError);
      homeDefenceGradient.set(teamKey(row.home), (homeDefenceGradient.get(teamKey(row.home)) ?? 0) + awayError);
    }
    for (const team of teamCounts.keys()) {
      const ha = homeAttacks.get(team) ?? 0;
      const hd = homeDefences.get(team) ?? 0;
      const aa = awayAttacks.get(team) ?? 0;
      const ad = awayDefences.get(team) ?? 0;
      homeAttacks.set(team, Math.max(-1.25, Math.min(1.25, ha - step * ((homeAttackGradient.get(team) ?? 0) + ridge * ha))));
      homeDefences.set(team, Math.max(-1.25, Math.min(1.25, hd - step * ((homeDefenceGradient.get(team) ?? 0) + ridge * hd))));
      awayAttacks.set(team, Math.max(-1.25, Math.min(1.25, aa - step * ((awayAttackGradient.get(team) ?? 0) + ridge * aa))));
      awayDefences.set(team, Math.max(-1.25, Math.min(1.25, ad - step * ((awayDefenceGradient.get(team) ?? 0) + ridge * ad))));
    }
  }

  const homeAttack = Math.exp(homeAttacks.get(teamKey(fixture.home)) ?? 0);
  const homeDefence = Math.exp(homeDefences.get(teamKey(fixture.home)) ?? 0);
  const awayAttack = Math.exp(awayAttacks.get(teamKey(fixture.away)) ?? 0);
  const awayDefence = Math.exp(awayDefences.get(teamKey(fixture.away)) ?? 0);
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
