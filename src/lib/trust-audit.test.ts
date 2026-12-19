import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBenjaminiHochberg,
  assessFeedFreshness,
  createForecastProvenanceSnapshot,
  detectModelDegradation,
  hashConfigDeterministic,
  isLimitIncreaseRequiringConfirmation,
  reconcileBankrollLedger,
  RESPONSIBLE_GAMING_RESOURCES,
  validateMatchSnapshot,
} from "./trust-audit.ts";
import {
  getNotifyCategoryPrefs,
  setNotifyCategoryEnabled,
} from "./app-notifications.ts";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

test("assessFeedFreshness differentiates fresh, aging, stale, and missing timestamps", () => {
  const now = 1_700_000_000_000;
  assert.equal(assessFeedFreshness(null, "in", "football", now).status, "missing");
  assert.equal(assessFeedFreshness(null, "in", "football", now).allowLiveSignals, false);

  const fresh = assessFeedFreshness(now - 20_000, "in", "football", now);
  assert.equal(fresh.status, "fresh");
  assert.equal(fresh.allowLiveSignals, true);

  const aging = assessFeedFreshness(now - 90_000, "in", "football", now);
  assert.equal(aging.status, "aging");
  assert.equal(aging.allowLiveSignals, false);

  const stale = assessFeedFreshness(now - 300_000, "in", "football", now);
  assert.equal(stale.status, "stale");
  assert.equal(stale.allowLiveSignals, false);
});

test("validateMatchSnapshot rejects negative scores, bad odds, and contradictory states", () => {
  const ok = validateMatchSnapshot({
    id: "evt-1",
    phase: "in",
    kickoff: "2026-12-19T12:00:00Z",
    homeScore: 1,
    awayScore: 0,
    odds: { home: 1.8, draw: 3.4, away: 4.5 },
  });
  assert.equal(ok.valid, true);

  const bad = validateMatchSnapshot({
    id: "",
    phase: "pre",
    kickoff: "invalid-date",
    homeScore: -1,
    awayScore: 2,
    odds: { home: 1.0, draw: 3.2, away: 9999 },
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.issues.length >= 4);

  const postIncomplete = validateMatchSnapshot({
    id: "evt-2",
    phase: "post",
    kickoff: "2026-12-19T12:00:00Z",
    homeScore: 2,
    awayScore: null,
  });
  assert.equal(postIncomplete.valid, false);
});

test("createForecastProvenanceSnapshot enforces pre-kickoff anti-leakage and immutability", () => {
  const rejected = createForecastProvenanceSnapshot({
    matchId: "m-1",
    market: "1X2",
    modelVersion: "dc-v3",
    params: { rho: -0.1 },
    probabilities: [0.5, 0.25, 0.25],
    capturedAtIso: "2026-12-19T15:01:00Z",
    kickoffIso: "2026-12-19T15:00:00Z",
    source: "espn",
    tier: "elegivel",
  });
  assert.equal(rejected.ok, false);

  const unnormalized = createForecastProvenanceSnapshot({
    matchId: "m-1",
    market: "1X2",
    modelVersion: "dc-v3",
    params: { rho: -0.1 },
    probabilities: [0.7, 0.3, 0.2],
    capturedAtIso: "2026-12-19T14:00:00Z",
    kickoffIso: "2026-12-19T15:00:00Z",
    source: "espn",
    tier: "validada",
  });
  assert.equal(unnormalized.ok, false);

  const created = createForecastProvenanceSnapshot({
    matchId: "m-1",
    market: "1X2",
    modelVersion: "dc-v3",
    params: { rho: -0.1, decay: 0.002 },
    probabilities: [0.5, 0.25, 0.25],
    capturedAtIso: "2026-12-19T14:00:00Z",
    kickoffIso: "2026-12-19T15:00:00Z",
    source: "espn",
    tier: "validada",
  });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(Object.isFrozen(created.snapshot), true);
    assert.equal(Object.isFrozen(created.snapshot.probabilities), true);
    assert.equal(created.snapshot.paramsHash, hashConfigDeterministic({ rho: -0.1, decay: 0.002 }));
  }
});

test("reconcileBankrollLedger detects exposure mismatch and computes drawdown/P&L", () => {
  const reconciled = reconcileBankrollLedger({
    bankroll: 920,
    peakBankroll: 1000,
    openExposure: 30,
    bets: [
      { stake: 15, status: "open" },
      { stake: 15, status: "open" },
      { stake: 20, status: "lost", pnl: -20 },
      { stake: 20, status: "won", pnl: 18 },
    ],
  });
  assert.equal(reconciled.isReconciled, true);
  assert.equal(reconciled.computedOpenExposure, 30);
  assert.equal(reconciled.availableBalance, 890);
  assert.equal(reconciled.realizedPnl, -2);
  assert.equal(reconciled.drawdownEur, 80);
  assert.ok(Math.abs(reconciled.drawdownPct - 0.08) < 1e-9);

  const mismatch = reconcileBankrollLedger({
    bankroll: 1000,
    peakBankroll: 1000,
    openExposure: 50,
    bets: [{ stake: 15, status: "open" }],
  });
  assert.equal(mismatch.isReconciled, false);
  assert.equal(mismatch.exposureDiscrepancyEur, 35);
});

test("applyBenjaminiHochberg controls FDR across multiple market tests", () => {
  const res = applyBenjaminiHochberg([
    { id: "m1", pValue: 0.005 },
    { id: "m2", pValue: 0.03 },
    { id: "m3", pValue: 0.04 },
    { id: "m4", pValue: 0.5 },
  ], 0.05);
  assert.equal(res[0].id, "m1");
  assert.equal(res[0].significant, true);
  assert.equal(res[3].significant, false);
  assert.ok(res[1].adjustedPValue >= res[0].adjustedPValue);
});

test("detectModelDegradation stays calm on small samples and flags severe Brier drift", () => {
  assert.equal(detectModelDegradation(0.3, 0.2, 15).degraded, false);
  assert.equal(detectModelDegradation(0.22, 0.2, 40).recommendation, "reduzir_stake");
  assert.equal(detectModelDegradation(0.25, 0.2, 60).recommendation, "suspender");
  assert.equal(detectModelDegradation(0.205, 0.2, 80).recommendation, "manter");
});

test("responsible gaming helpers and per-category notifications work cleanly", () => {
  assert.ok(RESPONSIBLE_GAMING_RESOURCES.length >= 2);
  assert.equal(isLimitIncreaseRequiringConfirmation(1000, 1200), true);
  assert.equal(isLimitIncreaseRequiringConfirmation(1000, 900), false);

  const storage = makeMemoryStorage();
  assert.equal(getNotifyCategoryPrefs(storage).tips, true);
  setNotifyCategoryEnabled("tips", false, storage);
  assert.equal(getNotifyCategoryPrefs(storage).tips, false);
  assert.equal(getNotifyCategoryPrefs(storage).consensus, true);
});
