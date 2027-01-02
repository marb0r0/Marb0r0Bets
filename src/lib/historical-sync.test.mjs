import test from "node:test";
import assert from "node:assert/strict";
import { HISTORICAL_RESULTS_KEY, loadHistoricalResults } from "./historical-ledger.ts";
import { bootstrapActiveLeaguesHistory, syncEspnHistoricalMatchStatistics, syncEspnHistoricalResults } from "./historical-sync.ts";

function storage(){
 const data=new Map();
 return {getItem:(key)=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
}
function response(events,ok=true){return {ok,json:async()=>({events})};}
const completed=(date,home="Home FC",away="Away FC",h="2",a="1",id="1001")=>({
 id,date,status:{type:{state:"post"}},competitions:[{competitors:[
  {homeAway:"home",score:h,team:{displayName:home}},
  {homeAway:"away",score:a,team:{displayName:away}}
 ]}]
});

test("sync imports only completed matches with valid final scores",async()=>{
 const db=storage();
 const calls=[];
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

test("bootstrapActiveLeaguesHistory populates active sparse leagues and respects cooldown",async()=>{
 const db=storage();
 const matches=[
  {leagueId:"por.1",phase:"pre",odds:{home:1.8,draw:3.4,away:4.2}},
  {leagueId:"eng.1",phase:"pre",odds:null},
  {leagueId:"esp.1",phase:"post",odds:null}
 ];
 let fetchCount=0;
 const fetcher=async(url)=>{
  fetchCount++;
  const day=url.slice(-8);
  const iso=`${day.slice(0,4)}-${day.slice(4,6)}-${day.slice(6,8)}T18:00:00Z`;
  return response([completed(iso,"Team A","Team B","2","1")]);
 };
 const first=await bootstrapActiveLeaguesHistory(db,matches,{
  daysBack:3,targetMinMatches:10,nowMs:Date.parse("2026-03-10T12:00:00Z"),fetcher
 });
 assert.deepEqual(first.syncedLeagues,["por.1","eng.1"]);
 assert.equal(first.imported,6);
 assert.equal(first.skippedCooldown,false);
 assert.equal(fetchCount,6);

 // Immediate second call skips under cooldown without extra network fetches
 const second=await bootstrapActiveLeaguesHistory(db,matches,{
  daysBack:3,targetMinMatches:10,nowMs:Date.parse("2026-03-10T12:05:00Z"),fetcher
 });
 assert.equal(second.skippedCooldown,true);
 assert.equal(second.syncedLeagues.length,0);
 assert.equal(fetchCount,6);

 // Force bypasses cooldown
 const forced=await bootstrapActiveLeaguesHistory(db,matches,{
  daysBack:2,targetMinMatches:10,force:true,nowMs:Date.parse("2026-03-10T12:05:00Z"),fetcher
 });
 assert.equal(forced.skippedCooldown,false);
 assert.equal(forced.syncedLeagues.length,2);
});


test("syncs explicit final corners and cards from ESPN summaries into existing fixtures", async () => {
 const db=storage();
 const event=completed("2026-04-01T18:00:00Z","Home FC","Away FC","2","1","98765");
 await syncEspnHistoricalResults(db,"por.1","2026-04-01","2026-04-01",async()=>response([event]));
 const calls=[];
 const report=await syncEspnHistoricalMatchStatistics(db,"por.1","2026-04-01","2026-04-01",{
  fetcher:async(url)=>{
   calls.push(url);
   if(url.includes("/scoreboard?")) return response([event]);
   return {ok:true,json:async()=>({boxscore:{teams:[
    {homeAway:"home",statistics:[
     {name:"wonCorners",displayValue:"8"},
     {name:"yellowCards",displayValue:"2"},
     {name:"redCards",displayValue:"0"}
    ]},
    {homeAway:"away",statistics:[
     {name:"wonCorners",displayValue:"4"},
     {name:"yellowCards",displayValue:"3"},
     {name:"redCards",displayValue:"1"}
    ]}
   ]}})};
  }
 });
 assert.equal(calls.length,2);
 assert.equal(report.checkedMatches,1);
 assert.equal(report.enrichedMatches,1);
 const [saved]=loadHistoricalResults(db);
 assert.equal(saved.homeCorners,8);
 assert.equal(saved.awayCorners,4);
 assert.equal(saved.homeYellowCards,2);
 assert.equal(saved.awayYellowCards,3);
 assert.equal(saved.homeRedCards,0);
 assert.equal(saved.awayRedCards,1);
});

test("does not enrich historical fixtures from partial or non-numeric summary statistics", async () => {
 const db=storage();
 const event=completed("2026-04-02T18:00:00Z","Home FC","Away FC","1","0","98766");
 await syncEspnHistoricalResults(db,"por.1","2026-04-02","2026-04-02",async()=>response([event]));
 const report=await syncEspnHistoricalMatchStatistics(db,"por.1","2026-04-02","2026-04-02",{
  fetcher:async(url)=>{
   if(url.includes("/scoreboard?")) return response([event]);
   return {ok:true,json:async()=>({boxscore:{teams:[
    {homeAway:"home",statistics:[{name:"wonCorners",displayValue:"8"},{name:"yellowCards",displayValue:"2"}]},
    {homeAway:"away",statistics:[{name:"wonCorners",displayValue:"4%"}]}
   ]}})};
  }
 });
 assert.equal(report.enrichedMatches,0);
 const [saved]=loadHistoricalResults(db);
 assert.equal(saved.homeCorners,undefined);
 assert.equal(saved.homeYellowCards,undefined);
});

test("limits historical detail fetches and validates the requested cap", async () => {
 const db=storage();
 let summaries=0;
 const events=Array.from({length:4},(_,i)=>completed(`2026-04-03T${10+i}:00:00Z`,`Home ${i}`,`Away ${i}`, "1","0",String(99000+i)));
 const report=await syncEspnHistoricalMatchStatistics(db,"por.1","2026-04-03","2026-04-03",{
  maxMatches:2,
  fetcher:async(url)=>{
   if(url.includes("/scoreboard?")) return response(events);
   summaries++;
   return {ok:true,json:async()=>({boxscore:{teams:[]}})};
  }
 });
 assert.equal(report.checkedMatches,2);
 assert.equal(summaries,2);
 await assert.rejects(()=>syncEspnHistoricalMatchStatistics(db,"por.1","2026-04-03","2026-04-03",{maxMatches:101}),RangeError);
});

test("uma fonte que recusa o navegador não é martelada dia a dia", async () => {
  const store = new Map(), db = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
  let calls = 0; const refused = async () => { calls++; throw new TypeError("Failed to fetch"); };
  const report = await syncEspnHistoricalResults(db, "eng.5", "2026-12-01", "2026-12-21", refused);
  assert.equal(calls, 3); assert.equal(report.failedDays.length, 21);
  calls = 0; await bootstrapActiveLeaguesHistory(db, ["a.1", "b.1", "c.1"].map((leagueId) => ({ leagueId, phase: "pre" })), { fetcher: refused }); assert.equal(calls, 3, "pára também nas outras ligas");
  const again = (nowMs) => bootstrapActiveLeaguesHistory(db, [{ leagueId: "a.1", phase: "pre" }], { fetcher: refused, nowMs });
  await again(Date.now() + 60_000); assert.equal(calls, 3, "na página seguinte não volta a pedir"); await again(Date.now() + 2 * 3_600_000); assert.equal(calls, 6, "mais tarde tenta outra vez");
});
