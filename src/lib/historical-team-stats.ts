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
  cornersFor: number;
  cornersAgainst: number;
  cornerMatches: number;
  yellowCards: number;
  yellowCardMatches: number;
  redCards: number;
  redCardMatches: number;
  shotsOnTargetFor: number;
  shotsOnTargetAgainst: number;
  shotsOnTargetMatches: number;
  totalShotsFor: number;
  totalShotsAgainst: number;
  totalShotsMatches: number;
  recentForm: Array<"W" | "D" | "L">;
  lastMatch: string;
};

type MutableStats = Omit<HistoricalTeamStats, "goalsForPerMatch" | "goalsAgainstPerMatch" | "recentForm" | "lastMatch"> & {
  form: Array<"W" | "D" | "L">;
  latest: number;
};

function key(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

function validCountPair(home: number | undefined, away: number | undefined): boolean {
  return Number.isInteger(home) && Number.isInteger(away)
    && home !== undefined && away !== undefined
    && home >= 0 && home <= 100 && away >= 0 && away <= 100;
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
        cornersFor: 0, cornersAgainst: 0, cornerMatches: 0, yellowCards: 0, yellowCardMatches: 0, redCards: 0, redCardMatches: 0,
        shotsOnTargetFor: 0, shotsOnTargetAgainst: 0, shotsOnTargetMatches: 0,
        totalShotsFor: 0, totalShotsAgainst: 0, totalShotsMatches: 0,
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
    const homeCorners = match.homeCorners;
    const awayCorners = match.awayCorners;
    if (typeof homeCorners === "number" && typeof awayCorners === "number" && validCountPair(homeCorners, awayCorners)) {
      home.cornersFor += homeCorners; home.cornersAgainst += awayCorners;
      away.cornersFor += awayCorners; away.cornersAgainst += homeCorners;
      home.cornerMatches++; away.cornerMatches++;
    }
    const homeYellowCards = match.homeYellowCards;
    const awayYellowCards = match.awayYellowCards;
    if (typeof homeYellowCards === "number" && typeof awayYellowCards === "number" && validCountPair(homeYellowCards, awayYellowCards)) {
      home.yellowCards += homeYellowCards; away.yellowCards += awayYellowCards;
      home.yellowCardMatches++; away.yellowCardMatches++;
    }
    const homeRedCards = match.homeRedCards;
    const awayRedCards = match.awayRedCards;
    if (typeof homeRedCards === "number" && typeof awayRedCards === "number" && validCountPair(homeRedCards, awayRedCards)) {
      home.redCards += homeRedCards; away.redCards += awayRedCards;
      home.redCardMatches++; away.redCardMatches++;
    }
    const homeSot = match.homeShotsOnTarget;
    const awaySot = match.awayShotsOnTarget;
    if (typeof homeSot === "number" && typeof awaySot === "number" && validCountPair(homeSot, awaySot)) {
      home.shotsOnTargetFor += homeSot; home.shotsOnTargetAgainst += awaySot;
      away.shotsOnTargetFor += awaySot; away.shotsOnTargetAgainst += homeSot;
      home.shotsOnTargetMatches++; away.shotsOnTargetMatches++;
    }
    const homeShots = match.homeTotalShots;
    const awayShots = match.awayTotalShots;
    if (typeof homeShots === "number" && typeof awayShots === "number" && validCountPair(homeShots, awayShots)) {
      home.totalShotsFor += homeShots; home.totalShotsAgainst += awayShots;
      away.totalShotsFor += awayShots; away.totalShotsAgainst += homeShots;
      home.totalShotsMatches++; away.totalShotsMatches++;
    }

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
    cornersFor: stats.cornersFor, cornersAgainst: stats.cornersAgainst, cornerMatches: stats.cornerMatches,
    yellowCards: stats.yellowCards, yellowCardMatches: stats.yellowCardMatches,
    redCards: stats.redCards, redCardMatches: stats.redCardMatches,
    shotsOnTargetFor: stats.shotsOnTargetFor, shotsOnTargetAgainst: stats.shotsOnTargetAgainst, shotsOnTargetMatches: stats.shotsOnTargetMatches,
    totalShotsFor: stats.totalShotsFor, totalShotsAgainst: stats.totalShotsAgainst, totalShotsMatches: stats.totalShotsMatches,
    recentForm: stats.form.slice(-5),
    lastMatch: new Date(stats.latest).toISOString()
  })).sort((a, b) =>
    b.points - a.points || b.goalDifference - a.goalDifference
    || b.goalsFor - a.goalsFor || a.team.localeCompare(b.team, "pt")
  );
}


