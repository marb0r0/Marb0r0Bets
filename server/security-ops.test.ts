import test from "node:test";
import assert from "node:assert/strict";
import { applySnapshotRetention, pruneTimestampedMap } from "./data-retention.ts";
import {
  lisbonDateKey,
  lisbonHourMinute,
  lisbonShortDateLabel,
  safeEqualSecret,
} from "./handlers/telegram/helpers.ts";
import { createSessionToken, hasValidSession } from "./auth.ts";
import { applyBankrollPlacement } from "./bankroll-placement.ts";
import { applyBankrollSettlement } from "./bankroll-settlement.ts";

test("data retention preserves pending snapshots and prunes expired settled records safely", () => {
  const nowMs = Date.parse("2026-12-21T12:00:00Z");
  const oldSettled = { capturedAt: "2024-01-01T10:00:00Z", status: "won" };
  const oldPending = { capturedAt: "2024-01-01T10:00:00Z", status: "pending" };
  const freshSettled = { capturedAt: "2026-12-01T10:00:00Z", status: "lost" };
  const result = applySnapshotRetention([oldSettled, oldPending, freshSettled], { maxSnapshotAgeDays: 365 }, nowMs);
  assert.equal(result.prunedCount, 1);
  assert.equal(result.kept.length, 2);
  assert.ok(result.kept.includes(oldPending));

  const map = new Map<string, { cachedAt: number; staleUntil: number }>([
    ["stale", { cachedAt: nowMs - 10_000, staleUntil: nowMs - 1 }],
    ["valid", { cachedAt: nowMs - 1_000, staleUntil: nowMs + 60_000 }],
  ]);
  assert.equal(pruneTimestampedMap(map, nowMs), 1);
  assert.equal(map.has("valid"), true);
});

test("extracted telegram helpers format Lisbon dates and compare secrets in constant time", () => {
  const dateKey = lisbonDateKey("2026-12-21T23:30:00Z");
  assert.equal(dateKey, "2026-12-21");
  assert.equal(lisbonShortDateLabel("2026-12-21"), "21/12");
  const hm = lisbonHourMinute(new Date("2026-12-21T12:15:00Z"));
  assert.equal(hm.hour, 12);
  assert.equal(hm.minute, 15);
  assert.equal(safeEqualSecret("abc123", "abc123"), true);
  assert.equal(safeEqualSecret("abc123", "abc124"), false);
  assert.equal(safeEqualSecret("", "abc123"), false);
});

test("end-to-end session -> placement -> settlement -> logout rotation flow", () => {
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevPass = process.env.APP_ACCESS_PASSWORD;
  const prevVer = process.env.APP_SESSION_VERSION;
  try {
    process.env.APP_SESSION_SECRET = "e".repeat(40);
    process.env.APP_ACCESS_PASSWORD = "p".repeat(20);
    process.env.APP_SESSION_VERSION = "1";

    // 1. Login issues valid session token
    const token = createSessionToken();
    assert.equal(hasValidSession({ headers: { cookie: `mb_session=${token}` } }), true);

    // 2. Authenticated placement reserves stake atomically
    const placed = applyBankrollPlacement(
      { bankroll: { bankroll: 1000, peakBankroll: 1000, openExposure: 0 } },
      {
        input: {
          tipId: "e2e-tip-1",
          matchId: "e2e-match-1",
          match: "Porto vs Braga",
          market: "1X2",
          selection: "1",
          odds: 2.0,
          stakePct: 0.01,
          probability: 0.58,
        },
        timeZone: "Europe/Lisbon",
      }
    );
    assert.equal(placed.stake, 10);
    assert.equal(placed.snap.openExposure, 10);

    // 3. Settlement resolves won (+10 PnL) and releases exposure
    const settled = applyBankrollSettlement(placed.payload, {
      input: { betId: placed.bet.id, outcome: "won", closingOdds: 1.9 },
    });
    assert.equal(settled.snap.bankroll, 1010);
    assert.equal(settled.snap.openExposure, 0);

    // 4. Controlled logout/rotation invalidates old session immediately
    process.env.APP_SESSION_VERSION = "2";
    assert.equal(hasValidSession({ headers: { cookie: `mb_session=${token}` } }), false);
  } finally {
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevPass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prevPass;
    if (prevVer === undefined) delete process.env.APP_SESSION_VERSION;
    else process.env.APP_SESSION_VERSION = prevVer;
  }
});
