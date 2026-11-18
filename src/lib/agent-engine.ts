import type { MatchView } from "./football";

export type AgentFinding = { agent:string; status:"executed"|"waiting"|"blocked"; summary:string };
export type MarketSpecialistFinding = { specialist:string; group:string; markets:{name:string;probability:number}[]; status:"executed"|"blocked"; note:string };
export type MatchAgentReport = {
 matchId:string; match:string; league:string; kickoff:string;
 modelSource:"recent-form"|"historical-strength"; historicalMatches:number;
 forecastAvailable:boolean;
 probabilities:{home:number;draw:number;away:number}|null;
 topPick:{label:string;probability:number}|null;
 confidence:"baixa"|"moderada";
 dataQuality:string[];
 findings:AgentFinding[];
 marketSpecialists:MarketSpecialistFinding[];
 marketAudit:{status:"coherent"|"warning"|"unavailable";checks:number;issues:string[]};
 market:{fairHome:number|null;fairDraw:number|null;fairAway:number|null;bestEdge:number|null;bestSelection:string|null;expectedReturn:number|null};
 decision:"sem aposta"|"observar"|"valor potencial";
 activeModules:number;
};
const pct=(v:number)=>`${(v*100).toFixed(1)}%`;
const validOdds=(v:number)=>Number.isFinite(v)&&v>1;
const validDistribution=(p:MatchView["modelRaw"]) => { const values=[p.home,p.draw,p.away]; return values.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.abs(values.reduce((sum,value)=>sum+value,0)-1)<=0.02; };

