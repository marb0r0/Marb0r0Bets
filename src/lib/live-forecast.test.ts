import assert from "node:assert/strict";
import test from "node:test";
import { calculateLiveForecast, parseLiveMinute, type MatchView } from "./football.ts";

const match=(overrides:Partial<MatchView>={}):MatchView=>({
  id:"live-1",league:"Liga Portugal",leagueId:"por.1",home:"Casa FC",away:"Fora FC",
  kickoff:"2026-11-17T19:00:00Z",phase:"in",detail:"60'",homeScore:1,awayScore:0,
  formHome:"WWDWL",formAway:"LDWLL",
  model:{home:.55,draw:.25,away:.2,over25:.5,btts:.48},
  modelRaw:{home:.55,draw:.25,away:.2},markets:[],homeXg:1.6,awayXg:1.1,
  odds:null,book:null,modelSource:"recent-form",historicalMatches:0,...overrides
});

test("parseLiveMinute accepts explicit minutes, stoppage time and half-time",()=>{
  assert.equal(parseLiveMinute("67'"),67);
  assert.equal(parseLiveMinute("90+4'"),90);
  assert.equal(parseLiveMinute("HT - Intervalo"),45);
  assert.equal(parseLiveMinute("2nd Half"),null);
});

test("live forecast conditions final probabilities on current score and clock",()=>{
  const result=calculateLiveForecast(match());
  assert.ok(result);
  assert.equal(result.minute,60);
  assert.ok(Math.abs(result.probabilities.home+result.probabilities.draw+result.probabilities.away-1)<1e-9);
  assert.ok(result.projectedFinal.home>=1);
  assert.ok(result.projectedFinal.away>=0);
  assert.ok(result.bestMarket);
});

test("uses published live xG to adjust remaining goal intensity",()=>{
  const base=calculateLiveForecast(match());
  const adjusted=calculateLiveForecast(match(),[
    {name:"Expected Goals",home:"2.0",away:"0.2",category:"Golos esperados (xG)"}
  ]);
  assert.ok(base&&adjusted);
  assert.equal(adjusted.liveXgUsed,true);
  assert.ok(adjusted.remainingXg.home>base.remainingXg.home);
  assert.ok(adjusted.remainingXg.away<base.remainingXg.away);
});

test("at the end of regulation, projection preserves the current score",()=>{
  const result=calculateLiveForecast(match({detail:"90+5'",homeScore:2,awayScore:1}));
  assert.ok(result);
  assert.equal(result.projectedFinal.home,2);
  assert.equal(result.projectedFinal.away,1);
  assert.equal(result.probabilities.home,1);
});

test("does not create a live forecast without live phase, score or interpretable clock",()=>{
  assert.equal(calculateLiveForecast(match({phase:"pre"})),null);
  assert.equal(calculateLiveForecast(match({homeScore:null})),null);
  assert.equal(calculateLiveForecast(match({detail:"2nd Half"})),null);
});
