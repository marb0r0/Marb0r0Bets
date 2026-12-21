import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLearnedCalibration,
  buildAgentEvolutionSeries,
  buildDailyAgentReports,
  captureLiveAgentPrediction,
  exportDailyReportsCsv,
  getLatestPreMatchSnapshots,
  mergeImmutableAgentSnapshots,
  recomputeAgentLearningState,
  settleAgentAuditLedger,
  upsertPreMatchAgentPrediction,
  type DailyAgentPredictionRecord,
} from "./agent-learning.ts";
import { runLiveMatchAgents, runMatchAgents } from "./agent-engine.ts";
import { computeMarketConsensus, type MatchDetail, type MatchView } from "./football.ts";

const makePreMatch = (id: string, kickoff: string, overrides: Partial<MatchView> = {}): MatchView => ({
  id,
  league: "Primeira Liga",
  leagueId: "por.1",
  home: "Benfica",
  away: "Braga",
  kickoff,
  phase: "pre",
  detail: "",
  homeScore: null,
  awayScore: null,
  formHome: "WWWDW",
  formAway: "WDDWL",
  model: { home: 0.72, draw: 0.18, away: 0.1, over25: 0.58, btts: 0.48 },
  modelRaw: { home: 0.72, draw: 0.18, away: 0.1 },
  markets: [
    { name: "1", probability: 0.72, group: "Resultado" },
    { name: "X2", probability: 0.28, group: "Dupla hipótese" },
  ],
  homeXg: 1.9,
  awayXg: 0.85,
  odds: { home: 1.55, draw: 4.2, away: 6.2 },
  book: "Book",
  modelSource: "historical-strength",
  historicalMatches: 32,
  historicalHomeMatches: 16,
  historicalAwayMatches: 16,
  ...overrides,
});

test("captures pre-match & live predictions, settles outcomes, and classifies error root causes", () => {
  let ledger: DailyAgentPredictionRecord[] = [];
  const pre1 = makePreMatch("m1", "2026-11-22T18:00:00Z");
  const pre2 = makePreMatch("m2", "2026-11-22T20:00:00Z");

  const c1 = upsertPreMatchAgentPrediction(ledger, {
    match: pre1,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    rawProbability: 0.72,
    fairMarketProb: 0.55,
    odds: 1.55,
    action: "apostar",
    reliabilityScore: 76,
    votes: [
      { id: "a-good", agent: "Agente Forte", family: "Elo", vote: "1", confidence: 0.74, status: "executed" },
      { id: "a-bad", agent: "Agente Fraco", family: "Forma", vote: "2", confidence: 0.65, status: "executed" },
    ],
  });
  assert.equal(c1.changed, true);
  ledger = c1.records;

  // Deduplication check
  const dup = upsertPreMatchAgentPrediction(ledger, {
    match: pre1,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    odds: 1.55,
    action: "apostar",
    reliabilityScore: 76,
    votes: [],
  });
  assert.equal(dup.changed, false);

  const c2 = upsertPreMatchAgentPrediction(ledger, {
    match: pre2,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.68,
    rawProbability: 0.68,
    fairMarketProb: 0.54,
    odds: 1.7,
    action: "apostar",
    reliabilityScore: 72,
    votes: [
      { id: "a-good", agent: "Agente Forte", family: "Elo", vote: "2", confidence: 0.6, status: "executed" },
      { id: "a-bad", agent: "Agente Fraco", family: "Forma", vote: "1", confidence: 0.78, status: "executed" },
    ],
  });
  ledger = c2.records;

  const liveMatch: MatchView = {
    ...makePreMatch("m3", "2026-11-22T15:00:00Z"),
    phase: "in",
    detail: "62'",
    homeScore: 1,
    awayScore: 1,
  };
  const c3 = captureLiveAgentPrediction(ledger, {
    match: liveMatch,
    minute: 62,
    scoreAtForecast: { home: 1, away: 1 },
    market: "Over 2,5",
    selection: "Mais de 2,5 golos no jogo",
    category: "Total de golos",
    probability: 0.64,
    fairOdds: 1.56,
    reliabilityScore: 70,
    votes: [
      { id: "live-xg-pace", agent: "Ritmo Ofensivo Live", family: "Ritmo live", vote: "1", confidence: 0.68, status: "executed" },
    ],
    contextFlags: { paceLabel: "Aberto", paceRatio: 1.2 },
  });
  assert.equal(c3.changed, true);
  ledger = c3.records;

  const finished: MatchView[] = [
    { ...pre1, phase: "post", homeScore: 2, awayScore: 0 }, // m1 won ("1")
    { ...pre2, phase: "post", homeScore: 0, awayScore: 1 }, // m2 lost (actual "2"), red card!
    { ...liveMatch, phase: "post", homeScore: 1, awayScore: 1 }, // m3 lost Over 2,5
  ];
  const details: Record<string, MatchDetail> = {
    m2: {
      status: "available",
      statistics: [],
      timeline: [
        { id: "rc-1", clock: "38'", minuteNum: 38, type: "red-card", side: "home", team: "Casa", text: "Cartão vermelho" },
      ],
      lineups: { home: null, away: null },
      updatedAt: "2026-11-22T22:00:00Z",
    },
  };

  const settled = settleAgentAuditLedger(ledger, finished, details);
  assert.equal(settled.settledCount, 3);

  const r1 = settled.records.find((r) => r.id === "pre:m1")!;
  const r2 = settled.records.find((r) => r.id === "pre:m2")!;
  const r3 = settled.records.find((r) => r.id === "live:m3:45-70'")!;

  assert.equal(r1.status, "won");
  assert.equal(r2.status, "lost");
  assert.equal(r2.rootCause, "disciplina_cartao");
  assert.equal(r3.status, "lost");
  assert.equal(r3.rootCause, "ritmo_live");

  const daily = buildDailyAgentReports(settled.records);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].date, "2026-11-22");
  assert.equal(daily[0].won, 1);
  assert.equal(daily[0].lost, 2);
  assert.equal(daily[0].preWon, 1);
  assert.equal(daily[0].preLost, 1);
  assert.equal(daily[0].liveLost, 1);
  assert.ok(daily[0].simulatedProfitUnits !== null);
  const csv = exportDailyReportsCsv(daily);
  assert.ok(csv.includes("Acertado") && csv.includes("Errado"));
});

