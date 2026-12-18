export type SlotVolatility = "Baixa" | "Média" | "Média-Alta" | "Alta" | "Extrema";

export type SlotProvider =
  | "Pragmatic Play"
  | "Play'n GO"
  | "Hacksaw Gaming"
  | "NetEnt"
  | "Amusnet"
  | "Relax Gaming"
  | "Push Gaming"
  | "Nolimit City"
  | "ELK Studios"
  | "Red Tiger"
  | "Big Time Gaming"
  | "Thunderkick";

export type SlotEntry = {
  id: string;
  name: string;
  provider: SlotProvider;
  rtpDefault: number; // percentage e.g. 96.50
  rtpRangeNote: string;
  volatility: SlotVolatility;
  maxWinMultiplier: number;
  hitFrequencyPct: number; // base win frequency %
  bonusFrequencySpins: number; // natural average 1 in N spins
  bonusKind: "Free Spins" | "Feature / Respin" | "Bonus Pick / Free Spins";
  bonusDescription: string;
  anteBetSupported: boolean;
  anteBetCostFactor?: number; // e.g. 1.25 (+25% stake)
  anteBetMultiplier?: number; // e.g. 2.0 (doubles bonus probability)
  dataBasis: "Matemática do fornecedor" | "Amostra agregada de trackers";
  notes: string;
  seasonalTag?: "Natal";
};

export type SlotSessionStats = {
  slotId: string;
  spins: number;
  bonuses: number;
  spinsSinceLastBonus: number;
  totalWagered: number;
  totalBonusReturned: number;
  lastUpdatedAt: string;
};

export type SlotProbabilityBreakdown = {
  effectiveMeanSpins: number;
  perSpinProbability: number; // 0..1
  effectiveSpinCost: number;
  budgetSpins: number;
  budgetEffectiveSpinsWithBase: number;
  budgetBonusProbability: number; // 0..1 strict budget spins
  budgetBonusWithBaseProbability: number; // 0..1 realistic budget churn with base-game wins
  next25SpinsProbability: number;
  next50SpinsProbability: number;
  next100SpinsProbability: number;
  next200SpinsProbability: number;
  next60sProbability: number;
  next5mProbability: number;
  next15mProbability: number;
  expectedBonusesPerHour: number;
  expectedHourlyLossEur: number;
  spinsFor25Pct: number;
  spinsFor50Pct: number;
  spinsFor75Pct: number;
  spinsFor90Pct: number;
  spinsFor95Pct: number;
  recommendedBudget50Pct: number;
  recommendedBudget75Pct: number;
  liveCadenceSpins: number;
  liveElapsedBonusProbability: number;
  expectedSecondsToBonus: number;
  empiricalRate: number | null;
  posteriorPerSpinProbability: number;
  confidenceInterval95: {
    lowerPct: number;
    upperPct: number;
    marginPct: number;
  };
  certaintyScore: number;
  certaintyLabel: "Alta Certeza" | "Certeza Sólida" | "Certeza Moderada" | "Alta Variância";
  certaintySummary: string;
};

export type SlotMonteCarloResult = {
  slotId: string;
  trials: number;
  budget: number;
  effectiveSpinCost: number;
  sessionsWithBonusPct: number;
  avgSpinsPlayed: number;
  medianSpinsToBonus: number | null;
  p90SpinsToBonus: number | null;
  avgBonusesPerSession: number;
  simulatedRtpPct: number;
  buckets: {
    fast: number; // <= 50 spins
    medium: number; // 51..150 spins
    long: number; // 151..300 spins
    veryLongOrNone: number; // > 300 or no bonus before bust
  };
};

export type SlotFidelityAudit = {
  slotId: string;
  fidelityScore: number; // 0..100
  fidelityTier: "Máxima (Oficial + RTP Confirmado)" | "Alta (Dados Oficiais)" | "Sólida (Trackers + RTP Confirmado)" | "Moderada (Estimativa & RTP Variável)";
  dataSourceLabel: SlotEntry["dataBasis"];
  frequencyUncertaintyPct: number;
  meanSpinsConfidenceLow: number;
  meanSpinsConfidenceHigh: number;
  rtpConfirmed: boolean;
  isSingleRtpStudio: boolean;
  rtpStatusLabel: string;
  minPossibleRtp: number;
  maxPossibleRtp: number;
  effectiveRtp: number;
  worstCaseHourlyLossEur: number;
  empiricalSpins: number;
  empiricalSampleLabel: string;
  truthStatement: string;
};

export type SlotRolloverAnalysis = {
  slot: SlotEntry;
  effectiveRtp: number;
  requiredWagering: number;
  requiredSpins: number;
  expectedLoss: number;
  expectedNetValue: number;
  expectedBonuses: number;
  perSpinProbability: number;
};

export type SlotRankingStrategy =
  | "balanced"
  | "fast-bonus"
  | "bankroll-shield"
  | "high-ceiling";

export type RankedSlotEntry = {
  rank: number;
  slot: SlotEntry;
  score: number; // 0..100
  effectiveRtp: number;
  metrics: SlotProbabilityBreakdown;
  session: SlotSessionStats | null;
  verdictLabel: string;
  reason: string;
};

export type BetclicProbeStatus = {
  checkedAt: string;
  betclicLiveFeed: "blocked_403" | "available" | "unreachable";
  httpStatus: number | null;
  note: string;
};

export type SlotSessionRiskMetrics = {
  slotId: string;
  sessionBudget: number;
  effectiveSpinCost: number;
  probHitBonusBeforeBust: number;
  riskOfRuin20SpinsPct: number;
  riskOfRuinSessionPct: number;
  maxSafeBetPerSpinEur: number;
  recommendedStopLossEur: number;
  recommendedTakeProfitEur: number;
  bankrollHealthLabel: "Confortável" | "Moderado" | "Risco Elevado" | "Subcapitalizado";
};

export type SlotCycleTone = "positive" | "info" | "warning" | "neutral";

export type SlotBonusForecast = {
  slotId: string;
  eta: {
    medianEtaSeconds: number;
    meanEtaSeconds: number;
    likelyWindowEndSeconds: number;
    p90EtaSeconds: number;
    medianEtaClock: string;
    meanEtaClock: string;
    likelyWindowEndClock: string;
    p90EtaClock: string;
    bestWindowClockLabel: string;
    next10mProbability: number;
    next30mProbability: number;
  };
  cycle: {
    trackedSpins: number;
    cycleSource: "sessão real" | "ritmo ao segundo";
    cycleProgressPct: number;
    cumulativeProbReached: number;
    spinsRemainingTo50Pct: number;
    spinsRemainingToMean: number;
    spinsRemainingTo75Pct: number;
    spinsRemainingTo90Pct: number;
    secondsRemainingTo75Pct: number;
    zScore: number | null;
    statusLabel: string;
    statusTone: SlotCycleTone;
    statusDetail: string;
  };
  quantity: {
    expectedBonusesInBudget: number;
    likelyBonusesMin: number;
    likelyBonusesMax: number;
    likelyBonusesRangeLabel: string;
    probZeroBonuses: number;
    probAtLeast1Bonus: number;
    probAtLeast2Bonuses: number;
    probAtLeast3Bonuses: number;
    expectedBonusesIn1Hour: number;
    expectedBonusesIn2Hours: number;
    estimatedBonusAvgMult: number;
    estimatedBonusTotalEur: number;
    quantitySummary: string;
  };
};

export const SLOT_SESSIONS_STORAGE_KEY = "marb0ro-bets:betclic-slot-sessions:v1";
export const SLOT_SESSIONS_RESET_AT_KEY = "marb0ro-bets:betclic-slot-sessions-reset-at:v1";
export const SLOT_SESSIONS_DELETED_AT_KEY = "marb0ro-bets:betclic-slot-sessions-deleted-at:v1";
export const SLOT_FAVORITES_STORAGE_KEY = "marb0ro-bets:betclic-slot-favorites:v1";
export const SLOT_FAVORITES_UPDATED_AT_KEY = "marb0ro-bets:betclic-slot-favorites-updated-at:v1";
export const SLOT_RTP_OVERRIDES_STORAGE_KEY = "marb0ro-bets:betclic-slot-rtp-overrides:v1";
export const SLOT_RTP_OVERRIDES_UPDATED_AT_KEY = "marb0ro-bets:betclic-slot-rtp-overrides-updated-at:v1";

