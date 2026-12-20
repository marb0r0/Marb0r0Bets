import test from "node:test";
import assert from "node:assert/strict";
import {
  CALIBRATION_KEY,
  calibrateProbability,
  lineMovementAgent,
  supervisorTvdVeto,
  filterCorrelatedCandidates,
  newInformationScore,
  type SimpleStorage,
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

test("calibrateProbability usa Empirical Bayes suave sem saltos bruscos", () => {
  const makeStorage = (bins: Array<{ n: number; sumP: number; sumY: number }>): SimpleStorage => {
    const map = new Map<string, string>();
    map.set(
      CALIBRATION_KEY,
      JSON.stringify({ "Liga|1": { bins, updatedAt: "2026-12-20T00:00:00Z" } })
    );
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
  };

  // Bin 6 (0.60..0.69) with small sample n=8 and 100% wins should NOT jump wildly like old 60% weight
  const smallBins = Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 }));
  smallBins[6] = { n: 8, sumP: 5.0, sumY: 8 };
  const smallCal = calibrateProbability(makeStorage(smallBins), "Liga", "1", 0.62);
  // Prior strength = 20 => w = 8/28 = 0.2857 => ~0.7286 (strictly < 0.78, no noisy jump to 0.848)
  assert.ok(smallCal.probability > 0.62 && smallCal.probability < 0.78);

  // Large sample n=60 with 40% hits should pull raw=0.62 strongly toward 0.40
  const largeBins = Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 }));
  largeBins[6] = { n: 60, sumP: 37.2, sumY: 24 };
  const largeCal = calibrateProbability(makeStorage(largeBins), "Liga", "1", 0.62);
  assert.ok(largeCal.probability < 0.5);
  assert.ok(largeCal.probability > 0.4);

  // Extreme probability clamped cleanly inside [0.02, 0.98]
  const extremeBins = Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 }));
  extremeBins[9] = { n: 100, sumP: 95, sumY: 100 };
  const extremeCal = calibrateProbability(makeStorage(extremeBins), "Liga", "1", 0.99);
  assert.ok(extremeCal.probability <= 0.98 && extremeCal.probability >= 0.02);
});

