import { type LiveForecast, type MatchView, type TeamLineup } from "./football.ts";
import { type AgentPhase } from "./agents.ts";
import { decorrelateAgentVotes, type MatchEvolutionDiagnostics } from "./evolution-agents.ts";
import { type PrecisionMetaConsensus } from "./autonomous-agents.ts";
import { type MatchPropsForecast, type PropLeaderEntry } from "./props-markets.ts";

export type AgentFinding = {
  agent: string;
  status: "executed" | "waiting" | "blocked";
  summary: string;
};

export type MarketSpecialistFinding = {
  specialist: string;
  group: string;
  markets: { name: string; probability: number }[];
  status: "executed" | "blocked";
  calibration: "validada" | "degradada" | "provisória";
  calibrationObservations: number;
  learnedWeight: number;
  note: string;
};

export type AgentCoordinatorDiagnostics = {
  status: "consenso" | "divergência" | "insuficiente";
  action: "prosseguir" | "observar" | "abster";
  agreementPct: number;
  decisiveFamilies: number;
  fractured: boolean;
  reasons: string[];
};

export type ValueBetCandidate = {
  outcome: "1" | "X" | "2";
  selection: string;
  modelProbability: number;
  marketProbability: number;
  odds: number;
  modelFairOdds: number;
  minimumOddsForTwoPctEv: number;
  edge: number;
  expectedValue: number;
  quarterKellyPct: number;
  mathematicallyQualified: boolean;
  actionable: boolean;
  reasons: string[];
};

export type FormMomentum = {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  ppg: number | null;
  weightedFormScore: number | null;
  streak: string;
};

export type ReliabilityBreakdown = {
  sampleScore: number;
  formScore: number;
  marketScore: number;
  coherenceScore: number;
  contextScore: number;
  total: number;
  grade: "Baixa" | "Moderada" | "Elevada";
};

export type AgentConsensusVote = {
  id: string;
  agent: string;
  family: string;
  status: "executed" | "waiting";
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  reason: string;
};

export type AgentConsensusSummary = {
  votes: AgentConsensusVote[];
  executedAgents: number;
  totalAgents: number;
  decisiveVotes: number;
  breakdown: { "1": number; X: number; "2": number; neutro: number };
  topOutcome: "1" | "X" | "2" | null;
  topSelection: string | null;
  votesForTop: number;
  consensusPct: number;
  meetsThreshold75: boolean;
  summary: string;
};

export type MatchBetRecommendation = {
  action: "apostar" | "apoio_principal" | "observar" | "nao_apostar";
  headline: string;
  targetOutcome: "1" | "X" | "2" | null;
  targetPick: string | null;
  targetSelection: string | null;
  targetOdds: number | null;
  modelProbability: number | null;
  consensusProbability: number | null;
  edge: number | null;
  expectedValue: number | null;
  stakePct: number;
  reasons: string[];
  caution: string | null;
};

export type MatchAgentContext = {
  eventId: string;
  leagueId: string;
  fetchedAt: string;
  standings: {
    homeRank: number | null;
    homePoints: number | null;
    homePlayed: number | null;
    homeDiff: string | null;
    awayRank: number | null;
    awayPoints: number | null;
    awayPlayed: number | null;
    awayDiff: string | null;
    /** Optional league and team objective metadata; without it the motivation agent abstains. */
    leagueSize?: number | null;
    homeObjectiveRank?: number | null;
    awayObjectiveRank?: number | null;
    roundsRemaining?: number | null;
  } | null;
  lastFive: {
    homeGames: number;
    homeGoalsFor: number;
    homeGoalsAgainst: number;
    awayGames: number;
    awayGoalsFor: number;
    awayGoalsAgainst: number;
  } | null;
  lineMovement: {
    provider: string | null;
    openHomeOdds: number | null;
    closeHomeOdds: number | null;
    openDrawOdds: number | null;
    closeDrawOdds: number | null;
    openAwayOdds: number | null;
    closeAwayOdds: number | null;
    overUnderLine: number | null;
    overOdds: number | null;
    underOdds: number | null;
    spreadLine: string | null;
  } | null;
  availability: {
    homeRosterCount: number;
    awayRosterCount: number;
    homeInjuries: number;
    awayInjuries: number;
    injuryNames: string[];
  } | null;
  lineups?: {
    home: TeamLineup | null;
    away: TeamLineup | null;
  } | null;
  seasonStats: {
    homeGoals: string | null;
    homeConceded: string | null;
    awayGoals: string | null;
    awayConceded: string | null;
  } | null;
  weather?: {
    tempC: number | null;
    windKmh: number | null;
    condition: string | null;
    isRainOrWind?: boolean;
  } | null;
  scorerLeaders?: PropLeaderEntry[] | null;
};

