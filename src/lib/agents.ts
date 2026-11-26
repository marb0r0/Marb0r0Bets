import { AUTONOMOUS_RUNTIME_SPECS } from "./autonomous-agents.ts";

export type AgentPhase = "pregame" | "first-half" | "halftime" | "second-half" | "late-game" | "extra-time" | "post-match" | "cross-phase";
export type AgentDefinition = { id:string; name:string; phase:AgentPhase; phaseName:string; supervisor:string; family:string; responsibility:string; level:"specialist"; status:"catalogued"; requires:string[]; method:string; };
const PHASES = [{"id":"pregame","name":"Pré-jogo","supervisor":"Supervisor Pré-jogo","description":"Contexto, equipas, onzes iniciais, tática e preços antes do apito inicial."},{"id":"first-half","name":"Primeira parte","supervisor":"Supervisor 1.ª Parte","description":"Ritmo, pressão, oportunidades e mercados da primeira parte."},{"id":"halftime","name":"Intervalo","supervisor":"Supervisor Intervalo","description":"Reavaliação do plano, substituições e cenário para a segunda parte."},{"id":"second-half","name":"Segunda parte","supervisor":"Supervisor 2.ª Parte","description":"Alterações táticas, fadiga, urgência do resultado e produção ofensiva."},{"id":"late-game","name":"Fase final","supervisor":"Supervisor Fase Final","description":"Gestão de vantagem, risco de empate, descontos e cenários tardios."},{"id":"extra-time","name":"Prolongamento e penáltis","supervisor":"Supervisor Desempate","description":"Apenas em competições com prolongamento e desempate; requer dados próprios."},{"id":"post-match","name":"Pós-jogo","supervisor":"Supervisor Pós-jogo","description":"Reconciliação dos prognósticos, avaliação de erro e aprendizagem."},{"id":"cross-phase","name":"Coordenação transversal","supervisor":"Supervisor de Risco e Consenso","description":"Qualidade de dados, mercados, risco, validação e coordenação entre fases."}] as const;
const ROLE_FAMILIES = [["Rating de força contextual","Forma recente","Desempenho casa/fora","Força do calendário","Descanso e recuperação","Viagens e fuso horário","Motivação competitiva","Rotação provável","Continuidade do onze","Histórico treinador","Confrontos contextualizados","Estabilidade defensiva","Produção ofensiva","Disciplina e cartões","Contexto de classificação"],["Modelo probabilístico de golos","xG da equipa da casa","xG da equipa visitante","Poisson independente","Correção Dixon-Coles","Distribuição de resultados","Golos na primeira parte","Golos na segunda parte","Over 0.5 e 1.5","Over 2.5 e 3.5","Under 1.5 e 2.5","Ambas marcam","Clean sheet","Equipa marca primeiro","Intervalos de golos"],["Estrutura tática base","Estrutura defensiva","Pressão alta","Bloco baixo","Transições ofensivas","Transições defensivas","Jogo pelos corredores","Bolas paradas ofensivas","Bolas paradas defensivas","Duelos aéreos","Progressão central","Amplitude e cruzamentos","Marcação individual","Adaptação ao adversário","Substituições táticas"],["Probabilidade de mercado sem margem","Probabilidade implícita","Margem da casa","Odd justa","Valor esperado","Movimento de odds","Abertura vs fecho","Dispersão entre operadores","Liquidez e limites","Handicap asiático","Dupla possibilidade","Empate anula","Mercados de golos","Mercados de equipa","Deteção de preço anómalo"],["Impacto do plantel disponível","Lesões confirmadas","Suspensões","Onze provável","Guarda-redes","Centrais","Laterais","Médios defensivos","Médios criativos","Extremos","Avançados","Substitutos impactantes","Minutos acumulados","Risco de fadiga","Batalhas individuais"],["Monitorização do estado do jogo","Relógio e período","Posse contextualizada","Remates e enquadramento","xG live observado","Ataques perigosos","Pressão territorial","Cantos e livres","Cartões e expulsões","Substituições efetuadas","Momentum por janelas","Estado do marcador","Tempo útil e descontos","Ritmo após golo","Risco de quebra física"],["Auditoria de risco da previsão","Qualidade da amostra","Dados em falta","Deteção de anomalias","Incerteza do modelo","Conflito entre modelos","Correlação entre sinais","Limite de exposição","Kelly fracionado simulado","Risco de cauda","Sensibilidade da odd","Critério de não aposta","Controlo de múltiplas","Limite por competição","Auditoria de decisão"],["Reconciliação e aprendizagem","Registo pré-jogo","Registo por fase live","Brier Score 1X2","Log Loss 1X2","Calibração por bins","Calibração por liga","Calibração por mercado","Validação walk-forward","Deteção de drift","Comparação com baseline","Comparação com closing line","Ajuste de pesos","Teste de estabilidade","Relatório pós-jogo"]] as const;
const REQUIRED_BY_FAMILY:Record<string,string[]> = {
 "Forma e contexto":["fixtures","recent-form","team-context"],
 "Modelo de golos":["scores","expected-goals-or-proxies"],
 "Tática e alinhamentos":["lineups","team-statistics"],
 "Mercados e preços":["timestamped-odds","market-rules"],
 "Jogadores e disponibilidade":["confirmed-lineups","player-availability"],
 "Ritmo e estado live":["live-clock","live-score","live-statistics"],
 "Risco e decisão":["forecast-provenance","market-prices","data-quality"],
 "Aprendizagem e validação":["timestamped-forecasts","final-results","sample-size"]
};
const METHOD_BY_FAMILY:Record<string,string> = {
 "Forma e contexto":"Análise contextual com ponderação temporal; sem inferir dados ausentes.",
 "Modelo de golos":"Modelo probabilístico de golos; validação fora da amostra obrigatória.",
 "Tática e alinhamentos":"Regras táticas condicionadas à disponibilidade de alinhamentos e estatísticas.",
 "Mercados e preços":"Conversão de odds, remoção da margem e comparação temporal de preços.",
 "Jogadores e disponibilidade":"Avaliação apenas com informação confirmada e proveniência identificada.",
 "Ritmo e estado live":"Atualização condicionada ao minuto, marcador e estatísticas live disponíveis.",
 "Risco e decisão":"Controlo de incerteza, exposição e correlação; pode recomendar não emitir prognóstico.",
 "Aprendizagem e validação":"Avaliação walk-forward; atualização apenas após resultados reconciliados."
};
export const AGENT_PHASES = PHASES;
export const AGENT_REGISTRY:AgentDefinition[] = PHASES.flatMap((phase,phaseIndex) =>
 Array.from({length:15},(_,slot) => {
  const globalIndex=slot*8+phaseIndex;
  const familyIndex=Math.floor(globalIndex/15);
  const roleIndex=globalIndex%15;
  const family=familyName(familyIndex);
  const role=ROLE_FAMILIES[familyIndex][roleIndex];
  return {
   id:phase.id+"-"+String(slot+1).padStart(2,"0"),
   name:role,
   phase:phase.id as AgentPhase,
   phaseName:phase.name,
   supervisor:phase.supervisor,
   family,
   responsibility:role+" durante "+phase.name.toLowerCase()+".",
   level:"specialist" as const,
   status:"catalogued" as const,
   requires:REQUIRED_BY_FAMILY[family] ?? ["verified-match-data"],
   method:METHOD_BY_FAMILY[family] ?? "Análise especializada condicionada aos dados disponíveis."
  };
 })
);
export const AGENT_COUNT = AGENT_REGISTRY.length;
export function agentsForPhase(phase:AgentPhase):AgentDefinition[] {
 return AGENT_REGISTRY.filter(agent=>agent.phase===phase);
}
export function phaseSupervisorCount():number {
 return AGENT_PHASES.length;
}
function familyName(index:number):string {
 return ["Forma e contexto","Modelo de golos","Tática e alinhamentos","Mercados e preços","Jogadores e disponibilidade","Ritmo e estado live","Risco e decisão","Aprendizagem e validação"][index];
}

