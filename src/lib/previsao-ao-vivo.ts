/** Previsão com o jogo a decorrer: golos que faltam, mercados e próximo golo. */
import { remainingGoals, remainingGoalShare } from "./live-model.ts";
import { shotLift } from "./remates-vivo.ts";

import { scoreMatrix, summarize, calculateMarketProbabilities } from "./matriz-golos.ts";
import type { MarketProbability, MatchDetail, MatchTimelineEvent, MatchView, TeamLineup } from "./football.ts";

export type LiveTelemetrySummary = {
  hasLiveXg: boolean;
  hasShotsOnTarget: boolean;
  hasTotalShots: boolean;
  hasCorners: boolean;
  hasYellowCards: boolean;
  hasRedCards: boolean;
  hasFouls: boolean;
  hasPossession: boolean;
  hasLineups: boolean;
  hasTimeline: boolean;
  liveXg: { home: number; away: number } | null;
  shotsOnTarget: { home: number; away: number } | null;
  totalShots: { home: number; away: number } | null;
  corners: { home: number; away: number } | null;
  yellowCards: { home: number; away: number } | null;
  redCards: { home: number; away: number } | null;
  fouls: { home: number; away: number } | null;
  possession: { home: number; away: number } | null;
};

export type LiveRemainingMarkets = {
  over05Remaining: number;
  over15Remaining: number;
  over25Remaining: number;
  under05Remaining: number;
  under15Remaining: number;
  under25Remaining: number;
  bttsRemaining: number;
  homeGoalRemaining: number;
  awayGoalRemaining: number;
  homeRestWin: number;
  drawRest: number;
  awayRestWin: number;
};

export function isFullTimeMarketSettled(
  marketName: string,
  homeScore: number,
  awayScore: number
): boolean {
  const total = homeScore + awayScore;
  switch (marketName) {
    case "Over 0,5":
    case "Under 0,5":
      return total >= 1;
    case "Over 1,5":
    case "Under 1,5":
      return total >= 2;
    case "Over 2,5":
    case "Under 2,5":
      return total >= 3;
    case "Over 3,5":
    case "Under 3,5":
      return total >= 4;
    case "Over 4,5":
    case "Under 4,5":
      return total >= 5;
    case "BTTS — Sim":
    case "BTTS — Não":
      return homeScore >= 1 && awayScore >= 1;
    case "Casa over 0,5":
      return homeScore >= 1;
    case "Casa over 1,5":
      return homeScore >= 2;
    case "Fora over 0,5":
      return awayScore >= 1;
    case "Fora over 1,5":
      return awayScore >= 2;
    case "Casa sem sofrer":
    case "Casa vence sem sofrer":
      return awayScore >= 1;
    case "Fora sem sofrer":
    case "Fora vence sem sofrer":
      return homeScore >= 1;
    case "0–1 golos":
      return total >= 2;
    case "2–3 golos":
    case "4+ golos":
      return total >= 4;
    default:
      return false;
  }
}

export type LiveTelemetrySnapshot = {
  capturedAt: string;
  minute: number;
  liveXg: { home: number; away: number } | null;
  shotsOnTarget: { home: number; away: number } | null;
  totalShots: { home: number; away: number } | null;
  corners: { home: number; away: number } | null;
  /** Optional for backwards compatibility with snapshots persisted before card telemetry. */
  yellowCards?: { home: number; away: number } | null;
  redCards?: { home: number; away: number } | null;
  fouls?: { home: number; away: number } | null;
};

export type LiveRecentMomentum = {
  windowMinutes: number;
  deltaHomeShots: number;
  deltaAwayShots: number;
  deltaHomeCorners: number;
  deltaAwayCorners: number;
  deltaHomeXg: number | null;
  deltaAwayXg: number | null;
  dominantSide: "home" | "away" | "balanced";
  paceShift: "acelerou" | "travou" | "estável";
  summary: string;
};

