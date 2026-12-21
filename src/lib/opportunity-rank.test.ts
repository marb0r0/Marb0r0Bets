import assert from "node:assert/strict";
import test from "node:test";
import { compareOpportunities, opportunityQualityScore } from "./opportunity-rank.ts";

test("quality score stays monotonic in EV when grade, odds and sample match", () => {
  const low = opportunityQualityScore({
    expectedValue: 0.04,
    edge: 0.04,
    odds: 1.95,
    historicalMatches: 40,
    grade: "A",
  });
  const high = opportunityQualityScore({
    expectedValue: 0.11,
    edge: 0.05,
    odds: 1.95,
    historicalMatches: 40,
    grade: "A",
  });
  assert.ok(high > low);
});

test("A+ in the preferred odds band outranks a longshot with higher raw EV", () => {
  const sharp = {
    expectedValue: 0.06,
    edge: 0.045,
    odds: 1.92,
    historicalMatches: 90,
    grade: "A+" as const,
  };
  const lottery = {
    expectedValue: 0.14,
    edge: 0.05,
    odds: 8.4,
    historicalMatches: 32,
    grade: "B" as const,
  };
  assert.ok(compareOpportunities(sharp, lottery) < 0);
});

test("invalid inputs do not produce a positive score", () => {
  assert.equal(
    opportunityQualityScore({
      expectedValue: Number.NaN,
      edge: -0.2,
      odds: 0.9,
      historicalMatches: 0,
      grade: "C",
    }),
    0
  );
});
