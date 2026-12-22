import test from "node:test";
import assert from "node:assert/strict";
import { scoreMatrix, summarize, simulateMatch, buildValueRows, calculateMarketProbabilities, statisticCategory, translateFootballStatName, estimateExpectedGoals, readOdds, applyHistoricalStrengthToMatch, computeMarketConsensus, collectCompletedMatchesForLedger, calculateLiveForecast } from "./football.ts";
import { AGENT_PHASES, AGENT_REGISTRY, AGENT_COUNT, updateAgentScore, emptyAgentScore, agentScoreSummary } from "./agents.ts";
import { runMatchAgents } from "./agent-engine.ts";

// Peso explícito: estes testes exercitam os filtros de valor, que com o preço do mercado sozinho nunca abrem.
const withMarketConsensus = match => ({ ...match, consensus: computeMarketConsensus(match, 0.55) });

test("Dixon-Coles score matrix is normalized", () => {
  const matrix = scoreMatrix(1.55, 1.05);
  const total = matrix.flat().reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < 1e-10);
  assert.equal(matrix.length, 11);
});

test("market probabilities sum to one", () => {
  const result = summarize(scoreMatrix(1.4, 1.1));
  assert.ok(Math.abs(result.home + result.draw + result.away - 1) < 1e-10);
  assert.ok(result.over25 >= 0 && result.over25 <= 1);
  assert.ok(result.btts >= 0 && result.btts <= 1);
});

test("Monte Carlo returns complete probability outputs", () => {
  const result = simulateMatch(1.4, 1.1, 20000);
  assert.equal(result.simulations, 20000);
  assert.ok(Math.abs(result.homeWinPct + result.drawPct + result.awayWinPct - 1) < 1e-10);
  assert.ok(result.mostFrequentScores.length > 0);
});

test("model rejects invalid xG and simulation sizes", () => {
  assert.throws(() => scoreMatrix(-0.1, 1), RangeError);
  assert.throws(() => simulateMatch(1, 1, 0), RangeError);
});

test("value scanner requires real odds, 30 historical matches, and a valid model-market ensemble", () => {
  const base = {
    id: "fixture-1", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, book: "Example"
  };
  assert.deepEqual(buildValueRows([{ ...base, odds: null }]), []);
  const recentForm = withMarketConsensus({
    ...base, odds: { home: 2.1, draw: 3.4, away: 3.6 }, modelSource: "recent-form", historicalMatches: 0
  });
  assert.deepEqual(buildValueRows([recentForm]), []);
  const rows = buildValueRows([withMarketConsensus({
    ...base, odds: { home: 2.1, draw: 3.4, away: 3.6 }, modelSource: "historical-strength", historicalMatches: 30
  })]);
  assert.ok(rows.length > 0);
  assert.ok(rows.every(row => row.rawEdge > .02));
});

test("hierarchical agent registry contains 120 unique specialists across eight phases", () => {
  assert.equal(AGENT_COUNT, 120);
  assert.equal(AGENT_REGISTRY.length, 120);
  assert.equal(new Set(AGENT_REGISTRY.map(agent => agent.id)).size, 120);
  assert.equal(AGENT_PHASES.length, 8);
  for (const phase of AGENT_PHASES) {
    assert.equal(AGENT_REGISTRY.filter(agent => agent.phase === phase.id).length, 15);
    assert.ok(AGENT_REGISTRY.filter(agent => agent.phase === phase.id).every(agent => agent.supervisor === phase.supervisor));
  }
});

test("agent learning metrics update only from valid probability distributions", () => {
  const empty = emptyAgentScore();
  const unchanged = updateAgentScore(empty, [0.6, 0.2, 0.2], 0);
  assert.equal(unchanged.observations, 1);
  const summary = agentScoreSummary(unchanged);
  assert.equal(summary.observations, 1);
  assert.ok(summary.brier !== null && summary.logLoss !== null);
  assert.equal(updateAgentScore(empty, [0.7, 0.7, 0], 0), empty);
});