export const BETCLIC_PT_SLOTS: SlotEntry[] = [
  {
    id: "blood-suckers",
    name: "Blood Suckers",
    provider: "NetEnt",
    rtpDefault: 98.0,
    rtpRangeNote: "RTP máximo referência 98,00% (confirmar no ícone (i) na Betclic)",
    volatility: "Baixa",
    maxWinMultiplier: 1014,
    hitFrequencyPct: 45.0,
    bonusFrequencySpins: 43,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Jogo Bónus Pick (3+ Estacas) + 10 Free Spins (3+ Scatters)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Frequência de entrada em bónus mais alta entre os clássicos presentes na Betclic Portugal.",
  },
  {
    id: "starburst",
    name: "Starburst",
    provider: "NetEnt",
    rtpDefault: 96.09,
    rtpRangeNote: "RTP padrão NetEnt 96,09%",
    volatility: "Baixa",
    maxWinMultiplier: 500,
    hitFrequencyPct: 22.7,
    bonusFrequencySpins: 12,
    bonusKind: "Feature / Respin",
    bonusDescription: "Starburst Wild Expansivo com até 3 Respins (sem Free Spins)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Não tem ronda tradicional de Free Spins; a probabilidade refere-se ao disparo do Wild Respin.",
  },
  {
    id: "20-golden-coins",
    name: "20 Golden Coins",
    provider: "Amusnet",
    rtpDefault: 95.88,
    rtpRangeNote: "RTP certificado Amusnet 95,88%",
    volatility: "Baixa",
    maxWinMultiplier: 1000,
    hitFrequencyPct: 24.0,
    bonusFrequencySpins: 85,
    bonusKind: "Feature / Respin",
    bonusDescription: "Coleta Bonus Coins (Mealheiro) + Jackpot Cards aleatório",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot de frutas popular na Betclic.pt; não possui Free Spins tradicionais, mas sim recolha de moedas.",
  },
  {
    id: "big-bass-splash",
    name: "Big Bass Splash",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,60% e 96,71% consoante operador",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 13.7,
    bonusFrequencySpins: 113,
    bonusKind: "Free Spins",
    bonusDescription: "Rodadas Grátis (3+ Scatters) com modificadores do pescador",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Uma das slots de pesca com maior cadência natural de Free Spins da série Big Bass.",
  },
  {
    id: "wolf-gold",
    name: "Wolf Gold",
    provider: "Pragmatic Play",
    rtpDefault: 96.01,
    rtpRangeNote: "RTP padrão Pragmatic Play 96,01%",
    volatility: "Média",
    maxWinMultiplier: 2500,
    hitFrequencyPct: 24.0,
    bonusFrequencySpins: 123,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Free Spins (3 Scatters) ou Money Respin (6+ Luas Cheias)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Probabilidade combinada de ativar Free Spins ou a ronda Money Respin de jackpots.",
  },
  {
    id: "gonzos-quest",
    name: "Gonzo's Quest",
    provider: "NetEnt",
    rtpDefault: 95.97,
    rtpRangeNote: "RTP padrão NetEnt 95,97%",
    volatility: "Média-Alta",
    maxWinMultiplier: 2500,
    hitFrequencyPct: 41.1,
    bonusFrequencySpins: 140,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Falls (3+ Símbolos Dourados) com multiplicadores até 15x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cascata Avalanche com frequência elevada de pequenos prémios no jogo base.",
  },
  {
    id: "big-bass-amazon-xtreme",
    name: "Big Bass Amazon Xtreme",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,05% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 14.5,
    bonusFrequencySpins: 148,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins na Amazónia com seleção de jarros modificadores",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Inclui fase de escolha pré-bónus e recolha progressiva de multiplicadores do pescador.",
  },
  {
    id: "hand-of-anubis",
    name: "Hand of Anubis",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.24,
    rtpRangeNote: "Configurável entre ~92,28% e 96,24%",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 36.9,
    bonusFrequencySpins: 171,
    bonusKind: "Free Spins",
    bonusDescription: "Underworld (3 Scatters) ou Judgment Bonus (4 Scatters)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Grelha 5x6 em cluster; Soul Orbs no jogo base podem gerar picos sem entrar em bónus.",
  },
  {
    id: "legacy-of-dead",
    name: "Legacy of Dead",
    provider: "Play'n GO",
    rtpDefault: 96.58,
    rtpRangeNote: "Configurável entre ~94,51% e 96,58%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 22.5,
    bonusFrequencySpins: 173,
    bonusKind: "Free Spins",
    bonusDescription: "8 Free Spins (3+ Altares) com até 9 símbolos expansivos",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Mecânica clássica 'Book of' muito presente em campanhas na Betclic Portugal.",
  },
  {
    id: "book-of-dead",
    name: "Rich Wilde and the Book of Dead",
    provider: "Play'n GO",
    rtpDefault: 96.21,
    rtpRangeNote: "Configurável entre ~94,25% e 96,21%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 29.0,
    bonusFrequencySpins: 174,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (3+ Livros) com símbolo especial expansivo",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Referência da Play'n GO em Portugal; variância forte concentrada no símbolo expansivo.",
  },
  {
    id: "dead-or-alive-2",
    name: "Dead or Alive 2",
    provider: "NetEnt",
    rtpDefault: 96.82,
    rtpRangeNote: "RTP padrão NetEnt 96,82%",
    volatility: "Extrema",
    maxWinMultiplier: 111111,
    hitFrequencyPct: 29.8,
    bonusFrequencySpins: 175,
    bonusKind: "Free Spins",
    bonusDescription: "Escolha de 3 bónus (Train Heist, Old Saloon ou High Noon)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Apesar da entrada média ~1 em 175, a maior parte dos retornos concentra-se no modo High Noon.",
  },
  {
    id: "chaos-crew-2",
    name: "Chaos Crew 2",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.27,
    rtpRangeNote: "Configurável entre ~92,41% e 96,27%",
    volatility: "Extrema",
    maxWinMultiplier: 20000,
    hitFrequencyPct: 27.0,
    bonusFrequencySpins: 178,
    bonusKind: "Free Spins",
    bonusDescription: "Bonus Cranky Cat com vidas resetáveis e multiplicadores por rolo",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Sequela Hacksaw muito procurada na Betclic.pt com teto até 20.000x a aposta.",
  },
  {
    id: "5-lions-megaways",
    name: "5 Lions Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 28.0,
    bonusFrequencySpins: 180,
    bonusKind: "Free Spins",
    bonusDescription: "7 opções de Free Spins (de 25 spins a multiplicadores Wild até 40x)",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Permite escolher volatilidade do bónus; Aposta Ante (+25%) duplica a entrada em Free Spins.",
  },
  {
    id: "big-bass-bonanza",
    name: "Big Bass Bonanza",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,62% e 96,71%",
    volatility: "Média-Alta",
    maxWinMultiplier: 2100,
    hitFrequencyPct: 13.6,
    bonusFrequencySpins: 182,
    bonusKind: "Free Spins",
    bonusDescription: "10 a 20 Free Spins (3–5 Scatters) com recolha de peixes",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Versão original da saga Big Bass; menos modificadores pré-bónus que a Splash.",
  },
  {
    id: "rise-of-olympus-100",
    name: "Rise of Olympus 100",
    provider: "Play'n GO",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~91,20% e 96,20%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 27.0,
    bonusFrequencySpins: 190,
    bonusKind: "Free Spins",
    bonusDescription: "Limpeza de grelha 5x5 após Trinity (Hades, Poseidon ou Zeus)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Multiplicador cumulativo até 100x durante as cascatas e Free Spins.",
  },
  {
    id: "moon-princess-100",
    name: "Moon Princess 100",
    provider: "Play'n GO",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~91,20% e 96,20%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 26.5,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "Clear the Grid após Trinity até 100 Free Spins com 100x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão turbinada da clássica Moon Princess com teto multiplicador de 100x.",
  },
  {
    id: "rip-city",
    name: "RIP City",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.22,
    rtpRangeNote: "Configurável entre ~92,30% e 96,22%",
    volatility: "Média-Alta",
    maxWinMultiplier: 12500,
    hitFrequencyPct: 23.0,
    bonusFrequencySpins: 196,
    bonusKind: "Free Spins",
    bonusDescription: "Ro$$ Bonus (3 Scatters) ou Maxx Bonus (4 Scatters)",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Wild Cats expansivos que aplicam multiplicadores quando atravessam Wilds.",
  },
  {
    id: "sweet-bonanza",
    name: "Sweet Bonanza",
    provider: "Pragmatic Play",
    rtpDefault: 96.51,
    rtpRangeNote: "Configurável entre ~94,50% e 96,51%",
    volatility: "Média-Alta",
    maxWinMultiplier: 21175,
    hitFrequencyPct: 42.9,
    bonusFrequencySpins: 198,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (4+ Pirulitos) com bombas multiplicadoras até 100x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Com Aposta Ante (+25%) na própria slot, a probabilidade natural de bónus duplica para ~1 em 99 spins.",
  },
  {
    id: "dog-house-megaways",
    name: "The Dog House Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.55,
    rtpRangeNote: "Configurável entre ~94,55% e 96,55%",
    volatility: "Alta",
    maxWinMultiplier: 12305,
    hitFrequencyPct: 23.8,
    bonusFrequencySpins: 209,
    bonusKind: "Free Spins",
    bonusDescription: "Sticky Wilds ou Raining Wilds Free Spins (3+ Patas)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Até 117.649 linhas Megaways; variância elevada nos Sticky Wilds.",
  },
  {
    id: "le-bandit",
    name: "Le Bandit",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.34,
    rtpRangeNote: "Configurável entre ~92,17% e 96,34%",
    volatility: "Média",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 32.5,
    bonusFrequencySpins: 210,
    bonusKind: "Free Spins",
    bonusDescription: "Luck of the Bandit (3+ Scatters) com quadrados dourados",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Um dos títulos mais jogados da Hacksaw Gaming em Portugal; volatilidade média equilibrada.",
  },
  {
    id: "gates-of-olympus",
    name: "Gates of Olympus",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50% (inclui versão Betclic)",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 29.0,
    bonusFrequencySpins: 224,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins (4+ Scatters Zeus) com multiplicador global acumulativo",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Com Aposta Ante (+25%) ativa, a taxa média melhora de ~1 em 224 para ~1 em 112 spins.",
  },
  {
    id: "zeus-vs-hades",
    name: "Zeus vs Hades – Gods of War",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,05% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 15.5,
    bonusFrequencySpins: 225,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins com Expanding Wilds multiplicadores (Modo Olympus)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "No modo Olympus dispara ~1 em 225 spins; se mudares para modo Hades cai para ~1 em 402 spins.",
  },
  {
    id: "release-the-bison",
    name: "Release the Bison",
    provider: "Pragmatic Play",
    rtpDefault: 96.54,
    rtpRangeNote: "Configurável entre ~94,49% e 96,54%",
    volatility: "Alta",
    maxWinMultiplier: 3000,
    hitFrequencyPct: 29.0,
    bonusFrequencySpins: 263,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins (3+ Scatters) determinadas pela Roda de Multiplicadores",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Com Aposta Ante (+25%) aumenta para ~1 em 132 spins; Wilds errantes no bónus.",
  },
  {
    id: "wanted-dead-or-a-wild",
    name: "Wanted Dead or a Wild",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.38,
    rtpRangeNote: "Configurável entre ~92,33% e 96,38%",
    volatility: "Extrema",
    maxWinMultiplier: 12500,
    hitFrequencyPct: 19.3,
    bonusFrequencySpins: 266,
    bonusKind: "Free Spins",
    bonusDescription: "Great Train Robbery, Duel at Dawn ou Dead Man's Hand",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Alta dispersão nos duelos VS; séries longas sem bónus são estatisticamente normais.",
  },
  {
    id: "sugar-rush-1000",
    name: "Sugar Rush 1000",
    provider: "Pragmatic Play",
    rtpDefault: 96.53,
    rtpRangeNote: "Configurável entre ~94,50% e 96,53%",
    volatility: "Extrema",
    maxWinMultiplier: 25000,
    hitFrequencyPct: 34.5,
    bonusFrequencySpins: 323,
    bonusKind: "Free Spins",
    bonusDescription: "10–30 Free Spins (3–7 Scatters) com casas multiplicadoras até 1024x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Grelha 7x7 em cluster; entrada de bónus exigente mas teto de ganho de 25.000x.",
  },
  {
    id: "fruit-party",
    name: "Fruit Party",
    provider: "Pragmatic Play",
    rtpDefault: 96.47,
    rtpRangeNote: "Configurável entre ~94,50% e 96,47%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 37.2,
    bonusFrequencySpins: 404,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (3+ Pêssegos Dourados) com multiplicadores 2x/4x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cluster 7x7 com elevada frequência de ganhos base (37,2%), mas bónus mais espaçado.",
  },
  {
    id: "starlight-princess-1000",
    name: "Starlight Princess 1000",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,00% e 96,50%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 28.6,
    bonusFrequencySpins: 438,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins (4+ Scatters) com multiplicadores até 1.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Motor idêntico à Gates of Olympus 1000; Ante Bet (+25%) reduz média para ~1 em 219 spins.",
  },
  {
    id: "gates-of-olympus-1000",
    name: "Gates of Olympus 1000",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 28.5,
    bonusFrequencySpins: 448,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins (4+ Scatters) com multiplicadores até 1.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão extrema de Gates of Olympus; Ante Bet (+25%) reduz média teórica para ~1 em 224 spins.",
  },
  {
    id: "sweet-bonanza-1000",
    name: "Sweet Bonanza 1000",
    provider: "Pragmatic Play",
    rtpDefault: 96.53,
    rtpRangeNote: "Configurável entre ~94,50% e 96,53%",
    volatility: "Extrema",
    maxWinMultiplier: 25000,
    hitFrequencyPct: 42.9,
    bonusFrequencySpins: 450,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (4+ Scatters) com bombas até 1.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Multiplicador máximo até 25.000x; ativar Ante Bet duplica probabilidade natural por spin.",
  },
  {
    id: "divine-fortune",
    name: "Divine Fortune",
    provider: "NetEnt",
    rtpDefault: 96.59,
    rtpRangeNote: "RTP padrão NetEnt 96,59% (inclui contribuição para jackpots)",
    volatility: "Média",
    maxWinMultiplier: 600,
    hitFrequencyPct: 20.3,
    bonusFrequencySpins: 96,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Falling Wilds Respins + Free Spins + Jackpot Bonus Game",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Clássico da Betclic Portugal com Jackpots progressivos e respins frequentes.",
  },
  {
    id: "fire-joker",
    name: "Fire Joker",
    provider: "Play'n GO",
    rtpDefault: 96.15,
    rtpRangeNote: "Configurável entre ~94,23% e 96,15%",
    volatility: "Média",
    maxWinMultiplier: 800,
    hitFrequencyPct: 27.5,
    bonusFrequencySpins: 48,
    bonusKind: "Feature / Respin",
    bonusDescription: "Respin of Fire + Wheel of Multipliers até 10x (sem Free Spins)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot 3x3 rápida; funcionalidade principal é a Roda de Multiplicadores e Respin de Fogo.",
  },
  {
    id: "starlight-princess",
    name: "Starlight Princess",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 28.9,
    bonusFrequencySpins: 185,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins (4+ Scatters) com multiplicadores acumulativos até 500x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Versão clássica mais frequente em bónus que a versão 1000; Ante Bet duplica entrada.",
  },
  {
    id: "buffalo-king-megaways",
    name: "Buffalo King Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.52,
    rtpRangeNote: "Configurável entre ~94,51% e 96,52%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 25.0,
    bonusFrequencySpins: 446,
    bonusKind: "Free Spins",
    bonusDescription: "12–22 Free Spins com Wilds multiplicadores acumuláveis até 5x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Até 200.704 linhas Megaways; entrada exigente mas grande potencial em cascatas no bónus.",
  },
  // Especial Natal & Clássicos Betclic Portugal
  {
    id: "sweet-bonanza-xmas",
    name: "Sweet Bonanza Xmas",
    provider: "Pragmatic Play",
    rtpDefault: 96.48,
    rtpRangeNote: "Configurável entre ~94,50% e 96,48%",
    volatility: "Média-Alta",
    maxWinMultiplier: 21100,
    hitFrequencyPct: 42.9,
    bonusFrequencySpins: 198,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins nevadas (4+ Chupa-Chups) com bombas multiplicadoras até 100x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Edição de Natal da Sweet Bonanza; com Aposta Ante (+25%) duplica a frequência de entrada para ~1 em 99 spins.",
    seasonalTag: "Natal",
  },
  {
    id: "christmas-big-bass-bonanza",
    name: "Christmas Big Bass Bonanza",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,62% e 96,71%",
    volatility: "Média-Alta",
    maxWinMultiplier: 2100,
    hitFrequencyPct: 13.6,
    bonusFrequencySpins: 182,
    bonusKind: "Free Spins",
    bonusDescription: "10–20 Free Spins com Pai Natal Pescador a recolher valores festivos",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão natalícia do clássico Big Bass com RTP máximo de 96,71% e recolha progressiva de multiplicadores.",
    seasonalTag: "Natal",
  },
  {
    id: "bigger-bass-blizzard",
    name: "Bigger Bass Blizzard - Christmas Catch",
    provider: "Pragmatic Play",
    rtpDefault: 96.08,
    rtpRangeNote: "Configurável entre ~94,07% e 96,08%",
    volatility: "Alta",
    maxWinMultiplier: 4000,
    hitFrequencyPct: 13.9,
    bonusFrequencySpins: 137,
    bonusKind: "Free Spins",
    bonusDescription: "10–20 Free Spins no gelo (3–5 Scatters) com pesca de peixes até 4.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Uma das slots de Natal com melhor cadência de bónus (~1 em 137 spins; ~1 em 69 com Ante).",
    seasonalTag: "Natal",
  },
  {
    id: "big-bass-christmas-bash",
    name: "Big Bass Christmas Bash",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,60% e 96,71%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 13.7,
    bonusFrequencySpins: 113,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins festivas com pré-modificadores de neve e dinamite",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Motor da Big Bass Splash em versão Natal; cadência muito forte de ~1 em 113 spins.",
    seasonalTag: "Natal",
  },
  {
    id: "gates-of-olympus-xmas-1000",
    name: "Gates of Olympus Xmas 1000",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 28.5,
    bonusFrequencySpins: 448,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins com Zeus Natalício e orbes multiplicadores até 1.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Destaque sazonais de dezembro na Betclic; Ante Bet reduz espera média para ~1 em 224 spins.",
    seasonalTag: "Natal",
  },
  {
    id: "sugar-rush-xmas",
    name: "Sugar Rush Xmas",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 34.5,
    bonusFrequencySpins: 323,
    bonusKind: "Free Spins",
    bonusDescription: "10–30 Free Spins em grelha 7x7 gelada com casas multiplicadoras até 128x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão invernal da Sugar Rush com cluster pays e multiplicadores persistentes durante todo o bónus.",
    seasonalTag: "Natal",
  },
  {
    id: "starlight-christmas",
    name: "Starlight Christmas",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 28.9,
    bonusFrequencySpins: 185,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins festivas (4+ Gatos) com multiplicadores acumulados até 500x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Equivalente natalício de Starlight Princess; excelente equilíbrio para caçar bónus com Ante Bet (~1/93).",
    seasonalTag: "Natal",
  },
  {
    id: "santas-great-gifts",
    name: "Santa's Great Gifts",
    provider: "Pragmatic Play",
    rtpDefault: 96.25,
    rtpRangeNote: "Configurável entre ~94,24% e 96,25%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 30.5,
    bonusFrequencySpins: 248,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins progressivas de 4 níveis com presentes multiplicadores até 100x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Recolha de presentes sobe o nível mínimo dos multiplicadores ao longo do bónus.",
    seasonalTag: "Natal",
  },
  {
    id: "ding-dong-christmas-bells",
    name: "Ding Dong Christmas Bells",
    provider: "Pragmatic Play",
    rtpDefault: 96.05,
    rtpRangeNote: "Configurável entre ~94,00% e 96,05%",
    volatility: "Alta",
    maxWinMultiplier: 2100,
    hitFrequencyPct: 22.5,
    bonusFrequencySpins: 132,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins ativadas por Sinos da árvore de Natal que permanecem ativos",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Os sinos ativados acima dos rolos podem disparar Free Spins aleatoriamente ou na sequência.",
    seasonalTag: "Natal",
  },
  {
    id: "moon-princess-christmas-kingdom",
    name: "Moon Princess Christmas Kingdom",
    provider: "Play'n GO",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~91,20% e 96,20%",
    volatility: "Alta",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 27.0,
    bonusFrequencySpins: 192,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins (até 150) após limpeza de grelha natalícia com azevinho multiplicador",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Edição de Natal da saga Moon Princess com teto até 15.000x a aposta.",
    seasonalTag: "Natal",
  },
  {
    id: "holiday-spirits",
    name: "Holiday Spirits",
    provider: "Play'n GO",
    rtpDefault: 96.29,
    rtpRangeNote: "Configurável entre ~94,25% e 96,29%",
    volatility: "Média",
    maxWinMultiplier: 1600,
    hitFrequencyPct: 24.8,
    bonusFrequencySpins: 58,
    bonusKind: "Feature / Respin",
    bonusDescription: "Win Spins dos Fantasmas do Natal (Passado, Presente, Futuro) + Relógio 10x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot 3x3 temática inspirada em Scrooge com ativações muito frequentes de Win Spins.",
    seasonalTag: "Natal",
  },
  {
    id: "xmas-magic",
    name: "Xmas Magic",
    provider: "Play'n GO",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 4000,
    hitFrequencyPct: 25.5,
    bonusFrequencySpins: 146,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (3+ Pais Natais) com 2 Wilds empilhados garantidos por ronda",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "50 linhas clássicas Play'n GO com acumulação de Wilds empilhados no bónus de Natal.",
    seasonalTag: "Natal",
  },
  {
    id: "secrets-of-christmas",
    name: "Secrets of Christmas",
    provider: "NetEnt",
    rtpDefault: 96.72,
    rtpRangeNote: "RTP padrão NetEnt 96,72%",
    volatility: "Média-Alta",
    maxWinMultiplier: 1425,
    hitFrequencyPct: 29.3,
    bonusFrequencySpins: 135,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Escolha de presentes pré-bónus + 10 Free Spins com Wilds extras e multiplicadores",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Clássico natalício NetEnt com RTP elevado (96,72%) e escolha interativa de extras antes das rondas grátis.",
    seasonalTag: "Natal",
  },
  {
    id: "aloha-christmas",
    name: "Aloha! Christmas",
    provider: "NetEnt",
    rtpDefault: 96.0,
    rtpRangeNote: "RTP padrão NetEnt 96,00%",
    volatility: "Média",
    maxWinMultiplier: 3000,
    hitFrequencyPct: 31.0,
    bonusFrequencySpins: 118,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Tiki Bar Free Spins (6 ou 10 rondas c/ multiplicadores) + Mystery Wilds",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cluster Pays natalício de volatilidade média ideal para sessões mais prolongadas.",
    seasonalTag: "Natal",
  },
  {
    id: "reactoonz",
    name: "Reactoonz",
    provider: "Play'n GO",
    rtpDefault: 96.51,
    rtpRangeNote: "Configurável entre ~94,51% e 96,51%",
    volatility: "Alta",
    maxWinMultiplier: 4570,
    hitFrequencyPct: 52.0,
    bonusFrequencySpins: 165,
    bonusKind: "Feature / Respin",
    bonusDescription: "Carga Quantum até Gargantoon 3x3 Wild em grelha 7x7 em cascata",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Um dos títulos Play'n GO mais jogados na Betclic PT; altíssimo acerto base (52%) ajuda a carregar o Gargantoon.",
  },
  {
    id: "the-dog-house",
    name: "The Dog House",
    provider: "Pragmatic Play",
    rtpDefault: 96.51,
    rtpRangeNote: "Configurável entre ~94,51% e 96,51%",
    volatility: "Alta",
    maxWinMultiplier: 6750,
    hitFrequencyPct: 28.1,
    bonusFrequencySpins: 175,
    bonusKind: "Free Spins",
    bonusDescription: "9–27 Free Spins com Sticky Wilds multiplicadores 2x/3x nos rolos centrais",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Versão clássica 20 linhas; entra em bónus ligeiramente mais depressa que a versão Megaways.",
  },
  {
    id: "madame-destiny-megaways",
    name: "Madame Destiny Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.56,
    rtpRangeNote: "Configurável entre ~94,60% e 96,56%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 25.8,
    bonusFrequencySpins: 210,
    bonusKind: "Free Spins",
    bonusDescription: "Roda da Fortuna (spins + multiplicador até 25x) com Wilds 2x em todos os prémios",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Aposta Ante (+25%) duplica a probabilidade de ativar a roda de Free Spins (~1 em 105 spins).",
  },
  {
    id: "great-rhino-megaways",
    name: "Great Rhino Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.58,
    rtpRangeNote: "Configurável entre ~94,68% e 96,58%",
    volatility: "Alta",
    maxWinMultiplier: 20000,
    hitFrequencyPct: 28.3,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "Escolha de Free Spins + multiplicador progressivo ilimitado em cascatas",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Primeiro Megaways da Pragmatic na Betclic com teto até 20.000x e opção Ante Bet.",
  },
  {
    id: "sugar-rush",
    name: "Sugar Rush",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 34.5,
    bonusFrequencySpins: 323,
    bonusKind: "Free Spins",
    bonusDescription: "10–30 Free Spins em cluster 7x7 com posições multiplicadoras até 128x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão clássica da Sugar Rush muito popular na Betclic Portugal.",
  },
  {
    id: "big-bass-hold-and-spinner",
    name: "Big Bass Hold & Spinner",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,07% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 13.8,
    bonusFrequencySpins: 118,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Free Spins do pescador OU ronda Hold & Spinner com moedas até 2.000x",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Dupla via de bónus (Moedas + Free Spins) melhora a taxa combinada de entrada especial.",
  },
  {
    id: "40-super-hot",
    name: "40 Super Hot",
    provider: "Amusnet",
    rtpDefault: 95.81,
    rtpRangeNote: "RTP certificado Amusnet 95,81%",
    volatility: "Baixa",
    maxWinMultiplier: 1000,
    hitFrequencyPct: 26.5,
    bonusFrequencySpins: 82,
    bonusKind: "Feature / Respin",
    bonusDescription: "Jackpot Cards aleatório de 4 níveis + combinações empilhadas de 7s",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Um dos clássicos Amusnet com maior volume na Betclic PT; ritmo regular e baixa volatilidade.",
  },
  {
    id: "shining-crown",
    name: "Shining Crown",
    provider: "Amusnet",
    rtpDefault: 96.37,
    rtpRangeNote: "RTP certificado Amusnet 96,37%",
    volatility: "Média",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 25.0,
    bonusFrequencySpins: 78,
    bonusKind: "Feature / Respin",
    bonusDescription: "Coroas Wild expansivas nos rolos centrais + Jackpot Cards aleatório",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "RTP sólido de 96,37% na Amusnet; Wild expansivo da coroa compensa ausência de Free Spins.",
  },
  {
    id: "dork-unit",
    name: "Dork Unit",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.24,
    rtpRangeNote: "Configurável entre ~92,38% e 96,24%",
    volatility: "Média",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 33.7,
    bonusFrequencySpins: 168,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Gift Bonanza Respins (3 caixas) ou Dork Spins (3 Lenço) com rolos Wild",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot Hacksaw de volatilidade média muito equilibrada; duas rondas bónus distintas.",
  },
  // Relax Gaming, Push Gaming, Nolimit City, ELK Studios, Red Tiger, Big Time Gaming, Thunderkick & Extras Betclic PT
  {
    id: "book-of-99",
    name: "Book of 99",
    provider: "Relax Gaming",
    rtpDefault: 99.0,
    rtpRangeNote: "RTP máximo fixo Relax Gaming 99,00% (confirmar se disponível na lobby Betclic)",
    volatility: "Alta",
    maxWinMultiplier: 12075,
    hitFrequencyPct: 29.8,
    bonusFrequencySpins: 105,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Free Spins (3+ Livros ou coleção garantida após 99 símbolos Wild recolhidos)",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Maior RTP teórico entre slots populares (99,00%) e barra de recolha de 99 livros garante entrada periódica.",
  },
  {
    id: "money-train-2",
    name: "Money Train 2",
    provider: "Relax Gaming",
    rtpDefault: 96.4,
    rtpRangeNote: "Configurável entre ~94,00% e 96,40%",
    volatility: "Extrema",
    maxWinMultiplier: 50000,
    hitFrequencyPct: 20.0,
    bonusFrequencySpins: 245,
    bonusKind: "Feature / Respin",
    bonusDescription: "Money Cart Bonus com 11 símbolos especiais e teto até 50.000x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Referência absoluta de Hold & Win em Portugal; 2 Scatters no jogo base ativam Respin multiplicador.",
  },
  {
    id: "money-train-3",
    name: "Money Train 3",
    provider: "Relax Gaming",
    rtpDefault: 96.1,
    rtpRangeNote: "Configurável entre ~94,00% e 96,10%",
    volatility: "Extrema",
    maxWinMultiplier: 100000,
    hitFrequencyPct: 21.5,
    bonusFrequencySpins: 255,
    bonusKind: "Feature / Respin",
    bonusDescription: "Money Cart futurista com Tommy Gun Sniper, Absorber e teto 100.000x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Sequela futurista com persistentes que mantêm o multiplicador ativo todas as rondas.",
  },
  {
    id: "money-train-4",
    name: "Money Train 4",
    provider: "Relax Gaming",
    rtpDefault: 96.1,
    rtpRangeNote: "Configurável entre ~94,00% e 96,10%",
    volatility: "Extrema",
    maxWinMultiplier: 150000,
    hitFrequencyPct: 20.1,
    bonusFrequencySpins: 260,
    bonusKind: "Feature / Respin",
    bonusDescription: "Capítulo final Money Cart em grelha expansível até 150.000x a aposta",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Potencial máximo mais elevado da série Relax Gaming; exige banca preparada para alta variância.",
  },
  {
    id: "temple-tumble",
    name: "Temple Tumble Megaways",
    provider: "Relax Gaming",
    rtpDefault: 96.25,
    rtpRangeNote: "Configurável entre ~94,00% e 96,25%",
    volatility: "Alta",
    maxWinMultiplier: 7767,
    hitFrequencyPct: 24.8,
    bonusFrequencySpins: 155,
    bonusKind: "Free Spins",
    bonusDescription: "6 Free Spins após limpar todos os blocos de pedra (3 modos de volatilidade)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cadência mais acessível que a série Money Train com escolha de multiplicadores vs spins extras.",
  },
  {
    id: "iron-bank",
    name: "Iron Bank",
    provider: "Relax Gaming",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~94,00% e 96,20%",
    volatility: "Extrema",
    maxWinMultiplier: 49998,
    hitFrequencyPct: 25.4,
    bonusFrequencySpins: 228,
    bonusKind: "Free Spins",
    bonusDescription: "3 modos de Free Spins (Mystery Symbols, Expanding Wilds ou Multiplier Collect)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Clássico Relax Gaming com escolha estratégica entre estabilidade e teto multiplicador.",
  },
  {
    id: "razor-shark",
    name: "Razor Shark",
    provider: "Push Gaming",
    rtpDefault: 96.7,
    rtpRangeNote: "Configurável entre ~94,06% e 96,70%",
    volatility: "Extrema",
    maxWinMultiplier: 85475,
    hitFrequencyPct: 25.0,
    bonusFrequencySpins: 210,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins com Mystery Stacks Nudge & Reveal e multiplicador crescente infinito",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "RTP máximo elevado (96,70%) mas volatilidade extrema com picos via moedas douradas.",
  },
  {
    id: "jammin-jars",
    name: "Jammin' Jars",
    provider: "Push Gaming",
    rtpDefault: 96.83,
    rtpRangeNote: "Configurável entre ~94,25% e 96,83%",
    volatility: "Extrema",
    maxWinMultiplier: 20000,
    hitFrequencyPct: 28.0,
    bonusFrequencySpins: 218,
    bonusKind: "Free Spins",
    bonusDescription: "6 Free Games (3+ Frascos Wild saltitantes com multiplicadores acumulativos)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Grelha 8x8 cluster pays com RTP referência de 96,83% e frascos multiplicadores móveis.",
  },
  {
    id: "big-bamboo",
    name: "Big Bamboo",
    provider: "Push Gaming",
    rtpDefault: 96.13,
    rtpRangeNote: "Configurável entre ~94,13% e 96,13%",
    volatility: "Extrema",
    maxWinMultiplier: 50000,
    hitFrequencyPct: 22.0,
    bonusFrequencySpins: 235,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins com conversão progressiva de símbolos e multiplicador até 10x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Golden Bamboo no jogo base pode pagar prémios instantâneos ou ativar diretamente Scatters de bónus.",
  },
  {
    id: "razor-returns",
    name: "Razor Returns",
    provider: "Push Gaming",
    rtpDefault: 96.55,
    rtpRangeNote: "Configurável entre ~94,49% e 96,55%",
    volatility: "Extrema",
    maxWinMultiplier: 100000,
    hitFrequencyPct: 24.6,
    bonusFrequencySpins: 222,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins com multiplicador inicial até 25x (3–5 Torpedos) e Razor Reveal",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Evolução direta da Razor Shark com mais modificadores e limite máximo de 100.000x.",
  },
  {
    id: "fat-santa",
    name: "Fat Santa",
    provider: "Push Gaming",
    rtpDefault: 96.45,
    rtpRangeNote: "Configurável entre ~94,15% e 96,45%",
    volatility: "Média-Alta",
    maxWinMultiplier: 6405,
    hitFrequencyPct: 29.5,
    bonusFrequencySpins: 152,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins onde o Pai Natal come tortas de Natal para crescer até Wild 5x5",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Clássico natalício da Push Gaming muito procurado em dezembro pela progressão visual do Pai Natal.",
    seasonalTag: "Natal",
  },
  {
    id: "mental",
    name: "Mental",
    provider: "Nolimit City",
    rtpDefault: 96.08,
    rtpRangeNote: "Configurável entre ~94,20% e 96,08%",
    volatility: "Extrema",
    maxWinMultiplier: 66666,
    hitFrequencyPct: 24.2,
    bonusFrequencySpins: 240,
    bonusKind: "Free Spins",
    bonusDescription: "Autopsy, Lobotomy e Mental Free Spins com Fire Frames e multiplicadores de pacientes",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Uma das slots de variância mais alta do mercado; Fire Frames dividem símbolos no jogo base.",
  },
  {
    id: "san-quentin",
    name: "San Quentin xWays",
    provider: "Nolimit City",
    rtpDefault: 96.03,
    rtpRangeNote: "Configurável entre ~94,11% e 96,03%",
    volatility: "Extrema",
    maxWinMultiplier: 150000,
    hitFrequencyPct: 34.3,
    bonusFrequencySpins: 230,
    bonusKind: "Free Spins",
    bonusDescription: "Lockdown Spins (3–5 Guardas) com Jumping Wilds multiplicadores até 150.000x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Acerto base surpreendentemente frequente (34,3%) graças às células Enhancer de topo e fundo.",
  },
  {
    id: "fire-in-the-hole",
    name: "Fire in the Hole xBomb",
    provider: "Nolimit City",
    rtpDefault: 96.06,
    rtpRangeNote: "Configurável entre ~94,11% e 96,06%",
    volatility: "Extrema",
    maxWinMultiplier: 60000,
    hitFrequencyPct: 25.9,
    bonusFrequencySpins: 205,
    bonusKind: "Feature / Respin",
    bonusDescription: "Lucky Wagon Spins (3–5 Scatters) com carrinhos de mineiro, dinamite e anões",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Mecânica Collapsing Mine até 46.656 formas de ganho e Hold & Win de alta tensão.",
  },
  {
    id: "tombstone-rip",
    name: "Tombstone RIP",
    provider: "Nolimit City",
    rtpDefault: 96.08,
    rtpRangeNote: "Configurável entre ~94,08% e 96,08%",
    volatility: "Extrema",
    maxWinMultiplier: 300000,
    hitFrequencyPct: 9.1,
    bonusFrequencySpins: 194,
    bonusKind: "Free Spins",
    bonusDescription: "Hang 'em High (3 Scatters) e Boothill Free Spins com multiplicadores até 300.000x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Hit rate base baixo (9,1%) — praticamente todo o RTP concentra-se nos dois modos de bónus.",
  },
  {
    id: "deadwood",
    name: "Deadwood",
    provider: "Nolimit City",
    rtpDefault: 96.03,
    rtpRangeNote: "Configurável entre ~94,14% e 96,03%",
    volatility: "Extrema",
    maxWinMultiplier: 13950,
    hitFrequencyPct: 27.6,
    bonusFrequencySpins: 188,
    bonusKind: "Free Spins",
    bonusDescription: "Hunter Spins ou Gunslinger Free Spins (3+ Estrelas) com xNudge Wilds",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "xNudge Wilds deslizantes aumentam +1x por posição; entrada média mais acessível da Nolimit.",
  },
  {
    id: "east-coast-vs-west-coast",
    name: "East Coast vs West Coast",
    provider: "Nolimit City",
    rtpDefault: 96.04,
    rtpRangeNote: "Configurável entre ~94,00% e 96,04%",
    volatility: "Extrema",
    maxWinMultiplier: 30618,
    hitFrequencyPct: 23.0,
    bonusFrequencySpins: 214,
    bonusKind: "Free Spins",
    bonusDescription: "East Coast, West Coast ou Coast to Coast Free Spins com Drive-By Respins",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "2 Scatters disparam Drive-By Respin no jogo base enquanto 3+ abrem escolha de bónus.",
  },
  {
    id: "pirots-2",
    name: "Pirots 2",
    provider: "ELK Studios",
    rtpDefault: 94.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 94,00%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 24.5,
    bonusFrequencySpins: 165,
    bonusKind: "Free Spins",
    bonusDescription: "Free Drops (3 Scatters) com papagaios coletores CollectR em grelha 6x6–8x8",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "A ELK utiliza perfil RTP padrão de 94,00%; mecânica CollectR muito popular na Betclic.",
  },
  {
    id: "pirots-3",
    name: "Pirots 3",
    provider: "ELK Studios",
    rtpDefault: 94.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 94,00%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 25.1,
    bonusFrequencySpins: 162,
    bonusKind: "Free Spins",
    bonusDescription: "Free Drops no Oeste com duelos de papagaios, comboio e jogo de moedas",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Evolução da série Pirots com Coin Game e duelos que mantêm o ritmo entre bónus.",
  },
  {
    id: "nitropolis-4",
    name: "Nitropolis 4",
    provider: "ELK Studios",
    rtpDefault: 94.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 94,00%",
    volatility: "Extrema",
    maxWinMultiplier: 50000,
    hitFrequencyPct: 23.6,
    bonusFrequencySpins: 205,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins com Nitro Reels fixos e multiplicador global até 50.000x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Expansão até 8 linhas + Nitro Reels gigantes com potencial máximo de 50.000x.",
  },
  {
    id: "cygnus-2",
    name: "Cygnus 2",
    provider: "ELK Studios",
    rtpDefault: 94.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 94,00%",
    volatility: "Média-Alta",
    maxWinMultiplier: 50000,
    hitFrequencyPct: 26.2,
    bonusFrequencySpins: 175,
    bonusKind: "Free Spins",
    bonusDescription: "Free Drops com gravidade deslizante e pilar multiplicador até 64x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Sistema Avalanche gravitacional em colunas diagonais até 262.144 formas.",
  },
  {
    id: "wild-toro-2",
    name: "Wild Toro 2",
    provider: "ELK Studios",
    rtpDefault: 95.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 95,00%",
    volatility: "Média-Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 22.1,
    bonusFrequencySpins: 125,
    bonusKind: "Feature / Respin",
    bonusDescription: "Toro Goes Berzerk Respins com Walking Wilds e expansão até 8x5",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Respins frequentes sempre que o Toro encontra um Matador nos rolos.",
  },
  {
    id: "taco-brothers-derailed",
    name: "Taco Brothers Derailed",
    provider: "ELK Studios",
    rtpDefault: 95.0,
    rtpRangeNote: "RTP padrão fixo ELK Studios 95,00%",
    volatility: "Média-Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 24.0,
    bonusFrequencySpins: 160,
    bonusKind: "Free Spins",
    bonusDescription: "Taco Train Heist Free Spins com Walking Wilds multiplicadores",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "RTP de 95,00% na gama ELK com bónus interativo de comboio.",
  },
  {
    id: "gonzos-quest-megaways",
    name: "Gonzo's Quest Megaways",
    provider: "Red Tiger",
    rtpDefault: 96.0,
    rtpRangeNote: "Configurável entre ~93,71% e 96,00%",
    volatility: "Alta",
    maxWinMultiplier: 21000,
    hitFrequencyPct: 31.2,
    bonusFrequencySpins: 170,
    bonusKind: "Free Spins",
    bonusDescription: "Free Falls (3+ Escudos) com Avalanche até 15x e Wilds inquebráveis",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Adaptação Megaways da Red Tiger até 117.649 formas e Earthquake aleatório no base game.",
  },
  {
    id: "piggy-riches-megaways",
    name: "Piggy Riches Megaways",
    provider: "Red Tiger",
    rtpDefault: 95.71,
    rtpRangeNote: "Configurável entre ~93,71% e 95,71%",
    volatility: "Alta",
    maxWinMultiplier: 10474,
    hitFrequencyPct: 28.5,
    bonusFrequencySpins: 168,
    bonusKind: "Free Spins",
    bonusDescription: "Roda da Fortuna inicial (até 22 Free Spins + multiplicador até 10x)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Mega Wilds até 7x no jogo base combinados com multiplicador progressivo no bónus.",
  },
  {
    id: "777-strike",
    name: "777 Strike",
    provider: "Red Tiger",
    rtpDefault: 95.8,
    rtpRangeNote: "Configurável entre ~93,80% e 95,80%",
    volatility: "Média-Alta",
    maxWinMultiplier: 2830,
    hitFrequencyPct: 25.4,
    bonusFrequencySpins: 128,
    bonusKind: "Free Spins",
    bonusDescription: "7th Heaven Free Spins progressivas de 3 patamares (Wilds fixos na fase final)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot clássica de 10 linhas muito popular em Portugal pela progressão até Wild Spins garantidos.",
  },
  {
    id: "primate-king",
    name: "Primate King",
    provider: "Red Tiger",
    rtpDefault: 95.66,
    rtpRangeNote: "Configurável entre ~93,66% e 95,66%",
    volatility: "Média-Alta",
    maxWinMultiplier: 3800,
    hitFrequencyPct: 26.0,
    bonusFrequencySpins: 138,
    bonusKind: "Feature / Respin",
    bonusDescription: "Evolução progressiva de 3 níveis do Wild Gorila (Stacked + Sticky + Multiplicador)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Recolha de moedas transforma Wilds normais em Stacked Wilds com multiplicador aleatório.",
  },
  {
    id: "dynamite-riches-megaways",
    name: "Dynamite Riches Megaways",
    provider: "Red Tiger",
    rtpDefault: 95.75,
    rtpRangeNote: "Configurável entre ~93,75% e 95,75%",
    volatility: "Alta",
    maxWinMultiplier: 7000,
    hitFrequencyPct: 27.8,
    bonusFrequencySpins: 158,
    bonusKind: "Free Spins",
    bonusDescription: "Gold Spins (3+ Scatters) com 4 modificadores de dinamite desbloqueáveis",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Quanto mais dinamite recolhes, maior o número de modificadores ativos no base e bónus.",
  },
  {
    id: "bonanza-megaways",
    name: "Bonanza Megaways",
    provider: "Big Time Gaming",
    rtpDefault: 96.0,
    rtpRangeNote: "RTP padrão Big Time Gaming 96,00%",
    volatility: "Alta",
    maxWinMultiplier: 26000,
    hitFrequencyPct: 37.0,
    bonusFrequencySpins: 340,
    bonusKind: "Free Spins",
    bonusDescription: "12 Free Spins (soletrar G-O-L-D) com multiplicador crescente infinito",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "A slot que popularizou o motor Megaways; base game com hit rate alto mas GOLD raro (~1/340).",
  },
  {
    id: "extra-chilli-megaways",
    name: "Extra Chilli Megaways",
    provider: "Big Time Gaming",
    rtpDefault: 96.82,
    rtpRangeNote: "RTP padrão Big Time Gaming 96,82%",
    volatility: "Alta",
    maxWinMultiplier: 20000,
    hitFrequencyPct: 36.2,
    bonusFrequencySpins: 265,
    bonusKind: "Free Spins",
    bonusDescription: "8–24 Free Spins (H-O-T) com Roda de Gamble e multiplicador ilimitado",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "RTP acima da média (96,82%) e entrada mais frequente que a Bonanza original.",
  },
  {
    id: "white-rabbit-megaways",
    name: "White Rabbit Megaways",
    provider: "Big Time Gaming",
    rtpDefault: 97.72,
    rtpRangeNote: "RTP máximo referência BTG 97,72% (confirmar no ícone i)",
    volatility: "Alta",
    maxWinMultiplier: 17420,
    hitFrequencyPct: 31.8,
    bonusFrequencySpins: 162,
    bonusKind: "Free Spins",
    bonusDescription: "15 Free Spins com Extending Reels até 12 símbolos por coluna (248.832 linhas)",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Um dos melhores RTPs de todo o mercado (97,72%) aliado a cadência razoável de bónus.",
  },
  {
    id: "danger-high-voltage",
    name: "Danger High Voltage",
    provider: "Big Time Gaming",
    rtpDefault: 95.67,
    rtpRangeNote: "RTP padrão Big Time Gaming 95,67%",
    volatility: "Alta",
    maxWinMultiplier: 15746,
    hitFrequencyPct: 28.0,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "Gates of Hell (Sticky Wilds) ou High Voltage Free Spins (Wilds até 66x)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "4.096 formas de ganho e Wilds 6x em coluna inteira no jogo base.",
  },
  {
    id: "1429-uncharted-seas",
    name: "1429 Uncharted Seas",
    provider: "Thunderkick",
    rtpDefault: 98.6,
    rtpRangeNote: "RTP fixo certificado Thunderkick 98,60%",
    volatility: "Baixa",
    maxWinMultiplier: 670,
    hitFrequencyPct: 41.2,
    bonusFrequencySpins: 98,
    bonusKind: "Free Spins",
    bonusDescription: "10 a 50 Free Spins (3–5 Bússolas) com Wilds expansivos da Serpente Marinha",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Segundo maior RTP do catálogo (98,60%) com baixa volatilidade — referência defensiva para banca.",
  },
  {
    id: "esqueleto-explosivo-2",
    name: "Esqueleto Explosivo 2",
    provider: "Thunderkick",
    rtpDefault: 96.13,
    rtpRangeNote: "RTP certificado Thunderkick 96,13%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 31.5,
    bonusFrequencySpins: 156,
    bonusKind: "Free Spins",
    bonusDescription: "10–14 Free Spins com Mucho Multiplier até 64x após recolha de Explosivo Wilds",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cascatas musicais em 99 formas com multiplicador que duplica a cada vitória consecutiva.",
  },
  {
    id: "pink-elephants-2",
    name: "Pink Elephants 2",
    provider: "Thunderkick",
    rtpDefault: 96.13,
    rtpRangeNote: "RTP certificado Thunderkick 96,13%",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 27.0,
    bonusFrequencySpins: 184,
    bonusKind: "Free Spins",
    bonusDescription: "7–19 Free Spins com transformação progressiva dos 4 símbolos premium em Elefantes",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "4.096 linhas com re-triggers frequentes dentro do bónus através dos orbes.",
  },
  {
    id: "midas-golden-touch",
    name: "Midas Golden Touch",
    provider: "Thunderkick",
    rtpDefault: 96.1,
    rtpRangeNote: "RTP certificado Thunderkick 96,10%",
    volatility: "Alta",
    maxWinMultiplier: 10100,
    hitFrequencyPct: 26.8,
    bonusFrequencySpins: 148,
    bonusKind: "Free Spins",
    bonusDescription: "10–20 Free Spins com Sticky Respin em cada combinação premiada + Wilds até 32x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Slot 15 linhas altamente popular pela mecânica de respins pegajosos em todas as vitórias do bónus.",
  },
  {
    id: "christmas-carol-megaways",
    name: "Christmas Carol Megaways",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Extrema",
    maxWinMultiplier: 20000,
    hitFrequencyPct: 28.3,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins de Scrooge (até 10x multiplicador inicial) em 200.704 formas Megaways",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão de Natal do motor Great Rhino Megaways; com Ante Bet (+25%) entra em ~1 em 98 spins.",
    seasonalTag: "Natal",
  },
  {
    id: "bigger-bass-bonanza",
    name: "Bigger Bass Bonanza",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,62% e 96,71%",
    volatility: "Alta",
    maxWinMultiplier: 4000,
    hitFrequencyPct: 13.9,
    bonusFrequencySpins: 137,
    bonusKind: "Free Spins",
    bonusDescription: "10–20 Free Spins em grelha 5x4 com recolha de peixes até 4.000x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Mais rápida em entrada de bónus que a Big Bass Bonanza original (1/137 vs 1/182) e mesmo RTP de 96,71%.",
  },
  {
    id: "big-bass-floats-my-boat",
    name: "Big Bass Floats My Boat",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,07% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 13.8,
    bonusFrequencySpins: 115,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins de verão com multiplicadores crescentes fixos nas casas dos peixes",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Cadência excelente de ~1 em 115 spins (ou ~1 em 58 com Ante ativa).",
  },
  {
    id: "big-bass-secrets-golden-lake",
    name: "Big Bass Secrets of the Golden Lake",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,07% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 13.8,
    bonusFrequencySpins: 118,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Escolha de cartas pré-bónus: Free Spins clássicas ou Golden Lake só com peixes",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão medieval da saga Big Bass com ronda Golden Lake de alto impacto.",
  },
  {
    id: "the-dog-house-multihold",
    name: "The Dog House Multihold",
    provider: "Pragmatic Play",
    rtpDefault: 96.06,
    rtpRangeNote: "Configurável entre ~94,08% e 96,06%",
    volatility: "Extrema",
    maxWinMultiplier: 9000,
    hitFrequencyPct: 26.5,
    bonusFrequencySpins: 190,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins desbloqueando até 4 matrizes simultâneas com Sticky Wilds transferíveis",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Versão 4 grelhas da clássica Dog House com teto até 9.000x.",
  },
  {
    id: "john-hunter-book-of-tut",
    name: "John Hunter and the Book of Tut",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~94,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5500,
    hitFrequencyPct: 24.5,
    bonusFrequencySpins: 162,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins (3+ Livros) com símbolo especial expansivo em todas as linhas",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Alternativa Pragmatic Play ao clássico Book of Dead com cadência ligeiramente superior.",
  },
  {
    id: "wild-west-gold",
    name: "Wild West Gold",
    provider: "Pragmatic Play",
    rtpDefault: 96.51,
    rtpRangeNote: "Configurável entre ~94,53% e 96,51%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 25.0,
    bonusFrequencySpins: 184,
    bonusKind: "Free Spins",
    bonusDescription: "8 Free Spins com Sticky Wilds multiplicadores 2x/3x/5x e re-trigger fácil por distintivos",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "40 linhas de pagamento e garantia mínima de 10x em bónus fracos.",
  },
  {
    id: "mustang-gold",
    name: "Mustang Gold",
    provider: "Pragmatic Play",
    rtpDefault: 96.53,
    rtpRangeNote: "Configurável entre ~94,50% e 96,53%",
    volatility: "Média-Alta",
    maxWinMultiplier: 12000,
    hitFrequencyPct: 25.2,
    bonusFrequencySpins: 135,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Free Spins (3 Fogueiras) + Jogo Jackpot Pick de Ferraduras até 1.000x Grand",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Dupla funcionalidade (Jackpot Reveal e Free Spins) melhora frequência de eventos especiais.",
  },
  {
    id: "floating-dragon",
    name: "Floating Dragon",
    provider: "Pragmatic Play",
    rtpDefault: 96.71,
    rtpRangeNote: "Configurável entre ~94,62% e 96,71%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 18.0,
    bonusFrequencySpins: 138,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Hold & Spin de moedas (3 Moedas) + Free Spins com Princesa coletora",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "RTP máximo de 96,71% e duas vias distintas de bónus (Moedas e Free Spins).",
  },
  {
    id: "wisdom-of-athena",
    name: "Wisdom of Athena",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "Configurável entre ~94,05% e 96,07%",
    volatility: "Extrema",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 28.4,
    bonusFrequencySpins: 230,
    bonusKind: "Free Spins",
    bonusDescription: "10 Free Spins com linha superior desbloqueável + multiplicadores até 500x",
    anteBetSupported: true,
    anteBetCostFactor: 1.25,
    anteBetMultiplier: 2.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Estilo Gates of Olympus com linha extra bloqueada que abre em cascatas consecutivas.",
  },
  {
    id: "naughty-nicks-book",
    name: "Naughty Nick's Book",
    provider: "Play'n GO",
    rtpDefault: 96.28,
    rtpRangeNote: "Configurável entre ~91,28% e 96,28%",
    volatility: "Alta",
    maxWinMultiplier: 7500,
    hitFrequencyPct: 24.0,
    bonusFrequencySpins: 168,
    bonusKind: "Free Spins",
    bonusDescription: "8 Free Spins natalícias (3+ Livros) abrindo 6.ª coluna extra e símbolo expansivo",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Edição de Natal irreverente da Play'n GO com mecânica 'Book of' em até 6 rolos no bónus.",
    seasonalTag: "Natal",
  },
  {
    id: "holiday-season",
    name: "Holiday Season",
    provider: "Play'n GO",
    rtpDefault: 96.51,
    rtpRangeNote: "Configurável entre ~94,51% e 96,51%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 27.5,
    bonusFrequencySpins: 142,
    bonusKind: "Free Spins",
    bonusDescription: "Win Spins de Natal/Ano Novo com prémio garantido em todas as rondas grátis",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Todas as Win Spins do bónus garantem pelo menos uma combinação vencedora.",
    seasonalTag: "Natal",
  },
  {
    id: "tome-of-madness",
    name: "Rich Wilde and the Tome of Madness",
    provider: "Play'n GO",
    rtpDefault: 96.59,
    rtpRangeNote: "Configurável entre ~94,52% e 96,59%",
    volatility: "Alta",
    maxWinMultiplier: 2000,
    hitFrequencyPct: 48.0,
    bonusFrequencySpins: 145,
    bonusKind: "Feature / Respin",
    bonusDescription: "Portal de 42 símbolos carrega Other World Free Round + Mega Wild Cthulhu 2x2",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Hit frequency muito elevada (48%) sustenta a banca enquanto carrega o Portal até 42 cargas.",
  },
  {
    id: "moon-princess",
    name: "Moon Princess",
    provider: "Play'n GO",
    rtpDefault: 96.5,
    rtpRangeNote: "Configurável entre ~91,50% e 96,50%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 27.0,
    bonusFrequencySpins: 188,
    bonusKind: "Free Spins",
    bonusDescription: "Clear the Grid após Trinity até 20 Free Spins (Love, Star ou Storm)",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Original mais rápida e menos extrema que a Moon Princess 100.",
  },
  {
    id: "reactoonz-2",
    name: "Reactoonz 2",
    provider: "Play'n GO",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~91,20% e 96,20%",
    volatility: "Alta",
    maxWinMultiplier: 5083,
    hitFrequencyPct: 49.5,
    bonusFrequencySpins: 170,
    bonusKind: "Feature / Respin",
    bonusDescription: "Quantometer de 4 níveis com Energoonz e Gargantoon 3x3 em grelha 7x7",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Eletric Wilds geram reações em cadeia frequentes no jogo base.",
  },
  {
    id: "rise-of-merlin",
    name: "Rise of Merlin",
    provider: "Play'n GO",
    rtpDefault: 96.58,
    rtpRangeNote: "Configurável entre ~91,58% e 96,58%",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 23.0,
    bonusFrequencySpins: 168,
    bonusKind: "Free Spins",
    bonusDescription: "8 Free Spins (3+ Esferas) com até 9 símbolos especiais expansivos por re-trigger",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Mesma matemática da Legacy of Dead com tema arturiano.",
  },
  {
    id: "chaos-crew",
    name: "Chaos Crew",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.3,
    rtpRangeNote: "Configurável entre ~92,40% e 96,30%",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 26.8,
    bonusFrequencySpins: 182,
    bonusKind: "Free Spins",
    bonusDescription: "3 Free Spins resetáveis com Cranky Cat e multiplicadores de coluna até 10.000x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Clássico original da Hacksaw com multiplicadores acumulativos por rolo.",
  },
  {
    id: "stack-em",
    name: "Stack 'Em",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.2,
    rtpRangeNote: "Configurável entre ~92,20% e 96,20%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 32.0,
    bonusFrequencySpins: 174,
    bonusKind: "Free Spins",
    bonusDescription: "5 Free Spins com vidas em corações e multiplicador global crescente por vitória",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Cluster pays em 5x6 com base game ativo e reabastecimento de vidas no bónus.",
  },
  {
    id: "2-wild-2-die",
    name: "2 Wild 2 Die",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.25,
    rtpRangeNote: "Configurável entre ~92,15% e 96,25%",
    volatility: "Extrema",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 25.0,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "Most Wanted ou Shootin' Wild! Bonus com revólveres multiplicadores até 15.000x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Slot de faroeste da Hacksaw muito popular na Betclic pelo sistema de balas multiplicadoras.",
  },
  {
    id: "fist-of-destruction",
    name: "Fist of Destruction",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.3,
    rtpRangeNote: "Configurável entre ~92,38% e 96,30%",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 29.0,
    bonusFrequencySpins: 188,
    bonusKind: "Free Spins",
    bonusDescription: "Throwdown e Ultimate Throwdown Bonus com Punhos Wild expansivos multiplicadores",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Duelo Red vs Blue com Wild Reels multiplicadores até 200x em cada coluna.",
  },
  {
    id: "jingle-spin",
    name: "Jingle Spin",
    provider: "NetEnt",
    rtpDefault: 96.48,
    rtpRangeNote: "RTP padrão NetEnt 96,48%",
    volatility: "Média",
    maxWinMultiplier: 947,
    hitFrequencyPct: 30.2,
    bonusFrequencySpins: 105,
    bonusKind: "Free Spins",
    bonusDescription: "Roda do Pai Natal lança Bolas Surpresa, Spreading Wilds e até 50 Free Spins",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Clássico natalício NetEnt de volatilidade média ideal para manter saldo estável em dezembro.",
    seasonalTag: "Natal",
  },
  {
    id: "fruit-shop-christmas",
    name: "Fruit Shop Christmas Edition",
    provider: "NetEnt",
    rtpDefault: 96.71,
    rtpRangeNote: "RTP padrão NetEnt 96,71%",
    volatility: "Baixa",
    maxWinMultiplier: 2000,
    hitFrequencyPct: 31.8,
    bonusFrequencySpins: 56,
    bonusKind: "Free Spins",
    bonusDescription: "1–5 Free Spins sempre que formas combinação de frutos natalícios + Wild 2x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Uma das entradas mais rápidas em Free Spins de todo o Natal (~1 em 56 spins) com RTP 96,71%.",
    seasonalTag: "Natal",
  },
  {
    id: "twin-spin",
    name: "Twin Spin",
    provider: "NetEnt",
    rtpDefault: 96.55,
    rtpRangeNote: "RTP padrão NetEnt 96,55%",
    volatility: "Média-Alta",
    maxWinMultiplier: 1080,
    hitFrequencyPct: 27.8,
    bonusFrequencySpins: 35,
    bonusKind: "Feature / Respin",
    bonusDescription: "Rolos gémeos sincronizados que expandem para 3, 4 ou 5 rolos idênticos",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "243 formas de ganho; funcionalidade Twin Reel ativa sincronizações de 4+ rolos com elevada cadência.",
  },
  {
    id: "fruit-shop",
    name: "Fruit Shop",
    provider: "NetEnt",
    rtpDefault: 96.71,
    rtpRangeNote: "RTP padrão NetEnt 96,71%",
    volatility: "Baixa",
    maxWinMultiplier: 2000,
    hitFrequencyPct: 31.8,
    bonusFrequencySpins: 56,
    bonusKind: "Free Spins",
    bonusDescription: "Free Spins instantâneas em qualquer combinação de frutas (Wild multiplica 2x)",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Excelente opção para rollover e banca curta: RTP 96,71%, baixa variância e Free Spins frequentes.",
  },
  {
    id: "blood-suckers-2",
    name: "Blood Suckers II",
    provider: "NetEnt",
    rtpDefault: 96.94,
    rtpRangeNote: "RTP padrão NetEnt 96,94%",
    volatility: "Baixa",
    maxWinMultiplier: 1298,
    hitFrequencyPct: 40.3,
    bonusFrequencySpins: 49,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Hidden Treasure Bonus Pick + 10 Blood Rose Free Spins com multiplicador 3x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Sequela da Blood Suckers com RTP 96,94%, acerto base 40,3% e entrada média ~1 em 49 spins.",
  },
  {
    id: "40-burning-hot",
    name: "40 Burning Hot",
    provider: "Amusnet",
    rtpDefault: 95.93,
    rtpRangeNote: "RTP certificado Amusnet 95,93%",
    volatility: "Baixa",
    maxWinMultiplier: 3000,
    hitFrequencyPct: 25.8,
    bonusFrequencySpins: 84,
    bonusKind: "Feature / Respin",
    bonusDescription: "Trevos Wild expansivos + Jackpot Cards misterioso de 4 níveis",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "40 linhas clássicas da Amusnet muito populares em casinos portugueses.",
  },
  {
    id: "100-super-hot",
    name: "100 Super Hot",
    provider: "Amusnet",
    rtpDefault: 95.76,
    rtpRangeNote: "RTP certificado Amusnet 95,76%",
    volatility: "Baixa",
    maxWinMultiplier: 1000,
    hitFrequencyPct: 27.2,
    bonusFrequencySpins: 86,
    bonusKind: "Feature / Respin",
    bonusDescription: "100 linhas fixas de frutas + 7s Wild e Jackpot Cards aleatório",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Versão de 100 linhas da família Super Hot com ritmo suave.",
  },
  {
    id: "20-super-hot",
    name: "20 Super Hot",
    provider: "Amusnet",
    rtpDefault: 95.79,
    rtpRangeNote: "RTP certificado Amusnet 95,79%",
    volatility: "Baixa",
    maxWinMultiplier: 1000,
    hitFrequencyPct: 26.0,
    bonusFrequencySpins: 80,
    bonusKind: "Feature / Respin",
    bonusDescription: "20 linhas de frutas clássicas + Jackpot Cards misterioso de 4 naipes",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Uma das slots Amusnet mais jogadas na Betclic PT com aposta mínima acessível.",
  },
  {
    id: "big-bass-day-at-the-races",
    name: "Big Bass Day at the Races",
    provider: "Pragmatic Play",
    rtpDefault: 96.07,
    rtpRangeNote: "RTP máximo referência 96,07% (pode variar 94,07%–96,07% na Betclic)",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 14.3,
    bonusFrequencySpins: 118,
    bonusKind: "Free Spins",
    bonusDescription: "Pick inicial de modificadores antes das Free Spins com multiplicadores até 50x",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Variante popular da série Big Bass com escolha tática de extras.",
  },
  {
    id: "big-bass-mission-fishin",
    name: "Big Bass Mission Fishin'",
    provider: "Pragmatic Play",
    rtpDefault: 96.5,
    rtpRangeNote: "RTP máximo referência 96,50% (confirmar no ícone (i) na Betclic)",
    volatility: "Alta",
    maxWinMultiplier: 5000,
    hitFrequencyPct: 13.8,
    bonusFrequencySpins: 115,
    bonusKind: "Bonus Pick / Free Spins",
    bonusDescription: "Escolha entre Free Spins tradicionais ou modo Stack the Cash com respins",
    anteBetSupported: true,
    anteBetCostFactor: 1.5,
    anteBetMultiplier: 2.0,
    dataBasis: "Amostra agregada de trackers",
    notes: "Dois modos de bónus distintos para adaptar volatilidade da sessão.",
  },
  {
    id: "fire-in-the-hole-2",
    name: "Fire in the Hole 2",
    provider: "Nolimit City",
    rtpDefault: 96.07,
    rtpRangeNote: "RTP máximo referência 96,07% (versões 94,07% possíveis)",
    volatility: "Extrema",
    maxWinMultiplier: 65000,
    hitFrequencyPct: 23.1,
    bonusFrequencySpins: 215,
    bonusKind: "Feature / Respin",
    bonusDescription: "Lucky Wagon Spins melhorado com upgrades persistentes e xBomb",
    anteBetSupported: true,
    anteBetCostFactor: 2.5,
    anteBetMultiplier: 3.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Sequela de volatilidade extrema; requer banca ampla e stop-loss estrito.",
  },
  {
    id: "tombstone-no-mercy",
    name: "Tombstone: No Mercy",
    provider: "Nolimit City",
    rtpDefault: 96.05,
    rtpRangeNote: "RTP máximo referência 96,05% (confirmar versão ativa)",
    volatility: "Extrema",
    maxWinMultiplier: 16480,
    hitFrequencyPct: 17.5,
    bonusFrequencySpins: 210,
    bonusKind: "Free Spins",
    bonusDescription: "Justice Spins, Gunslinger Spins e Bounty Spins com Outlaw Wilds",
    anteBetSupported: true,
    anteBetCostFactor: 2.0,
    anteBetMultiplier: 2.5,
    dataBasis: "Matemática do fornecedor",
    notes: "Perfil de dispersão elevada com forte concentração do RTP no bónus.",
  },
  {
    id: "wild-frames",
    name: "Wild Frames",
    provider: "Play'n GO",
    rtpDefault: 96.5,
    rtpRangeNote: "RTP máximo referência 96,50% (versões 94,50% possíveis)",
    volatility: "Alta",
    maxWinMultiplier: 7000,
    hitFrequencyPct: 29.8,
    bonusFrequencySpins: 165,
    bonusKind: "Feature / Respin",
    bonusDescription: "Grelha 7x7 com medidor de cargas e molduras multiplicadoras até 9x",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Boa reciclagem no jogo base para sessões de grelha em cascata.",
  },
  {
    id: "gargantoonz",
    name: "Gargantoonz",
    provider: "Play'n GO",
    rtpDefault: 96.2,
    rtpRangeNote: "RTP máximo referência 96,20% (confirmar versão ativa)",
    volatility: "Alta",
    maxWinMultiplier: 7000,
    hitFrequencyPct: 28.4,
    bonusFrequencySpins: 172,
    bonusKind: "Feature / Respin",
    bonusDescription: "Cascata progressiva de experiências Gamma, Black Hole e Gargantoon 3x3",
    anteBetSupported: false,
    dataBasis: "Amostra agregada de trackers",
    notes: "Evolução direta da série Reactoonz com picos em sequências de carga.",
  },
  {
    id: "slayers-inc",
    name: "Slayers Inc",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.28,
    rtpRangeNote: "RTP máximo referência 96,28% (perfis 94,25% e 92,33% existentes)",
    volatility: "Alta",
    maxWinMultiplier: 15000,
    hitFrequencyPct: 30.1,
    bonusFrequencySpins: 195,
    bonusKind: "Free Spins",
    bonusDescription: "DuelReels expansivos com multiplicadores até 500x em rondas grátis",
    anteBetSupported: true,
    anteBetCostFactor: 3.0,
    anteBetMultiplier: 5.0,
    dataBasis: "Matemática do fornecedor",
    notes: "Bónus muito concentrado com risco elevado em orçamentos curtos.",
  },
  {
    id: "itero",
    name: "Itero",
    provider: "Hacksaw Gaming",
    rtpDefault: 96.18,
    rtpRangeNote: "RTP máximo referência 96,18% (confirmar versão na Betclic)",
    volatility: "Alta",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 27.6,
    bonusFrequencySpins: 185,
    bonusKind: "Free Spins",
    bonusDescription: "Mecânica EchoSpins que repete prémios e multiplicadores acumulados",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Rácio hit frequency equilibrado para uma slot Hacksaw de alta volatilidade.",
  },
  {
    id: "temple-tumble-2",
    name: "Temple Tumble 2 Dream Drop",
    provider: "Relax Gaming",
    rtpDefault: 94.8,
    rtpRangeNote: "RTP base 94,80% (inclui contribuição de jackpot progressivo)",
    volatility: "Alta",
    maxWinMultiplier: 10045,
    hitFrequencyPct: 24.5,
    bonusFrequencySpins: 152,
    bonusKind: "Free Spins",
    bonusDescription: "6 Free Spins com escolha entre multiplicadores, spins extra ou combinado",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "RTP inferior devido à parcela de jackpot — atenção em sessões sem foco em jackpot.",
  },
  {
    id: "retro-tapes",
    name: "Retro Tapes",
    provider: "Push Gaming",
    rtpDefault: 96.47,
    rtpRangeNote: "RTP máximo referência 96,47% (perfis 94,46% possíveis)",
    volatility: "Extrema",
    maxWinMultiplier: 10000,
    hitFrequencyPct: 26.2,
    bonusFrequencySpins: 205,
    bonusKind: "Feature / Respin",
    bonusDescription: "Cluster Pays com multiplicadores persistentes e Top Charts Feature",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Alta dispersão nos bónus; gestão de stake fracional essencial.",
  },
  {
    id: "nitropolis-5",
    name: "Nitropolis 5",
    provider: "ELK Studios",
    rtpDefault: 94.0,
    rtpRangeNote: "RTP padrão ELK Studios 94,00% (RTP único de estúdio)",
    volatility: "Extrema",
    maxWinMultiplier: 50000,
    hitFrequencyPct: 22.0,
    bonusFrequencySpins: 228,
    bonusKind: "Free Spins",
    bonusDescription: "Nitro Reels expansivos com boss battle e multiplicadores de linha",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Teto máximo muito elevado, mas house edge de 6% exige disciplina estrita.",
  },
  {
    id: "barber-shop-uncut",
    name: "Barber Shop Uncut",
    provider: "Thunderkick",
    rtpDefault: 97.0,
    rtpRangeNote: "RTP oficial Thunderkick 97,00% (único, elevado)",
    volatility: "Média-Alta",
    maxWinMultiplier: 2355,
    hitFrequencyPct: 33.8,
    bonusFrequencySpins: 112,
    bonusKind: "Free Spins",
    bonusDescription: "Sticky Respins em qualquer combinação + 10 a 30 Free Spins com 3x",
    anteBetSupported: false,
    dataBasis: "Matemática do fornecedor",
    notes: "Excelente combinação de RTP elevado (97%) e boa cadência de entrada.",
  },
];

