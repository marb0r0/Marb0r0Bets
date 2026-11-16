import type { MatchView } from "./football";
export type AgentFinding = { agent:string; status:"executed"|"waiting"|"blocked"; summary:string };
export type MatchAgentReport = { matchId:string; match:string; league:string; kickoff:string; probabilities:{home:number;draw:number;away:number}; topPick:{label:string;probability:number}; confidence:"baixa"|"moderada"; dataQuality:string[]; findings:AgentFinding[]; market:{fairHome:number;fairDraw:number;fairAway:number;bestEdge:number|null;bestSelection:string|null;expectedReturn:number|null}; decision:"sem aposta"|"observar"|"valor potencial"; activeModules:number };
const pct=(v:number)=>`${(v*100).toFixed(1)}%`;
const validOdds=(v:number)=>Number.isFinite(v)&&v>1;
export function runMatchAgents(match:MatchView):MatchAgentReport {
 const p=match.modelRaw,total=p.home+p.draw+p.away;
 const probabilities={home:p.home/total,draw:p.draw/total,away:p.away/total};
 const outcomes=[{key:"home" as const,label:`Vitória ${match.home}`,probability:probabilities.home,odds:match.odds?.home},{key:"draw" as const,label:"Empate",probability:probabilities.draw,odds:match.odds?.draw},{key:"away" as const,label:`Vitória ${match.away}`,probability:probabilities.away,odds:match.odds?.away}];
 const top=[...outcomes].sort((a,b)=>b.probability-a.probability)[0];
 const formHome=match.formHome.replace(/[^WDL]/gi,"").length,formAway=match.formAway.replace(/[^WDL]/gi,"").length;
 const dataQuality:string[]=[];
 if(formHome<3)dataQuality.push("Forma recente da equipa da casa insuficiente");
 if(formAway<3)dataQuality.push("Forma recente da equipa visitante insuficiente");
 if(!match.odds)dataQuality.push("Odds 1X2 completas não fornecidas pela ESPN");
 const hasForm=formHome>=3&&formAway>=3;
 const implied=match.odds&&validOdds(match.odds.home)&&validOdds(match.odds.draw)&&validOdds(match.odds.away)?{home:1/match.odds.home,draw:1/match.odds.draw,away:1/match.odds.away}:null;
 const sum=implied?implied.home+implied.draw+implied.away:0;
 const fair=implied&&sum>0?{home:implied.home/sum,draw:implied.draw/sum,away:implied.away/sum}:null;
 const evaluated=fair?outcomes.map(o=>({...o,edge:o.probability-fair[o.key],ev:o.odds?o.probability*o.odds-1:null})).sort((a,b)=>b.edge-a.edge):[];
 const best=evaluated[0],value=Boolean(best&&best.edge>=0.03&&best.ev!==null&&best.ev>=0.02&&hasForm);
 const findings:AgentFinding[]=[
 {agent:"Forma e contexto",status:hasForm?"executed":"blocked",summary:hasForm?`Forma ESPN analisada: ${formHome} registos casa e ${formAway} fora.`:"Sem amostra recente suficiente; não reforça o prognóstico."},
 {agent:"Modelo de golos",status:"executed",summary:`Poisson/Dixon–Coles: ${pct(probabilities.home)} casa, ${pct(probabilities.draw)} empate, ${pct(probabilities.away)} fora.`},
 {agent:"Mercado e preços",status:fair?"executed":"waiting",summary:fair?`Probabilidades de mercado sem margem: ${pct(fair.home)} / ${pct(fair.draw)} / ${pct(fair.away)}.`:"A aguardar odds 1X2 completas; sem cálculo de valor."},
 {agent:"Risco e decisão",status:"executed",summary:value?"Vantagem do modelo e retorno esperado ultrapassam os limiares mínimos.":"Sem vantagem demonstrada suficiente; não recomendar aposta."},
 {agent:"Tática e alinhamentos",status:"waiting",summary:"Escalações e métricas táticas verificadas não disponíveis no feed atual."},
 {agent:"Jogadores e disponibilidade",status:"waiting",summary:"Lesões e suspensões confirmadas não disponíveis no feed atual."},
 {agent:"Ritmo e estado live",status:match.phase==="in"?"waiting":"blocked",summary:match.phase==="in"?"Aguardar estatísticas live detalhadas para atualizar o cenário.":"Não aplicável antes do início ou após o jogo."},
 {agent:"Aprendizagem e validação",status:"waiting",summary:"Sem calibração publicada suficiente; registo histórico não equivale a treino autónomo."}
 ];
 const activeModules=findings.filter(x=>x.status==="executed").length;
 return {matchId:match.id,match:`${match.home} vs ${match.away}`,league:match.league,kickoff:match.kickoff,probabilities,topPick:{label:top.label,probability:top.probability},confidence:hasForm?"moderada":"baixa",dataQuality,findings,market:{fairHome:fair?.home??0,fairDraw:fair?.draw??0,fairAway:fair?.away??0,bestEdge:best?.edge??null,bestSelection:best?.label??null,expectedReturn:best?.ev??null},decision:value?"valor potencial":fair?"observar":"sem aposta",activeModules};
}
export function runAgentsForBoard(matches:MatchView[]):MatchAgentReport[]{return matches.filter(m=>m.phase==="pre").map(runMatchAgents);}