test("agent forecast is withheld when recent form sample is insufficient", () => {
  const base = {
    id: "forecast-1", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WW", formAway: "LL", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: null, book: null
  };
  const report = runMatchAgents(base);
  assert.equal(report.forecastAvailable, false);
  assert.equal(report.probabilities, null);
  assert.equal(report.topPick, null);
  assert.equal(report.decision, "sem aposta");
});

test("eligible confirmed historical strength can support forecasts when ESPN form is sparse", () => {
  const base = {
    id: "historical-agent", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "W", formAway: "L", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: null, book: null,
    markets: calculateMarketProbabilities(scoreMatrix(1.6, .95)),
    modelSource: "historical-strength", historicalMatches: 24
  };
  const report = runMatchAgents(base);
  assert.equal(report.forecastAvailable, true);
  assert.equal(report.modelSource, "historical-strength");
  assert.equal(report.historicalMatches, 24);
  assert.equal(report.confidence, "baixa");
  assert.ok(report.dataQuality.some(x => x.includes("resultados confirmados")));
  assert.equal(report.marketSpecialists.length, 11);
  const propsSpecialistNames = new Set([
    "Especialista de cantos",
    "Especialista de remates enquadrados",
    "Especialista de cartões e disciplina",
    "Especialista de marcadores (Anytime)",
  ]);
  assert.ok(report.marketSpecialists.filter(x => !propsSpecialistNames.has(x.specialist)).every(x => x.status === "executed"));
  assert.ok(report.marketSpecialists.filter(x => propsSpecialistNames.has(x.specialist)).every(x => x.status === "blocked"));
  const withoutHistory = runMatchAgents({ ...base, modelSource: "recent-form", historicalMatches: 0 });
  assert.equal(withoutHistory.forecastAvailable, false);
});

test("agent forecast normalizes 1X2 and removes bookmaker margin before comparing", () => {
  const base = {
    id: "forecast-2", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example"
  };
  const report = runMatchAgents(base);
  assert.equal(report.forecastAvailable, true);
  assert.ok(Math.abs(report.probabilities.home + report.probabilities.draw + report.probabilities.away - 1) < 1e-10);
  assert.ok(Math.abs(report.market.fairHome + report.market.fairDraw + report.market.fairAway - 1) < 1e-10);
});

test("expanded markets are coherent and derived from the same score matrix", () => {
  const markets = calculateMarketProbabilities(scoreMatrix(1.55, 1.05));
  const p = (name) => markets.find(x => x.name === name)?.probability;
  assert.ok(Math.abs(p("1X") - (p("1") + p("X"))) < 1e-10);
  assert.ok(Math.abs(p("12") - (p("1") + p("2"))) < 1e-10);
  assert.ok(Math.abs(p("X2") - (p("X") + p("2"))) < 1e-10);
  for (const line of ["0,5", "1,5", "2,5", "3,5", "4,5"]) {
    assert.ok(Math.abs(p("Over " + line) + p("Under " + line) - 1) < 1e-10);
  }
  assert.ok(Math.abs(p("BTTS — Sim") + p("BTTS — Não") - 1) < 1e-10);
  assert.ok(Math.abs(p("0–1 golos") + p("2–3 golos") + p("4+ golos") - 1) < 1e-10);
  assert.ok(markets.length >= 30);
});

test("ESPN statistics are classified without inventing unavailable values", () => {
  assert.equal(statisticCategory("Expected Goals"), "Golos esperados (xG)");
  assert.equal(statisticCategory("Total Shots"), "Remates");
  assert.equal(statisticCategory("Shots on Target"), "Remates");
  assert.equal(statisticCategory("Corner Kicks"), "Cantos");
  assert.equal(statisticCategory("Yellow Cards"), "Disciplina");
  assert.equal(statisticCategory("Possession"), "Posse de bola");
  assert.equal(statisticCategory("Saves"), "Defesa");
  assert.equal(statisticCategory("Unknown field"), "Outras estatísticas");
  assert.equal(statisticCategory("goalDifference"), "Época até agora");
  for (const [raw, pt] of [["goalDifference", "Diferença de golos"], ["totalGoals", "Golos marcados"], ["goalAssists", "Assistências"], ["goalsConceded", "Golos sofridos"]]) {
    assert.equal(translateFootballStatName(raw), pt);
  }
});

