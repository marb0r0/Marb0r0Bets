import test from "node:test";
import assert from "node:assert/strict";
import {loadMultiSportBoard,normalizeCs2Upcoming,normalizeSportsApiFixtures} from "./multi-sport.ts";

test("normalizes free SportsAPI handball and futsal fixtures",()=>{
 const events=normalizeSportsApiFixtures([
  {id:21,sport:"handball",startTime:"2026-11-18T18:00:00Z",status:{type:"inprogress",description:"2nd half"},league:{name:"EHF Champions League"},home:{name:"Team A"},away:{name:"Team B"},homeScore:{current:22},awayScore:{current:20}},
  {id:22,sport:"futsal",startTime:"2026-11-18T19:00:00Z",status:{type:"finished"},league:{name:"Liga Placard"},home:{name:"Futsal A"},away:{name:"Futsal B"},homeScore:{current:3},awayScore:{current:2}}
 ]);
 assert.equal(events.length,2);
 assert.equal(events[0].sport,"handball");
 assert.equal(events[0].phase,"in");
 assert.equal(events[0].homeScore,"22");
 assert.equal(events[1].sport,"futsal");
 assert.equal(events[1].phase,"post");
});

test("normalizes CS2 upcoming fixtures without inventing live scores",()=>{
 const events=normalizeCs2Upcoming({data:[{id:"cs2-1",play_at:"2026-11-19T18:00:00Z",team1:{title:"Team One"},team2:"Team Two",event:{title:"IEM"}}]});
 assert.equal(events.length,1);
 assert.equal(events[0].sport,"cs2");
 assert.equal(events[0].home,"Team One");
 assert.equal(events[0].away,"Team Two");
 assert.equal(events[0].phase,"pre");
 assert.equal(events[0].homeScore,null);
});

test("normalizes basketball and tennis ESPN scoreboards",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/basketball/nba/scoreboard"))return new Response(JSON.stringify({events:[{id:"nba-1",date:"2026-11-19T19:00:00Z",status:{type:{state:"in",shortDetail:"Q2 08:10"}},competitions:[{competitors:[{homeAway:"home",score:"52",team:{displayName:"Boston Celtics"}},{homeAway:"away",score:"48",team:{displayName:"New York Knicks"}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  if(url.includes("/tennis/atp/scoreboard"))return new Response(JSON.stringify({events:[{id:"atp-1",date:"2026-11-19T20:00:00Z",status:{type:{state:"pre",shortDetail:"Agendado"}},competitions:[{competitors:[{homeAway:"home",athlete:{displayName:"Player A"}},{homeAway:"away",athlete:{displayName:"Player B"}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  return new Response(JSON.stringify({events:[]}),{status:200,headers:{"content-type":"application/json"}});
 };
 try{
  const board=await loadMultiSportBoard(2,true);
  assert.equal(board.status,"available");
  assert.equal(board.events.length,2);
  assert.equal(board.events.find(x=>x.id==="nba-1")?.phase,"in");
  assert.equal(board.events.find(x=>x.id==="nba-1")?.homeScore,"52");
  assert.equal(board.events.find(x=>x.id==="atp-1")?.home,"Player A");
 }finally{globalThis.fetch=original;}
});

test("reports unavailable when every scoreboard provider fails",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response("unavailable",{status:503});
 try{
  const board=await loadMultiSportBoard(3,true);
  assert.equal(board.status,"unavailable");
  assert.equal(board.failedCompetitions.length,10);
  assert.equal(board.events.length,0);
 }finally{globalThis.fetch=original;}
});