export type HistoricalPerformanceRanking = {
  rank: number;
  team: string;
  played: number;
  goalsForPerMatch: number;
  goalsAgainstPerMatch: number;
  homePointsPerMatch: number | null;
  awayPointsPerMatch: number | null;
  attackRank: number;
  defenceRank: number;
  homeRank: number | null;
  awayRank: number | null;
};

export type HistoricalTeamEvolution = {
  kickoff: string;
  opponent: string;
  venue: "Casa" | "Fora";
  result: "W" | "D" | "L";
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  cumulativePoints: number;
  cumulativeGoalsFor: number;
  cumulativeGoalsAgainst: number;
  leaguePosition: number;
};

/** Attack/defence and venue rankings from confirmed results; tiny samples are excluded. */
export function buildHistoricalPerformanceRankings(
  records: HistoricalMatchResult[], leagueId: string, minMatches = 3
): HistoricalPerformanceRanking[] {
  if (!Number.isInteger(minMatches) || minMatches < 1) throw new RangeError("Amostra mínima inválida.");
  const table = buildHistoricalTeamTable(records, leagueId).filter(row => row.played >= minMatches);
  const rank = (rows: typeof table, score: (row: typeof table[number]) => number, descending = true) =>
    [...rows].sort((a, b) => (descending ? score(b) - score(a) : score(a) - score(b))
      || b.played - a.played || a.team.localeCompare(b.team, "pt"));
  const attack = new Map(rank(table, row => row.goalsForPerMatch).map((row, index) => [key(row.team), index + 1]));
  const defence = new Map(rank(table, row => row.goalsAgainstPerMatch, false).map((row, index) => [key(row.team), index + 1]));
  const home = new Map(rank(table.filter(row => row.homePlayed > 0), row => (3 * row.homeWins + row.homeDraws) / row.homePlayed).map((row, index) => [key(row.team), index + 1]));
  const away = new Map(rank(table.filter(row => row.awayPlayed > 0), row => (3 * row.awayWins + row.awayDraws) / row.awayPlayed).map((row, index) => [key(row.team), index + 1]));
  return table.map(row => ({
    rank: buildHistoricalTeamTable(records, leagueId).findIndex(item => key(item.team) === key(row.team)) + 1,
    team: row.team, played: row.played,
    goalsForPerMatch: row.goalsForPerMatch, goalsAgainstPerMatch: row.goalsAgainstPerMatch,
    homePointsPerMatch: row.homePlayed ? Number(((3 * row.homeWins + row.homeDraws) / row.homePlayed).toFixed(2)) : null,
    awayPointsPerMatch: row.awayPlayed ? Number(((3 * row.awayWins + row.awayDraws) / row.awayPlayed).toFixed(2)) : null,
    attackRank: attack.get(key(row.team)) ?? 0,
    defenceRank: defence.get(key(row.team)) ?? 0,
    homeRank: home.get(key(row.team)) ?? null,
    awayRank: away.get(key(row.team)) ?? null
  }));
}

