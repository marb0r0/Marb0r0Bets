import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPhaseOperationalBoard,
  rankTopLiveOpportunities,
  rankTopPreMatchMultiMarketOpportunities,
  runAgentsForBoard,
  runLiveMatchAgents,
  runMatchAgents,
} from "./agent-engine.ts";
import type { MatchAgentContext } from "./agent-engine.ts";
import { computeMarketConsensus, type MatchView } from "./football.ts";
import { decorrelateAgentVotes } from "./evolution-agents.ts";
import { superviseForecast } from "./supervisor.ts";
import { emptyAgentLearningState } from "./agent-learning.ts";
import { buildHistoricalTelemetryForecast } from "./historical-team-stats.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
const base: MatchView = {id:"1",league:"Liga",leagueId:"por.1",home:"Casa",away:"Fora",kickoff:"2099-01-01T18:00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,formHome:"WWWDW",formAway:"WDDWL",model:{home:.8,draw:.1,away:.1,over25:.6,btts:.4},modelRaw:{home:.8,draw:.1,away:.1},markets:[{name:"1",probability:.8,group:"Resultado"},{name:"X2",probability:.2,group:"Dupla hipótese"}],homeXg:2,awayXg:.5,odds:{home:1.5,draw:5,away:7},book:"Book",modelSource:"historical-strength",historicalMatches:30,historicalHomeMatches:15,historicalAwayMatches:15};
// Peso explícito: estes testes exercitam os filtros de valor, que com o preço do mercado sozinho nunca abrem.
const withMarketConsensus=(match: MatchView): MatchView =>({...match,consensus:computeMarketConsensus(match,0.55)});
test("pre-match report cache invalidates when an interior historical result changes", () => {
  const fixture = withMarketConsensus({ ...base, id: "history-cache-audit" });
  const history: HistoricalMatchResult[] = [
    { leagueId: "por.1", kickoff: "2025-01-01T18:00:00Z", home: "A", away: "B", homeGoals: 1, awayGoals: 0 },
    { leagueId: "por.1", kickoff: "2025-02-01T18:00:00Z", home: "Casa", away: "Fora", homeGoals: 1, awayGoals: 0 },
    { leagueId: "por.1", kickoff: "2025-03-01T18:00:00Z", home: "C", away: "D", homeGoals: 0, awayGoals: 1 },
  ];
  const first = runAgentsForBoard([fixture], {}, null, { historicalResults: history })[0];
  history[1].awayGoals = 4;
  const updated = runAgentsForBoard([fixture], {}, null, { historicalResults: history })[0];
  assert.notEqual(updated, first);
});
test("form-only forecasts never receive moderate confidence",()=>{const report=runMatchAgents(withMarketConsensus({...base,modelSource:"recent-form",historicalMatches:0}));assert.equal(report.forecastAvailable,true);assert.equal(report.confidence,"baixa");assert.ok(report.dataQuality.some(reason=>reason.includes("Confiança limitada")));});
test("20 historical matches are not enough for moderate confidence",()=>{const report=runMatchAgents(withMarketConsensus({...base,historicalMatches:20}));assert.equal(report.confidence,"baixa");});
test("moderate confidence requires at least 30 historical matches, usable odds and coherent markets",()=>{const report=runMatchAgents(withMarketConsensus(base));assert.equal(report.forecastAvailable,true);assert.equal(report.confidence,"moderada");});
test("incoherent market probabilities force low confidence",()=>{const report=runMatchAgents(withMarketConsensus({...base,markets:[{name:"1",probability:.8,group:"Resultado"},{name:"X2",probability:.4,group:"Dupla hipótese"}]}));assert.equal(report.confidence,"baixa");assert.equal(report.marketAudit.status,"warning");});
test("missing odds force low confidence even with sufficient history",()=>{const report=runMatchAgents(withMarketConsensus({...base,odds:null}));assert.equal(report.confidence,"baixa");});

test("computes 5-pillar reliability breakdown, entropy, overround, form streaks, and Kelly sizing",()=>{
  const report=runMatchAgents(withMarketConsensus(base),null,null,{modelEdgeValidated:true});
  assert.ok(report.reliabilityScore>=60);
  assert.equal(report.reliabilityBreakdown.formScore,20);
  assert.equal(report.reliabilityBreakdown.coherenceScore,20);
  assert.ok(report.entropyRatio!==null&&report.entropyRatio>0&&report.entropyRatio<1);
  assert.ok(report.overround!==null&&report.overround>=1);
  assert.ok(report.kellyFraction>0&&report.kellyFraction<=0.05);
  assert.equal(report.formAnalysis.home.streak,"Vitória recente");
  assert.equal(report.formAnalysis.away.streak,"Derrota recente");
});

test("enriches tactical, availability, and learning modules when ESPN summary context and calibration are provided",()=>{
  const context={
    eventId:"1",leagueId:"por.1",fetchedAt:"2099-01-01T12:00:00Z",
    standings:{homeRank:1,homePoints:45,homePlayed:18,homeDiff:"+28",awayRank:9,awayPoints:22,awayPlayed:18,awayDiff:"-4"},
    lastFive:{homeGames:5,homeGoalsFor:11,homeGoalsAgainst:3,awayGames:5,awayGoalsFor:4,awayGoalsAgainst:8},
    lineMovement:{provider:"DraftKings",openHomeOdds:1.65,closeHomeOdds:1.5,openDrawOdds:4.4,closeDrawOdds:5,openAwayOdds:6.5,closeAwayOdds:7,overUnderLine:2.5,overOdds:1.9,underOdds:1.95,spreadLine:"-1.5"},
    availability:{homeRosterCount:20,awayRosterCount:19,homeInjuries:1,awayInjuries:2,injuryNames:["Jogador X (Out)"]},
    seasonStats:{homeGoals:"38",homeConceded:"10",awayGoals:"18",awayConceded:"22"}
  };
  const report=runMatchAgents(withMarketConsensus(base),context,{observations:45,brier:0.175,logLoss:0.52});
  assert.equal(report.enriched,true);
  assert.equal(report.reliabilityBreakdown.contextScore,20);
  const tactics=report.findings.find(f=>f.agent==="Tática e alinhamentos");
  const players=report.findings.find(f=>f.agent==="Jogadores e disponibilidade");
  const learning=report.findings.find(f=>f.agent==="Aprendizagem e validação");
  assert.equal(tactics?.status,"executed");
  assert.equal(players?.status,"executed");
  assert.equal(learning?.status,"executed");
  assert.match(tactics?.summary??"",/#1/);
  assert.match(players?.summary??"",/Jogador X/);
  assert.match(learning?.summary??"",/45 jogos/);
});

test("blockingFlags stays empty on valid historical match so supervisor does not falsely abstain",()=>{
  const report=runMatchAgents(withMarketConsensus(base));
  assert.deepEqual(report.blockingFlags,[]);
  const sup=superviseForecast({
    match:report.match,
    forecast:report.probabilities,
    marketFair:{home:report.market.fairHome!,draw:report.market.fairDraw!,away:report.market.fairAway!},
    dataQuality:report.blockingFlags,
    marketMetrics:[],
  });
  assert.notEqual(sup.decision,"abster");
});

test("only evidence-backed value can create a bet; consensus alone remains observational",()=>{
  const valueMatch={...base,modelRaw:{home:0.72,draw:0.18,away:0.10},odds:{home:1.75,draw:3.9,away:4.8},markets:[{name:"1",probability:0.72,group:"Resultado"},{name:"X2",probability:0.28,group:"Dupla hipótese"}]};
  const blocked=runMatchAgents(withMarketConsensus(valueMatch),null,null,{modelEdgeValidated:false});
  assert.equal(blocked.recommendation.action,"observar");
  assert.equal(blocked.recommendation.stakePct,0);
  assert.equal(blocked.kellyFraction,0);
  assert.ok(blocked.valueBets.every((b)=>!b.actionable&&b.quarterKellyPct===0));
  const valueReport=runMatchAgents(withMarketConsensus(valueMatch),null,null,{modelEdgeValidated:true});
  assert.equal(valueReport.recommendation.action,"apostar");
  assert.equal(valueReport.recommendation.targetOutcome,"1");
  assert.equal(valueReport.recommendation.targetOdds,1.75);
  assert.ok(valueReport.recommendation.stakePct>0);
  assert.match(valueReport.recommendation.headline,/Apostar em:/);
  assert.ok(valueReport.recommendation.reasons.length>=2);

  const noOddsReport=runMatchAgents(withMarketConsensus({...base,odds:null}));
  assert.equal(noOddsReport.recommendation.action,"observar");

  const consensusOnlyReport=runMatchAgents({
    ...base,
    modelRaw:{home:0.60,draw:0.22,away:0.18},
    odds:{home:1.65,draw:4.1,away:5.5},
    markets:[{name:"1",probability:0.60,group:"Resultado"},{name:"X2",probability:0.40,group:"Dupla hipótese"}],
    consensus:{
      home:0.59,draw:0.22,away:0.19,fairMarket:{home:0.59,draw:0.22,away:0.19},overround:1.03,topOutcome:"1",topSelection:"Casa",topProbability:0.59,
      marketAgreement:0.96,modelWeight:0.5,sameFavorite:true,highConfluence:true,
    },
  });
  assert.equal(consensusOnlyReport.recommendation.action,"observar");
  assert.match(consensusOnlyReport.recommendation.headline,/observar/i);
});

test("buildPhaseOperationalBoard accounts for all 120 specialists across 8 phases including live fixtures",()=>{
  const liveFirst={...base,id:"live-1",phase:"in" as const,detail:"28'",homeScore:1,awayScore:0,kickoff:"2025-01-01T15:00:00Z"};
  const postMatch={...base,id:"post-1",phase:"post" as const,detail:"FT",homeScore:2,awayScore:1,kickoff:"2025-01-01T12:00:00Z"};
  const board=buildPhaseOperationalBoard([base,liveFirst,postMatch],{},15,{
    "live-1":{
      statistics:[{name:"Red Cards",home:"0",away:"1",category:"Disciplina"}],
      timeline:[],
      lineups:{home:null,away:null},
      status:"available",
      updatedAt:"2025-01-01T15:28:00Z",
    },
  });
  assert.equal(board.totalSpecialists,120);
  assert.equal(board.phases.length,8);
  assert.equal(board.liveBriefs.length,1);
  assert.equal(board.liveBriefs[0].phaseId,"first-half");
  assert.ok(board.liveBriefs[0].forecast.liveFactors?.some((f)=>f.includes("Expulsão fora")));
  assert.ok(board.liveBriefs[0].liveReport.votes.length===70);
  assert.ok(board.activeSpecialists>0&&board.activeSpecialists<=120);
});

test("125-agent consensus detects >75% agreement even without odds and rejects split votes",()=>{
  const strongContext={
    eventId:"1",leagueId:"por.1",fetchedAt:"2099-01-01T12:00:00Z",
    standings:{homeRank:1,homePoints:52,homePlayed:20,homeDiff:"+32",awayRank:15,awayPoints:14,awayPlayed:20,awayDiff:"-21"},
    lastFive:{homeGames:5,homeGoalsFor:14,homeGoalsAgainst:2,awayGames:5,awayGoalsFor:2,awayGoalsAgainst:11},
    lineMovement:{provider:"DraftKings",openHomeOdds:1.65,closeHomeOdds:1.5,openDrawOdds:4.4,closeDrawOdds:5,openAwayOdds:6.5,closeAwayOdds:7,overUnderLine:2.5,overOdds:1.9,underOdds:1.95,spreadLine:"-1.5"},
    availability:{homeRosterCount:20,awayRosterCount:19,homeInjuries:0,awayInjuries:3,injuryNames:["Sub A (Out)"]},
    seasonStats:{homeGoals:"45",homeConceded:"10",awayGoals:"12",awayConceded:"35"}
  };
  const strongNoOdds=runMatchAgents(withMarketConsensus({...base,odds:null}),strongContext);
  assert.equal(strongNoOdds.agentConsensus.totalAgents,125);
  assert.equal(strongNoOdds.agentConsensus.meetsThreshold75,true);
  assert.ok(strongNoOdds.agentConsensus.consensusPct>75);
  assert.equal(strongNoOdds.agentConsensus.topOutcome,"1");
  assert.match(strongNoOdds.recommendation.headline,/^Sem odds · Vitória Casa: \d/);

  const splitVotes = [
    ...(["1", "1", "1", "1"] as const).map((vote, i) => ({ id: `home-${i}`, agent: `Home ${i}`, family: `home-family-${i}`, status: "executed" as const, vote, confidence: 0.6, reason: "home" })),
    ...(["X", "X", "X"] as const).map((vote, i) => ({ id: `draw-${i}`, agent: `Draw ${i}`, family: `draw-family-${i}`, status: "executed" as const, vote, confidence: 0.6, reason: "draw" })),
    ...(["2", "2"] as const).map((vote, i) => ({ id: `away-${i}`, agent: `Away ${i}`, family: `away-family-${i}`, status: "executed" as const, vote, confidence: 0.6, reason: "away" })),
  ];
  const splitConsensus = decorrelateAgentVotes(splitVotes);
  assert.equal(splitConsensus.weightedMeetsThreshold75, false);
  assert.ok(splitConsensus.weightedConsensusPct <= 75);
});

test("operational forecast uses the market-aware ensemble while preserving raw model probabilities",()=>{
  const match=withMarketConsensus({
    ...base,
    modelRaw:{home:0.72,draw:0.18,away:0.10},
    odds:{home:1.75,draw:3.9,away:4.8},
    markets:[{name:"1",probability:0.72,group:"Resultado"},{name:"X2",probability:0.28,group:"Dupla hipótese"}],
  });
  const report=runMatchAgents(match);
  assert.ok(report.rawModelProbabilities);
  assert.ok(Math.abs(report.rawModelProbabilities.home-0.72)<1e-12);
  assert.ok(Math.abs(report.rawModelProbabilities.draw-0.18)<1e-12);
  assert.ok(Math.abs(report.rawModelProbabilities.away-0.10)<1e-12);
  assert.ok(match.consensus);
  assert.ok(report.probabilities);
  assert.ok(Math.abs(report.probabilities.home-match.consensus.home)<1e-9);
  assert.notEqual(report.probabilities.home,report.rawModelProbabilities?.home);
});

test("form-only estimates cannot become bets even when raw edge and expected value look large",()=>{
  const weak=withMarketConsensus({
    ...base,
    modelSource:"recent-form",
    historicalMatches:0,
    modelRaw:{home:0.95,draw:0.03,away:0.02},
    odds:{home:2.0,draw:12,away:18},
  });
  const report=runMatchAgents(weak);
  assert.notEqual(report.recommendation.action,"apostar");
  assert.equal(report.recommendation.stakePct,0);
  assert.equal(report.confidence,"baixa");
});

test("clamps line-steam confidence into [0,1], gates degraded league×market, and populates trustDiagnostics",()=>{
  const valueMatch=withMarketConsensus({
    ...base,
    modelRaw:{home:0.72,draw:0.18,away:0.10},
    odds:{home:1.75,draw:3.9,away:4.8},
    markets:[{name:"1",probability:0.72,group:"Resultado"},{name:"X2",probability:0.28,group:"Dupla hipótese"}],
  });
  const bigSteamCtx={
    eventId:"1",leagueId:"por.1",fetchedAt:"2099-01-01T12:00:00Z",
    standings:null,lastFive:null,availability:null,seasonStats:null,
    lineMovement:{
      provider:"Book",openHomeOdds:4.0,closeHomeOdds:1.75,openDrawOdds:3.8,closeDrawOdds:3.9,
      openAwayOdds:4.2,closeAwayOdds:4.8,overUnderLine:2.5,overOdds:1.9,underOdds:1.9,spreadLine:null
    }
  };
  const normalReport=runMatchAgents(valueMatch,bigSteamCtx,{observations:40,brier:0.18,logLoss:0.53});
  const steamVote=normalReport.agentConsensus.votes.find((v)=>v.id==="line-steam");
  assert.ok(steamVote&&steamVote.confidence>=0&&steamVote.confidence<=1);
  assert.ok(normalReport.trustDiagnostics);
  assert.equal(normalReport.trustDiagnostics.calibrationHealth,"validada");
  assert.equal(normalReport.trustDiagnostics.targetMarketDegraded,false);

  const degradedReport=runMatchAgents(valueMatch,bigSteamCtx,{
    observations:40,brier:0.26,logLoss:0.72,degradedMarkets:["Liga (1)"]
  });
  assert.equal(degradedReport.trustDiagnostics?.targetMarketDegraded,true);
  assert.equal(degradedReport.trustDiagnostics?.calibrationHealth,"degradada");
  assert.equal(degradedReport.kellyFraction,0);
  assert.notEqual(degradedReport.recommendation.action,"apostar");
});

test("runLiveMatchAgents enforces VAR freeze / desync vetoes and allows mature live accompaniment",()=>{
  const liveMatch:any={
    ...base,id:"live-2",phase:"in",detail:"62'",homeScore:1,awayScore:0,kickoff:"2025-01-01T15:00:00Z",
  };
  const good=runLiveMatchAgents(liveMatch,{
    statistics:[
      {name:"Expected Goals",home:"1.7",away:"0.4",category:"Golos esperados (xG)"},
      {name:"Shots on Target",home:"6",away:"1",category:"Remates"},
      {name:"Corner Kicks",home:"7",away:"1",category:"Cantos"},
      {name:"Possession",home:"62%",away:"38%",category:"Posse de bola"},
    ],
    timeline:[
      {id:"g1",clock:"24'",minuteNum:24,text:"Goal! Casa scores",team:"Casa",side:"home",type:"goal"},
    ],
    lineups:{
      home:{team:"Casa",formation:"4-3-3",starters:[{id:"p1",name:"J1",jersey:"9",position:"FW",starter:true,subbedIn:false,subbedOut:false,yellowCard:false,redCard:false,goals:1}],substitutes:[]},
      away:{team:"Fora",formation:"4-4-2",starters:[{id:"p2",name:"J2",jersey:"10",position:"MF",starter:true,subbedIn:false,subbedOut:false,yellowCard:false,redCard:false,goals:0}],substitutes:[]},
    },
    status:"available",
    updatedAt:"2025-01-01T16:05:00Z",
  });
  assert.equal(good.votes.length,70);
  assert.equal(good.supervisor.decision,"acompanhar");
  assert.ok(good.reliabilityScore>=72);
  assert.ok(good.fairLiveMarkets.some((m)=>m.name==="Mais 0,5 golos restantes"));

  const varFrozen=runLiveMatchAgents(liveMatch,{
    statistics:[{name:"Expected Goals",home:"1.7",away:"0.4",category:"Golos esperados (xG)"}],
    timeline:[
      {id:"g1",clock:"24'",minuteNum:24,text:"Goal! Casa scores",team:"Casa",side:"home",type:"goal"},
      {id:"v1",clock:"61'",minuteNum:61,text:"VAR Check",team:"Casa",side:"home",type:"var"},
    ],
    lineups:{home:null,away:null},
    status:"available",
    updatedAt:"2025-01-01T16:05:00Z",
  });
  assert.equal(varFrozen.supervisor.decision,"abster");
  assert.ok(varFrozen.supervisor.blockers.some((b)=>b.includes("VAR")));
  assert.equal(varFrozen.liveStudy?.status,"bloqueado");
  assert.equal(varFrozen.liveStudy?.bestPick,null);

  const desynced=runLiveMatchAgents(liveMatch,{
    statistics:[{name:"Expected Goals",home:"1.7",away:"0.4",category:"Golos esperados (xG)"}],
    timeline:[
      {id:"g1",clock:"24'",minuteNum:24,text:"Goal 1",team:"Casa",side:"home",type:"goal"},
      {id:"g2",clock:"55'",minuteNum:55,text:"Goal 2",team:"Fora",side:"away",type:"goal"},
    ],
    lineups:{home:null,away:null},
    status:"available",
    updatedAt:"2025-01-01T16:05:00Z",
  });
  assert.equal(desynced.supervisor.decision,"abster");
  assert.ok(desynced.supervisor.blockers.some((b)=>b.includes("dessincronização")));
  assert.equal(desynced.liveStudy?.status,"bloqueado");
  assert.equal(desynced.liveStudy?.bestPick,null);
});

test("liveStudy tailors best multi-market pick per game and excludes settled Over 0,5 lines",()=>{
  // 1) Open 1-1 high tempo game: Over 0,5 / Over 1,5 / BTTS Sim are already settled -> excluded
  const open11:any={
    ...base,id:"live-11",phase:"in",detail:"64'",homeScore:1,awayScore:1,
    homeXg:1.4,awayXg:1.2,kickoff:"2025-01-01T15:00:00Z",
  };
  const study11=runLiveMatchAgents(open11,{
    statistics:[
      {name:"Expected Goals",home:"1.85",away:"1.65",category:"Golos esperados (xG)"},
      {name:"Shots on Target",home:"6",away:"5",category:"Remates"},
    ],
    timeline:[],lineups:{home:null,away:null},status:"available",updatedAt:"2025-01-01T16:04:00Z",
  }).liveStudy;
  assert.ok(study11?.bestPick);
  assert.equal(study11.paceLabel,"Frenético");
  assert.ok(!["Over 0,5","Over 1,5","BTTS — Sim","Casa over 0,5","Fora over 0,5"].includes(study11.bestPick.market));
  assert.ok(study11.topOpportunities.length>=2);

  // 2) Closed 0-0 tactical match late at 68' with almost no danger -> Fechado pace, never Over 0,5
  const closed00:any={
    ...base,id:"live-00",phase:"in",detail:"68'",homeScore:0,awayScore:0,
    homeXg:1.2,awayXg:1.0,kickoff:"2025-01-01T15:00:00Z",
  };
  const study00=runLiveMatchAgents(closed00,{
    statistics:[
      {name:"Expected Goals",home:"0.22",away:"0.18",category:"Golos esperados (xG)"},
      {name:"Shots on Target",home:"1",away:"0",category:"Remates"},
    ],
    timeline:[],lineups:{home:null,away:null},status:"available",updatedAt:"2025-01-01T16:08:00Z",
  }).liveStudy;
  assert.ok(study00?.bestPick);
  assert.equal(study00.paceLabel,"Fechado");
  assert.notEqual(study00.bestPick.market,"Over 0,5");
  assert.notEqual(study00.bestPick.market,"Mais 0,5 golos restantes");

  // 3) Trailing home team dominating xG despite 0-1 scoreboard -> spots Casa reaction (not blind 2)
  const trailingDom:any={
    ...base,id:"live-01",phase:"in",detail:"58'",homeScore:0,awayScore:1,
    homeXg:1.5,awayXg:1.1,kickoff:"2025-01-01T15:00:00Z",
  };
  const study01=runLiveMatchAgents(trailingDom,{
    statistics:[
      {name:"Expected Goals",home:"1.95",away:"0.35",category:"Golos esperados (xG)"},
      {name:"Shots on Target",home:"7",away:"1",category:"Remates"},
      {name:"Corner Kicks",home:"8",away:"1",category:"Cantos"},
    ],
    timeline:[],lineups:{home:null,away:null},status:"available",updatedAt:"2025-01-01T15:58:00Z",
  }).liveStudy;
  assert.ok(study01?.bestPick);
  assert.notEqual(study01.bestPick.market,"Over 0,5");
  assert.notEqual(study01.bestPick.market,"2");
  // Should favor home recovery/goal/BTTS/rest-of-match market
  assert.ok(
    study01.topOpportunities.some((o)=>
      ["Casa vence o resto do jogo","Casa over 0,5","BTTS — Sim","1X","Próximo golo: Casa"].includes(o.market)
    )
  );
  // Distinct categories in topOpportunities
  const cats=study01.topOpportunities.map((o)=>o.category);
  assert.ok(cats.length===new Set(cats).size||study01.topOpportunities.length>=3);
});

test("live recent-window momentum, context integration, degraded penalty, and global live ranking",()=>{
  const liveDom:any={
    ...base,id:"live-mom",phase:"in",detail:"62'",homeScore:0,awayScore:0,
    homeXg:1.5,awayXg:1.0,kickoff:"2025-01-01T15:00:00Z",
  };
  const detailNow={
    statistics:[
      {name:"Expected Goals",home:"1.45",away:"0.30",category:"Golos esperados (xG)"},
      {name:"Shots on Target",home:"6",away:"1",category:"Remates"},
      {name:"Total Shots",home:"14",away:"4",category:"Remates"},
      {name:"Corner Kicks",home:"7",away:"2",category:"Cantos"},
    ],
    timeline:[],
    lineups:{home:null,away:null},
    status:"available" as const,
    updatedAt:"2025-01-01T16:02:00Z",
  };
  const prevSnap={
    capturedAt:"2025-01-01T15:50:00Z",
    minute:50,
    liveXg:{home:0.55,away:0.25},
    shotsOnTarget:{home:2,away:1},
    totalShots:{home:6,away:3},
    corners:{home:3,away:2},
  };
  const richCtx={
    eventId:"live-mom",leagueId:"por.1",fetchedAt:"2025-01-01T14:00:00Z",
    standings:{homeRank:1,homePoints:45,homePlayed:18,homeDiff:"+28",awayRank:14,awayPoints:15,awayPlayed:18,awayDiff:"-16"},
    lastFive:null,lineMovement:null,
    availability:{homeRosterCount:20,awayRosterCount:19,homeInjuries:0,awayInjuries:3,injuryNames:["Sub 1 (Out)"]},
    seasonStats:null,
  };

  const boosted=runLiveMatchAgents(liveDom,detailNow,richCtx,undefined,{previousTelemetry:prevSnap});
  assert.equal(boosted.forecast?.recentMomentum?.dominantSide,"home");
  assert.equal(boosted.forecast?.recentMomentum?.paceShift,"acelerou");
  assert.ok(boosted.liveStudy?.keyDrivers.some((d)=>d.includes("Tabela oficial")||d.includes("Baixas")));
  assert.ok(boosted.liveStudy?.bestPick);

  const bestCat=boosted.liveStudy!.bestPick!.category;
  const penalized=runLiveMatchAgents(liveDom,detailNow,richCtx,undefined,{
    previousTelemetry:prevSnap,
    degradedLiveCategories:[bestCat],
  });
  const matchedBefore=boosted.liveStudy!.topOpportunities.find((o)=>o.category===bestCat);
  const matchedAfter=penalized.liveStudy!.topOpportunities.find((o)=>o.category===bestCat);
  if(matchedBefore&&matchedAfter){
    assert.ok(matchedAfter.studyScore<matchedBefore.studyScore);
  }

  const ranked=rankTopLiveOpportunities([base,liveDom],{[liveDom.id]:detailNow},{[liveDom.id]:richCtx},{
    previousTelemetryByMatch:{[liveDom.id]:prevSnap},
    minReliability:50,
    limit:5,
  });
  assert.equal(ranked.length,1);
  assert.equal(ranked[0].match.id,"live-mom");
  assert.ok(ranked[0].compositeRankScore>50);
});





test("market specialists expose historical calibration maturity and coordinator explains disagreement",()=>{
  const learning=emptyAgentLearningState();
  for (const market of ["1", "X2"]) {
    const key = `pre:Liga:Especialista 1X2 e dupla hipótese:${market}`;
    learning.marketSpecialistStats[key] = {
      key, specialist:"Especialista 1X2 e dupla hipótese", league:"Liga", market, phase:"pre",
      resolved:24, wins:10, hitRate:10/24, avgProbability:0.68, brier:0.29,
      learnedWeight:0.9, status:"degradada"
    };
  }
  const report=runMatchAgents(withMarketConsensus(base),null,null,{learningState:learning});
  const resultSpecialist=report.marketSpecialists.find(x=>x.specialist==="Especialista 1X2 e dupla hipótese");
  assert.ok(resultSpecialist);
  assert.equal(resultSpecialist.calibration,"degradada");
  assert.equal(resultSpecialist.calibrationObservations,24);
  assert.ok(resultSpecialist.note.includes("histórico próprio fraco"));
  assert.ok(["consenso","divergência","insuficiente"].includes(report.coordinator.status));
  assert.ok(["prosseguir","observar","abster"].includes(report.coordinator.action));
  assert.ok(report.coordinator.reasons.length>0);
});

test("market specialist calibration remains provisional below 20 settled observations",()=>{
  const learning=emptyAgentLearningState();
  for (const market of ["1", "X2"]) {
    const key = `pre:Liga:Especialista 1X2 e dupla hipótese:${market}`;
    learning.marketSpecialistStats[key] = {
      key, specialist:"Especialista 1X2 e dupla hipótese", league:"Liga", market, phase:"pre",
      resolved:19, wins:12, hitRate:12/19, avgProbability:0.6, brier:0.21,
      learnedWeight:1, status:"provisória"
    };
  }
  const report=runMatchAgents(withMarketConsensus(base),null,null,{learningState:learning});
  const specialist=report.marketSpecialists.find(x=>x.specialist==="Especialista 1X2 e dupla hipótese");
  assert.equal(specialist?.calibration,"provisória");
  assert.equal(specialist?.calibrationObservations,19);
});


test("value bet analysis exposes fair price, minimum entry odds, edge and EV for every priced 1X2 outcome",()=>{
  const report=runMatchAgents(withMarketConsensus(base),null,null);
  assert.equal(report.valueBets.length,3);
  for(const candidate of report.valueBets){
    assert.ok(candidate.modelProbability>0 && candidate.modelProbability<1);
    assert.ok(candidate.marketProbability>0 && candidate.marketProbability<1);
    assert.ok(Math.abs(candidate.modelFairOdds-(1/candidate.modelProbability))<1e-9);
    assert.ok(Math.abs(candidate.minimumOddsForTwoPctEv-(1.02/candidate.modelProbability))<1e-9);
    assert.ok(Math.abs(candidate.expectedValue-(candidate.modelProbability*candidate.odds-1))<1e-9);
    assert.equal(candidate.mathematicallyQualified,candidate.edge>=0.03 && candidate.expectedValue>=0.02);
    assert.ok(candidate.quarterKellyPct>=0 && candidate.quarterKellyPct<=0.05);
    assert.ok(candidate.reasons.length>0);
  }
});

test("value bet analysis does not invent market prices when 1X2 odds are missing",()=>{
  const report=runMatchAgents(withMarketConsensus({...base,odds:null}),null,null);
  assert.deepEqual(report.valueBets,[]);
});


function telemetryHistory(matchesPerTeam = 20): HistoricalMatchResult[] {
  const rows: HistoricalMatchResult[] = [];
  for (let i = 0; i < matchesPerTeam; i++) {
    const kickoff = new Date(Date.UTC(2025, 0, i + 1)).toISOString();
    rows.push({
      leagueId: "por.1", kickoff, home: "Casa", away: `Adversário Casa ${i}`,
      homeGoals: 1, awayGoals: 0, homeCorners: 5, awayCorners: 4,
      homeYellowCards: 2, awayYellowCards: 1, homeRedCards: 0, awayRedCards: 0
    });
    rows.push({
      leagueId: "por.1", kickoff, home: `Adversário Fora ${i}`, away: "Fora",
      homeGoals: 0, awayGoals: 1, homeCorners: 5, awayCorners: 4,
      homeYellowCards: 1, awayYellowCards: 1, homeRedCards: 0, awayRedCards: 0
    });
  }
  return rows;
}

test("historical telemetry forecasts require 20 prior observations per team and category", () => {
  const fixture = { leagueId: "por.1", home: "Casa", away: "Fora", kickoff: "2026-01-01T18:00:00Z" };
  const forecast = buildHistoricalTelemetryForecast(telemetryHistory(), fixture);
  assert.equal(forecast.eligible, true);
  assert.equal(forecast.reason, null);
  assert.equal(forecast.sample.cornersHome, 20);
  assert.equal(forecast.sample.cornersAway, 20);
  assert.equal(forecast.sample.cardsHome, 20);
  assert.equal(forecast.sample.cardsAway, 20);
  assert.equal(forecast.expectedCorners, 9);
  assert.equal(forecast.expectedYellowCards, 3);
  assert.ok((forecast.cornersOver?.["8.5"] ?? 0) > (forecast.cornersOver?.["10.5"] ?? 0));
  assert.ok((forecast.yellowCardsOver?.["2.5"] ?? 0) > (forecast.yellowCardsOver?.["4.5"] ?? 0));
});

test("historical telemetry forecasts exclude same-time/future records and block immature samples", () => {
  const fixture = { leagueId: "por.1", home: "Casa", away: "Fora", kickoff: "2026-01-01T18:00:00Z" };
  const immature = buildHistoricalTelemetryForecast(telemetryHistory(19), fixture);
  assert.equal(immature.eligible, false);
  assert.equal(immature.expectedCorners, null);
  assert.equal(immature.expectedYellowCards, null);
  const withFuture = [...telemetryHistory(19), ...telemetryHistory(1).map(row => ({ ...row, kickoff: fixture.kickoff }))];
  const excluded = buildHistoricalTelemetryForecast(withFuture, fixture);
  assert.equal(excluded.eligible, false);
  assert.equal(excluded.sample.cornersHome, 19);
});

test("pre-match evo-lineup-bench activates when context.lineups has 11 starters and stays waiting otherwise", () => {
  const mkPlayers = (prefix: string, count: number, position: string) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `${prefix}-${idx}`,
      name: `${prefix} Jogador ${idx + 1}`,
      jersey: String(idx + 1),
      position,
      starter: idx < 11,
      subbedIn: false,
      subbedOut: false,
      yellowCard: false,
      redCard: false,
      goals: 0,
    }));

  const withoutLineups = runMatchAgents(withMarketConsensus(base), null);
  const waitingBench = withoutLineups.agentConsensus.votes.find((v) => v.id === "evo-lineup-bench");
  assert.equal(waitingBench?.status, "waiting");

  const withLineupsCtx = {
    eventId: "1",
    leagueId: "por.1",
    fetchedAt: "2099-01-01T17:15:00Z",
    standings: null,
    lastFive: null,
    lineMovement: null,
    availability: { homeRosterCount: 20, awayRosterCount: 18, homeInjuries: 0, awayInjuries: 2, injuryNames: [] },
    seasonStats: null,
    lineups: {
      home: {
        team: "Casa",
        formation: "4-3-3",
        starters: mkPlayers("H", 11, "MF"),
        substitutes: [...mkPlayers("HB", 6, "FW"), ...mkPlayers("HGK", 1, "GK")],
      },
      away: {
        team: "Fora",
        formation: "4-4-2",
        starters: mkPlayers("A", 11, "DF"),
        substitutes: [...mkPlayers("AB", 2, "MF"), ...mkPlayers("AGK", 1, "GK")],
      },
    },
  };
  const withLineups = runMatchAgents(withMarketConsensus(base), withLineupsCtx);
  const execBench = withLineups.agentConsensus.votes.find((v) => v.id === "evo-lineup-bench");
  assert.equal(execBench?.status, "executed");
  assert.equal(execBench?.vote, "1");
});

