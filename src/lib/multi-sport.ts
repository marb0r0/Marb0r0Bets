import { tennisMarkovMatchWin } from "./evolution-agents.ts";
import { timeoutSignal } from "./timeout-signal.ts";
import { fetchCachedEspnJson, resetSharedEspnCacheForTests } from "./espn-cache.ts";
import {
  isMultiSportRecommendationEligible,
  type MultiSportCalibrationAdjustment,
  type MultiSportValidationReport,
} from "./multi-sport-calibration.ts";
import { applySportQualityGate, type SportGateResult } from "./multi-sport-gates.ts";
import {
  analyzeMultiSportTelemetry,
  computePythagoreanWinPct,
  decorrelateMultiSportVotes,
  evaluateMultiSportPrecisionShield,
  evaluateSpecializedMultiSportAgents,
  type MultiSportDecorrelatedConsensus,
  type MultiSportPrecisionShield,
  type TelemetrySummaryResult,
} from "./multi-sport-agents.ts";
export type { MultiSportPrecisionShield };

export type OtherSport =
  | "basketball"
  | "tennis"
  | "hockey"
  | "baseball"
  | "american-football"
  | "mma"
  | "handball"
  | "futsal"
  | "cs2";

export type MultiSportOdds = {
  provider: string | null;
  details: string | null;
  overUnder: number | null;
  homeOdds: number | null;
  awayOdds: number | null;
  fairHome: number | null;
  fairAway: number | null;
  overround: number | null;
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

type EspnCompetitionConfig = {
  sport: OtherSport;
  espnSport: string;
  slug: string;
  name: string;
};

const CORE_COMPETITIONS: EspnCompetitionConfig[] = [
  { sport: "basketball", espnSport: "basketball", slug: "nba", name: "NBA" },
  { sport: "basketball", espnSport: "basketball", slug: "wnba", name: "WNBA" },
  {
    sport: "basketball",
    espnSport: "basketball",
    slug: "mens-college-basketball",
    name: "NCAA Masculino",
  },
  {
    sport: "basketball",
    espnSport: "basketball",
    slug: "womens-college-basketball",
    name: "NCAA Feminino",
  },
  { sport: "tennis", espnSport: "tennis", slug: "atp", name: "ATP" },
  { sport: "tennis", espnSport: "tennis", slug: "wta", name: "WTA" },
];

const EXPANDED_COMPETITIONS: EspnCompetitionConfig[] = [
  { sport: "hockey", espnSport: "hockey", slug: "nhl", name: "NHL" },
  { sport: "baseball", espnSport: "baseball", slug: "mlb", name: "MLB" },
  { sport: "american-football", espnSport: "football", slug: "nfl", name: "NFL" },
  {
    sport: "american-football",
    espnSport: "football",
    slug: "college-football",
    name: "NCAA Football",
  },
  { sport: "mma", espnSport: "mma", slug: "ufc", name: "UFC" },
];

export const MULTI_SPORT_STANDINGS_LEAGUES: Array<{
  sport: OtherSport;
  espnSport: string;
  slug: string;
  name: string;
}> = [
  { sport: "basketball", espnSport: "basketball", slug: "nba", name: "NBA" },
  { sport: "basketball", espnSport: "basketball", slug: "wnba", name: "WNBA" },
  { sport: "hockey", espnSport: "hockey", slug: "nhl", name: "NHL" },
  { sport: "baseball", espnSport: "baseball", slug: "mlb", name: "MLB" },
  { sport: "american-football", espnSport: "football", slug: "nfl", name: "NFL" },
];

type RawCompetitor = {
  homeAway?: string;
  score?: string;
  curatedRank?: { current?: number };
  records?: Array<{ type?: string; name?: string; summary?: string }>;
  linescores?: Array<{ displayValue?: string; value?: number }>;
  team?: { id?: string; displayName?: string; shortDisplayName?: string };
  athlete?: { displayName?: string };
  displayName?: string;
};

type RawEvent = {
  id?: string;
  date?: string;
  name?: string;
  shortName?: string;
  status?: {
    type?: { state?: string; shortDetail?: string; detail?: string };
  };
  competitions?: Array<{
    competitors?: RawCompetitor[];
    status?: {
      type?: { state?: string; shortDetail?: string; detail?: string };
    };
    venue?: { fullName?: string; address?: { city?: string } };
    broadcasts?: Array<{ names?: string[] }>;
    leaders?: Array<{
      displayName?: string;
      shortDisplayName?: string;
      leaders?: Array<{
        displayValue?: string;
        athlete?: { displayName?: string; team?: { id?: string } };
        team?: { id?: string };
      }>;
    }>;
    odds?: Array<{
      provider?: { name?: string };
      details?: string;
      overUnder?: number;
      homeTeamOdds?: { moneyLine?: number };
      awayTeamOdds?: { moneyLine?: number };
      moneyline?: {
        home?: { close?: { odds?: string }; open?: { odds?: string } };
        away?: { close?: { odds?: string }; open?: { odds?: string } };
      };
    }>;
  }>;
};

type Payload = { events?: RawEvent[] };
type ProviderResult = { events: MultiSportEvent[]; ok: boolean; name: string };

const cache = new Map<string, { expires: number; board: MultiSportBoard }>();
const boardInflight = new Map<string, Promise<MultiSportBoard>>();
const lastGoodMultiSport = new Map<string, { savedAt: number; board: MultiSportBoard }>();
const MS_SNAPSHOT_PREFIX = "marb0ro-bets:ms-board:v1:";
const standingsCache = new Map<
  string,
  { expires: number; value: MultiSportStandings }
>();
const standingsInflight = new Map<string, Promise<MultiSportStandings>>();
const summaryCache = new Map<
  string,
  { expires: number; value: MultiSportEventSummary }
>();
const summaryInflight = new Map<string, Promise<MultiSportEventSummary>>();
const missingKeyNegativeCache = new Map<string, number>();

export function resetMultiSportCacheForTests(): void {
  cache.clear();
  boardInflight.clear();
  lastGoodMultiSport.clear();
  standingsCache.clear();
  standingsInflight.clear();
  summaryCache.clear();
  summaryInflight.clear();
  missingKeyNegativeCache.clear();
  resetSharedEspnCacheForTests();
}

const SPORT_LABELS_PT: Record<OtherSport, string> = {
  basketball: "Basquetebol",
  tennis: "Ténis",
  hockey: "Hóquei no Gelo",
  baseball: "Basebol",
  "american-football": "Futebol Americano",
  mma: "MMA",
  handball: "Andebol",
  futsal: "Futsal",
  cs2: "CS2",
};

function normName(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function dateKey(offset: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const d = new Date(
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day) + offset
    )
  );
  return (
    d.getUTCFullYear() +
    "-" +
    String(d.getUTCMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getUTCDate()).padStart(2, "0")
  );
}

function nameOf(c: RawCompetitor | undefined, fallback: string) {
  return (
    c?.team?.displayName ??
    c?.athlete?.displayName ??
    c?.displayName ??
    c?.team?.shortDisplayName ??
    fallback
  );
}

export function parseWinLossRecord(summary: string | null | undefined): {
  wins: number;
  losses: number;
  ties: number;
  games: number;
  winPct: number | null;
} {
  if (!summary) return { wins: 0, losses: 0, ties: 0, games: 0, winPct: null };
  const parts = summary
    .trim()
    .split("-")
    .map((x) => Number(x.trim()));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return { wins: 0, losses: 0, ties: 0, games: 0, winPct: null };
  }
  const wins = parts[0];
  const losses = parts[1];
  const ties = parts[2] ?? 0;
  const games = wins + losses + ties;
  return {
    wins,
    losses,
    ties,
    games,
    winPct: games > 0 ? (wins + ties * 0.5) / games : null,
  };
}

function americanOddsToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace("+", "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
}

function powerDeVigBinary(
  oddsA: number,
  oddsB: number
): { pA: number; pB: number; overround: number } | null {
  if (!Number.isFinite(oddsA) || !Number.isFinite(oddsB) || oddsA <= 1 || oddsB <= 1) {
    return null;
  }
  const qA = 1 / oddsA;
  const qB = 1 / oddsB;
  const overround = qA + qB;
  if (!Number.isFinite(overround) || overround < 1 || overround > 1.2) return null;
  if (overround <= 1.0005) {
    return { pA: qA / overround, pB: qB / overround, overround };
  }
  let lo = 1;
  let hi = 8;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * 0.5;
    const sum = Math.pow(qA, mid) + Math.pow(qB, mid);
    if (sum > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) * 0.5;
  const pA = Math.pow(qA, k);
  const pB = Math.pow(qB, k);
  const norm = pA + pB;
  return { pA: pA / norm, pB: pB / norm, overround };
}

function parseOdds(
  comp: NonNullable<RawEvent["competitions"]>[number] | undefined
): MultiSportOdds | null {
  const raw = comp?.odds?.[0];
  if (!raw) return null;
  const homeOdds =
    americanOddsToDecimal(raw.moneyline?.home?.close?.odds) ??
    americanOddsToDecimal(raw.homeTeamOdds?.moneyLine);
  const awayOdds =
    americanOddsToDecimal(raw.moneyline?.away?.close?.odds) ??
    americanOddsToDecimal(raw.awayTeamOdds?.moneyLine);
  let fairHome: number | null = null;
  let fairAway: number | null = null;
  let overround: number | null = null;
  if (homeOdds && awayOdds && homeOdds > 1 && awayOdds > 1) {
    const devig = powerDeVigBinary(homeOdds, awayOdds);
    if (devig) {
      overround = devig.overround;
      fairHome = devig.pA;
      fairAway = devig.pB;
    }
  }
  const overUnder =
    typeof raw.overUnder === "number" && Number.isFinite(raw.overUnder)
      ? raw.overUnder
      : null;
  if (!homeOdds && !awayOdds && overUnder === null && !raw.details) return null;
  return {
    provider: raw.provider?.name ?? null,
    details: raw.details ?? null,
    overUnder,
    homeOdds,
    awayOdds,
    fairHome,
    fairAway,
    overround,
  };
}

function findTeamStanding(
  standings: MultiSportStandings | null | undefined,
  teamName: string
): MultiSportStandingEntry | null {
  if (!standings || standings.groups.length === 0) return null;
  const target = normName(teamName);
  if (!target) return null;
  let partial: MultiSportStandingEntry | null = null;
  for (const g of standings.groups) {
    for (const row of g.entries) {
      const rNorm = normName(row.team);
      if (rNorm === target) return row;
      if (
        !partial &&
        (rNorm.includes(target) || target.includes(rNorm))
      ) {
        partial = row;
      }
    }
  }
  return partial;
}

