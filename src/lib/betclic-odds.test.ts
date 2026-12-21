import assert from "node:assert/strict";
import test from "node:test";
import { betclicMargin, betclicReference, evaluateBetclicOdd, loadBetclicOdds, parseOdd, saveBetclicOdd } from "./betclic-odds.ts";

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

test("parses Portuguese decimals and rejects anything that is not an odd", () => {
  assert.equal(parseOdd("1,85"), 1.85);
  assert.equal(parseOdd(" 2.10 "), 2.1);
  for (const bad of ["", "1", "0,9", "abc", "1,8,5", "-2", "1e3"]) assert.equal(parseOdd(bad), null);
});

test("stores odds per match, removes cleared ones and drops old entries", () => {
  const storage = memory();
  const t0 = Date.parse("2026-12-01T10:00:00Z");
  saveBetclicOdd(storage, "old", "home", 2, t0);
  saveBetclicOdd(storage, "m1", "home", 1.9, t0 + 20 * 86_400_000);
  assert.equal(loadBetclicOdds(storage, "old"), null);
  assert.equal(loadBetclicOdds(storage, "m1")?.home, 1.9);
  assert.equal(saveBetclicOdd(storage, "m1", "home", null, t0 + 20 * 86_400_000), null);
  assert.equal(loadBetclicOdds(storage, "m1"), null);
});

test("compares with the vig-free market and only falls back to the model without market odds", () => {
  const modelRaw = { home: 0.7, draw: 0.2, away: 0.1 };
  const market = betclicReference({ modelRaw, consensus: { fairMarket: { home: 0.5, draw: 0.3, away: 0.2 } } as never });
  assert.equal(market.source, "market");
  assert.equal(evaluateBetclicOdd(market.probabilities.home, 2.1)?.level, "above");
  assert.equal(evaluateBetclicOdd(market.probabilities.home, 2.0)?.level, "level");
  assert.equal(evaluateBetclicOdd(market.probabilities.home, 1.85)?.level, "below");
  assert.equal(betclicReference({ modelRaw, consensus: null }).source, "model");
  assert.equal(evaluateBetclicOdd(0, 2), null);
});

test("margin needs the three odds", () => {
  assert.equal(betclicMargin({ home: 2, draw: 3, updatedAt: "" }), null);
  assert.ok(Math.abs((betclicMargin({ home: 2, draw: 4, away: 4, updatedAt: "" }) ?? 1) - 0) < 1e-9);
});