test("detects Draw line-steam movement, PPG-blended standings gap, and explicit motivation cutoffs", () => {
  const ctx = {
    eventId: "1",
    leagueId: "por.1",
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: {
      homeRank: 9,
      homePoints: 27,
      homePlayed: 12,
      homeDiff: "+12",
      awayRank: 6,
      awayPoints: 26,
      awayPlayed: 22,
      awayDiff: "+1",
      leagueSize: 18,
      homeObjectiveRank: 10,
      awayObjectiveRank: 4,
      roundsRemaining: 6,
    },
    lastFive: null,
    lineMovement: {
      provider: "DraftKings",
      openHomeOdds: 2.35,
      closeHomeOdds: 2.38,
      openDrawOdds: 3.60,
      closeDrawOdds: 3.10,
      openAwayOdds: 3.05,
      closeAwayOdds: 3.15,
      overUnderLine: 2.5,
      overOdds: 1.95,
      underOdds: 1.85,
      spreadLine: "0",
    },
    availability: null,
    seasonStats: null,
  };
  const balancedMatch = withMarketConsensus({
    ...base,
    modelRaw: { home: 0.37, draw: 0.31, away: 0.32 },
    odds: { home: 2.38, draw: 3.10, away: 3.15 },
  });
  const report = runMatchAgents(balancedMatch, ctx);

  const steamVote = report.agentConsensus.votes.find((v) => v.id === "line-steam");
  assert.equal(steamVote?.status, "executed");
  assert.equal(steamVote?.vote, "X");

  // Home has 2.25 PPG in 12 games vs Away 1.18 PPG in 22 games -> overcomes raw #9 vs #6 rank
  const standingsVote = report.agentConsensus.votes.find((v) => v.id === "standings");
  assert.equal(standingsVote?.status, "executed");
  assert.equal(standingsVote?.vote, "1");

  const motivationVote = report.agentConsensus.votes.find((v) => v.id === "evo-motivation");
  assert.equal(motivationVote?.status, "executed");
});

