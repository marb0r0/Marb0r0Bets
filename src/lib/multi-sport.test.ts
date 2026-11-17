import test from "node:test";
import assert from "node:assert/strict";
import {loadMultiSportBoard} from "./multi-sport.ts";

test("normalizes basketball and tennis scoreboards without inventing odds or predictions",async()=>{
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
  assert.equal(board.failedCompetitions.length,6);
  assert.equal(board.events.length,0);
 }finally{globalThis.fetch=original;}
});
