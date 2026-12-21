import test from "node:test";
import assert from "node:assert/strict";
import { applyBenjaminiHochbergFdr, checkResidualEvAfterShrinkage } from "./fdr-correction.ts";
import { evaluateUnifiedEntryGate, reconcileBankrollLedger } from "./entry-gate.ts";
import { buildAbstentionReport } from "./abstention-report.ts";
import type { DailyAgentPredictionRecord } from "./agent-learning.ts";

test("Benjamini-Hochberg FDR controls false discoveries across multiple markets", () => {
  const results = applyBenjaminiHochbergFdr(
    [
      { id: "real-edge", pValue: 0.004 },
      { id: "borderline", pValue: 0.03 },
      { id: "noise-1", pValue: 0.25 },
      { id: "noise-2", pValue: 0.7 },
    ],
    0.05
  );
  assert.equal(results[0]?.id, "real-edge");
  assert.equal(results[0]?.significant, true);
  assert.equal(results[1]?.significant, false);
  assert.ok(results[1]!.adjustedPValue >= results[0]!.adjustedPValue);
});

test("residual EV shrinkage rejects fragile edges on small samples", () => {
  const fragile = checkResidualEvAfterShrinkage({
    modelProb: 0.59,
    fairMarketProb: 0.54,
    odds: 1.9,
    sampleSize: 15,
  });
  assert.equal(fragile.survivesShrinkage, false);
  assert.ok(fragile.reason?.includes("shrinkage"));

  const robust = checkResidualEvAfterShrinkage({
    modelProb: 0.65,
    fairMarketProb: 0.55,
    odds: 1.95,
    sampleSize: 120,
  });
  assert.equal(robust.survivesShrinkage, true);
});

test("unified entry gate enforces n>=30, edge>=3pp, EV>=2%, odd>1.40 and caps quarter Kelly", () => {
  const pass = evaluateUnifiedEntryGate({
    leagueMatches: 45,
    modelProb: 0.6,
    fairMarketProb: 0.54,
    odds: 1.95,
  });
  assert.equal(pass.allowed, true);
  assert.ok(pass.recommendedStakePct > 0 && pass.recommendedStakePct <= 0.02);

  const blocked = evaluateUnifiedEntryGate({
    leagueMatches: 12,
    modelProb: 0.56,
    fairMarketProb: 0.54,
    odds: 1.38,
    observationMode: true,
    isMultiSportLocked: true,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.recommendedStakePct, 0);
  assert.ok(blocked.vetoReasons.length >= 4);
});

test("reconcileBankrollLedger detects discrepancies accurately", () => {
  const ok = reconcileBankrollLedger({
    initialBankroll: 1000,
    displayedBalance: 1045.5,
    settledBets: [
      { status: "won", pnl: 60.5 },
      { status: "lost", pnl: -15 },
      { status: "void", pnl: 0 },
    ],
  });
  assert.equal(ok.reconciled, true);

  const mismatch = reconcileBankrollLedger({
    initialBankroll: 1000,
    displayedBalance: 1060,
    settledBets: [{ status: "won", pnl: 40 }],
  });
  assert.equal(mismatch.reconciled, false);
  assert.equal(mismatch.discrepancy, 20);
  assert.ok(mismatch.alert?.includes("Divergência"));
});

test("buildAbstentionReport summarizes why no pick was emitted", () => {
  const base: Omit<DailyAgentPredictionRecord, "id" | "action" | "contextFlags"> = {
    date: "2026-12-21",
    phase: "pre",
    matchId: "m1",
    match: "A vs B",
    league: "Primeira Liga",
    leagueId: "por.1",
    kickoff: "2026-12-21T20:00:00Z",
    capturedAt: "2026-12-21T18:00:00Z",
    market: "1X2",
    selection: "1",
    category: "1x2",
    probability: 0.55,
    odds: 1.85,
    reliabilityScore: 60,
    votes: [],
    status: "pending",
  };
  const report = buildAbstentionReport([
    { ...base, id: "1", action: "nao_apostar", contextFlags: { shortSample: true } },
    { ...base, id: "2", action: "observar", contextFlags: { marketGapWarning: true } },
    { ...base, id: "3", action: "apostar" },
  ]);
  assert.equal(report.actionableCount, 1);
  assert.equal(report.abstainedCount, 2);
  assert.equal(report.reasons.length, 2);
});

test("stake é encolhida quando as equipas têm pouca amostra histórica", () => {
  const base = { leagueMatches: 80, modelProb: 0.55, fairMarketProb: 0.48, odds: 2.2 };
  const full = evaluateUnifiedEntryGate(base);
  const small = evaluateUnifiedEntryGate({ ...base, minTeamMatches: 15 });
  assert.ok(full.allowed && small.allowed);
  assert.ok(small.recommendedStakePct < full.recommendedStakePct);
  assert.equal(evaluateUnifiedEntryGate({ ...base, minTeamMatches: 500 }).recommendedStakePct, full.recommendedStakePct);
});
