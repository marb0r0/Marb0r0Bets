import test from "node:test";
import assert from "node:assert/strict";
import { evaluateClvStatus, summarizeClvCoverage } from "./closing-line.ts";
import { applySportQualityGate } from "./multi-sport-gates.ts";
import { createPredictionAuditRecord, verifyAuditRecordHash } from "./prediction-audit.ts";

test("CLV distinguishes missing closing line from exact CLV = 0%", () => {
  const missing = evaluateClvStatus(1.95, null);
  assert.equal(missing.status, "missing_closing");
  assert.equal(missing.clv, null);
  assert.equal(missing.label, "Sem linha de fecho");

  const zero = evaluateClvStatus(1.95, 1.95);
  assert.equal(zero.status, "captured");
  assert.equal(zero.clv, 0);
  assert.equal(zero.label, "CLV 0.00%");

  const pos = evaluateClvStatus(2.05, 1.95);
  assert.equal(pos.status, "captured");
  assert.ok((pos.clv ?? 0) > 0);
});

test("summarizeClvCoverage tracks >=95% target and separates zero CLV", () => {
  const items = [
    ...Array.from({ length: 18 }, () => ({ entryOdds: 2.0, closingOdds: 1.95 })),
    { entryOdds: 2.0, closingOdds: 2.0 }, // exact zero CLV
    { entryOdds: 2.0, closingOdds: null }, // missing closing line
  ];
  const summary = summarizeClvCoverage(items, 95);
  assert.equal(summary.total, 20);
  assert.equal(summary.capturedCount, 19);
  assert.equal(summary.exactZeroCount, 1);
  assert.equal(summary.missingClosingCount, 1);
  assert.equal(summary.coveragePct, 95);
  assert.equal(summary.meetsTarget, true);
  assert.ok((summary.avgClv ?? 0) > 0);
});

test("P0 quality gates block multi-sport until n>=100 and superior walk-forward Brier/LogLoss", () => {
  const locked = applySportQualityGate({
    sport: "ATP Tennis",
    edge: 0.08,
    probability: 0.65,
    historicalMatches: 50,
    consensusPct: 0.9,
    odds: 1.75,
  });
  assert.equal(locked.pass, false);
  assert.equal(locked.lockedMultiSport, true);

  const insufficientN = applySportQualityGate({
    sport: "NBA",
    edge: 0.08,
    probability: 0.65,
    historicalMatches: 50,
    consensusPct: 0.9,
    odds: 1.85,
    walkForwardEvidence: {
      sampleSize: 99,
      brier: 0.2,
      marketBrier: 0.22,
      logLoss: 0.58,
      marketLogLoss: 0.61,
    },
  });
  assert.equal(insufficientN.pass, false);
  assert.equal(insufficientN.lockedMultiSport, true);

  const unlocked = applySportQualityGate({
    sport: "ATP Tennis",
    edge: 0.06,
    probability: 0.62,
    historicalMatches: 40,
    consensusPct: 0.85,
    odds: 1.85,
    walkForwardEvidence: {
      sampleSize: 120,
      brier: 0.2,
      marketBrier: 0.215,
      logLoss: 0.58,
      marketLogLoss: 0.6,
    },
  });
  assert.equal(unlocked.pass, true);
  assert.equal(unlocked.lockedMultiSport, false);
});

test("P0 football boundary gates reject odd <1.40, divergence >=20pp, and low sample", () => {
  const lowOdd = applySportQualityGate({
    sport: "football",
    edge: 0.06,
    probability: 0.8,
    historicalMatches: 40,
    consensusPct: 0.8,
    odds: 1.32,
  });
  assert.equal(lowOdd.pass, false);

  const bigGap = applySportQualityGate({
    sport: "football",
    edge: 0.08,
    probability: 0.72,
    historicalMatches: 40,
    consensusPct: 0.8,
    odds: 1.85,
    marketDivergenceAbs: 0.22,
  });
  assert.equal(bigGap.pass, false);

  const lowSample = applySportQualityGate({
    sport: "football",
    edge: 0.08,
    probability: 0.62,
    historicalMatches: 12,
    consensusPct: 0.8,
    odds: 1.85,
  });
  assert.equal(lowSample.pass, false);
});

test("prediction audit hashes modelVersion, configHash, and features and detects tampering", () => {
  const rec = createPredictionAuditRecord({
    pickId: "pre:p0:1",
    matchId: "p0",
    leagueId: "por.1",
    league: "Liga Portugal",
    home: "Benfica",
    away: "Vitória SC",
    phase: "pre",
    market: "1",
    selection: "Benfica (1)",
    odds: 1.75,
    modelProb: 0.63,
    historicalMatches: 48,
    emittedAt: "2026-12-20T15:00:00Z",
    kickoff: "2026-12-20T20:00:00Z",
    modelVersion: "v4.2.0",
    configHash: "cfg-9988aabb",
    features: { homeXg: 2.05, awayXg: 0.92, confirmedLineup: true },
    agentSnapshot: { mercado: 0.58, forca_xg: 0.66, dixon_coles: 0.64 },
  });
  assert.equal(verifyAuditRecordHash(rec), true);
  assert.equal(verifyAuditRecordHash({ ...rec, configHash: "tampered" }), false);
  assert.equal(verifyAuditRecordHash({ ...rec, features: { homeXg: 3.1, awayXg: 0.92, confirmedLineup: true } }), false);
});