function parseNum(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(String(raw).replace(",", ".").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseSpreadDetail(
  details: string | null | undefined,
  event: MultiSportEvent,
  standings?: MultiSportStandings | null
): { teamSide: "home" | "away"; line: number } | null {
  if (!details) return null;
  const m = details.trim().match(/^(.+?)\s+([+\-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const label = normName(m[1]);
  const line = Number(m[2]);
  if (!Number.isFinite(line)) return null;
  const hNorm = normName(event.home);
  const aNorm = normName(event.away);
  const hEntry = findTeamStanding(standings, event.home);
  const aEntry = findTeamStanding(standings, event.away);
  const hAbbr = hEntry?.abbreviation ? normName(hEntry.abbreviation) : "";
  const aAbbr = aEntry?.abbreviation ? normName(aEntry.abbreviation) : "";
  if (
    (hAbbr && label === hAbbr) ||
    hNorm.includes(label) ||
    label.includes(hNorm)
  ) {
    return { teamSide: "home", line };
  }
  if (
    (aAbbr && label === aAbbr) ||
    aNorm.includes(label) ||
    label.includes(aNorm)
  ) {
    return { teamSide: "away", line };
  }
  // If favourite implied by odds and details is e.g. "SAC -4.5"
  if (event.odds?.fairHome && event.odds?.fairAway) {
    return {
      teamSide:
        line < 0
          ? event.odds.fairHome >= event.odds.fairAway
            ? "home"
            : "away"
          : event.odds.fairHome >= event.odds.fairAway
            ? "away"
            : "home",
      line,
    };
  }
  return null;
}

function logisticProb(z: number): number {
  const safe = Math.max(-8, Math.min(8, z));
  return 1 / (1 + Math.exp(-safe));
}

function translateInjuryStatus(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "out") return "De fora";
  if (s === "questionable") return "Questionável";
  if (s === "doubtful") return "Em dúvida";
  if (s === "day-to-day" || s === "day to day") return "Dia a dia";
  if (s === "probable") return "Provável";
  if (s === "suspended") return "Suspenso";
  if (s === "injured reserve" || s === "ir") return "Lista de lesionados";
  return raw;
}

function translateMultiSportStatName(raw: string): string {
  const key = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    "field goal %": "Eficácia de lançamento %",
    "fg%": "Eficácia de lançamento %",
    "3-point %": "Triplos %",
    "three point %": "Triplos %",
    "3p%": "Triplos %",
    "free throw %": "Lances livres %",
    "ft%": "Lances livres %",
    rebounds: "Ressaltos",
    "total rebounds": "Ressaltos totais",
    "offensive rebounds": "Ressaltos ofensivos",
    "defensive rebounds": "Ressaltos defensivos",
    assists: "Assistências",
    turnovers: "Perdas de bola",
    steals: "Roubos de bola",
    blocks: "Desarmes / Tampões",
    "points in paint": "Pontos na área pintada",
    "fast break points": "Pontos em transição",
    "shots on goal": "Remates à baliza",
    shots: "Remates",
    "power play goals": "Golos em Power Play",
    "power play": "Power Play",
    "penalty minutes": "Minutos de penalização",
    "faceoffs won": "Faceoffs ganhos",
    "faceoff %": "% Faceoffs",
    hits: "Batidas / Impactos",
    "blocked shots": "Remates bloqueados",
    takeaways: "Recuperações",
    giveaways: "Perdas de posse",
    "total yards": "Jardas totais",
    "passing yards": "Jardas de passe",
    "rushing yards": "Jardas de corrida",
    "first downs": "Primeiros downs",
    "3rd down efficiency": "Eficácia 3.º down",
    "red zone": "Red Zone",
    errors: "Erros",
    "home runs": "Home Runs",
  };
  return map[key] ?? raw;
}

export function evaluateMultiSportEvent(
  event: MultiSportEvent,
  enrichment?: MultiSportEnrichment
): MultiSportAnalysis | null {
  const parsedHomeRec = event.homeGamesPlayed != null && event.homeWinPct != null ? null : parseWinLossRecord(event.homeRecord);
  const parsedAwayRec = event.awayGamesPlayed != null && event.awayWinPct != null ? null : parseWinLossRecord(event.awayRecord);
  const hGames = event.homeGamesPlayed ?? parsedHomeRec?.games ?? 0;
  const aGames = event.awayGamesPlayed ?? parsedAwayRec?.games ?? 0;
  const hPct = event.homeWinPct ?? parsedHomeRec?.winPct ?? null;
  const aPct = event.awayWinPct ?? parsedAwayRec?.winPct ?? null;
  const hasRecords = hPct !== null && aPct !== null && hGames >= 8 && aGames >= 8;
  const homeOddsRaw = event.odds?.homeOdds ?? null;
  const awayOddsRaw = event.odds?.awayOdds ?? null;
  const derivedImplied =
    homeOddsRaw !== null &&
    awayOddsRaw !== null &&
    Number.isFinite(homeOddsRaw) &&
    Number.isFinite(awayOddsRaw) &&
    homeOddsRaw > 1 &&
    awayOddsRaw > 1
      ? (() => {
          const devig = powerDeVigBinary(homeOddsRaw, awayOddsRaw);
          if (devig) return { home: devig.pA, away: devig.pB };
          const ih = 1 / homeOddsRaw;
          const ia = 1 / awayOddsRaw;
          const sum = ih + ia;
          return { home: ih / sum, away: ia / sum };
        })()
      : null;
  const fairHomeVal = event.odds?.fairHome ?? derivedImplied?.home ?? null;
  const fairAwayVal = event.odds?.fairAway ?? derivedImplied?.away ?? null;
  const hasOdds =
    fairHomeVal !== null &&
    fairAwayVal !== null &&
    homeOddsRaw !== null &&
    awayOddsRaw !== null &&
    Number.isFinite(fairHomeVal) &&
    Number.isFinite(fairAwayVal) &&
    fairHomeVal > 0 &&
    fairAwayVal > 0 &&
    homeOddsRaw > 1 &&
    awayOddsRaw > 1;

  const hSt = findTeamStanding(enrichment?.standings, event.home);
  const aSt = findTeamStanding(enrichment?.standings, event.away);
  const summary = enrichment?.summary ?? null;

  if (!hasRecords && !hasOdds && !event.linescores && !hSt && !aSt) return null;

  // Expected scoring and differential from standings when available
  const hFor = parseNum(hSt?.avgFor);
  const hAgainst = parseNum(hSt?.avgAgainst);
  const aFor = parseNum(aSt?.avgFor);
  const aAgainst = parseNum(aSt?.avgAgainst);
  const hasScoringAverages =
    hFor !== null &&
    hAgainst !== null &&
    aFor !== null &&
    aAgainst !== null &&
    hFor > 0 &&
    aFor > 0;

  const homeCourtBonusPts =
    event.sport === "basketball"
      ? 2.4
      : event.sport === "american-football"
        ? 2.1
        : event.sport === "hockey"
          ? 0.22
          : event.sport === "baseball"
            ? 0.28
            : event.sport === "handball"
              ? 1.4
              : event.sport === "futsal"
                ? 0.4
                : 0;

  let projectedTotal: number | null = null;
  let expectedMarginHome: number | null = null;
  let pythagoreanProbHome: number | null = null;
  if (hasScoringAverages) {
    const expHome = (hFor! + aAgainst!) / 2 + homeCourtBonusPts * 0.5;
    const expAway = (aFor! + hAgainst!) / 2 - homeCourtBonusPts * 0.5;
    projectedTotal = Number((expHome + expAway).toFixed(1));
    expectedMarginHome = Number((expHome - expAway).toFixed(2));
    const pythH = computePythagoreanWinPct(hFor, hAgainst, event.sport);
    const pythA = computePythagoreanWinPct(aFor, aAgainst, event.sport);
    if (pythH !== null && pythA !== null) {
      const homeBoost = event.sport === "tennis" || event.sport === "mma" ? 0 : 0.03;
      const pA = Math.min(0.92, Math.max(0.08, pythH + homeBoost));
      const pB = Math.min(0.92, Math.max(0.08, pythA));
      const d = pA + pB - 2 * pA * pB;
      pythagoreanProbHome = Number((d > 0 ? (pA - pA * pB) / d : 0.5).toFixed(4));
    }
  }

  // Parse Line Movement Steam (ML, Spread, Totals) from ESPN Summary when available
  const rawLm = summary?.lineMovement as Record<string, unknown> | null | undefined;
  const lmTotalOpen = parseNum(
    (rawLm?.totalOpen as string | undefined) ??
      (rawLm?.overUnderOpen !== undefined ? String(rawLm.overUnderOpen) : undefined)
  );
  const lmTotalClose = parseNum(
    (rawLm?.totalClose as string | undefined) ??
      (rawLm?.overUnderClose !== undefined ? String(rawLm.overUnderClose) : undefined)
  );
  const totalLineDelta =
    lmTotalOpen !== null && lmTotalClose !== null
      ? Number((lmTotalClose - lmTotalOpen).toFixed(1))
      : 0;
  const lmSpreadOpen = summary?.lineMovement?.spreadOpen ? Number(summary.lineMovement.spreadOpen) : null;
  const lmSpreadClose = summary?.lineMovement?.spreadClose ? Number(summary.lineMovement.spreadClose) : null;
  const spreadLineDelta =
    lmSpreadOpen !== null && lmSpreadClose !== null && Number.isFinite(lmSpreadOpen) && Number.isFinite(lmSpreadClose)
      ? Number((lmSpreadClose - lmSpreadOpen).toFixed(1))
      : null;
  const mlSteamHomePp = (() => {
    const hOpenDec = americanOddsToDecimal(summary?.lineMovement?.mlHomeOpen);
    const aOpenDec = americanOddsToDecimal(summary?.lineMovement?.mlAwayOpen);
    const hCloseDec = americanOddsToDecimal(summary?.lineMovement?.mlHomeClose);
    const aCloseDec = americanOddsToDecimal(summary?.lineMovement?.mlAwayClose);
    if (!hOpenDec || !aOpenDec || !hCloseDec || !aCloseDec || hOpenDec <= 1 || aOpenDec <= 1 || hCloseDec <= 1 || aCloseDec <= 1) {
      return null;
    }
    const openH = (1 / hOpenDec) / (1 / hOpenDec + 1 / aOpenDec);
    const closeH = (1 / hCloseDec) / (1 / hCloseDec + 1 / aCloseDec);
    return Number(((closeH - openH) * 100).toFixed(1));
  })();
  const telemetry = analyzeMultiSportTelemetry(summary);

  // Log5 + Pythagorean + Differential win probability with conservative home factor
  let modelProbHome: number | null = null;
  let modelProbAway: number | null = null;
  if (hasRecords) {
    const homeBonus =
      event.sport === "tennis" || event.sport === "mma" ? 0 : 0.035;
    const pA = Math.min(0.9, Math.max(0.1, hPct! + homeBonus));
    const pB = Math.min(0.9, Math.max(0.1, aPct!));
    const denom = pA + pB - 2 * pA * pB;
    const log5 = denom > 0 ? (pA - pA * pB) / denom : 0.5;
    const sampleWeight =
      Math.min(hGames, aGames) / (Math.min(hGames, aGames) + 14);
    let blendedHome = 0.5 + (log5 - 0.5) * sampleWeight;

    if (pythagoreanProbHome !== null && expectedMarginHome !== null) {
      const winScale =
        event.sport === "basketball"
          ? 7.2
          : event.sport === "american-football"
            ? 8.0
            : event.sport === "hockey"
              ? 1.25
              : event.sport === "baseball"
                ? 1.65
                : 3.5;
      const diffProbHome = logisticProb(expectedMarginHome / winScale);
      blendedHome = 0.42 * blendedHome + 0.33 * pythagoreanProbHome + 0.25 * diffProbHome;
    } else if (expectedMarginHome !== null) {
      const winScale =
        event.sport === "basketball"
          ? 7.2
          : event.sport === "american-football"
            ? 8.0
            : event.sport === "hockey"
              ? 1.25
              : event.sport === "baseball"
                ? 1.65
                : 3.5;
      const diffProbHome = logisticProb(expectedMarginHome / winScale);
      blendedHome = 0.62 * blendedHome + 0.38 * diffProbHome;
    }

    if (summary?.predictor) {
      const predH = summary.predictor.homePct / 100;
      if (Number.isFinite(predH) && predH > 0 && predH < 1) {
        blendedHome = 0.8 * blendedHome + 0.2 * predH;
      }
    }

    if (telemetry.comparisonsCount >= 2 && Math.abs(telemetry.netHomeEdge) >= 0.015) {
      blendedHome = Math.max(0.08, Math.min(0.92, blendedHome + telemetry.netHomeEdge * 0.35));
    }

    const calAdj = enrichment?.calibrationAdjustment;
    if (calAdj?.calibrationApplied && calAdj.shrinkageTowardCenter > 0) {
      blendedHome =
        0.5 + (blendedHome - 0.5) * (1 - calAdj.shrinkageTowardCenter);
    }

    modelProbHome = Number(Math.max(0.06, Math.min(0.94, blendedHome)).toFixed(4));
    modelProbAway = Number((1 - modelProbHome).toFixed(4));
  }

  let edgeHome: number | null = null;
  let edgeAway: number | null = null;
  let bestPlay: string | null = null;
  let bestEdge: number | null = null;
  let expectedValue: number | null = null;
  let kellyFraction = 0;

  if (
    event.phase === "pre" &&
    modelProbHome !== null &&
    modelProbAway !== null &&
    hasOdds &&
    fairHomeVal !== null &&
    fairAwayVal !== null
  ) {
    edgeHome = modelProbHome - fairHomeVal;
    edgeAway = modelProbAway - fairAwayVal;
  }

  const exploratoryEdge: MultiSportExploratoryEdge | null = (() => {
    if (
      modelProbHome === null ||
      modelProbAway === null ||
      !hasOdds ||
      fairHomeVal === null ||
      fairAwayVal === null ||
      homeOddsRaw === null ||
      awayOddsRaw === null
    ) {
      return null;
    }
    const eH = modelProbHome - fairHomeVal;
    const eA = modelProbAway - fairAwayVal;
    const useHome = eH >= eA;
    const side: "home" | "away" = useHome ? "home" : "away";
    const selection = useHome ? event.home : event.away;
    const odds = useHome ? homeOddsRaw : awayOddsRaw;
    const modelProb = useHome ? modelProbHome : modelProbAway;
    const fairProb = useHome ? fairHomeVal : fairAwayVal;
    const edge = Number((modelProb - fairProb).toFixed(4));
    const ev = Number((modelProb * odds - 1).toFixed(4));
    const fullK = odds > 1 ? Math.max(0, (modelProb * odds - 1) / (odds - 1)) : 0;
    const qK = Number(Math.min(0.04, fullK * 0.25).toFixed(4));
    return {
      side,
      market: `Vencedor · ${selection}`,
      selection,
      odds,
      modelProb,
      fairProb,
      edge,
      expectedValue: ev,
      quarterKelly: qK,
    };
  })();

  const favorite =
    modelProbHome !== null && modelProbAway !== null
      ? modelProbHome >= modelProbAway
        ? event.home
        : event.away
      : fairHomeVal !== null && fairAwayVal !== null
        ? fairHomeVal >= fairAwayVal
          ? event.home
          : event.away
        : null;

  let paceNote = "Ritmo padrão sem parciais concluídos.";
  if (event.linescores && event.linescores.home.length > 0) {
    const sumScores = (arr: string[]) =>
      arr.reduce((s, x) => s + (Number.isFinite(Number(x)) ? Number(x) : 0), 0);
    const totalNow =
      sumScores(event.linescores.home) + sumScores(event.linescores.away);
    paceNote =
      event.odds?.overUnder !== null && event.odds?.overUnder !== undefined
        ? `${event.linescores.home.length} período(s) · acumulado ${totalNow} vs linha Mais/Menos ${event.odds.overUnder}.`
        : `${event.linescores.home.length} período(s) registados · total parcial ${totalNow}.`;
  } else if (projectedTotal !== null && event.odds?.overUnder !== null && event.odds?.overUnder !== undefined) {
    paceNote = `Projeção estatística ~${projectedTotal} vs linha total ${event.odds.overUnder}${event.odds.details ? ` · ${event.odds.details}` : ""}.`;
  } else if (event.odds?.overUnder !== null && event.odds?.overUnder !== undefined) {
    paceNote = `Linha total publicada: ${event.odds.overUnder}${event.odds.details ? ` · ${event.odds.details}` : ""}.`;
  }

  const calAdjNote =
    enrichment?.calibrationAdjustment?.calibrationApplied &&
    enrichment.calibrationAdjustment.note
      ? ` ${enrichment.calibrationAdjustment.note}.`
      : "";

  const basis = hasRecords
    ? hasScoringAverages
      ? `Modelo exploratório Log5 + Pitagórico + diferencial (${hGames}j vs ${aGames}j)${hasOdds ? "; comparado com mercado sem margem" : ""}. Ainda em calibração fora da amostra.${calAdjNote}`
      : `Baseline exploratório Log5 com registos W-L oficiais (${hGames}j vs ${aGames}j)${hasOdds ? "; comparável com odds sem margem" : ""}. Ainda sem calibração histórica fora da amostra.${calAdjNote}`
    : hasOdds
      ? "Odds de mercado sem margem disponíveis; sem registo W-L mínimo suficiente para modelo independente."
      : "Estatísticas descritivas de parciais/marcador; sem probabilidade validada.";

  let markovSets: MultiSportAnalysis["markovSets"] = null;
  const isTennisBo5 =
    event.sport === "tennis" &&
    /australian open|roland garros|french open|wimbledon|us open/i.test(
      `${event.competition ?? ""} ${event.detail ?? ""}`
    );
  if (event.sport === "tennis") {
    const baseProb = modelProbHome ?? fairHomeVal ?? null;
    if (baseProb !== null) {
      const delta = (baseProb - 0.5) * 0.18;
      const bestOf = isTennisBo5 ? 5 : 3;
      const mk = tennisMarkovMatchWin(0.62 + delta, 0.62 - delta, bestOf);
      markovSets = {
        setHome: mk.setHome,
        setAway: mk.setAway,
        expectedSets: mk.expectedSets,
      };
      if (!event.linescores) {
        paceNote = `Modelo Markov BO${bestOf}: ${mk.expectedSets.toFixed(2)} sets esperados (${(mk.setHome * 100).toFixed(1)}% p/ set ${event.home}).`;
      }
    }
  }

  const liveStudy = buildMultiSportLiveStudy(
    event,
    modelProbHome,
    markovSets,
    projectedTotal,
    summary,
    expectedMarginHome,
    enrichment?.standings ?? null,
    isTennisBo5 ? 5 : 3
  );

  // Build 6 Core Family Anchors (preserved in agentCouncil)
  const spreadParsed = parseSpreadDetail(
    event.odds?.details,
    event,
    enrichment?.standings
  );
  const spreadMarginEdgeHome = (() => {
    if (!spreadParsed || expectedMarginHome === null) return null;
    const homeLine =
      spreadParsed.teamSide === "home" ? spreadParsed.line : -spreadParsed.line;
    return Number((expectedMarginHome + homeLine).toFixed(2));
  })();

  const spreadSigma =
    event.sport === "basketball"
      ? 11.5
      : event.sport === "american-football"
        ? 13.5
        : event.sport === "hockey"
          ? 1.95
          : event.sport === "baseball"
            ? 2.2
            : 5.5;
  const spreadCoverHomeProb =
    spreadMarginEdgeHome !== null
      ? Number(logisticProb(spreadMarginEdgeHome / (spreadSigma * 0.55)).toFixed(4))
      : null;

  const ouLine = event.odds?.overUnder ?? null;
  const totalSigma =
    event.sport === "basketball"
      ? 14.5
      : event.sport === "american-football"
        ? 10.5
        : event.sport === "hockey" || event.sport === "futsal"
          ? 1.55
          : event.sport === "baseball"
            ? 2.6
            : 6.5;
  const overProbModel =
    projectedTotal !== null && ouLine !== null
      ? Number(logisticProb((projectedTotal - ouLine) / (totalSigma * 0.58)).toFixed(4))
      : null;

  const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;

  const agentCouncil: MultiSportAgentVote[] = [
    modelProbHome !== null
      ? {
          id: "ms-strength",
          agent: "Rating Estrutural (Log5 & Diferencial)",
          family: "Força estrutural",
          status: "executed",
          vote:
            modelProbHome >= 0.54
              ? "home"
              : modelProbHome <= 0.46
                ? "away"
                : "neutro",
          confidence: Math.max(modelProbHome, 1 - modelProbHome),
          reason:
            expectedMarginHome !== null
              ? `Log5 + Pitagórico + diferencial aponta ${modelProbHome >= 0.5 ? event.home : event.away} (${pctFmt(Math.max(modelProbHome, 1 - modelProbHome))}, margem esp. ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)}).`
              : `Log5 (${hGames}j vs ${aGames}j) aponta ${pctFmt(modelProbHome)} Casa / ${pctFmt(1 - modelProbHome)} Fora.`,
        }
      : {
          id: "ms-strength",
          agent: "Rating Estrutural (Log5 & Diferencial)",
          family: "Força estrutural",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer ≥8 jogos W-L para ambas as equipas/atletas.",
        },
    hSt || aSt || event.homeRank || event.awayRank
      ? (() => {
          const rGap =
            (hSt?.rank ?? event.homeRank) && (aSt?.rank ?? event.awayRank)
              ? (aSt?.rank ?? event.awayRank)! - (hSt?.rank ?? event.homeRank)!
              : 0;
          const dH = parseNum(hSt?.differential);
          const dA = parseNum(aSt?.differential);
          const diffGap = dH !== null && dA !== null ? dH - dA : 0;
          const vote: MultiSportAgentVote["vote"] =
            rGap >= 3 || diffGap >= 2.5
              ? "home"
              : rGap <= -3 || diffGap <= -2.5
                ? "away"
                : "neutro";
          return {
            id: "ms-standings-form",
            agent: "Classificação, Série & Diferencial",
            family: "Forma e contexto",
            status: "executed" as const,
            vote,
            confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.55 + Math.abs(rGap) * 0.018),
            reason: `Casa #${hSt?.rank ?? event.homeRank ?? "?"}${hSt?.streak ? ` (${hSt.streak})` : ""}${hSt?.differential ? ` dif ${hSt.differential}` : ""} vs Fora #${aSt?.rank ?? event.awayRank ?? "?"}${aSt?.streak ? ` (${aSt.streak})` : ""}${aSt?.differential ? ` dif ${aSt.differential}` : ""}.`,
          };
        })()
      : {
          id: "ms-standings-form",
          agent: "Classificação, Série & Diferencial",
          family: "Forma e contexto",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Tabela oficial / ranking ainda não carregado para esta liga.",
        },
    hasOdds && fairHomeVal !== null && fairAwayVal !== null
      ? {
          id: "ms-market-spread",
          agent: "Mercado Justo & Handicap",
          family: "Mercados e preços",
          status: "executed",
          vote:
            fairHomeVal >= 0.54
              ? "home"
              : fairAwayVal >= 0.54
                ? "away"
                : "neutro",
          confidence: Math.max(fairHomeVal, fairAwayVal),
          reason:
            spreadParsed && spreadCoverHomeProb !== null
              ? `Justa ${pctFmt(fairHomeVal)}/${pctFmt(fairAwayVal)} · Handicap (${event.odds?.details}) cobertura Casa ${pctFmt(spreadCoverHomeProb)}.`
              : `Mercado sem margem: Casa ${pctFmt(fairHomeVal)} vs Fora ${pctFmt(fairAwayVal)}${event.odds?.details ? ` (${event.odds.details})` : ""}.`,
        }
      : {
          id: "ms-market-spread",
          agent: "Mercado Justo & Handicap",
          family: "Mercados e preços",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Sem odds de vencedor completas publicadas.",
        },
    overProbModel !== null || markovSets
      ? {
          id: "ms-totals-pace",
          agent: "Ritmo & Projeção Total",
          family: "Modelo de totais",
          status: "executed",
          vote: "neutro",
          confidence:
            overProbModel !== null
              ? Math.max(overProbModel, 1 - overProbModel)
              : 0.6,
          reason:
            overProbModel !== null
              ? `Total esperado ~${projectedTotal} vs linha ${ouLine}: ${overProbModel >= 0.5 ? `Mais (${pctFmt(overProbModel)})` : `Menos (${pctFmt(1 - overProbModel)})`}.`
              : `Markov Ténis: ~${markovSets!.expectedSets.toFixed(2)} sets esperados.`,
        }
      : {
          id: "ms-totals-pace",
          agent: "Ritmo & Projeção Total",
          family: "Modelo de totais",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer linha Mais/Menos e médias de pontos/golos da liga.",
        },
    summary && (summary.predictor || summary.injuries.length > 0 || summary.lineMovement)
      ? (() => {
          const predH = summary.predictor ? summary.predictor.homePct / 100 : null;
          const hGroup = summary.injuries.find((g) => normName(g.team) === normName(event.home));
          const aGroup = summary.injuries.find((g) => normName(g.team) === normName(event.away));
          const hInj = hGroup?.items.length ?? 0;
          const aInj = aGroup?.items.length ?? 0;
          const injuryWeight = (status: string) => {
            const s = status.toLowerCase();
            if (s.includes("fora") || s.includes("out") || s.includes("susp") || s.includes("lesionad")) return 1.5;
            if (s.includes("dúvida") || s.includes("doubt")) return 1.0;
            return 0.5;
          };
          const hInjW = (hGroup?.items ?? []).reduce((acc, it) => acc + injuryWeight(it.status), 0);
          const aInjW = (aGroup?.items ?? []).reduce((acc, it) => acc + injuryWeight(it.status), 0);
          const lmTotalMove = totalLineDelta;
          const lmSpreadDelta = spreadLineDelta;
          const vote: MultiSportAgentVote["vote"] =
            predH !== null && predH >= 0.56
              ? "home"
              : predH !== null && predH <= 0.44
                ? "away"
                : aInjW - hInjW >= 2.5
                  ? "home"
                  : hInjW - aInjW >= 2.5
                    ? "away"
                    : "neutro";
          return {
            id: "ms-line-injuries",
            agent: "Predictor ESPN, Linha & Baixas",
            family: "Contexto avançado",
            status: "executed" as const,
            vote,
            confidence: predH !== null ? Math.max(predH, 1 - predH) : aInjW !== hInjW ? 0.62 : 0.56,
            reason: [
              summary.predictor
                ? `Predictor ${summary.predictor.homePct.toFixed(0)}%–${summary.predictor.awayPct.toFixed(0)}%`
                : "",
              summary.injuries.length > 0 ? `Baixas ${hInj}–${aInj}` : "",
              Math.abs(lmTotalMove) >= 0.5
                ? `Linha O/U ${lmTotalMove > 0 ? "+" : ""}${lmTotalMove}`
                : "",
              lmSpreadDelta !== null && Math.abs(lmSpreadDelta) >= 0.5
                ? `Spread ${summary.lineMovement?.spreadOpen}→${summary.lineMovement?.spreadClose}`
                : "",
              summary.seasonSeriesSummary ? `Série: ${summary.seasonSeriesSummary}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        })()
      : {
          id: "ms-line-injuries",
          agent: "Predictor ESPN, Linha & Baixas",
          family: "Contexto avançado",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Abrir Raio-X ESPN para consultar baixas clínicas e movimento de linhas.",
        },
    event.phase === "in" && liveStudy
      ? {
          id: "ms-live-clutch",
          agent: "Leitura Tática & Parciais",
          family: "Ritmo live & risco",
          status: "executed",
          vote:
            liveStudy.bestPick?.selection === event.home ||
            liveStudy.bestPick?.selection === `Vitória ${event.home}`
              ? "home"
              : liveStudy.bestPick?.selection === event.away ||
                  liveStudy.bestPick?.selection === `Vitória ${event.away}`
                ? "away"
                : "neutro",
          confidence: liveStudy.bestPick?.leaningProb ?? 0.55,
          reason: liveStudy.stateSummary,
        }
      : {
          id: "ms-live-clutch",
          agent: "Leitura Tática & Parciais",
          family: "Ritmo live & risco",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Ativa automaticamente quando o encontro entrar em direto.",
        },
  ];

  // Evaluate initial quality gate + 24 specialized autonomous agents -> 30 total agents
  const preliminaryConsensus = decorrelateMultiSportVotes(
    agentCouncil,
    enrichment?.familyWeights,
    enrichment?.agentWeights
  );
  const validationReport = enrichment?.validationReport;
  const walkForwardEvidence =
    validationReport &&
    validationReport.eligible &&
    typeof validationReport.model.brier === "number" &&
    typeof validationReport.market.brier === "number" &&
    typeof validationReport.model.logLoss === "number" &&
    typeof validationReport.market.logLoss === "number"
      ? {
          sampleSize: validationReport.model.observations,
          brier: validationReport.model.brier,
          marketBrier: validationReport.market.brier,
          logLoss: validationReport.model.logLoss,
          marketLogLoss: validationReport.market.logLoss,
        }
      : null;

  const qualityGate = applySportQualityGate({
    sport: event.sport,
    edge: exploratoryEdge ? Math.max(0, exploratoryEdge.edge) : 0,
    probability:
      exploratoryEdge?.modelProb ??
      (modelProbHome !== null ? Math.max(modelProbHome, 1 - modelProbHome) : 0.5),
    historicalMatches: Math.min(hGames, aGames),
    consensusPct: preliminaryConsensus.rawHomePct !== null
      ? preliminaryConsensus.weightedConsensusPct / 100
      : null,
    walkForwardEvidence,
  });

  const specializedCouncil = evaluateSpecializedMultiSportAgents({
    event,
    summary,
    hSt,
    aSt,
    hGames,
    aGames,
    hPct,
    aPct,
    hasRecords,
    hasOdds,
    fairHomeVal,
    fairAwayVal,
    modelProbHome,
    pythHomeProb: pythagoreanProbHome,
    expectedMarginHome,
    projectedTotal,
    ouLine,
    overProbModel,
    spreadCoverHomeProb,
    spreadMarginEdgeHome,
    mlSteamHomePp,
    totalLineDelta,
    spreadLineDelta,
    telemetry,
    markovSets,
    liveStudy,
    qualityGate,
  });

  const fullCouncil = [...agentCouncil, ...specializedCouncil];
  const decorrelatedConsensus = decorrelateMultiSportVotes(
    fullCouncil,
    enrichment?.familyWeights,
    enrichment?.agentWeights
  );
  const consensusHomePct = decorrelatedConsensus.rawHomePct;

  // Final Quality Gate using full 30-agent decorrelated consensus
  const finalGate = applySportQualityGate({
    sport: event.sport,
    edge: exploratoryEdge ? Math.max(0, exploratoryEdge.edge) : 0,
    probability:
      exploratoryEdge?.modelProb ??
      (modelProbHome !== null ? Math.max(modelProbHome, 1 - modelProbHome) : 0.5),
    historicalMatches: Math.min(hGames, aGames),
    consensusPct:
      decorrelatedConsensus.weightedConsensusPct > 0
        ? decorrelatedConsensus.weightedConsensusPct / 100
        : null,
    walkForwardEvidence,
  });

  // 5-Pillar Reliability Breakdown matching Football architecture
  const dataCoverage = Math.min(25, (hasRecords ? 12 : 4) + (hasOdds ? 8 : 0) + (event.linescores ? 5 : 0));
  const sampleStrength = hasRecords ? Math.min(25, Math.round(Math.min(hGames, aGames) * 1.1 + 5)) : 4;
  const marketAlignment = Math.min(20, (hasOdds ? 12 : 0) + (spreadParsed ? 4 : 0) + (ouLine !== null ? 4 : 0));
  const contextDepth = Math.min(
    15,
    (hasScoringAverages ? 6 : 0) +
      (summary?.status === "available" ? 5 : 0) +
      (event.leaders?.length ? 2 : 0) +
      (summary?.injuries.length ? 2 : 0)
  );
  const consensusStrength =
    decorrelatedConsensus.executedAgents >= 8
      ? Math.min(15, Math.round((decorrelatedConsensus.weightedConsensusPct / 100) * 14 + (decorrelatedConsensus.meetsThreshold70 ? 2 : 0)))
      : 4;
  const reliabilityScore = Math.min(
    100,
    dataCoverage + sampleStrength + marketAlignment + contextDepth + consensusStrength
  );
  const reliabilityGrade: MultiSportReliabilityBreakdown["grade"] =
    reliabilityScore >= 82 ? "A+" : reliabilityScore >= 68 ? "A" : reliabilityScore >= 52 ? "B" : "C";
  const reliabilityBreakdown: MultiSportReliabilityBreakdown = {
    dataCoverage,
    sampleStrength,
    marketAlignment,
    contextDepth,
    consensusStrength,
    total: reliabilityScore,
    grade: reliabilityGrade,
  };

  // Strict anti-leakage validation check
  const valReport = enrichment?.validationReport;
  const isValidatedEligible =
    Boolean(valReport?.eligible) &&
    exploratoryEdge !== null &&
    isMultiSportRecommendationEligible(
      valReport,
      exploratoryEdge.modelProb,
      exploratoryEdge.fairProb,
      exploratoryEdge.odds
    ) &&
    finalGate.pass &&
    !decorrelatedConsensus.fractured;

  if (isValidatedEligible && exploratoryEdge) {
    bestPlay = exploratoryEdge.selection;
    bestEdge = exploratoryEdge.edge;
    expectedValue = exploratoryEdge.expectedValue;
    kellyFraction = exploratoryEdge.quarterKelly;
  }

  const precisionShield = evaluateMultiSportPrecisionShield({
    votes: fullCouncil,
    consensus: decorrelatedConsensus,
    qualityGatePass: finalGate.pass,
  });

  const supervisor: MultiSportSupervisorDecision = (() => {
    if (isValidatedEligible && exploratoryEdge) {
      return {
        decision: "Prosseguir (Validado)",
        actionableForBetting: true,
        cautions: finalGate.cautions,
        reason: `Modelo validado out-of-sample supera o mercado: ${exploratoryEdge.selection} com edge +${pctFmt(exploratoryEdge.edge)} e consenso decorrelacionado ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}% (${precisionShield.tier}).`,
      };
    }
    if (!hasRecords && !hasOdds) {
      return {
        decision: "Abster",
        actionableForBetting: false,
        cautions: ["Dados insuficientes para modelação estatística."],
        reason: "Sem registos mínimos nem cotações de mercado publicadas.",
      };
    }
    if (decorrelatedConsensus.fractured || reliabilityScore < 48) {
      return {
        decision: "Observar",
        actionableForBetting: false,
        cautions: [
          ...(decorrelatedConsensus.fractured ? ["Conselho fraturado entre famílias independentes."] : []),
          ...finalGate.cautions,
        ],
        reason: "Divergência elevada entre agentes ou cobertura insuficiente; manter em observação.",
      };
    }
    return {
      decision: "Exploratório",
      actionableForBetting: false,
      cautions: [
        "Modalidade em calibração histórica out-of-sample antes de ativar recomendações automáticas.",
        ...(precisionShield.trapVetoes > 0 ? [`${precisionShield.summary}`] : []),
        ...finalGate.cautions,
      ],
      reason:
        exploratoryEdge && exploratoryEdge.edge >= 0.03
          ? `Leitura exploratória favorável a ${exploratoryEdge.selection} (+${pctFmt(exploratoryEdge.edge)} vs justa; consenso ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}%, ${precisionShield.tier}), retida para calibração.`
          : `Consenso decorrelacionado de ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}% (${decorrelatedConsensus.executedAgents}/${decorrelatedConsensus.totalAgents} agentes ativos · ${precisionShield.tier}) em validação.`,
    };
  })();

  const impliedTeamTotals =
    projectedTotal !== null && expectedMarginHome !== null
      ? {
          home: Number(((projectedTotal + expectedMarginHome) / 2).toFixed(1)),
          away: Number(((projectedTotal - expectedMarginHome) / 2).toFixed(1)),
        }
      : null;

  // Build pre-match multi-market exploratory study
  let preMatchStudy: MultiSportMatchStudy | null = null;
  if (event.phase === "pre") {
    const ops: MultiSportMarketOpportunity[] = [];
    const hInjOut =
      summary?.injuries
        .find((g) => normName(g.team) === normName(event.home))
        ?.items.filter((i) => /fora|out|susp/i.test(i.status)).length ?? 0;
    const aInjOut =
      summary?.injuries
        .find((g) => normName(g.team) === normName(event.away))
        ?.items.filter((i) => /fora|out|susp/i.test(i.status)).length ?? 0;

    if (modelProbHome !== null && modelProbAway !== null) {
      const homeFav = modelProbHome >= modelProbAway;
      const p = homeFav ? modelProbHome : modelProbAway;
      const sideTeam = homeFav ? event.home : event.away;
      const bookOdds = homeFav ? event.odds?.homeOdds : event.odds?.awayOdds;
      const injEdgePts = homeFav ? (aInjOut - hInjOut) * 3 : (hInjOut - aInjOut) * 3;
      const mlSteamBoost =
        mlSteamHomePp !== null &&
        ((homeFav && mlSteamHomePp >= 2) || (!homeFav && mlSteamHomePp <= -2))
          ? 4
          : 0;
      ops.push({
        id: "ms-ml",
        market: homeFav ? `Vencedor Casa (${event.home})` : `Vencedor Fora (${event.away})`,
        selection: `Vitória ${sideTeam}`,
        category: "Vencedor",
        probability: p,
        fairOdds: Number((1 / p).toFixed(2)),
        referenceLine: bookOdds ? `Book @${bookOdds.toFixed(2)}` : null,
        studyScore: Math.max(
          40,
          Math.min(
            95,
            Math.round(
              52 +
                (p - 0.5) * 80 +
                (decorrelatedConsensus.meetsThreshold70 ? 7 : consensusHomePct !== null ? 4 : 0) +
                injEdgePts +
                mlSteamBoost
            )
          )
        ),
        confidenceLabel: p >= 0.64 ? "Forte" : p >= 0.56 ? "Consistente" : "Moderado",
        thesis:
          expectedMarginHome !== null
            ? `Log5 + Pitagórico estima ${pctFmt(p)} com margem esperada ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)} pts/golos${injEdgePts > 0 ? " e vantagem clínica nas baixas" : ""}${mlSteamBoost > 0 ? " + fluxo steam favorável" : ""}.`
            : `Registo oficial (${event.homeRecord ?? "—"} vs ${event.awayRecord ?? "—"}) sustenta ${pctFmt(p)} no modelo exploratório.`,
        basisLabel: pythagoreanProbHome !== null ? "Log5 + Pitagórico + Diferencial" : hasScoringAverages ? "Log5 + Diferencial" : "Log5 W-L",
      });
    }
    if (spreadParsed && spreadCoverHomeProb !== null && event.odds?.details) {
      const coverHome = spreadCoverHomeProb >= 0.5;
      const p = coverHome ? spreadCoverHomeProb : Number((1 - spreadCoverHomeProb).toFixed(4));
      const marginAbs = Math.abs(spreadMarginEdgeHome ?? 0);
      ops.push({
        id: "ms-spread",
        market: `Handicap ${coverHome ? event.home : event.away}`,
        selection: coverHome
          ? `${event.home} cobre ${spreadParsed.teamSide === "home" ? spreadParsed.line : `+${Math.abs(spreadParsed.line)}`}`
          : `${event.away} cobre ${spreadParsed.teamSide === "away" ? spreadParsed.line : `+${Math.abs(spreadParsed.line)}`}`,
        category: "Handicap",
        probability: p,
        fairOdds: Number((1 / Math.max(0.05, p)).toFixed(2)),
        referenceLine: event.odds.details,
        studyScore: Math.min(91, Math.round(50 + marginAbs * (event.sport === "basketball" ? 4.5 : 14))),
        confidenceLabel: p >= 0.6 ? "Forte" : p >= 0.55 ? "Consistente" : "Moderado",
        thesis: `Margem esperada (${expectedMarginHome !== null ? `${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)}` : "—"}) comparada com handicap publicado (${event.odds.details}).`,
        basisLabel: "Diferencial vs Spread",
      });
    }
    if (overProbModel !== null && projectedTotal !== null && ouLine !== null) {
      const isOver = overProbModel >= 0.5;
      const p = isOver ? overProbModel : Number((1 - overProbModel).toFixed(4));
      const steamAlign =
        (isOver && totalLineDelta >= 1) || (!isOver && totalLineDelta <= -1) ? 4 : 0;
      ops.push({
        id: "ms-ou",
        market: isOver ? `Mais de ${ouLine}` : `Menos de ${ouLine}`,
        selection: isOver ? `Mais de ${ouLine} pontos/golos` : `Menos de ${ouLine} pontos/golos`,
        category: "Totais",
        probability: p,
        fairOdds: Number((1 / Math.max(0.05, p)).toFixed(2)),
        referenceLine: `Linha O/U ${ouLine}`,
        studyScore: Math.min(92, Math.round(50 + (p - 0.5) * 85 + steamAlign)),
        confidenceLabel: p >= 0.6 ? "Forte" : p >= 0.55 ? "Consistente" : "Moderado",
        thesis: `Médias de ataque/defesa projetam ~${projectedTotal} pontos/golos totais frente à linha ${ouLine}${steamAlign > 0 ? " com movimento de mercado alinhado" : ""}.`,
        basisLabel: steamAlign > 0 ? "Projeção + Steam O/U" : "Projeção Ofensiva/Defensiva",
      });
    }
    if (impliedTeamTotals && ouLine !== null && Math.abs((expectedMarginHome ?? 0)) >= (event.sport === "basketball" ? 4 : 0.8)) {
      const focusHome = (expectedMarginHome ?? 0) >= 0;
      const teamName = focusHome ? event.home : event.away;
      const teamExp = focusHome ? impliedTeamTotals.home : impliedTeamTotals.away;
      const halfLine = Number((ouLine * 0.5).toFixed(1));
      const diffHalf = teamExp - halfLine;
      const pTeamOver = Number(logisticProb(diffHalf / (totalSigma * 0.38)).toFixed(4));
      const p = pTeamOver >= 0.5 ? pTeamOver : Number((1 - pTeamOver).toFixed(4));
      if (p >= 0.55) {
        ops.push({
          id: "ms-team-total",
          market: `Total Individual (${teamName})`,
          selection: `${teamName} ${pTeamOver >= 0.5 ? "Mais" : "Menos"} de ${halfLine}`,
          category: "Totais",
          probability: p,
          fairOdds: Number((1 / p).toFixed(2)),
          referenceLine: `Projeção ${teamExp}`,
          studyScore: Math.min(86, Math.round(48 + (p - 0.5) * 80)),
          confidenceLabel: p >= 0.61 ? "Forte" : "Consistente",
          thesis: `Decomposição ofensiva aponta ${teamName} com ~${teamExp} pontos/golos esperados vs referência ${halfLine}.`,
          basisLabel: "Cisão Ofensiva",
        });
      }
    }
    if (event.sport === "tennis" && markovSets) {
      const overSetsProb = Number(
        Math.max(
          0.22,
          Math.min(
            0.76,
            1 - markovSets.setHome * markovSets.setHome - markovSets.setAway * markovSets.setAway + 0.06
          )
        ).toFixed(4)
      );
      const isOverSets = overSetsProb >= 0.52;
      const p = isOverSets ? overSetsProb : Number((1 - overSetsProb).toFixed(4));
      ops.push({
        id: "ms-tennis-sets",
        market: isOverSets ? (isTennisBo5 ? "Mais de 3,5 sets" : "Mais de 2,5 sets") : (isTennisBo5 ? "Menos de 3,5 sets" : "Menos de 2,5 sets"),
        selection: isOverSets ? "Encontro disputado em sets adicionais" : "Decisão direta em sets mínimos",
        category: "Parciais / Sets",
        probability: p,
        fairOdds: Number((1 / p).toFixed(2)),
        referenceLine: `${markovSets.expectedSets.toFixed(2)} sets esp.`,
        studyScore: Math.min(86, Math.round(52 + (p - 0.5) * 70)),
        confidenceLabel: p >= 0.6 ? "Forte" : "Consistente",
        thesis: `Cadeia Markov BO${isTennisBo5 ? 5 : 3} estima ~${markovSets.expectedSets.toFixed(2)} sets esperados com probabilidade de set ${(markovSets.setHome * 100).toFixed(1)}% / ${(markovSets.setAway * 100).toFixed(1)}%.`,
        basisLabel: `Markov BO${isTennisBo5 ? 5 : 3}`,
      });
    }

    ops.sort((a, b) => b.studyScore - a.studyScore);
    const spreadAnalysis =
      spreadParsed && spreadCoverHomeProb !== null
        ? `Spread ${event.odds?.details}: prob. cobertura Casa ${(spreadCoverHomeProb * 100).toFixed(1)}% (margem esp. ${expectedMarginHome !== null && expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome?.toFixed(1) ?? "—"}).`
        : null;
    const totalsAnalysis =
      projectedTotal !== null && ouLine !== null && overProbModel !== null
        ? `Projeção ${projectedTotal} vs linha ${ouLine} (${overProbModel >= 0.5 ? `Mais ${(overProbModel * 100).toFixed(1)}%` : `Menos ${((1 - overProbModel) * 100).toFixed(1)}%`}).`
        : null;

    if (ops.length > 0 || spreadAnalysis || totalsAnalysis) {
      preMatchStudy = {
        sportLabel: SPORT_LABELS_PT[event.sport] ?? event.sport,
        projectedTotal,
        expectedMarginHome,
        spreadAnalysis,
        totalsAnalysis,
        tacticalSummary:
          ops[0]?.thesis ??
          "Análise exploratória com base em classificação oficial e mercado publicado.",
        bestPick: ops[0] ?? null,
        topOpportunities: ops.slice(0, 4),
        validationStatus: "unvalidated",
      };
    }
  }

  return {
    reliabilityScore,
    reliabilityBreakdown,
    favorite,
    modelProbHome,
    modelProbAway,
    pythagoreanProbHome,
    edgeHome,
    edgeAway,
    exploratoryEdge,
    bestPlay,
    bestEdge,
    expectedValue,
    kellyFraction,
    paceNote,
    basis,
    markovSets,
    agentCouncil,
    specializedCouncil,
    fullCouncil,
    consensusHomePct,
    decorrelatedConsensus,
    precisionShield,
    qualityGate: finalGate,
    supervisor,
    telemetrySummary: telemetry.comparisonsCount > 0 ? telemetry : null,
    lineSignals:
      mlSteamHomePp !== null || spreadLineDelta !== null || Math.abs(totalLineDelta) >= 0.5
        ? {
            mlSteamHomePp,
            spreadMove: spreadLineDelta,
            totalMove: Math.abs(totalLineDelta) >= 0.5 ? totalLineDelta : null,
          }
        : null,
    impliedTeamTotals,
    preMatchStudy,
    liveStudy,
    validationStatus: valReport?.eligible ? "validated" : "unvalidated",
    recommendationStatus: isValidatedEligible
      ? "validated_ready"
      : modelProbHome !== null && hasOdds
        ? "blocked_unvalidated"
        : "insufficient_data",
  };
}

function parseMultiSportElapsedFraction(event: MultiSportEvent): number | null {
  const detail = event.detail ?? "";
  const linesCount = event.linescores?.home.length ?? 0;

  if (event.sport === "basketball") {
    const isCollege = /ncaa/i.test(event.competition);
    if (/\b(?:HT|Halftime|Intervalo)\b/i.test(detail)) return 0.5;
    const qMatch = detail.match(/Q([1-4])\s+(\d{1,2}):(\d{2})/i);
    if (qMatch) {
      const q = Number(qMatch[1]);
      const qLen = event.competition === "WNBA" ? 10 : 12;
      const rem = Number(qMatch[2]) + Number(qMatch[3]) / 60;
      const elapsedMin = Math.max(1, (q - 1) * qLen + Math.max(0, qLen - rem));
      return Math.min(0.97, Math.max(0.08, elapsedMin / (qLen * 4)));
    }
    const halfMatch = detail.match(/(1st|2nd)\s+(\d{1,2}):(\d{2})/i);
    if (halfMatch || isCollege) {
      const h = halfMatch?.[1]?.toLowerCase() === "2nd" ? 2 : 1;
      if (halfMatch) {
        const rem = Number(halfMatch[2]) + Number(halfMatch[3]) / 60;
        const elapsedMin = Math.max(1, (h - 1) * 20 + Math.max(0, 20 - rem));
        return Math.min(0.97, Math.max(0.08, elapsedMin / 40));
      }
    }
    if (linesCount > 0) {
      const totalPeriods = isCollege ? 2 : 4;
      return Math.min(0.95, Math.max(0.15, (linesCount - 0.35) / totalPeriods));
    }
    return null;
  }

  if (event.sport === "hockey" || event.sport === "american-football") {
    const periodsTotal = event.sport === "hockey" ? 3 : 4;
    const perMin = event.sport === "hockey" ? 20 : 15;
    const pMatch = detail.match(
      /(?:Q|P)?([1-4])(?:st|nd|rd|th)?\s+(\d{1,2}):(\d{2})/i
    );
    if (pMatch) {
      const p = Number(pMatch[1]);
      const rem = Number(pMatch[2]) + Number(pMatch[3]) / 60;
      const elapsedMin = Math.max(1, (p - 1) * perMin + Math.max(0, perMin - rem));
      return Math.min(
        0.97,
        Math.max(0.08, elapsedMin / (periodsTotal * perMin))
      );
    }
    if (linesCount > 0) {
      return Math.min(
        0.95,
        Math.max(0.16, (linesCount - 0.35) / periodsTotal)
      );
    }
    return null;
  }

  if (event.sport === "handball" || event.sport === "futsal") {
    if (/\b(?:HT|Intervalo|Halftime)\b/i.test(detail)) return 0.5;
    if (/2nd|2\.ª|2ª/i.test(detail)) return 0.7;
    if (/1st|1\.ª|1ª/i.test(detail)) return 0.3;
    return linesCount >= 2 ? 0.72 : linesCount === 1 ? 0.35 : 0.5;
  }

  if (event.sport === "baseball" && linesCount > 0) {
    return Math.min(0.96, Math.max(0.11, (linesCount - 0.35) / 9));
  }

  return null;
}

function buildMultiSportLiveStudy(
  event: MultiSportEvent,
  baseProbHome: number | null,
  markovSets: MultiSportAnalysis["markovSets"],
  priorTotalFromStandings: number | null = null,
  summary: MultiSportEventSummary | null = null,
  expectedMarginHome: number | null = null,
  standings: MultiSportStandings | null = null,
  tennisBestOf: 3 | 5 = 3
): MultiSportLiveStudy | null {
  if (event.phase !== "in") return null;

  const hScoreNum = Number(event.homeScore);
  const aScoreNum = Number(event.awayScore);
  const sumArr = (arr: string[]) =>
    arr.reduce((s, v) => s + (Number.isFinite(Number(v)) ? Number(v) : 0), 0);
  const hNow = Number.isFinite(hScoreNum)
    ? hScoreNum
    : event.linescores
      ? sumArr(event.linescores.home)
      : 0;
  const aNow = Number.isFinite(aScoreNum)
    ? aScoreNum
    : event.linescores
      ? sumArr(event.linescores.away)
      : 0;

  if (event.sport === "tennis") {
    const hSets = (event.linescores?.home ?? [])
      .map((x) => Number(x))
      .filter(Number.isFinite);
    const aSets = (event.linescores?.away ?? [])
      .map((x) => Number(x))
      .filter(Number.isFinite);
    let homeSetsWon = 0;
    let awaySetsWon = 0;
    for (let i = 0; i < Math.min(hSets.length, aSets.length) - 1; i++) {
      if (hSets[i] > aSets[i]) homeSetsWon++;
      else if (aSets[i] > hSets[i]) awaySetsWon++;
    }
    const curIdx = Math.max(0, Math.min(hSets.length, aSets.length) - 1);
    const curH = hSets[curIdx] ?? 0;
    const curA = aSets[curIdx] ?? 0;
    const tiebreakZone = curH >= 5 && curA >= 5;
    const setProbHome = markovSets?.setHome ?? baseProbHome ?? 0.5;
    const curSetCondHome = Math.min(0.95, Math.max(0.05, setProbHome + (curH - curA) * 0.085));
    const setsNeeded = tennisBestOf === 5 ? 3 : 2;
    const winFromSets = (hw: number, aw: number): number => {
      if (hw >= setsNeeded) return 1;
      if (aw >= setsNeeded) return 0;
      return setProbHome * winFromSets(hw + 1, aw) + (1 - setProbHome) * winFromSets(hw, aw + 1);
    };
    const pHomeMatch = Math.min(
      0.94,
      Math.max(
        0.06,
        curSetCondHome * winFromSets(homeSetsWon + 1, awaySetsWon) +
          (1 - curSetCondHome) * winFromSets(homeSetsWon, awaySetsWon + 1)
      )
    );
    const priorH = baseProbHome ?? 0.5;
    const liveShiftPp = Number(((pHomeMatch - priorH) * 100).toFixed(1));
    const winnerHome = pHomeMatch >= 0.5;
    const winnerProb = Number(
      (winnerHome ? pHomeMatch : 1 - pHomeMatch).toFixed(4)
    );
    const overExtraSetsProb =
      homeSetsWon > 0 && awaySetsWon > 0
        ? 0.99
        : Number(
            Math.max(
              0.22,
              Math.min(
                0.78,
                1 -
                  Math.pow(setProbHome, setsNeeded) -
                  Math.pow(1 - setProbHome, setsNeeded) +
                  (tiebreakZone ? 0.12 : 0.08)
              )
            ).toFixed(4)
          );
    const ops: MultiSportLiveOpportunity[] = [
      {
        market: winnerHome ? `Vencedor: ${event.home}` : `Vencedor: ${event.away}`,
        selection: winnerHome ? event.home : event.away,
        basisLabel: `Markov BO${tennisBestOf} + Sets`,
        leaningProb: winnerProb,
        fairOdds: Number((1 / Math.max(0.05, winnerProb)).toFixed(2)),
        score: Math.round(58 + Math.abs(pHomeMatch - 0.5) * 65),
        note: `Sets ganhos ${homeSetsWon}–${awaySetsWon} · parcial atual ${curH}–${curA}${tiebreakZone ? " (zona de tie-break)" : ""} (${event.detail}).`,
      },
    ];
    if (homeSetsWon + awaySetsWon < tennisBestOf - 1) {
      ops.push({
        market:
          overExtraSetsProb >= 0.5
            ? `Mais de ${tennisBestOf === 5 ? "3,5" : "2,5"} sets`
            : `Menos de ${tennisBestOf === 5 ? "3,5" : "2,5"} sets`,
        selection:
          overExtraSetsProb >= 0.5
            ? "Encontro prolonga-se além do mínimo"
            : "Decisão direta sem ceder múltiplos sets",
        basisLabel: "Equilíbrio Markov",
        leaningProb:
          overExtraSetsProb >= 0.5
            ? overExtraSetsProb
            : Number((1 - overExtraSetsProb).toFixed(4)),
        fairOdds: Number(
          (
            1 /
            Math.max(0.05, overExtraSetsProb >= 0.5 ? overExtraSetsProb : 1 - overExtraSetsProb)
          ).toFixed(2)
        ),
        score: Math.round(55 + Math.abs(overExtraSetsProb - 0.5) * 50),
        note: `${markovSets ? `${markovSets.expectedSets.toFixed(2)} sets esperados` : "Parcial equilibrado"} com pressão no set ${curIdx + 1}${tiebreakZone ? " (tie-break provável)" : ""}.`,
      });
    }
    return {
      sportLabel: "Ténis",
      stateSummary: `Sets ${homeSetsWon}–${awaySetsWon} · Set atual ${curH}–${curA}${tiebreakZone ? " · Tie-break/decisão" : ""}`,
      paceLabel: tiebreakZone || Math.abs(curH - curA) <= 1 ? "Equilibrado" : "Acelerado",
      projectedTotal: null,
      liveWinProbHome: Number(pHomeMatch.toFixed(4)),
      liveShiftPp,
      momentumNote: `Desvio vs pré-jogo: ${liveShiftPp >= 0 ? "+" : ""}${liveShiftPp} pp para ${event.home}`,
      bestPick: ops[0] ?? null,
      topOpportunities: ops,
      validationStatus: "unvalidated",
    };
  }

  const elapsed = parseMultiSportElapsedFraction(event);
  const totalNow = hNow + aNow;
  const margin = hNow - aNow;
  const lineOu = event.odds?.overUnder ?? priorTotalFromStandings ?? null;
  let projectedTotal: number | null = null;
  let latePaceNote = "";
  if (elapsed !== null && elapsed > 0.08 && totalNow >= 0) {
    const rawProj = totalNow / elapsed;
    let baseProj =
      lineOu !== null
        ? elapsed * rawProj + (1 - elapsed) * (rawProj * 0.55 + lineOu * 0.45)
        : rawProj;
    if (event.sport === "hockey" && elapsed >= 0.88 && Math.abs(margin) >= 1 && Math.abs(margin) <= 2) {
      baseProj += 0.35;
      latePaceNote = " · inclui efeito baliza aberta";
    } else if (event.sport === "basketball" && elapsed >= 0.88 && Math.abs(margin) <= 6) {
      baseProj += 3.2;
      latePaceNote = " · inclui faltas táticas finais";
    } else if (event.sport === "basketball" && elapsed >= 0.78 && Math.abs(margin) >= 18) {
      baseProj = Math.max(totalNow, baseProj - 4.2);
      latePaceNote = " · ritmo reduzido por vantagem ampla";
    }
    projectedTotal = Number(baseProj.toFixed(1));
  }

  const paceRatio = projectedTotal !== null && lineOu ? projectedTotal / lineOu : 1;
  const paceLabel: MultiSportLiveStudy["paceLabel"] =
    paceRatio >= 1.05 ? "Acelerado" : paceRatio <= 0.95 ? "Travado" : "Equilibrado";

  // Period-over-period momentum from linescores
  const momentumNote = (() => {
    const hArr = (event.linescores?.home ?? []).map((x) => Number(x)).filter(Number.isFinite);
    const aArr = (event.linescores?.away ?? []).map((x) => Number(x)).filter(Number.isFinite);
    const n = Math.min(hArr.length, aArr.length);
    if (n < 2) return null;
    const lastDiff = hArr[n - 1] - aArr[n - 1];
    const prevDiff = hArr[n - 2] - aArr[n - 2];
    const swing = lastDiff - prevDiff;
    if (Math.abs(lastDiff) >= 3 || Math.abs(swing) >= 4) {
      const dom = lastDiff >= 0 ? event.home : event.away;
      return `Parcial ${n} (${hArr[n - 1]}–${aArr[n - 1]}) favorece ${dom} (${swing >= 0 ? "+" : ""}${swing} vs parcial anterior)`;
    }
    return `Parcial ${n} equilibrado (${hArr[n - 1]}–${aArr[n - 1]})`;
  })();

  const boxscoreSignal = (() => {
    const stats = summary?.teamStats ?? [];
    if (!stats.length) return { homeEdge: 0, note: "" };
    const findPct = (regex: RegExp) => {
      const row = stats.find((s) => regex.test(s.name));
      if (!row) return null;
      const h = parseNum(row.home);
      const a = parseNum(row.away);
      return h !== null && a !== null ? { name: row.name, h, a } : null;
    };
    const fg = findPct(/lançamento|field goal|fg%/i);
    const threePt = findPct(/3.?point|triplos|3p%/i);
    const reb = findPct(/rebound|ressalt|resalt|rebot/i);
    const tov = findPct(/turnover|perdas de bola|perdas de posse/i);
    const sog = findPct(/remates à baliza|shots on goal/i);
    const yards = findPct(/jardas totais|total yards/i);
    let edge = 0;
    const notes: string[] = [];
    if (fg) {
      const diff = fg.h - fg.a;
      edge += Math.max(-0.04, Math.min(0.04, diff * 0.004));
      if (Math.abs(diff) >= 4) notes.push(`${fg.name} ${fg.h.toFixed(1)}% vs ${fg.a.toFixed(1)}%`);
    }
    if (threePt) {
      const diff = threePt.h - threePt.a;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.002));
      if (Math.abs(diff) >= 6) notes.push(`3P ${threePt.h.toFixed(0)}%–${threePt.a.toFixed(0)}%`);
    }
    if (reb) {
      const diff = reb.h - reb.a;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.0025));
      if (Math.abs(diff) >= 6) notes.push(`Ressaltos ${reb.h}–${reb.a}`);
    }
    if (tov) {
      const diff = tov.a - tov.h;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.004));
      if (Math.abs(diff) >= 4) notes.push(`Perdas ${tov.h}–${tov.a}`);
    }
    if (sog) {
      const diff = sog.h - sog.a;
      edge += Math.max(-0.045, Math.min(0.045, diff * 0.0045));
      if (Math.abs(diff) >= 4) notes.push(`Remates ${sog.h}–${sog.a}`);
    }
    if (yards) {
      const diff = yards.h - yards.a;
      edge += Math.max(-0.045, Math.min(0.045, diff * 0.0004));
      if (Math.abs(diff) >= 50) notes.push(`Jardas ${yards.h}–${yards.a}`);
    }
    return { homeEdge: Math.max(-0.075, Math.min(0.075, edge)), note: notes.join(" · ") };
  })();

  const ops: MultiSportLiveOpportunity[] = [];
  if (projectedTotal !== null && lineOu !== null) {
    const diff = projectedTotal - lineOu;
    const isOver = diff >= 0;
    const scale =
      event.sport === "basketball"
        ? 18
        : event.sport === "hockey" || event.sport === "futsal"
          ? 1.8
          : 7;
    const prob = Number(
      Math.min(0.84, Math.max(0.51, 0.5 + (Math.abs(diff) / scale) * 0.34)).toFixed(4)
    );
    ops.push({
      market: isOver ? `Mais de ${lineOu}` : `Menos de ${lineOu}`,
      selection: isOver
        ? `Mais de ${lineOu} pontos/golos`
        : `Menos de ${lineOu} pontos/golos`,
      basisLabel: event.odds?.overUnder ? "Ritmo em direto vs Mais/Menos" : "Ritmo vs médias liga",
      leaningProb: prob,
      fairOdds: Number((1 / prob).toFixed(2)),
      score: Math.min(
        92,
        Math.round(54 + (Math.abs(diff) / scale) * 38 + (elapsed ?? 0.3) * 14)
      ),
      note: `Total atual ${totalNow} (${Math.round((elapsed ?? 0.5) * 100)}% decorrido) projeta ~${projectedTotal} vs referência ${lineOu}${latePaceNote}.`,
    });
  }

  const baseH = baseProbHome ?? event.odds?.fairHome ?? 0.5;
  const marginScale =
    event.sport === "basketball"
      ? 18
      : event.sport === "american-football"
        ? 14
        : event.sport === "handball"
          ? 6
          : 2.8;
  const liveWinHome = Math.min(
    0.92,
    Math.max(
      0.08,
      0.5 +
        (baseH - 0.5) * (1 - (elapsed ?? 0.4) * 0.7) +
        (margin / marginScale) * (0.25 + (elapsed ?? 0.4) * 0.35) +
        boxscoreSignal.homeEdge
    )
  );
  const liveShiftPp = Number(((liveWinHome - baseH) * 100).toFixed(1));
  const homeLeads = liveWinHome >= 0.5;
  const mlProb = Number((homeLeads ? liveWinHome : 1 - liveWinHome).toFixed(4));
  if (mlProb >= 0.52 && mlProb <= 0.88) {
    ops.push({
      market: homeLeads ? `Vencedor Casa (${event.home})` : `Vencedor Fora (${event.away})`,
      selection: homeLeads ? `Vitória ${event.home}` : `Vitória ${event.away}`,
      basisLabel: summary?.teamStats.length ? "Diferencial + Boxscore + Prior" : "Diferencial + Prior",
      leaningProb: mlProb,
      fairOdds: Number((1 / mlProb).toFixed(2)),
      score: Math.min(90, Math.round(52 + (mlProb - 0.5) * 85)),
      note: `Parcial ${hNow}–${aNow} (${event.detail})${boxscoreSignal.note ? ` · ${boxscoreSignal.note}` : ""} sustenta tendência para ${homeLeads ? event.home : event.away}.`,
    });
  }

  const liveSpreadParsed = parseSpreadDetail(event.odds?.details, event, standings);
  if (liveSpreadParsed && elapsed !== null && elapsed > 0.08 && event.odds?.details) {
    const homeLine =
      liveSpreadParsed.teamSide === "home" ? liveSpreadParsed.line : -liveSpreadParsed.line;
    const remMarginEst = (expectedMarginHome ?? 0) * Math.max(0, 1 - elapsed) + boxscoreSignal.homeEdge * marginScale * 0.5;
    const projectedFinalMarginHome = margin + remMarginEst;
    const spreadEdgeHome = projectedFinalMarginHome + homeLine;
    const liveSpreadSigma =
      event.sport === "basketball"
        ? 11.5
        : event.sport === "american-football"
          ? 13.5
          : event.sport === "hockey"
            ? 1.95
            : 5.5;
    const remScale = Math.max(0.32, Math.sqrt(Math.max(0.08, 1 - elapsed * 0.78)));
    const pSpreadHome = logisticProb(spreadEdgeHome / (liveSpreadSigma * 0.55 * remScale));
    const coverHome = pSpreadHome >= 0.5;
    const spreadProb = Number((coverHome ? pSpreadHome : 1 - pSpreadHome).toFixed(4));
    if (spreadProb >= 0.54 && spreadProb <= 0.88) {
      const awayLine = -homeLine;
      const fmtLine = (n: number) => (n > 0 ? `+${n}` : String(n));
      const targetLine = coverHome ? fmtLine(homeLine) : fmtLine(awayLine);
      ops.push({
        market: `Handicap ao vivo (${coverHome ? event.home : event.away})`,
        selection: `${coverHome ? event.home : event.away} cobre ${targetLine}`,
        basisLabel: summary?.teamStats.length ? "Margem live + Boxscore" : "Margem live vs Spread",
        leaningProb: spreadProb,
        fairOdds: Number((1 / spreadProb).toFixed(2)),
        score: Math.min(89, Math.round(50 + (spreadProb - 0.5) * 82)),
        note: `Margem atual ${margin >= 0 ? "+" : ""}${margin} projeta ${projectedFinalMarginHome >= 0 ? "+" : ""}${projectedFinalMarginHome.toFixed(1)} vs ${event.odds.details}.`,
      });
    }
  }

  ops.sort((a, b) => b.score - a.score);
  return {
    sportLabel: SPORT_LABELS_PT[event.sport] ?? event.sport,
    stateSummary:
      projectedTotal !== null
        ? `Marcador ${hNow}–${aNow} · Ritmo projeta ${projectedTotal}${lineOu ? ` vs linha ${lineOu}` : ""}`
        : `Marcador ${hNow}–${aNow} · ${event.detail}`,
    paceLabel,
    projectedTotal,
    liveWinProbHome: Number(liveWinHome.toFixed(4)),
    liveShiftPp,
    momentumNote,
    bestPick: ops[0] ?? null,
    topOpportunities: ops,
    validationStatus: "unvalidated",
  };
}

function mapEvent(
  event: RawEvent,
  config: EspnCompetitionConfig
): MultiSportEvent | null {
  const comp = event.competitions?.[0];
  const competitors = comp?.competitors ?? [];
  if (competitors.length < 2) return null;
  const home =
    competitors.find((x) => x.homeAway === "home") ?? competitors[0];
  const away =
    competitors.find((x) => x.homeAway === "away") ?? competitors[1];
  const status = event.status?.type ?? comp?.status?.type;
  const state = status?.state;
  // Adiado, cancelado ou interrompido: a ESPN publica 0-0 em "post", mas não há resultado.
  const unplayed = state === "post" && /postpon|cancel|abandon|suspend/i.test(JSON.stringify(status ?? ""));
  const phase = state === "in" ? "in" : state === "post" ? "post" : "pre";

  const overallRecord = (c: RawCompetitor | undefined) =>
    c?.records?.find(
      (r) => r.type === "total" || r.name === "overall"
    )?.summary ??
    c?.records?.[0]?.summary ??
    null;

  const hRecSummary = overallRecord(home);
  const aRecSummary = overallRecord(away);
  const hRec = parseWinLossRecord(hRecSummary);
  const aRec = parseWinLossRecord(aRecSummary);

  const hLines = (home?.linescores ?? [])
    .map((l) => l.displayValue ?? (l.value !== undefined ? String(l.value) : ""))
    .filter(Boolean);
  const aLines = (away?.linescores ?? [])
    .map((l) => l.displayValue ?? (l.value !== undefined ? String(l.value) : ""))
    .filter(Boolean);
  const linescores =
    hLines.length > 0 && aLines.length > 0
      ? { home: hLines, away: aLines }
      : null;

  const awayId = away?.team?.id ? String(away.team.id) : null;
  const leaders: MultiSportLeader[] = [];
  for (const cat of comp?.leaders ?? []) {
    const top = cat.leaders?.[0];
    if (!top?.athlete?.displayName || !top?.displayValue) continue;
    const tid = String(top.team?.id ?? top.athlete?.team?.id ?? "");
    const side: "home" | "away" =
      tid && awayId && tid === awayId ? "away" : "home";
    leaders.push({
      side,
      category: String(cat.shortDisplayName ?? cat.displayName ?? "Líder"),
      player: String(top.athlete.displayName),
      value: String(top.displayValue),
    });
  }

  const odds = parseOdds(comp);
  const homeRankRaw = home?.curatedRank?.current;
  const awayRankRaw = away?.curatedRank?.current;
  const homeRank =
    typeof homeRankRaw === "number" && homeRankRaw > 0 && homeRankRaw <= 50
      ? homeRankRaw
      : null;
  const awayRank =
    typeof awayRankRaw === "number" && awayRankRaw > 0 && awayRankRaw <= 50
      ? awayRankRaw
      : null;

  const mapped: MultiSportEvent = {
    id: String(
      event.id ?? config.slug + "-" + event.date + "-" + event.name
    ),
    sport: config.sport,
    competition: config.name,
    espnSport: config.espnSport,
    espnSlug: config.slug,
    home: nameOf(home, "Participante 1"),
    away: nameOf(away, "Participante 2"),
    start: event.date ?? "",
    phase,
    detail:
      status?.shortDetail ??
      status?.detail ??
      (phase === "pre"
        ? "Agendado"
        : phase === "post"
          ? "Terminado"
          : "Em direto"),
    homeScore: unplayed ? null : home?.score ?? null,
    awayScore: unplayed ? null : away?.score ?? null,
    homeRecord: hRecSummary,
    awayRecord: aRecSummary,
    homeWinPct: hRec.winPct,
    awayWinPct: aRec.winPct,
    homeGamesPlayed: hRec.games,
    awayGamesPlayed: aRec.games,
    homeRank,
    awayRank,
    linescores,
    leaders: leaders.slice(0, 4),
    venue: comp?.venue?.fullName ?? null,
    broadcast: comp?.broadcasts?.[0]?.names?.[0] ?? null,
    odds,
    analysis: null,
  };
  mapped.analysis = evaluateMultiSportEvent(mapped);
  return mapped;
}

export function normalizeSportsApiFixtures(
  input: unknown,
  sportOverride?: "handball" | "futsal"
): MultiSportEvent[] {
  const rows = Array.isArray(input) ? input : [];
  const events: MultiSportEvent[] = [];
  for (const value of rows) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, any>;
    const sport = (sportOverride ?? row.sport) as OtherSport;
    if (!["handball", "futsal"].includes(sport)) continue;
    const status = row.status ?? {};
    const type = status.type ?? status.phase ?? "scheduled";
    const phase =
      type === "inprogress" || status.phase === "inprogress"
        ? "in"
        : type === "finished" || status.phase === "finished"
          ? "post"
          : "pre";
    const home = row.home?.name ?? row.home?.title;
    const away = row.away?.name ?? row.away?.title;
    if (!home || !away) continue;
    const ev: MultiSportEvent = {
      id: "sportsapi-" + String(row.id ?? sport + "-" + row.startTime),
      sport,
      competition:
        row.league?.name ??
        row.league?.title ??
        (sport === "handball" ? "Andebol" : "Futsal"),
      home: String(home),
      away: String(away),
      start: typeof row.startTime === "string" ? row.startTime : "",
      phase,
      detail:
        status.description ??
        status.name ??
        (phase === "in"
          ? "Em direto"
          : phase === "post"
            ? "Terminado"
            : "Agendado"),
      homeScore:
        row.homeScore?.current === null || row.homeScore?.current === undefined
          ? null
          : String(row.homeScore.current),
      awayScore:
        row.awayScore?.current === null || row.awayScore?.current === undefined
          ? null
          : String(row.awayScore.current),
    };
    ev.analysis = evaluateMultiSportEvent(ev);
    events.push(ev);
  }
  return events;
}

function teamTitle(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    return String(row.title ?? row.name ?? "Equipa por confirmar");
  }
  return "Equipa por confirmar";
}

export function normalizeCs2Upcoming(input: unknown): MultiSportEvent[] {
  const payload =
    input && typeof input === "object"
      ? (input as Record<string, unknown>)
      : {};
  const rows = Array.isArray(payload.data) ? payload.data : [];
  return rows.flatMap((value, index) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, any>;
    const start = typeof row.play_at === "string" ? row.play_at : "";
    return [
      {
        id: "ggscore-" + String(row.id ?? index),
        sport: "cs2" as const,
        competition:
          row.event?.title ?? row.event?.name ?? "Counter-Strike 2",
        home: teamTitle(row.team1),
        away: teamTitle(row.team2),
        start,
        phase: "pre" as const,
        detail: "Calendário · sem dados de rondas em direto",
        homeScore: null,
        awayScore: null,
      },
    ];
  });
}

async function fetchCompetition(
  config: EspnCompetitionConfig,
  date: string,
  force = false
): Promise<ProviderResult> {
  const yyyymmdd = date.replace(/-/g, "");
  const directUrl =
    "https://site.api.espn.com/apis/site/v2/sports/" +
    config.espnSport +
    "/" +
    config.slug +
    "/scoreboard?dates=" +
    yyyymmdd;
  const proxyPath =
    "/api/espn/multi-sport/scoreboard?espnSport=" +
    encodeURIComponent(config.espnSport) +
    "&slug=" +
    encodeURIComponent(config.slug) +
    "&date=" +
    encodeURIComponent(yyyymmdd);
  try {
    const payload = await fetchCachedEspnJson<Payload>({
      cacheKey: `ms:scoreboard:${config.espnSport}:${config.slug}:${yyyymmdd}`,
      ttlMs: 90_000,
      staleTtlMs: 12 * 60 * 60_000,
      persist: false,
      proxyPath,
      directUrl,
      timeoutMs: 8000,
      force,
      dynamicTtl: (raw) => {
        const rawEvents = raw.events ?? [];
        const hasLive = rawEvents.some((ev) => {
          const st = ev.status?.type?.state ?? ev.competitions?.[0]?.status?.type?.state;
          return st === "in";
        });
        const allPost =
          rawEvents.length > 0 &&
          rawEvents.every((ev) => {
            const st = ev.status?.type?.state ?? ev.competitions?.[0]?.status?.type?.state;
            return st === "post";
          });
        if (allPost) return { ttlMs: 6 * 60 * 60_000, staleTtlMs: 24 * 60 * 60_000, persist: true };
        if (hasLive) return { ttlMs: 30_000, staleTtlMs: 5 * 60_000, persist: false };
        return { ttlMs: 90_000, staleTtlMs: 12 * 60 * 60_000, persist: false };
      },
    });
    return {
      events: (payload.events ?? [])
        .map((event) => mapEvent(event, config))
        .filter((event): event is MultiSportEvent => Boolean(event)),
      ok: true,
      name: config.name,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/estado (400|404)\b/.test(msg)) {
      return { events: [], ok: true, name: config.name };
    }
    return { events: [], ok: false, name: config.name };
  }
}

function persistMultiSportSnapshot(cacheKey: string, board: MultiSportBoard) {
  if (!board.events.length) return;
  const savedAt = Date.now();
  lastGoodMultiSport.set(cacheKey, { savedAt, board });
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      MS_SNAPSHOT_PREFIX + cacheKey,
      JSON.stringify({ savedAt, board })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function readMultiSportSnapshot(cacheKey: string, maxAgeMs = 12 * 60 * 60_000): MultiSportBoard | null {
  const mem = lastGoodMultiSport.get(cacheKey);
  if (mem && mem.board.events.length > 0 && Date.now() - mem.savedAt <= maxAgeMs) {
    return mem.board;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MS_SNAPSHOT_PREFIX + cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; board?: MultiSportBoard };
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      !parsed.board ||
      !Array.isArray(parsed.board.events) ||
      parsed.board.events.length === 0 ||
      Date.now() - parsed.savedAt > maxAgeMs
    ) {
      return null;
    }
    lastGoodMultiSport.set(cacheKey, { savedAt: parsed.savedAt, board: parsed.board });
    return parsed.board;
  } catch {
    return null;
  }
}

async function fetchProvider(
  url: string,
  name: string
): Promise<ProviderResult> {
  const cacheKey = url.split("?")[0];
  const negExp = missingKeyNegativeCache.get(cacheKey);
  if (negExp && negExp > Date.now()) {
    return { events: [], ok: false, name };
  }
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: timeoutSignal(6500),
    });
    if (!response.ok) {
      if (response.status === 503) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        if (body?.error === "missing_free_key") {
          missingKeyNegativeCache.set(cacheKey, Date.now() + 5 * 60_000);
        }
      }
      return { events: [], ok: false, name };
    }
    const payload = (await response.json()) as { events?: MultiSportEvent[] };
    return {
      events: Array.isArray(payload.events) ? payload.events : [],
      ok: true,
      name,
    };
  } catch {
    return { events: [], ok: false, name };
  }
}

/** ESPN scoreboards plus free-tier server-side provider proxies. Only real records & published odds are analyzed. */
export async function loadMultiSportBoard(
  offset = 0,
  force = false,
  options?: { includeExpandedSports?: boolean }
): Promise<MultiSportBoard> {
  const expanded = Boolean(options?.includeExpandedSports);
  const date = dateKey(offset);
  const cacheKey = `${date}:${expanded ? "expanded" : "core"}`;
  const hit = cache.get(cacheKey);
  if (!force && hit && hit.expires > Date.now()) return hit.board;

  const pending = boardInflight.get(cacheKey);
  if (pending && !force) return pending;

  const task = (async (): Promise<MultiSportBoard> => {
    const espnList = expanded
      ? [...CORE_COMPETITIONS, ...EXPANDED_COMPETITIONS]
      : CORE_COMPETITIONS;

    const results = await Promise.all([
      ...espnList.map((config) => fetchCompetition(config, date, force)),
      fetchProvider(
        "/api/multi-sport?sport=handball&date=" + date,
        "Andebol · chave gratuita"
      ),
      fetchProvider(
        "/api/multi-sport?sport=futsal&date=" + date,
        "Futsal · chave gratuita"
      ),
      fetchProvider(
        "/api/multi-sport-live",
        "Resultados em direto · chave gratuita"
      ),
      fetchProvider("/api/cs2", "CS2 · chave gratuita"),
    ]);

    const byId = new Map<string, MultiSportEvent>();
    for (const result of results) {
      for (const event of result.events) byId.set(event.id, event);
    }
    const events = [...byId.values()].sort((a, b) => {
      const rank = (p: MultiSportEvent["phase"]) =>
        p === "in" ? 0 : p === "pre" ? 1 : 2;
      return rank(a.phase) - rank(b.phase) || a.start.localeCompare(b.start);
    });
    const failedCompetitions = results.filter((x) => !x.ok).map((x) => x.name);
    const status: MultiSportBoard["status"] =
      failedCompetitions.length === results.length
        ? "unavailable"
        : failedCompetitions.length
          ? "partial"
          : events.length
            ? "available"
            : "empty";
    const board: MultiSportBoard = {
      events,
      failedCompetitions,
      status,
      generatedAt: new Date().toISOString(),
    };

    if (events.length > 0) {
      persistMultiSportSnapshot(cacheKey, board);
      const ttl = events.some((e) => e.phase === "in") ? 30_000 : 90_000;
      cache.set(cacheKey, { expires: Date.now() + ttl, board });
      return board;
    }

    if (status === "empty") {
      cache.set(cacheKey, { expires: Date.now() + 90_000, board });
      return board;
    }

    // Upstream failed: never overwrite healthy cache with empty; preserve last real board for this date
    const fallback = hit?.board.events.length
      ? hit.board
      : readMultiSportSnapshot(cacheKey);
    if (fallback && fallback.events.length > 0) {
      return { ...fallback, status: "partial" };
    }
    return board;
  })().finally(() => {
    boardInflight.delete(cacheKey);
  });

  boardInflight.set(cacheKey, task);
  return task;
}

export async function loadMultiSportEventsForDateStr(
  dateYyyyMmDd: string,
  includeExpandedSports = true
): Promise<MultiSportEvent[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYyyyMmDd)) return [];
  const espnList = includeExpandedSports
    ? [...CORE_COMPETITIONS, ...EXPANDED_COMPETITIONS]
    : CORE_COMPETITIONS;
  const results = await Promise.all(
    espnList.map((config) => fetchCompetition(config, dateYyyyMmDd))
  );
  const byId = new Map<string, MultiSportEvent>();
  for (const result of results) {
    for (const event of result.events) byId.set(event.id, event);
  }
  return [...byId.values()];
}

export async function loadMultiSportStandings(
  sport: OtherSport,
  espnSport: string,
  slug: string
): Promise<MultiSportStandings> {
  const key = `${espnSport}:${slug}`;
  const hit = standingsCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const pending = standingsInflight.get(key);
  if (pending) return pending;

  const leagueMeta = MULTI_SPORT_STANDINGS_LEAGUES.find(
    (l) => l.espnSport === espnSport && l.slug === slug
  );
  const fallback: MultiSportStandings = {
    sport,
    espnSport,
    slug,
    leagueName: leagueMeta?.name ?? slug.toUpperCase(),
    groups: [],
    status: "unavailable",
  };

  const task = (async (): Promise<MultiSportStandings> => {
    try {
      const raw = await fetchCachedEspnJson<Record<string, any>>({
        cacheKey: `ms:standings:${espnSport}:${slug}`,
        ttlMs: 30 * 60_000,
        staleTtlMs: 24 * 60 * 60_000,
        persist: true,
        proxyPath: `/api/espn/multi-sport/standings?espnSport=${encodeURIComponent(espnSport)}&slug=${encodeURIComponent(slug)}`,
        directUrl: `https://site.api.espn.com/apis/v2/sports/${espnSport}/${slug}/standings`,
        timeoutMs: 7500,
      });
      const children: any[] = Array.isArray(raw.children)
        ? raw.children
        : raw.standings
          ? [{ name: leagueMeta?.name ?? "Tabela", standings: raw.standings }]
          : [];

      const groups: MultiSportStandingsGroup[] = children.map((group) => {
        const entriesRaw: any[] = group?.standings?.entries ?? [];
        const entries: MultiSportStandingEntry[] = entriesRaw.map((entry, idx) => {
          const stats: any[] = Array.isArray(entry.stats) ? entry.stats : [];
          const getVal = (names: string[]) => {
            const item = stats.find(
              (s) =>
                names.includes(String(s.name ?? "")) ||
                names.includes(String(s.shortDisplayName ?? ""))
            );
            return item?.displayValue !== undefined
              ? String(item.displayValue)
              : item?.value !== undefined
                ? String(item.value)
                : null;
          };
          const getNum = (names: string[]) => {
            const s = getVal(names);
            if (s === null) return null;
            const n = Number(s.replace(/[^0-9.\-]/g, ""));
            return Number.isFinite(n) ? n : null;
          };
          return {
            rank: getNum(["playoffSeed", "rank"]) ?? idx + 1,
            team: String(entry.team?.displayName ?? "Equipa"),
            abbreviation: String(entry.team?.abbreviation ?? ""),
            wins: getNum(["wins"]),
            losses: getNum(["losses"]),
            winPct: getNum(["winPercent", "leagueWinPercent"]),
            avgFor: getVal(["avgPointsFor", "pointsFor"]),
            avgAgainst: getVal(["avgPointsAgainst", "pointsAgainst"]),
            differential: getVal(["differential", "pointDifferential"]),
            streak: getVal(["streak"]),
          };
        });
        entries.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
        return {
          name: String(group.name ?? group.shortName ?? "Classificação"),
          entries,
        };
      });

      const value: MultiSportStandings = {
        sport,
        espnSport,
        slug,
        leagueName: leagueMeta?.name ?? slug.toUpperCase(),
        groups: groups.filter((g) => g.entries.length > 0),
        status: groups.some((g) => g.entries.length > 0)
          ? "available"
          : "unavailable",
      };
      standingsCache.set(key, { expires: Date.now() + 30 * 60_000, value });
      return value;
    } catch {
      return hit?.value ?? fallback;
    }
  })().finally(() => {
    standingsInflight.delete(key);
  });

  standingsInflight.set(key, task);
  return task;
}

