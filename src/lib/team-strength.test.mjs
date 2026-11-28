import test from "node:test";
import assert from "node:assert/strict";
import { estimateHistoricalTeamStrength } from "./team-strength.ts";

const history = [
  { leagueId:"L", kickoff:"2026-01-01", home:"Casa A", away:"Rival 1", homeGoals:3, awayGoals:0 },
  { leagueId:"L", kickoff:"2026-01-02", home:"Rival 2", away:"Fora B", homeGoals:1, awayGoals:2 },
  { leagueId:"L", kickoff:"2026-01-03", home:"Casa A", away:"Rival 3", homeGoals:2, awayGoals:0 },
  { leagueId:"L", kickoff:"2026-01-04", home:"Rival 4", away:"Fora B", homeGoals:0, awayGoals:1 },
  { leagueId:"L", kickoff:"2026-01-05", home:"Casa A", away:"Rival 5", homeGoals:2, awayGoals:1 },
  { leagueId:"L", kickoff:"2026-01-06", home:"Rival 6", away:"Fora B", homeGoals:2, awayGoals:2 },
  { leagueId:"L", kickoff:"2026-01-07", home:"Rival 7", away:"Rival 8", homeGoals:1, awayGoals:1 },
  { leagueId:"L", kickoff:"2026-01-08", home:"Rival 9", away:"Rival 10", homeGoals:0, awayGoals:1 }
];
const fixture = { leagueId:"L", kickoff:"2026-01-10", home:"Casa A", away:"Fora B" };

test("historical team strength uses only prior same-league verified scores", () => {
  const result = estimateHistoricalTeamStrength(history, fixture);
  assert.equal(result.eligible, true);
  assert.equal(result.leagueMatches, 8);
  assert.equal(result.homeMatches, 3);
  assert.equal(result.awayMatches, 3);
  assert.ok(result.homeAttack > 1);
  assert.ok(result.awayAttack > 1);
  assert.ok(result.homeXg > 0 && result.awayXg > 0);
});

