import test from "node:test";
import assert from "node:assert/strict";
import { buildHistoricalTeamTable } from "./historical-team-stats.ts";

const rows = [
 {leagueId:"L",kickoff:"2026-01-01T12:00:00Z",home:"Alpha",away:"Beta",homeGoals:2,awayGoals:0},
 {leagueId:"L",kickoff:"2026-01-02T12:00:00Z",home:"Beta",away:"Gamma",homeGoals:1,awayGoals:1},
 {leagueId:"L",kickoff:"2026-01-03T12:00:00Z",home:"Gamma",away:"Alpha",homeGoals:3,awayGoals:1},
 {leagueId:"L",kickoff:"2026-01-04T12:00:00Z",home:"Alpha",away:"Beta",homeGoals:0,awayGoals:0},
 {leagueId:"OTHER",kickoff:"2026-01-05T12:00:00Z",home:"Alpha",away:"Delta",homeGoals:9,awayGoals:0}
];

test("builds standings with points, goal difference and stable tie-breaks",()=>{
 const table=buildHistoricalTeamTable(rows,"L");
 assert.deepEqual(table.map(t=>[t.team,t.played,t.points,t.goalDifference]),[
  ["Gamma",2,4,2],["Alpha",3,4,0],["Beta",3,2,-2]
 ]);
});

test("computes home away, clean sheet, failed-to-score and per-match rates",()=>{
 const alpha=buildHistoricalTeamTable(rows,"L").find(t=>t.team==="Alpha");
 assert.ok(alpha);
 assert.equal(alpha.homePlayed,2);
 assert.equal(alpha.awayPlayed,1);
 assert.equal(alpha.homeWins,1);
 assert.equal(alpha.homeDraws,1);
 assert.equal(alpha.homeLosses,0);
 assert.equal(alpha.awayWins,0);
 assert.equal(alpha.awayLosses,1);
 assert.equal(alpha.homeGoalsFor,2);
 assert.equal(alpha.homeGoalsAgainst,0);
 assert.equal(alpha.awayGoalsFor,1);
 assert.equal(alpha.awayGoalsAgainst,3);
 assert.equal(alpha.cleanSheets,2);
 assert.equal(alpha.failedToScore,1);
 assert.equal(alpha.goalsFor,3);
 assert.equal(alpha.goalsAgainst,3);
 assert.equal(alpha.goalsForPerMatch,1);
 assert.equal(alpha.goalsAgainstPerMatch,1);
});

test("keeps five most recent form entries in chronological order",()=>{
 const alpha=buildHistoricalTeamTable(rows,"L").find(t=>t.team==="Alpha");
 assert.deepEqual(alpha?.recentForm,["W","L","D"]);
 assert.equal(alpha?.lastMatch,"2026-01-04T12:00:00.000Z");
});

test("ignores malformed records and other competitions",()=>{
 const table=buildHistoricalTeamTable([...rows,
  {...rows[0],homeGoals:-1},
  {...rows[0],kickoff:"invalid"},
  {...rows[0],home:" Alpha ",away:"alpha"}
 ],"L");
 assert.equal(table.find(t=>t.team==="Alpha")?.played,3);
 assert.equal(buildHistoricalTeamTable(rows,"").length,0);
});


test("performance rankings separate attack, defence and venue performance", async () => {
  const { buildHistoricalPerformanceRankings } = await import("./historical-team-stats.ts");
  const rows = [
    { leagueId:"L", kickoff:"2026-01-01", home:"A", away:"B", homeGoals:3, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-02", home:"B", away:"A", homeGoals:1, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-03", home:"A", away:"C", homeGoals:2, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-04", home:"C", away:"B", homeGoals:0, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-05", home:"B", away:"A", homeGoals:0, awayGoals:2 },
    { leagueId:"L", kickoff:"2026-01-06", home:"A", away:"C", homeGoals:1, awayGoals:0 }
  ];
  const ranking = buildHistoricalPerformanceRankings(rows, "L", 3);
  assert.equal(ranking.length, 3);
  assert.equal(ranking[0].team, "A");
  assert.ok(ranking[0].goalsForPerMatch > 0);
  assert.ok(ranking[0].homePointsPerMatch > 0);
  assert.throws(() => buildHistoricalPerformanceRankings(rows, "L", 0), RangeError);
});

test("team evolution is chronological and excludes other league results", async () => {
  const { buildHistoricalTeamEvolution } = await import("./historical-team-stats.ts");
  const rows = [
    { leagueId:"L", kickoff:"2026-01-02", home:"A", away:"B", homeGoals:2, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-01", home:"B", away:"A", homeGoals:1, awayGoals:1 },
    { leagueId:"L", kickoff:"2026-01-03", home:"A", away:"C", homeGoals:0, awayGoals:1 },
    { leagueId:"OTHER", kickoff:"2026-01-04", home:"A", away:"D", homeGoals:9, awayGoals:0 },
    { leagueId:"L", kickoff:"2026-01-05", home:"A", away:"B", homeGoals:9, awayGoals:0 }
  ];
  const trend = buildHistoricalTeamEvolution(rows, "L", "A");
  assert.equal(trend.length, 4);
  assert.equal(trend[0].kickoff, "2026-01-01");
  assert.equal(trend[0].cumulativePoints, 1);
  assert.equal(trend[2].cumulativeGoalsFor, 3);
  assert.equal(trend[2].result, "L");
  assert.equal(trend[3].cumulativeGoalsFor, 12);
  assert.equal(trend[3].result, "W");
});


test("groups team names that differ only by repeated spaces or tabs", () => {
  const table = buildHistoricalTeamTable([
    ...rows,
    { ...rows[0], home: "  Alpha   ", away: "Beta\t" }
  ], "L");
  assert.equal(table.find(team => team.team === "Alpha")?.played, 4);
  assert.equal(table.find(team => team.team === "Beta")?.played, 4);
});


test("aggregates corner and card history only across matches with complete statistic pairs", () => {
  const records = [
    { leagueId:"L", kickoff:"2026-01-01T12:00:00Z", home:"Alpha", away:"Beta", homeGoals:1, awayGoals:0,
      homeCorners:8, awayCorners:3, homeYellowCards:2, awayYellowCards:1, homeRedCards:0, awayRedCards:0 },
    { leagueId:"L", kickoff:"2026-01-02T12:00:00Z", home:"Beta", away:"Alpha", homeGoals:0, awayGoals:2,
      homeCorners:4, awayCorners:7, homeYellowCards:3, awayYellowCards:2, homeRedCards:1, awayRedCards:0 },
    { leagueId:"L", kickoff:"2026-01-03T12:00:00Z", home:"Alpha", away:"Gamma", homeGoals:0, awayGoals:0, homeCorners:5 }
  ];
  const alpha = buildHistoricalTeamTable(records, "L").find(team => team.team === "Alpha");
  assert.ok(alpha);
  assert.equal(alpha.played, 3);
  assert.equal(alpha.cornersFor, 15);
  assert.equal(alpha.cornersAgainst, 7);
  assert.equal(alpha.cornerMatches, 2);
  assert.equal(alpha.yellowCards, 4);
  assert.equal(alpha.yellowCardMatches, 2);
  assert.equal(alpha.redCards, 0);
  assert.equal(alpha.redCardMatches, 2);
  const beta = buildHistoricalTeamTable(records, "L").find(team => team.team === "Beta");
  assert.equal(beta?.cornersFor, 10);
  assert.equal(beta?.yellowCards, 4);
  assert.equal(beta?.redCards, 1);
});
