import test from "node:test";
import assert from "node:assert/strict";
import {
  asianHandicapFromMatrix,
  bayesianKellyStake,
  compareZipVsDixonColes,
  computeDynamicLeagueElo,
  computeBenchDepthScore,
  computeH2HHistory,
  computeOptimalTimingByLeague,
  computeRestAndCongestion,
  decorrelateAgentVotes,
  deduplicatePlayersByKey,
  detectTwoLegAggregate,
  dieboldMarianoTest,
  estimateZeroInflationProb,
  evaluateWeatherAgent,
  evaluateStandingsMotivation,
  fitTemperatureScaling,
  minEdgeForOdds,
  normalizePlayerKey,
  optimizePortfolioStakes,
  runEvolutionAgentsForMatch,
  shinFairProbabilities,
  simulatePortfolioDrawdown,
  tennisMarkovMatchWin,
  weibullCountScoreMatrix,
  zeroInflatedScoreMatrix,
} from "./evolution-agents.ts";
import { runMatchAgents, type AgentConsensusVote } from "./agent-engine.ts";
import { calculateLiveForecast, scoreMatrix, type MatchDetail, type MatchView } from "./football.ts";
import { getExposureStatus, rebalanceSettledUnit, registerStake, setBankrollAmount, type SimpleStorage } from "./bankroll.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

function memoryStorage(): SimpleStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

function matrixSum(m: number[][]): number {
  return m.reduce((s, row) => s + row.reduce((rs, v) => rs + v, 0), 0);
}

test("Standings motivation abstains without league size and explicit team objectives", () => {
  const result = evaluateStandingsMotivation({
    homeRank: 3, homePoints: 55, homePlayed: 25, homeDiff: "+20",
    awayRank: 14, awayPoints: 28, awayPlayed: 25, awayDiff: "-8",
  });
  assert.equal(result.status, "waiting");
  assert.equal(result.vote, "neutro");
  assert.equal(result.confidence, 0);
  assert.match(result.note, /objetivos de classificação explícitos/);
});

test("Standings motivation uses team-specific objective ranks, not fixed league positions", () => {
  const result = evaluateStandingsMotivation({
    homeRank: 5, homePoints: 48, homePlayed: 30, homeDiff: "+12",
    awayRank: 14, awayPoints: 30, awayPlayed: 30, awayDiff: "-5",
    leagueSize: 18, homeObjectiveRank: 4, awayObjectiveRank: 18,
  });
  assert.equal(result.status, "executed");
  assert.equal(result.vote, "1");
  assert.ok(result.confidence <= 0.58);
});

test("Standings motivation stays neutral when both teams have comparable objective pressure", () => {
  const result = evaluateStandingsMotivation({
    homeRank: 4, homePoints: 50, homePlayed: 28, homeDiff: "+15",
    awayRank: 15, awayPoints: 26, awayPlayed: 28, awayDiff: "-10",
    leagueSize: 18, homeObjectiveRank: 4, awayObjectiveRank: 16,
  });
  assert.equal(result.status, "executed");
  assert.equal(result.vote, "neutro");
});

test("ZIP matrix normalizes to 1 and raises 0-0 frequency over Dixon-Coles (#3)", () => {
  const dc = scoreMatrix(1.2, 0.95, -0.1, 10);
  const zip = zeroInflatedScoreMatrix(1.2, 0.95, -0.1, 0.12, 10);
  assert.ok(Math.abs(matrixSum(zip) - 1) < 1e-6);
  const cmp = compareZipVsDixonColes(dc, zip);
  assert.ok(cmp.zeroZeroDeltaPp > 0);
  assert.ok(Math.abs(cmp.zipHome + cmp.zipDraw + cmp.zipAway - 1) < 1e-4);
});

