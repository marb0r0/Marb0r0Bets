import assert from "node:assert/strict";
import test from "node:test";
import { buildDecisionScan, calculateHistoricalMarketPerformance } from "./decision-engine.ts";
import type { MatchView } from "./football.ts";

const match = (overrides: Partial<MatchView> = {}): MatchView => ({
  id: "fixture-1", league: "Liga Portugal", leagueId: "por.1", home: "Casa FC", away: "Fora FC",
  kickoff: "2026-11-20T20:00:00Z", phase: "pre", detail: "20 Nov",
  homeScore: null, awayScore: null, formHome: "WWDWL", formAway: "LDWLL",
  model: { home: .78, draw: .12, away: .1, over25: .5, btts: .48 },
  modelRaw: { home: .78, draw: .12, away: .1 },
  markets: [
    { name: "1", probability: .78, group: "Resultado" },
    { name: "X", probability: .12, group: "Resultado" },
    { name: "2", probability: .1, group: "Resultado" }
  ],
  homeXg: 1.6, awayXg: 1.1, odds: { home: 1.55, draw: 4.2, away: 6.5 },
  book: "ESPN", modelSource: "historical-strength", historicalMatches: 24,
  ...overrides
});

test("requires odds strictly above 1.40, positive edge and positive expected value", () => {
  const scan = buildDecisionScan([match({ historicalMatches: 30 })], {
    now: Date.parse("2026-11-18T00:00:00Z"),
    tipsterMode: false,
    minimumOdds: 1.4,
    startingProbability: 75,
    minimumProbability: 1,
    minimumEdge: 0,
    minimumExpectedValue: 0.02,
  });
  assert.equal(scan.threshold, 75);
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].market, "1");
  assert.ok(scan.candidates[0].odds > 1.4);
  assert.ok(scan.candidates[0].expectedValue >= .02);
});

test("lowers the probability threshold one percentage point at a time", () => {
  const candidate = match({
    model: { home: .73, draw: .17, away: .1, over25: .5, btts: .48 },
    modelRaw: { home: .73, draw: .17, away: .1 },
    markets: [
      { name: "1", probability: .73, group: "Resultado" },
      { name: "X", probability: .17, group: "Resultado" },
      { name: "2", probability: .1, group: "Resultado" }
    ],
    odds: { home: 1.55, draw: 4.2, away: 6.5 },
    historicalMatches: 40,
  });
  const scan = buildDecisionScan([candidate], {
    now: Date.parse("2026-11-18T00:00:00Z"),
    tipsterMode: false,
    minimumOdds: 1.4,
    startingProbability: 75,
    minimumProbability: 1,
    minimumEdge: 0,
    minimumExpectedValue: 0.02,
  });
  assert.equal(scan.threshold, 73);
  assert.equal(scan.candidates[0].probability, .73);
});

test("does not recommend live, completed, past or unpriced fixtures", () => {
  const scan = buildDecisionScan([
    match({ phase: "in" }),
    match({ id: "past", kickoff: "2026-11-17T20:00:00Z" }),
    match({ id: "unpriced", odds: null })
  ], { now: Date.parse("2026-11-18T00:00:00Z") });
  assert.equal(scan.candidates.length, 0);
  assert.equal(scan.preMatchCount, 1);
  assert.equal(scan.missingOddsCount, 1);
});

test("rejects abnormal overround rather than normalizing suspicious prices", () => {
  const scan = buildDecisionScan([match({ odds: { home: 1.2, draw: 1.2, away: 1.2 } })], { now: Date.parse("2026-11-18T00:00:00Z") });
  assert.equal(scan.invalidPriceCount, 1);
  assert.equal(scan.candidates.length, 0);
});

test("historical ROI uses only settled forecasts with odds captured at prediction time", () => {
  const rows = calculateHistoricalMarketPerformance([
    { markets: { "1": { probability: .8, odds: 1.8, outcome: true } } },
    { markets: { "1": { probability: .8, odds: 1.8, outcome: false } } },
    { markets: { "1": { probability: .8, outcome: true } } }
  ], .75, 1.4, 2);
  assert.equal(rows[0].observations, 2);
  assert.ok(Math.abs(rows[0].profitUnits + 0.2) < 1e-10);
  assert.ok(Math.abs((rows[0].roi ?? 0) + 0.1) < 1e-10);
  assert.equal(rows[0].eligible, true);
});


test("historical league ROI keeps each competition and market separate", async () => {
  const { calculateHistoricalLeagueMarketPerformance } = await import("./decision-engine.ts");
  const rows = calculateHistoricalLeagueMarketPerformance([
    { league: "Liga A", markets: { "1": { probability: .8, odds: 1.8, outcome: true } } },
    { league: "Liga A", markets: { "1": { probability: .8, odds: 1.8, outcome: false } } },
    { league: "Liga B", markets: { "1": { probability: .8, odds: 2, outcome: true } } },
    { league: "   ", markets: { "1": { probability: .8, odds: 2, outcome: true } } },
    { league: "Liga B", markets: { "1": { probability: .8, outcome: true } } }
  ], .75, 1.4, 1);
  assert.equal(rows.length, 2);
  const ligaA = rows.find(row => row.league === "Liga A");
  const ligaB = rows.find(row => row.league === "Liga B");
  assert.equal(ligaA?.observations, 2);
  assert.ok(Math.abs((ligaA?.roi ?? 0) - (-0.1)) < 1e-10);
  assert.equal(ligaB?.observations, 1);
  assert.equal(ligaB?.roi, 1);
});


