import test from "node:test";
import assert from "node:assert/strict";
import { getMarketDegradationAlerts } from "./calibration.ts";

const settled = (league, kickoff, probability, outcome, market = "Over 2,5") => ({
  league, kickoff, markets: { [market]: { probability, outcome } }
});

test("detects deterioration only when both Brier and Log Loss worsen", () => {
  const records = [
    settled("Liga A", "2026-01-01", 0.9, true),
    settled("Liga A", "2026-01-02", 0.9, true),
    settled("Liga A", "2026-01-03", 0.9, false),
    settled("Liga A", "2026-01-04", 0.9, false)
  ];
  const [alert] = getMarketDegradationAlerts(records, {
    windowSize: 2, minimumSample: 2, brierIncrease: 0.1, logLossIncrease: 0.1
  });
  assert.equal(alert.degraded, true);
  assert.ok(alert.brierDelta > 0.7);
  assert.ok(alert.logLossDelta > 2);
  assert.equal(alert.previousObservations, 2);
  assert.equal(alert.recentObservations, 2);
});

test("does not flag a market when only one metric crosses its threshold", () => {
  const records = [
    settled("Liga A", "2026-01-01", 0.9, true),
    settled("Liga A", "2026-01-02", 0.9, true),
    settled("Liga A", "2026-01-03", 0.9, false),
    settled("Liga A", "2026-01-04", 0.9, false)
  ];
  const [alert] = getMarketDegradationAlerts(records, {
    windowSize: 2, minimumSample: 2, brierIncrease: 0.1, logLossIncrease: 3
  });
  assert.equal(alert.degraded, false);
});

test("isolates competitions and markets and ignores unresolved or invalid entries", () => {
  const records = [
    settled("Liga A", "2026-01-01", 0.9, true, "BTTS"),
    settled("Liga A", "2026-01-02", 0.9, true, "BTTS"),
    settled("Liga A", "2026-01-03", 0.9, false, "BTTS"),
    settled("Liga A", "2026-01-04", 0.9, false, "BTTS"),
    settled("Liga B", "2026-01-01", 0.9, true, "BTTS"),
    settled("Liga B", "2026-01-02", 0.9, true, "BTTS"),
    settled("Liga B", "2026-01-03", 0.9, true, "BTTS"),
    settled("Liga B", "2026-01-04", 0.9, true, "BTTS"),
    { league: "Liga A", kickoff: "2026-01-05", markets: { BTTS: { probability: 0.9 } } },
    { league: "Liga A", kickoff: "2026-01-06", markets: { BTTS: { probability: 2, outcome: true } } },
    settled("Liga A", "invalid-date", 0.9, false, "BTTS")
  ];
  const alerts = getMarketDegradationAlerts(records, { windowSize: 2, minimumSample: 2 });
  assert.equal(alerts.length, 2);
  assert.equal(alerts.find(x => x.league === "Liga A")?.degraded, true);
  assert.equal(alerts.find(x => x.league === "Liga B")?.degraded, false);
});

test("requires both chronological windows to meet the sample minimum", () => {
  const records = [
    settled("Liga A", "2026-01-01", 0.9, true),
    settled("Liga A", "2026-01-02", 0.9, true),
    settled("Liga A", "2026-01-03", 0.9, false)
  ];
  assert.deepEqual(getMarketDegradationAlerts(records, { windowSize: 2, minimumSample: 2 }), []);
});

test("validates window and degradation thresholds", () => {
  assert.throws(() => getMarketDegradationAlerts([], { windowSize: 0 }), RangeError);
  assert.throws(() => getMarketDegradationAlerts([], { windowSize: 2, minimumSample: 3 }), RangeError);
  assert.throws(() => getMarketDegradationAlerts([], { brierIncrease: -0.1 }), RangeError);
});