test("recomputes learned agent weights, penalizes erratic agents, and feeds back into pre-match & live engines", () => {
  const history: DailyAgentPredictionRecord[] = [];
  // 40 settled picks: enough sample for statuses (>=20) and for the quarantine rule (>=40).
  for (let i = 0; i < 40; i++) {
    history.push({
      id: `pre:h-${i}`,
      date: "2026-11-20",
      phase: "pre",
      matchId: `h-${i}`,
      match: `Equipa A vs Equipa B ${i}`,
      league: "Liga Teste",
      leagueId: "test.1",
      kickoff: "2026-11-20T18:00:00Z",
      capturedAt: "2026-11-20T12:00:00Z",
      market: "1",
      selection: "Vitória Casa",
      category: "Resultado 1X2",
      probability: 0.72,
      rawProbability: 0.72,
      odds: 1.5,
      action: "apostar",
      reliabilityScore: 75,
      votes: [
        { id: "evo-elo", agent: "Modelo Elo", family: "Modelo de golos", vote: "2", confidence: 0.75, status: "executed" },
        { id: "hist-strength", agent: "Força Histórica", family: "Modelo de golos", vote: "1", confidence: 0.85, status: "executed" },
      ],
      status: i < 8 ? "won" : "lost", // 8/40 hit rate at 72% prob => heavy overconfidence + hist-strength erred 80% while evo-elo hit 80%
      actualOutcome: i < 8 ? "1" : "2",
      finalScore: i < 8 ? { home: 2, away: 1 } : { home: 0, away: 2 },
      settledAt: "2026-11-20T20:00:00Z",
    });
  }

  for (let i = 0; i < 6; i++) {
    history.push({
      id: `live:l-${i}:45-70'`,
      date: "2026-11-21",
      phase: "live",
      matchId: `l-${i}`,
      match: `Live A vs Live B ${i}`,
      league: "Liga Teste",
      leagueId: "test.1",
      kickoff: "2026-11-21T15:00:00Z",
      capturedAt: "2026-11-21T16:05:00Z",
      minute: 60,
      minuteWindow: "45-70'",
      scoreAtForecast: { home: 1, away: 1 },
      market: "Over 2,5",
      selection: "Mais de 2,5 golos",
      category: "Total de golos",
      probability: 0.68,
      odds: 1.47,
      action: "live_estudo",
      reliabilityScore: 70,
      votes: [
        { id: "live-xg-pace", agent: "Ritmo Live", family: "Ritmo live", vote: "1", confidence: 0.7, status: "executed" },
      ],
      status: i === 0 ? "won" : "lost", // 1/6 hit rate on Total de golos
      actualOutcome: i === 0 ? "1" : "X",
      finalScore: i === 0 ? { home: 2, away: 1 } : { home: 1, away: 1 },
      settledAt: "2026-11-21T17:00:00Z",
    });
  }

  const state = recomputeAgentLearningState(history, []);
  const eloStat = state.agentStats["pre:evo-elo"];
  const histStat = state.agentStats["pre:hist-strength"];
  assert.ok(eloStat.learnedWeight > 1.05, `expected elo boosted, got ${eloStat.learnedWeight}`);
  assert.ok(histStat.learnedWeight < 0.85, `expected hist penalized, got ${histStat.learnedWeight}`);
  assert.equal(histStat.status, "penalizado");
  assert.equal(eloStat.status, "reforçado");

  const lmBias = state.leagueMarketBias["Liga Teste|1"];
  assert.equal(lmBias.status, "sobreconfiante");
  assert.ok(lmBias.probMultiplier < 1.0);

  const liveCatBias = state.liveCategoryBias["Total de golos"];
  assert.equal(liveCatBias.status, "penalizado");
  assert.ok(liveCatBias.scoreAdjustment <= -8);

  // Verify applyLearnedCalibration compresses overconfident home probability
  const cal = applyLearnedCalibration({ home: 0.72, draw: 0.18, away: 0.1 }, "Liga Teste", state);
  assert.ok(cal.probabilities.home < 0.72);
  assert.ok(cal.appliedNotes.length >= 1);

  // Verify runMatchAgents keeps rawModelProbabilities pure while applying calibration to probabilities
  const futureMatch = makePreMatch("f1", "2099-05-01T18:00:00Z", { league: "Liga Teste" });
  const enrichedFuture = { ...futureMatch, odds: null, consensus: null };
  const uncalibrated = runMatchAgents(enrichedFuture, null, null, { learningState: null });
  const calibrated = runMatchAgents(enrichedFuture, null, null, { learningState: state });
  assert.deepEqual(calibrated.rawModelProbabilities, uncalibrated.rawModelProbabilities);
  assert.ok(calibrated.probabilities!.home < uncalibrated.probabilities!.home);
  // With odds the published forecast is the market price: local learning must not move it
  const priced = { ...futureMatch, consensus: computeMarketConsensus(futureMatch) };
  const pricedReport = runMatchAgents(priced, null, null, { learningState: state });
  assert.ok(Math.abs(pricedReport.probabilities!.home - priced.consensus!.home) < 1e-9);

  // Verify penalized live category loses priority or score in runLiveMatchAgents
  const liveTest: MatchView = {
    ...makePreMatch("l-next", "2099-05-01T18:00:00Z", { league: "Liga Teste" }),
    phase: "in",
    detail: "62'",
    homeScore: 1,
    awayScore: 0,
  };
  const liveDetailFixture: MatchDetail = {
    status: "available",
    statistics: [
      { name: "Expected Goals", home: "1.55", away: "0.75", category: "Golos esperados (xG)" },
      { name: "Shots on Target", home: "5", away: "2", category: "Remates" },
      { name: "Total Shots", home: "11", away: "6", category: "Remates" },
      { name: "Corner Kicks", home: "6", away: "3", category: "Cantos" },
      { name: "Possession", home: "58%", away: "42%", category: "Posse de bola" },
    ],
    timeline: [],
    lineups: { home: null, away: null },
    updatedAt: "2099-05-01T19:05:00Z",
  };
  const liveBaseline = runLiveMatchAgents(liveTest, liveDetailFixture, null, undefined, {
    learningState: null,
  });
  const liveAdapted = runLiveMatchAgents(liveTest, liveDetailFixture, null, undefined, {
    learningState: state,
  });

  const baseTotalOpp = liveBaseline.liveStudy?.topOpportunities.find((o) => o.category === "Total de golos");
  const adaptedTotalOpp = liveAdapted.liveStudy?.topOpportunities.find((o) => o.category === "Total de golos");
  if (baseTotalOpp && adaptedTotalOpp) {
    assert.ok(adaptedTotalOpp.studyScore < baseTotalOpp.studyScore);
  } else {
    // Either downgraded out of topOpportunities or consensus shifted via learned weights
    assert.ok(liveAdapted.liveStudy !== null);
  }
});


