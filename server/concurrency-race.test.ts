import test from "node:test";
import assert from "node:assert/strict";
import { applyBankrollSettlement, BankrollSettlementError } from "./bankroll-settlement.ts";
import { applyBankrollPlacement, BankrollPlacementError } from "./bankroll-placement.ts";
import { createSessionToken, hasValidSession, hashPasswordScrypt, passwordMatches } from "./auth.ts";
import {
  mergeImmutableAgentSnapshots,
  type DailyAgentPredictionRecord,
} from "../src/lib/agent-learning.ts";

test("concurrent settlement + duplicate retry preserves exact bankroll balance with zero double-credit", () => {
  const initialState: Record<string, any> = {
    bankroll: {
      bankroll: 1000,
      peakBankroll: 1000,
      openExposure: 50,
    },
    bankrollBets: [
      {
        id: "bet-race-1",
        tipId: "tip-race-1",
        matchId: "m-race-1",
        match: "Benfica vs Porto",
        selection: "1",
        odds: 2.2,
        stake: 50,
        status: "open",
        placedAt: "2026-12-20T18:00:00Z",
      },
    ],
    betLedger: [{ id: "bet-race-1", odds: 2.2, status: "open" }],
    tipJournal: [{ id: "tip-race-1", odds: 2.2, outcome: "pending" }],
  };

  // First settlement succeeds (+60 PnL)
  const first = applyBankrollSettlement(initialState, {
    input: { betId: "bet-race-1", outcome: "won", closingOdds: 2.0 },
  });
  assert.equal(first.alreadySettled, false);
  assert.equal(first.pnl, 60);
  assert.equal(first.snap.bankroll, 1060);
  assert.equal(first.snap.openExposure, 0);

  // Simultaneous duplicate settlement with same outcome is strictly idempotent
  const retry = applyBankrollSettlement(first.payload, {
    input: { betId: "bet-race-1", outcome: "won", closingOdds: 2.0 },
  });
  assert.equal(retry.alreadySettled, true);
  assert.equal(retry.snap.bankroll, 1060);

  // Conflicting settlement outcome is rejected with 409
  assert.throws(
    () =>
      applyBankrollSettlement(first.payload, {
        input: { betId: "bet-race-1", outcome: "lost" },
      }),
    (err: unknown) =>
      err instanceof BankrollSettlementError && err.code === "already_settled" && err.status === 409
  );
});

test("live snapshot update arriving concurrently with pre-match record never overwrites immutable snapshot", () => {
  const pre: DailyAgentPredictionRecord = {
    id: "pre:m-1:v1",
    date: "2026-12-20",
    phase: "pre",
    matchId: "m-1",
    match: "Sporting vs Braga",
    league: "Primeira Liga",
    leagueId: "por.1",
    kickoff: "2026-12-20T20:00:00Z",
    capturedAt: "2026-12-20T18:00:00Z",
    market: "Resultado 1X2",
    selection: "1",
    category: "1x2",
    probability: 0.64,
    fairMarketProb: 0.58,
    odds: 1.82,
    action: "apostar",
    reliabilityScore: 80,
    votes: [],
    status: "pending",
  };

  // Tampered/updated version arriving from another tab with the SAME id
  const tamperedPre: DailyAgentPredictionRecord = {
    ...pre,
    probability: 0.99,
    odds: 1.1,
    capturedAt: "2026-12-20T19:59:00Z",
  };

  // Distinct live snapshot arriving during match
  const liveSnap: DailyAgentPredictionRecord = {
    ...pre,
    id: "live:m-1:min30",
    phase: "live",
    minute: 30,
    probability: 0.72,
    capturedAt: "2026-12-20T20:30:00Z",
  };

  const merged = mergeImmutableAgentSnapshots([pre], [tamperedPre, liveSnap], 4000);
  assert.equal(merged.length, 2);
  const keptPre = merged.find((r) => r.id === "pre:m-1:v1");
  assert.equal(keptPre?.probability, 0.64);
  assert.equal(keptPre?.odds, 1.82);
  assert.ok(merged.some((r) => r.id === "live:m-1:min30"));
});

test("duplicate placement guard blocks double-spend across tabs", () => {
  const baseState: Record<string, any> = {
    bankroll: {
      bankroll: 500,
      peakBankroll: 500,
      openExposure: 0,
    },
    bankrollBets: [],
    betLedger: [],
    tipJournal: [],
  };

  const input = {
    tipId: "tip-dup-1",
    matchId: "m-dup-1",
    match: "Arsenal vs Chelsea",
    league: "Premier League",
    market: "Resultado 1X2",
    selection: "1",
    odds: 1.95,
    stakePct: 0.01,
    probability: 0.58,
  };

  const first = applyBankrollPlacement(baseState, { input });
  assert.equal(first.snap.openExposure, 5);

  assert.throws(
    () => applyBankrollPlacement(first.payload, { input }),
    (err: unknown) =>
      err instanceof BankrollPlacementError && err.code === "duplicate_bet" && err.status === 409
  );
});

test("scrypt password hash verifies valid password and rejects invalid or malformed hashes", () => {
  const prevHash = process.env.APP_ACCESS_PASSWORD_HASH;
  const prevPass = process.env.APP_ACCESS_PASSWORD;
  try {
    delete process.env.APP_ACCESS_PASSWORD;
    process.env.APP_ACCESS_PASSWORD_HASH = hashPasswordScrypt("super-strong-passphrase-2026!");
    assert.equal(passwordMatches("super-strong-passphrase-2026!"), true);
    assert.equal(passwordMatches("wrong-password-2026!"), false);
    assert.equal(passwordMatches(""), false);

    process.env.APP_ACCESS_PASSWORD_HASH = "scrypt:bad:hash";
    assert.equal(passwordMatches("super-strong-passphrase-2026!"), false);
  } finally {
    if (prevHash === undefined) delete process.env.APP_ACCESS_PASSWORD_HASH;
    else process.env.APP_ACCESS_PASSWORD_HASH = prevHash;
    if (prevPass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prevPass;
  }
});

test("bumping APP_SESSION_VERSION invalidates previously issued session cookies immediately", () => {
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevPass = process.env.APP_ACCESS_PASSWORD;
  const prevVer = process.env.APP_SESSION_VERSION;
  try {
    process.env.APP_SESSION_SECRET = "s".repeat(40);
    process.env.APP_ACCESS_PASSWORD = "p".repeat(20);
    process.env.APP_SESSION_VERSION = "1";
    const tokenV1 = createSessionToken();
    assert.equal(hasValidSession({ headers: { cookie: `mb_session=${tokenV1}` } }), true);

    process.env.APP_SESSION_VERSION = "2";
    assert.equal(hasValidSession({ headers: { cookie: `mb_session=${tokenV1}` } }), false);
    const tokenV2 = createSessionToken();
    assert.equal(hasValidSession({ headers: { cookie: `mb_session=${tokenV2}` } }), true);
  } finally {
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevPass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prevPass;
    if (prevVer === undefined) delete process.env.APP_SESSION_VERSION;
    else process.env.APP_SESSION_VERSION = prevVer;
  }
});
