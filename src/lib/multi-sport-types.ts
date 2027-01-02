import { type MultiSportCalibrationAdjustment, type MultiSportValidationReport } from "./multi-sport-calibration.ts";
import { type SportGateResult } from "./multi-sport-gates.ts";
import { type MultiSportDecorrelatedConsensus, type MultiSportPrecisionShield, type TelemetrySummaryResult } from "./multi-sport-agents.ts";

export type OtherSport =
  | "basketball"
  | "tennis"
  | "hockey"
  | "baseball"
  | "american-football"
  | "mma"
  | "rugby"
  | "volleyball"
  | "australian-football"
  | "lacrosse"
  | "handball"
  | "futsal"
  | "cs2";

/** Qualquer desporto da app. */
export type AnySport = OtherSport | "football";

export type MultiSportOdds = {
  provider: string | null;
  details: string | null;
  overUnder: number | null;
  homeOdds: number | null;
  awayOdds: number | null;
  fairHome: number | null;
  fairAway: number | null;
  overround: number | null;
  /** Hipótese de empate ao fim do tempo normal, no andebol. */
  fairDraw?: number;
};

export type MultiSportAgentVote = {
  id: string;
  agent: string;
  family: string;
  status: "executed" | "waiting";
  vote: "home" | "away" | "neutro";
  confidence: number;
  reason: string;
};

export type MultiSportMarketCategory =
  | "Vencedor"
  | "Handicap"
  | "Totais"
  | "Parciais / Sets";

export type MultiSportMarketOpportunity = {
  id: string;
  market: string;
  selection: string;
  category: MultiSportMarketCategory;
  probability: number | null;
  fairOdds: number | null;
  referenceLine: string | null;
  studyScore: number;
  confidenceLabel: "Forte" | "Consistente" | "Moderado";
  thesis: string;
  basisLabel: string;
};

export type MultiSportMatchStudy = {
  sportLabel: string;
  projectedTotal: number | null;
  expectedMarginHome: number | null;
  spreadAnalysis: string | null;
  totalsAnalysis: string | null;
  tacticalSummary: string;
  bestPick: MultiSportMarketOpportunity | null;
  topOpportunities: MultiSportMarketOpportunity[];
  validationStatus: "unvalidated";
};

export type MultiSportLiveOpportunity = {
  market: string;
  selection: string;
  basisLabel: string;
  leaningProb: number | null;
  fairOdds: number | null;
  score: number;
  note: string;
};

export type MultiSportLiveStudy = {
  sportLabel: string;
  stateSummary: string;
  paceLabel: "Acelerado" | "Equilibrado" | "Travado";
  projectedTotal: number | null;
  liveWinProbHome?: number | null;
  liveShiftPp?: number | null;
  momentumNote?: string | null;
  bestPick: MultiSportLiveOpportunity | null;
  topOpportunities: MultiSportLiveOpportunity[];
  validationStatus: "unvalidated" | "validated";
};

export type MultiSportReliabilityBreakdown = {
  dataCoverage: number;
  sampleStrength: number;
  marketAlignment: number;
  contextDepth: number;
  consensusStrength: number;
  total: number;
  grade: "A+" | "A" | "B" | "C";
};

export type MultiSportExploratoryEdge = {
  side: "home" | "away";
  market: string;
  selection: string;
  odds: number;
  modelProb: number;
  fairProb: number;
  edge: number;
  expectedValue: number;
  quarterKelly: number;
};

export type MultiSportSupervisorDecision = {
  decision: "Prosseguir (Validado)" | "Exploratório" | "Observar" | "Abster";
  actionableForBetting: boolean;
  cautions: string[];
  reason: string;
};

