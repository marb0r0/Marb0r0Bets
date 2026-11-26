import test from "node:test";
import assert from "node:assert/strict";
import { defaultBankroll, placeTipStake, saveBankroll } from "./bankroll.ts";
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


test("loadBankroll clamps negative daily and weekly stakes to zero", async () => {
  const { BANKROLL_KEY, loadBankroll } = await import("./bankroll.ts");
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