export async function loadMultiSportEventSummary(
  espnSport: string,
  slug: string,
  eventId: string,
  phaseHint: "pre" | "in" | "post" = "pre"
): Promise<MultiSportEventSummary> {
  const key = `${espnSport}:${slug}:${eventId}`;
  const hit = summaryCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const empty: MultiSportEventSummary = {
    eventId,
    teamStats: [],
    injuries: [],
    lineMovement: null,
    predictor: null,
    seasonSeriesSummary: null,
    status: "unavailable",
  };

  if (!/^\d+$/.test(eventId)) return empty;

  const pending = summaryInflight.get(key);
  if (pending) return pending;

  const task = (async (): Promise<MultiSportEventSummary> => {
    try {
      const defaultTtl = phaseHint === "post" ? 24 * 60 * 60_000 : phaseHint === "in" ? 30_000 : 180_000;
      const defaultStale = phaseHint === "post" ? 72 * 60 * 60_000 : phaseHint === "in" ? 180_000 : 6 * 60 * 60_000;
      const raw = await fetchCachedEspnJson<Record<string, any>>({
        cacheKey: `ms:summary:${espnSport}:${slug}:${eventId}`,
        ttlMs: defaultTtl,
        staleTtlMs: defaultStale,
        persist: phaseHint === "post",
        proxyPath: `/api/espn/multi-sport/summary?espnSport=${encodeURIComponent(espnSport)}&slug=${encodeURIComponent(slug)}&eventId=${encodeURIComponent(eventId)}&phase=${encodeURIComponent(phaseHint)}`,
        directUrl: `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${slug}/summary?event=${encodeURIComponent(eventId)}`,
        timeoutMs: 7500,
        dynamicTtl: (payload) => {
          const st = payload.header?.competitions?.[0]?.status?.type?.state;
          if (st === "post") return { ttlMs: 24 * 60 * 60_000, staleTtlMs: 72 * 60 * 60_000, persist: true };
          if (st === "in") return { ttlMs: 30_000, staleTtlMs: 180_000, persist: false };
          return { ttlMs: 180_000, staleTtlMs: 6 * 60 * 60_000, persist: false };
        },
      });

      const boxTeams: any[] = Array.isArray(raw.boxscore?.teams)
        ? raw.boxscore.teams
        : [];
      const teamStats: Array<{ name: string; home: string; away: string }> = [];
      if (boxTeams.length >= 2) {
        const home =
          boxTeams.find((t) => t.homeAway === "home") ?? boxTeams[0];
        const away =
          boxTeams.find((t) => t.homeAway === "away") ?? boxTeams[1];
        const mapStats = (t: any) => {
          const m = new Map<string, { label: string; value: string }>();
          for (const s of t?.statistics ?? []) {
            const k = String(s.name ?? s.label ?? "");
            const val = s.displayValue ?? s.value;
            if (k && val !== undefined && val !== null) {
              m.set(k, {
                label: translateMultiSportStatName(String(s.label ?? s.displayName ?? k)),
                value: String(val),
              });
            }
          }
          return m;
        };
        const hs = mapStats(home);
        const as = mapStats(away);
        for (const [k, hItem] of hs) {
          const aItem = as.get(k);
          if (aItem) {
            teamStats.push({
              name: hItem.label,
              home: hItem.value,
              away: aItem.value,
            });
          }
        }
      }

      const injuries: MultiSportEventSummary["injuries"] = (
        Array.isArray(raw.injuries) ? raw.injuries : []
      )
        .map((team: any) => ({
          team: String(team.team?.displayName ?? "Equipa"),
          items: (team.injuries ?? []).slice(0, 6).map((i: any) => ({
            player: String(i.athlete?.displayName ?? "Jogador"),
            status: translateInjuryStatus(String(i.status ?? "Em dúvida")),
          })),
        }))
        .filter((g) => g.items.length > 0);

      const pick = raw.pickcenter?.[0];
      const lineMovement: MultiSportEventSummary["lineMovement"] = pick
        ? {
            provider: pick.provider?.name ?? null,
            spreadOpen: pick.pointSpread?.home?.open?.line ?? null,
            spreadClose: pick.pointSpread?.home?.close?.line ?? null,
            totalOpen: pick.total?.over?.open?.line ?? null,
            totalClose: pick.total?.over?.close?.line ?? null,
            mlHomeOpen: pick.moneyline?.home?.open?.odds ?? null,
            mlHomeClose: pick.moneyline?.home?.close?.odds ?? null,
            mlAwayOpen: pick.moneyline?.away?.open?.odds ?? null,
            mlAwayClose: pick.moneyline?.away?.close?.odds ?? null,
          }
        : null;

      const predHome = Number(raw.predictor?.homeTeam?.gameProjection);
      const predAway = Number(raw.predictor?.awayTeam?.gameProjection);
      const predictor =
        Number.isFinite(predHome) && Number.isFinite(predAway)
          ? { homePct: predHome, awayPct: predAway }
          : null;

      const seriesTitle =
        raw.seasonseries?.[0]?.summary ?? raw.seasonseries?.[0]?.title ?? null;

      const value: MultiSportEventSummary = {
        eventId,
        teamStats: teamStats.slice(0, 12),
        injuries,
        lineMovement,
        predictor,
        seasonSeriesSummary:
          typeof seriesTitle === "string" ? seriesTitle : null,
        status:
          teamStats.length || injuries.length || lineMovement || predictor
            ? "available"
            : "partial",
      };
      const st = raw.header?.competitions?.[0]?.status?.type?.state;
      const ttl = st === "post" || phaseHint === "post" ? 24 * 60 * 60_000 : st === "in" || phaseHint === "in" ? 30_000 : 180_000;
      summaryCache.set(key, { expires: Date.now() + ttl, value });
      return value;
    } catch {
      return hit?.value ?? empty;
    }
  })().finally(() => {
    summaryInflight.delete(key);
  });

  summaryInflight.set(key, task);
  return task;
}