/** Cumulative team progress after each completed fixture, ranked against the league at that point in time. */
export function buildHistoricalTeamEvolution(
  records: HistoricalMatchResult[], leagueId: string, teamName: string
): HistoricalTeamEvolution[] {
  if (!teamName?.trim()) return [];
  const matches = records.filter(isValid).filter(row => row.leagueId === leagueId
    && (key(row.home) === key(teamName) || key(row.away) === key(teamName)))
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const played: HistoricalMatchResult[] = [];
  const evolution: HistoricalTeamEvolution[] = [];
  for (const match of matches) {
    played.push(match);
    const isHome = key(match.home) === key(teamName);
    const goalsFor = isHome ? match.homeGoals : match.awayGoals;
    const goalsAgainst = isHome ? match.awayGoals : match.homeGoals;
    const result = goalsFor > goalsAgainst ? "W" : goalsFor === goalsAgainst ? "D" : "L";
    const own = buildHistoricalTeamTable(played, leagueId).find(row => key(row.team) === key(teamName));
    const position = buildHistoricalTeamTable(played, leagueId).findIndex(row => key(row.team) === key(teamName)) + 1;
    if (!own || position < 1) continue;
    evolution.push({
      kickoff: match.kickoff, opponent: isHome ? match.away : match.home,
      venue: isHome ? "Casa" : "Fora", result, goalsFor, goalsAgainst,
      points: result === "W" ? 3 : result === "D" ? 1 : 0,
      cumulativePoints: own.points, cumulativeGoalsFor: own.goalsFor,
      cumulativeGoalsAgainst: own.goalsAgainst, leaguePosition: position
    });
  }
  return evolution;
}


export type HistoricalTelemetryForecast = {
  eligible: boolean;
  reason: string | null;
  sample: { cornersHome: number; cornersAway: number; cardsHome: number; cardsAway: number };
  expectedCorners: number | null;
  expectedYellowCards: number | null;
  cornersOver: Record<string, number> | null;
  yellowCardsOver: Record<string, number> | null;
};

function poissonOverProbability(expected: number, line: number): number {
  if (!Number.isFinite(expected) || expected < 0 || !Number.isFinite(line) || line < 0) return 0;
  const threshold = Math.floor(line) + 1;
  let probability = Math.exp(-expected);
  let cumulative = probability;
  for (let count = 1; count < threshold; count++) {
    probability *= expected / count;
    cumulative += probability;
  }
  return Number(Math.max(0, Math.min(1, 1 - cumulative)).toFixed(4));
}

/**
 * Diagnostic-only pre-match corners/yellow-card forecast.
 * Uses strictly prior same-league results and requires a mature sample for
 * both teams in each telemetry category. It deliberately does not produce
 * odds, value, staking, or betting recommendations.
 */