test("does not fit 1X2 temperature from single-outcome audit probabilities", () => {
  const oneOutcomeAudit: DailyAgentPredictionRecord[] = Array.from({ length: 24 }, (_, i) => ({
    id: `pre:temperature-${i}`,
    date: "2026-11-20",
    phase: "pre",
    matchId: `temperature-${i}`,
    match: `Home ${i} vs Away ${i}`,
    league: "Liga Teste",
    leagueId: "test.1",
    kickoff: "2026-11-20T18:00:00Z",
    capturedAt: "2026-11-20T12:00:00Z",
    market: "1",
    selection: "Vitória casa",
    category: "Resultado 1X2",
    probability: 0.72,
    rawProbability: 0.72,
    action: "apostar",
    reliabilityScore: 70,
    votes: [],
    status: i % 3 === 0 ? "won" : "lost",
    actualOutcome: i % 3 === 0 ? "1" : "2",
    settledAt: "2026-11-20T20:00:00Z",
  }));

  const state = recomputeAgentLearningState(oneOutcomeAudit, []);
  assert.equal(state.settledCount, 24);
  assert.equal(state.temperatureActive, false);
  assert.equal(state.temperature, 1);
});


test("does not attribute agent skill from unrelated non-1X2 market settlements", () => {
  const records: DailyAgentPredictionRecord[] = Array.from({ length: 12 }, (_, i) => ({
    id: `live:non-1x2-${i}`,
    date: "2026-11-23",
    phase: "live",
    matchId: `non-1x2-${i}`,
    match: `Casa ${i} vs Fora ${i}`,
    league: "Liga Teste",
    leagueId: "test.1",
    kickoff: "2026-11-23T18:00:00Z",
    capturedAt: "2026-11-23T19:00:00Z",
    minute: 60,
    minuteWindow: "45-70'",
    scoreAtForecast: { home: 1, away: 1 },
    market: "Over 2,5",
    selection: "Mais de 2,5 golos",
    category: "Total de golos",
    probability: 0.7,
    action: "live_estudo",
    reliabilityScore: 70,
    votes: [{ id: "goal-agent", agent: "Agente de Golos", family: "Golos", vote: "1", confidence: 0.9, status: "executed" }],
    status: i < 6 ? "won" : "lost",
    actualOutcome: i < 6 ? "1" : "2",
    finalScore: i < 6 ? { home: 2, away: 1 } : { home: 1, away: 1 },
    settledAt: "2026-11-23T20:00:00Z",
  }));

  const state = recomputeAgentLearningState(records, []);
  assert.equal(state.settledCount, 12);
  assert.equal(state.agentStats["live:goal-agent"], undefined);
  assert.equal(state.agentWeightsLive["goal-agent"], undefined);
});


test("uses each specialist's own market sample for calibration instead of league-wide market bias", () => {
  const history: DailyAgentPredictionRecord[] = Array.from({ length: 20 }, (_, i) => ({
    id: `pre:specialist-calibration-${i}`,
    date: "2026-11-20",
    phase: "pre",
    matchId: `specialist-calibration-${i}`,
    match: `Casa ${i} vs Fora ${i}`,
    league: "Liga Teste",
    leagueId: "test.1",
    kickoff: "2026-11-20T18:00:00Z",
    capturedAt: "2026-11-20T12:00:00Z",
    market: "1",
    selection: "Vitória casa",
    category: "Resultado 1X2",
    probability: 0.8,
    action: "observar",
    reliabilityScore: 70,
    votes: [],
    status: i < 4 ? "won" : "lost",
    specialistForecasts: [{
      specialist: "Especialista 1X2 e dupla hipótese",
      group: "Resultado / Dupla hipótese",
      market: "1",
      probability: 0.8,
      outcome: i < 4,
    }],
  }));
  const state = recomputeAgentLearningState(history, []);
  const match = makePreMatch("specialist-calibration-next", "2099-05-01T18:00:00Z", {
    league: "Liga Teste",
    historicalMatches: 32,
  });
  const singleMarketMatch = { ...match, markets: [{ name: "1", probability: 0.8, group: "Resultado" }] };
  const report = runMatchAgents(
    { ...singleMarketMatch, consensus: computeMarketConsensus(singleMarketMatch) },
    null,
    null,
    { learningState: state },
  );
  const specialist = report.marketSpecialists.find(
    (item) => item.specialist === "Especialista 1X2 e dupla hipótese",
  )!;
  assert.equal(specialist.calibrationObservations, 20);
  assert.equal(specialist.calibration, "degradada");
  assert.ok(specialist.learnedWeight < 1);
  assert.match(specialist.note, /histórico próprio fraco/);
});