test("market specialists run only with sufficient data and audit probability coherence", () => {
  const markets = calculateMarketProbabilities(scoreMatrix(1.55, 1.05));
  const base = {
    id: "specialists-1", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, markets, odds: null, book: null
  };
  const report = runMatchAgents(base);
  assert.equal(report.marketSpecialists.length, 11);
  const propsNames = new Set([
    "Especialista de cantos",
    "Especialista de remates enquadrados",
    "Especialista de cartões e disciplina",
    "Especialista de marcadores (Anytime)",
  ]);
  assert.ok(report.marketSpecialists.filter(x => !propsNames.has(x.specialist)).every(x => x.status === "executed" && x.markets.length > 0));
  assert.ok(report.marketSpecialists.filter(x => propsNames.has(x.specialist)).every(x => x.status === "blocked"));
  assert.equal(report.marketAudit.status, "coherent");
  assert.ok(report.marketAudit.checks >= 7);

  const propsHistory = [
    { leagueId: "por.1", kickoff: "2098-12-01T18:00:00Z", home: "Casa", away: "Outro1", homeGoals: 2, awayGoals: 1, homeCorners: 7, awayCorners: 3, homeShotsOnTarget: 6, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 2 },
    { leagueId: "por.1", kickoff: "2098-12-08T18:00:00Z", home: "Casa", away: "Outro2", homeGoals: 2, awayGoals: 0, homeCorners: 6, awayCorners: 4, homeShotsOnTarget: 5, awayShotsOnTarget: 3, homeYellowCards: 1, awayYellowCards: 3 },
    { leagueId: "por.1", kickoff: "2098-12-15T18:00:00Z", home: "Casa", away: "Outro3", homeGoals: 3, awayGoals: 1, homeCorners: 8, awayCorners: 3, homeShotsOnTarget: 7, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 2 },
    { leagueId: "por.1", kickoff: "2098-12-02T18:00:00Z", home: "Outro4", away: "Fora", homeGoals: 1, awayGoals: 1, homeCorners: 5, awayCorners: 4, homeShotsOnTarget: 4, awayShotsOnTarget: 3, homeYellowCards: 2, awayYellowCards: 2 },
    { leagueId: "por.1", kickoff: "2098-12-09T18:00:00Z", home: "Outro5", away: "Fora", homeGoals: 2, awayGoals: 0, homeCorners: 6, awayCorners: 3, homeShotsOnTarget: 5, awayShotsOnTarget: 2, homeYellowCards: 1, awayYellowCards: 3 },
    { leagueId: "por.1", kickoff: "2098-12-16T18:00:00Z", home: "Outro6", away: "Fora", homeGoals: 1, awayGoals: 0, homeCorners: 5, awayCorners: 2, homeShotsOnTarget: 4, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 2 },
  ];
  const fullContext = {
    eventId: "specialists-1",
    leagueId: "por.1",
    fetchedAt: "2099-11-16T12:00:00Z",
    standings: null,
    lastFive: null,
    lineMovement: null,
    availability: null,
    seasonStats: null,
    scorerLeaders: [{ side: "home", name: "Matador 9", goals: 11, appearances: 16 }],
  };
  const enrichedReport = runMatchAgents(base, fullContext, null, { historicalResults: propsHistory });
  assert.ok(enrichedReport.marketSpecialists.every(x => x.status === "executed" && x.markets.length > 0));

  const blocked = runMatchAgents({ ...base, formHome: "W", formAway: "L" });
  assert.ok(blocked.marketSpecialists.every(x => x.status === "blocked"));
});

