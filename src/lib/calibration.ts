export type ForecastOutcome = "home" | "draw" | "away";
export type ForecastLedgerRecord = {
  home:number; draw:number; away:number; result?:ForecastOutcome;
};
export type CalibrationBin = {
  label:string; lower:number; upper:number; count:number;
  meanConfidence:number; accuracy:number;
  confidenceGap:number; accuracyLower:number; accuracyUpper:number;
  eligible:boolean; overconfident:boolean;
};
export type ForecastMetrics = {
  observations:number; brier:number|null; logLoss:number|null;
};
export function isValidForecastDistribution(values:unknown[]):boolean {
  if(values.length!==3||values.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0||v>1))return false;
  const total=(values as number[]).reduce((sum,value)=>sum+value,0);
  return Math.abs(total-1)<=0.02;
}
export function resolveForecastOutcome(homeScore:number,awayScore:number):ForecastOutcome {
  if(!Number.isFinite(homeScore)||!Number.isFinite(awayScore)||homeScore<0||awayScore<0)throw new RangeError("Resultado final inválido.");
  return homeScore>awayScore?"home":homeScore===awayScore?"draw":"away";
}
function resolvedRecords<T extends ForecastLedgerRecord>(records:T[]):T[] {
  return records.filter(record=>(record.result==="home"||record.result==="draw"||record.result==="away")&&isValidForecastDistribution([record.home,record.draw,record.away]));
}
export function calculateForecastMetrics(records:ForecastLedgerRecord[]):ForecastMetrics {
  const resolved=resolvedRecords(records),n=resolved.length;
  if(!n)return{observations:0,brier:null,logLoss:null};
  const brier=resolved.reduce((sum,record)=>{
    const actual=record.result;
    return sum+(record.home-(actual==="home"?1:0))**2+(record.draw-(actual==="draw"?1:0))**2+(record.away-(actual==="away"?1:0))**2;
  },0)/n;
  const logLoss=resolved.reduce((sum,record)=>sum-Math.log(Math.max(1e-6,record[record.result!])),0)/n;
  return{observations:n,brier,logLoss};
}
export function getForecastCalibrationBins(records:ForecastLedgerRecord[],binCount=5,minimumSample=20):CalibrationBin[] {
  if(!Number.isInteger(binCount)||binCount<2||binCount>20)throw new RangeError("Número de intervalos inválido.");
  if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
  const bins=Array.from({length:binCount},(_,index)=>({lower:index/binCount,upper:(index+1)/binCount,items:[] as Array<{confidence:number;correct:boolean}>}));
  for(const record of resolvedRecords(records)){
    const entries:[ForecastOutcome,number][]=[["home",record.home],["draw",record.draw],["away",record.away]];
    const [pick,confidence]=entries.sort((a,b)=>b[1]-a[1])[0];
    const index=Math.min(binCount-1,Math.floor(confidence*binCount));
    bins[index].items.push({confidence,correct:pick===record.result});
  }
  return bins.filter(bin=>bin.items.length>0).map(bin=>{
    const count=bin.items.length;
    const meanConfidence=bin.items.reduce((sum,item)=>sum+item.confidence,0)/count;
    const accuracy=bin.items.filter(item=>item.correct).length/count;
    const z=1.959963984540054,z2=z*z,denominator=1+z2/count;
    const centre=(accuracy+z2/(2*count))/denominator;
    const margin=z*Math.sqrt((accuracy*(1-accuracy)+z2/(4*count))/count)/denominator;
    const accuracyLower=Math.max(0,centre-margin),accuracyUpper=Math.min(1,centre+margin);
    const confidenceGap=meanConfidence-accuracy;
    const eligible=count>=minimumSample;
    return {
      label:(bin.lower*100).toFixed(0)+"–"+(bin.upper*100).toFixed(0)+"%",
      lower:bin.lower,upper:bin.upper,count,meanConfidence,accuracy,confidenceGap,
      accuracyLower,accuracyUpper,eligible,
      // Flag only when the average confidence exceeds the upper 95% Wilson bound.
      overconfident:eligible&&meanConfidence>accuracyUpper
    };
  });
}

export type LeagueForecastMetrics = {league:string;observations:number;brier:number|null;logLoss:number|null;accuracy:number|null;eligible:boolean};
export function getLeagueForecastMetrics(records:Array<ForecastLedgerRecord & {league:string}>,minimumSample=20):LeagueForecastMetrics[] {
  if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
  const groups=new Map<string,ForecastLedgerRecord[]>();
  for(const record of records){if(!record.league||typeof record.league!=="string")continue;const group=groups.get(record.league)??[];group.push(record);groups.set(record.league,group);}
  return [...groups.entries()].map(([league,items])=>{
    const valid=resolvedRecords(items),metrics=calculateForecastMetrics(valid);
    const accuracy=valid.length?valid.filter(record=>{const pick=([["home",record.home],["draw",record.draw],["away",record.away]] as [ForecastOutcome,number][]).sort((a,b)=>b[1]-a[1])[0][0];return pick===record.result;}).length/valid.length:null;
    return{league,observations:metrics.observations,brier:metrics.brier,logLoss:metrics.logLoss,accuracy,eligible:metrics.observations>=minimumSample};
  }).sort((a,b)=>b.observations-a.observations);
}
/**
 * Split cronológico que mantém todos os registos do mesmo kickoff no mesmo
 * lado. Evita que previsões duplicadas do mesmo evento contaminem o holdout.
 */