test("captures and learns market-specialist forecasts only after objective market settlement", () => {
  const pre = makePreMatch("specialist-ledger", "2026-11-24T18:00:00Z");
  const captured = upsertPreMatchAgentPrediction([], {
    match: pre,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 75,
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista de totais de golos", group: "Total de golos", market: "Over 2,5", probability: 0.68 },
      { specialist: "Especialista BTTS", group: "Ambas marcam", market: "BTTS — Sim", probability: 0.62 },
      { specialist: "Especialista de totais de golos", group: "Total de golos", market: "Under 2,5", probability: 0.32 },
      { specialist: "Especialista de cantos", group: "Cantos", market: "Over 8,5", probability: 0.7 },
      { specialist: "Especialista de golos por equipa", group: "Golos por equipa", market: "Casa over 0,5", probability: 0.9 },
      { specialist: "Especialista de golos por equipa", group: "Golos por equipa", market: "Casa over 1,5", probability: 0.75 },
      { specialist: "Especialista de golos por equipa", group: "Golos por equipa", market: "Fora over 0,5", probability: 0.65 },
      { specialist: "Especialista de golos por equipa", group: "Golos por equipa", market: "Fora over 1,5", probability: 0.25 },
    ],
  });
  assert.equal(captured.changed, true);
  assert.equal(captured.records[0].specialistForecasts?.length, 8);

  const finished = makePreMatch("specialist-ledger", "2026-11-24T18:00:00Z", {
    phase: "post",
    homeScore: 2,
    awayScore: 1,
  });
  const settled = settleAgentAuditLedger(captured.records, [finished]);
  assert.equal(settled.settledCount, 1);
  assert.deepEqual(
    settled.records[0].specialistForecasts?.map((x) => x.outcome),
    [true, true, false, null, true, true, true, false],
  );

  // The main 1X2 selection may be void, but objectively settled specialist
  // forecasts must still contribute to their own market calibration.
  const specialistOnly = settled.records.map((record) => ({ ...record, status: "void" as const }));
  const state = recomputeAgentLearningState(specialistOnly, []);
  const over = state.marketSpecialistStats["pre:Primeira Liga:Especialista de totais de golos:Over 2,5"];
  const btts = state.marketSpecialistStats["pre:Primeira Liga:Especialista BTTS:BTTS — Sim"];
  const under = state.marketSpecialistStats["pre:Primeira Liga:Especialista de totais de golos:Under 2,5"];
  assert.equal(over.resolved, 1);
  assert.equal(over.wins, 1);
  assert.equal(over.status, "provisória");
  assert.equal(btts.wins, 1);
  assert.equal(under.wins, 0);
  assert.equal(under.brier, 0.1024);
  assert.equal(state.marketSpecialistStats["pre:Primeira Liga:Especialista de cantos:Over 8,5"], undefined);
});



test("settles corner and card specialists only from explicit final statistics", () => {
  const pre = makePreMatch("corners-cards-settlement", "2026-11-24T18:00:00Z");
  const captured = upsertPreMatchAgentPrediction([], {
    match: pre,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 70,
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista de cantos", group: "Cantos", market: "Over 8,5", probability: 0.7 },
      { specialist: "Especialista de cantos", group: "Cantos", market: "Under 8,5", probability: 0.3 },
      { specialist: "Especialista de amarelos", group: "Cartões amarelos", market: "Over 4,5", probability: 0.6 },
      { specialist: "Especialista de vermelhos", group: "Cartões vermelhos", market: "Over 0,5", probability: 0.1 },
    ],
  });
  const finished = makePreMatch("corners-cards-settlement", "2026-11-24T18:00:00Z", {
    phase: "post",
    homeScore: 1,
    awayScore: 0,
  });
  const finalDetail: MatchDetail = {
    status: "available",
    statistics: [
      { name: "Corner Kicks", home: "6", away: "4", category: "Cantos" },
      { name: "Yellow Cards", home: "2", away: "3", category: "Disciplina" },
      { name: "Red Cards", home: "0", away: "0", category: "Disciplina" },
    ],
    timeline: [],
    lineups: { home: null, away: null },
    updatedAt: "2026-11-24T20:00:00Z",
  };
  const settled = settleAgentAuditLedger(captured.records, [finished], {
    [finished.id]: finalDetail,
  });
  assert.deepEqual(
    settled.records[0].specialistForecasts?.map((forecast) => forecast.outcome),
    [true, false, true, false],
  );

  const unavailable = settleAgentAuditLedger(captured.records, [finished], {
    [finished.id]: { ...finalDetail, status: "partial", statistics: [] },
  });
  assert.ok(unavailable.records[0].specialistForecasts?.every((forecast) => forecast.outcome === null));
});