export type AgentScore = { observations:number; brierSum:number; logLossSum:number; correct:number; updatedAt:string };
export function emptyAgentScore():AgentScore {
 return {observations:0,brierSum:0,logLossSum:0,correct:0,updatedAt:""};
}
/** Update only after a forecast made before the event has been matched to a verified final result. */
export function updateAgentScore(previous:AgentScore,probabilities:[number,number,number],outcome:0|1|2):AgentScore {
 if(probabilities.some(p=>!Number.isFinite(p)||p<0||p>1)||Math.abs(probabilities.reduce((a,b)=>a+b,0)-1)>0.01) return previous;
 const target:[number,number,number]=[0,1,2].map(i=>i===outcome?1:0) as [number,number,number];
 const brier=probabilities.reduce((sum,p,i)=>sum+(p-target[i])**2,0);
 const logLoss=-Math.log(Math.max(1e-6,probabilities[outcome]));
 return {observations:previous.observations+1,brierSum:previous.brierSum+brier,logLossSum:previous.logLossSum+logLoss,correct:previous.correct+(outcome===probabilities.indexOf(Math.max(...probabilities))?1:0),updatedAt:new Date().toISOString()};
}
export function agentScoreSummary(score:AgentScore) {
 return {observations:score.observations,brier:score.observations?score.brierSum/score.observations:null,logLoss:score.observations?score.logLossSum/score.observations:null,accuracy:score.observations?score.correct/score.observations:null};
}



/** Runtime implementations are separate from the 120-entry capability catalogue. */
export type RuntimeAgentDefinition = {
  id: string;
  name: string;
  phase: "pregame" | "live";
  source:
    | "src/lib/agent-engine.ts"
    | "src/lib/evolution-agents.ts"
    | "src/lib/autonomous-agents.ts";
  execution: "conditional";
};

