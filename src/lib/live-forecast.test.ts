import assert from "node:assert/strict";
import test from "node:test";
import {
  applyHistoricalStrengthToMatch,
  calculateLiveForecast,
  parseLiveMinute,
  type LineupPlayer,
  type MatchView,
  type TeamLineup,
} from "./football.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

const match=(overrides:Partial<MatchView>={}):MatchView=>({
  id:"live-1",league:"Liga Portugal",leagueId:"por.1",home:"Casa FC",away:"Fora FC",
  kickoff:"2026-11-17T19:00:00Z",phase:"in",detail:"60'",homeScore:1,awayScore:0,
  formHome:"WWDWL",formAway:"LDWLL",
  model:{home:.55,draw:.25,away:.2,over25:.5,btts:.48},
  modelRaw:{home:.55,draw:.25,away:.2},markets:[],homeXg:1.6,awayXg:1.1,
  odds:null,book:null,modelSource:"recent-form",historicalMatches:0,...overrides
});

const player=(overrides:Partial<LineupPlayer>={}):LineupPlayer=>({
  id:"p1",name:"Jogador",jersey:"10",position:"MF",
  starter:true,subbedIn:false,subbedOut:false,yellowCard:false,redCard:false,goals:0,
  ...overrides
});

test("parseLiveMinute accepts explicit minutes, stoppage time and half-time",()=>{
  assert.equal(parseLiveMinute("67'"),67);
  assert.equal(parseLiveMinute("90+4'"),90);
  assert.equal(parseLiveMinute("HT - Intervalo"),45);
  assert.equal(parseLiveMinute("2nd Half"),null);
});

test("live forecast conditions final probabilities on current score and clock",()=>{
  const result=calculateLiveForecast(match());
  assert.ok(result);
  assert.equal(result.minute,60);
  assert.ok(Math.abs(result.probabilities.home+result.probabilities.draw+result.probabilities.away-1)<1e-9);
  assert.ok(result.projectedFinal.home>=1);
  assert.ok(result.projectedFinal.away>=0);
  assert.ok(result.bestMarket);
  assert.notEqual(result.bestMarket.name,"Over 0,5");
  assert.notEqual(result.bestMarket.name,"Under 4,5");
  assert.ok(result.remainingMarkets&&result.remainingMarkets.over05Remaining>0&&result.remainingMarkets.over05Remaining<=1);
  assert.ok(result.remainingMarkets&&typeof result.remainingMarkets.homeRestWin==="number"&&typeof result.remainingMarkets.under15Remaining==="number");
  assert.ok(typeof result.liveTrustScore==="number"&&result.liveTrustScore>=0&&result.liveTrustScore<=100);

  const levelMatch=calculateLiveForecast(match({detail:"65'",homeScore:1,awayScore:1}),[
    {name:"Expected Goals",home:"1.6",away:"1.5",category:"Golos esperados (xG)"},
  ]);
  assert.ok(levelMatch?.bestMarket);
  assert.ok(!["Over 0,5","Over 1,5","BTTS — Sim","Casa over 0,5","Fora over 0,5"].includes(levelMatch.bestMarket.name));
});

test("uses published live xG to adjust remaining goal intensity",()=>{
  const base=calculateLiveForecast(match());
  const adjusted=calculateLiveForecast(match(),[
    {name:"Expected Goals",home:"2.0",away:"0.2",category:"Golos esperados (xG)"}
  ]);
  assert.ok(base&&adjusted);
  assert.equal(adjusted.liveXgUsed,true);
  assert.ok(adjusted.remainingXg.home>base.remainingXg.home);
  assert.ok(adjusted.remainingXg.away<base.remainingXg.away);
  assert.ok((adjusted.liveTrustScore??0)>(base.liveTrustScore??0));
});

test("uses the measured goal curve at half-time and ignores total shots",()=>{
  const ht=calculateLiveForecast(
    match({detail:"HT",homeScore:0,awayScore:0}),
    [{name:"Total Shots",home:"12",away:"2",category:"Remates"}]
  );
  assert.ok(ht);
  assert.equal(ht.isHalfTime,true);
  assert.equal(ht.remainingCurveFraction,0.55);
  assert.deepEqual(ht.remainingXg,calculateLiveForecast(match({detail:"HT",homeScore:0,awayScore:0}))?.remainingXg);
  assert.equal(ht.telemetrySummary?.hasTotalShots,true);
});

