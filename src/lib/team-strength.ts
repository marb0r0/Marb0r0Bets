export type HistoricalMatchResult = {
  leagueId: string;
  kickoff: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  homeCorners?: number;
  awayCorners?: number;
  homeYellowCards?: number;
  awayYellowCards?: number;
  homeRedCards?: number;
  awayRedCards?: number;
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
  leagueHomeAvg?: number;
  leagueAwayAvg?: number;
  empiricalRho?: number;
};

const emptyEstimate = (reason: string, leagueMatches = 0, homeMatches = 0, awayMatches = 0): HistoricalStrengthEstimate => ({
  eligible: false, reason, leagueMatches, homeMatches, awayMatches,
  homeAttack: null, homeDefence: null, awayAttack: null, awayDefence: null,
  homeXg: null, awayXg: null
});

function teamKey(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

function leagueKey(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en");
}

function validResult(row: HistoricalMatchResult): boolean {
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
 * recent matches receive more weight and Bayesian L2 prior shrinks sparse teams
 * proportionally without suppressing strong ratings on large league samples.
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
  const teamHomeWeight = new Map<string, number>();
  const teamAwayWeight = new Map<string, number>();
  for (const { row, weight } of weighted) {
    const hk = teamKey(row.home);
    const ak = teamKey(row.away);
    teamCounts.set(hk, (teamCounts.get(hk) ?? 0) + 1);
    teamCounts.set(ak, (teamCounts.get(ak) ?? 0) + 1);
    teamHomeWeight.set(hk, (teamHomeWeight.get(hk) ?? 0) + weight);
    teamAwayWeight.set(ak, (teamAwayWeight.get(ak) ?? 0) + weight);
  }
  const homeMatches = Math.min(teamCounts.get(teamKey(fixture.home)) ?? 0, maxTeamMatches);
  const awayMatches = Math.min(teamCounts.get(teamKey(fixture.away)) ?? 0, maxTeamMatches);
  if (homeMatches < minTeamMatches || awayMatches < minTeamMatches) {
    return emptyEstimate("Histórico individual das equipas insuficiente.", leagueMatches, homeMatches, awayMatches);
  }

  // Fit venue-specific attack and defensive-weakness ratings jointly.
  // Scale Bayesian L2 prior cleanly in match-weight units (independent of total league matches)
  // and normalize gradient steps per team venue weight so large histories sharpen estimates.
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
  const avgTeamVenueWeight = Math.max(1, weightTotal / Math.max(1, teamCounts.size));
  const priorPenalty = options.ridge !== undefined
    ? Math.max(0.05, ridge * Math.max(2, avgTeamVenueWeight))
    : Math.max(0.35, priorWeight * 0.35);

  const recenter = (map: Map<string, number>, weightsMap: Map<string, number>) => {
    let sum = 0;
    let count = 0;
    for (const [t, w] of weightsMap) {
      if (w > 0) {
        sum += map.get(t) ?? 0;
        count++;
      }
    }
    if (count > 1) {
      const mean = sum / count;
      for (const [t, w] of weightsMap) {
        if (w > 0) {
          map.set(t, Math.max(-1.25, Math.min(1.25, (map.get(t) ?? 0) - mean)));
        }
      }
    }
  };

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
      const hk = teamKey(row.home);
      const ak = teamKey(row.away);
      const homeAttack = homeAttacks.get(hk) ?? 0;
      const awayDefence = awayDefences.get(ak) ?? 0;
      const awayAttack = awayAttacks.get(ak) ?? 0;
      const homeDefence = homeDefences.get(hk) ?? 0;
      const expectedHome = leagueHomeAverage * Math.exp(Math.max(-2, Math.min(2, homeAttack + awayDefence)));
      const expectedAway = leagueAwayAverage * Math.exp(Math.max(-2, Math.min(2, awayAttack + homeDefence)));
      const homeError = (expectedHome - row.homeGoals) * weight;
      const awayError = (expectedAway - row.awayGoals) * weight;
      homeAttackGradient.set(hk, (homeAttackGradient.get(hk) ?? 0) + homeError);
      awayDefenceGradient.set(ak, (awayDefenceGradient.get(ak) ?? 0) + homeError);
      awayAttackGradient.set(ak, (awayAttackGradient.get(ak) ?? 0) + awayError);
      homeDefenceGradient.set(hk, (homeDefenceGradient.get(hk) ?? 0) + awayError);
    }
    let maxDelta = 0;
    for (const team of teamCounts.keys()) {
      const hw = teamHomeWeight.get(team) ?? 0;
      const aw = teamAwayWeight.get(team) ?? 0;
      const homeStep = 0.32 / (hw * Math.max(0.6, leagueHomeAverage) + priorPenalty + 0.5);
      const awayStep = 0.32 / (aw * Math.max(0.6, leagueAwayAverage) + priorPenalty + 0.5);

      const ha = homeAttacks.get(team) ?? 0;
      const hd = homeDefences.get(team) ?? 0;
      const aa = awayAttacks.get(team) ?? 0;
      const ad = awayDefences.get(team) ?? 0;

      const nha = hw > 0 ? Math.max(-1.25, Math.min(1.25, ha - homeStep * ((homeAttackGradient.get(team) ?? 0) + priorPenalty * ha))) : 0;
      const nhd = hw > 0 ? Math.max(-1.25, Math.min(1.25, hd - awayStep * ((homeDefenceGradient.get(team) ?? 0) + priorPenalty * hd))) : 0;
      const naa = aw > 0 ? Math.max(-1.25, Math.min(1.25, aa - awayStep * ((awayAttackGradient.get(team) ?? 0) + priorPenalty * aa))) : 0;
      const nad = aw > 0 ? Math.max(-1.25, Math.min(1.25, ad - homeStep * ((awayDefenceGradient.get(team) ?? 0) + priorPenalty * ad))) : 0;

      maxDelta = Math.max(maxDelta, Math.abs(nha - ha), Math.abs(nhd - hd), Math.abs(naa - aa), Math.abs(nad - ad));
      homeAttacks.set(team, nha);
      homeDefences.set(team, nhd);
      awayAttacks.set(team, naa);
      awayDefences.set(team, nad);
    }
    recenter(homeAttacks, teamHomeWeight);
    recenter(homeDefences, teamHomeWeight);
    recenter(awayAttacks, teamAwayWeight);
    recenter(awayDefences, teamAwayWeight);
    if (maxDelta < 1e-5) break;
  }

  // Empirical low-score draw correlation (Dixon-Coles rho) shrunk safely toward -0.10 baseline.
  let lowTotalWeight = 0;
  let lowDrawWeight = 0;
  for (const { row, weight } of weighted) {
    if (row.homeGoals <= 1 && row.awayGoals <= 1) {
      lowTotalWeight += weight;
      if (row.homeGoals === row.awayGoals) lowDrawWeight += weight;
    }
  }
  const indep00 = Math.exp(-leagueHomeAverage - leagueAwayAverage);
  const indep11 = leagueHomeAverage * leagueAwayAverage * indep00;
  const indep01 = leagueAwayAverage * indep00;
  const indep10 = leagueHomeAverage * indep00;
  const indepLowDrawShare = (indep00 + indep11) / Math.max(1e-6, indep00 + indep11 + indep01 + indep10);
  const observedLowDrawShare = lowTotalWeight > 0 ? lowDrawWeight / lowTotalWeight : indepLowDrawShare;
  const rhoNudge = lowTotalWeight > 0 ? -(observedLowDrawShare - indepLowDrawShare) * 0.4 : 0;
  const rhoShrink = weightTotal / (weightTotal + 40);
  const empiricalRho = Number(Math.max(-0.16, Math.min(0.02, -0.1 + rhoShrink * rhoNudge)).toFixed(3));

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
    homeXg: Number(homeXg.toFixed(3)), awayXg: Number(awayXg.toFixed(3)),
    leagueHomeAvg: Number(leagueHomeAverage.toFixed(3)),
    leagueAwayAvg: Number(leagueAwayAverage.toFixed(3)),
    empiricalRho
  };
}
