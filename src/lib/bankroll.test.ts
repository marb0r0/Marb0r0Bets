import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultBankroll,
  getExposureStatus,
  loadBankroll,
  placeTipStake,
  registerStake,
  releaseStake,
  setBankrollAmount,
  settleBankrollBet,
} from "./bankroll.ts";

function mem(initial: Record<string, string> = {}) {
  const store = { ...initial };
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    _store: store,
  };
}

test("defaultBankroll has positive bankroll and zero exposure", () => {
  const d = defaultBankroll(500);
  assert.equal(d.bankroll, 500);
  assert.equal(d.openExposure, 0);
  assert.equal(d.dailyStaked, 0);
});

test("loadBankroll recovers from corrupt JSON", () => {
  const s = mem({ "marb0ro-bets:bankroll:v1": "{not-json" });
  const snap = loadBankroll(s);
  assert.ok(snap.bankroll > 0);
});

test("loadBankroll rejects non-positive bankroll", () => {
  const s = mem({
    "marb0ro-bets:bankroll:v1": JSON.stringify({ bankroll: -10, dailyStaked: 0, dailyDate: "2099-01-01", openExposure: 0 }),
  });
  const snap = loadBankroll(s);
  assert.ok(snap.bankroll > 0);
});

test("setBankrollAmount throws on invalid", () => {
  const s = mem();
  assert.throws(() => setBankrollAmount(s, 0), TypeError);
  assert.throws(() => setBankrollAmount(s, Number.NaN), TypeError);
});

test("registerStake rejects non-positive stake", () => {
  const s = mem();
  assert.throws(() => registerStake(s, 0), TypeError);
  assert.throws(() => registerStake(s, -5), TypeError);
});

test("registerStake increases daily and open exposure", () => {
  const s = mem();
  setBankrollAmount(s, 1000);
  const next = registerStake(s, 25);
  assert.equal(next.dailyStaked, 25);
  assert.equal(next.openExposure, 25);
});

test("releaseStake applies pnl and reduces exposure", () => {
  const s = mem();
  setBankrollAmount(s, 1000);
  registerStake(s, 20);
  const next = releaseStake(s, 20, 30);
  assert.equal(next.bankroll, 1030);
  assert.equal(next.openExposure, 0);
});

test("placeTipStake rejects when exposure exhausted", () => {
  const s = mem();
  setBankrollAmount(s, 100);
  // max daily typically ~5% => 5€; burn it
  registerStake(s, 5);
  const res = placeTipStake(s, {
    matchId: "m1",
    match: "A vs B",
    market: "1",
    selection: "A",
    odds: 1.9,
    stakePct: 0.02,
    grade: "A",
  });
  assert.equal(res.ok, false);
});

test("placeTipStake succeeds within limits and blocks duplicate tipId", () => {
  const s = mem();
  setBankrollAmount(s, 1000);
  const res = placeTipStake(s, {
    tipId: "tip:m1:1",
    matchId: "m1",
    match: "A vs B",
    market: "1",
    selection: "A",
    odds: 1.9,
    stakePct: 0.01,
    grade: "A+",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.ok(res.stake > 0);
    assert.ok(res.snap.openExposure >= res.stake);
  }
  const dup = placeTipStake(s, {
    tipId: "tip:m1:1",
    matchId: "m1",
    match: "A vs B",
    market: "1",
    selection: "A",
    odds: 1.9,
    stakePct: 0.01,
  });
  assert.equal(dup.ok, false);
});

test("placeTipStake rejects zero stakePct", () => {
  const s = mem();
  setBankrollAmount(s, 1000);
  const res = placeTipStake(s, {
    matchId: "m1",
    match: "A vs B",
    market: "1",
    selection: "A",
    odds: 1.9,
    stakePct: 0,
  });
  assert.equal(res.ok, false);
});

test("settleBankrollBet won increases bankroll", () => {
  const s = mem();
  setBankrollAmount(s, 1000);
  const res = placeTipStake(s, {
    tipId: "tip:win",
    matchId: "m2",
    match: "C vs D",
    market: "2",
    selection: "D",
    odds: 2.0,
    stakePct: 0.01,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const after = settleBankrollBet(s, res.bet.id, "won");
  assert.ok(after.bankroll > 1000);
  assert.equal(after.openExposure, 0);
});

test("getExposureStatus reports canBet false when drained", () => {
  const s = mem();
  setBankrollAmount(s, 100);
  const status0 = getExposureStatus(s);
  assert.equal(status0.canBet, true);
  registerStake(s, status0.dailyRemaining);
  const status1 = getExposureStatus(s);
  assert.equal(status1.canBet, false);
});
