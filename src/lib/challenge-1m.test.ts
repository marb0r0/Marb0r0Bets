import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildChallengeProposal,
  computeStakeUnits,
  kellyFraction,
  jointProbabilityFromLegs,
  MIN_CHALLENGE_LEGS,
  MIN_CONSENSUS,
  type ChallengeLeg,
  type RawChallengeCandidate,
} from "./challenge-1m.ts";

function makeCandidates(count: number, consensus = 0.92, odds = 1.15): RawChallengeCandidate[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `cand-${i + 1}`,
    sport: i % 2 === 0 ? "football" : "basketball",
    matchId: `match-${i + 1}`,
    match: `Equipa${i + 1}A vs Equipa${i + 1}B`,
    league: `Liga ${(i % 3) + 1}`,
    market: i % 2 === 0 ? "1X" : "ML",
    selection: `Equipa${i + 1}A`,
    odds,
    consensusPct: consensus,
    probability: consensus,
  }));
}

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

describe("buildChallengeProposal (>=90% consensus, >=10 teams)", () => {
  it("enforces MIN_CONSENSUS = 0.90 and MIN_CHALLENGE_LEGS = 10", () => {
    assert.equal(MIN_CONSENSUS, 0.9);
    assert.equal(MIN_CHALLENGE_LEGS, 10);
  });

  it("rejects candidates below 90% consensus", () => {
    const low = makeCandidates(12, 0.85, 1.25);
    const p = buildChallengeProposal(low, { seed: 1 });
    assert.equal(p, null);
  });

  it("returns null when fewer than 10 independent teams exist at >=90%", () => {
    const nine = makeCandidates(9, 0.94, 1.12);
    assert.equal(buildChallengeProposal(nine, { seed: 1 }), null);
  });

  it("rejects duplicate teams from appearing twice in the same multi", () => {
    const dups = makeCandidates(10, 0.93, 1.15);
    dups[9] = {
      ...dups[9],
      matchId: "other-match-id",
      match: "Equipa1A vs OutroRival",
    };
    assert.equal(buildChallengeProposal(dups, { seed: 1 }), null);
  });

  it("builds a >=10-team multipla with kelly fields and >=90% consensus on every leg", () => {
    const pool = makeCandidates(16, 0.93, 1.12);
    const p = buildChallengeProposal(pool, { seed: 3, minLegs: 10, maxLegs: 14 });
    assert.ok(p);
    assert.equal(p!.kind, "multipla");
    assert.equal(p!.legs.length, 14);
    assert.ok(p!.legs.length >= 10);
    assert.ok(p!.minConsensus >= 0.9);
    assert.ok(p!.legs.every((l) => l.consensusPct >= 0.9));
    assert.ok((p!.kellyQuarter ?? 0) >= 0);
    assert.ok(p!.suggestedStakePct !== undefined);
  });

  it("supports >10 legs and keeps >=10 legs even when excludeIds overlaps", () => {
    const pool = makeCandidates(13, 0.92, 1.14);
    const first = buildChallengeProposal(pool, { seed: 1, minLegs: 10, maxLegs: 10 })!;
    assert.equal(first.legs.length, 10);

    const regen = buildChallengeProposal(pool, {
      seed: 7,
      minLegs: 10,
      maxLegs: 12,
      excludeIds: first.legs.map((l) => l.id),
    });
    assert.ok(regen);
    assert.ok(regen!.legs.length >= 10);
    assert.ok(regen!.minConsensus >= 0.9);
  });

  it("computeStakeUnits kelly less than bank", () => {
    const pool = makeCandidates(10, 0.95, 1.2);
    const p = buildChallengeProposal(pool, { seed: 0, minLegs: 10, maxLegs: 10 })!;
    const stake = computeStakeUnits(100, p, "kelly", 0.25);
    assert.ok(stake > 0);
    assert.ok(stake <= 100);
  });

  it("computeStakeUnits allin equals bank", () => {
    const pool = makeCandidates(10, 0.95, 1.2);
    const p = buildChallengeProposal(pool, { seed: 0, minLegs: 10, maxLegs: 10 })!;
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
        match: "a vs x",
        league: "l",
        market: "1",
        selection: "a",
        odds: 1.5,
        consensusPct: 0.92,
        probability: 0.9,
      },
      {
        id: "2",
        sport: "tennis",
        matchId: "m2",
        match: "b vs y",
        league: "l",
        market: "ML",
        selection: "b",
        odds: 1.4,
        consensusPct: 0.91,
        probability: 0.9,
      },
    ];
    assert.ok(Math.abs(jointProbabilityFromLegs(legs) - 0.81) < 1e-9);
  });
});
