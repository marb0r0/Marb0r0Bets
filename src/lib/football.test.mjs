import test from "node:test";
import assert from "node:assert/strict";
import { scoreMatrix, summarize, simulateMatch, buildValueRows, calculateMarketProbabilities, statisticCategory, estimateExpectedGoals, readOdds, applyHistoricalStrengthToMatch } from "./football.ts";
import { AGENT_PHASES, AGENT_REGISTRY, AGENT_COUNT, updateAgentScore, emptyAgentScore, agentScoreSummary } from "./agents.ts";
import { runMatchAgents } from "./agent-engine.ts";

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

test("scanner requires real odds and uses independent model probabilities", () => {
  const base = {
    id: "fixture-1", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, book: "Example"
  };
  assert.deepEqual(buildValueRows([{ ...base, odds: null }]), []);
  const rows = buildValueRows([{ ...base, odds: { home: 2.1, draw: 3.4, away: 3.6 } }]);
  assert.ok(rows.length > 0);
  assert.ok(rows.every(row => row.rawEdge > .015));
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
  assert.ok(report.marketSpecialists.every(x => x.status === "executed"));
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
  assert.equal(report.marketSpecialists.length, 6);
  assert.ok(report.marketSpecialists.every(x => x.status === "executed" && x.markets.length > 0));
  assert.equal(report.marketAudit.status, "coherent");
  assert.ok(report.marketAudit.checks >= 7);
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
    + report.marketSpecialists.filter(x => x.status === "executed").length);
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


test("value scanner accepts historical-strength forecasts when ESPN form is sparse", () => {
  const base = {
    id: "historical-scanner", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "W", formAway: "L", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example",
    modelSource: "historical-strength", historicalMatches: 24
  };
  assert.ok(buildValueRows([base]).length > 0);
  assert.deepEqual(buildValueRows([{ ...base, modelSource: "recent-form", historicalMatches: 0 }]), []);
  assert.deepEqual(buildValueRows([{ ...base, historicalMatches: 7 }]), []);
});

test("scanner rejects abnormal bookmaker overround instead of presenting false value", () => {
  const base = {
    id: "margin-guard", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-15T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, book: "Example"
  };
  assert.deepEqual(buildValueRows([{ ...base, odds: { home: 2, draw: 5, away: 8 } }]), []);
  assert.ok(buildValueRows([{ ...base, odds: { home: 2.1, draw: 3.4, away: 3.6 } }]).length > 0);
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
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example"
  };
  assert.ok(buildValueRows([base]).length > 0);
  assert.deepEqual(buildValueRows([{ ...base, phase: "in" }]), []);
  assert.deepEqual(buildValueRows([{ ...base, phase: "post" }]), []);
  assert.deepEqual(buildValueRows([{ ...base, kickoff: "not-a-date" }]), []);
  assert.deepEqual(buildValueRows([{ ...base, odds: { home: 1, draw: 3.4, away: 3.6 } }]), []);
  assert.deepEqual(buildValueRows([{ ...base, kickoff: "2000-01-01T00:00:00Z" }]), []);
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
    assert.equal(report.probabilities, null);
    assert.equal(report.topPick, null);
    assert.equal(report.decision, "sem aposta");
    assert.ok(report.dataQuality.some(x => x.includes("pré-jogo futuro")));
  }
});


test("odds reader requires complete closing prices and never falls back to opening prices", () => {
  const complete = {
    moneyline: {
      home: { open: { odds: "+110" }, close: { odds: "+120" } },
      draw: { open: { odds: "+210" }, close: { odds: "+230" } },
      away: { open: { odds: "+250" }, close: { odds: "+260" } }
    }
  };
  const odds = readOdds(complete);
  assert.ok(odds);
  assert.equal(odds.home, 2.2);
  assert.equal(odds.draw, 3.3);
  assert.ok(Math.abs(odds.away - 3.6) < 1e-10);
  assert.equal(readOdds({ moneyline: {
    home: { open: { odds: "+120" } },
    draw: { open: { odds: "+230" } },
    away: { open: { odds: "+260" } }
  }}), null);
  assert.equal(readOdds({ moneyline: {
    home: { close: { odds: "+120" } },
    draw: { close: { odds: "+230" } },
    away: { open: { odds: "+260" } }
  }}), null);
});


test("temporal validation excludes unresolved and invalid-date forecasts before chronological split", () => {
 const records=[
  {kickoff:"2026-02-01",home:.7,draw:.2,away:.1,result:"home"},
  {kickoff:"2026-02-02",home:.7,draw:.2,away:.1},
  {kickoff:"bad-date",home:.7,draw:.2,away:.1,result:"home"},
  {kickoff:"2026-02-03",home:.1,draw:.2,away:.7,result:"away"},
  {kickoff:"2026-02-04",home:.1,draw:.2,away:.7,result:"away"}
 ];
 const result=getTemporalValidation(records,.5);
 assert.equal(result.trainCount,1);
 assert.equal(result.testCount,2);
 assert.equal(result.train.observations,1);
 assert.equal(result.test.observations,2);
});


