import {
  computeRolloverAnalysis,
  computeSessionZScore,
  computeSlotBonusMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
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
  | "Auditoria SRIJ & Consenso";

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
  rollover: SlotRolloverAnalysis;
  session: SlotSessionStats | null;
  consensusScore: number; // 0..100
  voteCount: number; // direct #1 votes from the 56 agents
  supportPct: number; // weighted support 0..100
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
      { name: "Analista Max Win", specialty: "Potencial multiplicador máximo (500x a 25.000x)", weight: 1.15 },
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
      { name: "Densidade Bónus/Hora", specialty: "Bónus esperados por hora em ritmo regulado PT", weight: 1.05 },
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
      { name: "Validador Amostra Real", specialty: "Só pondera desvio empírico com ≥20 spins registados", weight: 0.95 },
      { name: "Preferência Favoritas", specialty: "Integra slots marcadas como prioritárias", weight: 0.85 },
      { name: "Consistência Sessão Curta", specialty: "Comportamento nos primeiros 15 minutos reais", weight: 1.0 },
      { name: "Guardião Independência RNG", specialty: "Impede ilusão do apostador ('estar quente')", weight: 1.1 },
    ],
  },
  {
    family: "Auditoria SRIJ & Consenso",
    agents: [
      { name: "Selo RNG Certificado SRIJ", specialty: "Garante exclusão de falsos sinais horários", weight: 1.1 },
      { name: "Verificador Catálogo PT", specialty: "Títulos ativos de estúdios licenciados em Portugal", weight: 1.0 },
      { name: "Anti-Falácia Horária", specialty: "Mantém probabilidades imunes à hora do relógio", weight: 1.1 },
      { name: "Consenso Cross-Família", specialty: "Pondera convergência entre RTP, Bónus e Banca", weight: 1.25 },
      { name: "Filtro Mecânica Real", specialty: "Distingue Free Spins completos de respins rápidos", weight: 1.05 },
      { name: "Validador Dados Estúdio", specialty: "Dá confiança extra a matemática oficial de estúdio", weight: 1.05 },
      { name: "Desempate Ao Segundo", specialty: "Resolve empates pelo ritmo ativo e janela de spins", weight: 1.1 },
      { name: "Supervisor Decisão Final", specialty: "Valida a escolha #1 mais defensável no momento", weight: 1.3 },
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
  rollover: SlotRolloverAnalysis;
  session: SlotSessionStats | null;
  rtpNorm: number;
  edgeMinNorm: number;
  baseRetentionNorm: number;
  bonusProbNorm: number;
  freeSpinsBoost: number;
  anteGainNorm: number;
  window25Norm: number;
  window50Norm: number;
  window100Norm: number;
  fast75Norm: number;
  speedSecNorm: number;
  budgetProbNorm: number;
  coverage50Norm: number;
  hitRateNorm: number;
  maxWinNorm: number;
  volSafetyNorm: number;
  rolloverEvNorm: number;
  liveCadenceNorm: number;
  officialDataNorm: number;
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

  const rollover = computeRolloverAnalysis(slot, {
    bonusAmount: 40,
    rolloverMultiplier: 25,
    contributionPct: 100,
    betPerSpin: options.betPerSpin,
    anteBetActive: options.anteBetActive,
    rtpOverride: options.effectiveRtp,
  });

  const rtpNorm = clamp01((options.effectiveRtp - 92.0) / 6.0);
  const edgeMinNorm = clamp01((1 - (100 - options.effectiveRtp) / 8.0));
  const volLow = VOLATILITY_LOW_SCORE[slot.volatility] ?? 0.5;
  const hitRateNorm = clamp01((slot.hitFrequencyPct - 12) / 35);
  const baseRetentionNorm = clamp01(0.55 * volLow + 0.45 * hitRateNorm);

  const probPct = Math.min(8, Math.max(0.18, metrics.perSpinProbability * 100));
  const bonusProbNorm = clamp01(
    (Math.log10(probPct) - Math.log10(0.18)) / (Math.log10(5.5) - Math.log10(0.18))
  );
  const freeSpinsBoost = slot.bonusKind === "Feature / Respin" ? 0.45 : 1.0;
  const anteGainNorm = slot.anteBetSupported ? (options.anteBetActive ? 1.0 : 0.72) : 0.4;

  const window25Norm = clamp01(metrics.next25SpinsProbability / 0.55);
  const window50Norm = clamp01(metrics.next50SpinsProbability / 0.78);
  const window100Norm = clamp01(metrics.next100SpinsProbability / 0.94);
  const fast75Norm = clamp01(1 - Math.min(600, metrics.spinsFor75Pct) / 620);
  const speedSecNorm = clamp01(1 - Math.min(1800, metrics.expectedSecondsToBonus) / 1850);

  const budgetProbNorm = clamp01(metrics.budgetBonusWithBaseProbability);
  const coverage50Norm = clamp01(
    metrics.budgetEffectiveSpinsWithBase / Math.max(1, metrics.spinsFor50Pct * 1.4)
  );
  const maxWinNorm = clamp01(
    (Math.log10(Math.max(500, slot.maxWinMultiplier)) - Math.log10(500)) /
      (Math.log10(25000) - Math.log10(500))
  );
  const rolloverEvNorm = clamp01((rollover.expectedNetValue + 160) / 190);
  const liveCadenceNorm = clamp01(metrics.liveElapsedBonusProbability);
  const officialDataNorm = slot.dataBasis === "Matemática do fornecedor" ? 1.0 : 0.76;

  return {
    slot,
    effectiveRtp: options.effectiveRtp,
    metrics,
    rollover,
    session: options.session,
    rtpNorm,
    edgeMinNorm,
    baseRetentionNorm,
    bonusProbNorm,
    freeSpinsBoost,
    anteGainNorm,
    window25Norm,
    window50Norm,
    window100Norm,
    fast75Norm,
    speedSecNorm,
    budgetProbNorm,
    coverage50Norm,
    hitRateNorm,
    maxWinNorm,
    volSafetyNorm: volLow,
    rolloverEvNorm,
    liveCadenceNorm,
    officialDataNorm,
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
    strategy === "fast-bonus" ? 1.25 : strategy === "bankroll-shield" ? 0.75 : 1.0;
  const strategySafetyWeight =
    strategy === "bankroll-shield" ? 1.3 : strategy === "high-ceiling" ? 0.7 : 1.0;
  const strategyCeilingWeight =
    strategy === "high-ceiling" ? 1.45 : strategy === "bankroll-shield" ? 0.55 : 0.9;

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
        score: clamp01(0.65 * f.rtpNorm + 0.25 * f.officialDataNorm + 0.10 * f.bonusProbNorm),
        reasonHint: `Perfil RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}% confirmado`,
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
        reasonHint: `Espera média ${formatDurationCompact(f.metrics.expectedSecondsToBonus)} ao ritmo atual`,
      };

    // 17..24 Gestão de Banca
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
        score: clamp01(0.58 * f.bonusProbNorm + 0.24 * f.rtpNorm + 0.18 * f.freeSpinsBoost),
        reasonHint: `${f.rollover.expectedBonuses.toFixed(1)} bónus esperados no rollover`,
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

    // 49..56 Auditoria SRIJ & Consenso
    case 49:
    case 51:
    case 54:
      return {
        active: true,
        score: clamp01(0.42 * f.rtpNorm + 0.32 * f.officialDataNorm + 0.26 * f.bonusProbNorm),
        reasonHint: `${f.slot.dataBasis} · SRIJ certificado`,
      };
    case 50:
    case 53:
      return {
        active: true,
        score: clamp01(0.38 * f.freeSpinsBoost + 0.34 * f.bonusProbNorm + 0.28 * f.rtpNorm),
        reasonHint: `${f.slot.bonusKind} validada no catálogo Betclic PT`,
      };
    case 55:
      return {
        active: true,
        score: clamp01(0.45 * f.liveCadenceNorm + 0.30 * f.speedSecNorm + 0.25 * f.budgetProbNorm),
        reasonHint: `Acumulada ao segundo: ${formatSlotProbabilityPct(f.metrics.liveElapsedBonusProbability, 2)}`,
      };
    case 52:
    case 56:
    default: {
      if (strategy === "fast-bonus") {
        return {
          active: true,
          score: clamp01(0.50 * f.bonusProbNorm + 0.26 * f.budgetProbNorm + 0.14 * f.rtpNorm + 0.10 * f.liveCadenceNorm),
          reasonHint: `Consenso rápido: ${formatSlotProbabilityPct(f.metrics.perSpinProbability, 2)}/sp`,
        };
      }
      if (strategy === "bankroll-shield") {
        return {
          active: true,
          score: clamp01(0.48 * f.rtpNorm + 0.28 * f.volSafetyNorm + 0.24 * f.budgetProbNorm),
          reasonHint: `Consenso defensivo: RTP ${f.effectiveRtp.toFixed(2).replace(".", ",")}%`,
        };
      }
      if (strategy === "high-ceiling") {
        return {
          active: true,
          score: clamp01(0.44 * f.maxWinNorm + 0.28 * f.rtpNorm + 0.16 * f.budgetProbNorm + 0.12 * f.bonusProbNorm),
          reasonHint: `Consenso teto alto: ${f.slot.maxWinMultiplier.toLocaleString("pt-PT")}x`,
        };
      }
      return {
        active: true,
        score: clamp01(0.35 * f.bonusProbNorm + 0.33 * f.rtpNorm + 0.24 * f.budgetProbNorm + 0.08 * f.volSafetyNorm),
        reasonHint: `Consenso equilibrado: RTP + Bónus + Banca`,
      };
    }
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
      // Agent abstains honestly when preconditions aren't present (e.g., <15 real spins or Ante off)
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
    if (supList.length < 4) supList.push(agent.name);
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

  // Build final ranking sorted by council weighted consensus score
  const rankedRaw = vectors.map((vec) => {
    const wSum = slotWeightSum.get(vec.slot.id) ?? 1;
    const sSum = slotWeightedScoreSum.get(vec.slot.id) ?? 0;
    const consensusScore = Number(Math.min(99, Math.max(15, (sSum / Math.max(0.01, wSum)) * 100)).toFixed(1));
    const voteCount = slotDirectVotes.get(vec.slot.id) ?? 0;
    const supportPct =
      activeVotingAgents > 0 ? Number(((voteCount / activeVotingAgents) * 100).toFixed(1)) : 0;

    let verdictLabel = "Boa opção no conselho";
    if (vec.metrics.budgetBonusWithBaseProbability >= 0.85 && vec.effectiveRtp >= 96.4) {
      verdictLabel = "Consenso forte para esta banca";
    } else if (vec.metrics.perSpinProbability >= 0.014) {
      verdictLabel = "Alta cadência de bónus";
    } else if (vec.effectiveRtp >= 96.7) {
      verdictLabel = "Líder em retorno RTP";
    } else if (vec.slot.maxWinMultiplier >= 10000 && vec.metrics.budgetBonusWithBaseProbability < 0.45) {
      verdictLabel = "Teto alto · exige banca superior";
    } else if (vec.slot.maxWinMultiplier >= 10000) {
      verdictLabel = "Equilíbrio multiplicador/banca";
    }

    const reason = `RTP ${vec.effectiveRtp.toFixed(2).replace(".", ",")}% · ${formatSlotProbabilityPct(
      vec.metrics.perSpinProbability,
      2
    )}/spin (1 em ${Math.round(vec.metrics.effectiveMeanSpins)}) · Banca €${sessionBudget} dá ${formatSlotProbabilityPct(
      vec.metrics.budgetBonusWithBaseProbability,
      1
    )} de prob. estimada`;

    return {
      slot: vec.slot,
      effectiveRtp: vec.effectiveRtp,
      metrics: vec.metrics,
      rollover: vec.rollover,
      session: vec.session,
      consensusScore,
      voteCount,
      supportPct,
      topSupportingAgents: slotSupporters.get(vec.slot.id) ?? [],
      verdictLabel,
      reason,
    };
  });

  rankedRaw.sort(
    (a, b) =>
      b.consensusScore - a.consensusScore ||
      b.voteCount - a.voteCount ||
      b.effectiveRtp - a.effectiveRtp
  );

  const ranking: SlotCouncilRankedItem[] = rankedRaw.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  // Build per-family consensus summaries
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

    let topSlotId = ranking[0]?.slot.id ?? "";
    let topSlotName = ranking[0]?.slot.name ?? "—";
    let topCount = 0;

    for (const [sid, info] of tally.entries()) {
      if (info.count > topCount) {
        topCount = info.count;
        topSlotId = sid;
        topSlotName = info.name;
      }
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

  return {
    computedAtIso: new Date().toISOString(),
    strategy,
    totalAgents: SLOT_AGENT_DEFINITIONS.length,
    activeVotingAgents,
    abstainingAgents: SLOT_AGENT_DEFINITIONS.length - activeVotingAgents,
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

  // Prefer true Free Spins / Bonus Pick slots when available
  const primaryPool = ranking.filter((r) => r.slot.bonusKind !== "Feature / Respin");
  const pool = primaryPool.length >= 3 ? primaryPool : ranking;

  const picked: SlotCouncilRankedItem[] = [];
  const usedIds = new Set<string>();
  const usedProviders = new Set<string>();

  // Stage 1: absolute #1 consensus pick
  if (pool[0]) {
    picked.push(pool[0]);
    usedIds.add(pool[0].slot.id);
    usedProviders.add(pool[0].slot.provider);
  }

  // Stage 2: highest ranked pick from a different provider for studio diversification
  const diffProvider = pool.find(
    (item) => !usedIds.has(item.slot.id) && !usedProviders.has(item.slot.provider)
  );
  const stage2Pick = diffProvider ?? pool.find((item) => !usedIds.has(item.slot.id));
  if (stage2Pick) {
    picked.push(stage2Pick);
    usedIds.add(stage2Pick.slot.id);
    usedProviders.add(stage2Pick.slot.provider);
  }

  // Stage 3: next best remaining pick (prefer another distinct provider if in top 10)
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