export const MULTI_SPORT_FEED_COVERAGE = [
  {
    sport: "Basquetebol",
    competitions: ["NBA", "WNBA", "NCAA Masculino", "NCAA Feminino"],
    status: "Ligado",
  },
  { sport: "Ténis", competitions: ["ATP", "WTA"], status: "Ligado" },
  {
    sport: "Hóquei no Gelo",
    competitions: ["NHL · Classificações, estatísticas e odds"],
    status: "Ligado",
  },
  {
    sport: "Basebol",
    competitions: ["MLB · Classificações, parciais e líderes"],
    status: "Ligado",
  },
  {
    sport: "Futebol Americano",
    competitions: ["NFL", "NCAA Football · Previsão de confronto e odds"],
    status: "Ligado",
  },
  {
    sport: "MMA / Combate",
    competitions: ["UFC · Cartaz e resultados oficiais"],
    status: "Ligado",
  },
  {
    sport: "Andebol",
    competitions: ["EHF Champions League", "Campeonatos nacionais", "Resultados e calendário"],
    status: "Grátis · chave necessária",
  },
  {
    sport: "Futsal",
    competitions: ["UEFA Futsal Champions League", "Liga Placard", "Ligas nacionais"],
    status: "Grátis · chave necessária",
  },
  {
    sport: "CS2",
    competitions: ["Majors", "ESL Pro League", "BLAST Premier", "IEM"],
    status: "Grátis · chave necessária",
  },
] as const;