test("blocks recommendations when the feed is unavailable", () => {
  const scan = buildDecisionScan([match()], { now: Date.parse("2026-11-18T00:00:00Z"), feedStatus: "unavailable" });
  assert.equal(scan.candidates.length, 0);
  assert.match(scan.blockedReason ?? "", /Feed indisponível/);
});

test("blocks recommendations when board data is older than three minutes", () => {
  const now = Date.parse("2026-11-18T00:04:00Z");
  const scan = buildDecisionScan([match()], { now, feedStatus: "available", generatedAt: "2026-11-18T00:00:00Z" });
  assert.equal(scan.candidates.length, 0);
  assert.match(scan.blockedReason ?? "", /desatualizados/);
});

test("allows fresh partial feeds but leaves no false blocked state", () => {
  const scan = buildDecisionScan([match({ odds: { home: 1.75, draw: 3.8, away: 5.0 }, historicalMatches: 40 })], {
    now: Date.parse("2026-11-18T00:00:00Z"),
    feedStatus: "partial",
    generatedAt: "2026-11-17T23:59:30Z",
  });
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.blockedReason, null);
});

test("blocks recommendations when the feed is empty", () => {
  const scan = buildDecisionScan([match()], { now: Date.parse("2026-11-18T00:00:00Z"), feedStatus: "empty" });
  assert.equal(scan.candidates.length, 0);
  assert.match(scan.blockedReason ?? "", /sem jogos confirmados/);
});

test("rejects an invalid reference clock instead of silently scanning", () => {
  assert.throws(() => buildDecisionScan([match()], { now: Number.NaN }), RangeError);
});

test("auto-pauses persistently degraded markets and emits observar with zero stake", () => {
  const scan = buildDecisionScan(
    [match({ odds: { home: 1.75, draw: 3.8, away: 5.0 }, historicalMatches: 40 })],
    {
      now: Date.parse("2026-11-18T00:00:00Z"),
      degradedMarkets: ["Liga Portugal::1"],
    }
  );
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].action, "observar");
  assert.equal(scan.candidates[0].recommendedStakePct, 0);
  assert.ok(scan.candidates[0].cautions.some((c) => /degradação persistente/i.test(c)));
});

test("enforces optional minLeagueMatches gate stricter than built-in 30-match floor", () => {
  const scan = buildDecisionScan(
    [match({ odds: { home: 1.75, draw: 3.8, away: 5.0 }, historicalMatches: 35 })],
    {
      now: Date.parse("2026-11-18T00:00:00Z"),
      tipsterMode: false,
      minimumOdds: 1.4,
      minimumProbability: 50,
      minimumEdge: 0.03,
      minimumExpectedValue: 0.02,
      minLeagueMatches: 45,
    }
  );
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].action, "observar");
  assert.equal(scan.candidates[0].recommendedStakePct, 0);
});

test("attaches DNB or AH -0.25 alternative protection when draw risk is high", () => {
  const highDrawMatch = match({
    model: { home: 0.56, draw: 0.33, away: 0.11, over25: 0.41, btts: 0.44 },
    modelRaw: { home: 0.56, draw: 0.33, away: 0.11 },
    markets: [
      { name: "1", probability: 0.56, group: "Resultado" },
      { name: "X", probability: 0.33, group: "Resultado" },
      { name: "2", probability: 0.11, group: "Resultado" },
    ],
    odds: { home: 2.08, draw: 3.1, away: 4.5 },
    historicalMatches: 40,
  });
  const scan = buildDecisionScan([highDrawMatch], {
    now: Date.parse("2026-11-18T00:00:00Z"),
    tipsterMode: false,
    minimumOdds: 1.4,
    minimumProbability: 50,
    minimumEdge: 0.03,
    minimumExpectedValue: 0.02,
  });
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].alternativeLine?.line, "DNB");
  assert.ok((scan.candidates[0].alternativeLine?.fairOdds ?? 0) > 1);
});

const consensusMatch = () => match({
  historicalMatches: 60,
  odds: { home: 2.0, draw: 3.6, away: 4.0 },
  modelRaw: { home: .64, draw: .2, away: .16 },
  markets: [
    { name: "1", probability: .64, group: "Resultado" },
    { name: "X", probability: .2, group: "Resultado" },
    { name: "2", probability: .16, group: "Resultado" }
  ],
  consensus: {
    home: .56, draw: .24, away: .2, fairMarket: { home: .48, draw: .27, away: .25 }, overround: 1.03,
    modelWeight: .5, marketAgreement: .84, topOutcome: "1", topSelection: "Casa FC", topProbability: .56,
    sameFavorite: true, highConfluence: true
  }
});
const consensusOptions = {
  now: Date.parse("2026-11-18T00:00:00Z"), tipsterMode: false,
  minimumProbability: 50, minimumEdge: .03, minimumExpectedValue: .02
};

test("prices candidates with the model/market ensemble, not the raw model", () => {
  const scan = buildDecisionScan([consensusMatch()], { ...consensusOptions, modelEdgeValidated: true });
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].probability, .56);
  assert.ok(scan.candidates[0].recommendedStakePct > 0);
});

test("keeps candidates in observation with zero stake until the model edge is proven", () => {
  const scan = buildDecisionScan([consensusMatch()], { ...consensusOptions, modelEdgeValidated: false });
  assert.equal(scan.candidates.length, 1);
  assert.equal(scan.candidates[0].action, "observar");
  assert.equal(scan.candidates[0].recommendedStakePct, 0);
  assert.ok(scan.candidates[0].cautions.some((c) => /sem vantagem comprovada/i.test(c)));
});
