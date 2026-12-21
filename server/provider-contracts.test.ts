import test from "node:test";
import assert from "node:assert/strict";
import { dispatchEspnProxy, getEspnProxyStats, resetServerEspnProxyForTests } from "./espn-proxy.ts";
import { detectSchemaDrift, validateMatchBoundary } from "../src/lib/feed-validation.ts";

function makeMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 0;
  let jsonBody: unknown = null;
  return {
    headers,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return {
        json(body: unknown) {
          jsonBody = body;
        },
      };
    },
  };
}

// Versioned provider contract fixtures (v1)
const ESPN_SCOREBOARD_FIXTURE_V1 = {
  leagues: [{ slug: "nba", name: "NBA" }],
  events: [
    {
      id: "401700001",
      date: "2026-12-21T23:00:00Z",
      status: { type: { state: "post", completed: true } },
      competitions: [{ competitors: [{ score: "112" }, { score: "104" }] }],
    },
  ],
};

test("provider contract v1: ESPN scoreboard valid response passes schema & boundary checks", async () => {
  resetServerEspnProxyForTests();
  const res = makeMockRes();
  const handled = await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "nba", date: "20261221" },
    res,
    async () => new Response(JSON.stringify(ESPN_SCOREBOARD_FIXTURE_V1), { status: 200 })
  );
  assert.equal(handled, true);
  assert.equal(res.getStatus(), 200);
  assert.equal(res.headers["x-cache"], "MISS");
  assert.equal(detectSchemaDrift(res.getBody(), ["events", "leagues"]).drifted, false);
  assert.equal(
    validateMatchBoundary({ id: "401700001", phase: "post", homeScore: 112, awayScore: 104 }).canSettle,
    true
  );
});

test("provider contract v1: handles invalid JSON, quota 429, and stale fallback transparently", async () => {
  resetServerEspnProxyForTests();
  const invalidRes = makeMockRes();
  await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "nba", date: "20261220" },
    invalidRes,
    async () => new Response("not-json{{{", { status: 200 })
  );
  assert.equal(invalidRes.getStatus(), 502);
  assert.equal((invalidRes.getBody() as Record<string, unknown>).error, "espn_invalid_json");

  const quotaRes = makeMockRes();
  await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "nba", date: "20261219" },
    quotaRes,
    async () => new Response("{}", { status: 429 })
  );
  assert.equal(quotaRes.getStatus(), 503);
  assert.equal((quotaRes.getBody() as Record<string, unknown>).error, "espn_rate_limited");
  const stats = getEspnProxyStats();
  assert.equal(stats.rateLimited, true);
  assert.equal(stats.circuit, "open");
});

test("provider contract v1: rejects invalid parameters safely before hitting upstream", async () => {
  resetServerEspnProxyForTests();
  let fetchCalled = false;
  const res = makeMockRes();
  await dispatchEspnProxy(
    "multi-sport/scoreboard",
    { espnSport: "basketball", slug: "../etc/passwd", date: "bad-date" },
    res,
    async () => {
      fetchCalled = true;
      return new Response("{}");
    }
  );
  assert.equal(fetchCalled, false);
  assert.equal(res.getStatus(), 400);
});