export function computeCumulativeBonusProbability(perSpinProbability: number, spins: number): number {
  if (!Number.isFinite(perSpinProbability) || perSpinProbability <= 0 || !Number.isFinite(spins) || spins <= 0) {
    return 0;
  }
  const clampedP = Math.min(1, Math.max(0, perSpinProbability));
  const cleanSpins = Math.max(0, Math.floor(spins));
  if (cleanSpins === 0) return 0;
  return 1 - Math.pow(1 - clampedP, cleanSpins);
}

export function spinsForTargetProbability(perSpinProbability: number, targetProbability: number): number {
  if (!Number.isFinite(perSpinProbability) || perSpinProbability <= 0) return 0;
  if (perSpinProbability >= 1) return 1;
  const target = Math.min(0.999, Math.max(0.01, targetProbability));
  return Math.max(1, Math.ceil(Math.log(1 - target) / Math.log(1 - perSpinProbability)));
}

export function getSlotRtpProfiles(slot: SlotEntry): number[] {
  const base = Number(slot.rtpDefault.toFixed(2));
  if (slot.provider === "Amusnet" || slot.provider === "ELK Studios" || slot.provider === "Thunderkick") {
    return [base];
  }
  if (slot.provider === "Hacksaw Gaming") {
    return Array.from(
      new Set([base, Number((base - 2.0).toFixed(2)), Number((base - 4.0).toFixed(2))])
    );
  }
  return Array.from(
    new Set([base, Number((base - 1.0).toFixed(2)), Number((base - 2.0).toFixed(2))])
  );
}