test("settles clean-sheet, win-to-nil and European handicap specialists from full-time scores", () => {
  const pre = makePreMatch("clean-sheet-handicap-settlement", "2026-11-24T18:00:00Z");
  const captured = upsertPreMatchAgentPrediction([], {
    match: pre,
    market: "1",
    selection: "Vitória casa",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 70,
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista baliza inviolada", group: "Baliza inviolada", market: "Casa — Sim", probability: 0.8 },
      { specialist: "Especialista baliza inviolada", group: "Baliza inviolada", market: "Fora — Não", probability: 0.7 },
      { specialist: "Especialista vence a zero", group: "Vence a zero", market: "Casa — Sim", probability: 0.6 },
      { specialist: "Especialista vence a zero", group: "Vence a zero", market: "Fora — Não", probability: 0.9 },
      { specialist: "Especialista handicap europeu", group: "Handicap europeu", market: "Casa (-1)", probability: 0.55 },
      { specialist: "Especialista handicap europeu", group: "Handicap europeu", market: "Empate (-1)", probability: 0.25 },
      { specialist: "Especialista handicap europeu", group: "Handicap europeu", market: "Fora (-1)", probability: 0.2 },
    ],
  });
  const finished = makePreMatch("clean-sheet-handicap-settlement", "2026-11-24T18:00:00Z", {
    phase: "post",
    homeScore: 2,
    awayScore: 0,
  });
  const settled = settleAgentAuditLedger(captured.records, [finished]);
  assert.deepEqual(
    settled.records[0].specialistForecasts?.map((forecast) => forecast.outcome),
    [true, true, true, true, true, false, false],
  );

  const unknown = upsertPreMatchAgentPrediction([], {
    match: pre, market: "1", selection: "Vitória casa", probability: 0.7,
    action: "observar", reliabilityScore: 70, votes: [],
    specialistForecasts: [
      { specialist: "Especialista handicap europeu", group: "Handicap europeu", market: "Casa -1", probability: 0.5 },
    ],
  });
  const unknownSettled = settleAgentAuditLedger(unknown.records, [finished]);
  assert.equal(unknownSettled.records[0].specialistForecasts?.[0].outcome, null);
});

test("settles Asian handicap wins and losses but leaves pushes and quarter lines unresolved", () => {
  const pre = makePreMatch("asian-handicap-settlement", "2026-11-24T18:00:00Z");
  const captured = upsertPreMatchAgentPrediction([], {
    match: pre, market: "1", selection: "Vitória casa", probability: 0.7,
    action: "observar", reliabilityScore: 70, votes: [],
    specialistForecasts: [
      { specialist: "Especialista handicap asiático", group: "Handicap asiático", market: "Casa (-0.5)", probability: 0.6 },
      { specialist: "Especialista handicap asiático", group: "Handicap asiático", market: "Fora (+0.5)", probability: 0.4 },
      { specialist: "Especialista handicap asiático", group: "Handicap asiático", market: "Casa (0)", probability: 0.5 },
      { specialist: "Especialista handicap asiático", group: "Handicap asiático", market: "Casa (-0.25)", probability: 0.5 },
    ],
  });
  const finished = makePreMatch("asian-handicap-settlement", "2026-11-24T18:00:00Z", {
    phase: "post", homeScore: 2, awayScore: 0,
  });
  const settled = settleAgentAuditLedger(captured.records, [finished]);
  assert.deepEqual(
    settled.records[0].specialistForecasts?.map((forecast) => forecast.outcome),
    [true, false, true, null],
  );

  const pushCapture = upsertPreMatchAgentPrediction([], {
    match: pre, market: "1", selection: "Empate", probability: 0.3,
    action: "observar", reliabilityScore: 70, votes: [],
    specialistForecasts: [
      { specialist: "Especialista handicap asiático", group: "Handicap asiático", market: "Casa (0)", probability: 0.5 },
    ],
  });
  const draw = makePreMatch("asian-handicap-settlement", "2026-11-24T18:00:00Z", {
    phase: "post", homeScore: 1, awayScore: 1,
  });
  const pushed = settleAgentAuditLedger(pushCapture.records, [draw]);
  assert.equal(pushed.records[0].specialistForecasts?.[0].outcome, null);
});

test("ignores malformed persisted specialist forecasts without poisoning learning metrics", () => {
  const record: DailyAgentPredictionRecord = {
    id: "pre:malformed-specialists",
    date: "2026-11-24",
    phase: "pre",
    matchId: "malformed-specialists",
    match: "Benfica vs Braga",
    league: "Liga Teste",
    leagueId: "test.1",
    kickoff: "2026-11-24T18:00:00Z",
    capturedAt: "2026-11-24T12:00:00Z",
    market: "1",
    selection: "Vitória Benfica",
    category: "Resultado 1X2",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 70,
    votes: [],
    status: "won",
    specialistForecasts: [
      { specialist: "Especialista válido", group: "Total de golos", market: "Over 2,5", probability: 0.7, outcome: true },
      { specialist: "Especialista inválido", group: "Total de golos", market: "Over 2,5", probability: Number.NaN, outcome: true },
      { specialist: "Especialista inválido", group: "Total de golos", market: "Under 2,5", probability: 1.2, outcome: false },
      { specialist: " ", group: "Total de golos", market: "Over 1,5", probability: 0.6, outcome: true },
    ],
  };

  const state = recomputeAgentLearningState([record], []);
  const valid = state.marketSpecialistStats[
    "pre:Liga Teste:Especialista válido:Over 2,5"
  ];
  assert.equal(valid.resolved, 1);
  assert.equal(valid.brier, 0.09);
  assert.equal(
    Object.keys(state.marketSpecialistStats).some((key) => key.includes("Especialista inválido")),
    false,
  );
  assert.ok(Object.values(state.marketSpecialistStats).every((stat) =>
    Number.isFinite(stat.hitRate) &&
    Number.isFinite(stat.avgProbability) &&
    Number.isFinite(stat.brier) &&
    Number.isFinite(stat.learnedWeight)
  ));
});

