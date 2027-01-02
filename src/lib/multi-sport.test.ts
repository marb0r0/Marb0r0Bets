import test from "node:test";
import assert from "node:assert/strict";
import {API_SPORTS_LIGADA} from "./fontes.ts";
import {lisbonDay} from "./hora.ts";
import {evaluateMultiSportEvent,loadMultiSportBoard,loadMultiSportEventSummary,loadMultiSportStandings,normalizeCs2Upcoming,normalizeSportsApiFixtures,parseWinLossRecord} from "./multi-sport.ts";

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

/** Hora de um jogo no dia pedido: o quadro só mostra os que começam nesse dia em Portugal. */
const onDay=(offset:number,time:string)=>`${lisbonDay(Date.now()+offset*86_400_000)}T${time}:00Z`;

test("normalizes basketball and tennis ESPN scoreboards",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/basketball/nba/scoreboard"))return new Response(JSON.stringify({events:[{id:"nba-1",date:onDay(2,"19:00"),status:{type:{state:"in",shortDetail:"Q2 08:10"}},competitions:[{competitors:[{homeAway:"home",score:"52",team:{displayName:"Boston Celtics"}},{homeAway:"away",score:"48",team:{displayName:"New York Knicks"}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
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
  const board=await loadMultiSportBoard(13,true);
  assert.equal(board.status,"unavailable");
  assert.equal(board.failedCompetitions.length,API_SPORTS_LIGADA?11:10);
  assert.equal(board.events.length,0);
 }finally{globalThis.fetch=original;}
});