test("future, other-league and malformed records cannot leak into estimates", () => {
  const contaminated = [
    ...history,
    { leagueId:"L", kickoff:"2026-01-11", home:"Casa A", away:"Fora B", homeGoals:30, awayGoals:0 },
    { leagueId:"OTHER", kickoff:"2026-01-09", home:"Casa A", away:"Fora B", homeGoals:30, awayGoals:0 },
    { leagueId:"L", kickoff:"invalid", home:"Casa A", away:"Fora B", homeGoals:30, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-09", home:"Casa A", away:"Fora B", homeGoals:-1, awayGoals:0 }
  ];
  const clean = estimateHistoricalTeamStrength(history, fixture);
  const guarded = estimateHistoricalTeamStrength(contaminated, fixture);
  assert.deepEqual(guarded, clean);
});

test("estimator abstains when league or team sample is too small", () => {
  const leagueShort = estimateHistoricalTeamStrength(history.slice(0, 5), fixture);
  assert.equal(leagueShort.eligible, false);
  assert.match(leagueShort.reason, /liga insuficiente/);
  const teamShort = estimateHistoricalTeamStrength(history, fixture, { minTeamMatches: 4 });
  assert.equal(teamShort.eligible, false);
  assert.match(teamShort.reason, /equipas insuficiente/);
});

test("estimator validates options and fixture", () => {
  assert.throws(() => estimateHistoricalTeamStrength(history, fixture, { priorWeight: -1 }), RangeError);
  const invalid = estimateHistoricalTeamStrength(history, { ...fixture, kickoff:"bad-date" });
  assert.equal(invalid.eligible, false);
  assert.match(invalid.reason, /inválido/);
});


test("time decay gives more influence to recent verified results", () => {
  const recent = [
    ...history,
    ...Array.from({length: 8}, (_, i) => ({
      leagueId:"L", kickoff:`2026-01-${String(9 + i).padStart(2,"0")}`,
      home:"Casa A", away:"Rival "+(i+11), homeGoals:4, awayGoals:0
    }))
  ];
  const fixtureSoon = { ...fixture, kickoff:"2026-01-18T00:00:00Z" };
  const estimate = estimateHistoricalTeamStrength(recent, fixtureSoon, { halfLifeDays: 30 });
  const longHalfLife = estimateHistoricalTeamStrength(recent, fixtureSoon, { halfLifeDays: 10000 });
  assert.equal(estimate.eligible, true);
  assert.ok(estimate.homeXg > 0);
  assert.ok(longHalfLife.homeXg > 0);
  assert.notEqual(estimate.homeXg, longHalfLife.homeXg);
});

test("opponent-adjusted ratings are finite and remain bounded for extreme scores", () => {
  const extreme = history.map((row, index) => ({
    ...row,
    homeGoals: index % 2 ? 0 : 12,
    awayGoals: index % 2 ? 11 : 0
  }));
  const result = estimateHistoricalTeamStrength(extreme, fixture, { iterations: 800, ridge: 0.2 });
  assert.equal(result.eligible, true);
  for (const value of [result.homeAttack,result.homeDefence,result.awayAttack,result.awayDefence,result.homeXg,result.awayXg]) {
    assert.ok(Number.isFinite(value));
  }
  assert.ok(result.homeXg > 0 && result.homeXg <= 10);
  assert.ok(result.awayXg > 0 && result.awayXg <= 10);
});

test("venue-specific ratings keep home and away performance in separate contexts", () => {
  const mixedVenueHistory = [
    ...history,
    ...Array.from({ length: 4 }, (_, i) => ({
      leagueId:"L", kickoff:`2026-01-${String(9 + i).padStart(2,"0")}`,
      home:"Rival "+(i+20), away:"Casa A", homeGoals:3, awayGoals:0
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      leagueId:"L", kickoff:`2026-01-${String(13 + i).padStart(2,"0")}`,
      home:"Fora B", away:"Rival "+(i+30), homeGoals:0, awayGoals:3
    }))
  ];
  const venueFixture = { ...fixture, kickoff:"2026-01-20T00:00:00Z" };
  const result = estimateHistoricalTeamStrength(mixedVenueHistory, venueFixture);
  assert.equal(result.eligible, true);
  // The fixture uses Casa A's home attack and Fora B's away attack,
  // not their contrasting performances in the opposite venue.
  assert.ok(result.homeAttack > 1);
  assert.ok(result.awayAttack > 1);
  assert.ok(result.homeDefence > 0 && result.awayDefence > 0);
  assert.ok(result.homeXg > 0 && result.awayXg > 0);
});


test("matches historical teams despite case and whitespace variations", () => {
  const varied = history.map(row => ({
    ...row,
    home: row.home === "Casa A" ? "  casa   a " : row.home,
    away: row.away === "Fora B" ? " FORA\tB " : row.away
  }));
  const result = estimateHistoricalTeamStrength(varied, {
    ...fixture, home: "CASA\tA", away: " fora  b "
  });
  assert.equal(result.eligible, true);
  assert.equal(result.homeMatches, 3);
  assert.equal(result.awayMatches, 3);
});

test("large league sample preserves strong-vs-weak separation without vanishing gradient under ridge", () => {
  const teams = ["Forte FC", "Fraco FC", "Medio 1", "Medio 2", "Medio 3", "Medio 4", "Medio 5", "Medio 6"];
  const bigHistory = [];
  let day = 1;
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < teams.length; i++) {
      for (let j = 0; j < teams.length; j++) {
        if (i === j) continue;
        const h = teams[i];
        const a = teams[j];
        const homeGoals = h === "Forte FC" ? 3 : h === "Fraco FC" ? 0 : 1;
        const awayGoals = a === "Forte FC" ? 2 : a === "Fraco FC" ? 0 : 1;
        bigHistory.push({
          leagueId: "BIG",
          kickoff: new Date(Date.UTC(2026, 0, 1) + day * 43_200_000).toISOString(),
          home: h,
          away: a,
          homeGoals,
          awayGoals
        });
        day++;
      }
    }
  }
  const res = estimateHistoricalTeamStrength(bigHistory, {
    leagueId: "BIG",
    kickoff: "2027-01-01T00:00:00Z",
    home: "Forte FC",
    away: "Fraco FC"
  });
  assert.equal(res.eligible, true);
  assert.ok(res.leagueMatches > 200);
  assert.ok(res.homeAttack > 1.4, `expected homeAttack > 1.4, got ${res.homeAttack}`);
  assert.ok(res.awayAttack < 0.75, `expected awayAttack < 0.75, got ${res.awayAttack}`);
  assert.ok(res.homeXg > res.awayXg * 2.5);
  assert.ok(res.empiricalRho !== undefined && res.empiricalRho >= -0.16 && res.empiricalRho <= 0.02);
});

test("multi-fixture warm-start cache preserves exact cutoffs and invalidates cleanly on array mutation", () => {
  const f1 = estimateHistoricalTeamStrength(history, { leagueId: "L", kickoff: "2026-01-10T15:00:00Z", home: "Casa A", away: "Fora B" });
  const f2 = estimateHistoricalTeamStrength(history, { leagueId: "L", kickoff: "2026-01-10T19:00:00Z", home: "Casa A", away: "Fora B" });
  assert.equal(f1.eligible, true);
  assert.equal(f2.eligible, true);
  assert.ok(Math.abs(f1.homeXg - f2.homeXg) < 0.02);

  // Mutating records in-place must rebuild cache cleanly
  const mutable = [...history];
  const beforePush = estimateHistoricalTeamStrength(mutable, { leagueId: "L", kickoff: "2026-01-15T15:00:00Z", home: "Casa A", away: "Fora B" });
  mutable.push({ leagueId: "L", kickoff: "2026-01-12T15:00:00Z", home: "Casa A", away: "Rival 10", homeGoals: 6, awayGoals: 0 });
  const afterPush = estimateHistoricalTeamStrength(mutable, { leagueId: "L", kickoff: "2026-01-15T15:00:00Z", home: "Casa A", away: "Fora B" });
  assert.notEqual(afterPush.homeXg, beforePush.homeXg);
  assert.equal(afterPush.leagueMatches, beforePush.leagueMatches + 1);
});