test("appends immutable snapshot version when pending specialist forecasts change and marks final_pre", () => {
  const match = makePreMatch("specialist-refresh", "2026-11-24T18:00:00Z");
  const initial = upsertPreMatchAgentPrediction([], {
    match,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 70,
    capturedAt: "2026-11-24T12:00:00Z",
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista BTTS", group: "Ambas marcam", market: "BTTS — Sim", probability: 0.61 },
      { specialist: "Especialista de totais de golos", group: "Total de golos", market: "Over 2,5", probability: 0.66 },
    ],
  });
  const refreshed = upsertPreMatchAgentPrediction(initial.records, {
    match,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.7,
    action: "observar",
    reliabilityScore: 70,
    capturedAt: "2026-11-24T14:00:00Z",
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista BTTS", group: "Ambas marcam", market: "BTTS — Sim", probability: 0.68 },
      { specialist: "Especialista de totais de golos", group: "Total de golos", market: "Over 2,5", probability: 0.66 },
    ],
  });

  assert.equal(refreshed.changed, true);
  assert.equal(refreshed.records.length, 2);
  // Snapshot original permanece 100% imutável
  assert.equal(refreshed.records[0].snapshotVersion, 1);
  assert.equal(refreshed.records[0].snapshotStage, "initial");
  assert.equal(refreshed.records[0].isLatestSnapshot, false);
  assert.equal(refreshed.records[0].specialistForecasts?.[0].probability, 0.61);
  // Nova versão criada como snapshot independente
  assert.equal(refreshed.records[1].id, `pre:${match.id}:v2`);
  assert.equal(refreshed.records[1].snapshotVersion, 2);
  assert.equal(refreshed.records[1].snapshotStage, "update");
  assert.equal(refreshed.records[1].previousSnapshotId, refreshed.records[0].id);
  assert.equal(refreshed.records[1].isLatestSnapshot, true);
  assert.equal(refreshed.records[1].specialistForecasts?.[0].probability, 0.68);

  // Últimos 45 min geram snapshot final_pre
  const finalPre = upsertPreMatchAgentPrediction(refreshed.records, {
    match,
    market: "1",
    selection: "Vitória Benfica",
    probability: 0.73,
    action: "apostar",
    reliabilityScore: 75,
    capturedAt: "2026-11-24T17:30:00Z",
    votes: [],
    specialistForecasts: [
      { specialist: "Especialista BTTS", group: "Ambas marcam", market: "BTTS — Sim", probability: 0.68 },
    ],
  });
  assert.equal(finalPre.changed, true);
  assert.equal(finalPre.records.length, 3);
  assert.equal(finalPre.records[2].snapshotStage, "final_pre");
  assert.equal(finalPre.records[2].snapshotVersion, 3);
  assert.equal(finalPre.records[2].isLatestSnapshot, true);

  const latestOnly = getLatestPreMatchSnapshots(finalPre.records);
  assert.equal(latestOnly.length, 1);
  assert.equal(latestOnly[0].snapshotVersion, 3);
});

test("mergeImmutableAgentSnapshots never overwrites original probability or odds during sync", () => {
  const local: DailyAgentPredictionRecord[] = [
    {
      id: "pre:m-sync",
      date: "2026-11-24",
      phase: "pre",
      matchId: "m-sync",
      match: "Benfica vs Braga",
      league: "Primeira Liga",
      leagueId: "por.1",
      kickoff: "2026-11-24T18:00:00Z",
      capturedAt: "2026-11-24T12:00:00Z",
      market: "1",
      selection: "Vitória Benfica",
      category: "Resultado 1X2",
      probability: 0.62,
      odds: 1.85,
      action: "apostar",
      reliabilityScore: 74,
      votes: [],
      status: "pending",
      snapshotVersion: 1,
      snapshotStage: "initial",
      isLatestSnapshot: true,
    },
  ];
  const remote: DailyAgentPredictionRecord[] = [
    {
      ...local[0],
      probability: 0.91, // tentativa de mutação remota que deve ser ignorada
      odds: 2.5,
      status: "won",
      actualOutcome: "1",
      finalScore: "2-0",
      settledAt: "2026-11-24T20:00:00Z",
    },
  ];
  const merged = mergeImmutableAgentSnapshots(local, remote);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].probability, 0.62);
  assert.equal(merged[0].odds, 1.85);
  assert.equal(merged[0].status, "won");
  assert.equal(merged[0].finalScore, "2-0");
});