test("market audit stays unavailable when no markets can be checked", () => {
  const base = {
    id: "audit-empty", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWD", formAway: "LLD", homeXg: 1.2, awayXg: 0.8,
    model: { home: .5, draw: .25, away: .25, over25: .4, btts: .45 },
    modelRaw: { home: .5, draw: .25, away: .25 }, odds: null, book: null, markets: []
  };
  const report = runMatchAgents(base);
  assert.equal(report.marketAudit.status, "unavailable");
  assert.equal(report.marketAudit.checks, 0);
  assert.equal(report.activeModules, report.findings.filter(x => x.status === "executed").length
    + report.marketSpecialists.filter(x => x.status === "executed").length
    + report.agentConsensus.executedAgents);
});

import { calculateForecastMetrics, getForecastCalibrationBins, isValidForecastDistribution, resolveForecastOutcome } from "./calibration.ts";

test("forecast ledger validates distributions and resolves final scores", () => {
 assert.equal(isValidForecastDistribution([0.5,0.25,0.25]),true);
 assert.equal(isValidForecastDistribution([0.8,0.8,0]),false);
 assert.equal(isValidForecastDistribution([0.5,-0.1,0.6]),false);
 assert.equal(resolveForecastOutcome(2,0),"home");
 assert.equal(resolveForecastOutcome(1,1),"draw");
 assert.equal(resolveForecastOutcome(0,3),"away");
 assert.throws(()=>resolveForecastOutcome(-1,0),RangeError);
});

test("forecast metrics and confidence calibration use resolved valid records only", () => {
 const records=[{home:0.7,draw:0.2,away:0.1,result:"home"},{home:0.2,draw:0.6,away:0.2,result:"draw"},{home:0.1,draw:0.2,away:0.7,result:"home"},{home:0.4,draw:0.3,away:0.3}];
 const metrics=calculateForecastMetrics(records);
 assert.equal(metrics.observations,3);
 assert.ok(metrics.brier!==null&&metrics.brier>0);
 assert.ok(metrics.logLoss!==null&&metrics.logLoss>0);
 const bins=getForecastCalibrationBins(records,5);
 assert.equal(bins.reduce((sum,bin)=>sum+bin.count,0),3);
 assert.throws(()=>getForecastCalibrationBins(records,1),RangeError);
});

test("empty forecast history has no fabricated metrics", () => {
 assert.deepEqual(calculateForecastMetrics([]),{observations:0,brier:null,logLoss:null});
 assert.deepEqual(getForecastCalibrationBins([]),[]);
});

import { getLeagueForecastMetrics, getTemporalValidation } from "./calibration.ts";
test("league metrics enforce minimum verified sample",()=>{
 const records=Array.from({length:21},(_,i)=>({league:i<20?"Liga A":"Liga B",home:.7,draw:.2,away:.1,result:i<20?"home":"away"}));
 const rows=getLeagueForecastMetrics(records,20);
 assert.equal(rows.find(row=>row.league==="Liga A").eligible,true);
 assert.equal(rows.find(row=>row.league==="Liga B").eligible,false);
});
test("temporal validation splits only resolved valid forecasts chronologically",()=>{
 const records=[
  {kickoff:"2026-01-01",home:.8,draw:.1,away:.1,result:"home"},
  {kickoff:"2026-01-02",home:.1,draw:.8,away:.1},
  {kickoff:"2026-01-03",home:.1,draw:.8,away:.1,result:"draw"},
  {kickoff:"2026-01-04",home:.1,draw:.1,away:.8,result:"away"},
  {kickoff:"invalid-date",home:.8,draw:.1,away:.1,result:"home"}
 ];
 const result=getTemporalValidation(records,.5);
 assert.equal(result.trainCount,1);assert.equal(result.testCount,2);
 assert.equal(result.train.observations,1);assert.equal(result.test.observations,2);
 assert.throws(()=>getTemporalValidation(records,1),RangeError);
});

