import assert from "node:assert/strict";
import test from "node:test";
import { MAX_STORED_RESULTS, loadHistoricalResults, mergeHistoricalResults } from "./historical-ledger.ts";
import { DISPOSABLE_BUDGET, DISPOSABLE_PREFIXES, guardedSetItem, trimDisposable } from "./storage-space.ts";

function fakeArea(limit: number) {
  const data = new Map<string, string>();
  const used = () => [...data].reduce((s, [k, v]) => s + k.length + v.length, 0);
  return {
    data, used,
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => void data.delete(k),
    write(k: string, v: string) {
      if (used() - (data.get(k)?.length ?? 0) + v.length + (data.has(k) ? 0 : k.length) > limit) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
  };
}
const copy = (savedAt: number, size: number) => JSON.stringify({ value: "a".repeat(size), savedAt });
const CACHE = DISPOSABLE_PREFIXES[0];

test("com o espaço cheio de cópias da ESPN, uma aposta grava-se na mesma", () => {
  const area = fakeArea(50_000);
  for (let i = 0; i < 10; i++) area.data.set(`${CACHE}${i}`, copy(i, 4_900));
  assert.throws(() => area.write("marb0ro-bets:bankroll-bets:v1", "x".repeat(5_000)));
  guardedSetItem(area, area.write, "marb0ro-bets:bankroll-bets:v1", "x".repeat(5_000));
  assert.equal(area.data.get("marb0ro-bets:bankroll-bets:v1")?.length, 5_000);
});

test("nunca apaga dados do utilizador e avisa se mesmo assim não couber", () => {
  const area = fakeArea(10_000);
  area.data.set("marb0ro-bets:bankroll:v1", "b".repeat(9_000));
  assert.throws(() => guardedSetItem(area, area.write, "outra", "x".repeat(5_000)));
  assert.equal(area.data.get("marb0ro-bets:bankroll:v1")?.length, 9_000);
});

test("as cópias temporárias respeitam o limite, saindo primeiro as mais antigas", () => {
  const area = fakeArea(5_000_000);
  for (let i = 0; i < 30; i++) guardedSetItem(area, area.write, `${CACHE}${i}`, copy(1_000 + i, 100_000));
  assert.ok(area.used() <= DISPOSABLE_BUDGET);
  assert.ok(area.data.has(`${CACHE}29`) && !area.data.has(`${CACHE}0`));
  guardedSetItem(area, area.write, `${CACHE}enorme`, copy(9_999, DISPOSABLE_BUDGET));
  assert.equal(area.data.has(`${CACHE}enorme`), false);
  assert.ok(trimDisposable(area, 0) > 0);
  assert.equal(area.data.size, 0);
});

test("o histórico de todas as ligas deixa espaço para as apostas", () => {
  const area = fakeArea(5_242_880);
  const storage = { getItem: area.getItem, setItem: (k: string, v: string) => guardedSetItem(area, area.write, k, v) };
  const start = Date.parse("2025-08-01T15:00Z");
  for (let league = 0; league < 30; league++) {
    mergeHistoricalResults(storage, Array.from({ length: 420 }, (_, i) => ({
      leagueId: `liga.${league}`, kickoff: new Date(start + i * 86_400_000).toISOString(), home: `Associação Desportiva Casa ${i}`, away: `Associação Desportiva Fora ${i}`,
      homeGoals: 1, awayGoals: 0, homeCorners: 10, awayCorners: 10, homeShotsOnTarget: 10, awayShotsOnTarget: 10, homeTotalShots: 20, awayTotalShots: 20, source: "Recolha automática",
    })));
  }
  const rows = loadHistoricalResults(storage);
  assert.equal(rows.length, MAX_STORED_RESULTS);
  assert.ok(area.used() + DISPOSABLE_BUDGET < 4_500_000, `usa ${area.used()}`);
  for (let league = 0; league < 30; league++) assert.ok(rows.filter((row) => row.leagueId === `liga.${league}`).length >= 150);
  assert.ok(rows.every((row) => row.id));
});