function splitByKickoff<T extends {kickoff:string}>(records:T[],trainFraction:number):{train:T[];test:T[]} {
  const ordered=[...records].sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
  const groups:T[][]=[];
  for(const record of ordered) {
    const last=groups[groups.length-1];
    if(last&&Date.parse(last[0].kickoff)===Date.parse(record.kickoff))last.push(record);
    else groups.push([record]);
  }
  if(groups.length<2)return{train:ordered,test:[]};
  const target=Math.max(1,Math.min(ordered.length-1,Math.floor(ordered.length*trainFraction)));
  let cumulative=0,splitGroup=1;
  for(let index=0;index<groups.length-1;index++) {
    cumulative+=groups[index].length;
    if(cumulative>=target){splitGroup=index+1;break;}
    splitGroup=index+1;
  }
  return{train:groups.slice(0,splitGroup).flat(),test:groups.slice(splitGroup).flat()};
}

export function getTemporalValidation(records:Array<ForecastLedgerRecord & {kickoff:string}>,trainFraction=0.7):{train:ForecastMetrics;test:ForecastMetrics;trainCount:number;testCount:number}{
  if(!(trainFraction>0&&trainFraction<1))throw new RangeError("Proporção temporal inválida.");
  // Only verified, valid forecasts enter the chronological split.
  const ordered=resolvedRecords(records).filter(record=>Number.isFinite(Date.parse(record.kickoff)));
  const {train,test}=splitByKickoff(ordered,trainFraction);
  return{train:calculateForecastMetrics(train),test:calculateForecastMetrics(test),trainCount:train.length,testCount:test.length};
}

export type BinaryMarketRecord = {probability:number;outcome?:boolean;odds?:number};
export type MarketForecastRecord = {markets?:Record<string,BinaryMarketRecord>};
export type MarketCalibrationMetric = {market:string;observations:number;brier:number|null;logLoss:number|null;accuracy:number|null;eligible:boolean};
export function resolveBinaryMarketOutcome(name:string,home:number,away:number):boolean|null {
  if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0)return null;
  const total=home+away;
  switch(name){
    case "1":return home>away;
    case "X":return home===away;
    case "2":return away>home;
    case "1X":return home>=away;
    case "12":return home!==away;
    case "X2":return away>=home;
    case "Over 0,5":return total>=1; case "Under 0,5":return total<1;
    case "Over 1,5":return total>=2; case "Under 1,5":return total<2;
    case "Over 2,5":return total>=3; case "Under 2,5":return total<3;
    case "Over 3,5":return total>=4; case "Under 3,5":return total<4;
    case "Over 4,5":return total>=5; case "Under 4,5":return total<5;
    case "Over 5,5":return total>=6; case "Under 5,5":return total<6;
    case "BTTS — Sim":return home>0&&away>0; case "BTTS — Não":return home===0||away===0;
    case "Casa over 0,5":return home>=1; case "Casa over 1,5":return home>=2; case "Casa over 2,5":return home>=3;
    case "Fora over 0,5":return away>=1; case "Fora over 1,5":return away>=2; case "Fora over 2,5":return away>=3;
    case "Casa under 1,5":return home<2; case "Fora under 1,5":return away<2;
    case "Casa sem sofrer":return away===0; case "Fora sem sofrer":return home===0;
    case "Casa vence sem sofrer":return home>away&&away===0;
    case "Fora vence sem sofrer":return away>home&&home===0;
    case "Casa +1 (incl. empate)":return home+1>=away;
    case "Casa -1":return home-away>=2;
    case "Fora +1 (incl. empate)":return away+1>=home;
    case "Fora -1":return away-home>=2;
    case "AH Casa -0,5":return home>away;
    case "AH Fora +0,5":return away>=home;
    case "AH Casa +0,5":return home>=away;
    case "AH Fora -0,5":return away>home;
    case "AH Casa -1,5":return home-away>=2;
    case "AH Fora +1,5":return home-away<2;
    case "AH Casa +1,5":return away-home<2;
    case "AH Fora -1,5":return away-home>=2;
    case "AH Casa -2,5":return home-away>=3;
    case "AH Fora +2,5":return home-away<3;
    case "Casa & BTTS":return home>away&&home>0&&away>0;
    case "Fora & BTTS":return away>home&&home>0&&away>0;
    case "Empate & BTTS":return home===away&&home>0&&away>0;
    case "Casa & Over 2,5":return home>away&&total>=3;
    case "Fora & Over 2,5":return away>home&&total>=3;
    case "Casa & Under 2,5":return home>away&&total<=2;
    case "Fora & Under 2,5":return away>home&&total<=2;
    case "Ímpar":return total%2===1;
    case "Par":return total%2===0;
    case "0–1 golos":return total<=1;
    case "2–3 golos":return total>=2&&total<=3;
    case "4+ golos":return total>=4;
    case "1–3 golos":return total>=1&&total<=3; case "1–4 golos":return total>=1&&total<=4;
    case "2–4 golos":return total>=2&&total<=4; case "2–5 golos":return total>=2&&total<=5;
    case "1X & Over 1,5":return home>=away&&total>=2; case "X2 & Over 1,5":return away>=home&&total>=2;
    case "1X & Under 3,5":return home>=away&&total<=3; case "X2 & Under 3,5":return away>=home&&total<=3;
    case "1X & Under 4,5":return home>=away&&total<=4; case "X2 & Under 4,5":return away>=home&&total<=4;
    case "Casa & Over 1,5":return home>away&&total>=2; case "Fora & Over 1,5":return away>home&&total>=2;
    case "Casa & Under 4,5":return home>away&&total<=4; case "Fora & Under 4,5":return away>home&&total<=4;
    case "1X & Under 5,5":return home>=away&&total<=5; case "X2 & Under 5,5":return away>=home&&total<=5;
    case "Casa & Under 5,5":return home>away&&total<=5; case "Fora & Under 5,5":return away>home&&total<=5;
    case "BTTS & Over 2,5":return home>0&&away>0&&total>=3;
    case "1X & BTTS":return home>=away&&home>0&&away>0; case "X2 & BTTS":return away>=home&&home>0&&away>0;
    case "Casa ou Over 2,5":return home>away||total>=3; case "Fora ou Over 2,5":return away>home||total>=3;
    case "Casa ou BTTS":return home>away||(home>0&&away>0); case "Fora ou BTTS":return away>home||(home>0&&away>0);
    default:return secondHalf(name,home,away);
  }
}
/** "2P 1 @1-0": vence a 2.ª parte, com o resultado ao intervalo guardado no nome da aposta. */
const SECOND=/^2P (1|2|1X|X2) @(\d+)-(\d+)$/;
/** O marcador desceu abaixo do que se guardou ao intervalo (golo anulado): a aposta já não se consegue decidir. */
export function staleHalf(name:string,home:number,away:number):boolean {
  const m=SECOND.exec(name);
  return m!==null&&(home<Number(m[2])||away<Number(m[3]));
}
function secondHalf(name:string,home:number,away:number):boolean|null {
  const m=SECOND.exec(name);
  if(!m)return null;
  const h=home-Number(m[2]),a=away-Number(m[3]);
  if(h<0||a<0)return null;
  return m[1]==="1"?h>a:m[1]==="2"?a>h:m[1]==="1X"?h>=a:a>=h;
}
export function resolveMarketOutcomes(markets:Record<string,BinaryMarketRecord>,home:number,away:number):Record<string,BinaryMarketRecord>{
  const resolved:Record<string,BinaryMarketRecord>={};
  for(const [name,market] of Object.entries(markets)){
    const outcome=resolveBinaryMarketOutcome(name,home,away);
    if(outcome!==null&&Number.isFinite(market.probability)&&market.probability>=0&&market.probability<=1){
      resolved[name]={probability:market.probability,outcome,...(Number.isFinite(market.odds)&&market.odds!>1?{odds:market.odds}:{})};
    }
  }
  return resolved;
}
export function getMarketCalibrationMetrics(records:MarketForecastRecord[],minimumSample=30):MarketCalibrationMetric[]{
  if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
  const groups=new Map<string,BinaryMarketRecord[]>();
  for(const record of records)for(const [name,market] of Object.entries(record.markets??{})){
    if(typeof market.outcome!=="boolean"||!Number.isFinite(market.probability)||market.probability<0||market.probability>1)continue;
    const items=groups.get(name)??[];items.push(market);groups.set(name,items);
  }
  return [...groups.entries()].map(([market,items])=>{
    const n=items.length;
    const brier=items.reduce((sum,item)=>sum+(item.probability-(item.outcome?1:0))**2,0)/n;
    const logLoss=items.reduce((sum,item)=>sum-Math.log(Math.max(1e-6,Math.min(1-1e-6,item.outcome?item.probability:1-item.probability))),0)/n;
    const accuracy=items.filter(item=>(item.probability>=0.5)===item.outcome).length/n;
    return{market,observations:n,brier,logLoss,accuracy,eligible:n>=minimumSample};
  }).sort((a,b)=>b.observations-a.observations||a.market.localeCompare(b.market));
}


