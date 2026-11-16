import test from "node:test";
import assert from "node:assert/strict";
import { HISTORICAL_RESULTS_KEY, loadHistoricalResults } from "./historical-ledger.ts";
import { syncEspnHistoricalResults } from "./historical-sync.ts";

function storage(){
 const data=new Map<string,string>();
 return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value)};
}
function response(events:any[],ok=true){return {ok,json:async()=>({events})} as Response;}
const completed=(date:string,home="Home FC",away="Away FC",h="2",a="1")=>({
 date,status:{type:{state:"post"}},competitions:[{competitors:[
  {homeAway:"home",score:h,team:{displayName:home}},
  {homeAway:"away",score:a,team:{displayName:away}}
 ]}]
});

test("sync imports only completed matches with valid final scores",async()=>{
 const db=storage();
 const calls:string[]=[];
 const report=await syncEspnHistoricalResults(db,"por.1","2026-01-01","2026-01-03",async(url)=>{
  calls.push(url);
  const day=url.slice(-8);
  if(day==="20260101")return response([completed("2026-01-01T18:00:00Z")]);
  if(day==="20260102")return response([
   {...completed("2026-01-02T18:00:00Z"),status:{type:{state:"in"}}},
   completed("2026-01-02T19:00:00Z","Bad","Score","-1","2"),
   completed("2026-01-02T20:00:00Z","Missing","Score","1","")
  ]);
  return response([]);
 });
 assert.equal(calls.length,3);
 assert.deepEqual(report,{imported:1,duplicates:0,invalid:0,total:1,requestedDays:3,successfulDays:3,failedDays:[],source:"ESPN public scoreboard"});
 assert.equal(loadHistoricalResults(db)[0].source,"ESPN public scoreboard");
});

test("sync deduplicates results across repeated runs",async()=>{
 const db=storage();
 const fetcher=async()=>response([completed("2026-02-01T18:00:00Z")]);
 const first=await syncEspnHistoricalResults(db,"eng.1","2026-02-01","2026-02-01",fetcher);
 const second=await syncEspnHistoricalResults(db,"eng.1","2026-02-01","2026-02-01",fetcher);
 assert.equal(first.imported,1);
 assert.equal(second.imported,0);
 assert.equal(second.duplicates,1);
 assert.equal(db.getItem(HISTORICAL_RESULTS_KEY)!==null,true);
});

test("sync reports failed dates without discarding successful days",async()=>{
 const db=storage();
 const report=await syncEspnHistoricalResults(db,"esp.1","2026-03-01","2026-03-02",async(url)=>{
  if(url.endsWith("20260301"))throw new Error("network");
  return response([completed("2026-03-02T12:00:00Z")]);
 });
 assert.equal(report.successfulDays,1);
 assert.deepEqual(report.failedDays,["2026-03-01"]);
 assert.equal(report.imported,1);
});

test("sync validates competition and date range limits before fetching",async()=>{
 const db=storage();
 let calls=0;const fetcher=async()=>{calls++;return response([]);};
 await assert.rejects(()=>syncEspnHistoricalResults(db,"","2026-01-01","2026-01-01",fetcher),/Identificador/);
 await assert.rejects(()=>syncEspnHistoricalResults(db,"por.1","2026-02-02","2026-02-01",fetcher),/posterior/);
 await assert.rejects(()=>syncEspnHistoricalResults(db,"por.1","2026-01-01","2026-02-01",fetcher),/31 dias/);
 await assert.rejects(()=>syncEspnHistoricalResults(db,"por.1","invalid","2026-01-01",fetcher),/Datas inválidas/);
 assert.equal(calls,0);
});