export function buildHistoricalTelemetryForecast(
  records: HistoricalMatchResult[],
  fixture: { leagueId: string; home: string; away: string; kickoff: string },
  minMatches = 20
): HistoricalTelemetryForecast {
  const empty = (reason: string, sample = { cornersHome: 0, cornersAway: 0, cardsHome: 0, cardsAway: 0 }): HistoricalTelemetryForecast => ({
    eligible: false, reason, sample,
    expectedCorners: null, expectedYellowCards: null,
    cornersOver: null, yellowCardsOver: null
  });
  if (!fixture || !fixture.leagueId?.trim() || !fixture.home?.trim() || !fixture.away?.trim()
    || key(fixture.home) === key(fixture.away) || !Number.isFinite(Date.parse(fixture.kickoff))
    || !Number.isInteger(minMatches) || minMatches < 1) {
    return empty("Jogo ou amostra mínima inválidos.");
  }
  const prior = records.filter(isValid)
    .filter(row => row.leagueId === fixture.leagueId && Date.parse(row.kickoff) < Date.parse(fixture.kickoff));
  const table = buildHistoricalTeamTable(prior, fixture.leagueId);
  const home = table.find(row => key(row.team) === key(fixture.home));
  const away = table.find(row => key(row.team) === key(fixture.away));
  if (!home || !away) return empty("Histórico das equipas indisponível.");
  const sample = {
    cornersHome: home.cornerMatches, cornersAway: away.cornerMatches,
    cardsHome: home.yellowCardMatches, cardsAway: away.yellowCardMatches
  };
  const cornersReady = home.cornerMatches >= minMatches && away.cornerMatches >= minMatches;
  const cardsReady = home.yellowCardMatches >= minMatches && away.yellowCardMatches >= minMatches;
  if (!cornersReady && !cardsReady) {
    return empty("Amostra histórica insuficiente para cantos e cartões.", sample);
  }
  const expectedCorners = cornersReady
    ? (home.cornersFor / home.cornerMatches + away.cornersAgainst / away.cornerMatches
      + away.cornersFor / away.cornerMatches + home.cornersAgainst / home.cornerMatches) / 2
    : null;
  const expectedYellowCards = cardsReady
    ? home.yellowCards / home.yellowCardMatches + away.yellowCards / away.yellowCardMatches
    : null;
  const sotReady = home.shotsOnTargetMatches >= minMatches && away.shotsOnTargetMatches >= minMatches;
  const expectedShotsOnTarget = sotReady
    ? (home.shotsOnTargetFor / home.shotsOnTargetMatches + away.shotsOnTargetAgainst / away.shotsOnTargetMatches
      + away.shotsOnTargetFor / away.shotsOnTargetMatches + home.shotsOnTargetAgainst / home.shotsOnTargetMatches) / 2
    : null;
  const cornersOver = expectedCorners === null ? null : Object.fromEntries(
    [7.5, 8.5, 9.5, 10.5].map(line => [String(line), poissonOverProbability(expectedCorners, line)])
  );
  const yellowCardsOver = expectedYellowCards === null ? null : Object.fromEntries(
    [2.5, 3.5, 4.5].map(line => [String(line), poissonOverProbability(expectedYellowCards, line)])
  );
  return {
    eligible: cornersReady || cardsReady,
    reason: cornersReady && cardsReady ? null : "Previsão parcial: falta maturidade numa das categorias.",
    sample,
    expectedCorners: expectedCorners === null ? null : Number(expectedCorners.toFixed(2)),
    expectedYellowCards: expectedYellowCards === null ? null : Number(expectedYellowCards.toFixed(2)),
    cornersOver, yellowCardsOver,
    ...(expectedShotsOnTarget !== null ? { expectedShotsOnTarget: Number(expectedShotsOnTarget.toFixed(2)) } : {}),
  };
}

export type FixtureTelemetryProfile = {
  homeCornersFor: number | null;
  homeCornersAgainst: number | null;
  awayCornersFor: number | null;
  awayCornersAgainst: number | null;
  cornerSample: { home: number; away: number };
  homeSotFor: number | null;
  homeSotAgainst: number | null;
  awaySotFor: number | null;
  awaySotAgainst: number | null;
  sotSample: { home: number; away: number };
  homeYellowAvg: number | null;
  awayYellowAvg: number | null;
  cardSample: { home: number; away: number };
  leagueAvgCorners: number | null;
  leagueAvgSot: number | null;
  leagueAvgYellows: number | null;
};

/**
 * Extracts prior same-league corners, shots-on-target, and yellow card averages for a fixture
 * plus league-wide empirical baselines for Empirical-Bayes shrinkage.
 */