export type MarketCalibrationBin = {
  market:string; label:string; lower:number; upper:number; count:number;
  meanConfidence:number; observedRate:number; brier:number;
};
/**
 * Reliability bins per market. Only settled outcomes with valid probabilities
 * are included; bins are descriptive and never modify model probabilities.
 */
export function getMarketCalibrationBins(records:MarketForecastRecord[],binCount=5):MarketCalibrationBin[] {
  if(!Number.isInteger(binCount)||binCount<2||binCount>20)throw new RangeError("Número de intervalos inválido.");
  const groups=new Map<string,BinaryMarketRecord[]>();
  for(const record of records)for(const [name,market] of Object.entries(record.markets??{})){
    if(typeof market.outcome!=="boolean"||!Number.isFinite(market.probability)||market.probability<0||market.probability>1)continue;
    const items=groups.get(name)??[];items.push(market);groups.set(name,items);
  }
  const result:MarketCalibrationBin[]=[];
  for(const [market,items] of groups){
    const bins=Array.from({length:binCount},(_,index)=>({
      lower:index/binCount,upper:(index+1)/binCount,items:[] as BinaryMarketRecord[]
    }));
    for(const item of items){
      const index=Math.min(binCount-1,Math.floor(item.probability*binCount));
      bins[index].items.push(item);
    }
    for(const bin of bins){
      if(!bin.items.length)continue;
      const count=bin.items.length;
      const meanConfidence=bin.items.reduce((sum,item)=>sum+item.probability,0)/count;
      const observedRate=bin.items.filter(item=>item.outcome===true).length/count;
      const brier=bin.items.reduce((sum,item)=>sum+(item.probability-(item.outcome?1:0))**2,0)/count;
      result.push({
        market,label:(bin.lower*100).toFixed(0)+"–"+(bin.upper*100).toFixed(0)+"%",
        lower:bin.lower,upper:bin.upper,count,meanConfidence,observedRate,brier
      });
    }
  }
  return result.sort((a,b)=>a.market.localeCompare(b.market)||a.lower-b.lower);
}


export type LeagueMarketCalibrationMetric = MarketCalibrationMetric & {
  league:string;
};
/**
 * Calculates reliability separately for each league and market. This prevents
 * strong results in one competition from masking weak calibration in another.
 * Only settled, valid probabilities are included; no probabilities are trained here.
 */