test("detects lineup red cards and filters out subbed-off players from 2nd-yellow risk",()=>{
  const homeLineup:TeamLineup={
    team:"Casa FC",
    formation:"4-3-3",
    starters:[
      player({id:"h1",yellowCard:true,subbedOut:true}),
      player({id:"h2",yellowCard:true,subbedOut:false}),
      player({id:"h3",yellowCard:true,subbedOut:false}),
      player({id:"h4",yellowCard:false,position:"FW",subbedOut:true}),
    ],
    substitutes:[
      player({id:"hs1",starter:false,subbedIn:true,position:"FW"}),
    ],
  };
  const awayLineup:TeamLineup={
    team:"Fora FC",
    formation:"4-4-2",
    starters:[player({id:"a1",redCard:true,position:"DF"})],
    substitutes:[],
  };
  const fc=calculateLiveForecast(
    match({detail:"72'",homeScore:1,awayScore:1}),
    [],
    [{id:"t1",clock:"60'",minuteNum:60,text:"Substituição",team:"Casa FC",side:"home",type:"substitution"}],
    {home:homeLineup,away:awayLineup}
  );
  assert.ok(fc);
  assert.equal(fc.secondYellowRisk?.home,2);
  assert.ok(fc.liveFactors?.some((f)=>f.includes("Expulsão fora")));
  assert.equal(fc.liveFactors?.some((f)=>f.includes("Risco 2.º amarelo casa")),false);
});

test("detects tactical offensive subs vs defensive lockdown and penalizes trust on VAR/desync",()=>{
  const homeLock:TeamLineup={
    team:"Casa FC",
    formation:"4-3-3",
    starters:[
      player({id:"h1",position:"FW",subbedOut:true,yellowCard:true}),
      player({id:"h2",position:"MF",yellowCard:true}),
      player({id:"h3",position:"DF",yellowCard:true}),
      player({id:"h4",position:"DF",yellowCard:true}),
    ],
    substitutes:[player({id:"hs1",starter:false,subbedIn:true,position:"DF"})],
  };
  const fc=calculateLiveForecast(
    match({detail:"78'",homeScore:2,awayScore:1}),
    [{name:"Expected Goals",home:"1.8",away:"0.9",category:"Golos esperados (xG)"}],
    [
      {id:"v1",clock:"76'",minuteNum:76,text:"VAR Check - Potential Goal",team:"Casa FC",side:"home",type:"var"},
    ],
    {home:homeLock,away:{team:"Fora FC",formation:"4-4-2",starters:[player({id:"a1"})],substitutes:[]}}
  );
  assert.ok(fc);
  assert.equal(fc.varFreezeAlert,true);
  assert.equal(fc.volatilityLevel,"Pausa VAR");
  assert.equal(fc.secondYellowRisk?.home,3);
  assert.ok(fc.liveFactors?.some((f)=>f.includes("Casa fecha com subs defensivas")));
});

test("at the end of regulation, projection preserves the current score",()=>{
  const result=calculateLiveForecast(match({detail:"90+5'",homeScore:2,awayScore:1}));
  assert.ok(result);
  assert.ok(result.projectedFinal.home-2<0.02);
  assert.ok(result.projectedFinal.away-1<0.02);
  assert.ok(result.probabilities.home>0.98);
});

test("does not create a live forecast without live phase, score or interpretable clock",()=>{
  assert.equal(calculateLiveForecast(match({phase:"pre"})),null);
  assert.equal(calculateLiveForecast(match({homeScore:null})),null);
  assert.equal(calculateLiveForecast(match({detail:"2nd Half"})),null);
});