test("Bench depth waits for both published substitute lists (#19)", () => {
  const oneSideOnly: MatchDetail["lineups"] = {
    home: { team: "Casa", formation: null, starters: [], substitutes: [] },
    away: null,
  };
  const partial = computeBenchDepthScore(oneSideOnly);
  assert.equal(partial.status, "waiting");
  assert.equal(partial.edgeSide, "neutro");

  const bothPublished: MatchDetail["lineups"] = {
    home: { team: "Casa", formation: null, starters: [], substitutes: [] },
    away: { team: "Fora", formation: null, starters: [], substitutes: [] },
  };
  const emptyButPublished = computeBenchDepthScore(bothPublished);
  assert.equal(emptyButPublished.status, "executed");
  assert.equal(emptyButPublished.homeDepth, 0);
  assert.equal(emptyButPublished.awayDepth, 0);
  assert.equal(emptyButPublished.edgeSide, "neutro");

  const populated: MatchDetail["lineups"] = {
    home: { team: "Casa", formation: null, starters: [], substitutes: [
      { id: "s1", name: "Avançado", jersey: "9", position: "F", starter: false, yellowCard: false, redCard: false, subbedIn: false, subbedOut: false, goals: 0 },
    ] },
    away: { team: "Fora", formation: null, starters: [], substitutes: [] },
  };
  const scored = computeBenchDepthScore(populated);
  assert.equal(scored.status, "executed");
  assert.equal(scored.homeDepth, 13);
  assert.equal(scored.awayDepth, 0);
  assert.equal(scored.edgeSide, "1");
});

test("Weibull count matrix normalizes cleanly across shapes (#4)", () => {
  for (const c of [0.85, 1.0, 1.15]) {
    const m = weibullCountScoreMatrix(1.6, 1.1, c, 10);
    assert.ok(Math.abs(matrixSum(m) - 1) < 1e-6);
  }
});

test("Dynamic Elo processes strictly chronological matches < kickoff and bounds HFA (#9)", () => {
  const history: HistoricalMatchResult[] = [
    { leagueId: "por.1", home: "SL Benfica", away: "Estoril", homeGoals: 3, awayGoals: 0, kickoff: "2026-10-01T18:00:00Z" },
    { leagueId: "por.1", home: "FC Porto", away: "SL Benfica", homeGoals: 0, awayGoals: 2, kickoff: "2026-10-08T18:00:00Z" },
    { leagueId: "por.1", home: "SL Benfica", away: "Moreirense", homeGoals: 4, awayGoals: 1, kickoff: "2026-10-15T18:00:00Z" },
    { leagueId: "por.1", home: "Arouca", away: "SL Benfica", homeGoals: 0, awayGoals: 2, kickoff: "2026-10-22T18:00:00Z" },
    { leagueId: "por.1", home: "Moreirense", away: "Estoril", homeGoals: 1, awayGoals: 1, kickoff: "2026-10-29T18:00:00Z" },
    { leagueId: "por.1", home: "SL Benfica", away: "Farense", homeGoals: 2, awayGoals: 0, kickoff: "2026-11-05T18:00:00Z" },
    // Future match should be excluded!
    { leagueId: "por.1", home: "Arouca", away: "SL Benfica", homeGoals: 9, awayGoals: 0, kickoff: "2026-12-01T18:00:00Z" },
  ];
  const elo = computeDynamicLeagueElo(history, "por.1", "SL Benfica", "Arouca", "2026-11-20T18:00:00Z");
  assert.equal(elo.eligible, true);
  assert.equal(elo.matchesTracked, 6);
  assert.ok(elo.homeElo > elo.awayElo);
  assert.ok(elo.homeFieldBonus >= 20 && elo.homeFieldBonus <= 110);
  assert.ok(Math.abs(elo.eloProbHome + elo.eloProbDraw + elo.eloProbAway - 1) < 1e-3);
});

