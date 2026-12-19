import test from "node:test";
import assert from "node:assert/strict";
import {
  dispatchEspnProxy,
  fetchEspnJsonWithServerCache,
  getEspnProxyStats,
  resetServerEspnProxyForTests,
} from "./espn-proxy.ts";

function createMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = null;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    status(code: number) {
      statusCode = code;
      return {
        json(payload: unknown) {
          body = payload;
          return payload;
        },
      };
    },
  };
}

test("espn-proxy emits freshness headers and tracks HIT/MISS telemetry", async () => {
  resetServerEspnProxyForTests();
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ events: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const res1 = createMockRes();
  await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "nba", date: "20261219" },
    res1,
    mockFetch,
  );
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.headers.get("x-cache"), "MISS");
  assert.equal(res1.headers.get("x-data-stale"), "0");
  assert.ok(res1.headers.get("x-data-cached-at"));
  assert.equal(res1.headers.get("x-data-age-seconds"), "0");

  const res2 = createMockRes();
  await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "nba", date: "20261219" },
    res2,
    mockFetch,
  );
  assert.equal(calls, 1);
  assert.equal(res2.headers.get("x-cache"), "HIT");

  const stats = getEspnProxyStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.hitRate, 0.5);
});

test("espn-proxy rejects malformed JSON and primitive payloads cleanly", async () => {
  resetServerEspnProxyForTests();
  const badJsonFetch = (async () => new Response("not-json", { status: 200 })) as typeof fetch;
  const r1 = await fetchEspnJsonWithServerCache({
    cacheKey: "test:bad-json",
    targetUrl: "https://example.invalid/bad",
    ttlMs: 60_000,
    staleTtlMs: 120_000,
    fetcher: badJsonFetch,
  });
  assert.equal(r1.status, 502);
  assert.deepEqual(r1.body, { error: "espn_invalid_json" });

  const primitiveFetch = (async () => new Response('"just-a-string"', { status: 200 })) as typeof fetch;
  const r2 = await fetchEspnJsonWithServerCache({
    cacheKey: "test:primitive",
    targetUrl: "https://example.invalid/prim",
    ttlMs: 60_000,
    staleTtlMs: 120_000,
    fetcher: primitiveFetch,
  });
  assert.equal(r2.status, 502);
  assert.deepEqual(r2.body, { error: "espn_invalid_json" });
  assert.equal(getEspnProxyStats().invalidJson, 2);
});

test("espn-proxy classifies fetch timeouts as 504 espn_timeout", async () => {
  resetServerEspnProxyForTests();
  const timeoutFetch = (async () => {
    const err = new Error("timed out");
    err.name = "TimeoutError";
    throw err;
  }) as typeof fetch;

  const r = await fetchEspnJsonWithServerCache({
    cacheKey: "test:timeout",
    targetUrl: "https://example.invalid/slow",
    ttlMs: 60_000,
    staleTtlMs: 120_000,
    fetcher: timeoutFetch,
  });
  assert.equal(r.status, 504);
  assert.deepEqual(r.body, { error: "espn_timeout" });
  assert.equal(getEspnProxyStats().timeouts, 1);
});