export function buildFixtureTelemetryProfile(
  records: HistoricalMatchResult[],
  fixture: { leagueId: string; home: string; away: string; kickoff: string }
): FixtureTelemetryProfile {
  const empty: FixtureTelemetryProfile = {
    homeCornersFor: null,
    homeCornersAgainst: null,
    awayCornersFor: null,
    awayCornersAgainst: null,
    cornerSample: { home: 0, away: 0 },
    homeSotFor: null,
    homeSotAgainst: null,
    awaySotFor: null,
    awaySotAgainst: null,
    sotSample: { home: 0, away: 0 },
    homeYellowAvg: null,
    awayYellowAvg: null,
    cardSample: { home: 0, away: 0 },
    leagueAvgCorners: null,
    leagueAvgSot: null,
    leagueAvgYellows: null,
  };
  if (!fixture || !fixture.leagueId?.trim() || !fixture.home?.trim() || !fixture.away?.trim()) return empty;
  const fixtureMs = Date.parse(fixture.kickoff);
  const prior = records
    .filter(isValid)
    .filter(row => row.leagueId === fixture.leagueId && (!Number.isFinite(fixtureMs) || Date.parse(row.kickoff) < fixtureMs));
  if (!prior.length) return empty;

  const table = buildHistoricalTeamTable(prior, fixture.leagueId);
  const home = table.find(row => key(row.team) === key(fixture.home));
  const away = table.find(row => key(row.team) === key(fixture.away));

  let lgCornerSum = 0, lgCornerN = 0;
  let lgSotSum = 0, lgSotN = 0;
  let lgYellowSum = 0, lgYellowN = 0;
  for (const r of prior) {
    if (typeof r.homeCorners === "number" && typeof r.awayCorners === "number" && validCountPair(r.homeCorners, r.awayCorners)) {
      lgCornerSum += r.homeCorners + r.awayCorners;
      lgCornerN++;
    }
    if (typeof r.homeShotsOnTarget === "number" && typeof r.awayShotsOnTarget === "number" && validCountPair(r.homeShotsOnTarget, r.awayShotsOnTarget)) {
      lgSotSum += r.homeShotsOnTarget + r.awayShotsOnTarget;
      lgSotN++;
    }
    if (typeof r.homeYellowCards === "number" && typeof r.awayYellowCards === "number" && validCountPair(r.homeYellowCards, r.awayYellowCards)) {
      lgYellowSum += r.homeYellowCards + r.awayYellowCards;
      lgYellowN++;
    }
  }

  return {
    homeCornersFor: home && home.cornerMatches > 0 ? home.cornersFor / home.cornerMatches : null,
    homeCornersAgainst: home && home.cornerMatches > 0 ? home.cornersAgainst / home.cornerMatches : null,
    awayCornersFor: away && away.cornerMatches > 0 ? away.cornersFor / away.cornerMatches : null,
    awayCornersAgainst: away && away.cornerMatches > 0 ? away.cornersAgainst / away.cornerMatches : null,
    cornerSample: { home: home?.cornerMatches ?? 0, away: away?.cornerMatches ?? 0 },
    homeSotFor: home && home.shotsOnTargetMatches > 0 ? home.shotsOnTargetFor / home.shotsOnTargetMatches : null,
    homeSotAgainst: home && home.shotsOnTargetMatches > 0 ? home.shotsOnTargetAgainst / home.shotsOnTargetMatches : null,
    awaySotFor: away && away.shotsOnTargetMatches > 0 ? away.shotsOnTargetFor / away.shotsOnTargetMatches : null,
    awaySotAgainst: away && away.shotsOnTargetMatches > 0 ? away.shotsOnTargetAgainst / away.shotsOnTargetMatches : null,
    sotSample: { home: home?.shotsOnTargetMatches ?? 0, away: away?.shotsOnTargetMatches ?? 0 },
    homeYellowAvg: home && home.yellowCardMatches > 0 ? home.yellowCards / home.yellowCardMatches : null,
    awayYellowAvg: away && away.yellowCardMatches > 0 ? away.yellowCards / away.yellowCardMatches : null,
    cardSample: { home: home?.yellowCardMatches ?? 0, away: away?.yellowCardMatches ?? 0 },
    leagueAvgCorners: lgCornerN > 0 ? lgCornerSum / lgCornerN : null,
    leagueAvgSot: lgSotN > 0 ? lgSotSum / lgSotN : null,
    leagueAvgYellows: lgYellowN > 0 ? lgYellowSum / lgYellowN : null,
  };
}
