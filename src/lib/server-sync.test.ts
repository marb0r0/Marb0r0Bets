import test from "node:test";
import assert from "node:assert/strict";
import { hydrateFromServer, pushStateToServer, SLIP_UPDATED_AT_KEY, STAKE_UPDATED_AT_KEY } from "./server-sync.ts";
import { BANKROLL_KEY } from "./bankroll.ts";
import { CHALLENGE_1M_HISTORY_KEY, CHALLENGE_1M_KEY } from "./challenge-1m.ts";
import { SLIP_KEY, STAKE_KEY } from "./app-storage.ts";
import {
  SLOT_FAVORITES_STORAGE_KEY,
  SLOT_FAVORITES_UPDATED_AT_KEY,
  SLOT_RTP_OVERRIDES_STORAGE_KEY,
  SLOT_RTP_OVERRIDES_UPDATED_AT_KEY,
} from "./betclic-slots.ts";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

test("workspace sync retries a transient server error and succeeds", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    return new Response(null, { status: attempts === 1 ? 503 : 200 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, true);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync does not retry authentication or validation errors", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    return new Response(null, { status: 401 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, false);
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync retries a temporary network failure", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    if (attempts === 1) throw new TypeError("temporary network failure");
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, true);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync hydrates and pushes challengeState, challengeHistory, slip, and stake", async () => {
  const originalFetch = globalThis.fetch;
  const storage = new MemoryStorage();
  let capturedPostBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/state" && (!init || !init.method || init.method === "GET")) {
      return new Response(
        JSON.stringify({
          challengeState: {
            active: true,
            currentStep: 2,
            initialStake: 1,
            currentBankroll: 12.5,
            targetBankroll: 1000000,
            activeSlipId: null,
            startedAt: "2026-12-01T10:00:00Z",
            updatedAt: "2026-12-02T12:00:00Z",
          },
          challengeHistory: [
            {
              id: "ch-1",
              step: 1,
              stake: 1,
              totalOdds: 12.5,
              potentialReturn: 12.5,
              status: "won",
              legs: [],
              createdAt: "2026-12-01T10:05:00Z",
            },
          ],
          slip: [
            {
              id: "m1:prop:cantos-over-8.5",
              matchId: "m1",
              match: "Benfica vs Porto",
              league: "Liga Portugal",
              market: "Cantos Over 8,5",
              selection: "Mais de 8,5 cantos",
              odds: 1.78,
              oddsSource: "fair",
              probability: 0.56,
            },
          ],
          slipUpdatedAt: "2026-12-02T12:05:00Z",
          stake: 25,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url === "/api/state" && init?.method === "POST") {
      capturedPostBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const hyd = await hydrateFromServer(storage);
    assert.equal(hyd.synced, true);
    const savedChallenge = JSON.parse(storage.getItem(CHALLENGE_1M_KEY)!);
    assert.equal(savedChallenge.currentStep, 2);
    assert.equal(savedChallenge.currentBankroll, 12.5);
    const savedHistory = JSON.parse(storage.getItem(CHALLENGE_1M_HISTORY_KEY)!);
    assert.equal(savedHistory.length, 1);
    const savedSlip = JSON.parse(storage.getItem(SLIP_KEY)!);
    assert.equal(savedSlip[0].market, "Cantos Over 8,5");
    assert.equal(savedSlip[0].oddsSource, "fair");
    assert.equal(storage.getItem(SLIP_UPDATED_AT_KEY), "2026-12-02T12:05:00Z");
    assert.equal(storage.getItem(STAKE_KEY), "25");

    const pushed = await pushStateToServer(storage);
    assert.equal(pushed, true);
    assert.ok(capturedPostBody);
    assert.equal((capturedPostBody as any).stake, 25);
    assert.equal((capturedPostBody as any).slip.length, 1);
    assert.equal((capturedPostBody as any).challengeState.currentStep, 2);
    assert.equal((capturedPostBody as any).challengeHistory.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fresh browser tab adopts older remote bankroll and newer remote stake with timestamps", async () => {
  const originalFetch = globalThis.fetch;
  const storage = new MemoryStorage();
  storage.setItem(STAKE_KEY, "10");
  storage.setItem(STAKE_UPDATED_AT_KEY, "2026-12-01T10:00:00Z");

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/state" && (!init || !init.method || init.method === "GET")) {
      return new Response(
        JSON.stringify({
          bankroll: {
            bankroll: 2450,
            peakBankroll: 2500,
            dailyStaked: 0,
            dailyDate: "2026-12-01",
            openExposure: 0,
            updatedAt: "2025-01-01T00:00:00.000Z",
            serverAtomicSettlementId: "atomic-s1",
          },
          stake: 35,
          stakeUpdatedAt: "2026-12-02T14:00:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const hyd = await hydrateFromServer(storage);
    assert.equal(hyd.synced, true);
    const savedBank = JSON.parse(storage.getItem(BANKROLL_KEY)!);
    assert.equal(savedBank.bankroll, 2450);
    assert.equal(savedBank.updatedAt, "2025-01-01T00:00:00.000Z");
    assert.equal(savedBank.serverAtomicSettlementId, "atomic-s1");
    assert.equal(storage.getItem(STAKE_KEY), "35");
    assert.equal(storage.getItem(STAKE_UPDATED_AT_KEY), "2026-12-02T14:00:00Z");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync hydrates, pushes, and resolves timestamps for slotFavorites and slotRtpOverrides", async () => {
  const originalFetch = globalThis.fetch;
  const storage = new MemoryStorage();
  storage.setItem(SLOT_FAVORITES_STORAGE_KEY, JSON.stringify(["gates-of-olympus"]));
  storage.setItem(SLOT_FAVORITES_UPDATED_AT_KEY, "2026-12-01T10:00:00Z");
  storage.setItem(SLOT_RTP_OVERRIDES_STORAGE_KEY, JSON.stringify({ "gates-of-olympus": 95.5 }));
  storage.setItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY, "2026-12-01T10:00:00Z");
  let capturedPostBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/state" && (!init || !init.method || init.method === "GET")) {
      return new Response(
        JSON.stringify({
          slotFavorites: ["sweet-bonanza-xmas", "sugar-rush"],
          slotFavoritesUpdatedAt: "2026-12-03T09:30:00Z",
          slotRtpOverrides: { "sweet-bonanza-xmas": 96.48, invalid: 12 },
          slotRtpOverridesUpdatedAt: "2026-12-03T09:35:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url === "/api/state" && init?.method === "POST") {
      capturedPostBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const hyd = await hydrateFromServer(storage);
    assert.equal(hyd.synced, true);
    assert.deepEqual(
      JSON.parse(storage.getItem(SLOT_FAVORITES_STORAGE_KEY)!),
      ["sweet-bonanza-xmas", "sugar-rush"]
    );
    assert.equal(storage.getItem(SLOT_FAVORITES_UPDATED_AT_KEY), "2026-12-03T09:30:00Z");
    assert.deepEqual(
      JSON.parse(storage.getItem(SLOT_RTP_OVERRIDES_STORAGE_KEY)!),
      { "sweet-bonanza-xmas": 96.48 }
    );
    assert.equal(storage.getItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY), "2026-12-03T09:35:00Z");

    const pushed = await pushStateToServer(storage);
    assert.equal(pushed, true);
    assert.ok(capturedPostBody);
    assert.deepEqual((capturedPostBody as any).slotFavorites, ["sweet-bonanza-xmas", "sugar-rush"]);
    assert.equal((capturedPostBody as any).slotFavoritesUpdatedAt, "2026-12-03T09:30:00Z");
    assert.deepEqual((capturedPostBody as any).slotRtpOverrides, { "sweet-bonanza-xmas": 96.48 });
    assert.equal((capturedPostBody as any).slotRtpOverridesUpdatedAt, "2026-12-03T09:35:00Z");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


