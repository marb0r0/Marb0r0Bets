export type AgentStance="agressivo"|"neutro"|"positivo";
export type HistoricalMarketRecord={markets?:Record<string,{probability:number;outcome?:boolean}>};
export type AgentScorecard={market:string;stance:AgentStance;threshold:number;observations:number;wins:number;hitRate:number|null;wilsonLower:number|null;eligible:boolean;status:"amostra insuficiente"|"em avaliação"|"histórico validado"};
const profiles:{stance:AgentStance;threshold:number}[]=[
 {stance:"agressivo",threshold:.67},
 {stance:"neutro",threshold:.75},
 {stance:"positivo",threshold:.71}
];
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
  for(const profile of profiles){
   const samples=records.flatMap(record=>{
    const value=record.markets?.[market];
    return value&&typeof value.outcome==="boolean"&&Number.isFinite(value.probability)&&value.probability>=profile.threshold&&value.probability<=1?[value.outcome]:[];
   });
   const observations=samples.length,wins=samples.filter(Boolean).length,hitRate=observations?wins/observations:null;
   const lower=wilsonLower(wins,observations);
   result.push({market,stance:profile.stance,threshold:profile.threshold,observations,wins,hitRate,wilsonLower:lower,eligible:observations>=minimumSample,status:observations<minimumSample?"amostra insuficiente":lower!==null&&lower>=.5?"histórico validado":"em avaliação"});
  }
 }
 return result;
}