test("agent engine rejects invalid 1X2 probability distributions instead of normalizing them", () => {
  const base = {
    id: "distribution-guard", league: "Liga Portugal", leagueId: "por.1", home: "Casa", away: "Fora",
    kickoff: "2099-11-16T18:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
    formHome: "WWDWW", formAway: "LLDLD", homeXg: 1.6, awayXg: 0.95,
    model: { home: .6, draw: .2, away: .2, over25: .5, btts: .5 },
    modelRaw: { home: .6, draw: .2, away: .2 }, odds: { home: 2.1, draw: 3.4, away: 3.6 }, book: "Example",
    markets: calculateMarketProbabilities(scoreMatrix(1.6, .95))
  };
  for (const invalidDistribution of [
    { home: 1.2, draw: .1, away: .1 },
    { home: .8, draw: .8, away: .1 },
    { home: .2, draw: .2, away: .2 },
    { home: -.1, draw: .6, away: .5 }
  ]) {
    const report = runMatchAgents({ ...base, modelRaw: invalidDistribution });
    assert.equal(report.forecastAvailable, false);
    assert.equal(report.probabilities, null);
    assert.equal(report.topPick, null);
    assert.equal(report.decision, "sem aposta");
    assert.ok(report.dataQuality.some(x => x.includes("Distribuição do modelo inválida")));
  }
  const valid = runMatchAgents(base);
  assert.equal(valid.forecastAvailable, true);
  assert.ok(Math.abs(valid.probabilities.home + valid.probabilities.draw + valid.probabilities.away - 1) < 1e-10);
});


test("market reliability bins are calculated independently and ignore unsettled or invalid records",()=>{
 const records=[
  {markets:{"Over 2,5":{probability:.75,outcome:true},"BTTS — Sim":{probability:.21,outcome:false}}},
  {markets:{"Over 2,5":{probability:.7,outcome:true},"BTTS — Sim":{probability:.23,outcome:true}}},
  {markets:{"Over 2,5":{probability:.75},"BTTS — Sim":{probability:1.2,outcome:true}}},
  {markets:{"Over 2,5":{probability:-.1,outcome:false}}}
 ];
 const bins=getMarketCalibrationBins(records,5);
 const over=bins.find(x=>x.market==="Over 2,5");
 const btts=bins.find(x=>x.market==="BTTS — Sim");
 assert.equal(over.count,2);
 assert.equal(over.observedRate,1);
 assert.ok(Math.abs(over.meanConfidence-.725)<1e-10);
 assert.ok(Math.abs(over.brier-.07625)<1e-10);
 assert.equal(btts.count,2);
 assert.equal(btts.observedRate,.5);
 assert.throws(()=>getMarketCalibrationBins(records,1),RangeError);
});


test("historical strength uses the opponent-adjusted, time-weighted estimator", () => {
  const history = [
    { leagueId:"L", kickoff:"2026-01-01", home:"Casa A", away:"Rival 1", homeGoals:3, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-02", home:"Rival 2", away:"Fora B", homeGoals:1, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-03", home:"Casa A", away:"Rival 3", homeGoals:2, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-04", home:"Rival 4", away:"Fora B", homeGoals:0, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-05", home:"Casa A", away:"Rival 5", homeGoals:2, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-06", home:"Rival 6", away:"Fora B", homeGoals:2, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-07", home:"Rival 7", away:"Rival 8", homeGoals:1, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-08", home:"Rival 9", away:"Rival 10", homeGoals:0, awayGoals:1 }
  ];
  const estimate = estimateHistoricalTeamStrength(history, { leagueId:"L", kickoff:"2026-01-10", home:"Casa A", away:"Fora B" });
  assert.equal(estimate.eligible, true);
  assert.ok(estimate.homeXg > 0 && estimate.awayXg > 0);
  assert.ok(estimate.homeAttack > 0 && estimate.awayAttack > 0);
});

test("historical strength replaces match xG and markets only with sufficient prior same-league results", () => {
  const history = [
    { leagueId:"L", kickoff:"2026-01-01", home:"Casa A", away:"Rival 1", homeGoals:3, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-02", home:"Rival 2", away:"Fora B", homeGoals:1, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-03", home:"Casa A", away:"Rival 3", homeGoals:2, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-04", home:"Rival 4", away:"Fora B", homeGoals:0, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-05", home:"Casa A", away:"Rival 5", homeGoals:2, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-06", home:"Rival 6", away:"Fora B", homeGoals:2, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-07", home:"Rival 7", away:"Rival 8", homeGoals:1, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-08", home:"Rival 9", away:"Rival 10", homeGoals:0, awayGoals:1 }
  ];
  const match = {
    id:"fixture", league:"Liga", leagueId:"L", home:"Casa A", away:"Fora B", kickoff:"2026-01-10T18:00:00Z",
    phase:"pre", detail:"", homeScore:null, awayScore:null, formHome:"WWD", formAway:"LLD",
    homeXg:1.4, awayXg:1.1, model:{home:.5,draw:.25,away:.25,over25:.4,btts:.5},
    modelRaw:{home:.5,draw:.25,away:.25}, markets:calculateMarketProbabilities(scoreMatrix(1.4,1.1)), odds:null, book:null,
    modelSource:"recent-form", historicalMatches:0
  };
  const historical = applyHistoricalStrengthToMatch(match, history);
  assert.equal(historical.modelSource, "historical-strength");
  assert.equal(historical.historicalMatches, 8);
  assert.notEqual(historical.homeXg, match.homeXg);
  assert.equal(historical.markets.length, match.markets.length);
  assert.ok(Math.abs(historical.modelRaw.home + historical.modelRaw.draw + historical.modelRaw.away - 1) < 1e-10);
  const insufficient = applyHistoricalStrengthToMatch(match, history.slice(0, 5));
  assert.equal(insufficient.modelSource, "recent-form");
  assert.deepEqual(insufficient.modelRaw, match.modelRaw);
  const live = applyHistoricalStrengthToMatch({...match, phase:"in"}, history);
  assert.equal(live.modelSource, "recent-form");
});