test("continuous learning prioritizes recent form via recency decay, builds specialist bias, and blocks degraded pre-match markets", () => {
  const buildVoteRecord = (
    idx: number,
    isoDate: string,
    agentHit: boolean,
    specOutcome: boolean
  ): DailyAgentPredictionRecord => ({
    id: `pre:decay-${idx}`,
    date: isoDate.slice(0, 10),
    phase: "pre",
    matchId: `decay-${idx}`,
    match: "Benfica vs Braga",
    league: "Primeira Liga",
    leagueId: "por.1",
    kickoff: isoDate,
    capturedAt: isoDate,
    settledAt: isoDate,
    market: "1",
    selection: "Vitória Benfica",
    category: "Resultado 1X2",
    probability: 0.72,
    action: "apostar",
    reliabilityScore: 76,
    votes: [
      {
        id: "ag-recent",
        agent: "Agente Recente",
        family: "Forma",
        vote: "1",
        confidence: 0.75,
        status: "executed",
      },
    ],
    specialistForecasts: [
      {
        specialist: "Especialista de totais de golos",
        group: "Total de golos",
        market: "Over 2,5",
        probability: 0.76,
        outcome: specOutcome,
      },
      {
        specialist: "Especialista BTTS",
        group: "Ambas marcam",
        market: "BTTS — Sim",
        probability: 0.58,
        outcome: true,
      },
    ],
    status: agentHit ? "won" : "lost",
    actualOutcome: agentHit ? "1" : "2",
    lessonNote: `Lição #${idx}`,
  });

  // 12 older misses followed by 12 recent hits -> recency decay weights hits higher than misses
  const records: DailyAgentPredictionRecord[] = [];
  const reversedRecords: DailyAgentPredictionRecord[] = [];
  for (let i = 0; i < 12; i++) {
    const day = String(i + 1).padStart(2, "0");
    records.push(buildVoteRecord(i, `2026-10-${day}T18:00:00Z`, false, false));
    reversedRecords.push(buildVoteRecord(i, `2026-10-${day}T18:00:00Z`, true, false));
  }
  for (let i = 0; i < 12; i++) {
    const day = String(i + 13).padStart(2, "0");
    records.push(buildVoteRecord(i + 12, `2026-10-${day}T18:00:00Z`, true, false));
    reversedRecords.push(buildVoteRecord(i + 12, `2026-10-${day}T18:00:00Z`, false, false));
  }

  const state = recomputeAgentLearningState(records, []);
  const reversedState = recomputeAgentLearningState(reversedRecords, []);
  const stat = state.agentStats["pre:ag-recent"];
  const revStat = reversedState.agentStats["pre:ag-recent"];
  assert.ok(stat.hitRate > 0.54, `expected recency-weighted hitRate > 0.54, got ${stat.hitRate}`);
  assert.ok(revStat.hitRate < 0.46, `expected slump hitRate < 0.46, got ${revStat.hitRate}`);
  assert.ok(
    stat.learnedWeight > revStat.learnedWeight,
    `expected recent surge weight (${stat.learnedWeight}) > recent slump weight (${revStat.learnedWeight})`
  );
  assert.equal(state.recentWindowHitRate, 0.8);
  assert.ok((state.recentDeltaBrier ?? 0) > 0.3);
  assert.equal(state.lastLesson, "Lição #23");

  // Multi-market specialist Over 2,5 (24 misses) degrades specialist AND feeds leagueMarketBias
  const specOver =
    state.marketSpecialistStats["pre:Primeira Liga:Especialista de totais de golos:Over 2,5"];
  assert.equal(specOver.status, "degradada");
  const overBias = state.leagueMarketBias["Primeira Liga|Over 2,5"];
  assert.equal(overBias.status, "sobreconfiante");

  // BTTS — Sim (24 wins predicted at 0.45) classifies as subavaliado & boosts calibration
  const bttsBias = state.leagueMarketBias["Primeira Liga|BTTS — Sim"];
  assert.equal(bttsBias.status, "subavaliado");
  assert.equal(bttsBias.probMultiplier, 1.03);

  // Degraded Over 2,5 specialist removes Over 2,5 from preMatchStudy opportunities
  const match = makePreMatch("blocked-over25", "2099-11-26T20:00:00Z", {
    model: { home: 0.72, draw: 0.18, away: 0.1, over25: 0.65, btts: 0.58 },
    homeXg: 2.1,
    awayXg: 1.0,
  });
  const report = runMatchAgents(match, null, undefined, { learningState: state });
  assert.ok(report.preMatchStudy, "future fixture must produce a pre-match study");
  const hasOver25 = report.preMatchStudy.topOpportunities.some((o) => o.market === "Over 2,5");
  assert.equal(hasOver25, false);

  // applyLearnedCalibration honors both sobreconfiante and subavaliado for 1X2
  const boosted = applyLearnedCalibration(
    { home: 0.5, draw: 0.25, away: 0.25 },
    "Liga Sub",
    {
      ...state,
      leagueMarketBias: {
        "Liga Sub|1": {
          key: "Liga Sub|1",
          league: "Liga Sub",
          market: "1",
          resolved: 10,
          wins: 7,
          actualHitRate: 0.7,
          expectedHitRate: 0.55,
          calibrationGapPp: 15,
          brier: 0.18,
          probMultiplier: 1.03,
          status: "subavaliado",
        },
      },
    }
  );
  assert.ok(boosted.probabilities.home > 0.5);
});

test("closes live multi-market specialist loop and builds chronological evolution series", () => {
  const liveMatch: MatchView = {
    ...makePreMatch("live-spec-cap", "2026-11-24T19:00:00Z", { league: "Liga Live" }),
    phase: "in",
    detail: "62'",
    homeScore: 1,
    awayScore: 1,
  };
  const captured = captureLiveAgentPrediction([], {
    match: liveMatch,
    minute: 62,
    scoreAtForecast: { home: 1, away: 1 },
    market: "Over 2,5",
    selection: "Mais de 2,5 golos",
    category: "Total de golos",
    probability: 0.72,
    fairOdds: 1.39,
    reliabilityScore: 76,
    votes: [],
    specialistForecasts: [
      {
        specialist: "Estudo Live · Total de golos",
        group: "Total de golos",
        market: "Over 2,5",
        probability: 0.72,
      },
      {
        specialist: "Estudo Live · Ambas marcam",
        group: "Ambas marcam",
        market: "BTTS — Sim",
        probability: 0.8,
      },
    ],
  });
  assert.equal(captured.changed, true);

  const settled = settleAgentAuditLedger(captured.records, [
    { ...liveMatch, phase: "post", homeScore: 2, awayScore: 1 },
  ]);
  assert.equal(settled.records[0].status, "won");
  assert.equal(settled.records[0].specialistForecasts?.[0].outcome, true);
  assert.equal(settled.records[0].specialistForecasts?.[1].outcome, true);

  // Build 22 settled live BTTS records failing vs 22 Over 2,5 records succeeding
  const liveHistory: DailyAgentPredictionRecord[] = [];
  for (let i = 0; i < 22; i++) {
    const day = String((i % 2) + 20).padStart(2, "0");
    liveHistory.push({
      id: `live:hist-btts-${i}`,
      date: `2026-11-${day}`,
      phase: "live",
      matchId: `hb-${i}`,
      match: `Casa ${i} vs Fora ${i}`,
      league: "Liga Live",
      leagueId: "live.1",
      kickoff: `2026-11-${day}T18:00:00Z`,
      capturedAt: `2026-11-${day}T19:00:00Z`,
      minute: 58,
      scoreAtForecast: { home: 1, away: 0 },
      market: "BTTS — Sim",
      selection: "Ambas marcam",
      category: "Ambas marcam",
      probability: 0.78,
      action: "live_estudo",
      reliabilityScore: 70,
      votes: [],
      status: i < 4 ? "won" : "lost",
      specialistForecasts: [
        {
          specialist: "Estudo Live · Ambas marcam",
          group: "Ambas marcam",
          market: "BTTS — Sim",
          probability: 0.78,
          outcome: i < 4,
        },
        {
          specialist: "Estudo Live · Total de golos",
          group: "Total de golos",
          market: "Over 2,5",
          probability: 0.52,
          outcome: i < 20,
        },
      ],
    });
  }

  const state = recomputeAgentLearningState(liveHistory, []);
  const bttsSpec =
    state.marketSpecialistStats["live:Liga Live:Estudo Live · Ambas marcam:BTTS — Sim"];
  const overSpec =
    state.marketSpecialistStats["live:Liga Live:Estudo Live · Total de golos:Over 2,5"];
  assert.equal(bttsSpec.status, "degradada");
  assert.equal(overSpec.status, "validada");

  const liveDetailFixture: MatchDetail = {
    status: "available",
    statistics: [
      { name: "Expected Goals", home: "1.45", away: "0.75", category: "Golos esperados (xG)" },
      { name: "Shots on Target", home: "5", away: "2", category: "Remates" },
      { name: "Total Shots", home: "11", away: "6", category: "Remates" },
      { name: "Corner Kicks", home: "6", away: "3", category: "Cantos" },
      { name: "Possession", home: "57%", away: "43%", category: "Posse de bola" },
    ],
    timeline: [],
    lineups: { home: null, away: null },
    updatedAt: "2099-05-01T19:05:00Z",
  };
  const nextLive: MatchView = {
    ...makePreMatch("live-next-loop", "2099-05-01T18:00:00Z", { league: "Liga Live" }),
    phase: "in",
    detail: "60'",
    homeScore: 1,
    awayScore: 0,
  };
  const baseLive = runLiveMatchAgents(nextLive, liveDetailFixture, null, undefined, {
    learningState: null,
  });
  const learnedLive = runLiveMatchAgents(nextLive, liveDetailFixture, null, undefined, {
    learningState: state,
  });

  // Degraded BTTS — Sim should be suppressed from live topOpportunities
  assert.equal(
    learnedLive.liveStudy?.topOpportunities.some((o) => o.market === "BTTS — Sim"),
    false
  );
  // Validated Over 2,5 gets specialist boost when present
  const baseOver = baseLive.liveStudy?.topOpportunities.find((o) => o.market === "Over 2,5");
  const learnedOver = learnedLive.liveStudy?.topOpportunities.find((o) => o.market === "Over 2,5");
  if (baseOver && learnedOver) {
    assert.ok(learnedOver.studyScore >= baseOver.studyScore);
  }

  const series = buildAgentEvolutionSeries(liveHistory, "live");
  assert.equal(series.length, 2);
  assert.equal(series[0].label, "20/11");
  assert.equal(series[1].label, "21/11");
  assert.equal(series[0].resolved, 11);
  assert.equal(series[1].resolved, 11);
});

