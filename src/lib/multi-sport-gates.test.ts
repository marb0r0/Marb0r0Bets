import test from "node:test";
import assert from "node:assert/strict";
import { applySportQualityGate, resolveSportKind } from "./multi-sport-gates.ts";

test("resolveSportKind", () => {
  assert.equal(resolveSportKind("Premier League"), "football");
  assert.equal(resolveSportKind("ATP Tennis"), "tennis");
  assert.equal(resolveSportKind("NBA"), "basketball");
  assert.equal(resolveSportKind("CS2 Major"), "esports");
});

test("applySportQualityGate blocks low edge", () => {
  const r = applySportQualityGate({
    sport: "football",
    edge: 0.02,
    probability: 0.6,
    historicalMatches: 40,
    consensusPct: 0.8,
  });
  assert.equal(r.pass, false);
});

test("applySportQualityGate passes solid football tip", () => {
  const r = applySportQualityGate({
    sport: "football",
    edge: 0.06,
    probability: 0.58,
    historicalMatches: 30,
    consensusPct: 0.7,
  });
  assert.equal(r.pass, true);
});