export function getLeagueMarketCalibrationMetrics(
  records:Array<MarketForecastRecord & {league:string}>,
  minimumSample=30
):LeagueMarketCalibrationMetric[] {
  if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
  const groups=new Map<string,BinaryMarketRecord[]>();
  for(const record of records) {
    if(typeof record.league!=="string"||!record.league.trim())continue;
    for(const [market,item] of Object.entries(record.markets??{})) {
      if(typeof item.outcome!=="boolean"||!Number.isFinite(item.probability)||item.probability<0||item.probability>1)continue;
      const key=record.league.trim()+"::"+market;
      const values=groups.get(key)??[];
      values.push(item);
      groups.set(key,values);
    }
  }
  return [...groups.entries()].map(([key,items])=>{
    const separator=key.indexOf("::");
    const league=key.slice(0,separator),market=key.slice(separator+2),n=items.length;
    const brier=items.reduce((sum,item)=>sum+(item.probability-(item.outcome?1:0))**2,0)/n;
    const logLoss=items.reduce((sum,item)=>sum-Math.log(Math.max(1e-6,Math.min(1-1e-6,item.outcome?item.probability:1-item.probability))),0)/n;
    const accuracy=items.filter(item=>(item.probability>=0.5)===item.outcome).length/n;
    return {league,market,observations:n,brier,logLoss,accuracy,eligible:n>=minimumSample};
  }).sort((a,b)=>a.league.localeCompare(b.league)||b.observations-a.observations||a.market.localeCompare(b.market));
}


export type ModelVersionValidation = {
  modelVersion:string;
  totalResolved:number;
  trainCount:number;
  testCount:number;
  trainBrier:number|null;
  testBrier:number|null;
  testLogLoss:number|null;
  testAccuracy:number|null;
  eligible:boolean;
};
/**
 * Compares recorded model versions using a chronological holdout within each
 * version. The later 30% is never used in the earlier training-period metrics.
 * This is an evaluation report only; it does not fit or modify any model.
 */
export function getModelVersionValidation(
  records:Array<ForecastLedgerRecord & {kickoff:string;modelVersion?:string}>,
  options:{trainFraction?:number;minimumTestSample?:number}={}
):ModelVersionValidation[] {
  const trainFraction=options.trainFraction??0.7;
  const minimumTestSample=options.minimumTestSample??20;
  if(!(trainFraction>0&&trainFraction<1))throw new RangeError("Proporção temporal inválida.");
  if(!Number.isInteger(minimumTestSample)||minimumTestSample<1)throw new RangeError("Amostra mínima inválida.");
  const groups=new Map<string,Array<ForecastLedgerRecord & {kickoff:string;modelVersion?:string}>>();
  for(const record of records) {
    if(typeof record.modelVersion!=="string"||!record.modelVersion.trim()||!Number.isFinite(Date.parse(record.kickoff)))continue;
    const group=groups.get(record.modelVersion)??[];
    group.push(record);
    groups.set(record.modelVersion,group);
  }
  return [...groups.entries()].map(([modelVersion,items])=>{
    const ordered=resolvedRecords(items);
    const {train,test}=splitByKickoff(ordered,trainFraction);
    const trainMetrics=calculateForecastMetrics(train),testMetrics=calculateForecastMetrics(test);
    const testAccuracy=test.length?test.filter(record=>{
      const prediction=([[ "home",record.home ],[ "draw",record.draw ],[ "away",record.away ]] as [ForecastOutcome,number][]).sort((a,b)=>b[1]-a[1])[0][0];
      return prediction===record.result;
    }).length/test.length:null;
    return {
      modelVersion,totalResolved:ordered.length,trainCount:train.length,testCount:test.length,
      trainBrier:trainMetrics.brier,testBrier:testMetrics.brier,
      testLogLoss:testMetrics.logLoss,testAccuracy,
      eligible:test.length>=minimumTestSample
    };
  }).sort((a,b)=>{
    if(a.eligible!==b.eligible)return a.eligible?-1:1;
    if(a.testBrier===null)return 1;
    if(b.testBrier===null)return -1;
    return a.testBrier-b.testBrier;
  });
}


export type MarketDegradationAlert = {
  league:string;
  market:string;
  previousObservations:number;
  recentObservations:number;
  previousBrier:number;
  recentBrier:number;
  brierDelta:number;
  previousLogLoss:number;
  recentLogLoss:number;
  logLossDelta:number;
  degraded:boolean;
};
/**
 * Compares two consecutive chronological windows for each league/market.
 * A market is flagged only when both windows meet the sample minimum and
 * Brier and Log Loss both deteriorate beyond their configured thresholds.
 */
