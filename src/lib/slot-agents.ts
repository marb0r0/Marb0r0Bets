import {
  computeRolloverAnalysis,
  computeSessionZScore,
  computeSlotBonusForecast,
  computeSlotBonusMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
  type SlotBonusForecast,
  type SlotEntry,
  type SlotProbabilityBreakdown,
  type SlotRankingStrategy,
  type SlotRolloverAnalysis,
  type SlotSessionStats,
  type SlotVolatility,
} from "./betclic-slots.ts";

export type SlotAgentFamily =
  | "Matemática RTP & Margem"
  | "Probabilidade & Cadência"
  | "Gestão de Banca & Sobrevivência"
  | "Volatilidade & Cauda"
  | "Rollover & EV Casino"
  | "Telemetria & Sessão Real"
  | "Certeza Estatística & Bayes"
  | "Janela Temporal & Ritmo SRIJ"
  | "Estúdios & Mecânicas PT"
  | "Proteção Anti-Seca & P90/P95"
  | "Sazonal Natal & Campanhas"
  | "Auditoria SRIJ & Consenso"
  | "Relógio de Chegada & Janela Horária"
  | "Estado do Ciclo & Progressão até Bónus"
  | "Previsão Quantidade de Bónus (Poisson)"
  | "Retorno & Qualidade do Bónus";

export type SlotAgentDefinition = {
  id: string;
  number: number;
  name: string;
  family: SlotAgentFamily;
  specialty: string;
  weight: number;
};

export type SlotAgentVote = {
  agent: SlotAgentDefinition;
  active: boolean;
  votedSlotId: string | null;
  votedSlotName: string;
  confidencePct: number;
  score: number;
  rationale: string;
};

export type SlotCouncilRankedItem = {
  rank: number;
  slot: SlotEntry;
  effectiveRtp: number;
  metrics: SlotProbabilityBreakdown;
  forecast: SlotBonusForecast;
  rollover: SlotRolloverAnalysis;
  session: SlotSessionStats | null;
  consensusScore: number; // 0..100
  voteCount: number; // direct #1 votes from the active agents
  supportPct: number; // direct share 0..100
  certaintyPct: number; // 0..100 probability & convergence certainty
  familyMajorityCount: number; // out of 16 specialist families selecting this slot #1
  topSupportingAgents: string[];
  verdictLabel: string;
  reason: string;
};

export type SlotAgentFamilySummary = {
  family: SlotAgentFamily;
  agentCount: number;
  activeCount: number;
  topSlotId: string;
  topSlotName: string;
  avgConfidencePct: number;
  agreementPct: number;
};

export type SlotAgentCouncilResult = {
  computedAtIso: string;
  strategy: SlotRankingStrategy;
  totalAgents: number;
  activeVotingAgents: number;
  abstainingAgents: number;
  certaintyIndexPct: number;
  councilConsensusMargin: number;
  votes: SlotAgentVote[];
  familySummaries: SlotAgentFamilySummary[];
  ranking: SlotCouncilRankedItem[];
  topPick: SlotCouncilRankedItem | null;
};

