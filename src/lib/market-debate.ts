import type { MatchView, MarketProbability } from "./football.ts";

export type AgentStance = "agressivo" | "neutro" | "positivo";
export type AgentVote = "aprovar" | "observar" | "rejeitar";
export type MarketDebateAgent = {
  name:string; stance:AgentStance; vote:AgentVote; probability:number;
  threshold:number; odds:number|null; fairMarketProbability:number|null;
  edge:number|null; expectedValue:number|null; argument:string; challenge:string;
};
export type MarketDebate = {
  market:string; group:string; probability:number; odds:number|null;
  fairMarketProbability:number|null; edge:number|null;
  agents:[MarketDebateAgent,MarketDebateAgent,MarketDebateAgent];
  approvals:number; consensus:boolean;
  judgeDecision:"selecionada"|"sem consenso"|"sem odds verificadas"|"valor insuficiente"|"abaixo do limiar"|"dados insuficientes";
  judgeReason:string; thresholdUsed:number|null; expectedValue:number|null;
};
export type MatchMarketVerdict = {
  matchId:string; match:string; debates:MarketDebate[];
  selection:{market:string;probability:number;odds:number;expectedValue:number;threshold:number;consensus:number;edge:number}|null;
  decision:"aposta consensual"|"sem aposta";
  reason:string;
};
const MARKET_ODDS:Record<string,"home"|"draw"|"away">={"1":"home","X":"draw","2":"away"};
const MINIMUM_ODDS=1.4;
const MINIMUM_EDGE=.03;
const MINIMUM_EXPECTED_VALUE=.02;
const STANCES:{stance:AgentStance;name:string;offset:number}[]=[
  {stance:"agressivo",name:"Analista Agressivo",offset:-.08},
  {stance:"neutro",name:"Analista Neutro",offset:0},
  {stance:"positivo",name:"Analista Positivo",offset:-.04}
];
const pct=(v:number)=>`${(v*100).toFixed(1)}%`;
function marketEvidence(match:MatchView,market:MarketProbability):{odds:number|null;fair:number|null;edge:number|null;ev:number|null}{
  const key=MARKET_ODDS[market.name];
  if(!key)return {odds:null,fair:null,edge:null,ev:null};
  const prices=match.odds;
  if(!prices)return {odds:null,fair:null,edge:null,ev:null};
  const values=[prices.home,prices.draw,prices.away];
  if(values.some(value=>typeof value!=="number"||!Number.isFinite(value)||value<=1))return {odds:null,fair:null,edge:null,ev:null};
  const odds=prices[key];
  const implied=values.map(value=>1/value);
  const overround=implied.reduce((sum,value)=>sum+value,0);
  if(!Number.isFinite(overround)||overround<1||overround>1.18)return {odds,fair:null,edge:null,ev:null};
  const fair=implied[({home:0,draw:1,away:2} as const)[key]]/overround;
  return {odds,fair,edge:market.probability-fair,ev:market.probability*odds-1};
}
function debateMarket(match:MatchView,market:MarketProbability,judgeThreshold:number,dataEligible=true):MarketDebate {
  const evidence=marketEvidence(match,market);
  const {odds,fair,edge,ev}=evidence;
  const hasPrice=odds!==null&&Number.isFinite(odds)&&odds>MINIMUM_ODDS;
  const valueEligible=hasPrice&&fair!==null&&edge!==null&&edge>=MINIMUM_EDGE&&ev!==null&&ev>=MINIMUM_EXPECTED_VALUE;
  const agents=STANCES.map(profile=>{
    const threshold=Math.max(.01,judgeThreshold+profile.offset);
    let vote:AgentVote="observar";
    if(!dataEligible)vote="observar";
    else if(odds===null)vote="observar";
    else if(odds<=MINIMUM_ODDS||ev===null||ev<MINIMUM_EXPECTED_VALUE||edge===null||edge<MINIMUM_EDGE)vote="rejeitar";
    else if(market.probability>=threshold)vote="aprovar";
    const argument=!dataEligible
      ?"Dados de equipa insuficientes; voto suspenso."
      :odds===null
      ?"Sem cotação 1X2 completa e verificável."
      :fair===null
      ?"Margem das odds anómala ou incompleta; probabilidade justa indisponível."
      :odds<=MINIMUM_ODDS
      ?`Odd não ultrapassa estritamente ${MINIMUM_ODDS.toFixed(2)}.`
      :edge===null||edge<MINIMUM_EDGE
      ?`Vantagem face ao mercado abaixo do mínimo de ${pct(MINIMUM_EDGE)}.`
      :ev===null||ev<MINIMUM_EXPECTED_VALUE
      ?`Valor esperado abaixo do mínimo de ${pct(MINIMUM_EXPECTED_VALUE)}.`
      :market.probability>=threshold
      ?`Probabilidade ${pct(market.probability)} supera o limiar individual ${pct(threshold)}; vantagem ${pct(edge)} e EV ${pct(ev)}.`
      :`Probabilidade ${pct(market.probability)} não atinge o limiar individual ${pct(threshold)}.`;
    return {name:profile.name,stance:profile.stance,vote,probability:market.probability,threshold,odds,fairMarketProbability:fair,edge,expectedValue:ev,argument,challenge:""};
  }) as [MarketDebateAgent,MarketDebateAgent,MarketDebateAgent];
  agents[0].challenge=agents[0].vote==="aprovar"
    ?"Desafio ao neutro: confirmar que a vantagem persiste face ao preço sem margem e aos limiares de valor."
    :"Peço ao neutro que confirme se existe preço completo e vantagem estatística suficiente.";
  agents[1].challenge=odds===null
    ?"Sem odds verificáveis não há aposta, mesmo que a probabilidade pareça elevada."
    :fair===null
    ?"Sem mercado completo e margem plausível não é possível validar a vantagem."
    :"A probabilidade isolada não basta: edge, valor esperado e qualidade dos dados têm de passar.";
  agents[2].challenge=agents[1].vote==="aprovar"
    ?"Concordo apenas se a vantagem e o valor esperado se mantiverem acima dos mínimos."
    :"Não devemos transformar otimismo em probabilidade artificial.";
  const approvals=agents.filter(agent=>agent.vote==="aprovar").length;
  const consensus=approvals>=2&&agents[1].vote==="aprovar";
  let judgeDecision:MarketDebate["judgeDecision"],judgeReason:string;
  if(!dataEligible){judgeDecision="dados insuficientes";judgeReason="O juiz bloqueia: forma recente ou histórico elegível insuficiente.";}
  else if(odds===null){judgeDecision="sem odds verificadas";judgeReason="O juiz bloqueia: não recebeu odds 1X2 completas e verificáveis.";}
  else if(fair===null){judgeDecision="dados insuficientes";judgeReason="O juiz bloqueia: margem das odds incompleta ou fora do intervalo plausível de 1,00 a 1,18.";}
  else if(odds<=MINIMUM_ODDS||ev===null||ev<MINIMUM_EXPECTED_VALUE){judgeDecision="valor insuficiente";judgeReason=`É obrigatório odd superior a ${MINIMUM_ODDS.toFixed(2)} e EV mínimo de ${pct(MINIMUM_EXPECTED_VALUE)}.`;}
  else if(edge===null||edge<MINIMUM_EDGE){judgeDecision="valor insuficiente";judgeReason=`Vantagem face à probabilidade de mercado sem margem inferior a ${pct(MINIMUM_EDGE)}.`;}
  else if(!consensus){judgeDecision="sem consenso";judgeReason=`${approvals}/3 agentes aprovam; o juiz exige pelo menos dois votos favoráveis, incluindo o neutro.`;}
  else if(market.probability<judgeThreshold){judgeDecision="abaixo do limiar";judgeReason=`Consenso presente, mas a probabilidade ${pct(market.probability)} está abaixo do limiar atual ${pct(judgeThreshold)}.`;}
  else {judgeDecision="selecionada";judgeReason=`Consenso ${approvals}/3; probabilidade ${pct(market.probability)}, edge ${pct(edge!)}, odd ${odds.toFixed(2)} e EV ${pct(ev!)}.`;}
  return {market:market.name,group:market.group,probability:market.probability,odds,fairMarketProbability:fair,edge,agents,approvals,consensus,judgeDecision,judgeReason,thresholdUsed:judgeDecision==="selecionada"?judgeThreshold:null,expectedValue:ev};
}
export function runMarketDebate(match:MatchView):MatchMarketVerdict {
  const formEligible=match.formHome.replace(/[^WDL]/gi,"").length>=3&&match.formAway.replace(/[^WDL]/gi,"").length>=3;
  const historyEligible=match.modelSource==="historical-strength"&&match.historicalMatches>=30&&(match.historicalHomeMatches??0)>=3&&(match.historicalAwayMatches??0)>=3;
  const distribution=[match.modelRaw.home,match.modelRaw.draw,match.modelRaw.away];
  const distributionValid=distribution.every(value=>Number.isFinite(value)&&value>=0&&value<=1)&&Math.abs(distribution.reduce((a,b)=>a+b,0)-1)<=.02;
  const eligible=match.phase==="pre"&&Number.isFinite(Date.parse(match.kickoff))&&Date.parse(match.kickoff)>Date.now()&&historyEligible&&distributionValid;
  const markets=(match.markets??[]).filter(m=>Number.isFinite(m.probability)&&m.probability>=0&&m.probability<=1);
  if(!eligible)return {matchId:match.id,match:`${match.home} vs ${match.away}`,debates:markets.map(m=>debateMarket(match,m,.75,false)),selection:null,decision:"sem aposta",reason:match.phase!=="pre"?"Debate automático disponível apenas para pré-jogo; mercados live exigem probabilidades e odds live.":"O juiz suspendeu a decisão: exige pelo menos 30 jogos históricos confirmados, 3 jogos de cada equipa no histórico, e distribuição 1X2 válida. A forma recente isolada não autoriza uma recomendação."};
  let debates:MarketDebate[]=markets.map(m=>debateMarket(match,m,.75));
  let selected:MatchMarketVerdict["selection"]=null;
  for(let threshold=.75;threshold>=.009;threshold=Math.round((threshold-.01)*100)/100){
    const round=markets.map(m=>debateMarket(match,m,threshold));
    debates=round;
    const candidates=round.filter(d=>d.judgeDecision==="selecionada"&&d.odds!==null&&d.expectedValue!==null&&d.edge!==null);
    if(candidates.length){
      candidates.sort((a,b)=>b.approvals-a.approvals||b.expectedValue!-a.expectedValue!||b.edge!-a.edge!||b.probability-a.probability);
      const best=candidates[0];
      selected={market:best.market,probability:best.probability,odds:best.odds!,expectedValue:best.expectedValue!,threshold,consensus:best.approvals,edge:best.edge!};
      break;
    }
  }
  const reason=selected
    ?`Juiz selecionou ${selected.market}: ${selected.consensus}/3 votos, probabilidade ${pct(selected.probability)}, edge ${pct(selected.edge)}, odd ${selected.odds.toFixed(2)}, EV ${pct(selected.expectedValue)}. Limiar aplicado: ${pct(selected.threshold)}.`
    :"Nenhum mercado passou simultaneamente os filtros de dados, odd >1,40, edge ≥3%, EV ≥2% e consenso. O limiar de probabilidade foi testado de 75% até 1%; sem oportunidade validada, não apostar.";
  return {matchId:match.id,match:`${match.home} vs ${match.away}`,debates,selection:selected,decision:selected?"aposta consensual":"sem aposta",reason};
}
export function runMarketDebates(matches:MatchView[]):MatchMarketVerdict[]{return matches.map(runMarketDebate);}