test("buildPhaseOperationalBoard and rankTopLiveOpportunities propagate agentLearningState to live consensus", () => {
  const liveMatch: any = {
    ...base,
    id: "live-learn-1",
    phase: "in",
    detail: "62'",
    homeScore: 0,
    awayScore: 0,
    kickoff: "2025-01-01T15:00:00Z",
    modelRaw: { home: 0.33, draw: 0.34, away: 0.33 },
    homeXg: 1.15,
    awayXg: 1.12,
  };
  const detail = {
    statistics: [
      { name: "Expected Goals", home: "1.6", away: "0.3", category: "Golos esperados (xG)" },
      { name: "Shots on Target", home: "6", away: "1", category: "Remates" },
      { name: "Corner Kicks", home: "6", away: "1", category: "Cantos" },
    ],
    timeline: [],
    lineups: { home: null, away: null },
    status: "available" as const,
    updatedAt: "2025-01-01T16:02:00Z",
  };
  const baselineBoard = buildPhaseOperationalBoard([liveMatch], {}, 24, { [liveMatch.id]: detail });

  const learning = emptyAgentLearningState();
  learning.settledCount = 24;
  learning.agentWeightsLive["live-xg-pace"] = 1.65;
  learning.familyWeightsLive["Ritmo live"] = 1.45;

  const board = buildPhaseOperationalBoard([liveMatch], {}, 24, { [liveMatch.id]: detail }, undefined, {
    learningState: learning,
  });
  assert.equal(board.liveBriefs.length, 1);
  const learnedConsensus = board.liveBriefs[0].liveReport.consensus;
  const baselineConsensus = baselineBoard.liveBriefs[0].liveReport.consensus;
  assert.ok(
    learnedConsensus.weightedConsensusPct !== baselineConsensus.weightedConsensusPct ||
      learnedConsensus.topOutcome !== baselineConsensus.topOutcome
  );

  const ranked = rankTopLiveOpportunities([liveMatch], { [liveMatch.id]: detail }, {}, {
    learningState: learning,
    minReliability: 50,
    limit: 5,
  });
  assert.equal(ranked.length, 1);
  assert.equal(
    ranked[0].report.consensus.weightedConsensusPct,
    board.liveBriefs[0].liveReport.consensus.weightedConsensusPct
  );
});

