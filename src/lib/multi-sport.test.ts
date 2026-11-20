import test from "node:test";
import assert from "node:assert/strict";
import {loadMultiSportBoard,loadMultiSportEventSummary,loadMultiSportStandings,normalizeCs2Upcoming,normalizeSportsApiFixtures,parseWinLossRecord} from "./multi-sport.ts";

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

test("parses W-L records, real ESPN odds, linescores, and Log5 analysis on expanded sports",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/hockey/nhl/scoreboard"))return new Response(JSON.stringify({events:[{id:"nhl-1",date:"2026-11-20T00:00:00Z",status:{type:{state:"pre",shortDetail:"Agendado"}},competitions:[{competitors:[{homeAway:"home",records:[{type:"total",summary:"16-4"}],linescores:[{displayValue:"2"},{displayValue:"1"}],team:{id:"1",displayName:"Carolina Hurricanes"}},{homeAway:"away",records:[{type:"total",summary:"6-14"}],linescores:[{displayValue:"0"},{displayValue:"1"}],team:{id:"2",displayName:"Buffalo Sabres"}}],odds:[{provider:{name:"DraftKings"},overUnder:6.5,moneyline:{home:{close:{odds:"-120"}},away:{close:{odds:"+100"}}}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  return new Response(JSON.stringify({events:[]}),{status:200,headers:{"content-type":"application/json"}});
 };
 try{
  const parsed=parseWinLossRecord("16-4");
  assert.equal(parsed.games,20);
  assert.equal(parsed.winPct,0.8);
  const board=await loadMultiSportBoard(4,true,{includeExpandedSports:true});
  const nhl=board.events.find(e=>e.id==="nhl-1");
  assert.ok(nhl);
  assert.equal(nhl.sport,"hockey");
  assert.equal(nhl.homeRecord,"16-4");
  assert.ok(nhl.odds?.homeOdds&&nhl.odds.awayOdds);
  assert.ok(nhl.analysis?.modelProbHome&&nhl.analysis.modelProbHome>0.6);
  assert.equal(nhl.analysis?.bestPlay,null);
  assert.equal(nhl.analysis?.kellyFraction,0);
  assert.equal(nhl.analysis?.validationStatus,"unvalidated");
  assert.equal(nhl.analysis?.recommendationStatus,"blocked_unvalidated");
 }finally{globalThis.fetch=original;}
});

test("normalizes ESPN official standings and event summary",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/standings"))return new Response(JSON.stringify({children:[{name:"Eastern",standings:{entries:[{team:{displayName:"Boston Celtics",abbreviation:"BOS"},stats:[{name:"playoffSeed",value:1},{name:"wins",value:15},{name:"losses",value:3},{name:"winPercent",value:0.833},{name:"avgPointsFor",displayValue:"118.4"},{name:"avgPointsAgainst",displayValue:"107.1"},{name:"differential",displayValue:"+11.3"},{name:"streak",displayValue:"W4"}]}]}}]}),{status:200,headers:{"content-type":"application/json"}});
  if(url.includes("/summary"))return new Response(JSON.stringify({boxscore:{teams:[{homeAway:"home",statistics:[{name:"fgPct",label:"FG%",displayValue:"51.2%"}]},{homeAway:"away",statistics:[{name:"fgPct",label:"FG%",displayValue:"44.8%"}]}]},injuries:[{team:{displayName:"Boston Celtics"},injuries:[{athlete:{displayName:"Player A"},status:"Out"}]}],predictor:{homeTeam:{gameProjection:"68.4"},awayTeam:{gameProjection:"31.6"}}}),{status:200,headers:{"content-type":"application/json"}});
  return new Response("not found",{status:404});
 };
 try{
  const standings=await loadMultiSportStandings("basketball","basketball","nba");
  assert.equal(standings.status,"available");
  assert.equal(standings.groups[0].entries[0].team,"Boston Celtics");
  assert.equal(standings.groups[0].entries[0].wins,15);
  const summary=await loadMultiSportEventSummary("basketball","nba","401910002");
  assert.equal(summary.status,"available");
  assert.equal(summary.teamStats[0].home,"51.2%");
  assert.equal(summary.injuries[0].items[0].player,"Player A");
  assert.equal(summary.predictor?.homePct,68.4);
 }finally{globalThis.fetch=original;}
});

