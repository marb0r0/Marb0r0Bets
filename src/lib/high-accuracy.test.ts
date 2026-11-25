import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHighAccuracyCorePicks,
  enhanceDecisionCandidates,
} from "./high-accuracy.ts";
import type { DecisionCandidate } from "./decision-engine.ts";
import type { MatchView } from "./football.ts";
import { CALIBRATION_KEY } from "./agent-evolution.ts";

class MemStorage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const baseMatch: MatchView = {
  id: "m-101",
  league: "Liga Portugal",
  leagueId: "por.1",
  home: "Benfica",
  away: "Estoril",
  kickoff: "2099-02-01T20:00:00Z",
  phase: "pre",
  detail: "",
  homeScore: null,
  awayScore: null,
  formHome: "WWWDW",
  formAway: "DLLWL",
  model: { home: 0.72, draw: 0.17, away: 0.11, over25: 0.58, btts: 0.42 },
  modelRaw: { home: 0.72, draw: 0.17, away: 0.11 },
  markets: [
    { name: "1", probability: 0.72, group: "Resultado" },
    { name: "X", probability: 0.17, group: "Resultado" },
    { name: "2", probability: 0.11, group: "Resultado" },
    { name: "1X", probability: 0.89, group: "Dupla hipótese" },
    { name: "X2", probability: 0.28, group: "Dupla hipótese" },
    { name: "Over 1,5", probability: 0.81, group: "Total de golos" },
    { name: "Under 3,5", probability: 0.69, group: "Total de golos" },
    { name: "Casa over 0,5", probability: 0.91, group: "Golos por equipa" },
  ],
  homeXg: 2.1,
  awayXg: 0.65,
  odds: { home: 1.6, draw: 4.1, away: 6.0 },
  book: "DraftKings",
  modelSource: "historical-strength",
  historicalMatches: 40,
  historicalHomeMatches: 20,
  historicalAwayMatches: 20,
  consensus: {
    home: 0.67,
    draw: 0.19,
    away: 0.14,
    fairMarket: { home: 0.60, draw: 0.24, away: 0.16 },
    overround: 1.04,
    modelWeight: 0.45,
    marketAgreement: 0.88,
    topOutcome: "1",
    topSelection: "Benfica",
    topProbability: 0.67,
    sameFavorite: true,
    highConfluence: true,
  },
};

const baseCandidate: DecisionCandidate = {
  matchId: "m-101",
  match: "Benfica vs Estoril",
  league: "Liga Portugal",
  kickoff: "2099-02-01T20:00:00Z",
  market: "1",
  selection: "Benfica",
  probability: 0.72,
  odds: 1.6,
  fairMarketProbability: 0.6,
  edge: 0.12,
  expectedValue: 0.152,
  threshold: 65,
  modelBasis: "historical-strength",
  historicalMatches: 40,
  grade: "A+",
  recommendedStakePct: 0.015,
  action: "apostar",
  reasons: ["Edge elevado"],
  cautions: [],
};

test("enhanceDecisionCandidates reduces stake and warns on steam against while boosting on steam support", () => {
  const storage = new MemStorage();
  const steamAgainst = enhanceDecisionCandidates([baseCandidate], {
    matches: [baseMatch],
    storage,
    closingLines: {
      "m-101": {
        matchId: "m-101",
        leagueId: "por.1",
        match: "Benfica vs Estoril",
        kickoff: "2099-02-01T20:00:00Z",
        openOdds: { home: 1.48, draw: 4.3, away: 6.8 }, // drifted up from 1.48 -> 1.60 (-8.1%)
        latestOdds: { home: 1.6, draw: 4.1, away: 6.0 },
        closingOdds: null,
        lockedAt: null,
        updatedAt: "2099-02-01T19:00:00Z",
      },
    },
  });
  assert.equal(steamAgainst[0].steamSignal, "contra");
  assert.ok(steamAgainst[0].adjustedStakePct < baseCandidate.recommendedStakePct);
  assert.equal(steamAgainst[0].action, "stake_reduzido");
  assert.ok(steamAgainst[0].evolutionCautions.some((c) => /Steam contra/i.test(c)));

  const steamSupport = enhanceDecisionCandidates([baseCandidate], {
    matches: [baseMatch],
    storage,
    closingLines: {
      "m-101": {
        matchId: "m-101",
        leagueId: "por.1",
        match: "Benfica vs Estoril",
        kickoff: "2099-02-01T20:00:00Z",
        openOdds: { home: 1.75, draw: 3.8, away: 5.2 }, // dropped from 1.75 -> 1.60 (+8.6%)
        latestOdds: { home: 1.6, draw: 4.1, away: 6.0 },
        closingOdds: null,
        lockedAt: null,
        updatedAt: "2099-02-01T19:00:00Z",
      },
    },
  });
  assert.equal(steamSupport[0].steamSignal, "favor");
  assert.ok(steamSupport[0].adjustedStakePct >= baseCandidate.recommendedStakePct);
  assert.ok(steamSupport[0].qualityScore > steamAgainst[0].qualityScore);
});