test("applyHistoricalStrengthToMatch preserves historical prior on live matches without future leakage",()=>{
  const teams=["Casa FC","Fora FC","Braga","Benfica","Porto","Sporting"];
  const history:HistoricalMatchResult[]=[];
  let day=1;
  for(let r=0;r<4;r++){
    for(let i=0;i<teams.length;i++){
      for(let j=0;j<teams.length;j++){
        if(i===j)continue;
        const ts=new Date(Date.UTC(2026,8,day,18,0,0)).toISOString();
        day=day<28?day+1:1;
        history.push({
          leagueId:"por.1",
          kickoff:ts,
          home:teams[i],
          away:teams[j],
          homeGoals:i===0?3:1,
          awayGoals:j===1?0:1,
        });
      }
    }
  }
  const futureRecord:HistoricalMatchResult={
    leagueId:"por.1",
    kickoff:"2026-11-20T19:00:00Z",
    home:"Casa FC",
    away:"Fora FC",
    homeGoals:0,
    awayGoals:9,
  };
  const liveUpgraded=applyHistoricalStrengthToMatch(match(),[...history,futureRecord]);
  assert.equal(liveUpgraded.modelSource,"historical-strength");
  assert.ok(liveUpgraded.historicalMatches>=30);
  const withoutFuture=applyHistoricalStrengthToMatch(match(),history);
  assert.equal(liveUpgraded.homeXg,withoutFuture.homeXg);
  assert.equal(liveUpgraded.awayXg,withoutFuture.awayXg);
});

test("a red card cuts the remaining goals of the team that saw it and raises the opponent's",()=>{
  const even=calculateLiveForecast(match({detail:"72'",homeScore:1,awayScore:1}));
  const red=calculateLiveForecast(match({detail:"72'",homeScore:1,awayScore:1}),[],
    [{id:"r1",clock:"60'",minuteNum:60,text:"Red Card",team:"Casa FC",side:"home",type:"red-card"}]);
  assert.ok(even&&red);
  assert.ok(red.remainingXg.home<even.remainingXg.home*0.7);
  assert.ok(red.remainingXg.away>even.remainingXg.away*1.4);

  const highStoppage=calculateLiveForecast(
    match({detail:"84'",homeScore:1,awayScore:1}),
    [],
    [
      {id:"v1",clock:"62'",minuteNum:62,text:"VAR Check",team:"Casa FC",side:"home",type:"var"},
      {id:"v2",clock:"78'",minuteNum:78,text:"VAR Review",team:"Fora FC",side:"away",type:"var"},
      {id:"s1",clock:"65'",minuteNum:65,text:"Sub",team:"Casa FC",side:"home",type:"substitution"},
      {id:"s2",clock:"70'",minuteNum:70,text:"Sub",team:"Fora FC",side:"away",type:"substitution"},
    ]
  );
  assert.ok(highStoppage);
  assert.ok((highStoppage.addedMinutesEstimate ?? 0) >= 7);
  assert.ok(highStoppage.liveFactors?.some(f=>f.includes("Descontos estimados")));
});


test("a match in play starts from the odds seen before kickoff and ignores the shots",()=>{
  const live=applyHistoricalStrengthToMatch(match({detail:"30'",homeScore:0,awayScore:0,preMatch:{odds:{home:1.4,draw:4.8,away:8},total:{line:2.5,over:1.7,under:2.2}}}),[]);
  assert.equal(live.priorSource,"odds");
  assert.equal(live.consensus,null);
  assert.ok(live.homeXg>live.awayXg*2);
  assert.ok(live.homeXg+live.awayXg>2.6);
  const shots=[{name:"Shots on Target",home:"0",away:"6",category:"Remates"}];
  assert.deepEqual(calculateLiveForecast(live,shots)?.remainingXg,calculateLiveForecast(live)?.remainingXg);
  const again=applyHistoricalStrengthToMatch(live,[]);
  assert.equal(again.homeXg,live.homeXg);
});

test("without odds the attacking pace counts",()=>{
  const live=match({detail:"60'",homeScore:0,awayScore:0});
  const shots=[{name:"Shots on Target",home:"9",away:"0",category:"Remates"}];
  assert.ok(calculateLiveForecast(live,shots)!.remainingXg.home>calculateLiveForecast(live)!.remainingXg.home);
});
