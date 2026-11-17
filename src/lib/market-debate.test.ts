import test from "node:test";
import assert from "node:assert/strict";
import {runMarketDebate} from "./market-debate.ts";
const base={id:"1",league:"Liga",leagueId:"por.1",home:"Casa",away:"Fora",kickoff:"2099-01-01T18:00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,formHome:"WWWDW",formAway:"WDDWL",model:{home:.8,draw:.1,away:.1,over25:.6,btts:.4},modelRaw:{home:.8,draw:.1,away:.1},markets:[{name:"1",probability:.8,group:"Resultado"},{name:"Over 2,5",probability:.7,group:"Total de golos"}],homeXg:2,awayXg:.5,odds:{home:1.6,draw:5,away:7},book:"Book",modelSource:"historical-strength",historicalMatches:30};
test("each market has aggressive, neutral and positive agents",()=>{const r=runMarketDebate(base);assert.equal(r.debates.length,2);for(const d of r.debates)assert.deepEqual(d.agents.map(a=>a.stance),["agressivo","neutro","positivo"]);});
test("judge applies odds floor, EV and descending probability threshold",()=>{const r=runMarketDebate(base);assert.equal(r.selection?.market,"1");assert.equal(r.selection?.threshold,.75);assert.equal(r.selection?.consensus,3);});
test("no verified odds means no recommendation, even with high probability",()=>{const m={...base,odds:null};const r=runMarketDebate(m);assert.equal(r.selection,null);assert.equal(r.decision,"sem aposta");assert.ok(r.debates.every(d=>d.judgeDecision==="sem odds verificadas"));});
test("live markets are not evaluated using pre-match prices",()=>{const r=runMarketDebate({...base,phase:"in"});assert.equal(r.selection,null);assert.match(r.reason,/live/);});
test("probability below 75 percent is considered only after descending one-point steps",()=>{const m={...base,markets:[{name:"1",probability:.72,group:"Resultado"}]};const r=runMarketDebate(m);assert.equal(r.selection?.threshold,.72);});
