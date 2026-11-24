import test from "node:test";
import assert from "node:assert/strict";
import {calculateBetMetrics, recordBet, settleBet, loadBetLedger, BET_LEDGER_KEY} from "./bet-ledger.ts";

function memory(){const data=new Map<string,string>();return{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v)}}
const base=(id:string)=>({id,matchId:"m-"+id,match:"Casa vs Fora",league:"Liga",market:"1X2",selection:"Casa",capturedAt:"2026-01-01T10:00:00Z",kickoff:"2026-01-02T10:00:00Z",probability:.6,odds:2,stake:10});

test("records verified snapshot and avoids duplicate ids",()=>{
 const s=memory();recordBet(s,base("a"));recordBet(s,base("a"));
 assert.equal(loadBetLedger(s).length,1);
 assert.equal(s.getItem(BET_LEDGER_KEY)!==null,true);
});
test("rejects invalid probability, odds and stake",()=>{
 const s=memory();
 assert.throws(()=>recordBet(s,{...base("bad"),probability:1.2}));
 assert.throws(()=>recordBet(s,{...base("bad2"),odds:1}));
 assert.throws(()=>recordBet(s,{...base("bad3"),stake:0}));
});
test("settles once and calculates flat-stake ROI and hit rate",()=>{
 const s=memory();recordBet(s,base("win"));recordBet(s,base("loss"));
 settleBet(s,"win","won","2026-01-03T10:00:00Z");settleBet(s,"loss","lost","2026-01-04T10:00:00Z");
 const m=calculateBetMetrics(loadBetLedger(s));
 assert.equal(m.profit,0);assert.equal(m.roi,0);assert.equal(m.hitRate,.5);
 assert.throws(()=>settleBet(s,"win","lost","2026-01-05T10:00:00Z"));
});
test("void bets are excluded from stake and yield denominator",()=>{
 const s=memory();recordBet(s,base("void"));settleBet(s,"void","void","2026-01-03T10:00:00Z");
 const m=calculateBetMetrics(loadBetLedger(s));assert.equal(m.void,1);assert.equal(m.staked,0);assert.equal(m.roi,null);
});
test("reports insufficient sample until thirty settled non-void selections",()=>{
 const s=memory();
 for(let i=0;i<29;i++){recordBet(s,base("b"+i));settleBet(s,"b"+i,i%2?"won":"lost","2026-01-03T10:00:00Z");}
 assert.equal(calculateBetMetrics(loadBetLedger(s)).sampleSufficient,false);
 recordBet(s,base("b29"));settleBet(s,"b29","won","2026-01-03T10:00:00Z");
 assert.equal(calculateBetMetrics(loadBetLedger(s)).sampleSufficient,true);
});

test("imports a valid backup without overwriting existing records or duplicating ids", async()=>{
 const {importBetLedger}=await import("./bet-ledger.ts");
 const s=memory();recordBet(s,base("existing"));
 const result=importBetLedger(s,{schema:"marb0ro-bet-ledger/v1",records:[base("existing"),{...base("new"),status:"pending"}, {...base("bad"),odds:1}]});
 assert.deepEqual(result,{imported:1,skipped:2,total:2});
 assert.deepEqual(loadBetLedger(s).map(r=>r.id),["existing","new"]);
});
test("rejects unsupported backup formats and malformed JSON",async()=>{
 const {importBetLedger}=await import("./bet-ledger.ts");
 const s=memory();
 assert.throws(()=>importBetLedger(s,"not-json"),/JSON válido/);
 assert.throws(()=>importBetLedger(s,{records:[]}),/Formato de cópia incompatível/);
});
test("imports backup JSON text and preserves settled outcomes",async()=>{
 const {importBetLedger}=await import("./bet-ledger.ts");
 const s=memory();
 const record={...base("settled"),status:"won",settledAt:"2026-01-03T10:00:00Z"};
 const result=importBetLedger(s,JSON.stringify({schema:"marb0ro-bet-ledger/v1",exportedAt:"2026-01-04T00:00:00Z",records:[record]}));
 assert.equal(result.imported,1);assert.equal(loadBetLedger(s)[0].status,"won");
});

test("calculates maximum drawdown from the chronological equity peak",()=>{
 const s=memory();
 recordBet(s,{...base("first-win"),stake:10,odds:2});
 recordBet(s,{...base("second-loss"),stake:10,odds:2});
 recordBet(s,{...base("third-loss"),stake:20,odds:2});
 settleBet(s,"first-win","won","2026-01-03T10:00:00Z");
 settleBet(s,"second-loss","lost","2026-01-04T10:00:00Z");
 settleBet(s,"third-loss","lost","2026-01-05T10:00:00Z");
 const metrics=calculateBetMetrics(loadBetLedger(s));
 assert.equal(metrics.profit,-20);
 assert.equal(metrics.maxDrawdown,30);
});
