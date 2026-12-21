import test from "node:test";
import assert from "node:assert/strict";
import {runMarketDebate as runMarketDebateRaw} from "./market-debate.ts";
import type { MatchView } from "./football.ts";

/** Os testes das regras do juiz assumem um modelo validado. */
const runMarketDebate=(match:MatchView,context?:Parameters<typeof runMarketDebateRaw>[1])=>runMarketDebateRaw(match,context,{modelEdgeValidated:true});
const base: MatchView = {id:"1",league:"Liga",leagueId:"por.1",home:"Casa",away:"Fora",kickoff:"2099-01-01T18:00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,formHome:"WWWDW",formAway:"WDDWL",model:{home:.8,draw:.1,away:.1,over25:.6,btts:.4},modelRaw:{home:.8,draw:.1,away:.1},markets:[{name:"1",probability:.8,group:"Resultado"},{name:"Over 2,5",probability:.7,group:"Total de golos"}],homeXg:2,awayXg:.5,odds:{home:1.5,draw:5,away:7},book:"Book",modelSource:"historical-strength",historicalMatches:30};
test("each market has aggressive, neutral and positive profiles but shares one model probability",()=>{const r=runMarketDebate(base);assert.equal(r.debates.length,2);for(const d of r.debates){assert.deepEqual(d.agents.map(a=>a.stance),["agressivo","neutro","positivo"]);assert.ok(d.agents.every(a=>a.probability===d.probability));}});
test("judge requires odds above 1.40, at least 3% edge, 2% EV and consensus",()=>{const r=runMarketDebate(base);assert.equal(r.selection?.market,"1");assert.equal(r.selection?.threshold,.75);assert.equal(r.selection?.consensus,3);assert.ok((r.selection?.edge??0)>=.03);assert.ok((r.selection?.expectedValue??0)>=.02);});
test("no verified odds means no recommendation, even with high probability",()=>{const r=runMarketDebate({...base,odds:null});assert.equal(r.selection,null);assert.equal(r.decision,"sem aposta");assert.ok(r.debates.every(d=>d.judgeDecision==="sem odds verificadas"));});
test("live markets are not evaluated using pre-match prices",()=>{const r=runMarketDebate({...base,phase:"in"});assert.equal(r.selection,null);assert.match(r.reason,/live/);});
test("probability below 75 percent is considered only after descending one-point steps",()=>{const r=runMarketDebate({...base,markets:[{name:"1",probability:.72,group:"Resultado"}]});assert.equal(r.selection?.threshold,.72);});
test("rejects an apparent positive EV when the model edge over fair market odds is below 3%",()=>{const r=runMarketDebate({...base,markets:[{name:"1",probability:.64,group:"Resultado"}]});assert.equal(r.selection,null);assert.equal(r.debates[0].judgeDecision,"valor insuficiente");assert.ok((r.debates[0].edge??1)<.03);});
test("rejects incomplete or implausible 1X2 overround instead of inventing fair odds",()=>{const r=runMarketDebate({...base,odds:{home:1.2,draw:1.2,away:1.2}});assert.equal(r.selection,null);assert.equal(r.debates[0].judgeDecision,"dados insuficientes");assert.equal(r.debates[0].fairMarketProbability,null);});
test("does not let the positive or aggressive profile bypass the neutral evidence gates",()=>{const r=runMarketDebate({...base,markets:[{name:"1",probability:.68,group:"Resultado"}]});assert.equal(r.selection,null);assert.notEqual(r.debates[0].agents[1].vote,"aprovar");assert.ok((r.debates[0].edge??1)<.03);});

test("computes Quarter-Kelly, overround, and unanimous consensus strength on eligible selection",()=>{
  const r=runMarketDebate(base);
  assert.ok(r.selection);
  assert.ok(r.selection.kellyFraction>0&&r.selection.kellyFraction<=0.05);
  assert.ok(r.selection.overround!==null&&r.selection.overround>=1);
  assert.equal(r.debates[0].consensusStrength,"unânime");
  assert.ok(r.confidenceScore>=60);
  assert.match(r.formContext,/Forma casa/);
});

test("evaluates Over/Under 2,5 market odds from ESPN Summary context when 1X2 has no edge",()=>{
  const noEdge1x2={
    ...base,
    modelRaw:{home:0.50,draw:0.25,away:0.25},
    odds:{home:1.90,draw:3.60,away:3.80},
    markets:[
      {name:"1",probability:0.50,group:"Resultado"},
      {name:"Over 2,5",probability:0.66,group:"Total de golos"},
    ],
  };
  const ctx={
    eventId:"1",leagueId:"por.1",fetchedAt:"2099-01-01T12:00:00Z",
    standings:null,lastFive:null,availability:null,seasonStats:null,
    lineMovement:{provider:"DraftKings",openHomeOdds:null,closeHomeOdds:null,openDrawOdds:null,closeDrawOdds:null,openAwayOdds:null,closeAwayOdds:null,overUnderLine:2.5,overOdds:1.95,underOdds:1.90,spreadLine:null},
  };
  const verdict=runMarketDebate(noEdge1x2,ctx);
  assert.equal(verdict.decision,"aposta consensual");
  assert.equal(verdict.selection?.market,"Over 2,5");
  assert.equal(verdict.selection?.odds,1.95);
});

test("without a validated model the judge explains the theoretical value but never selects a bet",()=>{
  const r=runMarketDebateRaw(base,null,{modelEdgeValidated:false});
  assert.equal(r.selection,null);
  assert.equal(r.decision,"sem aposta");
  assert.match(r.reason,/só para observação/);
  assert.ok(r.debates.every((d)=>d.kellyFraction===0));
});
