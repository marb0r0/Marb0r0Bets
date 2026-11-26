import test from "node:test";
import assert from "node:assert/strict";
import { BANKROLL_BETS_KEY, BANKROLL_KEY, BANKROLL_SETTLEMENT_JOURNAL_KEY, defaultBankroll, loadBankroll, loadBankrollBets, placeTipStake, saveBankroll, settleBankrollBet } from "./bankroll.ts";
import { TIPSTER_STRICT } from "./tipster-engine.ts";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

test("placeTipStake rejects a stake that exceeds the remaining weekly limit", () => {
  const storage = new MemoryStorage();
  const initial = defaultBankroll(1000);
  saveBankroll(storage, { ...initial, weeklyStaked: 230 });

  const result = placeTipStake(storage, {
    matchId: "weekly-limit-match",
    match: "Home vs Away",
    market: "1X2",
    selection: "Home",
    odds: 2,
    stakePct: 0.02,
    probability: 0.6,
  }, TIPSTER_STRICT);

  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /restante semanal/);
});


test("loadBankroll clamps negative daily and weekly stakes to zero", () => {
  const storage = new MemoryStorage();
  const initial = defaultBankroll(1000);
  storage.setItem(BANKROLL_KEY, JSON.stringify({
    ...initial,
    dailyStaked: -500,
    weeklyStaked: -900,
  }));

  const loaded = loadBankroll(storage);
  assert.equal(loaded.dailyStaked, 0);
  assert.equal(loaded.weeklyStaked, 0);
});


test("settleBankrollBet does not change bankroll when bet status cannot be persisted", () => {
  class FailingBetStorage extends MemoryStorage {
    failBetWrites = false;
    setItem(key: string, value: string) {
      if (this.failBetWrites && key === BANKROLL_BETS_KEY) throw new Error("storage unavailable");
      super.setItem(key, value);
    }
  }

  const storage = new FailingBetStorage();
  const initial = defaultBankroll(1000);
  saveBankroll(storage, { ...initial, openExposure: 50 });
  storage.setItem(BANKROLL_BETS_KEY, JSON.stringify([{
    id: "settlement-storage-failure",
    matchId: "match-1",
    match: "Home vs Away",
    market: "1X2",
    selection: "Home",
    odds: 2,
    stake: 50,
    stakePct: 0.05,
    placedAt: new Date().toISOString(),
    status: "open",
  }]));
  storage.failBetWrites = true;

  const result = settleBankrollBet(storage, "settlement-storage-failure", "won");
  assert.equal(result.bankroll, 1000);
  assert.equal(result.openExposure, 50);
  assert.equal(loadBankrollBets(storage)[0]?.status, "open");
});


test("loadBankrollBets rejects invalid stakes, odds and statuses", () => {
  const storage = new MemoryStorage();
  storage.setItem(BANKROLL_BETS_KEY, JSON.stringify([
    { id: "negative", stake: -10, odds: 2, status: "open" },
    { id: "zero", stake: 0, odds: 2, status: "open" },
    { id: "bad-odds", stake: 10, odds: 1, status: "open" },
    { id: "bad-status", stake: 10, odds: 2, status: "pending" },
    { id: "blank-id", stake: 10, odds: 2, status: "open" },
    { id: "valid", stake: 10, odds: 2, status: "open" },
  ]));

  assert.deepEqual(loadBankrollBets(storage).map((bet) => bet.id), ["valid"]);
});


test("settlement journal recovers a crash after bet status write and applies P&L once", () => {
  class CrashAfterBetWriteStorage extends MemoryStorage {
    failBankrollWrite = false;
    setItem(key: string, value: string) {
      if (this.failBankrollWrite && key === BANKROLL_KEY) throw new Error("simulated crash");
      super.setItem(key, value);
    }
  }
  const storage = new CrashAfterBetWriteStorage();
  saveBankroll(storage, { ...defaultBankroll(1000), openExposure: 40 });
  storage.setItem(BANKROLL_BETS_KEY, JSON.stringify([{
    id: "recover-won", matchId: "m1", match: "A vs B", market: "1X2",
    selection: "A", odds: 2, stake: 40, stakePct: 0.04,
    placedAt: new Date().toISOString(), status: "open",
  }]));
  storage.failBankrollWrite = true;
  const interrupted = settleBankrollBet(storage, "recover-won", "won");
  assert.equal(interrupted.bankroll, 1000);
  assert.ok(storage.getItem(BANKROLL_SETTLEMENT_JOURNAL_KEY));
  storage.failBankrollWrite = false;
  const recovered = loadBankroll(storage);
  assert.equal(recovered.bankroll, 1040);
  assert.equal(recovered.openExposure, 0);
  assert.equal(loadBankrollBets(storage)[0]?.status, "won");
  assert.equal(storage.getItem(BANKROLL_SETTLEMENT_JOURNAL_KEY), "");
  assert.equal(loadBankroll(storage).bankroll, 1040);
});

test("settlement journal repairs a crash before the bet status write", () => {
  class CrashOnFirstBetWriteStorage extends MemoryStorage {
    failBetWrites = false;
    setItem(key: string, value: string) {
      if (this.failBetWrites && key === BANKROLL_BETS_KEY) throw new Error("simulated crash");
      super.setItem(key, value);
    }
  }
  const storage = new CrashOnFirstBetWriteStorage();
  saveBankroll(storage, { ...defaultBankroll(1000), openExposure: 25 });
  storage.setItem(BANKROLL_BETS_KEY, JSON.stringify([{
    id: "recover-lost", matchId: "m2", match: "C vs D", market: "1X2",
    selection: "D", odds: 2, stake: 25, stakePct: 0.025,
    placedAt: new Date().toISOString(), status: "open",
  }]));
  storage.setItem(BANKROLL_SETTLEMENT_JOURNAL_KEY, JSON.stringify({
    betId: "recover-lost", outcome: "lost", stake: 25, pnl: -25,
  }));
  storage.failBetWrites = true;
  assert.equal(loadBankroll(storage).bankroll, 1000);
  storage.failBetWrites = false;
  assert.equal(loadBankrollBets(storage)[0]?.status, "lost");
  assert.equal(loadBankroll(storage).bankroll, 975);
  assert.equal(loadBankroll(storage).openExposure, 0);
});
