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

test("soccer/plays junta as páginas, reduz as jogadas e trata a ausência como dado em falta", async () => {
  resetServerEspnProxyForTests();
  const play = (team: number, minute: number) => ({
    type: { type: "pass" }, clock: { value: minute * 60 }, period: { number: 1 }, fieldPositionX: 70, fieldPositionY: 40,
    team: { $ref: `http://sports.core.api.espn.com/v2/teams/${team}?lang=en` },
  });
  const urls: string[] = [];
  const fetcher = (async (url: string) => {
    urls.push(String(url));
    // A segunda página começa pela outra equipa: os índices têm de ser refeitos.
    const items = String(url).endsWith("page=1") ? [play(1, 1), play(2, 2)] : [play(2, 60), play(1, 61)];
    return new Response(JSON.stringify({ pageCount: 2, items }), { status: 200 });
  }) as unknown as typeof fetch;
  const send = async (query: Record<string, unknown>, f: typeof fetch) => {
    let status = 0, body: any = null;
    const headers: Record<string, string> = {};
    await dispatchEspnProxy("soccer/plays", query, {
      setHeader: (k: string, v: string) => { headers[k] = v; },
      status: (code: number) => { status = code; return { json: (b: unknown) => { body = b; } }; },
    }, f, { edgeCache: true });
    return { status, body, headers };
  };
  const ok = await send({ leagueId: "por.1", eventId: "123", phase: "in" }, fetcher);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.teams, ["1", "2"]);
  assert.deepEqual(ok.body.plays.map((p: unknown[]) => p[2]), [0, 1, 1, 0]);
  assert.match(ok.headers["Cache-Control"], /s-maxage=25/);
  await send({ leagueId: "por.1", eventId: "123", phase: "in" }, fetcher);
  assert.equal(urls.length, 2, "a segunda leitura vem da cache");

  const missing = await send({ leagueId: "por.1", eventId: "404", phase: "in" }, (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch);
  assert.deepEqual([missing.status, missing.body.available], [200, false]);
  assert.equal((await send({ leagueId: "../x", eventId: "1" }, fetcher)).status, 400);
});
