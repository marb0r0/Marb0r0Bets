import test from "node:test";
import assert from "node:assert/strict";
import {calculateAgentScorecards} from "./agent-performance.ts";
test("creates three distinct threshold scorecards per market",()=>{const records=Array.from({length:25},(_,i)=>({markets:{"Over 2.5":{probability:.73,outcome:i<18}}}));const rows=calculateAgentScorecards(records);assert.equal(rows.length,3);assert.deepEqual(rows.map(x=>x.stance),["agressivo","neutro","positivo"]);assert.deepEqual(rows.map(x=>x.observations),[25,0,25]);});
test("does not call a specialist reliable before 20 resolved picks",()=>{const records=Array.from({length:19},()=>({markets:{"1":{probability:.9,outcome:true}}}));const rows=calculateAgentScorecards(records);assert.ok(rows.every(x=>!x.eligible&&x.status==="amostra insuficiente"));});
test("ignores unresolved or invalid probabilities",()=>{const rows=calculateAgentScorecards([{markets:{"1":{probability:.9}}},{markets:{"1":{probability:1.2,outcome:true}}}]);assert.equal(rows.length,0);});
test("wilson lower confidence bound prevents small perfect runs being treated as certainty",()=>{const rows=calculateAgentScorecards(Array.from({length:20},()=>({markets:{"1":{probability:.9,outcome:true}}})));assert.ok(rows.every(x=>x.wilsonLower!==null&&x.wilsonLower<1));});