export type LiveForecast = {
  minute:number; score:{home:number;away:number}; projectedFinal:{home:number;away:number};
  probabilities:{home:number;draw:number;away:number}; markets:MarketProbability[];
  bestMarket:MarketProbability|null; remainingXg:{home:number;away:number}; liveXgUsed:boolean;
  baselineRemainingXg?:{home:number;away:number};
  liveFactors?:string[];
  addedMinutesEstimate?:number;
  varFreezeAlert?:boolean;
  momentumNote?:string|null;
  recentMomentum?:LiveRecentMomentum|null;
  nextGoal?:{home:number;drawNone:number;away:number;fairHomeOdds:number|null;fairAwayOdds:number|null}|null;
  scoreReconciled?:boolean;
  secondYellowRisk?:{home:number;away:number};
  isHalfTime?:boolean;
  remainingCurveFraction?:number;
  /** Chances created so far against what was expected by this minute; `null` without shots or xG. */
  attackPace?:number|null;
  remainingMarkets?:LiveRemainingMarkets;
  telemetrySummary?:LiveTelemetrySummary;
  liveTrustScore?:number;
  liveTrustGrade?:"Baixa"|"Moderada"|"Elevada";
  volatilityLevel?:"Controlada"|"Moderada"|"Elevada"|"Pausa VAR"|"Em dessincronização";
};
export function parseLiveMinute(detail:string):number|null {
  if(/\b(?:HT|intervalo|half.?time)\b/i.test(detail))return 45;
  const clock=detail.match(/(\d{1,3})(?:\s*\+\s*\d{1,2})?\s*['\u2032]/);
  const digital=detail.match(/(\d{1,3}):\d{2}/);
  const value=clock??digital;
  if(!value)return null;
  const minute=Number(value[1]);
  return Number.isFinite(minute)?Math.max(0,Math.min(90,minute)):null;
}
function liveStatPair(statistics:MatchDetail["statistics"]|undefined,pattern:RegExp):{home:number;away:number}|null {
  const item=statistics?.find(stat=>pattern.test(stat.name+" "+stat.category));
  if(!item)return null;
  const parse=(value:string)=>Number(value.replace(",",".").replace(/[^0-9.\-]/g,""));
  const home=parse(item.home),away=parse(item.away);
  return Number.isFinite(home)&&Number.isFinite(away)&&home>=0&&away>=0?{home,away}:null;
}
export function extractLiveTelemetrySnapshot(
  detail: MatchDetail | null | undefined,
  minute: number,
  capturedAt = new Date().toISOString()
): LiveTelemetrySnapshot | null {
  if (!detail?.statistics?.length || !Number.isFinite(minute)) return null;
  const liveXg = liveStatPair(detail.statistics, /expected goals|golos esperados|\bxg\b/i);
  const shotsOnTarget = liveStatPair(detail.statistics, /shots on target|shots on goal|remates enquadrados/i);
  const totalShots = liveStatPair(detail.statistics, /total shots|remates totais|\bshots\b/i);
  const corners = liveStatPair(detail.statistics, /corner|canto/i);
  const yellowCards = liveStatPair(detail.statistics, /yellow cards?|cart[ãõo]+e?s? amarelo/i);
  const redCards = liveStatPair(detail.statistics, /red cards?|cart[ãõo]+e?s? vermelho|expuls/i);
  const fouls = liveStatPair(detail.statistics, /fouls?|faltas/i);
  if (!liveXg && !shotsOnTarget && !totalShots && !corners && !yellowCards && !redCards && !fouls) return null;
  return { capturedAt, minute, liveXg, shotsOnTarget, totalShots, corners, yellowCards, redCards, fouls };
}
function classifySubRole(position:string):"att"|"def"|"mid"{
  const pos=position.trim();
  if(/^(?:f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(pos))return "att";
  if(/^(?:d|df|cb|lb|rb|wb|gk|gr|def)/i.test(pos))return "def";
  return "mid";
}
/** "90'+4'" is minute 94; first-half stoppage time stays at 45. */
function playedMinutes(detail:string,minute:number):number {
  const added=detail.match(/\b90\s*['\u2032]?\s*\+\s*(\d{1,2})/);
  if(added)return 90+Number(added[1]);
  const clock=Number(detail.match(/(\d{1,3})\s*['\u2032]/)?.[1]);
  return clock>90?Math.max(clock,100):minute;
}
/**
 * Quem perde por um empata mais vezes do que os golos sozinhos dizem: 22,9% reais contra 19,9% previstos ao intervalo.
 * Ajustado nos jogos até meio de 2024 e confirmado nos 18 126 seguintes. Ver docs/AGENT_ARCHITECTURE.md.
 */
const DRAW_LIFT=0.18;
function liftDraw(matrix:number[][],lead:number):void {
  if(Math.abs(lead)!==1)return;
  const {draw}=summarize(matrix); if(draw<=0.001||draw>=0.999)return;
  const next=1/(1+Math.exp(-(Math.log(draw/(1-draw))+DRAW_LIFT))),up=next/draw,down=(1-next)/(1-draw);
  matrix.forEach((row,h)=>row.forEach((p,a)=>{row[a]=p*(h===a?up:down);}));
}
/** Goals still to come from the measured live model (live-model.ts), plus match notes, VAR freeze and next-goal odds. */
export function calculateLiveForecast(
  match:MatchView,
  statistics?:MatchDetail["statistics"],
  timeline?:MatchDetail["timeline"],
  lineups?:MatchDetail["lineups"],
  previousTelemetry?:LiveTelemetrySnapshot|null
):LiveForecast|null {
  const currentHomeScore=match.homeScore,currentAwayScore=match.awayScore;
  if(match.phase!=="in"||currentHomeScore===null||currentAwayScore===null||!Number.isInteger(currentHomeScore)||!Number.isInteger(currentAwayScore)||currentHomeScore<0||currentAwayScore<0)return null;
  const minute=parseLiveMinute(match.detail); if(minute===null)return null;
  const isHalfTime=/\b(?:HT|intervalo|half.?time)\b/i.test(match.detail);
  const playedAt=playedMinutes(match.detail,minute);
  const remaining=remainingGoalShare(playedAt);

  const observed=minute>=15?liveStatPair(statistics,/expected goals|golos esperados|\bxg\b/i):null;
  const shotsOnTargetPair=liveStatPair(statistics,/shots on target|shots on goal|remates enquadrados/i);
  const totalShotsPair=liveStatPair(statistics,/total shots|remates totais|\bshots\b/i);
  const corners=liveStatPair(statistics,/corner|canto/i);
  const possession=liveStatPair(statistics,/possession|posse/i);

  const redStats=liveStatPair(statistics,/red card|cart[ãõo]+e?s? vermelho|expuls/i);
  const redHomeEvents=timeline?timeline.filter(e=>e.type==="red-card"&&e.side==="home").length:0;
  const redAwayEvents=timeline?timeline.filter(e=>e.type==="red-card"&&e.side==="away").length:0;
  const activePlayers=(side:TeamLineup|null|undefined)=>
    side?[...side.starters.filter(p=>!p.subbedOut),...side.substitutes.filter(p=>p.subbedIn&&!p.subbedOut)]:[];
  const redHomeLineup=lineups?.home?[...lineups.home.starters,...lineups.home.substitutes].filter(p=>p.redCard).length:0;
  const redAwayLineup=lineups?.away?[...lineups.away.starters,...lineups.away.substitutes].filter(p=>p.redCard).length:0;
  const homeReds=Math.max(redStats?.home??0,redHomeEvents,redHomeLineup,match.vermelhos?.[0]??0);
  const awayReds=Math.max(redStats?.away??0,redAwayEvents,redAwayLineup,match.vermelhos?.[1]??0);

  // Facts of the match shown to the user. Only red cards, the score and (without odds) the attacking pace move the forecast.
  const liveFactors:string[]=[];
  if(match.priorSource!=="odds"){
    if(observed)liveFactors.push("Golos esperados até agora");
    else if(shotsOnTargetPair)liveFactors.push("Ritmo de remates enquadrados");
  }

  const evMinute = (e: MatchTimelineEvent) => e.minuteNum ?? parseClockMinute(e.clock);

  if(homeReds>awayReds)liveFactors.push(`Expulsão casa (${homeReds})`);
  else if(awayReds>homeReds)liveFactors.push(`Expulsão fora (${awayReds})`);

  const goalDiff=currentHomeScore-currentAwayScore;

  // #16 Tactical substitution & fresh-legs pace factor (offensive push vs defensive lockdown)
  const analyzeSubTactics=(sideLineup:TeamLineup|null|undefined)=>{
    if(!sideLineup)return null;
    const subIn=sideLineup.substitutes.filter(p=>p.subbedIn);
    const subOut=sideLineup.starters.filter(p=>p.subbedOut);
    if(!subIn.length)return null;
    const attDelta=subIn.filter(p=>classifySubRole(p.position)==="att").length-subOut.filter(p=>classifySubRole(p.position)==="att").length;
    const defDelta=subIn.filter(p=>classifySubRole(p.position)==="def").length-subOut.filter(p=>classifySubRole(p.position)==="def").length;
    return {count:subIn.length,attDelta,defDelta};
  };
  const homeSubTactics=analyzeSubTactics(lineups?.home);
  const awaySubTactics=analyzeSubTactics(lineups?.away);
  if(minute>=55&&(timeline?.some(e=>e.type==="substitution")||homeSubTactics||awaySubTactics)){
    const lateHomeSubs=homeSubTactics?.count??(timeline?.filter(e=>e.type==="substitution"&&e.side==="home"&&(evMinute(e)??0)>=55).length??0);
    const lateAwaySubs=awaySubTactics?.count??(timeline?.filter(e=>e.type==="substitution"&&e.side==="away"&&(evMinute(e)??0)>=55).length??0);
    if(lateHomeSubs>0){
      const offensivePush=homeSubTactics&&homeSubTactics.attDelta>0&&goalDiff<=0;
      const defensiveLock=homeSubTactics&&homeSubTactics.defDelta>0&&goalDiff>=1&&minute>=70;
      if(offensivePush)liveFactors.push("Subs ofensivas casa");
      else if(defensiveLock)liveFactors.push("Casa fecha com subs defensivas");
    }
    if(lateAwaySubs>0){
      const offensivePush=awaySubTactics&&awaySubTactics.attDelta>0&&goalDiff>=0;
      const defensiveLock=awaySubTactics&&awaySubTactics.defDelta>0&&goalDiff<=-1&&minute>=70;
      if(offensivePush)liveFactors.push("Subs ofensivas fora");
      else if(defensiveLock)liveFactors.push("Fora fecha com subs defensivas");
    }
    if((lateHomeSubs>0||lateAwaySubs>0)&&!liveFactors.some(f=>f.startsWith("Subs ")||f.includes("fecha com subs"))){
      liveFactors.push(`Subs frescas (${lateHomeSubs}/${lateAwaySubs})`);
    }
  }

  // #17 Second-yellow card discipline risk among active players currently on the pitch
  const homeBookedActive=activePlayers(lineups?.home).filter(p=>p.yellowCard&&!p.redCard).length;
  const awayBookedActive=activePlayers(lineups?.away).filter(p=>p.yellowCard&&!p.redCard).length;
  if(homeBookedActive>=3&&homeReds===0){
    liveFactors.push(`Risco 2.º amarelo casa (${homeBookedActive})`);
  }
  if(awayBookedActive>=3&&awayReds===0){
    liveFactors.push(`Risco 2.º amarelo fora (${awayBookedActive})`);
  }

  // #24 The team losing by one scores a little more until the end
  if(goalDiff===-1)liveFactors.push("Casa à procura do empate");
  else if(goalDiff===1)liveFactors.push("Fora à procura do empate");

  // #25 Stoppage / added minutes estimate from goals, subs, VAR & cards
  const timelineGoals=timeline?.filter(e=>e.type==="goal").length??0;
  const goalsCount=Math.max(currentHomeScore+currentAwayScore,timelineGoals);
  const subsCount=timeline?.filter(e=>e.type==="substitution").length??0;
  const varCount=timeline?.filter(e=>e.type==="var").length??0;
  const redCount=timeline?.filter(e=>e.type==="red-card").length??0;
  const halfRef=minute<=45?0:1;
  const addedMinutesEstimate=Math.min(12,Math.max(1,Math.round(1+goalsCount*0.5+subsCount*0.35+varCount*1.5+redCount*1.0+(halfRef?1:0))));
  if(minute>=75&&minute<90&&addedMinutesEstimate>=6)liveFactors.push(`Descontos estimados (+${addedMinutesEstimate}')`);

  // #26 Momentum detector (corners + shots on target/total + recent 10-15 min delta)
  const shotsAll=shotsOnTargetPair??totalShotsPair;
  let momentumNote:string|null=null;
  let recentMomentum:LiveRecentMomentum|null=null;
  if(previousTelemetry&&minute-previousTelemetry.minute>=5&&minute-previousTelemetry.minute<=25){
    const winMin=minute-previousTelemetry.minute;
    const prevShots=shotsOnTargetPair&&previousTelemetry.shotsOnTarget
      ?previousTelemetry.shotsOnTarget
      :totalShotsPair&&previousTelemetry.totalShots
        ?previousTelemetry.totalShots
        :null;
    const curShots=shotsOnTargetPair&&previousTelemetry.shotsOnTarget
      ?shotsOnTargetPair
      :totalShotsPair&&previousTelemetry.totalShots
        ?totalShotsPair
        :null;
    const dHS=curShots&&prevShots?Math.max(0,curShots.home-prevShots.home):0;
    const dAS=curShots&&prevShots?Math.max(0,curShots.away-prevShots.away):0;
    const dHC=corners&&previousTelemetry.corners?Math.max(0,corners.home-previousTelemetry.corners.home):0;
    const dAC=corners&&previousTelemetry.corners?Math.max(0,corners.away-previousTelemetry.corners.away):0;
    const dHXg=observed&&previousTelemetry.liveXg?Number(Math.max(0,observed.home-previousTelemetry.liveXg.home).toFixed(2)):null;
    const dAXg=observed&&previousTelemetry.liveXg?Number(Math.max(0,observed.away-previousTelemetry.liveXg.away).toFixed(2)):null;

    const hThreat=dHXg!==null?dHXg:dHS*(shotsOnTargetPair&&previousTelemetry.shotsOnTarget?0.3:0.11)+dHC*0.07;
    const aThreat=dAXg!==null?dAXg:dAS*(shotsOnTargetPair&&previousTelemetry.shotsOnTarget?0.3:0.11)+dAC*0.07;
    const scaled15=((hThreat+aThreat)/Math.max(1,winMin))*15;
    const expected15=Math.max(0.25,(match.homeXg+match.awayXg)*(15/90));
    const dominantSide:LiveRecentMomentum["dominantSide"]=
      hThreat-aThreat>=0.24?"home":aThreat-hThreat>=0.24?"away":"balanced";
    const paceShift:LiveRecentMomentum["paceShift"]=
      scaled15>=expected15*1.32?"acelerou":scaled15<=expected15*0.58?"travou":"estável";

    const dirLabel=dominantSide==="home"
      ?`Domínio recente ${match.home}`
      :dominantSide==="away"
        ?`Domínio recente ${match.away}`
        :"Equilíbrio recente";
    const summary=`Últimos ${winMin}': ${dirLabel} (${dHXg!==null?`ΔxG ${dHXg.toFixed(2)}–${dAXg!.toFixed(2)}`:`rem. ${dHS}–${dAS}`}${corners?` · cantos ${dHC}–${dAC}`:""}) · ritmo ${paceShift}`;
    recentMomentum={
      windowMinutes:winMin,
      deltaHomeShots:dHS,
      deltaAwayShots:dAS,
      deltaHomeCorners:dHC,
      deltaAwayCorners:dAC,
      deltaHomeXg:dHXg,
      deltaAwayXg:dAXg,
      dominantSide,
      paceShift,
      summary,
    };
    momentumNote=summary;
    if(dominantSide!=="balanced"||paceShift!=="estável"){
      liveFactors.push(summary);
    }
  }
  if(!momentumNote&&(corners||shotsAll)){
    const hMom=(corners?.home??0)*0.6+(shotsAll?.home??0);
    const aMom=(corners?.away??0)*0.6+(shotsAll?.away??0);
    if(hMom-aMom>=3)momentumNote=`Pressão casa (${shotsAll?`remates ${shotsAll.home}-${shotsAll.away}`:""}${corners?` · cantos ${corners.home}-${corners.away}`:""})`.trim();
    else if(aMom-hMom>=3)momentumNote=`Pressão fora (${shotsAll?`remates ${shotsAll.home}-${shotsAll.away}`:""}${corners?` · cantos ${corners.home}-${corners.away}`:""})`.trim();
  }

  // #27 VAR / disallowed freeze alert (active VAR event within last 3 minutes)
  const varFreezeAlert=Boolean(timeline?.some(e=>{const em=evMinute(e);return e.type==="var"&&em!==null&&minute-em>=-1&&minute-em<=3;}));
  if(varFreezeAlert)liveFactors.push("Congelamento VAR ativo");

  // #30 Reconcile scoreboard vs timeline goals
  const tlGoals=timeline?timeline.filter(e=>e.type==="goal").length:0;
  const scoreReconciled=tlGoals===0||tlGoals===(currentHomeScore+currentAwayScore);
  if(!scoreReconciled)liveFactors.push("Marcador vs timeline em sincronização");

  const baselineRemainingHomeXg=Math.max(0,match.homeXg*remaining);
  const baselineRemainingAwayXg=Math.max(0,match.awayXg*remaining);
  const plain=remainingGoals({
    prior:{home:match.homeXg,away:match.awayXg},
    priorSource:match.priorSource??"model",
    minute:playedAt,
    score:{home:currentHomeScore,away:currentAwayScore},
    evidence:{reds:{home:homeReds,away:awayReds},xg:observed,shotsOnTarget:shotsOnTargetPair},
  });
  // Os remates só pesam com odds de partida e onze contra onze: foi assim que se mediu.
  const shots=match.priorSource==="odds"&&homeReds+awayReds===0?match.lances?.remates:undefined;
  const remainingHomeXg=plain.home*shotLift(shots?.[0],match.homeXg,minute),remainingAwayXg=plain.away*shotLift(shots?.[1],match.awayXg,minute);
  const createdSoFar=observed?observed.home+observed.away:shotsOnTargetPair?(shotsOnTargetPair.home+shotsOnTargetPair.away)*0.3:null;
  const attackPace=createdSoFar===null?null:Number(((createdSoFar+1)/((match.homeXg+match.awayXg)*(1-remaining)+1)).toFixed(2));
  const future=scoreMatrix(remainingHomeXg,remainingAwayXg,-0.1,10);
  const baselineFuture=scoreMatrix(baselineRemainingHomeXg,baselineRemainingAwayXg,-0.1,10);
  const finalMatrix=Array.from({length:currentHomeScore+11},()=>Array.from({length:currentAwayScore+11},()=>0));
  const baselineFinalMatrix=Array.from({length:currentHomeScore+11},()=>Array.from({length:currentAwayScore+11},()=>0));
  let over05Remaining=0,over15Remaining=0,over25Remaining=0,bttsRemaining=0;
  let homeGoalRemaining=0,awayGoalRemaining=0,homeRestWin=0,drawRest=0,awayRestWin=0;
  future.forEach((row,homeGoals)=>row.forEach((probability,awayGoals)=>{
    finalMatrix[currentHomeScore+homeGoals][currentAwayScore+awayGoals]+=probability;
    if(homeGoals+awayGoals>=1)over05Remaining+=probability;
    if(homeGoals+awayGoals>=2)over15Remaining+=probability;
    if(homeGoals+awayGoals>=3)over25Remaining+=probability;
    if(homeGoals>=1&&awayGoals>=1)bttsRemaining+=probability;
    if(homeGoals>=1)homeGoalRemaining+=probability;
    if(awayGoals>=1)awayGoalRemaining+=probability;
    if(homeGoals>awayGoals)homeRestWin+=probability;
    else if(homeGoals===awayGoals)drawRest+=probability;
    else awayRestWin+=probability;
  }));
  baselineFuture.forEach((row,homeGoals)=>row.forEach((probability,awayGoals)=>{
    baselineFinalMatrix[currentHomeScore+homeGoals][currentAwayScore+awayGoals]+=probability;
  }));
  liftDraw(finalMatrix,currentHomeScore-currentAwayScore);
  liftDraw(baselineFinalMatrix,currentHomeScore-currentAwayScore);
  const result=summarize(finalMatrix),markets=calculateMarketProbabilities(finalMatrix);
  const baselineMarkets=calculateMarketProbabilities(baselineFinalMatrix);
  const baselineByName=new Map(baselineMarkets.map(m=>[m.name,m.probability]));

  // Select genuinely open, informative bestMarket instead of trivial/already-won lines like "Over 0,5" or "Under 4,5"
  const openCandidates=markets.filter(m=>{
    if(isFullTimeMarketSettled(m.name,currentHomeScore,currentAwayScore))return false;
    if(m.probability<=0.02||m.probability>=0.98)return false;
    // Exclude trivial low-line/high-line safety nets unless game state truly makes them tight
    if((m.name==="Over 0,5"||m.name==="Under 0,5")&&(minute<55||m.probability>0.84))return false;
    if(m.name==="Under 4,5"&&currentHomeScore+currentAwayScore<=2)return false;
    if(m.name==="Over 4,5"&&currentHomeScore+currentAwayScore<=2&&m.probability<0.45)return false;
    return true;
  });
  const candidatePool=openCandidates.length>0?openCandidates:markets.filter(m=>!isFullTimeMarketSettled(m.name,currentHomeScore,currentAwayScore));
  const bestMarket=candidatePool
    .map(m=>{
      const p=m.probability;
      const baseP=baselineByName.get(m.name)??p;
      const shift=p-baseP;
      // Sweet spot around 55%-80% (fair odds 1.25-1.82): informative without trivial 95% padding or 20% longshots
      const sweetSpotScore=p<0.40?p*35:p<=0.82?24+(p-0.40)*32:Math.max(10,37.4-(p-0.82)*90);
      const isGenericLowLine=m.name==="Over 0,5"||m.name==="Under 4,5"||m.name==="Casa +1 (incl. empate)"||m.name==="Fora +1 (incl. empate)";
      const specificityBonus=isGenericLowLine?-12:m.group==="Resultado"||m.group==="Total de golos"||m.group==="Ambas marcam"?4:1;
      const score=sweetSpotScore+Math.max(-6,shift*60)+specificityBonus;
      return {m,score};
    })
    .sort((a,b)=>b.score-a.score||b.m.probability-a.m.probability)[0]?.m??null;

  // #28 Instant next-goal fair odds via competing exponential Poisson hazards
  const totalRemXg=remainingHomeXg+remainingAwayXg;
  const pNone=Math.exp(-totalRemXg);
  const pAny=1-pNone;
  const nextHome=totalRemXg>1e-6?pAny*(remainingHomeXg/totalRemXg):0;
  const nextAway=totalRemXg>1e-6?pAny*(remainingAwayXg/totalRemXg):0;
  const nextGoal={
    home:Number(nextHome.toFixed(4)),
    drawNone:Number(pNone.toFixed(4)),
    away:Number(nextAway.toFixed(4)),
    fairHomeOdds:nextHome>0.01?Number((1/nextHome).toFixed(2)):null,
    fairAwayOdds:nextAway>0.01?Number((1/nextAway).toFixed(2)):null,
  };

  const hasLineups=Boolean(lineups?.home?.starters.length||lineups?.away?.starters.length);
  const hasTimeline=Boolean(timeline&&timeline.length>0);
  let trustScore=0;
  trustScore+=observed?30:shotsOnTargetPair?21:totalShotsPair||corners||possession?12:5;
  trustScore+=match.modelSource==="historical-strength"?(match.historicalMatches>=30?25:16):7;
  trustScore+=minute>=30?20:minute>=15?13:6;
  trustScore+=hasLineups?12:0;
  trustScore+=hasTimeline?8:0;
  trustScore+=scoreReconciled&&!varFreezeAlert?5:0;
  if(!scoreReconciled)trustScore-=24;
  if(varFreezeAlert)trustScore-=20;
  const liveTrustScore=Math.max(0,Math.min(100,trustScore));
  const liveTrustGrade:LiveForecast["liveTrustGrade"]=
    liveTrustScore>=72?"Elevada":liveTrustScore>=48?"Moderada":"Baixa";
  const volatilityLevel:LiveForecast["volatilityLevel"]=
    varFreezeAlert?"Pausa VAR"
    :!scoreReconciled?"Em dessincronização"
    :minute<15?"Elevada"
    :observed||shotsOnTargetPair?"Controlada"
    :"Moderada";

  const clampProb=(v:number)=>Number(Math.max(0,Math.min(1,v)).toFixed(4));

  return {
    minute,
    score:{home:currentHomeScore,away:currentAwayScore},
    projectedFinal:{home:currentHomeScore+remainingHomeXg,away:currentAwayScore+remainingAwayXg},
    probabilities:{home:result.home,draw:result.draw,away:result.away},
    markets,
    bestMarket,
    remainingXg:{home:remainingHomeXg,away:remainingAwayXg},
    baselineRemainingXg:{home:baselineRemainingHomeXg,away:baselineRemainingAwayXg},
    liveXgUsed:Boolean(observed),
    liveFactors,
    addedMinutesEstimate,
    varFreezeAlert,
    momentumNote,
    recentMomentum,
    nextGoal,
    scoreReconciled,
    secondYellowRisk:{home:homeBookedActive,away:awayBookedActive},
    isHalfTime,
    remainingCurveFraction:Number(remaining.toFixed(4)),
    attackPace,
    remainingMarkets:{
      over05Remaining:clampProb(over05Remaining),
      over15Remaining:clampProb(over15Remaining),
      over25Remaining:clampProb(over25Remaining),
      under05Remaining:clampProb(1-over05Remaining),
      under15Remaining:clampProb(1-over15Remaining),
      under25Remaining:clampProb(1-over25Remaining),
      bttsRemaining:clampProb(bttsRemaining),
      homeGoalRemaining:clampProb(homeGoalRemaining),
      awayGoalRemaining:clampProb(awayGoalRemaining),
      homeRestWin:clampProb(homeRestWin),
      drawRest:clampProb(drawRest),
      awayRestWin:clampProb(awayRestWin),
    },
    telemetrySummary:{
      hasLiveXg:Boolean(observed),
      hasShotsOnTarget:Boolean(shotsOnTargetPair),
      hasTotalShots:Boolean(totalShotsPair),
      hasCorners:Boolean(corners),
      hasYellowCards:Boolean(liveStatPair(statistics,/yellow cards?|cart[ãõo]+e?s? amarelo/i)),
      hasRedCards:Boolean(redStats),
      hasFouls:Boolean(liveStatPair(statistics,/fouls?|faltas/i)),
      hasPossession:Boolean(possession),
      hasLineups,
      hasTimeline,
      liveXg:observed,
      shotsOnTarget:shotsOnTargetPair,
      totalShots:totalShotsPair,
      corners,
      yellowCards:liveStatPair(statistics,/yellow cards?|cart[ãõo]+e?s? amarelo/i),
      redCards:redStats,
      fouls:liveStatPair(statistics,/fouls?|faltas/i),
      possession,
    },
    liveTrustScore,
    liveTrustGrade,
    volatilityLevel,
  };
}

export function parseClockMinute(clock:string):number|null{
  const m=clock.match(/(\d{1,3})(?:\s*\+\s*(\d{1,2}))?/);
  if(!m)return null;
  const base=Number(m[1]),extra=m[2]?Number(m[2]):0;
  return Number.isFinite(base)?base+extra*0.01:null;
}
