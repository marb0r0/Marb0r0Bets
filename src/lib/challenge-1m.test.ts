import { describe, expect, test } from "bun:test";
import {
  buildChallengeProposal,
  computeStakeUnits,
  kellyFraction,
  jointProbabilityFromLegs,
  type ChallengeLeg,
  type RawChallengeCandidate,
} from "./challenge-1m";

describe("kellyFraction", () => {
  test("value bet returns positive fraction", () => {
    const f = kellyFraction(0.55, 2.1, 1);
    expect(f).toBeGreaterThan(0);
    expect(f).toBeLessThanOrEqual(0.05);
  });

  test("no value returns 0", () => {
    expect(kellyFraction(0.4, 2.0, 1)).toBe(0);
  });

  test("quarter is ~1/4 of full before cap", () => {
    const full = kellyFraction(0.6, 2.0, 1);
    const q = kellyFraction(0.6, 2.0, 0.25);
    expect(q).toBeCloseTo(Math.min(0.05, full * 0.25) === q ? q : full * 0.25, 5);
    expect(q).toBeLessThanOrEqual(full + 1e-9);
  });

  test("invalid inputs", () => {
    expect(kellyFraction(0, 2, 1)).toBe(0);
    expect(kellyFraction(0.5, 1, 1)).toBe(0);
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

  test("builds multi with kelly fields", () => {
    const p = buildChallengeProposal(base, { preferMulti: true, seed: 1 });
    expect(p).not.toBeNull();
    expect(p!.kind).toBe("multipla");
    expect(p!.legs.length).toBe(2);
    expect(p!.kellyQuarter).toBeGreaterThanOrEqual(0);
    expect(p!.suggestedStakePct).toBeDefined();
  });

  test("computeStakeUnits kelly less than bank", () => {
    const p = buildChallengeProposal(base, { preferMulti: false, seed: 0 })!;
    const stake = computeStakeUnits(100, p, "kelly", 0.25);
    expect(stake).toBeGreaterThan(0);
    expect(stake).toBeLessThanOrEqual(100);
  });

  test("computeStakeUnits allin equals bank", () => {
    const p = buildChallengeProposal(base, { preferMulti: false, seed: 0 })!;
    expect(computeStakeUnits(42, p, "allin", 0.25)).toBe(42);
  });
});

describe("jointProbabilityFromLegs", () => {
  test("multiplies leg probs", () => {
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
    expect(jointProbabilityFromLegs(legs)).toBeCloseTo(0.6, 5);
  });
});