function estimateBaseGameRetentionShare(slot: SlotEntry, effectiveRtp?: number): number {
  // Base-game RTP recycle factor before hitting a bonus (lower for extreme volatility slots whose RTP sits in bonuses)
  const volatilityBase: Record<SlotVolatility, number> = {
    Baixa: 0.72,
    Média: 0.63,
    "Média-Alta": 0.58,
    Alta: 0.52,
    Extrema: 0.44,
  };
  const baseShare = volatilityBase[slot.volatility] ?? 0.55;
  const rtpUsed = Number.isFinite(effectiveRtp) ? Number(effectiveRtp) : slot.rtpDefault;
  const rtpScale = Math.min(1, Math.max(0.85, rtpUsed / 96.5));
  return Math.min(0.78, Math.max(0.35, baseShare * rtpScale));
}

export function computeSlotBonusMetrics(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
  } = {}
): SlotProbabilityBreakdown {
  const useAnte = Boolean(options.anteBetActive && slot.anteBetSupported && slot.anteBetMultiplier);
  const multiplier = useAnte ? (slot.anteBetMultiplier ?? 1) : 1;
  const costFactor = useAnte ? (slot.anteBetCostFactor ?? 1.25) : 1;

  const effectiveMeanSpins = Math.max(1, slot.bonusFrequencySpins / multiplier);
  const perSpinProbability = Math.min(1, 1 / effectiveMeanSpins);

  const baseBet = Number.isFinite(options.betPerSpin) && (options.betPerSpin ?? 0) > 0
    ? Number(options.betPerSpin)
    : 0.4;
  const effectiveSpinCost = baseBet * costFactor;

  const budget = Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
    ? Number(options.sessionBudget)
    : 20;
  const budgetSpins = Math.max(1, Math.floor(budget / effectiveSpinCost));
  const baseRetention = estimateBaseGameRetentionShare(slot, options.rtpOverride);
  const budgetEffectiveSpinsWithBase = Math.max(
    budgetSpins,
    Math.round(budgetSpins / (1 - baseRetention))
  );
  const budgetBonusProbability = computeCumulativeBonusProbability(perSpinProbability, budgetSpins);
  const budgetBonusWithBaseProbability = computeCumulativeBonusProbability(
    perSpinProbability,
    budgetEffectiveSpinsWithBase
  );

  const spinsFor25Pct = spinsForTargetProbability(perSpinProbability, 0.25);
  const spinsFor50Pct = spinsForTargetProbability(perSpinProbability, 0.5);
  const spinsFor75Pct = spinsForTargetProbability(perSpinProbability, 0.75);
  const spinsFor90Pct = spinsForTargetProbability(perSpinProbability, 0.9);
  const spinsFor95Pct = spinsForTargetProbability(perSpinProbability, 0.95);

  const cadence = Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
    ? Number(options.spinCadenceSeconds)
    : 3;
  const elapsed = Number.isFinite(options.elapsedSeconds) && (options.elapsedSeconds ?? 0) > 0
    ? Math.floor(Number(options.elapsedSeconds))
    : 0;

  const liveCadenceSpins = Math.floor(elapsed / cadence);
  const liveElapsedBonusProbability = computeCumulativeBonusProbability(perSpinProbability, liveCadenceSpins);

  const spinsIn60s = Math.max(1, Math.floor(60 / cadence));
  const spinsIn5m = Math.max(1, Math.floor(300 / cadence));
  const spinsIn15m = Math.max(1, Math.floor(900 / cadence));
  const spinsPerHour = 3600 / cadence;
  const rtpUsed = Number.isFinite(options.rtpOverride) ? Number(options.rtpOverride) : slot.rtpDefault;
  const houseEdge = Math.max(0, 1 - rtpUsed / 100);

  const next60sProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn60s);
  const next5mProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn5m);
  const next15mProbability = computeCumulativeBonusProbability(perSpinProbability, spinsIn15m);
  const expectedBonusesPerHour = Number((spinsPerHour * perSpinProbability).toFixed(2));
  const expectedHourlyLossEur = Number((spinsPerHour * effectiveSpinCost * houseEdge).toFixed(2));

  const sessionSpins = options.session?.spins ?? 0;
  const sessionBonuses = options.session?.bonuses ?? 0;
  const empiricalRate = sessionSpins > 0 ? sessionBonuses / sessionSpins : null;

  // Beta-Binomial conjugate Bayesian posterior around certified prior
  const priorAlpha = 2.0;
  const priorBeta = Math.max(2.0, effectiveMeanSpins * priorAlpha - priorAlpha);
  const posteriorPerSpinProbability =
    sessionSpins > 0
      ? Math.min(1, Math.max(0.0005, (priorAlpha + sessionBonuses) / (priorAlpha + priorBeta + sessionSpins)))
      : perSpinProbability;

  // 95% Wilson Score Confidence Interval (empirical-updated when >=10 real spins exist, else data-basis theoretical bound)
  const z95 = 1.96;
  const effectiveSampleN =
    sessionSpins >= 10
      ? priorAlpha + priorBeta + sessionSpins
      : slot.dataBasis === "Matemática do fornecedor"
        ? Math.max(120, effectiveMeanSpins * 6)
        : Math.max(80, effectiveMeanSpins * 2.5);
  const denom = 1 + (z95 * z95) / effectiveSampleN;
  const ciCenter = (posteriorPerSpinProbability + (z95 * z95) / (2 * effectiveSampleN)) / denom;
  const ciHalf =
    (z95 *
      Math.sqrt(
        (posteriorPerSpinProbability * (1 - posteriorPerSpinProbability)) / effectiveSampleN +
          (z95 * z95) / (4 * effectiveSampleN * effectiveSampleN)
      )) /
    denom;
  const lowerPct = Number((Math.max(0, ciCenter - ciHalf) * 100).toFixed(2));
  const upperPct = Number((Math.min(1, ciCenter + ciHalf) * 100).toFixed(2));
  const marginPct = Number(((upperPct - lowerPct) / 2).toFixed(2));

  // Statistical certainty score (0..100) reflecting data quality, volatility convergence, RTP confirmation, and real sample
  const basisPts = slot.dataBasis === "Matemática do fornecedor" ? 36 : 23;
  const volConvergencePts: Record<SlotVolatility, number> = {
    Baixa: 28,
    Média: 24,
    "Média-Alta": 19,
    Alta: 14,
    Extrema: 9,
  };
  const rtpProfiles = getSlotRtpProfiles(slot);
  const rtpConfirmed = Number.isFinite(options.rtpOverride);
  const rtpCertaintyPts = rtpProfiles.length === 1 ? 18 : rtpConfirmed ? 18 : rtpProfiles[0] - rtpProfiles[rtpProfiles.length - 1] >= 3.5 ? 8 : 13;
  const samplePts = Math.min(18, Math.round(sessionSpins * 0.35));
  const certaintyScore = Math.min(
    98,
    Math.max(45, basisPts + (volConvergencePts[slot.volatility] ?? 15) + rtpCertaintyPts + samplePts)
  );
  const certaintyLabel: SlotProbabilityBreakdown["certaintyLabel"] =
    certaintyScore >= 82
      ? "Alta Certeza"
      : certaintyScore >= 70
        ? "Certeza Sólida"
        : certaintyScore >= 58
          ? "Certeza Moderada"
          : "Alta Variância";
  const certaintySummary = `${slot.dataBasis} · IC 95% [${lowerPct.toFixed(2).replace(".", ",")}%; ${upperPct
    .toFixed(2)
    .replace(".", ",")}%]${sessionSpins >= 10 ? ` · Bayes ${sessionSpins} sp reais` : rtpConfirmed ? " · RTP confirmado (i)" : ""}`;

  return {
    effectiveMeanSpins,
    perSpinProbability,
    effectiveSpinCost,
    budgetSpins,
    budgetEffectiveSpinsWithBase,
    budgetBonusProbability,
    budgetBonusWithBaseProbability,
    next25SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 25),
    next50SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 50),
    next100SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 100),
    next200SpinsProbability: computeCumulativeBonusProbability(perSpinProbability, 200),
    next60sProbability,
    next5mProbability,
    next15mProbability,
    expectedBonusesPerHour,
    expectedHourlyLossEur,
    spinsFor25Pct,
    spinsFor50Pct,
    spinsFor75Pct,
    spinsFor90Pct,
    spinsFor95Pct,
    recommendedBudget50Pct: Number((spinsFor50Pct * effectiveSpinCost).toFixed(2)),
    recommendedBudget75Pct: Number((spinsFor75Pct * effectiveSpinCost).toFixed(2)),
    liveCadenceSpins,
    liveElapsedBonusProbability,
    expectedSecondsToBonus: Math.round(effectiveMeanSpins * cadence),
    empiricalRate,
    posteriorPerSpinProbability,
    confidenceInterval95: {
      lowerPct,
      upperPct,
      marginPct,
    },
    certaintyScore,
    certaintyLabel,
    certaintySummary,
  };
}