export type CalibrationSnapshot = {
  observations: number;
  brier: number | null;
  logLoss: number | null;
  degradedMarkets?: string[];
  recoveringMarkets?: string[];
  marketMetrics?: Array<{
    market: string;
    observations: number;
    brier: number | null;
    logLoss: number | null;
    eligible: boolean;
  }>;
};

export type AgentTrustDiagnostics = {
  overallTrustScore: number;
  trustGrade: "Baixa" | "Moderada" | "Elevada";
  crossModelAgreementPct: number | null;
  avgModelTvd: number | null;
  decisiveFamiliesCount: number;
  consensusFractured: boolean;
  targetMarketDegraded: boolean;
  calibrationHealth: "validada" | "degradada" | "provisória";
  contextFreshness: "fresco" | "envelhecido" | "ausente";
  activeRisks: string[];
  protectiveAdjustments: string[];
};

export type PreMatchMarketCategory =
  | "Resultado"
  | "Dupla hipótese"
  | "Handicap asiático"
  | "Handicap europeu"
  | "Total de golos"
  | "Ambas marcam"
  | "Golos por equipa"
  | "Baliza inviolada"
  | "Cantos"
  | "Remates enquadrados"
  | "Cartões"
  | "Jogador a marcar";

export type PreMatchMarketOpportunity = {
  id: string;
  market: string;
  selection: string;
  category: PreMatchMarketCategory;
  probability: number;
  fairOdds: number | null;
  bookOdds: number | null;
  marketImpliedProbability: number | null;
  edge: number | null;
  expectedValue: number | null;
  kellyPct: number;
  studyScore: number;
  confidenceLabel: "Elite" | "Forte" | "Consistente" | "Moderado";
  thesis: string;
  backingFactors: string[];
  cautionFlags: string[];
  supportingAgentsCount?: number;
  supportingAgentHitRate?: number | null;
  /** A probabilidade foi corrigida com resultados reais deste mercado. */
  calibrated?: boolean;
};

export type PreMatchMultiMarketStudy = {
  status: "ativo" | "cautela" | "bloqueado";
  blockedReason: string | null;
  adjustedXg: { home: number; away: number; total: number };
  tacticalProfile: string;
  bestPick: PreMatchMarketOpportunity | null;
  topOpportunities: PreMatchMarketOpportunity[];
  /** Cantos, remates, cartões e marcadores que passaram os filtros, além dos quatro em destaque. */
  propOpportunities?: PreMatchMarketOpportunity[];
  studySummary: string;
  keyDrivers: string[];
  ouEvaluation: {
    line: number;
    overProb: number;
    underProb: number;
    overOdds: number;
    underOdds: number;
    overEv: number;
    underEv: number;
  } | null;
};