test("Dynamic Elo keeps 1X2 probabilities normalized for extreme rating gaps", () => {
  const history: HistoricalMatchResult[] = Array.from({ length: 36 }, (_, i) => ({
    leagueId: "test.league",
    home: "Dominant",
    away: "Underdog",
    homeGoals: 4,
    awayGoals: 0,
    kickoff: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  }));
  const elo = computeDynamicLeagueElo(
    history,
    "test.league",
    "Dominant",
    "Underdog",
    "2026-03-01T18:00:00Z",
  );
  const total = elo.eloProbHome + elo.eloProbDraw + elo.eloProbAway;
  assert.ok(Math.abs(total - 1) < 1e-4);
  assert.ok([elo.eloProbHome, elo.eloProbDraw, elo.eloProbAway].every(
    (probability) => probability >= 0 && probability <= 1,
  ));
  assert.ok(elo.eloProbAway > 0 && elo.eloProbAway < elo.eloProbHome);
});
test("Shin fair probabilities normalize and reduce outsider implied share relative to multiplicative (#34)", () => {
  const odds: [number, number, number] = [1.35, 5.2, 9.5];
  const shin = shinFairProbabilities(odds);
  assert.ok(Math.abs(shin.home + shin.draw + shin.away - 1) < 1e-6);
  assert.ok(shin.z > 0);
  const invSum = 1 / odds[0] + 1 / odds[1] + 1 / odds[2];
  const multAway = (1 / odds[2]) / invSum;
  assert.ok(shin.away < multAway);
});

test("Shin solver finds z above 0.25 for extreme but valid overround", () => {
  const shin = shinFairProbabilities([1.01, 1.02, 1.03]);
  const total = shin.home + shin.draw + shin.away;
  assert.ok(shin.z > 0.25);
  assert.ok(Math.abs(total - 1) < 1e-6);
  assert.ok([shin.home, shin.draw, shin.away].every((p) => p > 0 && p < 1));
});

test("Shin solver remains stable for near-even extremely short prices", () => {
  const shin = shinFairProbabilities([1.001, 1.001, 1.001]);
  assert.ok(shin.z > 0.9);
  assert.ok(Math.abs(shin.home + shin.draw + shin.away - 1) < 1e-6);
});
test("Asian handicap fair lines match 1X2 DNB and +-0.5 invariants (#37)", () => {
  const m = scoreMatrix(1.7, 1.0, -0.1, 8);
  const lines = asianHandicapFromMatrix(m);
  const dnbHome = lines.find((l) => l.line.includes("Casa 0.0"));
  const minusHalf = lines.find((l) => l.line === "Casa -0.5");
  const plusHalf = lines.find((l) => l.line === "Fora +0.5");
  assert.ok(dnbHome && minusHalf && plusHalf);
  assert.ok(Math.abs(minusHalf.winProb + plusHalf.winProb - 1) < 1e-3);
  assert.ok(dnbHome.fairOdds < 1 / minusHalf.winProb);
});

test("Cluster-decorrelated agent vote weighting dampens redundant signals (#44, #48)", () => {
  const votes: AgentConsensusVote[] = [
    { id: "a1", agent: "A1", family: "Modelo de golos", status: "executed", vote: "1", confidence: 0.7, reason: "r1" },
    { id: "a2", agent: "A2", family: "Modelo de golos", status: "executed", vote: "1", confidence: 0.7, reason: "r2" },
    { id: "a3", agent: "A3", family: "Modelo de golos", status: "executed", vote: "1", confidence: 0.7, reason: "r3" },
    { id: "a4", agent: "A4", family: "Modelo de golos", status: "executed", vote: "1", confidence: 0.7, reason: "r4" },
    { id: "b1", agent: "B1", family: "Mercados e preços", status: "executed", vote: "2", confidence: 0.65, reason: "r5" },
  ];
  // Equal-count raw would be 4/5 = 80%; cluster decorrelation weighs 4/sqrt(4) = 2 vs 1 -> 66.7%
  const res = decorrelateAgentVotes(votes);
  assert.equal(res.topOutcome, "1");
  assert.ok(res.weightedConsensusPct < 75);
});