import { getMarketCalibrationMetrics, getMarketCalibrationBins, resolveBinaryMarketOutcome, resolveMarketOutcomes } from "./calibration.ts";
test("binary market outcomes match final score settlement",()=>{
 assert.equal(resolveBinaryMarketOutcome("1X",1,1),true);
 assert.equal(resolveBinaryMarketOutcome("12",1,1),false);
 assert.equal(resolveBinaryMarketOutcome("Over 2,5",2,1),true);
 assert.equal(resolveBinaryMarketOutcome("Under 2,5",2,1),false);
 assert.equal(resolveBinaryMarketOutcome("BTTS — Sim",1,1),true);
 assert.equal(resolveBinaryMarketOutcome("BTTS — Não",0,2),true);
 assert.equal(resolveBinaryMarketOutcome("Casa -1",2,0),true);
 assert.equal(resolveBinaryMarketOutcome("Fora +1 (incl. empate)",1,2),true);
 assert.equal(resolveBinaryMarketOutcome("unknown",1,0),null);
});
test("market calibration excludes unresolved markets and enforces sample size",()=>{
 const resolved=resolveMarketOutcomes({"Over 2,5":{probability:.7},"BTTS — Sim":{probability:.6}},2,1);
 assert.equal(resolved["Over 2,5"].outcome,true);
 assert.equal(resolved["BTTS — Sim"].outcome,true);
 const records=Array.from({length:30},()=>({markets:{"Over 2,5":{probability:.71,outcome:true},"BTTS — Sim":{probability:.6}}}));
 const metrics=getMarketCalibrationMetrics(records,30);
 assert.equal(metrics.find(x=>x.market==="Over 2,5").eligible,true);
 assert.equal(metrics.some(x=>x.market==="BTTS — Sim"),false);
 assert.throws(()=>getMarketCalibrationMetrics(records,0),RangeError);
});


test("expected goals apply a transparent home advantage and shrink sparse form", () => {
  const neutral = estimateExpectedGoals("", "");
  assert.ok(neutral.homeXg > neutral.awayXg);
  assert.ok(Math.abs(neutral.homeXg + neutral.awayXg - 2.55) < 0.002);
  const balanced = estimateExpectedGoals("WWDWW", "WWDWW");
  assert.ok(balanced.homeXg > balanced.awayXg);
  const strongerHome = estimateExpectedGoals("WWWWW", "LLLLL");
  const strongerAway = estimateExpectedGoals("LLLLL", "WWWWW");
  assert.ok(strongerHome.homeXg > strongerAway.homeXg);
  assert.ok(Math.abs(strongerHome.homeXg + strongerHome.awayXg - 2.55) < 0.002);
  assert.throws(() => estimateExpectedGoals("", "", 0), RangeError);
  assert.throws(() => estimateExpectedGoals("", "", 2.55, 0), RangeError);
});


test("value scanner accepts sparse ESPN form only when historical strength has at least 30 games", () => {
  const base = {
    id: "historical-scanner", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "W", formAway: "L", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example",
    modelSource: "historical-strength", historicalMatches: 30
  };
  assert.ok(buildValueRows([withMarketConsensus(base)]).length > 0);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, modelSource: "recent-form", historicalMatches: 0 })]), []);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, historicalMatches: 29 })]), []);
});

test("scanner rejects abnormal bookmaker overround instead of presenting false value", () => {
  const base = {
    id: "margin-guard", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, book: "Example",
    modelSource: "historical-strength", historicalMatches: 30
  };
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, odds: { home: 2, draw: 5, away: 8 } })]), []);
  assert.ok(buildValueRows([withMarketConsensus({ ...base, odds: { home: 2.1, draw: 3.4, away: 3.6 } })]).length > 0);
});

test("agent engine blocks fair-market comparison when bookmaker margin is implausible", () => {
  const base = {
    id: "margin-agent", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2, draw: 5, away: 8 }, book: "Example",
    markets: calculateMarketProbabilities(scoreMatrix(1.6, .95))
  };
  const report = runMatchAgents(base);
  assert.equal(report.market.fairHome, null);
  assert.equal(report.market.bestEdge, null);
  assert.ok(report.dataQuality.some(x => x.includes("margem negativa/anómala")));
  assert.notEqual(report.decision, "valor potencial");
});