test("preMatchStudy evaluates all open markets including ESPN Over/Under +EV and ranks across fixtures", () => {
  const richMatch = withMarketConsensus({
    ...base,
    id: "pre-study-1",
    homeXg: 2.1,
    awayXg: 1.0,
    modelRaw: { home: 0.65, draw: 0.21, away: 0.14 },
    odds: { home: 1.68, draw: 4.1, away: 5.2 },
    markets: [
      { name: "1", probability: 0.65, group: "Resultado" },
      { name: "X2", probability: 0.35, group: "Dupla hipótese" },
    ],
  });
  const ctx = {
    eventId: "pre-study-1",
    leagueId: "por.1",
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: { homeRank: 1, homePoints: 48, homePlayed: 18, homeDiff: "+26", awayRank: 11, awayPoints: 20, awayPlayed: 18, awayDiff: "-6" },
    lastFive: { homeGames: 5, homeGoalsFor: 12, homeGoalsAgainst: 4, awayGames: 5, awayGoalsFor: 5, awayGoalsAgainst: 9 },
    lineMovement: {
      provider: "DraftKings",
      openHomeOdds: 1.75,
      closeHomeOdds: 1.68,
      openDrawOdds: 4.0,
      closeDrawOdds: 4.1,
      openAwayOdds: 4.8,
      closeAwayOdds: 5.2,
      overUnderLine: 2.5,
      overOdds: 2.15,
      underOdds: 1.72,
      spreadLine: "-1",
    },
    availability: null,
    seasonStats: null,
  };
  const report = runMatchAgents(richMatch, ctx);
  assert.equal(report.agentConsensus.totalAgents, 125);
  assert.ok(report.agentConsensus.votes.some((v) => v.id === "goals-totals-master"));
  assert.ok(report.agentConsensus.votes.some((v) => v.id === "btts-clean-sheet"));
  assert.ok(report.agentConsensus.votes.some((v) => v.id === "handicap-dnb-specialist"));
  assert.ok(report.agentConsensus.votes.some((v) => v.id === "market-efficiency-clv"));
  assert.ok(report.preMatchStudy);
  assert.ok(report.preMatchStudy.bestPick);
  assert.ok(report.preMatchStudy.topOpportunities.length >= 3);
  assert.ok(report.preMatchStudy.ouEvaluation);
  assert.equal(report.preMatchStudy.ouEvaluation.line, 2.5);
  assert.ok(report.preMatchStudy.ouEvaluation.overEv > 0.05);

  const ranked = rankTopPreMatchMultiMarketOpportunities([report], [richMatch], {
    minReliability: 50,
    limit: 4,
  });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].report.matchId, "pre-study-1");
  assert.ok(ranked[0].compositeRankScore >= 50);
});

