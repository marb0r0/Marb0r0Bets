import type { MatchView, MarketProbability } from "./football.ts";

export type AgentStance = "agressivo" | "neutro" | "positivo";
export type AgentVote = "aprovar" | "observar" | "rejeitar";
export type MarketDebateAgent = {
  name:string; stance:AgentStance; vote:AgentVote; probability:number;
  threshold:number; odds:number|null; expectedValue:number|null; argument:string; challenge:string;
};
export type MarketDebate = {
  market:string; group:string; probability:number; odds:number|null;
  agents:[MarketDebateAgent,MarketDebateAgent,MarketDebateAgent];
  approvals:number; consensus:boolean; judgeDecision:"selecionada"|"sem consenso"|"sem odds verificadas"|"valor insuficiente"|"abaixo do limiar"|"dados insuficientes";
  judgeReason:string; thresholdUsed:number|null; expectedValue:number|null;
};
export type MatchMarketVerdict = {
  matchId:string; match:string; debates:MarketDebate[];
  selection:{market:string;probability:number;odds:number;expectedValue:number;threshold:number;consensus:number}|null;
  decision:"aposta consensual"|"sem aposta";
  reason:string;
};
const MARKET_ODDS:Record<string,"home"|"draw"|"away">={"1":"home","X":"draw","2":"away"};
const STANCES:{stance:AgentStance;name:string;offset:number;style:string}[]=[
 {stance:"agressivo",name:"Analista Agressivo",offset:-.08,style:"Procura oportunidades de maior risco e exige preço verificável."},
 {stance:"neutro",name:"Analista Neutro",offset:0,style:"Prioriza a estimativa-base, qualidade da amostra e valor esperado."},
 {stance:"positivo",name:"Analista Positivo",offset:-.04,style:"Procura cenários favoráveis, sem alterar a probabilidade calculada pelo modelo."}
];
const pct=(v:number)=>`${(v*100).toFixed(1)}%`;
function oddsFor(match:MatchView,market:MarketProbability):number|null {
 const key=MARKET_ODDS[market.name];if(!key)return null;
 const value=match.odds?.[key];return value&&Number.isFinite(value)&&value>1?value:null;
}
function debateMarket(match:MatchView,market:MarketProbability,judgeThreshold:number,dataEligible=true):MarketDebate {
 const odds=oddsFor(match,market),ev=odds===null?null:market.probability*odds-1;
 const agents=STANCES.map(profile=>{
  const threshold=Math.max(.01,judgeThreshold+profile.offset);
  let vote:AgentVote="observar";
  if(!dataEligible)vote="observar";
  else if(odds===null)vote="observar";
  else if(odds<=1.4||ev===null||ev<=0)vote="rejeitar";
  else if(market.probability>=threshold)vote="aprovar";
  const argument=!dataEligible
   ? "Dados de equipa insuficientes para validar o prognóstico; voto suspenso."
   : odds===null
   ? "Probabilidade calculada, mas não existe odd atual verificável para este mercado."
   : odds<=1.4?"Odd não ultrapassa estritamente 1,40."
   : ev!==null&&ev<=0?"O retorno esperado é nulo ou negativo ao preço observado."
   : vote==="aprovar"?`Probabilidade ${pct(market.probability)} supera o limiar individual ${pct(threshold)} e EV é ${pct(ev!)}.`
   : `Probabilidade ${pct(market.probability)} ainda não atinge o limiar individual ${pct(threshold)}.`;
  return {name:profile.name,stance:profile.stance,vote,probability:market.probability,threshold,odds,expectedValue:ev,argument,challenge:""};
 }) as [MarketDebateAgent,MarketDebateAgent,MarketDebateAgent];
 agents[0].challenge=agents[0].vote==="aprovar"?"Desafio o neutro: se a odd continuar acima de 1,40, porque não aproveitar já esta vantagem?":"Peço ao neutro que confirme se existe preço e margem suficientes antes de avançar.";
 agents[1].challenge=odds===null?"Resposta aos restantes: sem cotação verificável não há aposta, mesmo que a probabilidade pareça elevada.":ev!==null&&ev<=0?"Resposta aos restantes: a probabilidade isolada não compensa um preço desfavorável.":"Resposta aos restantes: confirmem se a probabilidade e o EV se mantêm depois de validar a qualidade dos dados.";
 agents[2].challenge=agents[1].vote==="aprovar"?"Concordo com o neutro: há base estatística e preço acima do mínimo.":"Concordo com a prudência do neutro; não devemos transformar otimismo em probabilidade artificial.";
 const approvals=agents.filter(a=>a.vote==="aprovar").length;
 const consensus=approvals>=2&&agents[1].vote==="aprovar";
 let judgeDecision:MarketDebate["judgeDecision"],judgeReason:string;
 if(!dataEligible){judgeDecision="dados insuficientes";judgeReason="O juiz bloqueia a seleção: forma recente ou histórico elegível insuficiente.";}\n else if(odds===null){judgeDecision="sem odds verificadas";judgeReason="O juiz bloqueia a seleção porque não recebeu odds verificadas para este mercado.";}
 else if(odds<=1.4||ev===null||ev<=0){judgeDecision="valor insuficiente";judgeReason="Odd deve ser superior a 1,40 e o valor esperado tem de ser positivo.";}
 else if(!consensus){judgeDecision="sem consenso";judgeReason=`${approvals}/3 agentes aprovam; o juiz exige pelo menos dois votos favoráveis, incluindo o neutro.`;}
 else if(market.probability<judgeThreshold){judgeDecision="abaixo do limiar";judgeReason=`Consenso presente, mas a probabilidade ${pct(market.probability)} está abaixo do limiar atual ${pct(judgeThreshold)}.`;}
 else {judgeDecision="selecionada";judgeReason=`Consenso ${approvals}/3, neutro incluído; odd ${odds.toFixed(2)} e EV ${pct(ev!)}.`;}
 return {market:market.name,group:market.group,probability:market.probability,odds,agents,approvals,consensus,judgeDecision,judgeReason,thresholdUsed:judgeDecision==="selecionada"?judgeThreshold:null,expectedValue:ev};
}
export function runMarketDebate(match:MatchView):MatchMarketVerdict {
 const formEligible=match.formHome.replace(/[^WDL]/gi,"").length>=3&&match.formAway.replace(/[^WDL]/gi,"").length>=3;
 const historyEligible=match.modelSource==="historical-strength"&&match.historicalMatches>=8;
 const distribution=[match.modelRaw.home,match.modelRaw.draw,match.modelRaw.away];
 const distributionValid=distribution.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.abs(distribution.reduce((a,b)=>a+b,0)-1)<=.02;
 const eligible=match.phase==="pre"&&Number.isFinite(Date.parse(match.kickoff))&&Date.parse(match.kickoff)>Date.now()&&(formEligible||historyEligible)&&distributionValid;
 const markets=(match.markets??[]).filter(m=>Number.isFinite(m.probability)&&m.probability>=0&&m.probability<=1);
 if(!eligible)return {matchId:match.id,match:`${match.home} vs ${match.away}`,debates:markets.map(m=>debateMarket(match,m,.75,false)),selection:null,decision:"sem aposta",reason:match.phase!=="pre"?"Debate automático de aposta disponível apenas para jogos pré-match; mercados live exigem probabilidades e odds live.":"O juiz suspendeu a decisão por falta de forma recente suficiente, histórico elegível ou distribuição 1X2 válida."};
 let debates:MarketDebate[]=markets.map(m=>debateMarket(match,m,.75));
 let selected:MatchMarketVerdict["selection"]=null;
 for(let threshold=.75;threshold>=.009;threshold=Math.round((threshold-.01)*100)/100){
  const round=markets.map(m=>debateMarket(match,m,threshold));
  debates=round;
  const candidates=round.filter(d=>d.judgeDecision==="selecionada"&&d.odds!==null&&d.expectedValue!==null);
  if(candidates.length){
   candidates.sort((a,b)=>b.approvals-a.approvals||b.expectedValue!-a.expectedValue!||b.probability-a.probability);
   const best=candidates[0];
   selected={market:best.market,probability:best.probability,odds:best.odds!,expectedValue:best.expectedValue!,threshold,consensus:best.approvals};
   break;
  }
 }
 const reason=selected
  ? `Juiz selecionou ${selected.market}: ${selected.consensus}/3 votos, probabilidade ${pct(selected.probability)}, odd ${selected.odds.toFixed(2)}, EV ${pct(selected.expectedValue)}. Limiar aplicado: ${pct(selected.threshold)}.`
  : "Nenhum mercado reuniu simultaneamente consenso (incluindo o neutro), odd superior a 1,40 e valor esperado positivo ao longo dos limiares de 75% a 1%. Não apostar.";
 return {matchId:match.id,match:`${match.home} vs ${match.away}`,debates,selection:selected,decision:selected?"aposta consensual":"sem aposta",reason};
}
export function runMarketDebates(matches:MatchView[]):MatchMarketVerdict[]{return matches.map(runMarketDebate);}
