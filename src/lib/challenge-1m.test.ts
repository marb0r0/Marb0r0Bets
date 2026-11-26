import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildChallengeProposal,
  computeStakeUnits,
  kellyFraction,
  jointProbabilityFromLegs,
  type ChallengeLeg,
  type RawChallengeCandidate,
} from "./challenge-1m.ts";

describe("kellyFraction", () => {
  it("value bet returns positive fraction", () => {
    const f = kellyFraction(0.55, 2.1, 1);
    assert.ok(f > 0);
    assert.ok(f <= 0.05);
  });

  it("no value returns 0", () => {
    assert.equal(kellyFraction(0.4, 2.0, 1), 0);
  });

  it("invalid inputs", () => {
    assert.equal(kellyFraction(0, 2, 1), 0);
    assert.equal(kellyFraction(0.5, 1, 1), 0);
  });
});

describe("buildChallengeProposal", () => {
  const base: RawChallengeCandidate[] = [
    {
      id: "a",
      sport: "football",
      matchId: "1",
      match: "A vs B",
      league: "L1",
      market: "1",
      selection: "A",
      odds: 1.5,
      consensusPct: 0.8,
      probability: 0.8,
    },
    {
      id: "b",
      sport: "basketball",
      matchId: "2",
      match: "C vs D",
      league: "L2",
      market: "ML",
      selection: "C",
      odds: 1.4,
      consensusPct: 0.78,
      probability: 0.78,
    },
  ];

  it("builds multi with kelly fields", () => {
    const p = buildChallengeProposal(base, { preferMulti: true, seed: 1 });
    assert.ok(p);
    assert.equal(p!.kind, "multipla");
    assert.equal(p!.legs.length, 2);
    assert.ok((p!.kellyQuarter ?? 0) >= 0);
    assert.ok(p!.suggestedStakePct !== undefined);
  });

  it("computeStakeUnits kelly less than bank", () => {
    const p = buildChallengeProposal(base, { preferMulti: false, seed: 0 })!;
    const stake = computeStakeUnits(100, p, "kelly", 0.25);
    assert.ok(stake > 0);
    assert.ok(stake <= 100);
  });

  it("computeStakeUnits allin equals bank", () => {
    const p = buildChallengeProposal(base, { preferMulti: false, seed: 0 })!;
    assert.equal(computeStakeUnits(42, p, "allin", 0.25), 42);
  });
});

describe("jointProbabilityFromLegs", () => {
  it("multiplies leg probs", () => {
    const legs: ChallengeLeg[] = [
      {
        id: "1",
        sport: "football",
        matchId: "m1",
        match: "a",
        league: "l",
        market: "1",
        selection: "a",
        odds: 1.5,
        consensusPct: 0.8,
        probability: 0.8,
      },
      {
        id: "2",
        sport: "tennis",
        matchId: "m2",
        match: "b",
        league: "l",
        market: "ML",
        selection: "b",
        odds: 1.4,
        consensusPct: 0.75,
        probability: 0.75,
      },
    ];
    assert.ok(Math.abs(jointProbabilityFromLegs(legs) - 0.6) < 1e-9);
  });
});
