import type { MatchView } from "./football";

export type AgentFinding = { agent:string; status:"executed"|"waiting"|"blocked"; summary:string };
export type MatchAgentReport = {
 matchId:string; match:string; league:string; kickoff:string;
 forecastAvailable:boolean;
 probabilities:{home:number;draw:number;away:number}|null;
 topPick:{label:string;probability:number}|null;
 confidence:"baixa"|"moderada";
 dataQuality:string[];
 findings:AgentFinding[];
 market:{fairHome:number|null;fairDraw:number|null;fairAway:number|null;bestEdge:number|null;bestSelection:string|null;expectedReturn:number|null};
 decision:"sem aposta"|"observar"|"valor potencial";
 activeModules:number;
};
const pct=(v:number)=>`${(v*100).toFixed(1)}%`;
const validOdds=(v:number)=>Number.isFinite(v)&&v>1;
const validDistribution=(p:MatchView["modelRaw"]) => [p.home,p.draw,p.away].every(v=>Number.isFinite(v)&&v>=0)&&p.home+p.draw+p.away>0;

export function runMatchAgents(match:MatchView):MatchAgentReport {
 const formHome=match.formHome.replace(/[^WDL]/gi,"").length;
 const formAway=match.formAway.replace(/[^WDL]/gi,"").length;
 const hasForm=formHome>=3&&formAway>=3;
 const forecastAvailable=hasForm&&validDistribution(match.modelRaw);
 const p=match.modelRaw,total=p.home+p.draw+p.away;
 const probabilities=forecastAvailable?{home:p.home/total,draw:p.draw/total,away:p.away/total}:null;
 const outcomes=probabilities?[
  {key:"home" as const,label:`Vitória ${match.home}`,probability:probabilities.home,odds:match.odds?.home},
  {key:"draw" as const,label:"Empate",probability:probabilities.draw,odds:match.odds?.draw},
  {key:"away" as const,label:`Vitória ${match.away}`,probability:probabilities.away,odds:match.odds?.away}
 ]:[];
 const top=outcomes.length?[...outcomes].sort((a,b)=>b.probability-a.probability)[0]:null;
 const dataQuality:string[]=[];
 if(formHome<3)dataQuality.push("Forma recente da equipa da casa insuficiente");
 if(formAway<3)dataQuality.push("Forma recente da equipa visitante insuficiente");
 if(!validDistribution(match.modelRaw))dataQuality.push("Distribuição do modelo inválida ou ausente");
 if(!match.odds)dataQuality.push("Odds 1X2 completas não fornecidas pela ESPN");
 const implied=match.odds&&validOdds(match.odds.home)&&validOdds(match.odds.draw)&&validOdds(match.odds.away)?{home:1/match.odds.home,draw:1/match.odds.draw,away:1/match.odds.away}:null;
 const sum=implied?implied.home+implied.draw+implied.away:0;
 const fair=implied&&sum>0?{home:implied.home/sum,draw:implied.draw/sum,away:implied.away/sum}:null;
 const evaluated=fair&&probabilities?outcomes.map(o=>({...o,edge:o.probability-fair[o.key],ev:o.odds?o.probability*o.odds-1:null})).sort((a,b)=>b.edge-a.edge):[];
 const best=evaluated[0],value=Boolean(best&&best.edge>=0.03&&best.ev!==null&&best.ev>=0.02&&forecastAvailable);
 const findings:AgentFinding[]=[
  {agent:"Forma e contexto",status:hasForm?"executed":"blocked",summary:hasForm?`Forma ESPN analisada: ${formHome} registos casa e ${formAway} fora.`:"Sem amostra recente suficiente; previsão bloqueada."},
  {agent:"Modelo de golos",status:forecastAvailable?"executed":"blocked",summary:forecastAvailable?`Poisson/Dixon–Coles: ${pct(probabilities!.home)} casa, ${pct(probabilities!.draw)} empate, ${pct(probabilities!.away)} fora.`:"Sem dados de forma suficientes para sustentar probabilidades."},
  {agent:"Mercado e preços",status:fair?"executed":"waiting",summary:fair?`Probabilidades de mercado sem margem: ${pct(fair.home)} / ${pct(fair.draw)} / ${pct(fair.away)}.`:"A aguardar odds 1X2 completas; sem cálculo de valor."},
  {agent:"Risco e decisão",status:"executed",summary:value?"Vantagem do modelo e retorno esperado ultrapassam os limiares mínimos.":"Sem vantagem demonstrada suficiente; não recomendar aposta."},
  {agent:"Tática e alinhamentos",status:"waiting",summary:"Escalações e métricas táticas verificadas não disponíveis no feed atual."},
  {agent:"Jogadores e disponibilidade",status:"waiting",summary:"Lesões e suspensões confirmadas não disponíveis no feed atual."},
  {agent:"Ritmo e estado live",status:match.phase==="in"?"waiting":"blocked",summary:match.phase==="in"?"Aguardar estatísticas live detalhadas para atualizar o cenário.":"Não aplicável antes do início ou após o jogo."},
  {agent:"Aprendizagem e validação",status:"waiting",summary:"Sem calibração publicada suficiente; registo histórico não equivale a treino autónomo."}
 ];
 return {
  matchId:match.id,match:`${match.home} vs ${match.away}`,league:match.league,kickoff:match.kickoff,
  forecastAvailable,probabilities,topPick:top?{label:top.label,probability:top.probability}:null,
  confidence:forecastAvailable?"moderada":"baixa",dataQuality,findings,
  market:{fairHome:fair?.home??null,fairDraw:fair?.draw??null,fairAway:fair?.away??null,bestEdge:best?.edge??null,bestSelection:best?.label??null,expectedReturn:best?.ev??null},
  decision:value?"valor potencial":fair&&forecastAvailable?"observar":"sem aposta",
  activeModules:findings.filter(x=>x.status==="executed").length
 };
}
export function runAgentsForBoard(matches:MatchView[]):MatchAgentReport[]{return matches.filter(m=>m.phase==="pre").map(runMatchAgents);}