export function runSlotMonteCarlo(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    rtpOverride?: number;
    trials?: number;
    rng?: () => number;
  } = {}
): SlotMonteCarloResult {
  const trials = Math.min(10000, Math.max(200, Math.floor(options.trials ?? 2000)));
  const metrics = computeSlotBonusMetrics(slot, options);
  const rng = options.rng ?? Math.random;
  const budget = Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
    ? Number(options.sessionBudget)
    : 20;
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const spinCost = metrics.effectiveSpinCost;
  const pBonus = metrics.perSpinProbability;
  const pBaseHit = Math.min(0.65, Math.max(0.08, slot.hitFrequencyPct / 100));
  const baseShare = estimateBaseGameRetentionShare(slot, effectiveRtp);
  const bonusRtpShare = Math.max(0.04, effectiveRtp / 100 - baseShare);
  const bonusMeanMult = Math.max(1.5, bonusRtpShare / Math.max(0.0005, pBonus));
  // Conditional on !bonus (prob 1 - pBonus), hitting base occurs with pBaseHit
  const avgWinOnBaseHit = baseShare / Math.max(0.01, (1 - pBonus) * pBaseHit);

  let sessionsWithBonus = 0;
  let totalSpinsAll = 0;
  let totalBonusesAll = 0;
  let totalWageredAll = 0;
  let totalReturnedAll = 0;
  const firstBonusSpins: number[] = [];
  const buckets = { fast: 0, medium: 0, long: 0, veryLongOrNone: 0 };

  for (let t = 0; t < trials; t++) {
    let bank = budget;
    let spins = 0;
    let bonuses = 0;
    let firstAt: number | null = null;
    const maxSafetySpins = Math.max(4000, metrics.budgetEffectiveSpinsWithBase * 6);

    while (bank >= spinCost - 1e-9 && spins < maxSafetySpins) {
      spins += 1;
      bank -= spinCost;
      totalWageredAll += spinCost;

      if (rng() < pBonus) {
        bonuses += 1;
        if (firstAt === null) firstAt = spins;
        // Exact mean-preserving skewed bonus payout distribution: E[0.25 + 0.75 * Exp(1)] = 1.0
        const expTail = -Math.log(Math.max(1e-6, 1 - rng()));
        const bonusPayoutFactor = bonusMeanMult * (0.25 + 0.75 * expTail);
        const payout = spinCost * bonusPayoutFactor;
        bank += payout;
        totalReturnedAll += payout;
      } else if (rng() < pBaseHit) {
        // Exact mean-preserving skewed base payout: E[0.4 + 1.8 * u^2] = 0.4 + 1.8/3 = 1.0
        const u = rng();
        const payoutMult = avgWinOnBaseHit * (0.4 + 1.8 * u * u);
        const payout = spinCost * payoutMult;
        bank += payout;
        totalReturnedAll += payout;
      }
    }

    totalSpinsAll += spins;
    totalBonusesAll += bonuses;
    if (firstAt !== null) {
      sessionsWithBonus += 1;
      firstBonusSpins.push(firstAt);
      if (firstAt <= 50) buckets.fast += 1;
      else if (firstAt <= 150) buckets.medium += 1;
      else if (firstAt <= 300) buckets.long += 1;
      else buckets.veryLongOrNone += 1;
    } else {
      buckets.veryLongOrNone += 1;
    }
  }

  firstBonusSpins.sort((a, b) => a - b);
  const medianSpinsToBonus =
    firstBonusSpins.length > 0
      ? firstBonusSpins[Math.floor(firstBonusSpins.length * 0.5)]
      : null;
  const p90SpinsToBonus =
    firstBonusSpins.length > 0
      ? firstBonusSpins[Math.min(firstBonusSpins.length - 1, Math.floor(firstBonusSpins.length * 0.9))]
      : null;
  const simulatedRtpPct =
    totalWageredAll > 0 ? Number(((totalReturnedAll / totalWageredAll) * 100).toFixed(2)) : 0;

  return {
    slotId: slot.id,
    trials,
    budget,
    effectiveSpinCost: spinCost,
    sessionsWithBonusPct: sessionsWithBonus / trials,
    avgSpinsPlayed: Math.round(totalSpinsAll / trials),
    medianSpinsToBonus,
    p90SpinsToBonus,
    avgBonusesPerSession: Number((totalBonusesAll / trials).toFixed(2)),
    simulatedRtpPct,
    buckets,
  };
}

