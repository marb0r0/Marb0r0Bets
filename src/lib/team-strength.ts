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
  maxTeamMatches?: number;\n  halfLifeDays?: number;\n  ridge?: number;\n  iterations?: number;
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
    teamCounts.set(row.home, (teamCounts.get(row.home) ?? 0) + 1);
    teamCounts.set(row.away, (teamCounts.get(row.away) ?? 0) + 1);
  }
  const homeMatches = Math.min(teamCounts.get(fixture.home) ?? 0, maxTeamMatches);
  const awayMatches = Math.min(teamCounts.get(fixture.away) ?? 0, maxTeamMatches);
  if (homeMatches < minTeamMatches || awayMatches < minTeamMatches) {
    return emptyEstimate("Histórico individual das equipas insuficiente.", leagueMatches, homeMatches, awayMatches);
  }

  // Fit attack and defensive-weakness ratings jointly. Each team's expected goals
  // are adjusted for the quality of the opponents faced, not just raw averages.
  const attacks = new Map<string, number>();
  const defences = new Map<string, number>();
  for (const team of teamCounts.keys()) {
    attacks.set(team, 0);
    defences.set(team, 0);
  }
  const step = 0.055;
  for (let iteration = 0; iteration < iterations; iteration++) {
    const attackGradient = new Map<string, number>();
    const defenceGradient = new Map<string, number>();
    for (const team of teamCounts.keys()) {
      attackGradient.set(team, 0);
      defenceGradient.set(team, 0);
    }
    for (const { row, weight } of weighted) {
      const homeAttack = attacks.get(row.home) ?? 0;
      const awayAttack = attacks.get(row.away) ?? 0;
      const homeDefence = defences.get(row.home) ?? 0;
      const awayDefence = defences.get(row.away) ?? 0;
      const expectedHome = leagueHomeAverage * Math.exp(Math.max(-2, Math.min(2, homeAttack + awayDefence)));
      const expectedAway = leagueAwayAverage * Math.exp(Math.max(-2, Math.min(2, awayAttack + homeDefence)));
      const homeError = (expectedHome - row.homeGoals) * weight / weightTotal;
      const awayError = (expectedAway - row.awayGoals) * weight / weightTotal;
      attackGradient.set(row.home, (attackGradient.get(row.home) ?? 0) + homeError);
      defenceGradient.set(row.away, (defenceGradient.get(row.away) ?? 0) + homeError);
      attackGradient.set(row.away, (attackGradient.get(row.away) ?? 0) + awayError);
      defenceGradient.set(row.home, (defenceGradient.get(row.home) ?? 0) + awayError);
    }
    for (const team of teamCounts.keys()) {
      const attack = attacks.get(team) ?? 0;
      const defence = defences.get(team) ?? 0;
      attacks.set(team, Math.max(-1.25, Math.min(1.25, attack - step * ((attackGradient.get(team) ?? 0) + ridge * attack))));
      defences.set(team, Math.max(-1.25, Math.min(1.25, defence - step * ((defenceGradient.get(team) ?? 0) + ridge * defence))));
    }
  }

  const homeAttack = Math.exp(attacks.get(fixture.home) ?? 0);
  const homeDefence = Math.exp(defences.get(fixture.home) ?? 0);
  const awayAttack = Math.exp(attacks.get(fixture.away) ?? 0);
  const awayDefence = Math.exp(defences.get(fixture.away) ?? 0);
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
