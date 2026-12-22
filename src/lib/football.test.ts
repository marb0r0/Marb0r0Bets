import test from "node:test";
import assert from "node:assert/strict";
import {
  buildValueRows,
  calculateMarketProbabilities,
  COMPETITIONS,
  computeMarketConsensus,
  computeScoreDistributionSummary,
  extractLiveTelemetrySnapshot,
  getLeaguePrior,
  loadBoard,
  resetFootballBoardCacheForTests,
  scoreMatrix,
  statisticCategory,
  topExactScores,
  type MatchView,
} from "./football.ts";

const fixture = (historicalMatches: number): MatchView => {
  const base: MatchView = {
    id: "match-1",
    league: "Liga de teste",
    leagueId: "por.1",
    home: "Casa",
    away: "Fora",
    kickoff: "2099-01-01T18:00:00.000Z",
    phase: "pre",
    detail: "Agendado",
    homeScore: null,
    awayScore: null,
    formHome: "WWWDW",
    formAway: "WDDWL",
    model: { home: 0.72, draw: 0.18, away: 0.10, over25: 0.62, btts: 0.55 },
    modelRaw: { home: 0.72, draw: 0.18, away: 0.10 },
    markets: [],
    homeXg: 2.0,
    awayXg: 0.7,
    odds: { home: 1.75, draw: 3.9, away: 4.8 },
    book: "Test",
    modelSource: "historical-strength",
    historicalMatches,
    historicalHomeMatches: 15,
    historicalAwayMatches: 15,
  };
  return { ...base, consensus: computeMarketConsensus(base, 0.55) };
};

test("value scanner requires at least 30 historical matches and a market-aware ensemble", () => {
  assert.deepEqual(buildValueRows([fixture(29)]), []);
  const rows = buildValueRows([fixture(30)]);
  assert.ok(rows.length > 0);
  assert.ok(rows.some(row => row.market === "Vitória Casa"));
});


test("extracts corner and disciplinary telemetry independently for specialist learning", () => {
  const detail = {
    status: "available" as const,
    updatedAt: "2099-01-01T18:00:00.000Z",
    timeline: [],
    lineups: { home: null, away: null },
    statistics: [
      { name: "Corner Kicks", home: "7", away: "3", category: statisticCategory("Corner Kicks") },
      { name: "Yellow Cards", home: "2", away: "4", category: statisticCategory("Yellow Cards") },
      { name: "Red Cards", home: "0", away: "1", category: statisticCategory("Red Cards") },
      { name: "Fouls", home: "11", away: "16", category: statisticCategory("Fouls") },
    ],
  };
  const snapshot = extractLiveTelemetrySnapshot(detail, 68, "2099-01-01T19:08:00.000Z");
  assert.ok(snapshot);
  assert.deepEqual(snapshot.corners, { home: 7, away: 3 });
  assert.deepEqual(snapshot.yellowCards, { home: 2, away: 4 });
  assert.deepEqual(snapshot.redCards, { home: 0, away: 1 });
  assert.deepEqual(snapshot.fouls, { home: 11, away: 16 });
});

test("does not invent disciplinary or corner telemetry when the feed omits those statistics", () => {
  const detail = {
    status: "partial" as const,
    updatedAt: "2099-01-01T18:00:00.000Z",
    timeline: [],
    lineups: { home: null, away: null },
    statistics: [
      { name: "Possession", home: "55%", away: "45%", category: statisticCategory("Possession") },
    ],
  };
  assert.equal(extractLiveTelemetrySnapshot(detail, 30), null);
});

