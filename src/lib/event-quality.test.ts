import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEventQuality } from "./event-quality.ts";

test("approves high-quality event with Tier A", () => {
  const res = evaluateEventQuality({
    modelProb: 0.61,
    marketFairProb: 0.56,
    dataAgeMinutes: 10,
    historicalMatches: 85,
    modelUncertaintyStd: 0.03,
    hasAbsenceInfo: true,
    hasConfirmedLineup: true,
    bookCount: 6,
    staleBookCount: 0,
    volatileOddsMove: false,
    recentOddsMoveAbs: 0.02,
    leagueMarketSamples: 60,
    leagueMarketBrierSkill: 0.03,
  });
  assert.equal(res.abstain, false);
  assert.equal(res.tier, "A");
  assert.ok(res.score >= 85);
  assert.equal(res.blockers.length, 0);
});

test("forces abstention even when modelProb is high if history is insufficient", () => {
  const res = evaluateEventQuality({
    modelProb: 0.82,
    marketFairProb: 0.78,
    dataAgeMinutes: 10,
    historicalMatches: 6,
    modelUncertaintyStd: 0.03,
    hasAbsenceInfo: true,
    bookCount: 5,
    leagueMarketSamples: 40,
    leagueMarketBrierSkill: 0.01,
  });
  assert.equal(res.abstain, true);
  assert.equal(res.tier, "BLOQUEADO");
  assert.ok(res.blockers.some((b) => b.includes("Histórico insuficiente")));
});

test("blocks extreme unexplained divergence and stale odds", () => {
  const res = evaluateEventQuality({
    modelProb: 0.78,
    marketFairProb: 0.48,
    dataAgeMinutes: 240,
    historicalMatches: 50,
    modelUncertaintyStd: 0.05,
    hasAbsenceInfo: false,
    hasConfirmedTeamNews: false,
    bookCount: 3,
    staleBookCount: 3,
    leagueMarketSamples: 40,
    leagueMarketBrierSkill: 0.0,
  });
  assert.equal(res.abstain, true);
  assert.equal(res.tier, "BLOQUEADO");
  assert.ok(res.blockers.length >= 3);
});

test("allows extreme divergence warning without hard blocker when confirmed team news exists", () => {
  const res = evaluateEventQuality({
    modelProb: 0.74,
    marketFairProb: 0.48,
    dataAgeMinutes: 12,
    historicalMatches: 60,
    modelUncertaintyStd: 0.04,
    hasAbsenceInfo: true,
    hasConfirmedLineup: true,
    hasConfirmedTeamNews: true,
    bookCount: 5,
    leagueMarketSamples: 40,
    leagueMarketBrierSkill: 0.02,
  });
  assert.equal(res.blockers.length, 0);
  assert.ok(res.warnings.some((w) => w.includes("notícia confirmada")));
});