export function getMarketDegradationAlerts(
  records:Array<MarketForecastRecord & {league:string;kickoff:string}>,
  options:{windowSize?:number;minimumSample?:number;brierIncrease?:number;logLossIncrease?:number}={}
):MarketDegradationAlert[] {
  const windowSize=options.windowSize??30;
  const minimumSample=options.minimumSample??20;
  const brierIncrease=options.brierIncrease??0.04;
  const logLossIncrease=options.logLossIncrease??0.08;
  if(!Number.isInteger(windowSize)||windowSize<1)throw new RangeError("Dimensão da janela inválida.");
  if(!Number.isInteger(minimumSample)||minimumSample<1||minimumSample>windowSize)throw new RangeError("Amostra mínima inválida.");
  if(!Number.isFinite(brierIncrease)||brierIncrease<0||!Number.isFinite(logLossIncrease)||logLossIncrease<0)throw new RangeError("Limites de degradação inválidos.");
  const groups=new Map<string,Array<{kickoff:string;market:BinaryMarketRecord}>>();
  for(const record of records) {
    if(typeof record.league!=="string"||!record.league.trim()||!Number.isFinite(Date.parse(record.kickoff)))continue;
    for(const [market,item] of Object.entries(record.markets??{})) {
      if(typeof item.outcome!=="boolean"||!Number.isFinite(item.probability)||item.probability<0||item.probability>1)continue;
      const key=JSON.stringify([record.league.trim(),market]);
      const group=groups.get(key)??[];
      group.push({kickoff:record.kickoff,market:item});
      groups.set(key,group);
    }
  }
  const alerts:MarketDegradationAlert[]=[];
  for(const [key,items] of groups) {
    const [league,market]=JSON.parse(key) as [string,string];
    const ordered=items.sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
    const previous=ordered.slice(-windowSize*2,-windowSize).map(x=>x.market);
    const recent=ordered.slice(-windowSize).map(x=>x.market);
    if(previous.length<minimumSample||recent.length<minimumSample)continue;
    const score=(values:BinaryMarketRecord[])=>{
      const n=values.length;
      return {
        brier:values.reduce((sum,item)=>sum+(item.probability-(item.outcome?1:0))**2,0)/n,
        logLoss:values.reduce((sum,item)=>sum-Math.log(Math.max(1e-6,Math.min(1-1e-6,item.outcome?item.probability:1-item.probability))),0)/n
      };
    };
    const old=score(previous),now=score(recent);
    const brierDelta=now.brier-old.brier,logLossDelta=now.logLoss-old.logLoss;
    alerts.push({
      league,market,previousObservations:previous.length,recentObservations:recent.length,
      previousBrier:old.brier,recentBrier:now.brier,brierDelta,
      previousLogLoss:old.logLoss,recentLogLoss:now.logLoss,logLossDelta,
      degraded:brierDelta>=brierIncrease&&logLossDelta>=logLossIncrease
    });
  }
  return alerts.sort((a,b)=>Number(b.degraded)-Number(a.degraded)||b.brierDelta-a.brierDelta);
}

export type MarketRecoveryStatus = {
  league:string; market:string;
  baselineObservations:number; degradedObservations:number; recoveryObservations:number;
  baselineBrier:number; degradedBrier:number; recoveryBrier:number;
  baselineLogLoss:number; degradedLogLoss:number; recoveryLogLoss:number;
  status:"recovering"|"recovered";
};
/**
 * Recovery requires three chronological windows. The middle window must show
 * deterioration against baseline; the latest must improve both scores and
 * return close to baseline. Otherwise the market remains in recovery.
 */
export function getMarketRecoveryStatuses(
  records:Array<MarketForecastRecord & {league:string;kickoff:string}>,
  options:{windowSize?:number;minimumSample?:number;brierIncrease?:number;logLossIncrease?:number;recoveryToleranceBrier?:number;recoveryToleranceLogLoss?:number}={}
):MarketRecoveryStatus[] {
  const windowSize=options.windowSize??30,minimumSample=options.minimumSample??20;
  const brierIncrease=options.brierIncrease??0.04,logLossIncrease=options.logLossIncrease??0.08;
  const toleranceBrier=options.recoveryToleranceBrier??0.02,toleranceLogLoss=options.recoveryToleranceLogLoss??0.04;
  if(!Number.isInteger(windowSize)||windowSize<1)throw new RangeError("Dimensão da janela inválida.");
  if(!Number.isInteger(minimumSample)||minimumSample<1||minimumSample>windowSize)throw new RangeError("Amostra mínima inválida.");
  if([brierIncrease,logLossIncrease,toleranceBrier,toleranceLogLoss].some(value=>!Number.isFinite(value)||value<0))throw new RangeError("Limites de recuperação inválidos.");
  const groups=new Map<string,Array<{kickoff:string;item:BinaryMarketRecord}>>();
  for(const record of records){
    if(typeof record.league!=="string"||!record.league.trim()||!Number.isFinite(Date.parse(record.kickoff)))continue;
    for(const [market,item] of Object.entries(record.markets??{})){
      if(typeof item.outcome!=="boolean"||!Number.isFinite(item.probability)||item.probability<0||item.probability>1)continue;
      const key=JSON.stringify([record.league.trim(),market]),group=groups.get(key)??[];
      group.push({kickoff:record.kickoff,item});groups.set(key,group);
    }
  }
  const score=(items:BinaryMarketRecord[])=>({
    brier:items.reduce((sum,x)=>sum+(x.probability-(x.outcome?1:0))**2,0)/items.length,
    logLoss:items.reduce((sum,x)=>sum-Math.log(Math.max(1e-6,Math.min(1-1e-6,x.outcome?x.probability:1-x.probability))),0)/items.length
  });
  const output:MarketRecoveryStatus[]=[];
  for(const [key,items] of groups){
    const ordered=items.sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
    const windows=[ordered.slice(-windowSize*3,-windowSize*2),ordered.slice(-windowSize*2,-windowSize),ordered.slice(-windowSize)];
    if(windows.some(window=>window.length<minimumSample))continue;
    const [baseline,middle,recent]=windows.map(window=>score(window.map(x=>x.item)));
    const deterioration=middle.brier-baseline.brier>=brierIncrease&&middle.logLoss-baseline.logLoss>=logLossIncrease;
    if(!deterioration)continue;
    const improving=recent.brier<middle.brier&&recent.logLoss<middle.logLoss;
    const nearBaseline=recent.brier<=baseline.brier+toleranceBrier&&recent.logLoss<=baseline.logLoss+toleranceLogLoss;
    const [league,market]=JSON.parse(key) as [string,string];
    output.push({league,market,baselineObservations:windows[0].length,degradedObservations:windows[1].length,recoveryObservations:windows[2].length,baselineBrier:baseline.brier,degradedBrier:middle.brier,recoveryBrier:recent.brier,baselineLogLoss:baseline.logLoss,degradedLogLoss:middle.logLoss,recoveryLogLoss:recent.logLoss,status:improving&&nearBaseline?"recovered":"recovering"});
  }
  return output.sort((a,b)=>a.status.localeCompare(b.status)||a.league.localeCompare(b.league)||a.market.localeCompare(b.market));
}