export type MultiSportAnalysis = {
  reliabilityScore: number;
  reliabilityBreakdown?: MultiSportReliabilityBreakdown;
  favorite: string | null;
  modelProbHome: number | null;
  modelProbAway: number | null;
  pythagoreanProbHome?: number | null;
  edgeHome: number | null;
  edgeAway: number | null;
  exploratoryEdge?: MultiSportExploratoryEdge | null;
  bestPlay: string | null;
  bestEdge: number | null;
  expectedValue: number | null;
  kellyFraction: number;
  paceNote: string;
  basis: string;
  markovSets?: { setHome: number; setAway: number; expectedSets: number } | null;
  agentCouncil?: MultiSportAgentVote[];
  specializedCouncil?: MultiSportAgentVote[];
  fullCouncil?: MultiSportAgentVote[];
  consensusHomePct?: number | null;
  decorrelatedConsensus?: MultiSportDecorrelatedConsensus | null;
  precisionShield?: MultiSportPrecisionShield | null;
  qualityGate?: SportGateResult | null;
  supervisor?: MultiSportSupervisorDecision | null;
  telemetrySummary?: TelemetrySummaryResult | null;
  lineSignals?: {
    mlSteamHomePp: number | null;
    spreadMove: number | null;
    totalMove: number | null;
  } | null;
  impliedTeamTotals?: { home: number; away: number } | null;
  preMatchStudy?: MultiSportMatchStudy | null;
  liveStudy?: MultiSportLiveStudy | null;
  validationStatus: "unvalidated" | "validated";
  recommendationStatus: "blocked_unvalidated" | "insufficient_data" | "validated_ready";
};

export type MultiSportLeader = {
  side: "home" | "away";
  category: string;
  player: string;
  value: string;
};

export type MultiSportEvent = {
  id: string;
  sport: OtherSport;
  competition: string;
  espnSport?: string | null;
  espnSlug?: string | null;
  /** Campeonato no nosso modelo de pontos, quando não é da ESPN. */
  leagueKey?: string | null;
  /** Basebol: quem começa a lançar por cada equipa, quando já se sabe. */
  titulares?: [home: string, away: string] | null;
  /** Nomes das duas equipas na fonte europeia, para pedir os últimos jogos. */
  slugs?: [home: string, away: string] | null;
  home: string;
  away: string;
  start: string;
  phase: "pre" | "in" | "post";
  detail: string;
  homeScore: string | null;
  awayScore: string | null;
  homeRecord?: string | null;
  awayRecord?: string | null;
  homeWinPct?: number | null;
  awayWinPct?: number | null;
  homeGamesPlayed?: number;
  awayGamesPlayed?: number;
  homeLogo?: string | null;
  awayLogo?: string | null;
  homeRank?: number | null;
  awayRank?: number | null;
  linescores?: { home: string[]; away: string[] } | null;
  leaders?: MultiSportLeader[];
  venue?: string | null;
  broadcast?: string | null;
  odds?: MultiSportOdds | null;
  analysis?: MultiSportAnalysis | null;
};

export type MultiSportBoard = {
  events: MultiSportEvent[];
  failedCompetitions: string[];
  generatedAt: string;
  status: "available" | "partial" | "unavailable" | "empty";
};

export type MultiSportStandingEntry = {
  rank: number | null;
  team: string;
  abbreviation: string;
  wins: number | null;
  losses: number | null;
  winPct: number | null;
  avgFor: string | null;
  avgAgainst: string | null;
  differential: string | null;
  streak: string | null;
};

export type MultiSportStandingsGroup = {
  name: string;
  entries: MultiSportStandingEntry[];
};

export type MultiSportStandings = {
  sport: OtherSport;
  espnSport: string;
  slug: string;
  leagueName: string;
  groups: MultiSportStandingsGroup[];
  status: "available" | "unavailable";
};

export type MultiSportEventSummary = {
  eventId: string;
  teamStats: Array<{ name: string; home: string; away: string }>;
  injuries: Array<{ team: string; items: Array<{ player: string; status: string }> }>;
  lineMovement: {
    provider: string | null;
    spreadOpen: string | null;
    spreadClose: string | null;
    totalOpen: string | null;
    totalClose: string | null;
    mlHomeOpen: string | null;
    mlHomeClose: string | null;
    mlAwayOpen: string | null;
    mlAwayClose: string | null;
  } | null;
  predictor: { homePct: number; awayPct: number } | null;
  seasonSeriesSummary: string | null;
  status: "available" | "partial" | "unavailable";
};

export type MultiSportEnrichment = {
  summary?: MultiSportEventSummary | null;
  standings?: MultiSportStandings | null;
  calibrationAdjustment?: MultiSportCalibrationAdjustment | null;
  agentWeights?: Record<string, number>;
  familyWeights?: Record<string, number>;
  validationReport?: MultiSportValidationReport | null;
};
