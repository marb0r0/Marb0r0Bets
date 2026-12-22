import test from "node:test";
import assert from "node:assert/strict";
import { hydrateFromServer, pushStateToServer, SLIP_UPDATED_AT_KEY, STAKE_UPDATED_AT_KEY } from "./server-sync.ts";
import { BANKROLL_KEY } from "./bankroll.ts";
import { COLLECTED_SOURCE, mergeHistoricalResults } from "./historical-ledger.ts";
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

test("workspace sync handles QuotaExceededError without aborting hydration and syncs closingOdds, tipsterDiscipline, and agentFamilyStats", async () => {
  const originalFetch = globalThis.fetch;
  const backing = new Map<string, string>();
  const quotaStorage: Storage = {
    get length() { return backing.size; },
    clear() { backing.clear(); },
    getItem(key: string) { return backing.get(key) ?? null; },
    key(index: number) { return Array.from(backing.keys())[index] ?? null; },
    removeItem(key: string) { backing.delete(key); },
    setItem(key: string, value: string) {
      if (key === "marb0ro-bets:multi-sport-forecast-ledger:v1" && value.length > 5000) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      backing.set(key, String(value));
    },
  };
  let capturedPostBody: Record<string, unknown> | null = null;
  const largeMultiSport = Array.from({ length: 120 }, (_, i) => ({
    id: `ms-${i}`,
    sport: "nba",
    matchId: `m-${i}`,
    match: `Team A ${i} vs Team B ${i}`,
    league: "NBA",
    market: "1",
    selection: "A",
    probability: 0.62,
    capturedAt: "2026-12-01T10:00:00Z",
    status: "pending",
  }));

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/state" && (!init || !init.method || init.method === "GET")) {
      return new Response(
        JSON.stringify({
          multiSportForecastRecords: largeMultiSport,
          closingOdds: [
            {
              matchId: "match-99",
              capturedAt: "2026-12-03T18:55:00Z",
              home: 1.85,
              draw: 3.4,
              away: 4.1,
              source: "pre-kickoff",
            },
          ],
          tipsterDiscipline: {
            dailyTips: { "2026-12-03": 2 },
            consecutiveLosses: 1,
            pausedUntil: null,
            pauseReason: null,
            updatedAt: "2026-12-03T12:00:00.000Z",
          },
          agentFamilyStats: {
            poisson: {
              family: "poisson",
              observations: 42,
              hits: 26,
              brierSum: 9.1,
              updatedAt: "2026-12-03T12:00:00.000Z",
            },
          },
          challengeState: {
            active: true,
            startedAt: "2026-12-01T09:00:00.000Z",
            bankUnits: 5.5,
            peakUnits: 5.5,
            step: 3,
            target: 1000000,
            stakeMode: "all_in",
            kellyFraction: 0.25,
            currentProposal: null,
            lastMessage: "ok",
            updatedAt: "2025-05-01T00:00:00.000Z",
          },
          stake: 40,
          stakeUpdatedAt: "2026-12-03T12:10:00.000Z",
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
    const hyd = await hydrateFromServer(quotaStorage);
    assert.equal(hyd.synced, true);
    assert.equal(quotaStorage.getItem(STAKE_KEY), "40");

    const savedClosing = JSON.parse(quotaStorage.getItem("marb0ro-bets:closing-odds:v1")!);
    assert.equal(savedClosing.length, 1);
    assert.equal(savedClosing[0].matchId, "match-99");

    const savedDiscipline = JSON.parse(quotaStorage.getItem("marb0ro-bets:tipster-discipline:v1")!);
    assert.equal(savedDiscipline.consecutiveLosses, 1);
    assert.equal(savedDiscipline.updatedAt, "2026-12-03T12:00:00.000Z");

    const savedFamilies = JSON.parse(quotaStorage.getItem("marb0ro-bets:agent-family-stats:v1")!);
    assert.equal(savedFamilies.poisson.observations, 42);

    const savedChallenge = JSON.parse(quotaStorage.getItem(CHALLENGE_1M_KEY)!);
    assert.equal(savedChallenge.updatedAt, "2025-05-01T00:00:00.000Z");

    assert.ok(capturedPostBody);
    assert.equal((capturedPostBody as any).closingOdds.length, 1);
    assert.equal((capturedPostBody as any).tipsterDiscipline.consecutiveLosses, 1);
    assert.equal((capturedPostBody as any).agentFamilyStats.poisson.observations, 42);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync preserves slot session deletions, syncs calibration/holdout/history, and skips POST when pushAfter is false", async () => {
  const originalFetch = globalThis.fetch;
  const storage = new MemoryStorage();
  storage.setItem(
    "marb0ro-bets:betclic-slot-sessions-deleted-at:v1",
    JSON.stringify({ "blood-suckers": "2026-12-05T12:00:00.000Z" })
  );
  let postCount = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/state" && (!init || !init.method || init.method === "GET")) {
      return new Response(
        JSON.stringify({
          slotSessions: {
            "blood-suckers": {
              slotId: "blood-suckers",
              spins: 50,
              bonuses: 1,
              spinsSinceLastBonus: 10,
              totalWagered: 20,
              totalBonusReturned: 15,
              lastUpdatedAt: "2026-12-05T10:00:00.000Z",
            },
            "gates-of-olympus": {
              slotId: "gates-of-olympus",
              spins: 25,
              bonuses: 0,
              spinsSinceLastBonus: 25,
              totalWagered: 10,
              totalBonusReturned: 0,
              lastUpdatedAt: "2026-12-05T13:00:00.000Z",
            },
          },
          leagueMarketCalibration: {
            "Liga Portugal|1": {
              bins: Array.from({ length: 10 }, (_, idx) => ({
                n: idx === 5 ? 10 : 0,
                sumP: idx === 5 ? 5.5 : 0,
                sumY: idx === 5 ? 6 : 0,
              })),
              updatedAt: "2026-12-05T14:00:00.000Z",
            },
          },
          familyHoldoutMeta: {
            cutoff: "2026-11-21T14:00:00.000Z",
            families: 4,
          },
          historicalResults: [
            {
              id: "por.1::2026-12-01t18:00:00.000z::benfica::porto",
              leagueId: "por.1",
              kickoff: "2026-12-01T18:00:00.000Z",
              home: "Benfica",
              away: "Porto",
              homeGoals: 2,
              awayGoals: 1,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url === "/api/state" && init?.method === "POST") {
      postCount++;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const hyd = await hydrateFromServer(storage, { pushAfter: false });
    assert.equal(hyd.synced, true);
    assert.equal(postCount, 0);

    const sessions = JSON.parse(storage.getItem("marb0ro-bets:betclic-slot-sessions:v1")!);
    assert.equal(sessions["blood-suckers"], undefined);
    assert.equal(sessions["gates-of-olympus"].spins, 25);

    const cal = JSON.parse(storage.getItem("marb0ro-bets:league-market-calibration:v1")!);
    assert.equal(cal["Liga Portugal|1"].bins[5].n, 10);

    const meta = JSON.parse(storage.getItem("marb0ro-bets:family-holdout-meta:v1")!);
    assert.equal(meta.families, 4);

    const hist = JSON.parse(storage.getItem("marb0ro-bets:historical-results:v1")!);
    assert.equal(hist.length, 1);
    assert.equal(hist[0].home, "Benfica");
  } finally {
    globalThis.fetch = originalFetch;
  }
});





test("o histórico da recolha gratuita não é enviado para a base de dados", async () => {
  const originalFetch = globalThis.fetch;
  let sent: { historicalResults: Array<{ home: string }> } | null = null;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  try {
    const storage = new MemoryStorage();
    const row = { leagueId: "por.1", kickoff: "2026-12-01T20:00:00Z", away: "Porto", homeGoals: 1, awayGoals: 0 };
    mergeHistoricalResults(storage, [{ ...row, home: "Braga", source: COLLECTED_SOURCE }, { ...row, home: "Benfica", source: "ficheiro" }]);
    await pushStateToServer(storage);
    assert.deepEqual(sent!.historicalResults.map((r) => r.home), ["Benfica"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
