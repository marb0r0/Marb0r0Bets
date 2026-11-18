export type SupervisorMarketMetric = {market:string;observations:number;brier:number|null;logLoss:number|null;eligible:boolean};
export type SupervisorInput = {
 match:string; forecast:{home:number;draw:number;away:number}|null;
 marketFair?:{home:number;draw:number;away:number}|null; dataQuality:string[];
 marketMetrics:SupervisorMarketMetric[]; degradedMarkets?:string[]; minimumSample?:number; maximumBrier?:number; maximumLogLoss?:number;
};
export type SupervisorResult = {
 decision:"abster"|"observar"|"acompanhar"; reason:string;
 confidence:"baixa"|"provisória"|"histórica"; modelPick:string|null; marketPick:string|null;
 disagreement:boolean; disagreementGap:number|null;
 reliableMarkets:Array<{market:string;observations:number;brier:number;logLoss:number|null}>;
 insufficientMarkets:string[]; degradedMarkets:string[];
 unreliableMarkets:Array<{market:string;observations:number;reason:string}>;
};
const valid=(p:SupervisorInput["forecast"]):p is {home:number;draw:number;away:number} =>
 Boolean(p&&[p.home,p.draw,p.away].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.abs(p.home+p.draw+p.away-1)<=0.02);
const pick=(p:{home:number;draw:number;away:number}):[string,number]=>{const rows:[string,number][]=[["Casa",p.home],["Empate",p.draw],["Fora",p.away]];rows.sort((a,b)=>b[1]-a[1]);return rows[0];};
export function superviseForecast(input:SupervisorInput):SupervisorResult {
 const minimum=input.minimumSample??30;
 const maximumBrier=input.maximumBrier??0.20;
 const maximumLogLoss=input.maximumLogLoss??0.65;
 if(!Number.isInteger(minimum)||minimum<1)throw new RangeError("Amostra mínima inválida.");
 if(!Number.isFinite(maximumBrier)||maximumBrier<0)throw new RangeError("Limite Brier inválido.");
 if(!Number.isFinite(maximumLogLoss)||maximumLogLoss<0)throw new RangeError("Limite Log Loss inválido.");
 const forecast=valid(input.forecast),marketFair=valid(input.marketFair??null);
 const modelPick=forecast?pick(input.forecast!)[0]:null,marketPick=marketFair?pick(input.marketFair!)[0]:null;
 const disagreement=Boolean(modelPick&&marketPick&&modelPick!==marketPick);
 const disagreementGap=disagreement?Math.max(Math.abs(input.forecast!.home-input.marketFair!.home),Math.abs(input.forecast!.draw-input.marketFair!.draw),Math.abs(input.forecast!.away-input.marketFair!.away)):null;
 const degradedMarkets=[...new Set(input.degradedMarkets??[])];
 const eligible=input.marketMetrics.filter(x=>!degradedMarkets.includes(x.market)&&x.eligible&&x.observations>=minimum&&x.brier!==null&&Number.isFinite(x.brier));
 // A market is trusted only when both proper scoring rules are present and
 // within limits. Missing Log Loss must never be treated as a reliable result.
 const reliableMarkets=eligible.filter(x=>
  x.brier!<=maximumBrier&&typeof x.logLoss==="number"&&Number.isFinite(x.logLoss)&&x.logLoss>=0&&x.logLoss<=maximumLogLoss
 ).map(x=>({market:x.market,observations:x.observations,brier:x.brier!,logLoss:x.logLoss!}));
 const insufficientMarkets=input.marketMetrics.filter(x=>!x.eligible||x.observations<minimum).map(x=>x.market);
 const reliableNames=new Set(reliableMarkets.map(x=>x.market));
 const unreliableMarkets=input.marketMetrics.filter(x=>!reliableNames.has(x.market)).map(x=>{
  let reason="Mercado não elegível para validação histórica.";
  if(degradedMarkets.includes(x.market))reason="Mercado com degradação recente detetada.";
  else if(!Number.isFinite(x.observations)||x.observations<minimum)reason=`Amostra insuficiente: mínimo de ${minimum} observações.`;
  else if(!x.eligible)reason="Mercado marcado como não elegível pela validação histórica.";
  else if(typeof x.brier!=="number"||!Number.isFinite(x.brier)||x.brier<0)reason="Brier Score ausente ou inválido.";
  else if(x.brier>maximumBrier)reason=`Brier Score acima do limite (${maximumBrier}).`;
  else if(typeof x.logLoss!=="number"||!Number.isFinite(x.logLoss)||x.logLoss<0)reason="Log Loss ausente ou inválido.";
  else if(x.logLoss>maximumLogLoss)reason=`Log Loss acima do limite (${maximumLogLoss}).`;
  return {market:x.market,observations:x.observations,reason};
 });
 if(!forecast)return{decision:"abster",reason:"Distribuição 1X2 ausente, inválida ou não normalizada.",confidence:"baixa",modelPick:null,marketPick,disagreement:false,disagreementGap:null,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
 const blockingQuality=input.dataQuality.filter(reason=>!reason.toLowerCase().includes("odds"));
 if(blockingQuality.length>0)return{decision:"abster",reason:"Existem limitações nos dados de entrada: "+blockingQuality.join("; ")+".",confidence:"baixa",modelPick,marketPick,disagreement,disagreementGap,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
 if(disagreement&&disagreementGap!==null&&disagreementGap>=0.20)return{decision:"abster",reason:"O modelo e o mercado apontam para resultados diferentes, com divergência material.",confidence:"baixa",modelPick,marketPick,disagreement,disagreementGap,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
 if(degradedMarkets.length>0)return{decision:"observar",reason:"Degradação recente detetada em "+degradedMarkets.join(", ")+". Suspender temporariamente a confiança nesses mercados até nova validação com amostra suficiente.",confidence:"baixa",modelPick,marketPick,disagreement,disagreementGap,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
 if(reliableMarkets.length===0)return{decision:"observar",reason:"Ainda não existe histórico suficiente e fiável por mercado para elevar a confiança.",confidence:"provisória",modelPick,marketPick,disagreement,disagreementGap,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
 return{decision:"acompanhar",reason:"Amostra histórica suficiente em pelo menos um mercado; manter validação e comparar com o mercado.",confidence:"histórica",modelPick,marketPick,disagreement,disagreementGap,reliableMarkets,insufficientMarkets,degradedMarkets,unreliableMarkets};
}