test("parses W-L records, real ESPN odds, linescores, and Log5 analysis on expanded sports",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/hockey/nhl/scoreboard"))return new Response(JSON.stringify({events:[{id:"nhl-1",date:onDay(4,"20:00"),status:{type:{state:"pre",shortDetail:"Agendado"}},competitions:[{competitors:[{homeAway:"home",records:[{type:"total",summary:"16-4"}],linescores:[{displayValue:"2"},{displayValue:"1"}],team:{id:"1",displayName:"Carolina Hurricanes"}},{homeAway:"away",records:[{type:"total",summary:"6-14"}],linescores:[{displayValue:"0"},{displayValue:"1"}],team:{id:"2",displayName:"Buffalo Sabres"}}],odds:[{provider:{name:"DraftKings"},overUnder:6.5,moneyline:{home:{close:{odds:"-120"}},away:{close:{odds:"+100"}}}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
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

test("builds sport-specific multi-market liveStudy for live NBA, ATP tennis, and NHL events",async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes("/basketball/nba/scoreboard"))return new Response(JSON.stringify({events:[{id:"nba-live",date:onDay(0,"19:00"),status:{type:{state:"in",shortDetail:"Q2 06:00"}},competitions:[{competitors:[{homeAway:"home",score:"66",records:[{type:"total",summary:"14-3"}],team:{displayName:"Boston Celtics"}},{homeAway:"away",score:"61",records:[{type:"total",summary:"8-9"}],team:{displayName:"Miami Heat"}}],odds:[{provider:{name:"DraftKings"},overUnder:218.5,moneyline:{home:{close:{odds:"-180"}},away:{close:{odds:"+155"}}}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  if(url.includes("/tennis/atp/scoreboard"))return new Response(JSON.stringify({events:[{id:"atp-live",date:"2026-11-23T19:00:00Z",status:{type:{state:"in",shortDetail:"2nd"}},competitions:[{competitors:[{homeAway:"home",score:"1",linescores:[{displayValue:"6"},{displayValue:"4"}],athlete:{displayName:"Carlos Alcaraz"}},{homeAway:"away",score:"0",linescores:[{displayValue:"4"},{displayValue:"5"}],athlete:{displayName:"Jannik Sinner"}}],odds:[{provider:{name:"DraftKings"},moneyline:{home:{close:{odds:"-150"}},away:{close:{odds:"+130"}}}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  if(url.includes("/hockey/nhl/scoreboard"))return new Response(JSON.stringify({events:[{id:"nhl-live",date:onDay(0,"19:00"),status:{type:{state:"in",shortDetail:"2nd 10:00"}},competitions:[{competitors:[{homeAway:"home",score:"3",records:[{type:"total",summary:"14-4"}],team:{displayName:"Colorado Avalanche"}},{homeAway:"away",score:"2",records:[{type:"total",summary:"10-8"}],team:{displayName:"Dallas Stars"}}],odds:[{provider:{name:"DraftKings"},overUnder:6.0,moneyline:{home:{close:{odds:"-140"}},away:{close:{odds:"+120"}}}}]}]}]}),{status:200,headers:{"content-type":"application/json"}});
  return new Response(JSON.stringify({events:[]}),{status:200,headers:{"content-type":"application/json"}});
 };
 try{
  const board=await loadMultiSportBoard(0,true,{includeExpandedSports:true});
  const nba=board.events.find(e=>e.id==="nba-live");
  const atp=board.events.find(e=>e.id==="atp-live");
  const nhl=board.events.find(e=>e.id==="nhl-live");
  assert.equal(atp?.detail, "2nd Set");
  assert.ok(nba?.analysis?.liveStudy);
  assert.equal(nba.analysis.liveStudy.sportLabel,"Basquetebol");
  assert.equal(nba.analysis.liveStudy.validationStatus,"unvalidated");
  assert.ok(nba.analysis.liveStudy.topOpportunities.length>=1);
  assert.ok(nba.analysis.liveStudy.projectedTotal!==null&&nba.analysis.liveStudy.projectedTotal>218.5);
  assert.ok(atp?.analysis?.liveStudy);
  assert.equal(atp.analysis.liveStudy.sportLabel,"Ténis");
  assert.ok(atp.analysis.liveStudy.bestPick);
  assert.ok(nhl?.analysis?.liveStudy);
  assert.equal(nhl.analysis.liveStudy.sportLabel,"Hóquei no Gelo");
  assert.ok(nhl.analysis.liveStudy.bestPick);
 }finally{globalThis.fetch=original;}
});

test("enriches evaluateMultiSportEvent with standings, summary, 6-agent council, and preMatchStudy while preserving unvalidated gates",()=>{
 const analysis=evaluateMultiSportEvent(
  {
   id:"nba-enr",sport:"basketball",competition:"NBA",espnSport:"basketball",espnSlug:"nba",
   start:"2026-11-24T00:00:00Z",phase:"pre",detail:"Agendado",
   home:"Boston Celtics",away:"Miami Heat",homeScore:null,awayScore:null,
   homeRecord:"15-3",awayRecord:"8-9",linescores:{home:[],away:[]},
   odds:{provider:"DraftKings",homeOdds:1.45,awayOdds:2.85,overUnder:224.5,details:"BOS -5.5",fairHome:0.66,fairAway:0.34,overround:1.04}
  },
  {
   standings:{
    status:"available",sport:"basketball",espnSport:"basketball",slug:"nba",leagueName:"NBA",groups:[{
     name:"Eastern",
     entries:[
      {team:"Boston Celtics",abbreviation:"BOS",rank:1,wins:15,losses:3,winPct:0.833,avgFor:"119.5",avgAgainst:"107.0",differential:"+12.5",streak:"W5"},
      {team:"Miami Heat",abbreviation:"MIA",rank:8,wins:8,losses:9,winPct:0.471,avgFor:"108.0",avgAgainst:"111.0",differential:"-3.0",streak:"L2"}
     ]
    }]
   },
   summary:{
    status:"available",eventId:"nba-enr",
    teamStats:[{name:"Field Goal %",home:"49%",away:"45%"}],
    injuries:[{team:"Miami Heat",items:[{player:"Starter A",status:"Out"}]}],
    predictor:{homePct:72.0,awayPct:28.0},
    seasonSeriesSummary:null,
    lineMovement:{provider:"DraftKings",spreadOpen:"-4.5",spreadClose:"-5.5",totalOpen:"222.5",totalClose:"224.5",mlHomeOpen:null,mlHomeClose:null,mlAwayOpen:null,mlAwayClose:null}
   }
  }
 );
 assert.ok(analysis);
 assert.equal(analysis.validationStatus,"unvalidated");
 assert.equal(analysis.recommendationStatus,"blocked_unvalidated");
 assert.equal(analysis.bestPlay,null);
 assert.equal(analysis.kellyFraction,0);
 assert.equal(analysis.agentCouncil?.length,6);
 assert.ok(analysis.preMatchStudy);
 assert.ok(analysis.preMatchStudy.projectedTotal!==null&&analysis.preMatchStudy.projectedTotal>215);
 assert.ok(analysis.preMatchStudy.topOpportunities.length>=1);
 assert.ok(analysis.precisionShield);
 assert.ok(["Máxima Precisão","Alta Precisão","Padrão","Retido"].includes(analysis.precisionShield.tier));
 assert.ok(analysis.precisionShield.agreeingFamilies>=1);
 assert.ok(analysis.agentCouncil?.some(a=>a.id==="ms-line-injuries"&&a.status==="executed"&&a.reason.includes("Baixas 0–1")));
});

test("enriches live multi-sport analysis with summary teamStats efficiency while preserving unvalidated gates",()=>{
 const analysis=evaluateMultiSportEvent(
  {
   id:"nba-live-box",sport:"basketball",competition:"NBA",espnSport:"basketball",espnSlug:"nba",
   start:"2026-11-25T00:00:00Z",phase:"in",detail:"Q2 04:00",
   home:"Boston Celtics",away:"Miami Heat",homeScore:"62",awayScore:"59",
   homeRecord:"11-7",awayRecord:"10-8",linescores:{home:["30","32"],away:["29","30"]},
   odds:{provider:"DraftKings",homeOdds:1.75,awayOdds:2.10,overUnder:220.5,details:"BOS -2.5",fairHome:0.55,fairAway:0.45,overround:1.05}
  },
  {
   summary:{
    status:"available",eventId:"nba-live-box",
    teamStats:[{name:"FG%",home:"53.4%",away:"43.1%"}],
    injuries:[],
    predictor:null,
    seasonSeriesSummary:null,
    lineMovement:{provider:"DraftKings",spreadOpen:null,spreadClose:null,totalOpen:"217.5",totalClose:"220.5",mlHomeOpen:null,mlHomeClose:null,mlAwayOpen:null,mlAwayClose:null}
   }
  }
 );
 assert.ok(analysis);
 assert.equal(analysis.validationStatus,"unvalidated");
 assert.equal(analysis.bestPlay,null);
 assert.ok(analysis.liveStudy);
  assert.ok(analysis.liveStudy.topOpportunities.some(o=>o.basisLabel.includes("Boxscore")&&o.note.includes("FG%")));
});

test("detects NHL empty-net late surge, NBA clutch fouling, and live spread/handicap opportunities",()=>{
  const nhlLate=evaluateMultiSportEvent({
    id:"nhl-late",sport:"hockey",competition:"NHL",espnSport:"hockey",espnSlug:"nhl",
    start:"2026-11-25T00:00:00Z",phase:"in",detail:"P3 01:30",
    home:"Toronto Maple Leafs",away:"Boston Bruins",homeScore:"3",awayScore:"2",
    homeRecord:"15-5",awayRecord:"13-7",linescores:{home:["1","1","1"],away:["0","1","1"]},
    odds:{provider:"DraftKings",homeOdds:1.7,awayOdds:2.2,overUnder:5.5,details:"TOR -1.5",fairHome:0.56,fairAway:0.44,overround:1.04}
  });
  assert.ok(nhlLate?.liveStudy);
  assert.ok(nhlLate.liveStudy.topOpportunities.some(o=>o.note.includes("baliza aberta")));

  const nbaClutch=evaluateMultiSportEvent({
    id:"nba-clutch",sport:"basketball",competition:"NBA",espnSport:"basketball",espnSlug:"nba",
    start:"2026-11-25T00:00:00Z",phase:"in",detail:"Q4 02:30",
    home:"Boston Celtics",away:"Miami Heat",homeScore:"104",awayScore:"101",
    homeRecord:"15-3",awayRecord:"11-7",linescores:{home:["28","26","25","25"],away:["24","27","26","24"]},
    odds:{provider:"DraftKings",homeOdds:1.65,awayOdds:2.3,overUnder:214.5,details:"BOS -4.5",fairHome:0.58,fairAway:0.42,overround:1.04}
  });
  assert.ok(nbaClutch?.liveStudy);
  assert.ok(nbaClutch.liveStudy.topOpportunities.some(o=>o.note.includes("faltas táticas")));
  assert.ok(nbaClutch.liveStudy.topOpportunities.some(o=>o.market.startsWith("Handicap ao vivo")));
});





test("pontos da época inteira passam a média por jogo e a odd do favorito não é um handicap",async()=>{
 const original=globalThis.fetch;
 const stat=(name:string,value:number)=>({name,value,displayValue:String(value)});
 const team=(displayName:string,abbreviation:string,f:number,a:number)=>({team:{displayName,abbreviation},stats:[stat("wins",20),stat("losses",12),stat("otLosses",4),stat("pointsFor",f),stat("pointsAgainst",a)]});
 globalThis.fetch=async()=>new Response(JSON.stringify({children:[{name:"NHL",standings:{entries:[team("Tampa Bay Lightning","TB",120,102),team("St. Louis Blues","STL",119,110)]}}]}),{status:200,headers:{"content-type":"application/json"}});
 try{
  const standings=await loadMultiSportStandings("hockey","hockey","nhl");
  assert.equal(standings.groups[0].entries[0].avgFor,"3.33");
  const event={id:"x",sport:"hockey",competition:"NHL",espnSport:"hockey",espnSlug:"nhl",home:"Tampa Bay Lightning",away:"St. Louis Blues",start:"2026-12-23T00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,homeRecord:"20-12-4",awayRecord:"20-14-4",linescores:null,leaders:[],venue:null,broadcast:null,analysis:null,
   odds:{provider:"DraftKings",details:"TB -238",overUnder:5.5,homeOdds:1.42,awayOdds:2.95,fairHome:0.687,fairAway:0.313,overround:1.04}} as unknown as Parameters<typeof evaluateMultiSportEvent>[0];
  const study=evaluateMultiSportEvent(event,{standings})!.preMatchStudy!;
  assert.ok(study.projectedTotal!>4&&study.projectedTotal!<9);
  assert.equal(study.spreadAnalysis,null);
  assert.ok(study.topOpportunities.every(o=>o.probability<0.9));
  const wrong=structuredClone(standings);
  for(const e of wrong.groups[0].entries){e.avgFor="120";e.avgAgainst="110";}
  assert.equal(evaluateMultiSportEvent(event,{standings:wrong})!.preMatchStudy?.projectedTotal??null,null);
 }finally{globalThis.fetch=original;}
});

test("grande diferença para o mercado não é apresentada como valor",()=>{
 const event={id:"y",sport:"basketball",competition:"NCAA",espnSport:"basketball",espnSlug:"mens-college-basketball",home:"Michigan State",away:"Oakland",start:"2026-12-22T23:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,homeRecord:"11-1",awayRecord:"1-12",linescores:null,leaders:[],venue:null,broadcast:null,analysis:null,
  odds:{provider:"DraftKings",details:"MSU -27.5",overUnder:145.5,homeOdds:1.01,awayOdds:33,fairHome:0.988,fairAway:0.012,overround:1.02}} as unknown as Parameters<typeof evaluateMultiSportEvent>[0];
 assert.equal(evaluateMultiSportEvent(event)!.exploratoryEdge,null);
});

test("um jogo da madrugada aparece só no dia em que começa em Portugal",async()=>{
 const original=globalThis.fetch,day=(n:number)=>onDay(n,"00:00").slice(0,10).replace(/-/g,"");
 const game=(id:string,date:string)=>({id,date,status:{type:{state:"pre",shortDetail:"x"}},competitions:[{competitors:[{homeAway:"home",score:"0",team:{displayName:`A${id}`}},{homeAway:"away",score:"0",team:{displayName:`B${id}`}}]}]});
 // A fonte põe o jogo das 01:30 no dia anterior.
 globalThis.fetch=async(input:RequestInfo|URL)=>{const url=String(input);return url.includes("/basketball/nba/")?Response.json({events:url.includes(day(20))?[game("tarde",onDay(20,"19:00")),game("noite",onDay(21,"01:30"))]:[]}):Response.json({events:[]});};
 try{
  const ids=async(n:number)=>(await loadMultiSportBoard(n,true)).events.map(e=>e.id);
  assert.deepEqual(await ids(20),["tarde"]);
  assert.deepEqual(await ids(21),["noite"]);
 }finally{globalThis.fetch=original;}
});
