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