test("enhanceDecisionCandidates applies league×market calibration and injury priors", () => {
  const storage = new MemStorage();
  const bins = Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 }));
  // Bin 7 covers [0.70, 0.80): empirical rate 50% vs 72% overconfident
  bins[7] = { n: 20, sumP: 14.4, sumY: 10 };
  storage.setItem(
    CALIBRATION_KEY,
    JSON.stringify({ "Liga Portugal|1": { bins, updatedAt: "2099-01-01T00:00:00Z" } })
  );

  const enhanced = enhanceDecisionCandidates([baseCandidate], {
    matches: [baseMatch],
    storage,
    agentContexts: {
      "m-101": {
        eventId: "m-101",
        leagueId: "por.1",
        fetchedAt: "2099-02-01T19:30:00Z",
        standings: {
          homeRank: 1,
          homePoints: 50,
          homePlayed: 20,
          homeDiff: "+32",
          awayRank: 14,
          awayPoints: 18,
          awayPlayed: 20,
          awayDiff: "-15",
        },
        lastFive: null,
        lineMovement: null,
        availability: {
          homeRosterCount: 19,
          awayRosterCount: 18,
          homeInjuries: 0,
          awayInjuries: 3,
          injuryNames: [],
        },
        seasonStats: null,
      },
    },
    now: Date.parse("2099-02-01T19:45:00Z"),
  });

  assert.ok(enhanced[0].injuryShiftPp > 0);
  // Calibrated down from ~0.75 towards empirical 0.50
  assert.ok(enhanced[0].calibratedProbability < 0.7);
  assert.ok(enhanced[0].evolutionReasons.some((r) => /Calibrado/i.test(r)));
});

test("buildHighAccuracyCorePicks extracts ≥74% historical-strength picks and excludes recent-form or degraded markets", () => {
  const recentOnly: MatchView = {
    ...baseMatch,
    id: "m-recent",
    modelSource: "recent-form",
    historicalMatches: 5,
  };
  const divergentMatch: MatchView = {
    ...baseMatch,
    id: "m-div",
    modelRaw: { home: 0.78, draw: 0.12, away: 0.10 },
    odds: { home: 2.8, draw: 3.3, away: 2.5 }, // huge disagreement
  };

  // Degrade "Casa over 0,5" in Liga Portugal across 2 sequential windows of 30 settled matches
  const settledRecords = [
    ...Array.from({ length: 30 }, (_, i) => ({
      league: "Liga Portugal",
      kickoff: `2025-01-${String(i + 1).padStart(2, "0")}T18:00:00Z`,
      markets: { "Casa over 0,5": { probability: 0.85, outcome: true } },
    })),
    ...Array.from({ length: 30 }, (_, i) => ({
      league: "Liga Portugal",
      kickoff: `2025-02-${String(Math.min(28, i + 1)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z`,
      markets: { "Casa over 0,5": { probability: 0.85, outcome: false } },
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      league: "Liga Portugal",
      kickoff: `2025-03-${String(i + 1).padStart(2, "0")}T20:00:00Z`,
      markets: { "1X": { probability: 0.85, outcome: i < 18 } },
    })),
  ];

  const result = buildHighAccuracyCorePicks([baseMatch, recentOnly, divergentMatch], {
    records: settledRecords,
    now: Date.parse("2026-01-01T00:00:00Z"),
    maxPerMatch: 2,
  });

  assert.equal(result.eligibleFixtures, 1);
  assert.ok(result.degradedExcludedCount >= 1);
  assert.ok(result.picks.length >= 1);
  assert.ok(result.picks.every((p) => p.matchId === "m-101"));
  assert.ok(result.picks.every((p) => p.probability >= 0.74));
  assert.ok(result.picks.every((p) => p.market !== "Casa over 0,5"));
  const dcPick = result.picks.find((p) => p.market === "1X");
  assert.ok(dcPick);
  assert.equal(dcPick.tier, "Elite ≥80%");
  assert.equal(dcPick.leagueMarketSample, 20);
  assert.equal(dcPick.leagueMarketHitRate, 0.9);
  assert.ok(dcPick.leagueMarketWilson !== null && dcPick.leagueMarketWilson > 0.65);
});

test("buildHighAccuracyCorePicks matches ESPN O/U bookOdds and applies weather/injury context guards", () => {
  const result = buildHighAccuracyCorePicks([baseMatch], {
    now: Date.parse("2026-01-01T00:00:00Z"),
    maxPerMatch: 4,
    agentContexts: {
      "m-101": {
        eventId: "m-101",
        leagueId: "por.1",
        fetchedAt: "2026-01-01T00:00:00Z",
        standings: null,
        lastFive: null,
        lineMovement: {
          provider: "ESPN",
          openHomeOdds: null,
          closeHomeOdds: null,
          openDrawOdds: null,
          closeDrawOdds: null,
          openAwayOdds: null,
          closeAwayOdds: null,
          overUnderLine: 1.5,
          overOdds: 1.32,
          underOdds: 3.4,
        },
        availability: {
          homeRosterCount: 20,
          awayRosterCount: 18,
          homeInjuries: 0,
          awayInjuries: 3,
          injuryNames: [],
        },
        weather: {
          displayValue: "Rain",
          temperature: "11C",
          isRainOrWind: true,
        },
        seasonStats: null,
      },
    },
  });

  const over15 = result.picks.find((p) => p.market === "Over 1,5");
  assert.ok(over15);
  assert.equal(over15.bookOdds, 1.32);
  assert.ok(over15.bookEdge !== null && over15.bookEdge > 0);
  assert.ok(over15.cautions.some((c) => /Clima adverso/i.test(c)));
});

