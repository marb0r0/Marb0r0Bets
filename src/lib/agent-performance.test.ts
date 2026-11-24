import test from "node:test";
import assert from "node:assert/strict";
import {calculateAgentScorecards} from "./agent-performance.ts";
test("creates three distinct threshold scorecards per market",()=>{const records=Array.from({length:25},(_,i)=>({markets:{"Over 2.5":{probability:.73,outcome:i<18}}}));const rows=calculateAgentScorecards(records);assert.equal(rows.length,3);assert.deepEqual(rows.map(x=>x.stance),["agressivo","neutro","positivo"]);assert.deepEqual(rows.map(x=>x.observations),[25,0,25]);});
test("does not call a specialist reliable before 20 resolved picks",()=>{const records=Array.from({length:19},()=>({markets:{"1":{probability:.9,outcome:true}}}));const rows=calculateAgentScorecards(records);assert.ok(rows.every(x=>!x.eligible&&x.status==="amostra insuficiente"));});
test("ignores unresolved or invalid probabilities",()=>{const rows=calculateAgentScorecards([{markets:{"1":{probability:.9}}},{markets:{"1":{probability:1.2,outcome:true}}}]);assert.equal(rows.length,0);});
test("wilson lower confidence bound prevents small perfect runs being treated as certainty",()=>{const rows=calculateAgentScorecards(Array.from({length:20},()=>({markets:{"1":{probability:.9,outcome:true}}})));assert.ok(rows.every(x=>x.wilsonLower!==null&&x.wilsonLower<1));});
test("compares selected picks with the market base rate and scores probability calibration",()=>{const records=Array.from({length:30},(_,i)=>({markets:{"Over 2.5":{probability:i<20?.8:.4,outcome:i<18}}}));const rows=calculateAgentScorecards(records);const aggressive=rows.find(x=>x.stance==="agressivo")!;assert.equal(aggressive.observations,20);assert.equal(aggressive.baselineRate,18/30);assert.equal(aggressive.hitRate,18/20);assert.ok(aggressive.lift!>0);assert.ok(aggressive.brier!==null&&aggressive.brier>=0);assert.ok(aggressive.logLoss!==null&&aggressive.logLoss>=0);});
test("handles zero and one probabilities without infinite log loss",()=>{const rows=calculateAgentScorecards([{markets:{"1":{probability:1,outcome:true}}}]);assert.ok(rows.every(x=>x.logLoss===null||Number.isFinite(x.logLoss)));});

test("calculates flat-stake ROI only from selected picks with captured odds",()=>{const records=Array.from({length:30},(_,i)=>({markets:{"1":{probability:.8,outcome:i<20,odds:i===29?undefined:2}}}));const rows=calculateAgentScorecards(records);const aggressive=rows.find(x=>x.stance==="agressivo")!;assert.equal(aggressive.observations,30);assert.equal(aggressive.pricedObservations,29);assert.equal(aggressive.roiEligible,true);assert.ok(aggressive.roi!==null);assert.equal(aggressive.averageOdds,2);assert.ok(Math.abs(aggressive.roi!-(11/29))<1e-10);});
test("does not invent ROI when historical odds are absent",()=>{const rows=calculateAgentScorecards(Array.from({length:30},()=>({markets:{"1":{probability:.9,outcome:true}}})));assert.ok(rows.every(x=>x.pricedObservations===0&&x.roi===null&&!x.roiEligible));});

test("historical validation requires the Wilson lower bound to beat the market baseline",()=>{
 const records=[
  ...Array.from({length:20},(_,i)=>({markets:{"Over 2.5":{probability:.8,outcome:i<12}}})),
  ...Array.from({length:20},()=>({markets:{"Over 2.5":{probability:.4,outcome:true}}}))
 ];
 const aggressive=calculateAgentScorecards(records).find(x=>x.stance==="agressivo")!;
 assert.equal(aggressive.baselineRate,.8);
 assert.equal(aggressive.status,"em avaliação");
});
