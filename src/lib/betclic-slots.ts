export type SlotVolatility = "Baixa" | "Média" | "Média-Alta" | "Alta" | "Extrema";

export type SlotEntry = {
  id: string;
  name: string;
  provider:
    | "Pragmatic Play"
    | "Hacksaw Gaming"
    | "Play'n GO"
    | "NetEnt"
    | "Amusnet";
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
  spinsFor50Pct: number;
  spinsFor75Pct: number;
  spinsFor90Pct: number;
  recommendedBudget50Pct: number;
  recommendedBudget75Pct: number;
  liveCadenceSpins: number;
  liveElapsedBonusProbability: number;
  expectedSecondsToBonus: number;
  empiricalRate: number | null;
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
  buckets: {
    fast: number; // <= 50 spins
    medium: number; // 51..150 spins
    long: number; // 151..300 spins
    veryLongOrNone: number; // > 300 or no bonus before bust
  };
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

export const SLOT_SESSIONS_STORAGE_KEY = "marb0ro-bets:betclic-slot-sessions:v1";
export const SLOT_FAVORITES_STORAGE_KEY = "marb0ro-bets:betclic-slot-favorites:v1";
export const SLOT_RTP_OVERRIDES_STORAGE_KEY = "marb0ro-bets:betclic-slot-rtp-overrides:v1";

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
  if (slot.provider === "Amusnet") {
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

  const spinsFor50Pct = spinsForTargetProbability(perSpinProbability, 0.5);
  const spinsFor75Pct = spinsForTargetProbability(perSpinProbability, 0.75);
  const spinsFor90Pct = spinsForTargetProbability(perSpinProbability, 0.9);

  const cadence = Number.isFinite(options.spinCadenceSeconds) && (options.spinCadenceSeconds ?? 0) > 0
    ? Number(options.spinCadenceSeconds)
    : 3;
  const elapsed = Number.isFinite(options.elapsedSeconds) && (options.elapsedSeconds ?? 0) > 0
    ? Math.floor(Number(options.elapsedSeconds))
    : 0;

  const liveCadenceSpins = Math.floor(elapsed / cadence);
  const liveElapsedBonusProbability = computeCumulativeBonusProbability(perSpinProbability, liveCadenceSpins);

  const sessionSpins = options.session?.spins ?? 0;
  const sessionBonuses = options.session?.bonuses ?? 0;
  const empiricalRate = sessionSpins > 0 ? sessionBonuses / sessionSpins : null;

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
    spinsFor50Pct,
    spinsFor75Pct,
    spinsFor90Pct,
    recommendedBudget50Pct: Number((spinsFor50Pct * effectiveSpinCost).toFixed(2)),
    recommendedBudget75Pct: Number((spinsFor75Pct * effectiveSpinCost).toFixed(2)),
    liveCadenceSpins,
    liveElapsedBonusProbability,
    expectedSecondsToBonus: Math.round(effectiveMeanSpins * cadence),
    empiricalRate,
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
  const spinCost = metrics.effectiveSpinCost;
  const pBonus = metrics.perSpinProbability;
  const pBaseHit = Math.min(0.65, Math.max(0.08, slot.hitFrequencyPct / 100));
  const baseShare = estimateBaseGameRetentionShare(slot, options.rtpOverride);
  const avgWinOnBaseHit = baseShare / pBaseHit; // in multiples of stake

  let sessionsWithBonus = 0;
  let totalSpinsAll = 0;
  let totalBonusesAll = 0;
  const firstBonusSpins: number[] = [];
  const buckets = { fast: 0, medium: 0, long: 0, veryLongOrNone: 0 };

  for (let t = 0; t < trials; t++) {
    let bank = budget;
    let spins = 0;
    let bonuses = 0;
    let firstAt: number | null = null;
    const maxSafetySpins = Math.max(2500, metrics.budgetEffectiveSpinsWithBase * 4);

    while (bank >= spinCost - 1e-9 && spins < maxSafetySpins) {
      spins += 1;
      bank -= spinCost;

      if (rng() < pBonus) {
        bonuses += 1;
        if (firstAt === null) firstAt = spins;
        // Stop counting after hitting bonus if we only need survival, or continue session with modest average bonus return (~55x)
        const bonusPayoutFactor = 18 + rng() * 68;
        bank += spinCost * bonusPayoutFactor;
      } else if (rng() < pBaseHit) {
        // Skewed small/medium base payout centered on avgWinOnBaseHit
        const u = rng();
        const payoutMult = avgWinOnBaseHit * (0.35 + 1.3 * u * u * 1.4);
        bank += spinCost * payoutMult;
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

export function loadSlotFavorites(storage: Storage): string[] {
  try {
    const raw = storage.getItem(SLOT_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveSlotFavorites(storage: Storage, ids: string[]): void {
  try {
    storage.setItem(SLOT_FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids))));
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

export function saveSlotSessions(storage: Storage, sessions: Record<string, SlotSessionStats>): void {
  try {
    storage.setItem(SLOT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeSlotSessions(
  local: Record<string, SlotSessionStats>,
  remote: unknown
): Record<string, SlotSessionStats> {
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return local;
  const merged: Record<string, SlotSessionStats> = { ...local };
  for (const [slotId, val] of Object.entries(remote as Record<string, unknown>)) {
    if (!val || typeof val !== "object") continue;
    const r = val as Partial<SlotSessionStats>;
    if (typeof r.slotId !== "string" || !r.slotId) continue;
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

export function loadSlotRtpOverrides(storage: Storage): Record<string, number> {
  try {
    const raw = storage.getItem(SLOT_RTP_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 80 && n <= 99.5) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSlotRtpOverrides(storage: Storage, overrides: Record<string, number>): void {
  try {
    storage.setItem(SLOT_RTP_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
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