test("Portfolio cluster scaling, Bayesian Kelly, variance edge, and deterministic drawdown (#52-#57)", () => {
  const eLow = minEdgeForOdds(1.7, 0.03);
  const eHigh = minEdgeForOdds(4.2, 0.03);
  assert.ok(eHigh > eLow);

  const kSmall = bayesianKellyStake(0.55, 2.2, 8, 0.08);
  const kLarge = bayesianKellyStake(0.55, 2.2, 120, 0.0);
  assert.ok(kLarge > kSmall && kSmall >= 0);

  const scaled = optimizePortfolioStakes([
    { matchId: "m1", league: "Premier League", kickoff: "2026-11-20T15:00:00Z", stakePct: 0.03 },
    { matchId: "m2", league: "Premier League", kickoff: "2026-11-20T15:00:00Z", stakePct: 0.03 },
  ], 0.04);
  assert.ok(scaled[0].portfolioStakePct + scaled[1].portfolioStakePct <= 0.0405);

  const sim1 = simulatePortfolioDrawdown([{ probability: 0.56, odds: 2.0, stakePct: 0.02 }], 300, 100, 42);
  const sim2 = simulatePortfolioDrawdown([{ probability: 0.56, odds: 2.0, stakePct: 0.02 }], 300, 100, 42);
  assert.deepEqual(sim1, sim2);
});

test("Temperature scaling (#64) and Diebold-Mariano (#68) detect calibration and edge vs market", () => {
  const overconfidentRecords = Array.from({ length: 24 }, (_, i) => ({
    home: 0.85,
    draw: 0.1,
    away: 0.05,
    result: (i % 3 === 0 ? "draw" : "home") as "home" | "draw" | "away",
    markets: {
      "1": { probability: 0.85, odds: 1.85, outcome: i % 3 !== 0 },
      X: { probability: 0.1, odds: 3.5, outcome: i % 3 === 0 },
      "2": { probability: 0.05, odds: 4.2, outcome: false },
    },
  }));
  const ts = fitTemperatureScaling(overconfidentRecords);
  assert.equal(ts.eligible, true);
  assert.ok(ts.temperature > 1);
  assert.ok((ts.calibratedLogLoss ?? 99) < (ts.rawLogLoss ?? 0));

  const dm = dieboldMarianoTest(overconfidentRecords);
  assert.equal(dm.eligible, true);
  assert.equal(typeof dm.statistic, "number");
});

test("Rest <72h (#71), H2H 24m (#80), Two-Leg Aggregate (#77), Weather (#49) & Player Normalization (#20)", () => {
  const hist: HistoricalMatchResult[] = [
    { leagueId: "ucl", home: "Arsenal", away: "FC Porto", homeGoals: 0, awayGoals: 1, kickoff: "2026-11-10T20:00:00Z" },
    { leagueId: "ucl", home: "FC Porto", away: "Sporting", homeGoals: 2, awayGoals: 1, kickoff: "2026-11-18T19:00:00Z" },
  ];
  const rest = computeRestAndCongestion(hist, "FC Porto", "2026-11-20T20:00:00Z");
  assert.equal(rest.under72h, true);

  const twoLeg = detectTwoLegAggregate(hist, "ucl", "FC Porto", "Arsenal", "2026-11-20T20:00:00Z");
  assert.equal(twoLeg.isSecondLeg, true);
  assert.equal(twoLeg.homeAggregateLead, 1);

  const h2h = computeH2HHistory(hist, "FC Porto", "Arsenal", "2026-11-20T20:00:00Z", 24);
  assert.equal(h2h.total, 1);
  assert.equal(h2h.homeWins, 1);

  const weather = evaluateWeatherAgent({ tempC: 11, windKmh: 36, condition: "Heavy Rain" });
  assert.equal(weather.status, "executed");
  assert.ok(weather.totalGoalsMultiplier < 1);

  assert.equal(normalizePlayerKey("João Félix"), normalizePlayerKey("Joao Felix"));
  const dedup = deduplicatePlayersByKey([
    { id: "101", name: "Bruno Fernandes" },
    { id: "101", name: "B. Fernandes" },
    { name: "João Félix" },
    { name: "Joao Felix" },
  ]);
  assert.equal(dedup.length, 2);
});