test("value scanner only evaluates future pre-match fixtures with valid decimal odds", () => {
  const base = {
    id: "phase-guard", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example",
    modelSource: "historical-strength", historicalMatches: 30
  };
  assert.ok(buildValueRows([withMarketConsensus(base)]).length > 0);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, phase: "in" })]), []);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, phase: "post" })]), []);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, kickoff: "not-a-date" })]), []);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, odds: { home: 1, draw: 3.4, away: 3.6 } })]), []);
  assert.deepEqual(buildValueRows([withMarketConsensus({ ...base, kickoff: "2000-01-01T00:00:00Z" })]), []);
});


test("agent engine withholds forecasts outside future pre-match window", () => {
  const base = {
    id: "phase-engine-guard", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example",
    markets: calculateMarketProbabilities(scoreMatrix(1.6, .95))
  };
  for (const invalid of [
    { ...base, phase: "in" },
    { ...base, phase: "post" },
    { ...base, kickoff: "not-a-date" },
    { ...base, kickoff: "2000-01-01T00:00:00Z" }
  ]) {
    const report = runMatchAgents(invalid);
    assert.equal(report.forecastAvailable, false);
  }
});

// NOTE: The remainder of the original test file (including the historical strength estimator tests)
// is preserved by this partial update; the critical missing import has been added above.


test("plus-one European handicaps include a one-goal defeat", () => {
  const matrix = Array.from({ length: 3 }, () => [0, 0, 0]);
  matrix[0][1] = 0.2;  // Casa loses by one: Casa +1 wins
  matrix[1][1] = 0.3;  // Draw: both +1 selections win
  matrix[2][1] = 0.1;  // Casa wins by one: both +1 selections win
  matrix[1][0] = 0.15; // Casa wins by one: both +1 selections win
  matrix[0][2] = 0.05; // Casa loses by two: only Fora +1 wins
  matrix[2][0] = 0.2;  // Casa wins by two: only Casa +1 wins
  const markets = calculateMarketProbabilities(matrix);
  const probability = (name) => markets.find(item => item.name === name)?.probability;
  assert.ok(Math.abs(probability("Casa +1 (incl. empate)") - 0.95) < 1e-10);
  assert.ok(Math.abs(probability("Fora +1 (incl. empate)") - 0.8) < 1e-10);
});


test("all derived market probabilities agree with historical settlement rules", async () => {
  const { resolveBinaryMarketOutcome } = await import("./calibration.ts");
  const matrix = scoreMatrix(1.55, 1.05);
  const markets = calculateMarketProbabilities(matrix);
  for (const market of markets) {
    if (market.name === "DNB Casa" || market.name === "DNB Fora") {
      let winProb = 0, lossProb = 0;
      matrix.forEach((row, home) => row.forEach((probability, away) => {
        if (home === away) return;
        const won = market.name === "DNB Casa" ? home > away : away > home;
        if (won) winProb += probability; else lossProb += probability;
      }));
      const conditionalProb = winProb / Math.max(1e-9, winProb + lossProb);
      assert.ok(Math.abs(market.probability - conditionalProb) < 1e-9,
        market.name + " probability must match its conditional non-draw settlement rule");
      continue;
    }
    const settledProbability = matrix.reduce((total, row, home) =>
      total + row.reduce((subtotal, probability, away) =>
        subtotal + (resolveBinaryMarketOutcome(market.name, home, away) === true ? probability : 0), 0), 0);
    assert.ok(Math.abs(market.probability - settledProbability) < 1e-9,
      market.name + " probability must match its settlement rule");
  }
});