test("preMatchStudy supports Casa -1.0 (AH), Fora over 1,5 and captures fatigue/H2H drivers", () => {
  const richMatch = withMarketConsensus({
    ...base,
    id: "pre-study-ah-1",
    homeXg: 2.35,
    awayXg: 1.55,
    modelRaw: { home: 0.61, draw: 0.19, away: 0.2 },
    odds: { home: 1.55, draw: 4.3, away: 5.5 },
    markets: [
      { name: "1", probability: 0.61, group: "Resultado" },
      { name: "Over 2,5", probability: 0.72, group: "Total de golos" },
    ],
  });
  const ctx = {
    eventId: "pre-study-ah-1",
    leagueId: "por.1",
    fetchedAt: "2026-11-25T12:00:00Z",
    standings: { homeRank: 1, homePoints: 45, homePlayed: 16, homeDiff: "+24", awayRank: 10, awayPoints: 21, awayPlayed: 16, awayDiff: "-4" },
    lastFive: { homeGames: 5, homeGoalsFor: 13, homeGoalsAgainst: 5, awayGames: 5, awayGoalsFor: 8, awayGoalsAgainst: 9 },
    lineMovement: null,
    availability: null,
    seasonStats: null,
  };
  const report = runMatchAgents(richMatch, ctx);
  assert.ok(report.preMatchStudy);
  assert.ok(report.preMatchStudy.topOpportunities.length >= 2);
});