test("H2H history ignores invalid scores and future records and rejects invalid fixture dates", () => {
  const records: HistoricalMatchResult[] = [
    { leagueId: "league", home: "Arsenal", away: "FC Porto", homeGoals: 1, awayGoals: 0, kickoff: "2026-10-10T18:00:00Z" },
    { leagueId: "league", home: "Arsenal", away: "FC Porto", homeGoals: Number.NaN, awayGoals: 2, kickoff: "2026-10-11T18:00:00Z" },
    { leagueId: "league", home: "Arsenal", away: "FC Porto", homeGoals: 31, awayGoals: 0, kickoff: "2026-10-12T18:00:00Z" },
    { leagueId: "league", home: "Arsenal", away: "FC Porto", homeGoals: 0, awayGoals: 3, kickoff: "2026-12-10T18:00:00Z" },
    { leagueId: "league", home: "Arsenal", away: "Arsenal", homeGoals: 0, awayGoals: 0, kickoff: "2026-10-13T18:00:00Z" },
  ];
  const h2h = computeH2HHistory(records, "Arsenal", "FC Porto", "2026-11-10T18:00:00Z");
  assert.equal(h2h.total, 1);
  assert.equal(h2h.homeWins, 1);
  assert.equal(h2h.avgGoals, 1);

  const invalidDate = computeH2HHistory(records, "Arsenal", "FC Porto", "not-a-date");
  assert.equal(invalidDate.total, 0);
  assert.equal(invalidDate.avgGoals, null);
  assert.match(invalidDate.note, /data de referência inválida/);
});

test("Exact Markov tennis model increases match win prob monotonically with serve edge (#87)", () => {
  const even = tennisMarkovMatchWin(0.62, 0.62, 3);
  assert.ok(Math.abs(even.matchHome - 0.5) < 0.03);
  const fav = tennisMarkovMatchWin(0.7, 0.58, 3);
  assert.ok(fav.matchHome > even.matchHome);
  assert.ok(fav.setHome > 0.5 && fav.expectedSets >= 2 && fav.expectedSets <= 3);
});

test("Live forecast handles VAR freeze (#27), second-yellow risk (#17), next-goal fair odds (#28) & reconciliation (#30)", () => {
  const match: MatchView = {
    id: "live-1",
    leagueId: "por.1",
    league: "Liga Portugal",
    kickoff: "2026-11-19T19:00:00Z",
    phase: "in",
    detail: "72'",
    home: "Benfica",
    away: "Braga",
    homeScore: 1,
    awayScore: 1,
    formHome: "WWWWW",
    formAway: "WLDWW",
    homeXg: 1.7,
    awayXg: 1.1,
    modelSource: "recent-form",
    historicalMatches: 0,
    model: { home: 0.5, draw: 0.25, away: 0.25, over25: 0.54, btts: 0.5 },
    modelRaw: { home: 0.5, draw: 0.25, away: 0.25 },
    odds: null,
    book: null,
    markets: [],
  };
  const lineups: MatchDetail["lineups"] = {
    home: {
      team: "Benfica",
      formation: "4-2-3-1",
      starters: [
        { id: "1", name: "Otávio", jersey: "6", position: "CB", starter: true, yellowCard: true, redCard: false, subbedIn: false, subbedOut: false, goals: 0 },
        { id: "2", name: "Florentino", jersey: "61", position: "CDM", starter: true, yellowCard: true, redCard: false, subbedIn: false, subbedOut: false, goals: 0 },
        { id: "3", name: "Bah", jersey: "6", position: "RB", starter: true, yellowCard: true, redCard: false, subbedIn: false, subbedOut: false, goals: 0 },
      ],
      substitutes: [],
    },
    away: null,
  };
  const timeline: MatchDetail["timeline"] = [
    { id: "g1", clock: "15'", minuteNum: 15, type: "goal", text: "Golo Benfica", team: "Benfica", side: "home" },
    { id: "g2", clock: "40'", minuteNum: 40, type: "goal", text: "Golo Braga", team: "Braga", side: "away" },
    { id: "s1", clock: "66'", minuteNum: 66, type: "substitution", text: "Substituição Benfica", team: "Benfica", side: "home" },
    { id: "v1", clock: "71'", minuteNum: 71, type: "var", text: "Revisão VAR possível penálti", team: null, side: null },
  ];
  const fc = calculateLiveForecast(match, [], timeline, lineups);
  assert.ok(fc);
  assert.equal(fc.varFreezeAlert, true);
  assert.equal(fc.scoreReconciled, true);
  assert.ok((fc.addedMinutesEstimate ?? 0) >= 2);
  assert.ok(fc.nextGoal && fc.nextGoal.home + fc.nextGoal.away + fc.nextGoal.drawNone > 0.99);
  assert.ok(fc.liveFactors?.some((f) => f.includes("2.º amarelo")));
});