export const RUNTIME_AGENT_REGISTRY: RuntimeAgentDefinition[] = [
  { id: "hist-strength", name: "Força Histórica Dixon–Coles", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "weighted-form", name: "Forma Ponderada (PPG)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "xg-diff", name: "Diferencial xG (Ataque/Defesa)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "fair-market", name: "Mercado Justo (Sem Margem)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "log-pool", name: "Consenso Log-Pool (Modelo+Mercado)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "ev-kelly", name: "Valor Esperado (+EV & Kelly)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "standings", name: "Classificação Oficial (Tabela)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "last-five-goals", name: "Golos Reais (Últimos 5)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "line-steam", name: "Movimento de Linha (Steam)", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "availability", name: "Plantel e Baixas Médicas", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "coherence-entropy", name: "Coerência & Entropia 1X2", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "calibration-audit", name: "Auditoria & Calibração", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "evo-elo", name: "Elo Dinâmico (Margem & Casa)", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-zip-weibull", name: "ZIP & Ritmo Weibull", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-finishing-regression", name: "Regressão de Finalização", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-rest-fatigue", name: "Fadiga <72h & Descanso", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-shin", name: "Shin Sem Viés Favorito–Zebra", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-weather", name: "Clima & Relvado", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-motivation", name: "Motivação de Tabela", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-context-special", name: "H2H 24m / Dérbi / 2.ª Mão", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "evo-lineup-bench", name: "Onze Oficial & Banco", phase: "pregame", source: "src/lib/evolution-agents.ts", execution: "conditional" },
  { id: "goals-totals-master", name: "Mestre de Totais & Ritmo de Golos", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "btts-clean-sheet", name: "Especialista BTTS & Baliza Inviolada", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "handicap-dnb-specialist", name: "Especialista Handicap Asiático & DNB", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "market-efficiency-clv", name: "Eficiência de Mercado, O/U & CLV", phase: "pregame", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-prior", name: "Prior Pré-Jogo (Dixon–Coles)", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-xg-pace", name: "Ritmo Ofensivo Live (xG / Remates)", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-pressure", name: "Pressão Territorial & Cantos", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-gamestate", name: "Estado do Marcador & Prob. 1X2", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-discipline", name: "Disciplina & Risco 2.º Amarelo", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-tactics-subs", name: "Substituições Táticas & Banco", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-next-goal", name: "Modelo de Próximo Golo (Hazard)", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-integrity-var", name: "Auditoria VAR & Telemetria Live", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-shots-efficiency", name: "Eficiência de Remates & Perigo Real", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-goals-window", name: "Especialista de Totais & Janela de Golos", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-setpiece-corners", name: "Bolas Paradas & Pressão de Cantos", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  { id: "live-btts-cleansheet", name: "Especialista Live BTTS & Baliza a Zeros", phase: "live", source: "src/lib/agent-engine.ts", execution: "conditional" },
  ...AUTONOMOUS_RUNTIME_SPECS.map(({ id, name, phase, source, execution }) => ({
    id,
    name,
    phase,
    source,
    execution,
  })),
];

export const RUNTIME_AGENT_COUNT = RUNTIME_AGENT_REGISTRY.length;
export const RUNTIME_PREGAME_COUNT = RUNTIME_AGENT_REGISTRY.filter(
  (agent) => agent.phase === "pregame"
).length;
export const RUNTIME_LIVE_COUNT = RUNTIME_AGENT_REGISTRY.filter(
  (agent) => agent.phase === "live"
).length;

export function auditRuntimeAgents() {
  const ids = RUNTIME_AGENT_REGISTRY.map((agent) => agent.id);
  return {
    total: RUNTIME_AGENT_REGISTRY.length,
    pregame: RUNTIME_AGENT_REGISTRY.filter((agent) => agent.phase === "pregame").length,
    live: RUNTIME_AGENT_REGISTRY.filter((agent) => agent.phase === "live").length,
    duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index),
    conditionalExecution: RUNTIME_AGENT_REGISTRY.every((agent) => agent.execution === "conditional"),
  };
}

/**
 * Structural audit of the catalogue. These 120 entries describe intended
 * capabilities; they are not evidence that 120 independent runtime agents execute.
 */
export type AgentCatalogAudit = {
  total: number;
  phaseCount: number;
  phasesWithExpectedCount: boolean;
  duplicateIds: string[];
  familyLabelsUsedAsAgentNames: string[];
  statusCounts: Record<AgentDefinition["status"], number>;
};

export function auditAgentCatalog(): AgentCatalogAudit {
  const ids = AGENT_REGISTRY.map((agent) => agent.id);
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  const familyLabelsUsedAsAgentNames = AGENT_REGISTRY
    .filter((agent) => agent.name === agent.family)
    .map((agent) => agent.id);
  const statusCounts: Record<AgentDefinition["status"], number> = {
    catalogued: AGENT_REGISTRY.filter((agent) => agent.status === "catalogued").length,
  };
  return {
    total: AGENT_REGISTRY.length,
    phaseCount: AGENT_PHASES.length,
    phasesWithExpectedCount: AGENT_PHASES.every(
      (phase) => AGENT_REGISTRY.filter((agent) => agent.phase === phase.id).length === 15,
    ),
    duplicateIds,
    familyLabelsUsedAsAgentNames,
    statusCounts,
  };
}