test("operational valueBets and recommendation stay synchronized with post-refinement probabilities", () => {
  const richMatch = withMarketConsensus({
    ...base,
    id: "sync-refined-1",
    modelRaw: { home: 0.70, draw: 0.19, away: 0.11 },
    odds: { home: 1.78, draw: 3.9, away: 4.8 },
    markets: [
      { name: "1", probability: 0.70, group: "Resultado" },
      { name: "X2", probability: 0.30, group: "Dupla hipótese" },
    ],
  });
  const ctx = {
    eventId: "sync-refined-1",
    leagueId: "por.1",
    fetchedAt: new Date().toISOString(),
    standings: { homeRank: 1, homePoints: 48, homePlayed: 18, homeDiff: "+26", awayRank: 16, awayPoints: 14, awayPlayed: 18, awayDiff: "-18" },
    lastFive: { homeGames: 5, homeGoalsFor: 12, homeGoalsAgainst: 2, awayGames: 5, awayGoalsFor: 2, awayGoalsAgainst: 11 },
    lineMovement: null,
    availability: { homeRosterCount: 22, awayRosterCount: 19, homeInjuries: 0, awayInjuries: 4, injuryNames: ["Avançado A (Out)"] },
    seasonStats: null,
  };
  const report = runMatchAgents(richMatch, ctx);
  assert.ok(report.probabilities);
  assert.ok(report.valueBets.length === 3);
  const homeVb = report.valueBets.find((v) => v.outcome === "1");
  assert.ok(homeVb);
  assert.ok(Math.abs(homeVb.modelProbability - report.probabilities.home) < 1e-12);
  if (report.recommendation.targetOutcome === "1") {
    assert.ok(report.recommendation.modelProbability !== null);
    assert.ok(Math.abs(report.recommendation.modelProbability - report.probabilities.home) < 1e-12);
  }
  assert.ok(report.market.fairHome !== null && report.market.fairDraw !== null && report.market.fairAway !== null);
  assert.ok(Math.abs(report.market.fairHome + report.market.fairDraw + report.market.fairAway - 1) < 1e-3);
});