export function formatSlotProbabilityPct(probability: number, decimals = 2): string {
  if (!Number.isFinite(probability) || probability <= 0) return "0,00%";
  const pctValue = Math.min(100, Math.max(0, probability * 100));
  return `${pctValue.toFixed(decimals).replace(".", ",")}%`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function sanitizeSlotFavorites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0))
  ).slice(0, 200);
}

export function loadSlotFavorites(storage: Storage): string[] {
  try {
    const raw = storage.getItem(SLOT_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSlotFavorites(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveSlotFavorites(storage: Storage, ids: string[], updatedAt?: string): void {
  try {
    storage.setItem(SLOT_FAVORITES_STORAGE_KEY, JSON.stringify(sanitizeSlotFavorites(ids)));
    storage.setItem(SLOT_FAVORITES_UPDATED_AT_KEY, updatedAt ?? new Date().toISOString());
  } catch {
    // ignore storage errors
  }
}

export function loadSlotSessions(storage: Storage): Record<string, SlotSessionStats> {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, SlotSessionStats> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== "object") continue;
      const item = v as Partial<SlotSessionStats>;
      if (typeof item.slotId !== "string" || !item.slotId) continue;
      out[k] = {
        slotId: item.slotId,
        spins: Number.isFinite(item.spins) ? Math.max(0, Math.floor(Number(item.spins))) : 0,
        bonuses: Number.isFinite(item.bonuses) ? Math.max(0, Math.floor(Number(item.bonuses))) : 0,
        spinsSinceLastBonus: Number.isFinite(item.spinsSinceLastBonus)
          ? Math.max(0, Math.floor(Number(item.spinsSinceLastBonus)))
          : 0,
        totalWagered: Number.isFinite(item.totalWagered) ? Math.max(0, Number(item.totalWagered)) : 0,
        totalBonusReturned: Number.isFinite(item.totalBonusReturned)
          ? Math.max(0, Number(item.totalBonusReturned))
          : 0,
        lastUpdatedAt: typeof item.lastUpdatedAt === "string" ? item.lastUpdatedAt : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSlotSessionsResetAt(storage: Storage): string | null {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_RESET_AT_KEY);
    return typeof raw === "string" && Number.isFinite(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function saveSlotSessionsResetAt(storage: Storage, iso: string | null): void {
  try {
    if (iso && Number.isFinite(Date.parse(iso))) {
      storage.setItem(SLOT_SESSIONS_RESET_AT_KEY, iso);
    } else {
      storage.removeItem(SLOT_SESSIONS_RESET_AT_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadSlotSessionsDeletedAt(storage: Storage): Record<string, string> {
  try {
    const raw = storage.getItem(SLOT_SESSIONS_DELETED_AT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === "string" && k.trim() && typeof v === "string" && Number.isFinite(Date.parse(v))) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSlotSessionsDeletedAt(storage: Storage, map: Record<string, string>): void {
  try {
    storage.setItem(SLOT_SESSIONS_DELETED_AT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeSlotSessionDeletes(
  local: Record<string, string>,
  remote: unknown
): Record<string, string> {
  const merged: Record<string, string> = { ...local };
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return merged;
  for (const [k, v] of Object.entries(remote as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const rTime = Date.parse(v);
    if (!Number.isFinite(rTime)) continue;
    const lTime = merged[k] ? Date.parse(merged[k]) : NaN;
    if (!Number.isFinite(lTime) || rTime > lTime) {
      merged[k] = v;
    }
  }
  return merged;
}

export function saveSlotSessions(storage: Storage, sessions: Record<string, SlotSessionStats>): void {
  try {
    storage.setItem(SLOT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeSlotSessions(
  local: Record<string, SlotSessionStats>,
  remote: unknown,
  resetAt?: string | null,
  deletedAt?: Record<string, string>
): Record<string, SlotSessionStats> {
  const resetMs = resetAt ? Date.parse(resetAt) : NaN;
  const isDeleted = (slotId: string, updatedAt: string | undefined): boolean => {
    const t = Date.parse(String(updatedAt ?? ""));
    if (Number.isFinite(resetMs) && (!Number.isFinite(t) || t <= resetMs)) return true;
    const delStr = deletedAt?.[slotId];
    const delMs = delStr ? Date.parse(delStr) : NaN;
    if (Number.isFinite(delMs) && (!Number.isFinite(t) || t <= delMs)) return true;
    return false;
  };

  const merged: Record<string, SlotSessionStats> = {};
  for (const [slotId, val] of Object.entries(local)) {
    if (!isDeleted(slotId, val.lastUpdatedAt)) {
      merged[slotId] = val;
    }
  }
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return merged;
  for (const [slotId, val] of Object.entries(remote as Record<string, unknown>)) {
    if (!val || typeof val !== "object") continue;
    const r = val as Partial<SlotSessionStats>;
    if (typeof r.slotId !== "string" || !r.slotId) continue;
    if (isDeleted(slotId, r.lastUpdatedAt)) continue;
    const prev = merged[slotId];
    const rTime = Date.parse(String(r.lastUpdatedAt ?? ""));
    const lTime = prev ? Date.parse(String(prev.lastUpdatedAt ?? "")) : NaN;
    if (!prev || (!Number.isFinite(lTime) && Number.isFinite(rTime)) || (Number.isFinite(rTime) && rTime > lTime)) {
      merged[slotId] = {
        slotId: r.slotId,
        spins: Number.isFinite(r.spins) ? Math.max(0, Math.floor(Number(r.spins))) : 0,
        bonuses: Number.isFinite(r.bonuses) ? Math.max(0, Math.floor(Number(r.bonuses))) : 0,
        spinsSinceLastBonus: Number.isFinite(r.spinsSinceLastBonus)
          ? Math.max(0, Math.floor(Number(r.spinsSinceLastBonus)))
          : 0,
        totalWagered: Number.isFinite(r.totalWagered) ? Math.max(0, Number(r.totalWagered)) : 0,
        totalBonusReturned: Number.isFinite(r.totalBonusReturned) ? Math.max(0, Number(r.totalBonusReturned)) : 0,
        lastUpdatedAt: typeof r.lastUpdatedAt === "string" ? r.lastUpdatedAt : new Date().toISOString(),
      };
    }
  }
  return merged;
}

export function sanitizeSlotRtpOverrides(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k !== "string" || !k.trim()) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 80 && n <= 99.5) {
      out[k] = Number(n.toFixed(2));
    }
  }
  return out;
}

export function loadSlotRtpOverrides(storage: Storage): Record<string, number> {
  try {
    const raw = storage.getItem(SLOT_RTP_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeSlotRtpOverrides(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

export function saveSlotRtpOverrides(
  storage: Storage,
  overrides: Record<string, number>,
  updatedAt?: string
): void {
  try {
    storage.setItem(
      SLOT_RTP_OVERRIDES_STORAGE_KEY,
      JSON.stringify(sanitizeSlotRtpOverrides(overrides))
    );
    storage.setItem(SLOT_RTP_OVERRIDES_UPDATED_AT_KEY, updatedAt ?? new Date().toISOString());
  } catch {
    // ignore storage quota errors
  }
}

export function computeRolloverAnalysis(
  slot: SlotEntry,
  options: {
    bonusAmount: number;
    rolloverMultiplier: number;
    contributionPct: number;
    betPerSpin: number;
    anteBetActive?: boolean;
    rtpOverride?: number;
  }
): SlotRolloverAnalysis {
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const bonus = Math.max(1, Number(options.bonusAmount) || 40);
  const rolloverMult = Math.max(1, Number(options.rolloverMultiplier) || 25);
  const contrib = Math.min(100, Math.max(5, Number(options.contributionPct) || 100));
  const bet = Math.max(0.1, Number(options.betPerSpin) || 0.4);

  const metrics = computeSlotBonusMetrics(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: bet,
    rtpOverride: effectiveRtp,
  });

  const requiredWagering = Number(((bonus * rolloverMult) / (contrib / 100)).toFixed(2));
  const requiredSpins = Math.ceil(requiredWagering / metrics.effectiveSpinCost);
  const houseEdge = Math.max(0, 1 - effectiveRtp / 100);
  const expectedLoss = Number((requiredWagering * houseEdge).toFixed(2));
  const expectedNetValue = Number((bonus - expectedLoss).toFixed(2));
  const expectedBonuses = Number((requiredSpins * metrics.perSpinProbability).toFixed(1));

  return {
    slot,
    effectiveRtp,
    requiredWagering,
    requiredSpins,
    expectedLoss,
    expectedNetValue,
    expectedBonuses,
    perSpinProbability: metrics.perSpinProbability,
  };
}

export function computeSessionZScore(
  observedBonuses: number,
  observedSpins: number,
  perSpinProbability: number
): number | null {
  if (
    !Number.isFinite(observedSpins) ||
    observedSpins <= 0 ||
    !Number.isFinite(perSpinProbability) ||
    perSpinProbability <= 0 ||
    perSpinProbability >= 1
  ) {
    return null;
  }
  const expected = observedSpins * perSpinProbability;
  const variance = observedSpins * perSpinProbability * (1 - perSpinProbability);
  if (variance <= 0) return null;
  return Number(((observedBonuses - expected) / Math.sqrt(variance)).toFixed(2));
}

export function buildSlotSessionsCsv(
  slots: SlotEntry[],
  sessions: Record<string, SlotSessionStats>,
  rtpOverrides: Record<string, number>
): string {
  const header = [
    "Slot",
    "Fornecedor",
    "RTP_%",
    "Prob_Teorica_Bonus_%",
    "Spins_Registados",
    "Bonus_Saidos",
    "Taxa_Real_%",
    "Desvio_Sigma",
    "Total_Apostado_EUR",
    "Total_Retorno_Bonus_EUR",
    "Saldo_Liquido_EUR",
    "Ultima_Atualizacao",
  ].join(";");

  const rows = Object.values(sessions)
    .filter((s) => s.spins > 0)
    .sort((a, b) => b.spins - a.spins)
    .map((session) => {
      const slot = slots.find((item) => item.id === session.slotId);
      if (!slot) return null;
      const rtp = rtpOverrides[slot.id] ?? slot.rtpDefault;
      const p = 1 / slot.bonusFrequencySpins;
      const emp = session.bonuses / session.spins;
      const z = computeSessionZScore(session.bonuses, session.spins, p);
      const net = session.totalBonusReturned - session.totalWagered;
      return [
        `"${slot.name.replace(/"/g, '""')}"`,
        `"${slot.provider}"`,
        rtp.toFixed(2),
        (p * 100).toFixed(2),
        String(session.spins),
        String(session.bonuses),
        (emp * 100).toFixed(2),
        z === null ? "" : z.toFixed(2),
        session.totalWagered.toFixed(2),
        session.totalBonusReturned.toFixed(2),
        net.toFixed(2),
        session.lastUpdatedAt,
      ].join(";");
    })
    .filter((row): row is string => Boolean(row));

  return [header, ...rows].join("\n");
}

const VOLATILITY_SAFETY_SCORE: Record<SlotVolatility, number> = {
  Baixa: 1.0,
  Média: 0.82,
  "Média-Alta": 0.64,
  Alta: 0.42,
  Extrema: 0.22,
};

export function rankSlotsForCurrentMoment(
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
  } = {}
): RankedSlotEntry[] {
  const strategy = options.strategy ?? "balanced";
  const budget = Math.max(1, Number(options.sessionBudget) || 20);
  const bet = Math.max(0.1, Number(options.betPerSpin) || 0.4);
  const rtpMap = options.rtpOverrides ?? {};
  const sessionMap = options.sessions ?? {};

  const maxLogWin = Math.log10(25000);
  const minLogWin = Math.log10(500);

  const scored = slots.map((slot) => {
    const effectiveRtp = rtpMap[slot.id] ?? slot.rtpDefault;
    const session = sessionMap[slot.id] ?? null;
    const metrics = computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: bet,
      sessionBudget: budget,
      elapsedSeconds: options.elapsedSeconds,
      spinCadenceSeconds: options.spinCadenceSeconds,
      rtpOverride: effectiveRtp,
      session,
    });

    // Normalized pillars (0..1)
    const rtpScore = Math.min(1, Math.max(0, (effectiveRtp - 92.5) / 5.5));
    // Log scale bonus probability per spin (from ~0.2% to ~5.5%)
    const probPct = Math.min(8, Math.max(0.18, metrics.perSpinProbability * 100));
    const bonusFreqScore = Math.min(
      1,
      Math.max(0, (Math.log10(probPct) - Math.log10(0.18)) / (Math.log10(5.5) - Math.log10(0.18)))
    );
    // Bankroll survivability vs target 50% bonus threshold
    const coverageRatio = metrics.budgetEffectiveSpinsWithBase / Math.max(1, metrics.spinsFor50Pct);
    const bankrollFitScore = Math.min(
      1,
      0.55 * metrics.budgetBonusWithBaseProbability + 0.45 * Math.min(1, coverageRatio / 1.4)
    );
    const volSafetyScore = VOLATILITY_SAFETY_SCORE[slot.volatility] ?? 0.5;
    const maxWinScore = Math.min(
      1,
      Math.max(
        0,
        (Math.log10(Math.max(500, slot.maxWinMultiplier)) - minLogWin) / (maxLogWin - minLogWin)
      )
    );

    // Slight nudge for live cadence window progress (keeps score subtly sensitive to active window without claiming fake RNG shifts)
    const liveWindowScore = Math.min(1, metrics.liveElapsedBonusProbability);

    let raw = 0;
    if (strategy === "fast-bonus") {
      raw =
        0.52 * bonusFreqScore +
        0.26 * bankrollFitScore +
        0.14 * rtpScore +
        0.08 * liveWindowScore;
    } else if (strategy === "bankroll-shield") {
      raw =
        0.46 * rtpScore +
        0.26 * volSafetyScore +
        0.22 * bankrollFitScore +
        0.06 * bonusFreqScore;
    } else if (strategy === "high-ceiling") {
      raw =
        0.42 * maxWinScore +
        0.26 * rtpScore +
        0.18 * bankrollFitScore +
        0.14 * bonusFreqScore;
    } else {
      // balanced
      raw =
        0.34 * bonusFreqScore +
        0.32 * rtpScore +
        0.26 * bankrollFitScore +
        0.08 * volSafetyScore;
    }

    // Small penalty if a slot has no true Free Spins when hunting bonuses in fast-bonus mode
    if (strategy === "fast-bonus" && slot.bonusKind === "Feature / Respin") {
      raw *= 0.88;
    }

    const score = Math.round(Math.min(99, Math.max(12, raw * 100)) * 10) / 10;

    let verdictLabel = "Boa opção atual";
    if (metrics.budgetBonusWithBaseProbability >= 0.85 && effectiveRtp >= 96.4) {
      verdictLabel = "Encaixe ideal para a tua banca";
    } else if (metrics.perSpinProbability >= 0.014) {
      verdictLabel = "Entrada rápida em bónus";
    } else if (effectiveRtp >= 96.7) {
      verdictLabel = "Maior retorno teórico (RTP)";
    } else if (slot.maxWinMultiplier >= 10000 && metrics.budgetBonusWithBaseProbability < 0.45) {
      verdictLabel = "Alto teto · exige banca maior";
    } else if (slot.maxWinMultiplier >= 10000) {
      verdictLabel = "Equilíbrio teto & banca";
    }

    const reason = `RTP ${effectiveRtp.toFixed(2).replace(".", ",")}% · ${formatSlotProbabilityPct(
      metrics.perSpinProbability,
      2
    )}/spin (1 em ${Math.round(metrics.effectiveMeanSpins)}) · Banca €${budget} dá ${formatSlotProbabilityPct(
      metrics.budgetBonusWithBaseProbability,
      1
    )} de prob. estimada`;

    return {
      slot,
      score,
      effectiveRtp,
      metrics,
      session,
      verdictLabel,
      reason,
    };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.effectiveRtp - a.effectiveRtp ||
      b.metrics.perSpinProbability - a.metrics.perSpinProbability
  );

  return scored.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));
}

const BETCLIC_BET_PRESETS_EUR = [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0];

export function computeSlotSessionRiskMetrics(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    rtpOverride?: number;
  } = {}
): SlotSessionRiskMetrics {
  const budget =
    Number.isFinite(options.sessionBudget) && (options.sessionBudget ?? 0) > 0
      ? Number(options.sessionBudget)
      : 20;
  const bet =
    Number.isFinite(options.betPerSpin) && (options.betPerSpin ?? 0) > 0
      ? Number(options.betPerSpin)
      : 0.4;

  const metrics = computeSlotBonusMetrics(slot, {
    anteBetActive: options.anteBetActive,
    betPerSpin: bet,
    sessionBudget: budget,
    rtpOverride: options.rtpOverride,
  });

  const useAnte = Boolean(options.anteBetActive && slot.anteBetSupported && slot.anteBetMultiplier);
  const costFactor = useAnte ? (slot.anteBetCostFactor ?? 1.25) : 1;
  const baseRetention = estimateBaseGameRetentionShare(slot, options.rtpOverride);

  const probHitBonusBeforeBust = Number(
    Math.min(1, Math.max(0, metrics.budgetBonusWithBaseProbability)).toFixed(4)
  );
  const riskOfRuinSessionPct = Number(
    Math.min(1, Math.max(0, 1 - probHitBonusBeforeBust)).toFixed(4)
  );
  const riskOfRuin20SpinsPct =
    metrics.budgetSpins <= 20 ? riskOfRuinSessionPct : 0;

  let maxSafeBetPerSpinEur = 0.1;
  const targetEffectiveSpins = 0.65 * metrics.spinsFor50Pct;
  for (const preset of BETCLIC_BET_PRESETS_EUR) {
    const spinCost = preset * costFactor;
    const strictSpins = Math.floor(budget / spinCost);
    const effectiveSpins = Math.max(
      strictSpins,
      Math.round(strictSpins / (1 - baseRetention))
    );
    if (effectiveSpins >= targetEffectiveSpins) {
      maxSafeBetPerSpinEur = preset;
    }
  }

  const stopLossRatio =
    slot.volatility === "Extrema" || slot.volatility === "Alta" ? 0.55 : 0.65;
  const takeProfitMult =
    slot.volatility === "Extrema" ? 2.2 : slot.volatility === "Alta" ? 1.8 : 1.5;

  const bankrollHealthLabel: SlotSessionRiskMetrics["bankrollHealthLabel"] =
    probHitBonusBeforeBust >= 0.72
      ? "Confortável"
      : probHitBonusBeforeBust >= 0.5
        ? "Moderado"
        : probHitBonusBeforeBust >= 0.3
          ? "Risco Elevado"
          : "Subcapitalizado";

  return {
    slotId: slot.id,
    sessionBudget: budget,
    effectiveSpinCost: Number(metrics.effectiveSpinCost.toFixed(2)),
    probHitBonusBeforeBust,
    riskOfRuin20SpinsPct,
    riskOfRuinSessionPct,
    maxSafeBetPerSpinEur,
    recommendedStopLossEur: Number(Math.max(1, Math.min(budget, budget * stopLossRatio)).toFixed(2)),
    recommendedTakeProfitEur: Number((budget * takeProfitMult).toFixed(2)),
    bankrollHealthLabel,
  };
}

export function formatLisbonTimeClock(epochMs: number, includeSeconds = false): string {
  const safeMs = Number.isFinite(epochMs) ? epochMs : Date.now();
  return new Intl.DateTimeFormat("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? { second: "2-digit" } : {}),
    hour12: false,
    timeZone: "Europe/Lisbon",
  }).format(new Date(safeMs));
}

function poissonQuantile(lambda: number, targetCdf: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  let pmf = Math.exp(-lambda);
  let cdf = pmf;
  if (cdf >= targetCdf) return 0;
  for (let k = 1; k <= 250; k++) {
    pmf = (pmf * lambda) / k;
    cdf += pmf;
    if (cdf >= targetCdf) return k;
  }
  return 250;
}

export function reclockSlotBonusForecast(
  forecast: SlotBonusForecast,
  nowMs: number
): SlotBonusForecast {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const medianEtaClock = formatLisbonTimeClock(safeNow + forecast.eta.medianEtaSeconds * 1000);
  const meanEtaClock = formatLisbonTimeClock(safeNow + forecast.eta.meanEtaSeconds * 1000);
  const likelyWindowEndClock = formatLisbonTimeClock(
    safeNow + forecast.eta.likelyWindowEndSeconds * 1000
  );
  const p90EtaClock = formatLisbonTimeClock(safeNow + forecast.eta.p90EtaSeconds * 1000);
  const bestWindowClockLabel =
    medianEtaClock === likelyWindowEndClock
      ? medianEtaClock
      : `${medianEtaClock}–${likelyWindowEndClock}`;

  return {
    ...forecast,
    eta: {
      ...forecast.eta,
      medianEtaClock,
      meanEtaClock,
      likelyWindowEndClock,
      p90EtaClock,
      bestWindowClockLabel,
    },
  };
}

export function computeSlotBonusForecast(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    sessionBudget?: number;
    elapsedSeconds?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
    nowMs?: number;
    metrics?: SlotProbabilityBreakdown;
  } = {}
): SlotBonusForecast {
  const cadence =
    Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
      ? Number(options.spinCadenceSeconds)
      : 3;
  const effectiveRtp = Number.isFinite(options.rtpOverride)
    ? Number(options.rtpOverride)
    : slot.rtpDefault;
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();

  const metrics =
    options.metrics ??
    computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: options.betPerSpin,
      sessionBudget: options.sessionBudget,
      elapsedSeconds: options.elapsedSeconds,
      spinCadenceSeconds: cadence,
      rtpOverride: effectiveRtp,
      session: options.session,
    });

  const p = metrics.perSpinProbability;
  const meanSpins = metrics.effectiveMeanSpins;

  // ETA distribution from current moment under active cadence
  const medianEtaSeconds = Math.max(Math.round(cadence), Math.round(metrics.spinsFor50Pct * cadence));
  const meanEtaSeconds = Math.max(medianEtaSeconds, Math.round(meanSpins * cadence));
  const likelyWindowEndSeconds = Math.max(
    meanEtaSeconds,
    Math.round(metrics.spinsFor75Pct * cadence)
  );
  const p90EtaSeconds = Math.max(
    likelyWindowEndSeconds,
    Math.round(metrics.spinsFor90Pct * cadence)
  );

  const medianEtaClock = formatLisbonTimeClock(nowMs + medianEtaSeconds * 1000);
  const meanEtaClock = formatLisbonTimeClock(nowMs + meanEtaSeconds * 1000);
  const likelyWindowEndClock = formatLisbonTimeClock(nowMs + likelyWindowEndSeconds * 1000);
  const p90EtaClock = formatLisbonTimeClock(nowMs + p90EtaSeconds * 1000);
  const bestWindowClockLabel =
    medianEtaClock === likelyWindowEndClock
      ? medianEtaClock
      : `${medianEtaClock}–${likelyWindowEndClock}`;

  const next10mProbability = computeCumulativeBonusProbability(p, Math.max(1, Math.floor(600 / cadence)));
  const next30mProbability = computeCumulativeBonusProbability(p, Math.max(1, Math.floor(1800 / cadence)));

  // Cycle situation tracking toward bonus
  const hasRealSession = Boolean(options.session && options.session.spins > 0);
  const trackedSpins = hasRealSession
    ? Math.max(0, options.session!.spinsSinceLastBonus)
    : metrics.liveCadenceSpins;
  const cycleSource: SlotBonusForecast["cycle"]["cycleSource"] = hasRealSession
    ? "sessão real"
    : "ritmo ao segundo";
  const cycleProgressPct = Math.max(0, Math.round((trackedSpins / Math.max(1, meanSpins)) * 100));
  const cumulativeProbReached = computeCumulativeBonusProbability(p, trackedSpins);
  const spinsRemainingTo50Pct = Math.max(0, metrics.spinsFor50Pct - trackedSpins);
  const spinsRemainingToMean = Math.max(0, Math.round(meanSpins) - trackedSpins);
  const spinsRemainingTo75Pct = Math.max(0, metrics.spinsFor75Pct - trackedSpins);
  const spinsRemainingTo90Pct = Math.max(0, metrics.spinsFor90Pct - trackedSpins);
  const secondsRemainingTo75Pct = Math.round(spinsRemainingTo75Pct * cadence);
  const zScore =
    hasRealSession && options.session!.spins >= 15
      ? computeSessionZScore(options.session!.bonuses, options.session!.spins, p)
      : null;

  let statusLabel = "Fase Inicial (0%–25%)";
  let statusTone: SlotCycleTone = "neutral";
  if (zScore !== null && zScore >= 1.25) {
    statusLabel = `Ritmo Quente (+${zScore.toFixed(1)}σ)`;
    statusTone = "positive";
  } else if (cycleProgressPct >= 90) {
    statusLabel = "Seca Extrema (≥90%)";
    statusTone = "warning";
  } else if (cycleProgressPct >= 75) {
    statusLabel = "Zona Crítica (75%–90%)";
    statusTone = "warning";
  } else if (cycleProgressPct >= 50) {
    statusLabel = "Janela Ativa (50%–75%)";
    statusTone = "positive";
  } else if (cycleProgressPct >= 25) {
    statusLabel = "Em Aproximação (25%–50%)";
    statusTone = "info";
  }

  const wildGuaranteeNote =
    slot.id === "book-of-99" ? " · 99 Wilds garante entrada" : "";
  const statusDetail =
    trackedSpins > 0
      ? `${trackedSpins} sp (${cycleSource}) · ${
          spinsRemainingToMean > 0
            ? `Faltam ~${spinsRemainingToMean} sp p/ média`
            : `Ultrapassou média em +${trackedSpins - Math.round(meanSpins)} sp`
        } · RNG ${formatSlotProbabilityPct(p, 2)}/sp${wildGuaranteeNote}`
      : `Início de ciclo (0 sp) · Média 1 em ${Math.round(meanSpins)} sp · Meta 75%: ${metrics.spinsFor75Pct} sp${wildGuaranteeNote}`;

  // Poisson bonus quantity over active bankroll & hourly horizons + analytical payout pool
  const lambda = Math.max(0, metrics.budgetEffectiveSpinsWithBase * p);
  const expectedBonusesInBudget = Number(lambda.toFixed(2));
  const expNegLambda = Math.exp(-lambda);
  const probZeroBonuses = Number(Math.min(1, Math.max(0, expNegLambda)).toFixed(4));
  const probAtLeast1Bonus = Number(Math.min(1, Math.max(0, 1 - expNegLambda)).toFixed(4));
  const probAtLeast2Bonuses = Number(
    Math.min(1, Math.max(0, 1 - expNegLambda * (1 + lambda))).toFixed(4)
  );
  const probAtLeast3Bonuses = Number(
    Math.min(1, Math.max(0, 1 - expNegLambda * (1 + lambda + (lambda * lambda) / 2))).toFixed(4)
  );

  const likelyBonusesMin = poissonQuantile(lambda, 0.15);
  const likelyBonusesMax = Math.max(likelyBonusesMin, poissonQuantile(lambda, 0.85));
  const likelyBonusesRangeLabel =
    likelyBonusesMin === likelyBonusesMax
      ? likelyBonusesMin === 0 && lambda >= 0.35
        ? "0–1"
        : `${likelyBonusesMin}`
      : `${likelyBonusesMin}–${likelyBonusesMax}`;

  const expectedBonusesIn1Hour = Number(metrics.expectedBonusesPerHour.toFixed(2));
  const expectedBonusesIn2Hours = Number((metrics.expectedBonusesPerHour * 2).toFixed(2));

  const baseShare = estimateBaseGameRetentionShare(slot, effectiveRtp);
  const bonusRtpShare = Math.max(0.04, effectiveRtp / 100 - baseShare);
  const estimatedBonusAvgMult = Math.round(
    Math.min(400, Math.max(2, bonusRtpShare / Math.max(0.0005, p)))
  );
  const estimatedBonusTotalEur = Number(
    (expectedBonusesInBudget * estimatedBonusAvgMult * metrics.effectiveSpinCost).toFixed(2)
  );

  const quantitySummary = `${expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus méd. na banca (faixa ${likelyBonusesRangeLabel}) · ~${estimatedBonusAvgMult}x/bónus (${expectedBonusesIn1Hour.toFixed(1).replace(".", ",")}/h)`;

  return {
    slotId: slot.id,
    eta: {
      medianEtaSeconds,
      meanEtaSeconds,
      likelyWindowEndSeconds,
      p90EtaSeconds,
      medianEtaClock,
      meanEtaClock,
      likelyWindowEndClock,
      p90EtaClock,
      bestWindowClockLabel,
      next10mProbability,
      next30mProbability,
    },
    cycle: {
      trackedSpins,
      cycleSource,
      cycleProgressPct,
      cumulativeProbReached,
      spinsRemainingTo50Pct,
      spinsRemainingToMean,
      spinsRemainingTo75Pct,
      spinsRemainingTo90Pct,
      secondsRemainingTo75Pct,
      zScore,
      statusLabel,
      statusTone,
      statusDetail,
    },
    quantity: {
      expectedBonusesInBudget,
      likelyBonusesMin,
      likelyBonusesMax,
      likelyBonusesRangeLabel,
      probZeroBonuses,
      probAtLeast1Bonus,
      probAtLeast2Bonuses,
      probAtLeast3Bonuses,
      expectedBonusesIn1Hour,
      expectedBonusesIn2Hours,
      estimatedBonusAvgMult,
      estimatedBonusTotalEur,
      quantitySummary,
    },
  };
}

export function computeSlotFidelityAudit(
  slot: SlotEntry,
  options: {
    anteBetActive?: boolean;
    betPerSpin?: number;
    spinCadenceSeconds?: number;
    rtpOverride?: number;
    session?: SlotSessionStats | null;
    metrics?: SlotProbabilityBreakdown;
  } = {}
): SlotFidelityAudit {
  const cadence =
    Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
      ? Number(options.spinCadenceSeconds)
      : 3;
  const rtpProfiles = getSlotRtpProfiles(slot);
  const isSingleRtpStudio = rtpProfiles.length === 1;
  const rtpConfirmed = Number.isFinite(options.rtpOverride);
  const effectiveRtp = rtpConfirmed ? Number(options.rtpOverride) : slot.rtpDefault;
  const minPossibleRtp = rtpProfiles[rtpProfiles.length - 1] ?? slot.rtpDefault;
  const maxPossibleRtp = rtpProfiles[0] ?? slot.rtpDefault;

  const metrics =
    options.metrics ??
    computeSlotBonusMetrics(slot, {
      anteBetActive: options.anteBetActive,
      betPerSpin: options.betPerSpin,
      spinCadenceSeconds: cadence,
      rtpOverride: rtpConfirmed ? effectiveRtp : undefined,
      session: options.session,
    });

  const empiricalSpins = options.session?.spins ?? 0;
  const lowerProb = Math.max(0.0005, metrics.confidenceInterval95.lowerPct / 100);
  const upperProb = Math.min(1, Math.max(lowerProb, metrics.confidenceInterval95.upperPct / 100));
  const meanSpinsConfidenceLow = Math.max(1, Math.round(1 / upperProb));
  const meanSpinsConfidenceHigh = Math.max(meanSpinsConfidenceLow, Math.round(1 / lowerProb));

  const baseFreqUncertainty = slot.dataBasis === "Matemática do fornecedor" ? 6 : 18;
  const sampleReduction = Math.min(8, Math.round(empiricalSpins / 40));
  const frequencyUncertaintyPct = Math.max(3, baseFreqUncertainty - sampleReduction);

  const sourcePts = slot.dataBasis === "Matemática do fornecedor" ? 50 : 32;
  const rtpPts = isSingleRtpStudio || rtpConfirmed ? 32 : maxPossibleRtp - minPossibleRtp >= 3.5 ? 12 : 20;
  const empPts = Math.min(18, Math.round((empiricalSpins / 120) * 18));
  const fidelityScore = Math.min(100, Math.max(44, sourcePts + rtpPts + empPts));

  const fidelityTier: SlotFidelityAudit["fidelityTier"] =
    slot.dataBasis === "Matemática do fornecedor" && (isSingleRtpStudio || rtpConfirmed)
      ? "Máxima (Oficial + RTP Confirmado)"
      : slot.dataBasis === "Matemática do fornecedor"
        ? "Alta (Dados Oficiais)"
        : isSingleRtpStudio || rtpConfirmed
          ? "Sólida (Trackers + RTP Confirmado)"
          : "Moderada (Estimativa & RTP Variável)";

  const rtpStatusLabel = isSingleRtpStudio
    ? "RTP fixo (perfil único)"
    : rtpConfirmed
      ? "Confirmado no menu (i)"
      : "Por confirmar no (i) na Betclic";

  const worstCaseRtp = isSingleRtpStudio || rtpConfirmed ? effectiveRtp : minPossibleRtp;
  const spinsPerHour = 3600 / cadence;
  const worstCaseHourlyLossEur = Number(
    (spinsPerHour * metrics.effectiveSpinCost * Math.max(0, 1 - worstCaseRtp / 100)).toFixed(2)
  );

  const empiricalSampleLabel =
    empiricalSpins >= 100
      ? `Calibração sólida (${empiricalSpins} sp reais)`
      : empiricalSpins >= 15
        ? `Bayes ativo (${empiricalSpins} sp reais)`
        : empiricalSpins > 0
          ? `Amostra curta (${empiricalSpins}/15 sp)`
          : "Sem amostra real registada";

  const truthStatement =
    slot.dataBasis === "Matemática do fornecedor" && (isSingleRtpStudio || rtpConfirmed)
      ? `Dados oficiais do estúdio e RTP confirmado (${effectiveRtp.toFixed(2).replace(".", ",")}%). Incerteza restante deve-se exclusivamente à aleatoriedade RNG certificada SRIJ.`
      : slot.dataBasis === "Matemática do fornecedor"
        ? `Frequência oficial do estúdio (±${frequencyUncertaintyPct}%), mas a Betclic pode usar RTP entre ${minPossibleRtp.toFixed(2).replace(".", ",")}% e ${maxPossibleRtp.toFixed(2).replace(".", ",")}%. Confirma no ícone (i) da slot.`
        : `Frequência estimada por trackers (±${frequencyUncertaintyPct}% → 1 em ${meanSpinsConfidenceLow}–${meanSpinsConfidenceHigh} sp)${!isSingleRtpStudio && !rtpConfirmed ? ` e RTP variável (${minPossibleRtp.toFixed(2).replace(".", ",")}–${maxPossibleRtp.toFixed(2).replace(".", ",")}%)` : ""}. Regista spins reais para afinar Bayes.`;

  return {
    slotId: slot.id,
    fidelityScore,
    fidelityTier,
    dataSourceLabel: slot.dataBasis,
    frequencyUncertaintyPct,
    meanSpinsConfidenceLow,
    meanSpinsConfidenceHigh,
    rtpConfirmed,
    isSingleRtpStudio,
    rtpStatusLabel,
    minPossibleRtp,
    maxPossibleRtp,
    effectiveRtp,
    worstCaseHourlyLossEur,
    empiricalSpins,
    empiricalSampleLabel,
    truthStatement,
  };
}

export type AnteBetComparison = {
  supported: boolean;
  baseCostPerExpectedBonusEur: number;
  anteCostPerExpectedBonusEur: number | null;
  costDeltaPct: number | null;
  bonusProbGainRatio: number | null;
  hourlyLossDeltaEur: number;
  verdict: "vantajosa" | "neutra" | "ineficiente" | "indisponivel";
  summary: string;
};

/**
 * Mathematically compares base game vs Ante Bet cost per expected bonus,
 * frequency gain, and expected hourly loss under independent RNG.
 */
export function compareAnteBetEfficiency(
  slot: SlotEntry,
  options: { betPerSpin?: number; sessionBudget?: number; rtpOverride?: number } = {}
): AnteBetComparison {
  const base = computeSlotBonusMetrics(slot, { ...options, anteBetActive: false });
  const baseCostPerBonus = +(base.effectiveSpinCost * base.effectiveMeanSpins).toFixed(2);
  if (!slot.anteBetSupported || !slot.anteBetCostFactor || !slot.anteBetMultiplier) {
    return {
      supported: false,
      baseCostPerExpectedBonusEur: baseCostPerBonus,
      anteCostPerExpectedBonusEur: null,
      costDeltaPct: null,
      bonusProbGainRatio: null,
      hourlyLossDeltaEur: 0,
      verdict: "indisponivel",
      summary: "Esta slot não suporta Aposta Ante.",
    };
  }
  const ante = computeSlotBonusMetrics(slot, { ...options, anteBetActive: true });
  const anteCostPerBonus = +(ante.effectiveSpinCost * ante.effectiveMeanSpins).toFixed(2);
  const costDeltaPct = baseCostPerBonus > 0 ? +(((anteCostPerBonus - baseCostPerBonus) / baseCostPerBonus) * 100).toFixed(1) : 0;
  const hourlyLossDeltaEur = +(ante.expectedHourlyLossEur - base.expectedHourlyLossEur).toFixed(2);
  const verdict: AnteBetComparison["verdict"] =
    costDeltaPct <= -10
      ? "vantajosa"
      : costDeltaPct <= 5
        ? "neutra"
        : "ineficiente";
  return {
    supported: true,
    baseCostPerExpectedBonusEur: baseCostPerBonus,
    anteCostPerExpectedBonusEur: anteCostPerBonus,
    costDeltaPct,
    bonusProbGainRatio: slot.anteBetMultiplier,
    hourlyLossDeltaEur,
    verdict,
    summary:
      verdict === "vantajosa"
        ? `Ante reduz custo esperado por bónus em ${Math.abs(costDeltaPct).toFixed(1)}% (atenção: aumenta perda/h em €${hourlyLossDeltaEur.toFixed(2)}).`
        : verdict === "neutra"
          ? `Ante mantém custo por bónus próximo (${costDeltaPct > 0 ? "+" : ""}${costDeltaPct.toFixed(1)}%), mas sobe perda/h em €${hourlyLossDeltaEur.toFixed(2)}.`
          : `Ante encarece cada bónus esperado em +${costDeltaPct.toFixed(1)}% — preferir jogo base.`,
  };
}

export type BonusHuntBreakEvenResult = {
  totalInvestedEur: number;
  returnedSoFarEur: number;
  remainingNeededEur: number;
  totalRemainingStakeEur: number;
  requiredAverageMultiplierX: number;
  status: "lucro_garantido" | "exequivel" | "exigente" | "muito_dificil";
  summary: string;
};

/**
 * Computes the exact average bonus multiplier (x) required across remaining
 * unopened bonuses to break even on a Bonus Hunt budget.
 */
export function computeBonusHuntBreakEven(
  remainingBonuses: Array<{ betPerSpinEur: number }>,
  totalInvestedEur: number,
  returnedSoFarEur = 0
): BonusHuntBreakEvenResult {
  const invested = Math.max(0, Number.isFinite(totalInvestedEur) ? totalInvestedEur : 0);
  const returned = Math.max(0, Number.isFinite(returnedSoFarEur) ? returnedSoFarEur : 0);
  const remainingNeededEur = Math.max(0, +(invested - returned).toFixed(2));
  const totalRemainingStakeEur = +remainingBonuses
    .reduce((acc, b) => acc + (Number.isFinite(b.betPerSpinEur) && b.betPerSpinEur > 0 ? b.betPerSpinEur : 0), 0)
    .toFixed(2);

  if (remainingNeededEur <= 0) {
    return {
      totalInvestedEur: invested,
      returnedSoFarEur: returned,
      remainingNeededEur: 0,
      totalRemainingStakeEur,
      requiredAverageMultiplierX: 0,
      status: "lucro_garantido",
      summary: "Investimento já recuperado — todos os bónus restantes são lucro líquido.",
    };
  }
  const reqX = totalRemainingStakeEur > 0 ? +(remainingNeededEur / totalRemainingStakeEur).toFixed(1) : Infinity;
  const status: BonusHuntBreakEvenResult["status"] =
    !Number.isFinite(reqX) || reqX > 150
      ? "muito_dificil"
      : reqX > 90
        ? "exigente"
        : "exequivel";

  return {
    totalInvestedEur: invested,
    returnedSoFarEur: returned,
    remainingNeededEur,
    totalRemainingStakeEur,
    requiredAverageMultiplierX: reqX,
    status,
    summary: Number.isFinite(reqX)
      ? `Média necessária de ${reqX.toFixed(1).replace(".", ",")}x nos ${remainingBonuses.length} bónus por abrir para break-even.`
      : "Sem bónus restantes suficientes para cobrir o défice.",
  };
}

export type OptimalSlotSessionPlan = {
  slotId: string;
  slotName: string;
  sessionBudgetEur: number;
  recommendedBetPerSpinEur: number;
  expectedSpins: number;
  expectedLossPerHourEur: number;
  stopLossEur: number;
  takeProfitEur: number;
  probBonusBeforeBustPct: number;
  riskOfZeroBonusPct: number;
  rngDisclaimer: string;
};

/**
 * Generates a disciplined, volatility-aware slot session plan obeying
 * strict independent RNG mathematics (zero gambler's fallacy).
 */
export function computeOptimalSlotSessionPlan(
  slot: SlotEntry,
  options: { sessionBudgetEur?: number; rtpOverride?: number; anteBetActive?: boolean } = {}
): OptimalSlotSessionPlan {
  const budget = Math.max(5, Number.isFinite(options.sessionBudgetEur) ? Number(options.sessionBudgetEur) : 20);
  const risk = computeSlotSessionRiskMetrics(slot, {
    sessionBudget: budget,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
    betPerSpin: 0.2,
  });
  const bestBet = risk.maxSafeBetPerSpinEur;
  const finalMetrics = computeSlotBonusMetrics(slot, {
    sessionBudget: budget,
    betPerSpin: bestBet,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
  });
  const finalRisk = computeSlotSessionRiskMetrics(slot, {
    sessionBudget: budget,
    betPerSpin: bestBet,
    rtpOverride: options.rtpOverride,
    anteBetActive: options.anteBetActive,
  });

  return {
    slotId: slot.id,
    slotName: slot.name,
    sessionBudgetEur: +budget.toFixed(2),
    recommendedBetPerSpinEur: bestBet,
    expectedSpins: finalMetrics.budgetEffectiveSpinsWithBase,
    expectedLossPerHourEur: +finalMetrics.expectedHourlyLossEur.toFixed(2),
    stopLossEur: finalRisk.recommendedStopLossEur,
    takeProfitEur: finalRisk.recommendedTakeProfitEur,
    probBonusBeforeBustPct: +(finalRisk.probHitBonusBeforeBust * 100).toFixed(1),
    riskOfZeroBonusPct: +(finalRisk.riskOfRuinSessionPct * 100).toFixed(1),
    rngDisclaimer: "Cada spin é independente (RNG certificado SRIJ). O plano protege a banca, mas não altera a margem da casa.",
  };
}
