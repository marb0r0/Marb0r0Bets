import test from "node:test";
import assert from "node:assert/strict";
import { placeTipStakeWithPortfolio } from "./place-tip-stake.ts";
import { setBankrollAmount, saveBankrollBets } from "./bankroll.ts";

function mem() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
  };
}

test("placeTipStakeWithPortfolio blocks when league open limit hit", () => {
  const storage = mem();
  setBankrollAmount(storage, 1000);
  saveBankrollBets(storage, [
    {
      id: "1",
      matchId: "m1",
      match: "A vs B",
      market: "1",
      selection: "A",
      odds: 1.8,
      stake: 10,
      stakePct: 0.01,
      placedAt: new Date().toISOString(),
      status: "open",
      league: "Serie A",
      kickoff: "2026-12-20T20:00:00Z",
    },
    {
      id: "2",
      matchId: "m2",
      match: "C vs D",
      market: "1",
      selection: "C",
      odds: 1.8,
      stake: 10,
      stakePct: 0.01,
      placedAt: new Date().toISOString(),
      status: "open",
      league: "Serie A",
      kickoff: "2026-12-20T18:00:00Z",
    },
    {
      id: "3",
      matchId: "m3",
      match: "E vs F",
      market: "1",
      selection: "E",
      odds: 1.8,
      stake: 10,
      stakePct: 0.01,
      placedAt: new Date().toISOString(),
      status: "open",
      league: "Serie A",
      kickoff: "2026-12-20T16:00:00Z",
    },
  ]);
  const result = placeTipStakeWithPortfolio(storage, {
    matchId: "m4",
    match: "G vs H",
    market: "1",
    selection: "G",
    odds: 1.9,
    stakePct: 0.01,
    league: "Serie A",
    kickoff: "2026-12-20T21:00:00Z",
  });
  assert.equal(result.ok, false);
  assert.match(result.message, /tips abertas|portefólio|liga/i);
});