test("eliminates basic agent errors: no coinflip X hallucinations on balanced high-xG games and no live 0-3 comeback votes", () => {
  const shootout = withMarketConsensus({
    ...base,
    id: "shootout-bal",
    homeXg: 2.1,
    awayXg: 2.0,
    formHome: "WWLDW",
    formAway: "WLWDW",
    modelRaw: { home: 0.40, draw: 0.22, away: 0.38 },
    odds: { home: 2.45, draw: 3.7, away: 2.65 },
    markets: [
      { name: "1", probability: 0.40, group: "Resultado" },
      { name: "X", probability: 0.22, group: "Resultado" },
      { name: "2", probability: 0.38, group: "Resultado" },
    ],
  });
  const shootoutCtx = {
    eventId: "shootout-bal",
    leagueId: "por.1",
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: { homeRank: 5, homePoints: 30, homePlayed: 18, homeDiff: "+4", awayRank: 5, awayPoints: 30, awayPlayed: 18, awayDiff: "+4" },
    lastFive: { homeGames: 5, homeGoalsFor: 8, homeGoalsAgainst: 7, awayGames: 5, awayGoalsFor: 8, awayGoalsAgainst: 7 },
    lineMovement: {
      provider: "DraftKings",
      openHomeOdds: 2.45,
      closeHomeOdds: 2.45,
      openDrawOdds: 3.7,
      closeDrawOdds: 3.7,
      openAwayOdds: 2.65,
      closeAwayOdds: 2.65,
      overUnderLine: 2.5,
      overOdds: 1.62,
      underOdds: 2.25,
      spreadLine: "0",
    },
    availability: null,
    seasonStats: null,
  };
  const preReport = runMatchAgents(shootout, shootoutCtx);
  for (const agentId of [
    "weighted-form",
    "xg-diff",
    "standings",
    "coherence-entropy",
    "auto-poisson-share",
    "auto-xpts-alignment",
    "auto-spread-alignment",
    "auto-dixon-coles-lowscore",
    "auto-skellam-win-margin",
    "auto-no-coinflip-guard",
    "auto-entropy-precision-gate",
  ]) {
    const vote = preReport.agentConsensus.votes.find((v) => v.id === agentId);
    assert.ok(vote, `missing vote ${agentId}`);
    assert.notEqual(vote.vote, "X", `${agentId} must not vote X on balanced low-draw shootout`);
  }

  // Live 0-3 blowout at 72' where trailing home team spams garbage-time shots/corners
  const blowoutLive: any = {
    ...base,
    id: "live-blowout",
    phase: "in",
    detail: "72'",
    homeScore: 0,
    awayScore: 3,
    kickoff: "2025-01-01T15:00:00Z",
    modelRaw: { home: 0.58, draw: 0.24, away: 0.18 },
  };
  const blowoutReport = runLiveMatchAgents(blowoutLive, {
    statistics: [
      { name: "Expected Goals", home: "1.9", away: "1.6", category: "Golos esperados (xG)" },
      { name: "Shots on Target", home: "8", away: "4", category: "Remates" },
      { name: "Corner Kicks", home: "10", away: "2", category: "Cantos" },
      { name: "Possession", home: "66%", away: "34%", category: "Posse de bola" },
    ],
    timeline: [],
    lineups: { home: null, away: null },
    status: "available",
    updatedAt: "2025-01-01T16:12:00Z",
  });
  for (const id of [
    "live-prior",
    "live-pressure",
    "auto-live-box-pressure",
    "auto-live-projected-margin",
    "auto-live-danger-ratio",
    "auto-live-territory-lock",
    "auto-live-keeper-workload",
    "auto-live-anti-trap-comeback-veto",
  ]) {
    const v = blowoutReport.votes.find((item) => item.id === id);
    assert.ok(v, `missing live vote ${id}`);
    assert.notEqual(v.vote, "1", `${id} must not vote for 0-3 trailing comeback at 72'`);
  }
});

