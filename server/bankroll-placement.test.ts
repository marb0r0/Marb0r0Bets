import test from "node:test";
import assert from "node:assert/strict";
import { applyBankrollPlacement, BankrollPlacementError } from "./bankroll-placement.ts";

const input = (id: string) => ({
  input: {
    tipId: id, matchId: `match-${id}`, match: "Casa vs Fora", market: "1X2",
    selection: "Casa", odds: 2, stakePct: 0.015, probability: 0.6,
  },
  initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
  timeZone: "Europe/Lisbon",
});

test("server placement reserves bankroll and writes bet + ledger in one workspace payload", () => {
  const result = applyBankrollPlacement({}, input("atomic-1"));
  assert.equal(result.stake, 15);
  assert.equal(result.snap.openExposure, 15);
  assert.equal(result.snap.dailyStaked, 15);
  assert.equal(result.snap.weeklyStaked, 15);
  assert.equal(result.payload.bankrollBets.length, 1);
  assert.equal(result.payload.betLedger.length, 1);
});

test("server placement recalculates limits from latest committed workspace", () => {
  let current: Record<string, any> = {};
  for (let i = 0; i < 4; i++) {
    const result = applyBankrollPlacement(current, input(`atomic-${i}`));
    current = result.payload;
  }
  assert.equal(current.bankroll.openExposure, 60);
  assert.equal(current.bankroll.dailyStaked, 60);
  assert.throws(
    () => applyBankrollPlacement(current, input("atomic-over-limit")),
    (error: unknown) => error instanceof BankrollPlacementError && error.status === 409,
  );
  assert.equal(current.bankrollBets.length, 4);
});

test("server placement rejects duplicate open tip IDs without changing workspace", () => {
  const first = applyBankrollPlacement({}, input("same-tip"));
  assert.throws(
    () => applyBankrollPlacement(first.payload, input("same-tip")),
    (error: unknown) => error instanceof BankrollPlacementError && error.code === "duplicate_bet",
  );
  assert.equal(first.payload.bankrollBets.length, 1);
});

test("server placement rejects stake above strict per-bet cap", () => {
  const body = input("too-large");
  body.input.stakePct = 0.02;
  assert.throws(
    () => applyBankrollPlacement({}, body),
    (error: unknown) => error instanceof BankrollPlacementError && error.code === "invalid_input",
  );
});

test("generic workspace sync cannot revert a server-committed bankroll or open bet", async () => {
  const { preserveCommittedBankroll } = await import("./bankroll-placement.ts");
  const committedBankroll = { bankroll: 1000, openExposure: 15, serverAtomicPlacementId: "server-placement" };
  const committedBets = [{ id: "server-placement", status: "open", stake: 15 }];
  const next = {
    bankroll: { bankroll: 1000, openExposure: 0, updatedAt: "2099-01-01T00:00:00.000Z" },
    bankrollBets: [{ id: "server-placement", status: "won", stake: 15 }],
  };
  preserveCommittedBankroll({ bankroll: committedBankroll, bankrollBets: committedBets }, next);
  assert.equal(next.bankroll, committedBankroll);
  assert.equal(next.bankrollBets, committedBets);
});

test("server placement enforces correlated per-event exposure cap across different markets", () => {
  const first = applyBankrollPlacement({}, {
    input: {
      tipId: "ev-1-a", matchId: "same-match", match: "Benfica vs Porto",
      market: "1X2", selection: "Benfica", odds: 2.1, stakePct: 0.015, probability: 0.56,
    },
    initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
    timeZone: "Europe/Lisbon",
  });
  const second = applyBankrollPlacement(first.payload, {
    input: {
      tipId: "ev-1-b", matchId: "same-match", match: "Benfica vs Porto",
      market: "Over 2,5", selection: "Mais de 2,5", odds: 1.9, stakePct: 0.015, probability: 0.58,
    },
    initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
    timeZone: "Europe/Lisbon",
  });
  assert.equal(second.payload.bankroll.openExposure, 30);
  assert.throws(
    () => applyBankrollPlacement(second.payload, {
      input: {
        tipId: "ev-1-c", matchId: "same-match", match: "Benfica vs Porto",
        market: "BTTS", selection: "Sim", odds: 1.85, stakePct: 0.01, probability: 0.59,
      },
      initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
      timeZone: "Europe/Lisbon",
    }),
    (error: unknown) => error instanceof BankrollPlacementError && error.code === "event_exposure_limit",
  );
});

test("server placement rejects duplicate open selection on same match even without tipId", () => {
  const first = applyBankrollPlacement({}, {
    input: {
      matchId: "dup-match", match: "A vs B", market: "1X2",
      selection: "A", odds: 2.0, stakePct: 0.01, probability: 0.55,
    },
    initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
    timeZone: "Europe/Lisbon",
  });
  assert.throws(
    () => applyBankrollPlacement(first.payload, {
      input: {
        matchId: "dup-match", match: "A vs B", market: "1x2",
        selection: "a", odds: 2.05, stakePct: 0.01, probability: 0.55,
      },
      initialBankroll: { bankroll: 1000, peakBankroll: 1000, dailyStaked: 0, weeklyStaked: 0, openExposure: 0 },
      timeZone: "Europe/Lisbon",
    }),
    (error: unknown) => error instanceof BankrollPlacementError && error.code === "duplicate_bet",
  );
});
