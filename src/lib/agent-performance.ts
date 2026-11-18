export type AgentStance="agressivo"|"neutro"|"positivo";
export type HistoricalMarketRecord={markets?:Record<string,{probability:number;outcome?:boolean;odds?:number}>};
export type AgentScorecard={market:string;stance:AgentStance;threshold:number;observations:number;wins:number;hitRate:number|null;baselineRate:number|null;lift:number|null;brier:number|null;logLoss:number|null;wilsonLower:number|null;eligible:boolean;status:"amostra insuficiente"|"em avaliação"|"histórico validado";validationReasons:string[];pricedObservations:number;averageOdds:number|null;profitUnits:number|null;roi:number|null;roiEligible:boolean};
const profiles:{stance:AgentStance;threshold:number}[]=[
 {stance:"agressivo",threshold:.67},
 {stance:"neutro",threshold:.75},
 {stance:"positivo",threshold:.71}
];
const MAX_VALIDATED_BRIER=.20;
const MAX_VALIDATED_LOG_LOSS=.65;
function wilsonLower(wins:number,n:number,z=1.96):number|null {
 if(n<=0)return null;
 const p=wins/n,z2=z*z,den=1+z2/n;
 return (p+z2/(2*n)-z*Math.sqrt((p*(1-p)+z2/(4*n))/n))/den;
}
export function calculateAgentScorecards(records:HistoricalMarketRecord[],minimumSample=20):AgentScorecard[] {
 if(!Number.isInteger(minimumSample)||minimumSample<1)throw new RangeError("Amostra mínima inválida.");
 const markets=new Set<string>();
 for(const record of records)for(const [name,value] of Object.entries(record.markets??{}))
  if(Number.isFinite(value.probability)&&value.probability>=0&&value.probability<=1&&typeof value.outcome==="boolean")markets.add(name);
 const result:AgentScorecard[]=[];
 for(const market of [...markets].sort((a,b)=>a.localeCompare(b))){
  const all=records.flatMap(record=>{const value=record.markets?.[market];return value&&typeof value.outcome==="boolean"&&Number.isFinite(value.probability)&&value.probability>=0&&value.probability<=1?[value.outcome]:[];});
  const baselineRate=all.length?all.filter(Boolean).length/all.length:null;
  for(const profile of profiles){
   const samples=records.flatMap(record=>{
    const value=record.markets?.[market];
    return value&&typeof value.outcome==="boolean"&&Number.isFinite(value.probability)&&value.probability>=profile.threshold&&value.probability<=1?[{probability:value.probability,outcome:value.outcome,odds:value.odds}]:[];
   });
   const observations=samples.length,wins=samples.filter(x=>x.outcome).length,hitRate=observations?wins/observations:null;
   const brier=observations?samples.reduce((sum,x)=>sum+(x.probability-(x.outcome?1:0))**2,0)/observations:null;
   const logLoss=observations?samples.reduce((sum,x)=>{const p=Math.min(1-1e-15,Math.max(1e-15,x.probability));return sum-(x.outcome?Math.log(p):Math.log(1-p));},0)/observations:null;
   const lower=wilsonLower(wins,observations);
   const priced=samples.flatMap(sample=>typeof sample.odds==="number"&&Number.isFinite(sample.odds)&&sample.odds>1?[{odds:sample.odds,outcome:sample.outcome}]:[]);
   const pricedObservations=priced.length;
   const profitUnits=pricedObservations?priced.reduce((sum,item)=>sum+(item.outcome?item.odds-1:-1),0):null;
   const averageOdds=pricedObservations?priced.reduce((sum,item)=>sum+item.odds,0)/pricedObservations:null;
   const roi=profitUnits!==null?profitUnits/pricedObservations:null;
   const eligible=observations>=minimumSample;
   const validationReasons:string[]=[];
   if(!eligible)validationReasons.push(`Amostra abaixo do mínimo de ${minimumSample} prognósticos resolvidos.`);
   if(eligible&&lower!==null&&baselineRate!==null&&lower<=baselineRate)validationReasons.push("O limite inferior de Wilson a 95% não supera a taxa-base histórica.");
   if(eligible&&brier!==null&&brier>MAX_VALIDATED_BRIER)validationReasons.push(`Brier superior ao limite de ${MAX_VALIDATED_BRIER.toFixed(2)}.`);
   if(eligible&&logLoss!==null&&logLoss>MAX_VALIDATED_LOG_LOSS)validationReasons.push(`Log Loss superior ao limite de ${MAX_VALIDATED_LOG_LOSS.toFixed(2)}.`);
   const validated=eligible&&validationReasons.length===0&&lower!==null&&baselineRate!==null&&lower>baselineRate&&brier!==null&&brier<=MAX_VALIDATED_BRIER&&logLoss!==null&&logLoss<=MAX_VALIDATED_LOG_LOSS;
   result.push({market,stance:profile.stance,threshold:profile.threshold,observations,wins,hitRate,baselineRate,lift:hitRate!==null&&baselineRate!==null?hitRate-baselineRate:null,brier,logLoss,wilsonLower:lower,eligible,status:!eligible?"amostra insuficiente":validated?"histórico validado":"em avaliação",validationReasons,pricedObservations,averageOdds,profitUnits,roi,roiEligible:pricedObservations>=minimumSample});
  }
 }
 return result;
}