export type OutcomeCalibrationMetric = {
  outcome:ForecastOutcome;
  observations:number;
  meanProbability:number|null;
  observedRate:number|null;
  brier:number|null;
  logLoss:number|null;
  wilsonLower:number|null;
  wilsonUpper:number|null;
  eligible:boolean;
};
/**
 * Evaluates each 1X2 outcome as a separate binary event. Wilson intervals
 * describe uncertainty in the observed frequency; they are not model
 * probability adjustments. Pending and invalid forecasts are excluded.
 */
export function getOutcomeCalibrationMetrics(
  records:ForecastLedgerRecord[],
  minimumSample=30
):OutcomeCalibrationMetric[] {
  if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
  const outcomes:ForecastOutcome[]=["home","draw","away"];
  const resolved=resolvedRecords(records);
  return outcomes.map(outcome=>{
    const n=resolved.length;
    if(!n)return {outcome,observations:0,meanProbability:null,observedRate:null,brier:null,logLoss:null,wilsonLower:null,wilsonUpper:null,eligible:false};
    const positives=resolved.filter(record=>record.result===outcome).length;
    const observedRate=positives/n;
    const meanProbability=resolved.reduce((sum,record)=>sum+record[outcome],0)/n;
    const brier=resolved.reduce((sum,record)=>sum+(record[outcome]-(record.result===outcome?1:0))**2,0)/n;
    const logLoss=resolved.reduce((sum,record)=>{
      const probability=record[outcome];
      return sum-Math.log(Math.max(1e-6,Math.min(1-1e-6,record.result===outcome?probability:1-probability)));
    },0)/n;
    const z=1.959963984540054,z2=z*z,denominator=1+z2/n;
    const centre=(observedRate+z2/(2*n))/denominator;
    const margin=z*Math.sqrt((observedRate*(1-observedRate)+z2/(4*n))/n)/denominator;
    return {outcome,observations:n,meanProbability,observedRate,brier,logLoss,wilsonLower:Math.max(0,centre-margin),wilsonUpper:Math.min(1,centre+margin),eligible:n>=minimumSample};
  });
}

export type CalibrationSnapshot = {
  observations: number;
  brier: number | null;
  logLoss: number | null;
  degradedMarkets: string[];
};

export function buildCalibrationSnapshot(
  records: Array<ForecastLedgerRecord & MarketForecastRecord & { league: string; kickoff: string }>
): CalibrationSnapshot {
  const metrics = calculateForecastMetrics(records);
  const alerts = getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 });
  return {
    observations: metrics.observations,
    brier: metrics.brier,
    logLoss: metrics.logLoss,
    degradedMarkets: [
      ...new Set(
        alerts
          .filter((a) => a.degraded)
          .map((a) => `${a.league} (${a.market})`)
      ),
    ],
  };
}

export type CalibrationDecompositionBin = {
  label: string;
  lower: number;
  upper: number;
  count: number;
  meanConfidence: number;
  accuracy: number;
  gap: number;
};

export type CalibrationDecomposition = {
  observations: number;
  brierScore: number | null;
  reliability: number | null;
  resolution: number | null;
  uncertainty: number | null;
  ece: number | null;
  mce: number | null;
  overconfidenceBias: number | null;
  bins: CalibrationDecompositionBin[];
};

export function computeCalibrationDecomposition(
  records: ForecastLedgerRecord[],
  binCount = 10
): CalibrationDecomposition {
  if (!Number.isInteger(binCount) || binCount < 2 || binCount > 20) {
    throw new RangeError("Número de intervalos inválido.");
  }
  const resolved = resolvedRecords(records);
  const n = resolved.length;
  if (n === 0) {
    return {
      observations: 0,
      brierScore: null,
      reliability: null,
      resolution: null,
      uncertainty: null,
      ece: null,
      mce: null,
      overconfidenceBias: null,
      bins: [],
    };
  }

  const outcomes: ForecastOutcome[] = ["home", "draw", "away"];
  let brierTotal = 0;
  let reliability = 0;
  let resolution = 0;
  let uncertainty = 0;

  for (const outcome of outcomes) {
    const baseRate = resolved.filter((r) => r.result === outcome).length / n;
    uncertainty += baseRate * (1 - baseRate);

    const kBins = Array.from({ length: binCount }, () => [] as Array<{ p: number; y: number }>);
    for (const r of resolved) {
      const p = r[outcome];
      const y = r.result === outcome ? 1 : 0;
      brierTotal += (p - y) ** 2;
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor(p * binCount)));
      kBins[idx].push({ p, y });
    }
    for (const bin of kBins) {
      if (bin.length === 0) continue;
      const nb = bin.length;
      const meanP = bin.reduce((s, item) => s + item.p, 0) / nb;
      const meanY = bin.reduce((s, item) => s + item.y, 0) / nb;
      reliability += (nb / n) * (meanP - meanY) ** 2;
      resolution += (nb / n) * (meanY - baseRate) ** 2;
    }
  }

  const topBins = Array.from({ length: binCount }, (_, idx) => ({
    lower: idx / binCount,
    upper: (idx + 1) / binCount,
    items: [] as Array<{ conf: number; correct: number }>,
  }));
  let topConfSum = 0;
  let topCorrectSum = 0;
  for (const r of resolved) {
    const ranked = (
      [
        ["home", r.home],
        ["draw", r.draw],
        ["away", r.away],
      ] as [ForecastOutcome, number][]
    ).sort((a, b) => b[1] - a[1]);
    const [pick, conf] = ranked[0];
    const correct = pick === r.result ? 1 : 0;
    topConfSum += conf;
    topCorrectSum += correct;
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(conf * binCount)));
    topBins[idx].items.push({ conf, correct });
  }

  let ece = 0;
  let mce = 0;
  const bins: CalibrationDecompositionBin[] = [];
  for (const bin of topBins) {
    if (bin.items.length === 0) continue;
    const count = bin.items.length;
    const meanConfidence = bin.items.reduce((s, x) => s + x.conf, 0) / count;
    const accuracy = bin.items.reduce((s, x) => s + x.correct, 0) / count;
    const gap = meanConfidence - accuracy;
    const absGap = Math.abs(gap);
    ece += (count / n) * absGap;
    if (absGap > mce) mce = absGap;
    bins.push({
      label: `${Math.round(bin.lower * 100)}–${Math.round(bin.upper * 100)}%`,
      lower: bin.lower,
      upper: bin.upper,
      count,
      meanConfidence,
      accuracy,
      gap,
    });
  }

  return {
    observations: n,
    brierScore: brierTotal / n,
    reliability,
    resolution,
    uncertainty,
    ece,
    mce,
    overconfidenceBias: (topConfSum - topCorrectSum) / n,
    bins,
  };
}

