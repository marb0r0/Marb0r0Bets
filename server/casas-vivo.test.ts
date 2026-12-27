import assert from "node:assert/strict";
import test from "node:test";
import { priceKey, readLivePrices, readPrices } from "../src/lib/casas.ts";

test("odds ao vivo: a linha vem à parte e o que está suspenso não conta", () => {
  const row = { teams: { home: { goals: 1 }, away: { goals: 0 } }, status: {}, odds: [
    { name: "Match Goals", values: [{ value: "Over", odd: "1.40", handicap: "1.5" }, { value: "Under", odd: "2.75", handicap: "1.5", suspended: true }] },
    { name: "Double Chance", values: [{ value: "Home or Draw", odd: "1.12", handicap: null }] },
    { name: "Home Team Goals", values: [{ value: "Over", odd: "1.9", handicap: "1.5" }] },
    { name: "Over/Under (1st Half)", values: [{ value: "Over", odd: "3", handicap: "1.5" }] }] };
  const { golos, precos } = readLivePrices(row);
  assert.deepEqual(golos, [1, 0]);
  assert.deepEqual(precos, { "over:1.5": 1.4, "1X": 1.12, "t1-over:1.5": 1.9 });
  assert.equal(priceKey({ market: "1X", title: "" }, "A", "B"), "1X");
  assert.deepEqual(readLivePrices({ ...row, status: { stopped: true } }).precos, {});
});
test("no hóquei só contam os mercados com prolongamento", () => {
  const table = (sport: "hockey" | "basketball") => JSON.stringify(readPrices(sport, [{ name: "Betano", bets: [{ name: "Over/Under", values: [{ value: "Over 5.5", odd: "1.8" }] }, { name: "Home/Away", values: [{ value: "Home", odd: "1.7" }] }] }], ""));
  assert.ok(!table("hockey").includes("over:5.5"));
  assert.ok(table("basketball").includes("over:5.5"));
  assert.ok(table("hockey").includes("1.7"));
});