export type MatchAgentReport = {
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  modelSource: "recent-form" | "historical-strength";
  historicalMatches: number;
  forecastAvailable: boolean;
  /** Operational forecast: logarithmic blend of model and de-vigged market when available. */
  probabilities: { home: number; draw: number; away: number } | null;
  /** Original independent model distribution, retained for audit. */
  rawModelProbabilities: { home: number; draw: number; away: number } | null;
  topPick: { label: string; probability: number } | null;
  confidence: "baixa" | "moderada";
  reliabilityScore: number;
  reliabilityBreakdown: ReliabilityBreakdown;
  entropyRatio: number | null;
  overround: number | null;
  kellyFraction: number;
  formAnalysis: {
    home: FormMomentum;
    away: FormMomentum;
  };
  goalProfile: {
    expectedTotal: number;
    xgDiff: number;
    over25Prob: number | null;
    bttsProb: number | null;
  };
  dataQuality: string[];
  blockingFlags: string[];
  agentConsensus: AgentConsensusSummary;
  recommendation: MatchBetRecommendation;
  findings: AgentFinding[];
  marketSpecialists: MarketSpecialistFinding[];
  coordinator: AgentCoordinatorDiagnostics;
  valueBets: ValueBetCandidate[];
  marketAudit: {
    status: "coherent" | "warning" | "unavailable";
    checks: number;
    issues: string[];
  };
  market: {
    fairHome: number | null;
    fairDraw: number | null;
    fairAway: number | null;
    bestEdge: number | null;
    bestSelection: string | null;
    expectedReturn: number | null;
  };
  decision: "sem aposta" | "observar" | "valor potencial";
  activeModules: number;
  enriched: boolean;
  decorrelatedConsensus?: ReturnType<typeof decorrelateAgentVotes>;
  evolutionDiagnostics?: MatchEvolutionDiagnostics;
  trustDiagnostics?: AgentTrustDiagnostics;
  preMatchStudy?: PreMatchMultiMarketStudy | null;
  propsForecast?: MatchPropsForecast | null;
  precisionMeta?: PrecisionMetaConsensus;
};

export type PhaseOperationalStatus = {
  phaseId: AgentPhase;
  phaseName: string;
  supervisor: string;
  totalAgents: number;
  activeAgents: number;
  matchingFixtures: number;
  status: "ativo" | "em espera" | "sem jogos";
  summary: string;
};

export type LiveReliabilityBreakdown = {
  telemetryScore: number;
  priorScore: number;
  maturityScore: number;
  syncScore: number;
  integrityScore: number;
  total: number;
  grade: "Baixa" | "Moderada" | "Elevada";
};

export type LiveSupervisorDecision = {
  decision: "abster" | "observar" | "acompanhar";
  headline: string;
  reason: string;
  blockers: string[];
  cautions: string[];
  recommendedAction: string;
};

export type LiveMarketCategory =
  | "Resultado"
  | "Dupla hipótese"
  | "Total de golos"
  | "Golos restantes"
  | "Ambas marcam"
  | "Golos por equipa"
  | "Baliza inviolada"
  | "Handicap europeu"
  | "Restante do jogo"
  | "Próximo golo"
  | "Cantos"
  | "Remates enquadrados"
  | "Cartões"
  | "Jogador a marcar";

export type LiveMarketOpportunity = {
  id: string;
  market: string;
  selection: string;
  category: LiveMarketCategory;
  probability: number;
  fairOdds: number | null;
  baselineProbability: number;
  liveShiftPp: number;
  studyScore: number;
  confidenceLabel: "Forte" | "Consistente" | "Moderado";
  thesis: string;
  backingFactors: string[];
  supportingAgentsCount?: number;
  supportingAgentHitRate?: number | null;
};

export type LiveMatchStudy = {
  status: "ativo" | "cautela" | "bloqueado";
  blockedReason: string | null;
  tacticalState: string;
  paceLabel: "Frenético" | "Aberto" | "Equilibrado" | "Fechado";
  paceRatio: number;
  bestPick: LiveMarketOpportunity | null;
  topOpportunities: LiveMarketOpportunity[];
  studySummary: string;
  keyDrivers: string[];
};

export type LiveMatchAgentReport = {
  matchId: string;
  match: string;
  league: string;
  detail: string;
  minute: number | null;
  phaseId: AgentPhase;
  forecast: LiveForecast | null;
  modelSource: MatchView["modelSource"];
  historicalMatches: number;
  votes: AgentConsensusVote[];
  executedAgents: number;
  totalAgents: number;
  consensus: ReturnType<typeof decorrelateAgentVotes>;
  reliabilityBreakdown: LiveReliabilityBreakdown;
  reliabilityScore: number;
  supervisor: LiveSupervisorDecision;
  liveStudy: LiveMatchStudy | null;
  propsForecast?: MatchPropsForecast | null;
  fairLiveMarkets: Array<{
    name: string;
    probability: number;
    fairOdds: number | null;
    tag: string;
  }>;
};