export type WalkForwardRecord = ForecastLedgerRecord & {
  kickoff: string;
  marketHome?: number;
  marketDraw?: number;
  marketAway?: number;
};

export type WalkForwardFold = {
  fold: number;
  trainCount: number;
  testCount: number;
  trainEndKickoff: string;
  testStartKickoff: string;
  testEndKickoff: string;
  modelBrier: number | null;
  modelLogLoss: number | null;
  marketBrier: number | null;
  marketLogLoss: number | null;
  brierSkillScoreVsMarket: number | null;
};

export type WalkForwardValidationReport = {
  totalObservations: number;
  outOfSampleObservations: number;
  folds: WalkForwardFold[];
  aggregateModelBrier: number | null;
  aggregateModelLogLoss: number | null;
  aggregateMarketBrier: number | null;
  aggregateMarketLogLoss: number | null;
  aggregateBssVsMarket: number | null;
  driftDetected: boolean;
  verdict: "amostra_insuficiente" | "superior_mercado" | "estavel" | "degradacao_temporal";
  summary: string;
};

/**
 * Expanding-window chronological walk-forward validation grouped by kickoff timestamp
 * so future fixtures or duplicate timestamps never leak into prior evaluation folds.
 */
export function computeWalkForwardValidation(
  records: WalkForwardRecord[],
  options: { folds?: number; minInitialTrain?: number; minFoldTest?: number } = {}
): WalkForwardValidationReport {
  const targetFolds = options.folds ?? 4;
  const minInitialTrain = options.minInitialTrain ?? 20;
  const minFoldTest = options.minFoldTest ?? 8;

  if (!Number.isInteger(targetFolds) || targetFolds < 2 || targetFolds > 12) {
    throw new RangeError("Número de folds walk-forward inválido (2–12).");
  }
  if (!Number.isInteger(minInitialTrain) || minInitialTrain < 5) {
    throw new RangeError("Treino inicial mínimo inválido.");
  }
  if (!Number.isInteger(minFoldTest) || minFoldTest < 2) {
    throw new RangeError("Amostra de teste por fold inválida.");
  }

  const ordered = resolvedRecords(records)
    .filter((r) => Number.isFinite(Date.parse(r.kickoff)))
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

  if (ordered.length < minInitialTrain + minFoldTest) {
    return {
      totalObservations: ordered.length,
      outOfSampleObservations: 0,
      folds: [],
      aggregateModelBrier: null,
      aggregateModelLogLoss: null,
      aggregateMarketBrier: null,
      aggregateMarketLogLoss: null,
      aggregateBssVsMarket: null,
      driftDetected: false,
      verdict: "amostra_insuficiente",
      summary: `Amostra insuficiente (${ordered.length} jogos validados; mínimo ${minInitialTrain + minFoldTest} para walk-forward).`,
    };
  }

  // Group identical kickoffs so simultaneous matches never split across train/test boundary
  const groups: WalkForwardRecord[][] = [];
  for (const rec of ordered) {
    const last = groups[groups.length - 1];
    if (last && Date.parse(last[0].kickoff) === Date.parse(rec.kickoff)) {
      last.push(rec);
    } else {
      groups.push([rec]);
    }
  }

  let cumulative = 0;
  let trainEndGroup = 0;
  for (let i = 0; i < groups.length; i++) {
    cumulative += groups[i].length;
    trainEndGroup = i + 1;
    if (cumulative >= minInitialTrain) break;
  }

  const remainingGroups = groups.slice(trainEndGroup);
  const remainingCount = remainingGroups.reduce((s, g) => s + g.length, 0);
  const effectiveFolds = Math.min(
    targetFolds,
    remainingGroups.length,
    Math.floor(remainingCount / minFoldTest)
  );

  if (effectiveFolds < 1) {
    return {
      totalObservations: ordered.length,
      outOfSampleObservations: 0,
      folds: [],
      aggregateModelBrier: null,
      aggregateModelLogLoss: null,
      aggregateMarketBrier: null,
      aggregateMarketLogLoss: null,
      aggregateBssVsMarket: null,
      driftDetected: false,
      verdict: "amostra_insuficiente",
      summary: `Blocos cronológicos insuficientes (${ordered.length} jogos) para criar folds sem leakage.`,
    };
  }

  const folds: WalkForwardFold[] = [];
  const allOutOfSample: WalkForwardRecord[] = [];
  const testBuckets: WalkForwardRecord[][] = Array.from({ length: effectiveFolds }, () => []);
  const targetPerFold = remainingCount / effectiveFolds;
  let bucketIdx = 0;
  let bucketFilled = 0;

  for (const grp of remainingGroups) {
    if (bucketIdx < effectiveFolds - 1 && bucketFilled >= targetPerFold && testBuckets[bucketIdx].length >= minFoldTest) {
      bucketIdx++;
      bucketFilled = 0;
    }
    testBuckets[bucketIdx].push(...grp);
    bucketFilled += grp.length;
  }

  let runningTrain = groups.slice(0, trainEndGroup).flat();
  for (let f = 0; f < testBuckets.length; f++) {
    const testSet = testBuckets[f];
    if (!testSet.length) continue;

    const modelMetrics = calculateForecastMetrics(testSet);
    const marketRecords: ForecastLedgerRecord[] = [];
    for (const r of testSet) {
      if (
        typeof r.marketHome === "number" &&
        typeof r.marketDraw === "number" &&
        typeof r.marketAway === "number" &&
        isValidForecastDistribution([r.marketHome, r.marketDraw, r.marketAway])
      ) {
        marketRecords.push({
          home: r.marketHome,
          draw: r.marketDraw,
          away: r.marketAway,
          result: r.result,
        });
      }
    }
    const marketMetrics = marketRecords.length === testSet.length ? calculateForecastMetrics(marketRecords) : null;
    const bss =
      modelMetrics.brier !== null && marketMetrics?.brier && marketMetrics.brier > 0
        ? 1 - modelMetrics.brier / marketMetrics.brier
        : null;

    folds.push({
      fold: f + 1,
      trainCount: runningTrain.length,
      testCount: testSet.length,
      trainEndKickoff: runningTrain[runningTrain.length - 1].kickoff,
      testStartKickoff: testSet[0].kickoff,
      testEndKickoff: testSet[testSet.length - 1].kickoff,
      modelBrier: modelMetrics.brier,
      modelLogLoss: modelMetrics.logLoss,
      marketBrier: marketMetrics?.brier ?? null,
      marketLogLoss: marketMetrics?.logLoss ?? null,
      brierSkillScoreVsMarket: bss !== null ? Number(bss.toFixed(4)) : null,
    });

    allOutOfSample.push(...testSet);
    runningTrain = [...runningTrain, ...testSet];
  }

  const aggModel = calculateForecastMetrics(allOutOfSample);
  const allMarketRecords: ForecastLedgerRecord[] = [];
  for (const r of allOutOfSample) {
    if (
      typeof r.marketHome === "number" &&
      typeof r.marketDraw === "number" &&
      typeof r.marketAway === "number" &&
      isValidForecastDistribution([r.marketHome, r.marketDraw, r.marketAway])
    ) {
      allMarketRecords.push({
        home: r.marketHome,
        draw: r.marketDraw,
        away: r.marketAway,
        result: r.result,
      });
    }
  }
  const aggMarket = allMarketRecords.length === allOutOfSample.length ? calculateForecastMetrics(allMarketRecords) : null;
  const aggBss =
    aggModel.brier !== null && aggMarket?.brier && aggMarket.brier > 0
      ? Number((1 - aggModel.brier / aggMarket.brier).toFixed(4))
      : null;

  const firstBrier = folds[0]?.modelBrier ?? null;
  const lastBrier = folds[folds.length - 1]?.modelBrier ?? null;
  const driftDetected =
    folds.length >= 2 && firstBrier !== null && lastBrier !== null && lastBrier - firstBrier >= 0.04;

  let verdict: WalkForwardValidationReport["verdict"] = "estavel";
  let summary = `Walk-forward em ${folds.length} janelas (${allOutOfSample.length} jogos fora da amostra): Brier ${aggModel.brier?.toFixed(3) ?? "—"} · Log Loss ${aggModel.logLoss?.toFixed(3) ?? "—"}.`;
  if (driftDetected) {
    verdict = "degradacao_temporal";
    summary = `Deriva temporal detetada entre primeira (${firstBrier?.toFixed(3)}) e última janela (${lastBrier?.toFixed(3)}) — rever calibração e reduzir exposição.`;
  } else if (aggBss !== null && aggBss > 0.005) {
    verdict = "superior_mercado";
    summary = `Modelo supera baseline de mercado fora da amostra (BSS +${(aggBss * 100).toFixed(1)}% · Brier ${aggModel.brier?.toFixed(3)} vs ${aggMarket?.brier?.toFixed(3)}).`;
  } else if (aggBss !== null && aggBss < -0.02) {
    verdict = "degradacao_temporal";
    summary = `Modelo abaixo do mercado justo fora da amostra (BSS ${(aggBss * 100).toFixed(1)}% · Brier ${aggModel.brier?.toFixed(3)} vs ${aggMarket?.brier?.toFixed(3)}).`;
  }

  return {
    totalObservations: ordered.length,
    outOfSampleObservations: allOutOfSample.length,
    folds,
    aggregateModelBrier: aggModel.brier,
    aggregateModelLogLoss: aggModel.logLoss,
    aggregateMarketBrier: aggMarket?.brier ?? null,
    aggregateMarketLogLoss: aggMarket?.logLoss ?? null,
    aggregateBssVsMarket: aggBss,
    driftDetected,
    verdict,
    summary,
  };
}