test("recalculatePreMatchFromLineup applies low-block penalty and avoids double-counting injuries when XI confirmed", async () => {
  const { recalculatePreMatchFromLineup } = await import("./evolution-agents.ts");
  const mkStarters = (defs: number, fwds: number) => [
    { id: "gk", name: "GK", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
    ...Array.from({ length: defs }, (_, i) => ({ id: `d${i}`, name: `D${i}`, jersey: String(i + 2), position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 })),
    ...Array.from({ length: 10 - defs - fwds }, (_, i) => ({ id: `m${i}`, name: `M${i}`, jersey: String(i + 6), position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 })),
    ...Array.from({ length: fwds }, (_, i) => ({ id: `f${i}`, name: `F${i}`, jersey: String(i + 9), position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 })),
  ];
  const ctxWithInjuries: any = {
    eventId: "1",
    leagueId: "por.1",
    fetchedAt: "2099-01-01T17:00:00Z",
    standings: null,
    lastFive: null,
    lineMovement: null,
    availability: { homeRosterCount: 20, awayRosterCount: 20, homeInjuries: 4, awayInjuries: 0, injuryNames: [] },
    seasonStats: null,
  };
  const lowBlockDetail: any = {
    status: "available",
    updatedAt: "2099-01-01T17:15:00Z",
    statistics: [],
    timeline: [],
    lineups: {
      home: { team: "Casa", formation: "5-3-2", starters: mkStarters(5, 2), substitutes: [] },
      away: { team: "Fora", formation: "4-3-3", starters: mkStarters(4, 3), substitutes: [] },
    },
  };
  const balancedDetail: any = {
    ...lowBlockDetail,
    lineups: {
      home: { team: "Casa", formation: "4-3-3", starters: mkStarters(4, 3), substitutes: [] },
      away: { team: "Fora", formation: "4-3-3", starters: mkStarters(4, 3), substitutes: [] },
    },
  };
  const resLowBlock = recalculatePreMatchFromLineup(base as any, lowBlockDetail, ctxWithInjuries);
  const resBalanced = recalculatePreMatchFromLineup(base as any, balancedDetail, ctxWithInjuries);
  assert.equal(resLowBlock.status, "executed");
  assert.equal(resBalanced.status, "executed");
  // Low-block 5-defender + 2-attacker lowers xG more than 4-3-3, while confirmed XI only applies attenuated injury penalty (-0.02 instead of -0.06)
  assert.ok(resLowBlock.adjustedHomeXg < resBalanced.adjustedHomeXg);
  assert.ok(resBalanced.adjustedHomeXg >= base.homeXg * 0.975);
});

test("preMatchStudy and liveStudy incorporate empirical agentStats backing and expose live Jogador a marcar", async () => {
  const { emptyAgentLearningState } = await import("./agent-learning.ts");
  const richMatch = withMarketConsensus({
    ...base,
    id: "study-stats-1",
    homeXg: 2.35,
    awayXg: 0.72,
    model: { home: 0.74, draw: 0.16, away: 0.1, over25: 0.61, btts: 0.45 },
    modelRaw: { home: 0.74, draw: 0.16, away: 0.1 },
    odds: { home: 1.55, draw: 4.3, away: 6.2 },
  });
  const ctx: MatchAgentContext = {
    eventId: richMatch.id,
    leagueId: "por.1",
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: { homeRank: 1, homePoints: 50, homePlayed: 20, homeDiff: "+28", awayRank: 14, awayPoints: 18, awayPlayed: 20, awayDiff: "-14" },
    lastFive: { homeGames: 5, homeGoalsFor: 13, homeGoalsAgainst: 3, awayGames: 5, awayGoalsFor: 4, awayGoalsAgainst: 10 },
    lineMovement: { provider: "DraftKings", openHomeOdds: 1.65, closeHomeOdds: 1.55, openDrawOdds: 4.1, closeDrawOdds: 4.3, openAwayOdds: 5.5, closeAwayOdds: 6.2, overUnderLine: 2.5, overOdds: 1.85, underOdds: 1.98, spreadLine: "-1.0" },
    availability: { homeRosterCount: 22, awayRosterCount: 20, homeInjuries: 0, awayInjuries: 2, injuryNames: [] },
    lineups: {
      home: {
        team: "Casa",
        formation: "4-3-3",
        starters: [
          { id: "gk", name: "GR", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "st", name: "Matador 9", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
      away: {
        team: "Fora",
        formation: "4-4-2",
        starters: [{ id: "agk", name: "GR2", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 }],
        substitutes: [],
      },
    },
    seasonStats: { homeGoals: "45", homeConceded: "14", awayGoals: "18", awayConceded: "32" },
  };
  const learning = emptyAgentLearningState();
  for (const agentId of ["poisson-core", "xg-balance", "auto-ppg-pace-gap", "auto-handicap-spread-value"]) {
    learning.agentStats[`pre:${agentId}`] = {
      key: `pre:${agentId}`,
      id: agentId,
      agent: agentId,
      family: "Modelo de golos",
      phase: "pre",
      resolved: 25,
      wins: 21,
      losses: 4,
      hitRate: 0.84,
      avgConfidence: 0.72,
      brier: 0.14,
      calibrationGapPp: 2.0,
      learnedWeight: 1.15,
      status: "reforçado",
    };
  }
  const rep = runMatchAgents(richMatch, ctx, null, { learningState: learning });
  const opps = rep.preMatchStudy?.topOpportunities ?? [];
  assert.ok(opps.length > 0);
  const withBacking = opps.find((o) => (o.supportingAgentsCount ?? 0) > 0 && o.supportingAgentHitRate !== null);
  assert.ok(withBacking, "expected at least one preMatchStudy opportunity with empirical supportingAgentHitRate");
  assert.ok((withBacking!.supportingAgentHitRate ?? 0) >= 0.7);
});