const FAMILY_SPECS: Array<{
  family: SlotAgentFamily;
  agents: Array<{ name: string; specialty: string; weight: number }>;
}> = [
  {
    family: "Matemática RTP & Margem",
    agents: [
      { name: "Auditor RTP Betclic (i)", specialty: "RTP efetivo ativo na sala Betclic PT", weight: 1.25 },
      { name: "Analista Margem da Casa", specialty: "Minimização de house edge por euro apostado", weight: 1.2 },
      { name: "Comparador Perfis Estúdio", specialty: "Diferencial entre perfil máximo e reduzido", weight: 1.0 },
      { name: "Índice Retenção Base", specialty: "Reciclagem de banca no jogo base entre bónus", weight: 1.1 },
      { name: "Rácio Base vs Bónus", specialty: "Peso dos prémios pequenos na sobrevivência", weight: 1.0 },
      { name: "Detector RTP Degradado", specialty: "Penaliza configurações abaixo de 95,5%", weight: 1.15 },
      { name: "Eficiência de Custo/Spin", specialty: "Retorno esperado ajustado ao custo real do spin", weight: 1.05 },
      { name: "Equilíbrio RTP/Frequência", specialty: "Cruzamento harmónico entre RTP e entrada em bónus", weight: 1.2 },
    ],
  },
  {
    family: "Probabilidade & Cadência",
    agents: [
      { name: "Modelo Geométrico Spin", specialty: "Probabilidade exata P(bónus) por jogada isolada", weight: 1.3 },
      { name: "Frequência Free Spins", specialty: "Prioriza rondas grátis puras face a respins curtos", weight: 1.15 },
      { name: "Avaliador Ante Bet", specialty: "Eficiência do multiplicador +25% custo / 2x bónus", weight: 1.1 },
      { name: "Janela Curta 25 Spins", specialty: "Probabilidade acumulada nos próximos 25 spins", weight: 1.05 },
      { name: "Janela Média 50 Spins", specialty: "Probabilidade acumulada nos próximos 50 spins", weight: 1.1 },
      { name: "Janela Longa 100 Spins", specialty: "Probabilidade acumulada aos 100 spins", weight: 1.0 },
      { name: "Meta 75% de Entrada", specialty: "Menos spins necessários para atingir 75% de chance", weight: 1.15 },
      { name: "Cronómetro Cadência SRIJ", specialty: "Espera média em minutos ao ritmo de jogo legal PT", weight: 1.1 },
    ],
  },
  {
    family: "Gestão de Banca & Sobrevivência",
    agents: [
      { name: "Sobrevivência Banca (€)", specialty: "Probabilidade real de ver bónus com o orçamento ativo", weight: 1.35 },
      { name: "Cobertura Meta 50%", specialty: "Quantas vezes a banca cobre a mediana até ao bónus", weight: 1.2 },
      { name: "Guardião Anti-Bust", specialty: "Evita queimar orçamento antes da janela estatística", weight: 1.2 },
      { name: "Ajuste Stake/Orçamento", specialty: "Rácio saudável entre aposta por spin e saldo", weight: 1.1 },
      { name: "Resiliência Séries Secas", specialty: "Tolerância ao percentil 90 de espera sem bónus", weight: 1.05 },
      { name: "Eficiência Euro-por-Bónus", specialty: "Orçamento necessário por cada bónus esperado", weight: 1.15 },
      { name: "Fator Amortecedor Hit%", specialty: "Frequência de acerto para travar sangria de saldo", weight: 1.1 },
      { name: "Critério Sessão Segura", specialty: "Combina hit-rate elevado com RTP sólido", weight: 1.15 },
    ],
  },
  {
    family: "Volatilidade & Cauda",
    agents: [
      { name: "Classificador Volatilidade", specialty: "Adequação do risco da slot ao perfil escolhido", weight: 1.1 },
      { name: "Analista Max Win", specialty: "Potencial multiplicador máximo (500x a 300.000x)", weight: 1.15 },
      { name: "Curtose & Cauda Longa", specialty: "Valor em prémios extremos vs frequência constante", weight: 1.0 },
      { name: "Controlo de Drawdown", specialty: "Reduz exposição a variância extrema com banca curta", weight: 1.15 },
      { name: "Suavidade da Curva", specialty: "Estabilidade dos retornos em sessões abaixo de 150 sp", weight: 1.05 },
      { name: "Potencial Multiplicador", specialty: "Mecânicas acumulativas de tumbles e wilds", weight: 1.0 },
      { name: "Filtro Extrema Megaways", specialty: "Exige banca profunda para volatilidade extrema", weight: 1.05 },
      { name: "Rácio Risco / Recompensa", specialty: "Equilíbrio entre teto máximo e taxa de entrada", weight: 1.2 },
    ],
  },
  {
    family: "Rollover & EV Casino",
    agents: [
      { name: "Calculadora EV Rollover", specialty: "EV líquido estimado em bónus de depósito Betclic", weight: 1.2 },
      { name: "Minimização Perda Rollover", specialty: "Menor perda teórica após volume obrigatório", weight: 1.15 },
      { name: "Velocidade Desbloqueio", specialty: "Consistência de saldo durante wagering elevado", weight: 1.05 },
      { name: "Contribuição 100% Slots", specialty: "Adequação a termos padrão 25x da Betclic", weight: 1.0 },
      { name: "Retorno por Milhar Spins", specialty: "Projeção de perda média por 1.000 jogadas", weight: 1.1 },
      { name: "Filtro Baixo Risco Rollover", specialty: "Combina RTP máximo e volatilidade baixa/média", weight: 1.15 },
      { name: "Densidade Bónus/Hora", specialty: "Bónus esperados e custo teórico por hora SRIJ", weight: 1.05 },
      { name: "Otimizador Bónus Promo", specialty: "Seleção ideal para preservar bónus promocional", weight: 1.1 },
    ],
  },
  {
    family: "Telemetria & Sessão Real",
    agents: [
      { name: "Auditor Z-Score (σ)", specialty: "Desvio estatístico real das tuas sessões registadas", weight: 1.0 },
      { name: "Taxa Real vs Teórica", specialty: "Compara bónus obtidos contra esperança matemática", weight: 1.0 },
      { name: "Monitor Sequência Seca", specialty: "Acompanha spins desde o último bónus registado", weight: 0.9 },
      { name: "Saldo Pessoal Observado", specialty: "P&L verificado nas tuas sessões na slot", weight: 0.95 },
      { name: "Validador Amostra Real", specialty: "Só pondera desvio empírico com ≥15 spins registados", weight: 0.95 },
      { name: "Preferência Favoritas", specialty: "Integra slots marcadas como prioritárias", weight: 0.85 },
      { name: "Consistência Sessão Curta", specialty: "Comportamento nos primeiros 15 minutos reais", weight: 1.0 },
      { name: "Guardião Independência RNG", specialty: "Impede ilusão do apostador ('estar quente')", weight: 1.1 },
    ],
  },
  {
    family: "Certeza Estatística & Bayes",
    agents: [
      { name: "Auditor Matemática Oficial", specialty: "Prioriza especificações oficiais do estúdio vs trackers", weight: 1.2 },
      { name: "Analista Intervalo Wilson 95%", specialty: "Menor margem de erro no intervalo de confiança a 95%", weight: 1.25 },
      { name: "Calibrador Posterior Bayes", specialty: "Atualiza probabilidade conjugada Beta-Binomial real", weight: 1.2 },
      { name: "Estabilidade Perfil RTP (i)", specialty: "Menor dispersão entre versões configuráveis de RTP", weight: 1.1 },
      { name: "Convergência Meta 95%", specialty: "Rapidez de convergência para 95% de certeza de entrada", weight: 1.15 },
      { name: "Consistência Base vs Bónus", specialty: "Menos ruído estatístico graças a hit-rate sólido", weight: 1.05 },
      { name: "Índice Certeza Global", specialty: "Pontuação composta de fiabilidade matemática 0–100", weight: 1.25 },
      { name: "Supervisor Margem de Erro", specialty: "Penaliza títulos com baixa previsibilidade de curto prazo", weight: 1.15 },
    ],
  },
  {
    family: "Janela Temporal & Ritmo SRIJ",
    agents: [
      { name: "Especialista Próx. 60s", specialty: "Maior probabilidade acumulada nos próximos 60 segundos", weight: 1.05 },
      { name: "Especialista Próx. 5 min", specialty: "Maior chance de entrada nos próximos 5 minutos", weight: 1.15 },
      { name: "Especialista Sessão 15 min", specialty: "Probabilidade acumulada numa sessão curta de 15 min", weight: 1.15 },
      { name: "Densidade Horária Bónus", specialty: "Mais rondas bónus esperadas por cada 60 minutos", weight: 1.1 },
      { name: "Controlo Custo/Hora SRIJ", specialty: "Menor perda teórica em €/hora ao ritmo configurado", weight: 1.15 },
      { name: "Janela Longa 200 Spins", specialty: "Estabilidade estatística aos 200 spins seguidos", weight: 1.05 },
      { name: "Sincronizador Ao Segundo", specialty: "Progresso da janela ativa no relógio ao segundo", weight: 1.05 },
      { name: "Eficiência Bónus por Euro/h", specialty: "Rácio entre bónus por hora e custo teórico horário", weight: 1.2 },
    ],
  },
  {
    family: "Estúdios & Mecânicas PT",
    agents: [
      { name: "Especialista Alta RTP Estúdio", specialty: "Destaca títulos ≥96,8% (Relax/Thunderkick/BTG/NetEnt)", weight: 1.2 },
      { name: "Analista Pragmatic Ante Bet", specialty: "Avalia vantagem real da Aposta Ante em Pragmatic", weight: 1.05 },
      { name: "Avaliador Megaways & Cascatas", specialty: "Combina cascatas base com multiplicadores progressivos", weight: 1.0 },
      { name: "Filtro Hold & Win / Respins", specialty: "Separa mecânicas de recolha de Free Spins clássicas", weight: 1.0 },
      { name: "Curador Alta Variância PT", specialty: "Seleciona Nolimit/Hacksaw/Push quando há banca", weight: 1.0 },
      { name: "Analista Clássicos Defensivos", specialty: "Âncoras de baixa volatilidade Amusnet e NetEnt", weight: 1.05 },
      { name: "Avaliador Dupla Via Bónus", specialty: "Slots com dois gatilhos distintos (Pick + Free Spins)", weight: 1.1 },
      { name: "Equilibrador Cross-Estúdio", specialty: "Evita viés para um único fornecedor na decisão", weight: 1.1 },
    ],
  },
  {
    family: "Proteção Anti-Seca & P90/P95",
    agents: [
      { name: "Stress-Test P90 Spins", specialty: "Banca aguenta até ao percentil 90 de espera sem bónus", weight: 1.2 },
      { name: "Stress-Test P95 Pior Caso", specialty: "Sobrevivência extrema mesmo com azar no percentil 95", weight: 1.2 },
      { name: "Amortecedor Hit-Rate ≥28%", specialty: "Acerto base frequente reduz erosão de banca", weight: 1.1 },
      { name: "Rácio Banca / P90", specialty: "Margem de manobra acima da espera longa típica", weight: 1.15 },
      { name: "Barreira Anti-Sangria Extrema", specialty: "Protege bancas ≤€50 de séries secas destrutivas", weight: 1.15 },
      { name: "Meta Rápida 25% Entrada", specialty: "Quantos spins exige para atingir 25% de chance inicial", weight: 1.05 },
      { name: "Sustentabilidade Multi-Bónus", specialty: "Capacidade do orçamento alcançar ≥2 bónus na sessão", weight: 1.1 },
      { name: "Guardião Orçamento Mínimo", specialty: "Avalia probabilidade mínima sem contar com retorno base", weight: 1.15 },
    ],
  },
  {
    family: "Sazonal Natal & Campanhas",
    agents: [
      { name: "Auditor Matemática Natal", specialty: "Compara matemática real das slots de Natal Betclic", weight: 1.05 },
      { name: "Comparador Natal vs Original", specialty: "Identifica edições festivas com RTP/cadência igual ou superior", weight: 1.05 },
      { name: "Curador Free Spins Natal", specialty: "Prioriza rondas grátis puras nas edições de dezembro", weight: 1.0 },
      { name: "Banca Segura Dezembro", specialty: "Equilíbrio festivo com menor risco de drawdown", weight: 1.05 },
      { name: "Caçador Teto Natalício", specialty: "Potencial alto em versões Xmas 1000 / Megaways", weight: 0.95 },
      { name: "Avaliador Ante Bet Natal", specialty: "Eficiência de Aposta Ante em edições de Natal", weight: 1.0 },
      { name: "Rollover Campanhas Natal", specialty: "Melhor EV para desbloquear ofertas festivas", weight: 1.05 },
      { name: "Supervisor Seleção Sazonal", specialty: "Garante zero viés ilusório em títulos sazonais", weight: 1.1 },
    ],
  },
  {
    family: "Auditoria SRIJ & Consenso",
    agents: [
      { name: "Selo RNG Certificado SRIJ", specialty: "Garante exclusão de falsos sinais horários", weight: 1.15 },
      { name: "Verificador Catálogo PT", specialty: "Títulos ativos de estúdios licenciados em Portugal", weight: 1.05 },
      { name: "Anti-Falácia Horária", specialty: "Mantém probabilidades imunes à hora do relógio", weight: 1.1 },
      { name: "Consenso Cross-Família", specialty: "Pondera convergência entre RTP, Bónus, Banca e Certeza", weight: 1.3 },
      { name: "Filtro Mecânica Real", specialty: "Distingue Free Spins completos de respins rápidos", weight: 1.05 },
      { name: "Validador Dados Estúdio", specialty: "Dá confiança extra a matemática oficial de estúdio", weight: 1.1 },
      { name: "Desempate Ao Segundo", specialty: "Resolve empates pelo ritmo ativo e janela de spins", weight: 1.1 },
      { name: "Supervisor Decisão Final", specialty: "Valida a escolha #1 mais certeira e defensável agora", weight: 1.35 },
    ],
  },
  {
    family: "Relógio de Chegada & Janela Horária",
    agents: [
      { name: "Cronometrista Mediana 50%", specialty: "Menor tempo até à hora de 50% de probabilidade", weight: 1.15 },
      { name: "Projetor Hora Média E[T]", specialty: "Menor espera média no relógio de Lisboa", weight: 1.15 },
      { name: "Caçador Janela 10 Minutos", specialty: "Maior chance de entrada nos próximos 10 minutos", weight: 1.1 },
      { name: "Caçador Janela 30 Minutos", specialty: "Convergência sólida nos próximos 30 minutos", weight: 1.1 },
      { name: "Filtro Fecho 75% Rápido", specialty: "Janela 50%–75% mais estreita no relógio", weight: 1.1 },
      { name: "Teto Horário P90 Seguro", specialty: "Menor espera até ao percentil 90 de segurança", weight: 1.15 },
      { name: "Eficiência Minuto-por-Bónus", specialty: "Relação ótima entre ritmo SRIJ e janela horária", weight: 1.1 },
      { name: "Supervisor Janela Horária", specialty: "Consenso entre janela 10m, mediana 50% e RTP", weight: 1.2 },
    ],
  },
  {
    family: "Estado do Ciclo & Progressão até Bónus",
    agents: [
      { name: "Analista Progresso do Ciclo", specialty: "Avalia o avanço atual face à média esperada", weight: 1.05 },
      { name: "Monitor Distância à Meta 75%", specialty: "Menos spins restantes até 75% de chance acumulada", weight: 1.15 },
      { name: "Detector Zona Ativa (50–75%)", specialty: "Equilibra ciclos ativos mantendo rigor RNG", weight: 1.05 },
      { name: "Calibrador Zona Crítica (>75%)", specialty: "Valida cobertura da banca em ciclos longos", weight: 1.1 },
      { name: "Auditoria Ritmo Quente (+σ)", specialty: "Valoriza sessões com frequência empírica positiva", weight: 1.05 },
      { name: "Contador Spins em Falta", specialty: "Menor distância restante até à esperança média", weight: 1.1 },
      { name: "Validador Ciclo vs Banca", specialty: "Confirma banca suficiente para cobrir o ciclo atual", weight: 1.2 },
      { name: "Supervisor Situação do Ciclo", specialty: "Integra estado do ciclo com certeza e RNG i.i.d.", weight: 1.2 },
    ],
  },
  {
    family: "Previsão Quantidade de Bónus (Poisson)",
    agents: [
      { name: "Modelo Poisson λ da Banca", specialty: "Maior número médio esperado λ de bónus na sessão", weight: 1.25 },
      { name: "Caçador Multi-Bónus (≥2)", specialty: "Maior probabilidade Poisson de atingir ≥2 bónus", weight: 1.2 },
      { name: "Especialista Volume (≥3)", specialty: "Maior probabilidade de ≥3 bónus com o orçamento", weight: 1.1 },
      { name: "Escudo Zero-Bónus P(K=0)", specialty: "Minimiza risco estatístico de sair com 0 bónus", weight: 1.25 },
      { name: "Projetor Bónus em 1 Hora", specialty: "Maior volume de entradas esperado em 60 minutos", weight: 1.1 },
      { name: "Projetor Bónus em 2 Horas", specialty: "Sustentabilidade de volume em sessão de 120 min", weight: 1.05 },
      { name: "Densidade Faixa Provável", specialty: "Amplitude útil da faixa P15–P85 de bónus", weight: 1.05 },
      { name: "Supervisor Quantidade Esperada", specialty: "Consenso entre λ na banca, P(≥2) e RTP ativo", weight: 1.25 },
    ],
  },
  {
    family: "Retorno & Qualidade do Bónus",
    agents: [
      { name: "Analista Pool Bónus (% RTP)", specialty: "Avalia parcela do RTP alocada às rondas bónus", weight: 1.05 },
      { name: "Multiplicador Médio Bónus", specialty: "Equilíbrio entre valor médio (x) e frequência", weight: 1.15 },
      { name: "Projeção Retorno Bónus (€)", specialty: "Maior retorno bruto estimado em bónus na sessão", weight: 1.2 },
      { name: "Rácio Retorno / Custo Sessão", specialty: "Eficiência do retorno de bónus face ao orçamento", weight: 1.2 },
      { name: "Curador Qualidade Free Spins", specialty: "Prioriza Free Spins com multiplicador médio sólido", weight: 1.15 },
      { name: "Detector Bónus Micro-Respin", specialty: "Distingue rondas de impacto de respins curtos", weight: 1.1 },
      { name: "Equilíbrio Frequência × Mult.", specialty: "Otimiza produto entre frequência λ e retorno médio", weight: 1.2 },
      { name: "Supervisor Qualidade & Retorno", specialty: "Consenso final entre retorno de bónus, RTP e banca", weight: 1.25 },
    ],
  },
];

