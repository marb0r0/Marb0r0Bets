import assert from "node:assert/strict";
import test from "node:test";
import { fairChance, priceKey, readLivePrices, readPrices } from "../src/lib/casas.ts";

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

test("o handicap de fora lê-se bem nas duas escritas", () => {
  const book = (away: string, other: string) => [{ name: "Betano", bets: [{ name: "Asian Handicap", values: [{ value: "Home -5.5", odd: "1.9" }, { value: away, odd: "1.9" }, { value: "Home -11.5", odd: "3.8" }, { value: other, odd: "1.24" }] }] }];
  const normal = readPrices("basketball", book("Away +5.5", "Away +11.5"), ""), mirrored = readPrices("basketball", book("Away -5.5", "Away -11.5"), "");
  assert.deepEqual(normal.precos, mirrored.precos);
  assert.equal(mirrored.precos["h2:11.5"][0][1], 1.24);
  const lone = readPrices("basketball", [{ name: "Betano", bets: [{ name: "Asian Handicap", values: [{ value: "Away +5.5", odd: "4" }] }] }], "");
  assert.equal(lone.precos["h2:5.5"], undefined);
});

test("a hipótese das casas sem a margem, em cada tipo de aposta", () => {
  const table = readPrices("football", [{ name: "Betano", bets: [
    { name: "Match Winner", values: [{ value: "Home", odd: "1.80" }, { value: "Draw", odd: "3.60" }, { value: "Away", odd: "4.50" }] },
    { name: "Both Teams Score", values: [{ value: "Yes", odd: "1.85" }, { value: "No", odd: "1.85" }] },
    { name: "Total - Home", values: [{ value: "Over 0.5", odd: "1.20" }, { value: "Under 0.5", odd: "4.33" }] },
    { name: "Goals Over/Under", values: [{ value: "Over 2.5", odd: "1.90" }] },
  ] }], "2026-12-27T19:30:00Z");
  const [h, d, a] = ["1", "X", "2"].map((k) => fairChance(table, k)!);
  assert.ok(Math.abs(h + d + a - 1) < 1e-6 && h > 0.5 && h < 0.56);
  assert.ok(Math.abs(fairChance(table, "1X")! - h - d) < 1e-9);
  assert.ok(Math.abs(fairChance(table, "btts:nao")! - 0.5) < 1e-6);
  assert.ok(fairChance(table, "t1-over:0.5")! > 0.76);
  assert.equal(fairChance(table, "over:2.5"), null, "sem o outro lado não se sabe a margem");
  const two = readPrices("football", [{ name: "Betano", bets: [{ name: "Match Winner", values: [{ value: "Home", odd: "1.80" }, { value: "Away", odd: "4.50" }] }] }], "2026-12-27T19:30:00Z");
  assert.equal(fairChance(two, "1"), null, "no futebol, sem o empate as contas ficavam altas demais");
  assert.ok(fairChance(two, "1", false)! > 0.6);
});
