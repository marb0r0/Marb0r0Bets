import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptCurrentProposal,
  autoSettleChallengeEntries,
  buildChallengeProposal,
  computeStakeUnits,
  evaluateProposalFairStats,
  kellyFraction,
  jointProbabilityFromLegs,
  loadChallengeHistory,
  loadChallengeState,
  MIN_CHALLENGE_LEGS,
  MIN_CONSENSUS,
  resolveChallengeLegOutcome,
  setCurrentProposal,
  settleChallengeEntry,
  startChallenge,
  type ChallengeLeg,
  type RawChallengeCandidate,
} from "./challenge-1m.ts";

class MemStorage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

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

describe("jointProbabilityFromLegs & fair stats & auto-settle", () => {
  it("multiplies leg probs and computes fair combined odds + EV", () => {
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
    const stats = evaluateProposalFairStats({
      id: "p1",
      kind: "multipla",
      legs,
      combinedOdds: 2.1,
      minConsensus: 0.91,
      avgConsensus: 0.915,
      generatedAt: new Date().toISOString(),
      rationale: "test",
    });
    assert.ok(stats.fairCombinedOdds !== null && Math.abs(stats.fairCombinedOdds - 1.23) < 0.02);
    assert.ok(stats.expectedValue !== null && stats.expectedValue > 0.7);
  });

  it("auto-settles won with partial void-adjusted odds, lost immediately, and leaves pending open", () => {
    const storage = new MemStorage();
    startChallenge(storage, { stakeMode: "allin" });
    const pool = makeCandidates(10, 0.92, 1.15);
    const prop = buildChallengeProposal(pool, { seed: 1, minLegs: 10, maxLegs: 10 })!;
    setCurrentProposal(storage, prop, "ok");
    acceptCurrentProposal(storage);

    const pendingRes = autoSettleChallengeEntries(storage, {
      matches: [],
      multiSportEvents: [],
    });
    assert.equal(pendingRes.settledCount, 0);

    // Finish all legs: football 1X wins on draw, basketball ML ties -> void on 1 leg, wins on rest
    const matches = prop.legs
      .filter((l) => l.sport === "football")
      .map((l) => ({
        id: l.matchId,
        home: l.selection,
        away: "Rival",
        kickoff: "2026-11-30T19:00:00Z",
        phase: "post" as const,
        homeScore: 1,
        awayScore: 1,
      }));
    const msEvents = prop.legs
      .filter((l) => l.sport !== "football")
      .map((l, idx) => ({
        id: l.matchId,
        sport: l.sport,
        home: l.selection,
        away: "Rival",
        start: "2026-11-30T20:00:00Z",
        phase: "post" as const,
        homeScore: idx === 0 ? "90" : "102",
        awayScore: idx === 0 ? "90" : "95",
      }));

    const wonRes = autoSettleChallengeEntries(storage, { matches, multiSportEvents: msEvents });
    assert.equal(wonRes.settledCount, 1);
    assert.equal(wonRes.won, 1);
    const settledHist = loadChallengeHistory(storage);
    assert.equal(settledHist[0].status, "won");
    // 1 voided leg (1.15) means effective odds is 1.15^9 instead of 1.15^10
    assert.ok(settledHist[0].proposal.combinedOdds < prop.combinedOdds);
    assert.ok(loadChallengeState(storage).bankUnits > 1);

    // Next round: 1 lost football leg immediately marks entry as lost
    const prop2 = buildChallengeProposal(pool, { seed: 2, minLegs: 10, maxLegs: 10 })!;
    setCurrentProposal(storage, prop2, "p2");
    acceptCurrentProposal(storage);
    const lostMatches = [
      {
        id: prop2.legs.find((l) => l.sport === "football")!.matchId,
        home: "Equipa1A",
        away: "Equipa1B",
        kickoff: "2026-12-01T19:00:00Z",
        phase: "post" as const,
        homeScore: 0,
        awayScore: 2,
      },
    ];
    const lostRes = autoSettleChallengeEntries(storage, { matches: lostMatches });
    assert.equal(lostRes.settledCount, 1);
    assert.equal(lostRes.lost, 1);
  });

  it("settles concurrent Kelly entries incrementally without overwriting prior PnL and guards concurrent all-in", () => {
    const storage = new MemStorage();
    const initial = startChallenge(storage, { stakeMode: "kelly" });
    const startBank = initial.bankUnits;
    const pool = makeCandidates(10, 0.93, 1.15);
    const prop1 = buildChallengeProposal(pool, { seed: 10, minLegs: 10, maxLegs: 10 })!;
    const prop2 = buildChallengeProposal(pool, { seed: 20, minLegs: 10, maxLegs: 10 })!;

    setCurrentProposal(storage, prop1, "p1");
    const acc1 = acceptCurrentProposal(storage);
    assert.ok(acc1.entry);

    setCurrentProposal(storage, prop2, "p2");
    const acc2 = acceptCurrentProposal(storage);
    assert.ok(acc2.entry);

    const s1 = settleChallengeEntry(storage, acc1.entry!.id, "won");
    const gain1 = acc1.entry!.stakeUnits * (acc1.entry!.proposal.combinedOdds - 1);
    assert.ok(Math.abs(s1.bankUnits - (startBank + gain1)) < 1e-6);

    const s2 = settleChallengeEntry(storage, acc2.entry!.id, "lost");
    assert.ok(Math.abs(s2.bankUnits - (startBank + gain1 - acc2.entry!.stakeUnits)) < 1e-6);

    // Concurrent void on a 3rd entry must not revert bankUnits to bankBefore
    const prop3 = buildChallengeProposal(pool, { seed: 30, minLegs: 10, maxLegs: 10 })!;
    setCurrentProposal(storage, prop3, "p3");
    const acc3 = acceptCurrentProposal(storage);
    const s3 = settleChallengeEntry(storage, acc3.entry!.id, "void");
    assert.ok(Math.abs(s3.bankUnits - s2.bankUnits) < 1e-6);

    // All-in guard: cannot accept second open all-in while first is still accepted
    const storageAllin = new MemStorage();
    startChallenge(storageAllin, { stakeMode: "allin" });
    setCurrentProposal(storageAllin, prop1, "a1");
    const firstAllin = acceptCurrentProposal(storageAllin);
    assert.ok(firstAllin.entry);
    setCurrentProposal(storageAllin, prop2, "a2");
    const blockedAllin = acceptCurrentProposal(storageAllin);
    assert.equal(blockedAllin.entry, null);
  });

  it("resolves DNB void and (ESPN) suffixed markets on challenge football legs", () => {
    const legDnb: ChallengeLeg = {
      id: "dnb-1",
      sport: "football",
      matchId: "m-dnb",
      match: "Porto vs Benfica",
      league: "Liga Portugal",
      market: "Casa 0.0 (DNB)",
      selection: "Porto",
      odds: 1.5,
      consensusPct: 0.91,
      probability: 0.72,
    };
    const legEspn: ChallengeLeg = {
      ...legDnb,
      id: "espn-1",
      market: "Over 1,5 (ESPN)",
      selection: "Mais de 1,5",
    };
    const sources = {
      matches: [
        {
          id: "m-dnb",
          home: "Porto",
          away: "Benfica",
          kickoff: "2026-12-01T20:00:00Z",
          phase: "post" as const,
          homeScore: 1,
          awayScore: 1,
        },
      ],
    };
    assert.equal(resolveChallengeLegOutcome(legDnb, sources), "void");
    assert.equal(resolveChallengeLegOutcome(legEspn, sources), "won");
  });
});