export const SLOT_AGENT_DEFINITIONS: SlotAgentDefinition[] = FAMILY_SPECS.flatMap((group, fIdx) =>
  group.agents.map((agent, aIdx) => {
    const number = fIdx * 8 + aIdx + 1;
    return {
      id: `slot-agent-${String(number).padStart(2, "0")}`,
      number,
      name: agent.name,
      family: group.family,
      specialty: agent.specialty,
      weight: agent.weight,
    };
  })
);

const VOLATILITY_LOW_SCORE: Record<SlotVolatility, number> = {
  Baixa: 1.0,
  Média: 0.82,
  "Média-Alta": 0.62,
  Alta: 0.38,
  Extrema: 0.16,
};

type SlotFeatureVector = {
  slot: SlotEntry;
  effectiveRtp: number;
  metrics: SlotProbabilityBreakdown;
  forecast: SlotBonusForecast;
  rollover: SlotRolloverAnalysis;
  session: SlotSessionStats | null;
  rtpNorm: number;
  edgeMinNorm: number;
  baseRetentionNorm: number;
  bonusProbNorm: number;
  posteriorNorm: number;
  freeSpinsBoost: number;
  anteGainNorm: number;
  window25Norm: number;
  window50Norm: number;
  window100Norm: number;
  window200Norm: number;
  window60sNorm: number;
  window5mNorm: number;
  window10mNorm: number;
  window15mNorm: number;
  window30mNorm: number;
  fast25Norm: number;
  fast75Norm: number;
  fast95Norm: number;
  speedSecNorm: number;
  etaMedianFastNorm: number;
  etaSpreadTightNorm: number;
  etaP90FastNorm: number;
  cycleProgressNorm: number;
  cycleRemainingFastNorm: number;
  cycleBankCoverNorm: number;
  poissonLambdaNorm: number;
  poissonGe2Norm: number;
  poissonGe3Norm: number;
  zeroBonusAvoidNorm: number;
  bonusPoolShareNorm: number;
  bonusAvgMultNorm: number;
  bonusReturnEurNorm: number;
  bonusReturnRatioNorm: number;
  hourlyDensityNorm: number;
  hourlyCostSafetyNorm: number;
  budgetProbNorm: number;
  budgetStrictNorm: number;
  coverage50Norm: number;
  coverage90Norm: number;
  hitRateNorm: number;
  maxWinNorm: number;
  volSafetyNorm: number;
  rolloverEvNorm: number;
  liveCadenceNorm: number;
  officialDataNorm: number;
  certaintyNorm: number;
  wilsonTightnessNorm: number;
  isNatal: number;
  isDualTrigger: number;
  isFavorite: number;
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function buildFeatureVector(
  slot: SlotEntry,
  options: {
    anteBetActive: boolean;
    betPerSpin: number;
    sessionBudget: number;
    elapsedSeconds: number;
    spinCadenceSeconds: number;
    effectiveRtp: number;
    session: SlotSessionStats | null;
    isFavorite: boolean;
    nowMs: number;
  }
): SlotFeatureVector {
  const metrics = computeSlotBonusMetrics(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: options.betPerSpin,
    sessionBudget: options.sessionBudget,
    elapsedSeconds: options.elapsedSeconds,
    spinCadenceSeconds: options.spinCadenceSeconds,
    rtpOverride: options.effectiveRtp,
    session: options.session,
  });

  const forecast = computeSlotBonusForecast(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: options.betPerSpin,
    sessionBudget: options.sessionBudget,
    elapsedSeconds: options.elapsedSeconds,
    spinCadenceSeconds: options.spinCadenceSeconds,
    rtpOverride: options.effectiveRtp,
    session: options.session,
    nowMs: options.nowMs,
    metrics,
  });

  const rollover = computeRolloverAnalysis(slot, {
    bonusAmount: 40,
    rolloverMultiplier: 25,
    contributionPct: 100,
    betPerSpin: options.betPerSpin,
    anteBetActive: options.anteBetActive,
    rtpOverride: options.effectiveRtp,
  });

  const rtpNorm = clamp01((options.effectiveRtp - 92.0) / 7.0);
  const edgeMinNorm = clamp01(1 - (100 - options.effectiveRtp) / 8.0);
  const volLow = VOLATILITY_LOW_SCORE[slot.volatility] ?? 0.5;
  const hitRateNorm = clamp01((slot.hitFrequencyPct - 10) / 38);
  const baseRetentionNorm = clamp01(0.55 * volLow + 0.45 * hitRateNorm);

  const probPct = Math.min(8, Math.max(0.18, metrics.perSpinProbability * 100));
  const bonusProbNorm = clamp01(
    (Math.log10(probPct) - Math.log10(0.18)) / (Math.log10(5.5) - Math.log10(0.18))
  );
  const postPct = Math.min(8, Math.max(0.18, metrics.posteriorPerSpinProbability * 100));
  const posteriorNorm = clamp01(
    (Math.log10(postPct) - Math.log10(0.18)) / (Math.log10(5.5) - Math.log10(0.18))
  );

  const freeSpinsBoost = slot.bonusKind === "Feature / Respin" ? 0.48 : 1.0;
  const anteGainNorm = slot.anteBetSupported ? (options.anteBetActive ? 1.0 : 0.72) : 0.4;

  const window25Norm = clamp01(metrics.next25SpinsProbability / 0.55);
  const window50Norm = clamp01(metrics.next50SpinsProbability / 0.78);
  const window100Norm = clamp01(metrics.next100SpinsProbability / 0.94);
  const window200Norm = clamp01(metrics.next200SpinsProbability / 0.99);
  const window60sNorm = clamp01(metrics.next60sProbability / 0.45);
  const window5mNorm = clamp01(metrics.next5mProbability / 0.85);
  const window10mNorm = clamp01(forecast.eta.next10mProbability / 0.94);
  const window15mNorm = clamp01(metrics.next15mProbability / 0.98);
  const window30mNorm = clamp01(forecast.eta.next30mProbability / 0.995);

  const fast25Norm = clamp01(1 - Math.min(180, metrics.spinsFor25Pct) / 185);
  const fast75Norm = clamp01(1 - Math.min(620, metrics.spinsFor75Pct) / 640);
  const fast95Norm = clamp01(1 - Math.min(1350, metrics.spinsFor95Pct) / 1380);
  const speedSecNorm = clamp01(1 - Math.min(1800, metrics.expectedSecondsToBonus) / 1850);
  const etaMedianFastNorm = clamp01(1 - Math.min(1350, forecast.eta.medianEtaSeconds) / 1400);
  const etaSpreadSec = Math.max(0, forecast.eta.likelyWindowEndSeconds - forecast.eta.medianEtaSeconds);
  const etaSpreadTightNorm = clamp01(1 - Math.min(1350, etaSpreadSec) / 1400);
  const etaP90FastNorm = clamp01(1 - Math.min(3600, forecast.eta.p90EtaSeconds) / 3700);

  const cycleProgressNorm = clamp01(Math.min(100, forecast.cycle.cycleProgressPct) / 100);
  const cycleRemainingFastNorm = clamp01(1 - Math.min(500, forecast.cycle.spinsRemainingTo75Pct) / 520);
  const cycleBankCoverNorm = clamp01(
    metrics.budgetEffectiveSpinsWithBase / Math.max(1, forecast.cycle.spinsRemainingTo75Pct + 12)
  );

  const poissonLambdaNorm = clamp01(forecast.quantity.expectedBonusesInBudget / 3.5);
  const poissonGe2Norm = clamp01(forecast.quantity.probAtLeast2Bonuses);
  const poissonGe3Norm = clamp01(forecast.quantity.probAtLeast3Bonuses);
  const zeroBonusAvoidNorm = clamp01(1 - forecast.quantity.probZeroBonuses);

  const bonusAvgMultNorm = clamp01((forecast.quantity.estimatedBonusAvgMult - 15) / 160);
  const bonusPoolShareNorm = clamp01((1 - volLow) * 0.45 + bonusAvgMultNorm * 0.55);
  const bonusReturnEurNorm = clamp01(
    forecast.quantity.estimatedBonusTotalEur / Math.max(1, options.sessionBudget * 1.45)
  );
  const bonusReturnRatioNorm = clamp01(
    forecast.quantity.estimatedBonusTotalEur / Math.max(1, options.sessionBudget)
  );

  const hourlyDensityNorm = clamp01(metrics.expectedBonusesPerHour / 22);
  const hourlyCostSafetyNorm = clamp01(1 - Math.min(45, metrics.expectedHourlyLossEur) / 48);

  const budgetProbNorm = clamp01(metrics.budgetBonusWithBaseProbability);
  const budgetStrictNorm = clamp01(metrics.budgetBonusProbability);
  const coverage50Norm = clamp01(
    metrics.budgetEffectiveSpinsWithBase / Math.max(1, metrics.spinsFor50Pct * 1.4)
  );
  const coverage90Norm = clamp01(
    metrics.budgetEffectiveSpinsWithBase / Math.max(1, metrics.spinsFor90Pct)
  );
  const maxWinNorm = clamp01(
    (Math.log10(Math.max(500, slot.maxWinMultiplier)) - Math.log10(500)) /
      (Math.log10(150000) - Math.log10(500))
  );
  const rolloverEvNorm = clamp01((rollover.expectedNetValue + 160) / 210);
  const liveCadenceNorm = clamp01(metrics.liveElapsedBonusProbability);
  const officialDataNorm = slot.dataBasis === "Matemática do fornecedor" ? 1.0 : 0.74;
  const certaintyNorm = clamp01((metrics.certaintyScore - 45) / 53);

  // Relative precision of Wilson 95% interval (smaller margin/mean = tighter relative certainty)
  const meanPct = Math.max(0.15, metrics.posteriorPerSpinProbability * 100);
  const relSpread = metrics.confidenceInterval95.marginPct / meanPct;
  const wilsonTightnessNorm = clamp01(1 - Math.min(0.95, relSpread) / 1.0);

  return {
    slot,
    effectiveRtp: options.effectiveRtp,
    metrics,
    forecast,
    rollover,
    session: options.session,
    rtpNorm,
    edgeMinNorm,
    baseRetentionNorm,
    bonusProbNorm,
    posteriorNorm,
    freeSpinsBoost,
    anteGainNorm,
    window25Norm,
    window50Norm,
    window100Norm,
    window200Norm,
    window60sNorm,
    window5mNorm,
    window10mNorm,
    window15mNorm,
    window30mNorm,
    fast25Norm,
    fast75Norm,
    fast95Norm,
    speedSecNorm,
    etaMedianFastNorm,
    etaSpreadTightNorm,
    etaP90FastNorm,
    cycleProgressNorm,
    cycleRemainingFastNorm,
    cycleBankCoverNorm,
    poissonLambdaNorm,
    poissonGe2Norm,
    poissonGe3Norm,
    zeroBonusAvoidNorm,
    bonusPoolShareNorm,
    bonusAvgMultNorm,
    bonusReturnEurNorm,
    bonusReturnRatioNorm,
    hourlyDensityNorm,
    hourlyCostSafetyNorm,
    budgetProbNorm,
    budgetStrictNorm,
    coverage50Norm,
    coverage90Norm,
    hitRateNorm,
    maxWinNorm,
    volSafetyNorm: volLow,
    rolloverEvNorm,
    liveCadenceNorm,
    officialDataNorm,
    certaintyNorm,
    wilsonTightnessNorm,
    isNatal: slot.seasonalTag === "Natal" ? 1 : 0,
    isDualTrigger: slot.bonusKind === "Bonus Pick / Free Spins" ? 1 : 0,
    isFavorite: options.isFavorite ? 1 : 0,
  };
}