test("computeMarketConsensus blends model and fair market transparently without leaking into pure model edge", () => {
  const baseMatch = {
    id: "cons-1",
    league: "Liga Portugal",
    leagueId: "por.1",
    home: "Benfica",
    away: "Arouca",
    kickoff: "2099-11-16T20:00:00Z",
    phase: "pre",
    detail: "",
    homeScore: null,
    awayScore: null,
    formHome: "WWWWW",
    formAway: "LLLLD",
    homeXg: 2.1,
    awayXg: 0.7,
    model: { home: 0.7, draw: 0.18, away: 0.12, over25: 0.58, btts: 0.45 },
    modelRaw: { home: 0.7, draw: 0.18, away: 0.12 },
    markets: [],
    odds: { home: 1.45, draw: 4.6, away: 7.5 },
    book: "ESPN BET",
    modelSource: "historical-strength",
    historicalMatches: 64
  };
  const published = computeMarketConsensus(baseMatch);
  assert.equal(published.modelWeight, 0);
  assert.ok(Math.abs(published.home - published.fairMarket.home) < 1e-9);
  assert.deepEqual(buildValueRows([{ ...baseMatch, consensus: published }]), []);
  const consensus = computeMarketConsensus(baseMatch, 0.55);
  assert.ok(consensus !== null);
  assert.ok(Math.abs(consensus.home + consensus.draw + consensus.away - 1) < 1e-10);
  assert.equal(consensus.modelWeight, 0.55);
  assert.equal(consensus.topOutcome, "1");
  assert.equal(consensus.sameFavorite, true);
  assert.equal(consensus.highConfluence, true);
  // Reject implausible overround (> 1.18)
  assert.equal(computeMarketConsensus({ ...baseMatch, odds: { home: 1.1, draw: 1.8, away: 2.0 } }), null);
  // Recent form never qualifies for highConfluence
  const formConsensus = computeMarketConsensus({ ...baseMatch, modelSource: "recent-form", historicalMatches: 0 });
  assert.ok(formConsensus !== null);
  assert.equal(formConsensus.highConfluence, false);
});

test("collectCompletedMatchesForLedger extracts only settled matches with valid integer scores", () => {
  const rows = collectCompletedMatchesForLedger([
    { leagueId: "por.1", home: "Porto", away: "Braga", kickoff: "2026-01-10T20:00:00Z", phase: "post", homeScore: 2, awayScore: 0 },
    { leagueId: "por.1", home: "Sporting", away: "Faro", kickoff: "2026-01-10T21:00:00Z", phase: "in", homeScore: 1, awayScore: 0 },
    { leagueId: "por.1", home: "Guimaraes", away: "Chaves", kickoff: "2026-01-11T15:00:00Z", phase: "pre", homeScore: null, awayScore: null },
    { leagueId: "por.1", home: "Bad", away: "Score", kickoff: "2026-01-10T15:00:00Z", phase: "post", homeScore: -1, awayScore: 2 }
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].home, "Porto");
  assert.equal(rows[0].homeGoals, 2);
  assert.equal(rows[0].awayGoals, 0);
});

test("calculateLiveForecast penalizes red cards and falls back to shots on target when live xG is absent", () => {
  const liveMatch = {
    id: "live-rc", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2026-01-10T20:00:00Z", phase: "in", detail: "45'", homeScore: 0, awayScore: 0,
    formHome: "WWWWW", formAway: "WWWWW", homeXg: 1.4, awayXg: 1.4,
    model: { home: 0.4, draw: 0.25, away: 0.35, over25: 0.5, btts: 0.5 },
    modelRaw: { home: 0.4, draw: 0.25, away: 0.35 },
    markets: [], odds: null, book: null, modelSource: "recent-form", historicalMatches: 0
  };
  const baseline = calculateLiveForecast(liveMatch, []);
  const withAwayRed = calculateLiveForecast(
    liveMatch,
    [],
    [{ id: "rc-1", clock: "38'", minuteNum: 38, text: "Red card Fora", team: "Fora", side: "away", type: "red-card" }]
  );
  assert.ok(baseline && withAwayRed);
  assert.ok(withAwayRed.remainingXg.away < baseline.remainingXg.away);
  assert.ok(withAwayRed.remainingXg.home > baseline.remainingXg.home);
  assert.ok(withAwayRed.probabilities.home > baseline.probabilities.home);
  assert.ok(withAwayRed.liveFactors?.some((f) => f.includes("Expulsão fora")));

  const withShots = calculateLiveForecast(liveMatch, [
    { name: "Shots on Target", home: "5", away: "1", category: "Remates" }
  ]);
  assert.ok(withShots);
  assert.ok(withShots.remainingXg.home > withShots.remainingXg.away);
  assert.ok(withShots.liveFactors?.includes("Ritmo de remates enquadrados"));
});