const SPECIALIST_GROUPS=[
 {specialist:"Especialista 1X2 e dupla hipótese",groups:["Resultado","Dupla hipótese"],names:["1","X","2","1X","12","X2"]},
 {specialist:"Especialista de totais de golos",groups:["Total de golos","Intervalo de golos"],names:["Over 0,5","Under 0,5","Over 1,5","Under 1,5","Over 2,5","Under 2,5","Over 3,5","Under 3,5","Over 4,5","Under 4,5","0–1 golos","2–3 golos","4+ golos"]},
 {specialist:"Especialista BTTS",groups:["Ambas marcam"],names:["BTTS — Sim","BTTS — Não"]},
 {specialist:"Especialista de golos por equipa",groups:["Golos por equipa"],names:["Casa over 0,5","Casa over 1,5","Fora over 0,5","Fora over 1,5"]},
 {specialist:"Especialista de baliza inviolada",groups:["Baliza inviolada","Vence a zero"],names:["Casa sem sofrer","Fora sem sofrer","Casa vence sem sofrer","Fora vence sem sofrer"]},
 {specialist:"Especialista de handicaps",groups:["Handicap europeu"],names:["Casa +1 (incl. empate)","Casa -1","Fora +1 (incl. empate)","Fora -1"]}
] as const;
function auditMarkets(markets:MatchView["markets"]):MatchAgentReport["marketAudit"]{
 const issues:string[]=[];let checks=0;
 const get=(name:string)=>markets.find(x=>x.name===name)?.probability;
 const pair=(a:string,b:string)=>{const x=get(a),y=get(b);if(x===undefined||y===undefined)return;checks++;if(Math.abs(x+y-1)>0.015)issues.push(a+" + "+b+" não soma 100%.");};
 pair("1","X2");pair("X","12");pair("2","1X");
 for(const line of ["0,5","1,5","2,5","3,5","4,5"])pair("Over "+line,"Under "+line);
 pair("BTTS — Sim","BTTS — Não");
 const buckets=["0–1 golos","2–3 golos","4+ golos"].map(get);
 if(buckets.every((v):v is number=>v!==undefined)){checks++;if(Math.abs(buckets.reduce((s,v)=>s+v,0)-1)>0.015)issues.push("Intervalos de golos não somam 100%.");}
 if(!markets.length||checks===0)return{status:"unavailable",checks,issues:["Dados insuficientes para verificar a coerência dos mercados."]};
 return{status:issues.length?"warning":"coherent",checks,issues};
}
function specialistFindings(match:MatchView,forecastAvailable:boolean):MarketSpecialistFinding[]{
 const availableMarkets=match.markets??[];
 return SPECIALIST_GROUPS.map(group=>{
  const markets=availableMarkets.filter(x=>(group.names as readonly string[]).includes(x.name)&&Number.isFinite(x.probability)&&x.probability>=0&&x.probability<=1).map(x=>({name:x.name,probability:x.probability}));
  const status=forecastAvailable&&markets.length>0?"executed":"blocked";
  return{specialist:group.specialist,group:group.groups.join(" / "),markets,status,note:status==="executed"?"Probabilidades calculadas pelo modelo comum e verificadas quanto a limites válidos. Não é um modelo independente.":!forecastAvailable?"Bloqueado: amostra histórica/forma insuficiente para validar o prognóstico.":"Mercados não fornecidos pelo motor para este jogo."};
 });
}
export function runMatchAgents(match:MatchView):MatchAgentReport {
 const formHome=match.formHome.replace(/[^WDL]/gi,"").length;
 const formAway=match.formAway.replace(/[^WDL]/gi,"").length;
 const hasForm=formHome>=3&&formAway>=3;
 const hasHistoricalStrength=match.modelSource==="historical-strength"&&match.historicalMatches>=8;
 const marketAudit=auditMarkets(match.markets??[]);
 const hasUsableTeamData=hasForm||hasHistoricalStrength;
 const kickoffMs=Date.parse(match.kickoff);
 const validPreMatch=match.phase==="pre"&&Number.isFinite(kickoffMs)&&kickoffMs>Date.now();
 const forecastAvailable=validPreMatch&&hasUsableTeamData&&validDistribution(match.modelRaw);
 const p=match.modelRaw,total=p.home+p.draw+p.away;
 const probabilities=forecastAvailable?{home:p.home/total,draw:p.draw/total,away:p.away/total}:null;
 const outcomes=probabilities?[
  {key:"home" as const,label:`Vitória ${match.home}`,probability:probabilities.home,odds:match.odds?.home},
  {key:"draw" as const,label:"Empate",probability:probabilities.draw,odds:match.odds?.draw},
  {key:"away" as const,label:`Vitória ${match.away}`,probability:probabilities.away,odds:match.odds?.away}
 ]:[];
 const top=outcomes.length?[...outcomes].sort((a,b)=>b.probability-a.probability)[0]:null;
 const dataQuality:string[]=[];
 if(!validPreMatch)dataQuality.push("Prognóstico bloqueado: jogo não está em pré-jogo futuro ou data inválida");
 if(!hasForm&&!hasHistoricalStrength)dataQuality.push("Forma recente insuficiente e sem histórico confirmado elegível");
 if(hasHistoricalStrength)dataQuality.push(`Modelo ajustado à força dos adversários e à recência com ${match.historicalMatches} resultados confirmados anteriores da liga; ${match.historicalHomeMatches??"≥3"} jogos da equipa da casa e ${match.historicalAwayMatches??"≥3"} da visitante.`);
 if(match.modelSource!=="historical-strength"&&hasForm)dataQuality.push("Modelo baseado em forma recente; sem histórico confirmado suficiente para estimar força ofensiva/defensiva.");
 if(!validDistribution(match.modelRaw))dataQuality.push("Distribuição do modelo inválida ou ausente");
 if(!match.odds)dataQuality.push("Odds 1X2 completas não fornecidas pela ESPN");
 const implied=match.odds&&validOdds(match.odds.home)&&validOdds(match.odds.draw)&&validOdds(match.odds.away)?{home:1/match.odds.home,draw:1/match.odds.draw,away:1/match.odds.away}:null;
 const sum=implied?implied.home+implied.draw+implied.away:0;
 const plausibleOverround=sum>=1&&sum<=1.18;
 const fair=implied&&plausibleOverround?{home:implied.home/sum,draw:implied.draw/sum,away:implied.away/sum}:null;
 if(implied&&!plausibleOverround)dataQuality.push(sum<1?"Odds com margem negativa/anómala; comparação bloqueada":"Margem da casa superior a 18%; comparação bloqueada");
 const confidenceEvidence=forecastAvailable&&hasHistoricalStrength&&match.historicalMatches>=30&&formHome>=3&&formAway>=3&&Boolean(fair)&&marketAudit.status==="coherent";
 if(forecastAvailable&&!confidenceEvidence)dataQuality.push("Confiança limitada: só será moderada com pelo menos 30 jogos históricos confirmados, forma mínima, odds completas plausíveis e mercados coerentes.");
 const evaluated=fair&&probabilities?outcomes.map(o=>({...o,edge:o.probability-fair[o.key],ev:o.odds?o.probability*o.odds-1:null})).sort((a,b)=>b.edge-a.edge):[];
 const best=evaluated[0],value=Boolean(best&&best.edge>=0.03&&best.ev!==null&&best.ev>=0.02&&confidenceEvidence);
 const marketSpecialists=specialistFindings(match,forecastAvailable);
 const findings:AgentFinding[]=[
  {agent:"Forma e contexto",status:hasUsableTeamData?"executed":"blocked",summary:hasHistoricalStrength?`Força ofensiva/defensiva ajustada à qualidade dos adversários e ao tempo, com ${match.historicalMatches} resultados confirmados anteriores da liga.`:hasForm?`Forma ESPN analisada: ${formHome} registos casa e ${formAway} fora.`:"Sem forma recente nem histórico confirmado suficiente."},
  {agent:"Modelo de golos",status:forecastAvailable?"executed":"blocked",summary:forecastAvailable?`Poisson/Dixon–Coles (${hasHistoricalStrength?"força histórica":"forma recente"}): ${pct(probabilities!.home)} casa, ${pct(probabilities!.draw)} empate, ${pct(probabilities!.away)} fora.`:"Sem dados suficientes para sustentar probabilidades."},
  {agent:"Mercado e preços",status:fair?"executed":"waiting",summary:fair?`Probabilidades de mercado sem margem: ${pct(fair.home)} / ${pct(fair.draw)} / ${pct(fair.away)}.`:"A aguardar odds 1X2 completas; sem cálculo de valor."},
  {agent:"Risco e decisão",status:"executed",summary:value?"Vantagem do modelo e retorno esperado ultrapassam os limiares mínimos.":"Sem vantagem demonstrada suficiente; não recomendar aposta."},
  {agent:"Tática e alinhamentos",status:"waiting",summary:"Escalações e métricas táticas verificadas não disponíveis no feed atual."},
  {agent:"Jogadores e disponibilidade",status:"waiting",summary:"Lesões e suspensões confirmadas não disponíveis no feed atual."},
  {agent:"Ritmo e estado live",status:match.phase==="in"?"waiting":"blocked",summary:match.phase==="in"?"Aguardar estatísticas live detalhadas para atualizar o cenário.":"Não aplicável antes do início ou após o jogo."},
  {agent:"Aprendizagem e validação",status:"waiting",summary:"Sem calibração publicada suficiente; registo histórico não equivale a treino autónomo."}
 ];
 return {
  matchId:match.id,match:`${match.home} vs ${match.away}`,league:match.league,kickoff:match.kickoff,
  modelSource:hasHistoricalStrength?"historical-strength":"recent-form",historicalMatches:hasHistoricalStrength?match.historicalMatches:0,
  forecastAvailable,probabilities,topPick:top?{label:top.label,probability:top.probability}:null,
  confidence:confidenceEvidence?"moderada":"baixa",dataQuality,findings,marketSpecialists,marketAudit,
  market:{fairHome:fair?.home??null,fairDraw:fair?.draw??null,fairAway:fair?.away??null,bestEdge:best?.edge??null,bestSelection:best?.label??null,expectedReturn:best?.ev??null},
  decision:value?"valor potencial":fair&&forecastAvailable?"observar":"sem aposta",
  activeModules:findings.filter(x=>x.status==="executed").length+marketSpecialists.filter(x=>x.status==="executed").length
 };
}
export function runAgentsForBoard(matches:MatchView[]):MatchAgentReport[]{return matches.filter(m=>m.phase==="pre").map(runMatchAgents);}
