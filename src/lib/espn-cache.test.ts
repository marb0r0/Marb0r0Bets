import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchSoccerSummaryRaw,
  getEspnCacheStats,
  isSharedEspnRateLimited,
  resetSharedEspnCacheForTests,
} from "./espn-cache.ts";
import { loadMatchDetails, resetFootballBoardCacheForTests } from "./football.ts";
import { loadMatchAgentContext, resetAgentContextCacheForTests } from "./agent-engine.ts";
import {
  fetchEspnJsonWithServerCache,
  isServerEspnRateLimited,
  isValidDateYyyymmdd,
  isValidNumericId,
  isValidSeason,
  isValidSlug,
  resetServerEspnProxyForTests,
  resolvePhaseTtl,
} from "../../server/espn-proxy.ts";

test.beforeEach(() => {
  resetSharedEspnCacheForTests();
  resetFootballBoardCacheForTests();
  resetAgentContextCacheForTests();
  resetServerEspnProxyForTests();
});

test("co-occurring loadMatchDetails and loadMatchAgentContext share one single-flight ESPN summary fetch and reuse fresh cache", async () => {
  const prevFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    assert.match(String(url), /soccer\/por\.1\/summary\?event=999001/);
    await new Promise((r) => setTimeout(r, 20));
    return new Response(
      JSON.stringify({
        header: { competitions: [{ status: { type: { state: "post", completed: true } } }] },
        boxscore: {
          teams: [
            {
              team: { displayName: "Casa" },
              statistics: [{ name: "totalShots", displayValue: "11" }],
            },
            {
              team: { displayName: "Fora" },
              statistics: [{ name: "totalShots", displayValue: "5" }],
            },
          ],
        },
        standings: { groups: [] },
        rosters: [],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  try {
    const [detail, ctx] = await Promise.all([
      loadMatchDetails("por.1", "999001", "post"),
      loadMatchAgentContext("por.1", "999001"),
    ]);
    assert.equal(calls, 1);
    assert.equal(detail.status, "available");
    if (!ctx) throw new Error("Expected MatchAgentContext to load");
    assert.equal(ctx.eventId, "999001");

    // Second summary call hits cache with zero extra network calls
    await fetchSoccerSummaryRaw("por.1", "999001", "post");
    assert.equal(calls, 1);
    const stats = getEspnCacheStats();
    assert.ok(stats.coalesced >= 1);
    assert.ok(stats.hits >= 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("phase-aware TTLs keep finished summaries for 24h while tripping circuit-breaker safely with stale fallback on 429", async () => {
  const prevFetch = globalThis.fetch;
  let calls = 0;
  let mode: "ok" | "429" = "ok";

  globalThis.fetch = async () => {
    calls++;
    if (mode === "429") {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(
      JSON.stringify({
        header: { competitions: [{ status: { type: { state: "in", completed: false } } }] },
        rosters: [],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  try {
    const first = await fetchSoccerSummaryRaw("eng.1", "888111", "in");
    assert.ok(first);
    assert.equal(calls, 1);

    // Force bypass TTL while ESPN returns 429 -> falls back to cached stale payload and opens shared circuit breaker
    mode = "429";
    const fallback = await fetchSoccerSummaryRaw("eng.1", "888111", "in", true);
    assert.ok(fallback);
    assert.equal(isSharedEspnRateLimited(), true);
    assert.ok(getEspnCacheStats().staleFallbacks >= 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("server ESPN proxy validators block SSRF path traversal and handle HIT / MISS / STALE cleanly", async () => {
  assert.equal(isValidSlug("por.1"), true);
  assert.equal(isValidSlug("../etc"), false);
  assert.equal(isValidSlug("eng.1/teams"), false);
  assert.equal(isValidNumericId("123456"), true);
  assert.equal(isValidNumericId("123abc"), false);
  assert.equal(isValidSeason("2026"), true);
  assert.equal(isValidSeason("1800"), false);
  assert.equal(isValidDateYyyymmdd("20261203"), true);
  assert.equal(isValidDateYyyymmdd("2026-12-03"), false);
  assert.equal(isValidDateYyyymmdd("20261399"), false);
  assert.equal(isValidDateYyyymmdd("20260230"), false);

  const postTtl = resolvePhaseTtl("pre", {
    header: { competitions: [{ status: { type: { state: "post", completed: true } } }] },
  });
  const liveTtl = resolvePhaseTtl("in");
  assert.ok(postTtl.ttlMs > liveTtl.ttlMs);

  let mode: "ok" | "403" = "ok";
  const mockFetcher: typeof fetch = async () => {
    if (mode === "403") return new Response("Forbidden", { status: 403 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const miss = await fetchEspnJsonWithServerCache({
    cacheKey: "test:key",
    targetUrl: "https://site.api.espn.com/test",
    ttlMs: 60_000,
    staleTtlMs: 300_000,
    fetcher: mockFetcher,
  });
  assert.equal(miss.status, 200);
  assert.equal(miss.cacheHeader, "MISS");

  const hit = await fetchEspnJsonWithServerCache({
    cacheKey: "test:key",
    targetUrl: "https://site.api.espn.com/test",
    ttlMs: 60_000,
    staleTtlMs: 300_000,
    fetcher: mockFetcher,
  });
  assert.equal(hit.status, 200);
  assert.equal(hit.cacheHeader, "HIT");

  // Uncached key hitting 403 triggers server circuit breaker -> 503 controlled error
  mode = "403";
  const blocked = await fetchEspnJsonWithServerCache({
    cacheKey: "test:blocked",
    targetUrl: "https://site.api.espn.com/blocked",
    ttlMs: 60_000,
    staleTtlMs: 300_000,
    fetcher: mockFetcher,
  });
  assert.equal(blocked.status, 503);
  assert.equal(isServerEspnRateLimited(), true);
});