test("settleAgentAuditLedger settles DNB, AH, Double Chance, Corners, SoT, Cards and Goalscorer specialists with strict available-detail guard", () => {
  const ko = "2026-04-01T19:00:00Z";
  const pre = makePreMatch("spec-settle-1", ko, { home: "Sporting", away: "Braga" });

  const captured = upsertPreMatchAgentPrediction([], {
    match: pre,
    market: "Casa 0.0 (DNB)",
    selection: "Sporting 0.0",
    probability: 0.78,
    action: "observar",
    reliabilityScore: 76,
    votes: [{ id: "auto-handicap-spread-value", agent: "AH", family: "Mercado e liquidez", status: "executed", vote: "1", confidence: 0.72 }],
    specialistForecasts: [
      { specialist: "DNB", group: "Handicap asiático", market: "Casa 0.0 (DNB)", probability: 0.78 },
      { specialist: "AH", group: "Handicap asiático", market: "Fora -1.0 (AH)", probability: 0.45 },
      { specialist: "DC", group: "Dupla hipótese", market: "Casa +1 (incl. empate)", probability: 0.88 },
      { specialist: "EH", group: "Handicap europeu", market: "Casa -1", probability: 0.62 },
      { specialist: "Cantos", group: "Cantos", market: "Cantos Over 8,5", probability: 0.76 },
      { specialist: "Remates", group: "Remates enquadrados", market: "Remates Enq. Over 7,5", probability: 0.74 },
      { specialist: "Cartões", group: "Cartões", market: "Cartões Over 3,5", probability: 0.72 },
      { specialist: "Marcador", group: "Marcadores", market: "Jogador a marcar: Gyokeres", probability: 0.56 },
    ],
  });

  const finished = makePreMatch("spec-settle-1", ko, {
    home: "Sporting",
    away: "Braga",
    phase: "post",
    homeScore: 2,
    awayScore: 1,
  });

  const partialDetail: MatchDetail = {
    status: "partial",
    updatedAt: ko,
    statistics: [
      { name: "Corner Kicks", home: "6", away: "4", category: "Cantos" },
      { name: "Shots on Target", home: "6", away: "3", category: "Remates" },
      { name: "Yellow Cards", home: "2", away: "3", category: "Disciplina" },
    ],
    timeline: [{ id: "g1", clock: "40'", minuteNum: 40, text: "Goal! Gyokeres", team: "Sporting", side: "home", type: "goal" }],
    lineups: { home: null, away: null },
  };

  // Partial detail settles score-based specialists but leaves corners/SoT/cards/scorer unresolved
  const partialRes = settleAgentAuditLedger(captured.records, [finished], { [finished.id]: partialDetail });
  let rec = partialRes.records[0];
  assert.equal(rec.status, "won");
  assert.deepEqual(
    rec.specialistForecasts?.map((s) => s.outcome),
    [true, false, true, null, null, null, null, null],
  );

  // Full available detail settles corners, SoT, cards, and goalscorer deterministically
  const fullRes = settleAgentAuditLedger(captured.records, [finished], {
    [finished.id]: { ...partialDetail, status: "available" },
  });
  rec = fullRes.records[0];
  assert.deepEqual(
    rec.specialistForecasts?.map((s) => s.outcome),
    [true, false, true, null, true, true, true, true],
  );
});



