import test from "node:test";
import assert from "node:assert/strict";
import {
  lineMovementAgent,
  supervisorTvdVeto,
  filterCorrelatedCandidates,
  newInformationScore,
} from "./agent-evolution.ts";

test("lineMovementAgent deteta steam a favor",
  () => {
    const s = lineMovementAgent({ market: "1", openOdds: 2.1, closeOdds: 1.95 });
    assert.equal(s.steamSupport, true);
    assert.equal(s.vote, "1");
  }
);

test("lineMovementAgent deteta steam contra", () => {
  const s = lineMovementAgent({ market: "1", openOdds: 1.9, closeOdds: 2.05 });
  assert.equal(s.steamAgainst, true);
});

test("supervisor TVD abster com amostra curta", () => {
  const d = supervisorTvdVeto({
    model: { home: 0.7, draw: 0.2, away: 0.1 },
    market: { home: 0.4, draw: 0.3, away: 0.3 },
    historicalMatches: 8,
    consensusPct: 0.6,
  });
  assert.equal(d.decision, "abster");
});

test("filterCorrelatedCandidates limita por liga", () => {
  const out = filterCorrelatedCandidates(
    [
      { matchId: "a", league: "L1", kickoff: "2026-11-20T18:00:00Z", grade: "A", expectedValue: 0.1 },
      { matchId: "b", league: "L1", kickoff: "2026-11-20T20:00:00Z", grade: "A", expectedValue: 0.08 },
      { matchId: "c", league: "L2", kickoff: "2026-11-20T19:00:00Z", grade: "A", expectedValue: 0.09 },
    ],
    1
  );
  assert.equal(out.length, 2);
  assert.ok(out.some((x) => x.matchId === "a"));
  assert.ok(out.some((x) => x.matchId === "c"));
});

test("newInformationScore sobe com line move + injury", () => {
  const s = newInformationScore({
    lineMovePct: 0.05,
    injuryMaterial: true,
    contextFreshMinutes: 30,
    oddsStatic: false,
  });
  assert.ok(s.score >= 0.45);
  assert.equal(s.boostConfidence, true);
});