test("Weekly Stop-Loss (#55), Closed-Balance Unit Rebalance (#60) and CLV timing (#40) work cleanly", () => {
  const st = memoryStorage();
  setBankrollAmount(st, 1000);
  registerStake(st, 30);
  const exp = getExposureStatus(st);
  assert.equal(exp.weeklyStaked, 30);
  assert.ok(exp.weeklyLimit > exp.dailyStaked);
  const unit = rebalanceSettledUnit(st, 0.01);
  assert.equal(unit.closedBankroll, 970);
  assert.equal(unit.unitEuro, 9.7);

  const timing = computeOptimalTimingByLeague([
    {
      id: "t1",
      matchId: "m1",
      match: "A vs B",
      league: "Liga Portugal",
      market: "1",
      selection: "A",
      grade: "A",
      probability: 0.6,
      odds: 2.1,
      closingOdds: 1.9,
      clv: 2.1 / 1.9 - 1,
      edge: 0.08,
      expectedValue: 0.26,
      stakePct: 0.02,
      reasons: [],
      cautions: [],
      capturedAt: "2026-11-19T14:00:00Z",
      kickoff: "2026-11-19T18:00:00Z",
    },
  ]);
  assert.equal(timing.buckets.length, 1);
  assert.equal(timing.buckets[0].bucket, "2–6h");
  assert.ok(timing.buckets[0].avgClv > 0);
});

test("runMatchAgents integrates all 25 council agents cleanly without circular imports", () => {
  const match: MatchView = {
    id: "pre-1",
    leagueId: "por.1",
    league: "Liga Portugal",
    kickoff: new Date(Date.now() + 86_400_000).toISOString(),
    phase: "pre",
    detail: "Agendado",
    home: "Benfica",
    away: "Arouca",
    homeScore: null,
    awayScore: null,
    formHome: "WWWWW",
    formAway: "LLDLL",
    homeXg: 2.1,
    awayXg: 0.7,
    modelSource: "historical-strength",
    historicalMatches: 40,
    historicalHomeMatches: 12,
    historicalAwayMatches: 12,
    model: { home: 0.7, draw: 0.2, away: 0.1, over25: 0.58, btts: 0.41 },
    modelRaw: { home: 0.7, draw: 0.2, away: 0.1 },
    odds: { home: 1.48, draw: 4.5, away: 7.0 },
    book: "ESPN",
    markets: [
      { group: "Resultado", name: "1", probability: 0.7 },
      { group: "Resultado", name: "X", probability: 0.2 },
      { group: "Resultado", name: "2", probability: 0.1 },
      { group: "Dupla hipótese", name: "1X", probability: 0.9 },
      { group: "Dupla hipótese", name: "12", probability: 0.8 },
      { group: "Dupla hipótese", name: "X2", probability: 0.3 },
    ],
  };
  const report = runMatchAgents(match, null, null, { historicalResults: [] });
  assert.equal(report.agentConsensus.totalAgents, 125);
  assert.ok(report.decorrelatedConsensus);
  assert.ok(report.evolutionDiagnostics);
  assert.ok(estimateZeroInflationProb([], "por.1", match.kickoff) >= 0);
  const direct = runEvolutionAgentsForMatch(match, null, { historicalResults: [] });
  assert.equal(direct.evolutionAgents.length, 9);
  const zipVote = direct.evolutionAgents.find((agent) => agent.id === "evo-zip-weibull");
  assert.ok(zipVote);
  assert.equal(zipVote.agent, "ZIP (Weibull em diagnóstico)");
  assert.match(zipVote.reason, /Weibull.*não influenciam este voto/);
});
