export type ForecastOutcome = "home" | "draw" | "away";
export type ForecastLedgerRecord = {
  home:number; draw:number; away:number; result?:ForecastOutcome;
};
export type CalibrationBin = {
  label:string; lower:number; upper:number; count:number;
  meanConfidence:number; accuracy:number;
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
function resolvedRecords(records:ForecastLedgerRecord[]):ForecastLedgerRecord[] {
  return records.filter(record=>record.result!==undefined&&isValidForecastDistribution([record.home,record.draw,record.away]));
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
export function getForecastCalibrationBins(records:ForecastLedgerRecord[],binCount=5):CalibrationBin[] {
  if(!Number.isInteger(binCount)||binCount<2||binCount>20)throw new RangeError("Número de intervalos inválido.");
  const bins=Array.from({length:binCount},(_,index)=>({lower:index/binCount,upper:(index+1)/binCount,items:[] as Array<{confidence:number;correct:boolean}>}));
  for(const record of resolvedRecords(records)){
    const entries:[ForecastOutcome,number][]=[["home",record.home],["draw",record.draw],["away",record.away]];
    const [pick,confidence]=entries.sort((a,b)=>b[1]-a[1])[0];
    const index=Math.min(binCount-1,Math.floor(confidence*binCount));
    bins[index].items.push({confidence,correct:pick===record.result});
  }
  return bins.filter(bin=>bin.items.length>0).map(bin=>({
    label:(bin.lower*100).toFixed(0)+"–"+(bin.upper*100).toFixed(0)+"%",
    lower:bin.lower,upper:bin.upper,count:bin.items.length,
    meanConfidence:bin.items.reduce((sum,item)=>sum+item.confidence,0)/bin.items.length,
    accuracy:bin.items.filter(item=>item.correct).length/bin.items.length
  }));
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
export function getTemporalValidation(records:Array<ForecastLedgerRecord & {kickoff:string}>,trainFraction=0.7):{train:ForecastMetrics;test:ForecastMetrics;trainCount:number;testCount:number}{
  if(!(trainFraction>0&&trainFraction<1))throw new RangeError("Proporção temporal inválida.");
  const ordered=records.filter(record=>Number.isFinite(Date.parse(record.kickoff))).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
  const split=Math.floor(ordered.length*trainFraction);
  return{train:calculateForecastMetrics(ordered.slice(0,split)),test:calculateForecastMetrics(ordered.slice(split)),trainCount:split,testCount:ordered.length-split};
}