test("loadBoard retries transient failures and preserves last real matches instead of returning empty on forced failure", async () => {
  const originalFetch = globalThis.fetch;
  resetFootballBoardCacheForTests();
  try {
    const porAttempts = new Map<string, number>();
    let failAll = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (failAll) {
        return new Response("Rate limited", { status: 503 });
      }
      if (url.includes("/soccer/por.1/")) {
        const count = (porAttempts.get(url) ?? 0) + 1;
        porAttempts.set(url, count);
        if (count === 1) {
          return new Response("Temporary upstream error", { status: 503 });
        }
        return new Response(
          JSON.stringify({
            events: [
              {
                id: "999001",
                date: "2099-01-01T20:00Z",
                status: { type: { state: "pre", shortDetail: "20:00" } },
                competitions: [
                  {
                    competitors: [
                      { homeAway: "home", form: "WWWWW", team: { displayName: "Benfica", abbreviation: "SLB" } },
                      { homeAway: "away", form: "LLLLL", team: { displayName: "Arouca", abbreviation: "ARO" } },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const firstBoard = await loadBoard(0, true);
    assert.equal(firstBoard.matches.length, 1);
    assert.equal(firstBoard.matches[0]?.home, "Benfica");
    assert.equal(firstBoard.feedStatus, "available");

    // Simulate forced refresh during an ESPN outage/block: must keep real matches rather than wiping to []
    failAll = true;
    const outageBoard = await loadBoard(0, true);
    assert.equal(outageBoard.matches.length, 1);
    assert.equal(outageBoard.matches[0]?.home, "Benfica");
    assert.equal(outageBoard.fromCache, true);
    assert.equal(outageBoard.feedStatus, "partial");
  } finally {
    globalThis.fetch = originalFetch;
    resetFootballBoardCacheForTests();
  }
});

test("loadBoard marks feedStatus unavailable when all supported leagues fail (even if unsupported slugs returned 400)", async () => {
  const originalFetch = globalThis.fetch;
  resetFootballBoardCacheForTests();
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/soccer/ind.1/")) {
        return new Response("Bad Request", { status: 400 });
      }
      return new Response("Access Denied", { status: 403 });
    }) as typeof fetch;

    const board = await loadBoard(0, true);
    assert.equal(board.matches.length, 0);
    assert.equal(board.feedStatus, "unavailable");
  } finally {
    globalThis.fetch = originalFetch;
    resetFootballBoardCacheForTests();
  }
});

test("loadBoard preserves matches from failed leagues when a partial refresh hits rate limiting after 1 match", async () => {
  const originalFetch = globalThis.fetch;
  resetFootballBoardCacheForTests();
  try {
    let partialBlock = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/soccer/por.1/")) {
        return new Response(
          JSON.stringify({
            events: [
              {
                id: "999101",
                date: "2099-01-01T18:00Z",
                status: { type: { state: "pre", shortDetail: "18:00" } },
                competitions: [
                  {
                    competitors: [
                      { homeAway: "home", form: "WWWWW", team: { displayName: "Sporting CP", abbreviation: "SCP" } },
                      { homeAway: "away", form: "LLLLL", team: { displayName: "Estoril", abbreviation: "EST" } },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("/soccer/eng.1/")) {
        if (partialBlock) {
          return new Response("Access Denied", { status: 403 });
        }
        return new Response(
          JSON.stringify({
            events: [
              {
                id: "999102",
                date: "2099-01-01T20:00Z",
                status: { type: { state: "pre", shortDetail: "20:00" } },
                competitions: [
                  {
                    competitors: [
                      { homeAway: "home", form: "WWWWW", team: { displayName: "Arsenal", abbreviation: "ARS" } },
                      { homeAway: "away", form: "DDDDD", team: { displayName: "Chelsea", abbreviation: "CHE" } },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (partialBlock) {
        return new Response("Access Denied", { status: 403 });
      }
      return new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const full = await loadBoard(0, true);
    assert.equal(full.matches.length, 2);
    assert.equal(full.feedStatus, "available");

    partialBlock = true;
    const partial = await loadBoard(0, true);
    assert.equal(partial.matches.length, 2);
    assert.equal(partial.feedStatus, "partial");
    assert.ok(partial.matches.some((m) => m.home === "Sporting CP"));
    assert.ok(partial.matches.some((m) => m.home === "Arsenal"));
  } finally {
    globalThis.fetch = originalFetch;
    resetFootballBoardCacheForTests();
  }
});

test("COMPETITIONS has unique IDs and names with expanded European & cup coverage", () => {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const c of COMPETITIONS) {
    assert.ok(!ids.has(c.id), `duplicate competition id: ${c.id}`);
    assert.ok(!names.has(c.name), `duplicate competition name: ${c.name}`);
    ids.add(c.id);
    names.add(c.name);
  }
  assert.ok(COMPETITIONS.length >= 130);
  // A ESPN não publica estes: ocupavam a lista e nunca traziam jogos.
  for (const id of ["por.2", "por.taca.liga", "sau.1", "sui.1", "pol.1"]) assert.ok(!ids.has(id), id);
  assert.ok(ids.has("ksa.1"));
  assert.ok(ids.has("ger.dfb_pokal"));
  assert.ok(ids.has("eng.league_cup"));
});

test("league priors, 56+ exact markets, topExactScores, and distribution summary stay coherent", () => {
  const bundes = getLeaguePrior("ger.1");
  const arg = getLeaguePrior("arg.1");
  const world = getLeaguePrior("fifa.world");
  assert.ok(bundes.totalXg > arg.totalXg);
  assert.equal(world.homeAdvantage, 1.0);

  const matrix = scoreMatrix(1.8, 1.1, bundes.rho);
  const markets = calculateMarketProbabilities(matrix);
  assert.ok(markets.length >= 56, `expected >= 56 markets, got ${markets.length}`);

  const findProb = (name: string) => markets.find((m) => m.name === name)?.probability;
  assert.ok(findProb("DNB Casa") !== undefined && findProb("DNB Fora") !== undefined);
  assert.ok(Math.abs((findProb("DNB Casa") ?? 0) + (findProb("DNB Fora") ?? 0) - 1) < 0.002);
  assert.ok(Math.abs((findProb("Casa over 2,5") ?? 0) - (findProb("Casa & Over 2,5") ?? 0)) > 0.001);

  const exact = topExactScores(matrix, 6);
  assert.equal(exact.length, 6);
  assert.ok(exact[0].probability >= exact[1].probability);

  const dist = computeScoreDistributionSummary(matrix);
  assert.ok(dist.expectedTotalGoals > 2.5 && dist.expectedTotalGoals < 3.3);
  assert.ok(dist.entropyBits > 2.0);
});


test("os outros campeonatos chegam num só pedido e com o nome certo", async () => {
  const originalFetch = globalThis.fetch;
  resetFootballBoardCacheForTests();
  const game = (id: string, league: string) => ({
    id, uid: `s:600~l:${league}~e:${id}`, date: "2099-01-01T18:00Z", status: { type: { state: "pre", shortDetail: "18:00" } },
    competitions: [{ competitors: [{ homeAway: "home", form: "WWWWW", team: { displayName: `Casa ${id}` } }, { homeAway: "away", form: "LLLLL", team: { displayName: `Fora ${id}` } }] }],
  });
  let failMore = false;
  const single: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/leagues/dropdown")) return Response.json({ leagues: [{ id: "1", slug: "por.1" }, { id: "2", slug: "bra.copa_do_brazil" }, { id: "3", slug: "nonfifa" }] });
    if (url.includes("/soccer/all/")) return failMore ? new Response("", { status: 500 }) : Response.json({ events: [game("10", "1"), game("20", "2"), game("30", "3"), game("40", "99")] });
    single.push(url);
    return Response.json({ events: url.includes("/soccer/por.1/") ? [game("10", "1")] : [] });
  }) as typeof fetch;
  try {
    const board = await loadBoard(0, true);
    assert.deepEqual(board.matches.map((m) => [m.id, m.league]).sort(), [["10", "Liga Portugal"], ["20", "Copa do Brasil"]]);
    assert.ok(!single.some((url) => url.includes("bra.copa_do_brazil")));
    failMore = true;
    resetFootballBoardCacheForTests();
    const without = await loadBoard(0, true);
    assert.deepEqual(without.matches.map((m) => m.id), ["10"]);
    assert.equal(without.feedStatus, "available");
  } finally {
    globalThis.fetch = originalFetch;
    resetFootballBoardCacheForTests();
  }
});