function scoreSlotForAgent(
  agent: SlotAgentDefinition,
  f: SlotFeatureVector,
  strategy: SlotRankingStrategy,
  anteBetActive: boolean
): { active: boolean; score: number; reasonHint: string } {
  const strategyBonusWeight =
    strategy === "fast-bonus" ? 1.25 : strategy === "bankroll-shield" ? 0.78 : 1.0;
  const strategySafetyWeight =
    strategy === "bankroll-shield" ? 1.28 : strategy === "high-ceiling" ? 0.72 : 1.0;
  const strategyCeilingWeight =
    strategy === "high-ceiling" ? 1.42 : strategy === "bankroll-shield" ? 0.55 : 0.9;

  switch (agent.number) {
    // 1..8 Matemática RTP & Margem
    case 1:
    case 2:
    case 6:
      return {
        active: true,
        score: clamp01(0.76 * f.rtpNorm + 0.14 * f.edgeMinNorm + 0.10 * f.budgetProbNorm),
        reasonHint: `RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}% (margem ${(100 - f.effectiveRtp).toFixed(2).replace(".", ",")}%)`,
      };
    case 3:
      return {
        active: true,
        score: clamp01(0.62 * f.rtpNorm + 0.28 * f.officialDataNorm + 0.10 * f.bonusProbNorm),
        reasonHint: `Perfil RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}% (${f.slot.dataBasis})`,
      };
    case 4:
    case 5:
      return {
        active: true,
        score: clamp01(0.58 * f.baseRetentionNorm + 0.27 * f.rtpNorm + 0.15 * f.hitRateNorm),
        reasonHint: `Hit rate ${f.slot.hitFrequencyPct.toFixed(1)}% sustenta saldo no base game`,
      };
    case 7:
      return {
        active: true,
        score: clamp01(0.45 * f.rtpNorm + 0.35 * f.budgetProbNorm + 0.20 * f.coverage50Norm),
        reasonHint: `€${f.metrics.effectiveSpinCost.toFixed(2)}/spin para ${f.metrics.budgetSpins} jogadas base`,
      };
    case 8:
      return {
        active: true,
        score: clamp01(0.42 * f.rtpNorm + 0.42 * f.bonusProbNorm + 0.16 * f.budgetProbNorm),
        reasonHint: `Equilíbrio RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}% × ${formatSlotProbabilityPct(f.metrics.perSpinProbability, 2)}/sp`,
      };

    // 9..16 Probabilidade & Cadência
    case 9:
    case 15:
      return {
        active: true,
        score: clamp01((0.68 * f.bonusProbNorm + 0.20 * f.fast75Norm + 0.12 * f.rtpNorm) * strategyBonusWeight),
        reasonHint: `${formatSlotProbabilityPct(f.metrics.perSpinProbability, 2)}/spin · 75% em ${f.metrics.spinsFor75Pct} spins`,
      };
    case 10:
      return {
        active: true,
        score: clamp01(0.55 * f.bonusProbNorm + 0.30 * f.freeSpinsBoost + 0.15 * f.rtpNorm),
        reasonHint: `${f.slot.bonusKind} · 1 em ${Math.round(f.metrics.effectiveMeanSpins)} spins`,
      };
    case 11:
      return {
        active: true,
        score: clamp01(0.52 * f.anteGainNorm + 0.36 * f.bonusProbNorm + 0.12 * f.rtpNorm),
        reasonHint: !f.slot.anteBetSupported
          ? "Sem modo Ante Bet"
          : anteBetActive
            ? "Ante Bet 2x ativa e rentável"
            : "Suporta Ante Bet (2x chance de bónus)",
      };
    case 12:
      return {
        active: true,
        score: clamp01(0.65 * f.window25Norm + 0.20 * f.liveCadenceNorm + 0.15 * f.rtpNorm),
        reasonHint: `Próx. 25 spins: ${formatSlotProbabilityPct(f.metrics.next25SpinsProbability, 1)}`,
      };
    case 13:
      return {
        active: true,
        score: clamp01(0.65 * f.window50Norm + 0.20 * f.budgetProbNorm + 0.15 * f.rtpNorm),
        reasonHint: `Próx. 50 spins: ${formatSlotProbabilityPct(f.metrics.next50SpinsProbability, 1)}`,
      };
    case 14:
      return {
        active: true,
        score: clamp01(0.65 * f.window100Norm + 0.20 * f.budgetProbNorm + 0.15 * f.rtpNorm),
        reasonHint: `Próx. 100 spins: ${formatSlotProbabilityPct(f.metrics.next100SpinsProbability, 1)}`,
      };
    case 16:
      return {
        active: true,
        score: clamp01(0.55 * f.speedSecNorm + 0.30 * f.liveCadenceNorm + 0.15 * f.bonusProbNorm),
        reasonHint: `Espera ${formatDurationCompact(f.metrics.expectedSecondsToBonus)} · Próx. 5m: ${formatSlotProbabilityPct(f.metrics.next5mProbability, 1)}`,
      };

    // 17..24 Gestão de Banca & Sobrevivência
    case 17:
    case 18:
    case 19:
      return {
        active: true,
        score: clamp01((0.56 * f.budgetProbNorm + 0.30 * f.coverage50Norm + 0.14 * f.rtpNorm) * strategySafetyWeight),
        reasonHint: `${formatSlotProbabilityPct(f.metrics.budgetBonusWithBaseProbability, 1)} prob. c/ orçamento atual`,
      };
    case 20:
    case 22:
      return {
        active: true,
        score: clamp01(0.46 * f.coverage50Norm + 0.34 * f.budgetProbNorm + 0.20 * f.rtpNorm),
        reasonHint: `Meta 50% precisa ${f.metrics.spinsFor50Pct} sp (€${f.metrics.recommendedBudget50Pct.toFixed(0)})`,
      };
    case 21:
      return {
        active: true,
        score: clamp01(0.45 * f.fast75Norm + 0.35 * f.volSafetyNorm + 0.20 * f.rtpNorm),
        reasonHint: `Baixa exposição a longas séries sem bónus`,
      };
    case 23:
    case 24:
      return {
        active: true,
        score: clamp01((0.46 * f.hitRateNorm + 0.34 * f.volSafetyNorm + 0.20 * f.rtpNorm) * strategySafetyWeight),
        reasonHint: `Hit ${f.slot.hitFrequencyPct.toFixed(1)}% · Volatilidade ${f.slot.volatility}`,
      };

    // 25..32 Volatilidade & Cauda
    case 25:
    case 28:
    case 29:
    case 31:
      return {
        active: true,
        score: clamp01(
          strategy === "high-ceiling"
            ? 0.50 * f.maxWinNorm + 0.30 * f.budgetProbNorm + 0.20 * f.rtpNorm
            : 0.50 * f.volSafetyNorm + 0.30 * f.budgetProbNorm + 0.20 * f.rtpNorm
        ),
        reasonHint: `Volatilidade ${f.slot.volatility} compatível com a sessão`,
      };
    case 26:
    case 27:
    case 30:
      return {
        active: true,
        score: clamp01((0.64 * f.maxWinNorm + 0.22 * f.rtpNorm + 0.14 * f.budgetProbNorm) * strategyCeilingWeight),
        reasonHint: `Potencial máximo ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
      };
    case 32:
      return {
        active: true,
        score: clamp01(0.38 * f.maxWinNorm + 0.34 * f.bonusProbNorm + 0.28 * f.rtpNorm),
        reasonHint: `${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x teto · ${formatSlotProbabilityPct(f.metrics.perSpinProbability, 2)}/sp`,
      };

    // 33..40 Rollover & EV Casino
    case 33:
    case 34:
    case 35:
    case 36:
    case 37:
    case 38:
    case 40:
      return {
        active: true,
        score: clamp01(0.60 * f.rolloverEvNorm + 0.25 * f.rtpNorm + 0.15 * f.volSafetyNorm),
        reasonHint: `EV rollover 25x: ${f.rollover.expectedNetValue >= 0 ? "+" : ""}€${f.rollover.expectedNetValue.toFixed(2)}`,
      };
    case 39:
      return {
        active: true,
        score: clamp01(0.55 * f.bonusProbNorm + 0.25 * f.rtpNorm + 0.20 * f.freeSpinsBoost),
        reasonHint: `${f.metrics.expectedBonusesPerHour.toFixed(1)} bónus/h · custo teórico -€${f.metrics.expectedHourlyLossEur.toFixed(2)}/h`,
      };

    // 41..48 Telemetria & Sessão Real
    case 41:
    case 42:
    case 43:
    case 44:
    case 45: {
      if (!f.session || f.session.spins < 15) {
        return {
          active: false,
          score: 0.5,
          reasonHint: "Requer ≥15 spins reais registados nesta slot",
        };
      }
      const z = computeSessionZScore(f.session.bonuses, f.session.spins, f.metrics.perSpinProbability) ?? 0;
      const empBoost = clamp01(0.5 + z * 0.12);
      return {
        active: true,
        score: clamp01(0.45 * empBoost + 0.35 * f.rtpNorm + 0.20 * f.bonusProbNorm),
        reasonHint: `Amostra real: ${f.session.bonuses}/${f.session.spins} bónus (${z >= 0 ? "+" : ""}${z.toFixed(2)}σ)`,
      };
    }
    case 46:
      if (f.isFavorite === 0) {
        return {
          active: true,
          score: clamp01(0.45 * f.bonusProbNorm + 0.35 * f.rtpNorm + 0.20 * f.budgetProbNorm),
          reasonHint: "Sem favoritas fixadas; critério matemático neutro",
        };
      }
      return {
        active: true,
        score: clamp01(0.35 + 0.35 * f.bonusProbNorm + 0.30 * f.rtpNorm),
        reasonHint: "Marcada como favorita + boa expectativa matemática",
      };
    case 47:
    case 48:
      return {
        active: true,
        score: clamp01(0.40 * f.budgetProbNorm + 0.35 * f.rtpNorm + 0.25 * f.bonusProbNorm),
        reasonHint: "RNG independente (sem memória entre spins)",
      };

    // 49..56 Certeza Estatística & Bayes
    case 49:
      return {
        active: true,
        score: clamp01(0.46 * f.officialDataNorm + 0.30 * f.certaintyNorm + 0.24 * f.rtpNorm),
        reasonHint: `${f.slot.dataBasis} · Certeza ${f.metrics.certaintyScore}%`,
      };
    case 50:
      return {
        active: true,
        score: clamp01(0.44 * f.wilsonTightnessNorm + 0.32 * f.certaintyNorm + 0.24 * f.bonusProbNorm),
        reasonHint: `IC 95%: [${f.metrics.confidenceInterval95.lowerPct.toFixed(2).replace(".", ",")}%; ${f.metrics.confidenceInterval95.upperPct.toFixed(2).replace(".", ",")}%]`,
      };
    case 51:
      return {
        active: true,
        score: clamp01(0.48 * f.posteriorNorm + 0.30 * f.certaintyNorm + 0.22 * f.rtpNorm),
        reasonHint: `Bayes atualizado: ${formatSlotProbabilityPct(f.metrics.posteriorPerSpinProbability, 2)}/spin`,
      };
    case 52:
      return {
        active: true,
        score: clamp01(0.50 * f.certaintyNorm + 0.35 * f.rtpNorm + 0.15 * f.officialDataNorm),
        reasonHint: `Estabilidade de perfil RTP · ${f.metrics.certaintyLabel}`,
      };
    case 53:
      return {
        active: true,
        score: clamp01(0.45 * f.fast95Norm + 0.30 * f.certaintyNorm + 0.25 * f.bonusProbNorm),
        reasonHint: `Meta 95% certeza entrada: ${f.metrics.spinsFor95Pct} spins`,
      };
    case 54:
      return {
        active: true,
        score: clamp01(0.42 * f.hitRateNorm + 0.33 * f.certaintyNorm + 0.25 * f.rtpNorm),
        reasonHint: `Hit ${f.slot.hitFrequencyPct.toFixed(1)}% reduz dispersão empírica`,
      };
    case 55:
    case 56:
      return {
        active: true,
        score: clamp01(0.48 * f.certaintyNorm + 0.28 * f.wilsonTightnessNorm + 0.24 * f.budgetProbNorm),
        reasonHint: `Índice Certeza ${f.metrics.certaintyScore}/100 (±${f.metrics.confidenceInterval95.marginPct.toFixed(2).replace(".", ",")}%)`,
      };

    // 57..64 Janela Temporal & Ritmo SRIJ
    case 57:
      return {
        active: true,
        score: clamp01(0.62 * f.window60sNorm + 0.22 * f.bonusProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `Próx. 60s: ${formatSlotProbabilityPct(f.metrics.next60sProbability, 1)}`,
      };
    case 58:
      return {
        active: true,
        score: clamp01(0.62 * f.window5mNorm + 0.22 * f.budgetProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `Próx. 5 min: ${formatSlotProbabilityPct(f.metrics.next5mProbability, 1)}`,
      };
    case 59:
      return {
        active: true,
        score: clamp01(0.60 * f.window15mNorm + 0.25 * f.budgetProbNorm + 0.15 * f.rtpNorm),
        reasonHint: `Próx. 15 min: ${formatSlotProbabilityPct(f.metrics.next15mProbability, 1)}`,
      };
    case 60:
      return {
        active: true,
        score: clamp01(0.62 * f.hourlyDensityNorm + 0.22 * f.freeSpinsBoost + 0.16 * f.rtpNorm),
        reasonHint: `${f.metrics.expectedBonusesPerHour.toFixed(1)} bónus esperados/hora`,
      };
    case 61:
      return {
        active: true,
        score: clamp01(0.55 * f.hourlyCostSafetyNorm + 0.30 * f.rtpNorm + 0.15 * f.volSafetyNorm),
        reasonHint: `Custo teórico horário: -€${f.metrics.expectedHourlyLossEur.toFixed(2)}/h`,
      };
    case 62:
      return {
        active: true,
        score: clamp01(0.58 * f.window200Norm + 0.26 * f.budgetProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `Janela 200 spins: ${formatSlotProbabilityPct(f.metrics.next200SpinsProbability, 1)}`,
      };
    case 63:
      return {
        active: true,
        score: clamp01(0.45 * f.liveCadenceNorm + 0.30 * f.window5mNorm + 0.25 * f.certaintyNorm),
        reasonHint: `Ao segundo: ${formatSlotProbabilityPct(f.metrics.liveElapsedBonusProbability, 2)} · 5m: ${formatSlotProbabilityPct(f.metrics.next5mProbability, 1)}`,
      };
    case 64:
      return {
        active: true,
        score: clamp01(0.42 * f.hourlyDensityNorm + 0.36 * f.hourlyCostSafetyNorm + 0.22 * f.rtpNorm),
        reasonHint: `${f.metrics.expectedBonusesPerHour.toFixed(1)} bónus/h vs -€${f.metrics.expectedHourlyLossEur.toFixed(2)}/h`,
      };

    // 65..72 Estúdios & Mecânicas PT
    case 65:
      return {
        active: true,
        score: clamp01(0.68 * f.rtpNorm + 0.20 * f.officialDataNorm + 0.12 * f.certaintyNorm),
        reasonHint: `${f.slot.provider} · RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}%`,
      };
    case 66:
      return {
        active: true,
        score: clamp01(0.45 * f.anteGainNorm + 0.35 * f.bonusProbNorm + 0.20 * f.rtpNorm),
        reasonHint: f.slot.anteBetSupported ? "Ante Bet suportada pelo estúdio" : "Sem Ante Bet neste título",
      };
    case 67:
      return {
        active: true,
        score: clamp01(0.40 * f.hitRateNorm + 0.32 * f.maxWinNorm + 0.28 * f.rtpNorm),
        reasonHint: `Hit ${f.slot.hitFrequencyPct.toFixed(1)}% · Max ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
      };
    case 68:
      return {
        active: true,
        score: clamp01(0.44 * f.freeSpinsBoost + 0.34 * f.bonusProbNorm + 0.22 * f.rtpNorm),
        reasonHint: `Mecânica ${f.slot.bonusKind} (${Math.round(f.metrics.effectiveMeanSpins)} sp méd.)`,
      };
    case 69:
      return {
        active: true,
        score: clamp01((0.52 * f.maxWinNorm + 0.28 * f.budgetProbNorm + 0.20 * f.rtpNorm) * strategyCeilingWeight),
        reasonHint: `${f.slot.provider} · Teto ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
      };
    case 70:
      return {
        active: true,
        score: clamp01((0.48 * f.volSafetyNorm + 0.34 * f.rtpNorm + 0.18 * f.certaintyNorm) * strategySafetyWeight),
        reasonHint: `Perfil defensivo · Vol. ${f.slot.volatility}`,
      };
    case 71:
      return {
        active: true,
        score: clamp01(0.32 * f.isDualTrigger + 0.38 * f.bonusProbNorm + 0.30 * f.rtpNorm),
        reasonHint: f.isDualTrigger ? "Dupla via de bónus (Pick + Free Spins)" : `Via única: ${f.slot.bonusKind}`,
      };
    case 72:
      return {
        active: true,
        score: clamp01(0.38 * f.rtpNorm + 0.32 * f.bonusProbNorm + 0.30 * f.certaintyNorm),
        reasonHint: `Consenso técnico ${f.slot.provider}`,
      };

    // 73..80 Proteção Anti-Seca & P90/P95
    case 73:
      return {
        active: true,
        score: clamp01(0.55 * f.coverage90Norm + 0.25 * f.budgetProbNorm + 0.20 * f.rtpNorm),
        reasonHint: `P90 espera: ${f.metrics.spinsFor90Pct} spins`,
      };
    case 74:
      return {
        active: true,
        score: clamp01(0.52 * f.fast95Norm + 0.28 * f.coverage90Norm + 0.20 * f.volSafetyNorm),
        reasonHint: `P95 pior caso: ${f.metrics.spinsFor95Pct} spins`,
      };
    case 75:
      return {
        active: true,
        score: clamp01(0.55 * f.hitRateNorm + 0.25 * f.volSafetyNorm + 0.20 * f.rtpNorm),
        reasonHint: `Amortecimento base: ${f.slot.hitFrequencyPct.toFixed(1)}% hit rate`,
      };
    case 76:
      return {
        active: true,
        score: clamp01(0.50 * f.coverage90Norm + 0.30 * f.coverage50Norm + 0.20 * f.rtpNorm),
        reasonHint: `${f.metrics.budgetEffectiveSpinsWithBase} sp est. vs ${f.metrics.spinsFor90Pct} sp (P90)`,
      };
    case 77:
      return {
        active: true,
        score: clamp01((0.52 * f.volSafetyNorm + 0.28 * f.budgetStrictNorm + 0.20 * f.rtpNorm) * strategySafetyWeight),
        reasonHint: `Vol. ${f.slot.volatility} · Mín. ${formatSlotProbabilityPct(f.metrics.budgetBonusProbability, 1)} s/ base`,
      };
    case 78:
      return {
        active: true,
        score: clamp01(0.58 * f.fast25Norm + 0.26 * f.bonusProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `25% de chance logo aos ${f.metrics.spinsFor25Pct} spins`,
      };
    case 79:
      return {
        active: true,
        score: clamp01(0.45 * f.coverage50Norm + 0.35 * f.bonusProbNorm + 0.20 * f.rtpNorm),
        reasonHint: `Banca dá ~${(f.metrics.budgetEffectiveSpinsWithBase / Math.max(1, f.metrics.effectiveMeanSpins)).toFixed(1)} bónus médios`,
      };
    case 80:
      return {
        active: true,
        score: clamp01(0.54 * f.budgetStrictNorm + 0.26 * f.rtpNorm + 0.20 * f.certaintyNorm),
        reasonHint: `Prob. mínima estrita: ${formatSlotProbabilityPct(f.metrics.budgetBonusProbability, 1)} (${f.metrics.budgetSpins} sp)`,
      };

    // 81..88 Sazonal Natal & Campanhas
    case 81:
    case 82:
      return {
        active: true,
        score: clamp01(0.22 * f.isNatal + 0.34 * f.rtpNorm + 0.28 * f.bonusProbNorm + 0.16 * f.certaintyNorm),
        reasonHint: f.isNatal ? `Especial Natal · RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}%` : "Critério matemático fora do tema Natal",
      };
    case 83:
      return {
        active: true,
        score: clamp01(0.20 * f.isNatal + 0.34 * f.freeSpinsBoost + 0.28 * f.bonusProbNorm + 0.18 * f.rtpNorm),
        reasonHint: `${f.isNatal ? "Natal · " : ""}${f.slot.bonusKind}`,
      };
    case 84:
      return {
        active: true,
        score: clamp01(0.18 * f.isNatal + 0.34 * f.volSafetyNorm + 0.28 * f.budgetProbNorm + 0.20 * f.rtpNorm),
        reasonHint: `Estabilidade de banca (${f.slot.volatility})`,
      };
    case 85:
      return {
        active: true,
        score: clamp01((0.18 * f.isNatal + 0.44 * f.maxWinNorm + 0.22 * f.rtpNorm + 0.16 * f.budgetProbNorm) * strategyCeilingWeight),
        reasonHint: `${f.isNatal ? "Natal · " : ""}Teto ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
      };
    case 86:
      return {
        active: true,
        score: clamp01(0.18 * f.isNatal + 0.40 * f.anteGainNorm + 0.26 * f.bonusProbNorm + 0.16 * f.rtpNorm),
        reasonHint: f.slot.anteBetSupported ? "Ante Bet 2x disponível" : "Sem modo Ante Bet",
      };
    case 87:
      return {
        active: true,
        score: clamp01(0.15 * f.isNatal + 0.48 * f.rolloverEvNorm + 0.22 * f.rtpNorm + 0.15 * f.certaintyNorm),
        reasonHint: `EV rollover 25x: ${f.rollover.expectedNetValue >= 0 ? "+" : ""}€${f.rollover.expectedNetValue.toFixed(2)}`,
      };
    case 88:
      return {
        active: true,
        score: clamp01(0.15 * f.isNatal + 0.35 * f.certaintyNorm + 0.30 * f.bonusProbNorm + 0.20 * f.rtpNorm),
        reasonHint: `RNG neutro · Certeza ${f.metrics.certaintyScore}%`,
      };

    // 89..96 Auditoria SRIJ & Consenso
    case 89:
    case 91:
    case 94:
      return {
        active: true,
        score: clamp01(0.38 * f.rtpNorm + 0.34 * f.officialDataNorm + 0.28 * f.certaintyNorm),
        reasonHint: `${f.slot.dataBasis} · SRIJ certificado (${f.metrics.certaintyScore}%)`,
      };
    case 90:
    case 93:
      return {
        active: true,
        score: clamp01(0.36 * f.freeSpinsBoost + 0.34 * f.bonusProbNorm + 0.30 * f.rtpNorm),
        reasonHint: `${f.slot.bonusKind} validada no catálogo Betclic PT`,
      };
    case 95:
      return {
        active: true,
        score: clamp01(0.42 * f.liveCadenceNorm + 0.30 * f.window5mNorm + 0.28 * f.budgetProbNorm),
        reasonHint: `Próx. 60s: ${formatSlotProbabilityPct(f.metrics.next60sProbability, 1)} · 5m: ${formatSlotProbabilityPct(f.metrics.next5mProbability, 1)}`,
      };
    case 92:
    case 96:
      if (strategy === "fast-bonus") {
        return {
          active: true,
          score: clamp01(0.46 * f.bonusProbNorm + 0.24 * f.budgetProbNorm + 0.16 * f.rtpNorm + 0.14 * f.certaintyNorm),
          reasonHint: `Consenso rápido: ${formatSlotProbabilityPct(f.metrics.perSpinProbability, 2)}/sp · Certeza ${f.metrics.certaintyScore}%`,
        };
      }
      if (strategy === "bankroll-shield") {
        return {
          active: true,
          score: clamp01(0.44 * f.rtpNorm + 0.26 * f.volSafetyNorm + 0.16 * f.budgetProbNorm + 0.14 * f.certaintyNorm),
          reasonHint: `Consenso defensivo: RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}% · Certeza ${f.metrics.certaintyScore}%`,
        };
      }
      if (strategy === "high-ceiling") {
        return {
          active: true,
          score: clamp01(0.42 * f.maxWinNorm + 0.26 * f.rtpNorm + 0.18 * f.budgetProbNorm + 0.14 * f.certaintyNorm),
          reasonHint: `Consenso teto alto: ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
        };
      }
      return {
        active: true,
        score: clamp01(0.32 * f.bonusProbNorm + 0.30 * f.rtpNorm + 0.22 * f.budgetProbNorm + 0.16 * f.certaintyNorm),
        reasonHint: `Consenso total: RTP + Bónus + Banca + Certeza ${f.metrics.certaintyScore}%`,
      };

    // 97..104 Relógio de Chegada & Janela Horária
    case 97:
      return {
        active: true,
        score: clamp01(0.60 * f.etaMedianFastNorm + 0.22 * f.bonusProbNorm + 0.18 * f.rtpNorm),
        reasonHint: `50% de chance até às ${f.forecast.eta.medianEtaClock} (${formatDurationCompact(f.forecast.eta.medianEtaSeconds)})`,
      };
    case 98:
      return {
        active: true,
        score: clamp01(0.58 * f.speedSecNorm + 0.24 * f.budgetProbNorm + 0.18 * f.rtpNorm),
        reasonHint: `Hora média E[T]: ${f.forecast.eta.meanEtaClock} · Janela ${f.forecast.eta.bestWindowClockLabel}`,
      };
    case 99:
      return {
        active: true,
        score: clamp01(0.62 * f.window10mNorm + 0.22 * f.bonusProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `Próx. 10 min: ${formatSlotProbabilityPct(f.forecast.eta.next10mProbability, 1)} de entrada`,
      };
    case 100:
      return {
        active: true,
        score: clamp01(0.58 * f.window30mNorm + 0.24 * f.budgetProbNorm + 0.18 * f.rtpNorm),
        reasonHint: `Próx. 30 min: ${formatSlotProbabilityPct(f.forecast.eta.next30mProbability, 1)} · 75% até ${f.forecast.eta.likelyWindowEndClock}`,
      };
    case 101:
      return {
        active: true,
        score: clamp01(0.54 * f.etaSpreadTightNorm + 0.28 * f.fast75Norm + 0.18 * f.rtpNorm),
        reasonHint: `Janela provável ${f.forecast.eta.bestWindowClockLabel} (fecho 75% rápido)`,
      };
    case 102:
      return {
        active: true,
        score: clamp01(0.54 * f.etaP90FastNorm + 0.28 * f.coverage90Norm + 0.18 * f.volSafetyNorm),
        reasonHint: `Teto horário P90 às ${f.forecast.eta.p90EtaClock}`,
      };
    case 103:
      return {
        active: true,
        score: clamp01(0.48 * f.hourlyDensityNorm + 0.32 * f.etaMedianFastNorm + 0.20 * f.rtpNorm),
        reasonHint: `${f.forecast.quantity.expectedBonusesIn1Hour.toFixed(1).replace(".", ",")} bónus/h · alvo ${f.forecast.eta.bestWindowClockLabel}`,
      };
    case 104:
      return {
        active: true,
        score: clamp01(0.36 * f.etaMedianFastNorm + 0.34 * f.window10mNorm + 0.30 * f.rtpNorm),
        reasonHint: `Janela horária ${f.forecast.eta.bestWindowClockLabel} · Certeza ${f.metrics.certaintyScore}%`,
      };

    // 105..112 Estado do Ciclo & Progressão até Bónus
    case 105:
      return {
        active: true,
        score: clamp01(0.40 * f.cycleProgressNorm + 0.35 * f.bonusProbNorm + 0.25 * f.rtpNorm),
        reasonHint: `${f.forecast.cycle.statusLabel} · ${f.forecast.cycle.cycleProgressPct}% da média`,
      };
    case 106:
      return {
        active: true,
        score: clamp01(0.58 * f.cycleRemainingFastNorm + 0.24 * f.budgetProbNorm + 0.18 * f.rtpNorm),
        reasonHint: `Faltam ${f.forecast.cycle.spinsRemainingTo75Pct} sp para meta 75%`,
      };
    case 107:
      return {
        active: true,
        score: clamp01(0.42 * f.cycleProgressNorm + 0.32 * f.certaintyNorm + 0.26 * f.bonusProbNorm),
        reasonHint: `Ciclo ${f.forecast.cycle.cycleProgressPct}% · Acum. ${formatSlotProbabilityPct(f.forecast.cycle.cumulativeProbReached, 1)}`,
      };
    case 108:
      return {
        active: true,
        score: clamp01(0.50 * f.cycleBankCoverNorm + 0.30 * f.budgetProbNorm + 0.20 * f.volSafetyNorm),
        reasonHint: `Cobertura banca vs resto ciclo: ${formatSlotProbabilityPct(f.metrics.budgetBonusWithBaseProbability, 1)}`,
      };
    case 109: {
      const zVal = f.forecast.cycle.zScore ?? 0;
      const zBoost = f.forecast.cycle.zScore !== null ? clamp01(0.5 + zVal * 0.15) : 0.48;
      return {
        active: true,
        score: clamp01(0.38 * zBoost + 0.34 * f.posteriorNorm + 0.28 * f.rtpNorm),
        reasonHint:
          f.forecast.cycle.zScore !== null
            ? `Desvio real ${zVal >= 0 ? "+" : ""}${zVal.toFixed(2)}σ · Bayes ${formatSlotProbabilityPct(f.metrics.posteriorPerSpinProbability, 2)}/sp`
            : `Sem desvio empírico · Bayes ${formatSlotProbabilityPct(f.metrics.posteriorPerSpinProbability, 2)}/sp`,
      };
    }
    case 110:
      return {
        active: true,
        score: clamp01(0.55 * f.cycleRemainingFastNorm + 0.25 * f.fast25Norm + 0.20 * f.rtpNorm),
        reasonHint: `Faltam ~${f.forecast.cycle.spinsRemainingToMean} sp até à média (1/${Math.round(f.metrics.effectiveMeanSpins)})`,
      };
    case 111:
      return {
        active: true,
        score: clamp01(0.52 * f.cycleBankCoverNorm + 0.28 * f.coverage50Norm + 0.20 * f.rtpNorm),
        reasonHint: `Orçamento aguenta ${f.metrics.budgetEffectiveSpinsWithBase} sp vs ${f.forecast.cycle.spinsRemainingTo75Pct} sp restantes`,
      };
    case 112:
      return {
        active: true,
        score: clamp01(0.36 * f.cycleRemainingFastNorm + 0.34 * f.cycleBankCoverNorm + 0.30 * f.certaintyNorm),
        reasonHint: `${f.forecast.cycle.statusLabel} · RNG independente certificado`,
      };

    // 113..120 Previsão Quantidade de Bónus (Poisson)
    case 113:
      return {
        active: true,
        score: clamp01(0.62 * f.poissonLambdaNorm + 0.22 * f.budgetProbNorm + 0.16 * f.rtpNorm),
        reasonHint: `Poisson λ=${f.forecast.quantity.expectedBonusesInBudget.toFixed(2).replace(".", ",")} bónus na banca`,
      };
    case 114:
      return {
        active: true,
        score: clamp01(0.60 * f.poissonGe2Norm + 0.24 * f.poissonLambdaNorm + 0.16 * f.rtpNorm),
        reasonHint: `Prob. ≥2 bónus na sessão: ${formatSlotProbabilityPct(f.forecast.quantity.probAtLeast2Bonuses, 1)}`,
      };
    case 115:
      return {
        active: true,
        score: clamp01(0.58 * f.poissonGe3Norm + 0.26 * f.poissonGe2Norm + 0.16 * f.rtpNorm),
        reasonHint: `Prob. ≥3 bónus na sessão: ${formatSlotProbabilityPct(f.forecast.quantity.probAtLeast3Bonuses, 1)}`,
      };
    case 116:
      return {
        active: true,
        score: clamp01(0.58 * f.zeroBonusAvoidNorm + 0.24 * f.volSafetyNorm + 0.18 * f.rtpNorm),
        reasonHint: `Prob. ≥1 bónus: ${formatSlotProbabilityPct(f.forecast.quantity.probAtLeast1Bonus, 1)} (0 bónus: ${formatSlotProbabilityPct(f.forecast.quantity.probZeroBonuses, 1)})`,
      };
    case 117:
      return {
        active: true,
        score: clamp01(0.62 * f.hourlyDensityNorm + 0.22 * f.freeSpinsBoost + 0.16 * f.rtpNorm),
        reasonHint: `Previsão 1 hora: ~${f.forecast.quantity.expectedBonusesIn1Hour.toFixed(1).replace(".", ",")} bónus`,
      };
    case 118:
      return {
        active: true,
        score: clamp01(0.54 * f.hourlyDensityNorm + 0.26 * f.hourlyCostSafetyNorm + 0.20 * f.rtpNorm),
        reasonHint: `Previsão 2 horas: ~${f.forecast.quantity.expectedBonusesIn2Hours.toFixed(1).replace(".", ",")} bónus`,
      };
    case 119:
      return {
        active: true,
        score: clamp01(0.48 * f.poissonLambdaNorm + 0.34 * f.zeroBonusAvoidNorm + 0.18 * f.certaintyNorm),
        reasonHint: `Faixa provável (P15–P85): ${f.forecast.quantity.likelyBonusesRangeLabel} bónus`,
      };
    case 120:
      return {
        active: true,
        score: clamp01(0.38 * f.poissonLambdaNorm + 0.34 * f.poissonGe2Norm + 0.28 * f.rtpNorm),
        reasonHint: `${f.forecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus esp. (faixa ${f.forecast.quantity.likelyBonusesRangeLabel})`,
      };

    // 121..128 Retorno & Qualidade do Bónus
    case 121:
      return {
        active: true,
        score: clamp01(0.45 * f.bonusPoolShareNorm + 0.35 * f.rtpNorm + 0.20 * f.freeSpinsBoost),
        reasonHint: `Pool bónus estimado ~${f.forecast.quantity.estimatedBonusAvgMult}x/entrada`,
      };
    case 122:
      return {
        active: true,
        score: clamp01(0.44 * f.bonusAvgMultNorm + 0.32 * f.budgetProbNorm + 0.24 * f.rtpNorm),
        reasonHint: `Retorno médio/bónus ~${f.forecast.quantity.estimatedBonusAvgMult}x · Max ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
      };
    case 123:
      return {
        active: true,
        score: clamp01(0.56 * f.bonusReturnEurNorm + 0.24 * f.rtpNorm + 0.20 * f.budgetProbNorm),
        reasonHint: `Retorno bruto est. bónus: €${f.forecast.quantity.estimatedBonusTotalEur.toFixed(2)}`,
      };
    case 124:
      return {
        active: true,
        score: clamp01(0.52 * f.bonusReturnRatioNorm + 0.28 * f.rtpNorm + 0.20 * f.volSafetyNorm),
        reasonHint: `€${f.forecast.quantity.estimatedBonusTotalEur.toFixed(2)} est. em ${f.forecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus`,
      };
    case 125:
      return {
        active: true,
        score: clamp01(0.42 * f.freeSpinsBoost + 0.32 * f.bonusAvgMultNorm + 0.26 * f.rtpNorm),
        reasonHint: `${f.slot.bonusKind} · ~${f.forecast.quantity.estimatedBonusAvgMult}x médio`,
      };
    case 126:
      return {
        active: true,
        score: clamp01(0.46 * f.freeSpinsBoost + 0.30 * f.bonusReturnRatioNorm + 0.24 * f.certaintyNorm),
        reasonHint: f.slot.bonusKind === "Feature / Respin" ? "Respin rápido de menor impacto médio" : `${f.slot.bonusKind} de ciclo completo`,
      };
    case 127:
      return {
        active: true,
        score: clamp01(0.38 * f.poissonLambdaNorm + 0.34 * f.bonusAvgMultNorm + 0.28 * f.rtpNorm),
        reasonHint: `${f.forecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")}× (~${f.forecast.quantity.estimatedBonusAvgMult}x) = €${f.forecast.quantity.estimatedBonusTotalEur.toFixed(0)}`,
      };
    case 128:
    default:
      return {
        active: true,
        score: clamp01(0.34 * f.bonusReturnRatioNorm + 0.26 * f.rtpNorm + 0.22 * f.budgetProbNorm + 0.18 * f.certaintyNorm),
        reasonHint: `Qualidade & Retorno: ~${f.forecast.quantity.estimatedBonusAvgMult}x · ${f.forecast.quantity.likelyBonusesRangeLabel} bónus`,
      };
  }
}

export function evaluateSlotAgentCouncil(
  slots: SlotEntry[],
  options: {
    strategy?: SlotRankingStrategy;
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverrides?: Record<string, number>;
    sessions?: Record<string, SlotSessionStats>;
    favorites?: string[];
    nowMs?: number;
  } = {}
): SlotAgentCouncilResult {
  const strategy = options.strategy ?? "balanced";
  const anteBetActive = Boolean(options.anteBetActive);
  const betPerSpin = Math.max(0.1, Number(options.betPerSpin) || 0.4);
  const sessionBudget = Math.max(1, Number(options.sessionBudget) || 20);
  const elapsedSeconds = Math.max(0, Number(options.elapsedSeconds) || 0);
  const spinCadenceSeconds = Math.max(1, Number(options.spinCadenceSeconds) || 3);
  const rtpOverrides = options.rtpOverrides ?? {};
  const sessions = options.sessions ?? {};
  const favSet = new Set(options.favorites ?? []);
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();

  const vectors = slots.map((slot) =>
    buildFeatureVector(slot, {
      anteBetActive,
      betPerSpin,
      sessionBudget,
      elapsedSeconds,
      spinCadenceSeconds,
      effectiveRtp: rtpOverrides[slot.id] ?? slot.rtpDefault,
      session: sessions[slot.id] ?? null,
      isFavorite: favSet.has(slot.id),
      nowMs,
    })
  );

  // Per-slot weighted accumulator across all active agents
  const slotWeightSum = new Map<string, number>();
  const slotWeightedScoreSum = new Map<string, number>();
  const slotDirectVotes = new Map<string, number>();
  const slotSupporters = new Map<string, string[]>();

  for (const v of vectors) {
    slotWeightSum.set(v.slot.id, 0);
    slotWeightedScoreSum.set(v.slot.id, 0);
    slotDirectVotes.set(v.slot.id, 0);
    slotSupporters.set(v.slot.id, []);
  }

  const votes: SlotAgentVote[] = [];

  for (const agent of SLOT_AGENT_DEFINITIONS) {
    let bestVec: SlotFeatureVector | null = null;
    let bestEval: { active: boolean; score: number; reasonHint: string } | null = null;
    let anyActive = false;

    for (const vec of vectors) {
      const ev = scoreSlotForAgent(agent, vec, strategy, anteBetActive);
      if (ev.active) {
        anyActive = true;
        slotWeightSum.set(vec.slot.id, (slotWeightSum.get(vec.slot.id) ?? 0) + agent.weight);
        slotWeightedScoreSum.set(
          vec.slot.id,
          (slotWeightedScoreSum.get(vec.slot.id) ?? 0) + ev.score * agent.weight
        );
        if (!bestEval || ev.score > bestEval.score) {
          bestEval = ev;
          bestVec = vec;
        }
      }
    }

    if (!anyActive || !bestVec || !bestEval) {
      const fallbackProbe = vectors.length > 0 ? scoreSlotForAgent(agent, vectors[0], strategy, anteBetActive) : null;
      votes.push({
        agent,
        active: false,
        votedSlotId: null,
        votedSlotName: "Abstenção (sem amostra)",
        confidencePct: 0,
        score: 0,
        rationale: fallbackProbe?.reasonHint ?? "Sem dados suficientes para voto empírico.",
      });
      continue;
    }

    slotDirectVotes.set(bestVec.slot.id, (slotDirectVotes.get(bestVec.slot.id) ?? 0) + 1);
    const supList = slotSupporters.get(bestVec.slot.id) ?? [];
    if (supList.length < 5) supList.push(agent.name);
    slotSupporters.set(bestVec.slot.id, supList);

    votes.push({
      agent,
      active: true,
      votedSlotId: bestVec.slot.id,
      votedSlotName: bestVec.slot.name,
      confidencePct: Math.round(bestEval.score * 100),
      score: Number((bestEval.score * 100).toFixed(1)),
      rationale: bestEval.reasonHint,
    });
  }

  const activeVotingAgents = votes.filter((v) => v.active).length;

  // Build per-family consensus summaries first so we can attach familyMajorityCount to each ranked item
  const preliminaryTopId =
    vectors.length > 0
      ? [...vectors].sort(
          (a, b) =>
            (slotWeightedScoreSum.get(b.slot.id) ?? 0) / Math.max(0.01, slotWeightSum.get(b.slot.id) ?? 1) -
            (slotWeightedScoreSum.get(a.slot.id) ?? 0) / Math.max(0.01, slotWeightSum.get(a.slot.id) ?? 1)
        )[0].slot
      : null;

  const familyTopMap = new Map<string, number>();

  const familySummaries: SlotAgentFamilySummary[] = FAMILY_SPECS.map((group) => {
    const famVotes = votes.filter((v) => v.agent.family === group.family);
    const activeFamVotes = famVotes.filter((v) => v.active && v.votedSlotId);
    const tally = new Map<string, { name: string; count: number; confSum: number }>();

    for (const v of activeFamVotes) {
      if (!v.votedSlotId) continue;
      const cur = tally.get(v.votedSlotId) ?? { name: v.votedSlotName, count: 0, confSum: 0 };
      cur.count += 1;
      cur.confSum += v.confidencePct;
      tally.set(v.votedSlotId, cur);
    }

    let topSlotId = preliminaryTopId?.id ?? "";
    let topSlotName = preliminaryTopId?.name ?? "—";
    let topCount = 0;

    for (const [sid, info] of tally.entries()) {
      if (info.count > topCount) {
        topCount = info.count;
        topSlotId = sid;
        topSlotName = info.name;
      }
    }

    if (topSlotId) {
      familyTopMap.set(topSlotId, (familyTopMap.get(topSlotId) ?? 0) + 1);
    }

    const avgConfidencePct =
      activeFamVotes.length > 0
        ? Math.round(
            activeFamVotes.reduce((acc, item) => acc + item.confidencePct, 0) / activeFamVotes.length
          )
        : 0;
    const agreementPct =
      activeFamVotes.length > 0 ? Math.round((topCount / activeFamVotes.length) * 100) : 0;

    return {
      family: group.family,
      agentCount: famVotes.length,
      activeCount: activeFamVotes.length,
      topSlotId,
      topSlotName,
      avgConfidencePct,
      agreementPct,
    };
  });

  // Build final ranking sorted by council weighted consensus score
  const rankedRaw = vectors.map((vec) => {
    const wSum = slotWeightSum.get(vec.slot.id) ?? 1;
    const sSum = slotWeightedScoreSum.get(vec.slot.id) ?? 0;
    const consensusScore = Number(Math.min(99, Math.max(15, (sSum / Math.max(0.01, wSum)) * 100)).toFixed(1));
    const voteCount = slotDirectVotes.get(vec.slot.id) ?? 0;
    const supportPct =
      activeVotingAgents > 0 ? Number(((voteCount / activeVotingAgents) * 100).toFixed(1)) : 0;
    const certaintyPct = vec.metrics.certaintyScore;
    const familyMajorityCount = familyTopMap.get(vec.slot.id) ?? 0;

    let verdictLabel = "Boa opção no conselho";
    if (vec.metrics.budgetBonusWithBaseProbability >= 0.85 && vec.effectiveRtp >= 96.4 && certaintyPct >= 75) {
      verdictLabel = "Alta certeza para esta banca";
    } else if (vec.metrics.perSpinProbability >= 0.014) {
      verdictLabel = "Alta cadência de bónus";
    } else if (vec.effectiveRtp >= 97.0) {
      verdictLabel = "Líder absoluto em RTP";
    } else if (vec.slot.maxWinMultiplier >= 15000 && vec.metrics.budgetBonusWithBaseProbability < 0.45) {
      verdictLabel = "Teto extremo · exige banca maior";
    } else if (vec.slot.maxWinMultiplier >= 10000) {
      verdictLabel = "Equilíbrio multiplicador/banca";
    }

    const reason = `RTP ${vec.effectiveRtp.toFixed(2).replace(".", ",")}% · ${formatSlotProbabilityPct(
      vec.metrics.perSpinProbability,
      2
    )}/spin (IC 95% ${vec.metrics.confidenceInterval95.lowerPct.toFixed(2).replace(".", ",")}–${vec.metrics.confidenceInterval95.upperPct
      .toFixed(2)
      .replace(".", ",")}%) · Banca €${sessionBudget} dá ${formatSlotProbabilityPct(
      vec.metrics.budgetBonusWithBaseProbability,
      1
    )}`;

    return {
      slot: vec.slot,
      effectiveRtp: vec.effectiveRtp,
      metrics: vec.metrics,
      forecast: vec.forecast,
      rollover: vec.rollover,
      session: vec.session,
      consensusScore,
      voteCount,
      supportPct,
      certaintyPct,
      familyMajorityCount,
      topSupportingAgents: slotSupporters.get(vec.slot.id) ?? [],
      verdictLabel,
      reason,
    };
  });

  rankedRaw.sort(
    (a, b) =>
      b.consensusScore - a.consensusScore ||
      b.voteCount - a.voteCount ||
      b.certaintyPct - a.certaintyPct ||
      b.effectiveRtp - a.effectiveRtp
  );

  const ranking: SlotCouncilRankedItem[] = rankedRaw.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  const top3 = ranking.slice(0, 3);
  const certaintyIndexPct =
    top3.length > 0
      ? Math.round(top3.reduce((acc, item) => acc + item.certaintyPct, 0) / top3.length)
      : 0;
  const councilConsensusMargin =
    ranking.length >= 2
      ? Number((ranking[0].consensusScore - ranking[1].consensusScore).toFixed(1))
      : 0;

  return {
    computedAtIso: new Date().toISOString(),
    strategy,
    totalAgents: SLOT_AGENT_DEFINITIONS.length,
    activeVotingAgents,
    abstainingAgents: SLOT_AGENT_DEFINITIONS.length - activeVotingAgents,
    certaintyIndexPct,
    councilConsensusMargin,
    votes,
    familySummaries,
    ranking,
    topPick: ranking[0] ?? null,
  };
}

export type SlotSessionPlanStage = {
  stageNumber: number;
  roleLabel: string;
  slot: SlotEntry;
  effectiveRtp: number;
  consensusScore: number;
  sharePct: number;
  allocatedBudget: number;
  allocatedSpins: number;
  stageBonusProbability: number;
  expectedSeconds: number;
};

export type MultiSlotSessionPlan = {
  totalBudget: number;
  betPerSpin: number;
  anteBetActive: boolean;
  stages: SlotSessionPlanStage[];
  combinedBonusProbability: number;
  totalExpectedSeconds: number;
  takeProfitTargetEur: number;
  stopLossEur: number;
};

export function buildMultiSlotSessionPlan(
  ranking: SlotCouncilRankedItem[],
  options: {
    sessionBudget: number;
    betPerSpin: number;
    anteBetActive?: boolean;
    spinCadenceSeconds?: number;
    rtpOverrides?: Record<string, number>;
  }
): MultiSlotSessionPlan | null {
  if (!ranking.length) return null;
  const totalBudget = Math.max(1, Number(options.sessionBudget) || 20);
  const betPerSpin = Math.max(0.1, Number(options.betPerSpin) || 0.4);
  const anteBetActive = Boolean(options.anteBetActive);
  const spinCadenceSeconds = Math.max(1, Number(options.spinCadenceSeconds) || 3);
  const rtpOverrides = options.rtpOverrides ?? {};

  const primaryPool = ranking.filter((r) => r.slot.bonusKind !== "Feature / Respin");
  const pool = primaryPool.length >= 3 ? primaryPool : ranking;

  const picked: SlotCouncilRankedItem[] = [];
  const usedIds = new Set<string>();
  const usedProviders = new Set<string>();

  if (pool[0]) {
    picked.push(pool[0]);
    usedIds.add(pool[0].slot.id);
    usedProviders.add(pool[0].slot.provider);
  }

  const diffProvider = pool.find(
    (item) => !usedIds.has(item.slot.id) && !usedProviders.has(item.slot.provider)
  );
  const stage2Pick = diffProvider ?? pool.find((item) => !usedIds.has(item.slot.id));
  if (stage2Pick) {
    picked.push(stage2Pick);
    usedIds.add(stage2Pick.slot.id);
    usedProviders.add(stage2Pick.slot.provider);
  }

  const stage3Alt = pool
    .slice(0, 12)
    .find((item) => !usedIds.has(item.slot.id) && !usedProviders.has(item.slot.provider));
  const stage3Pick = stage3Alt ?? pool.find((item) => !usedIds.has(item.slot.id));
  if (stage3Pick) {
    picked.push(stage3Pick);
    usedIds.add(stage3Pick.slot.id);
  }

  const shares = picked.length === 3 ? [0.45, 0.35, 0.2] : picked.length === 2 ? [0.6, 0.4] : [1.0];
  const roleLabels = ["Etapa 1 · Âncora do Conselho", "Etapa 2 · Diversificação", "Etapa 3 · Fecho de Sessão"];

  const stages: SlotSessionPlanStage[] = picked.map((item, idx) => {
    const share = shares[idx] ?? 0.33;
    const allocatedBudget = Number((totalBudget * share).toFixed(2));
    const effectiveRtp = rtpOverrides[item.slot.id] ?? item.effectiveRtp;
    const stageMetrics = computeSlotBonusMetrics(item.slot, {
      anteBetActive,
      betPerSpin,
      sessionBudget: allocatedBudget,
      spinCadenceSeconds,
      rtpOverride: effectiveRtp,
    });
    return {
      stageNumber: idx + 1,
      roleLabel: roleLabels[idx] ?? `Etapa ${idx + 1}`,
      slot: item.slot,
      effectiveRtp,
      consensusScore: item.consensusScore,
      sharePct: Math.round(share * 100),
      allocatedBudget,
      allocatedSpins: stageMetrics.budgetEffectiveSpinsWithBase,
      stageBonusProbability: stageMetrics.budgetBonusWithBaseProbability,
      expectedSeconds: stageMetrics.budgetEffectiveSpinsWithBase * spinCadenceSeconds,
    };
  });

  const probNone = stages.reduce((acc, st) => acc * (1 - Math.min(0.999, st.stageBonusProbability)), 1);
  const combinedBonusProbability = Number(Math.max(0, Math.min(0.999, 1 - probNone)).toFixed(4));
  const totalExpectedSeconds = stages.reduce((acc, st) => acc + st.expectedSeconds, 0);

  return {
    totalBudget,
    betPerSpin,
    anteBetActive,
    stages,
    combinedBonusProbability,
    totalExpectedSeconds,
    takeProfitTargetEur: Number((totalBudget * 1.75).toFixed(2)),
    stopLossEur: Number(totalBudget.toFixed(2)),
  };
}
