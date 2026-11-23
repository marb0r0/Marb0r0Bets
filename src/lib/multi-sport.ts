import { tennisMarkovMatchWin } from "./evolution-agents.ts";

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
  bestPick: MultiSportLiveOpportunity | null;
  topOpportunities: MultiSportLiveOpportunity[];
  validationStatus: "unvalidated";
};

export type MultiSportAnalysis = {
  reliabilityScore: number;
  favorite: string | null;
  modelProbHome: number | null;
  modelProbAway: number | null;
  edgeHome: number | null;
  edgeAway: number | null;
  bestPlay: string | null;
  bestEdge: number | null;
  expectedValue: number | null;
  kellyFraction: number;
  paceNote: string;
  basis: string;
  markovSets?: { setHome: number; setAway: number; expectedSets: number } | null;
  liveStudy?: MultiSportLiveStudy | null;
  validationStatus: "unvalidated";
  recommendationStatus: "blocked_unvalidated" | "insufficient_data";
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
const standingsCache = new Map<
  string,
  { expires: number; value: MultiSportStandings }
>();
const summaryCache = new Map<
  string,
  { expires: number; value: MultiSportEventSummary }
>();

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

function parseOdds(comp: NonNullable<RawEvent["competitions"]>[number] | undefined): MultiSportOdds | null {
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
    const ih = 1 / homeOdds;
    const ia = 1 / awayOdds;
    const sum = ih + ia;
    if (sum >= 1 && sum <= 1.2) {
      overround = sum;
      fairHome = ih / sum;
      fairAway = ia / sum;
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

export function evaluateMultiSportEvent(
  event: MultiSportEvent
): MultiSportAnalysis | null {
  const hGames = event.homeGamesPlayed ?? 0;
  const aGames = event.awayGamesPlayed ?? 0;
  const hPct = event.homeWinPct ?? null;
  const aPct = event.awayWinPct ?? null;
  const hasRecords = hPct !== null && aPct !== null && hGames >= 8 && aGames >= 8;
  const hasOdds = [event.odds?.fairHome, event.odds?.fairAway, event.odds?.homeOdds, event.odds?.awayOdds]
    .every((value) => typeof value === "number" && Number.isFinite(value) && value > 0) &&
    (event.odds?.homeOdds ?? 0) > 1 && (event.odds?.awayOdds ?? 0) > 1;

  if (!hasRecords && !hasOdds && !event.linescores) return null;

  // Log5 baseline win probability with conservative home-court/ice factor (+3.5% in team sports)
  let modelProbHome: number | null = null;
  let modelProbAway: number | null = null;
  if (hasRecords) {
    const homeBonus =
      event.sport === "tennis" || event.sport === "mma" ? 0 : 0.035;
    const pA = Math.min(0.9, Math.max(0.1, hPct! + homeBonus));
    const pB = Math.min(0.9, Math.max(0.1, aPct!));
    const denom = pA + pB - 2 * pA * pB;
    const log5 = denom > 0 ? (pA - pA * pB) / denom : 0.5;
    // Shrink gently toward 50% when sample is still short (<20 games)
    const sampleWeight = Math.min(hGames, aGames) / (Math.min(hGames, aGames) + 10);
    modelProbHome = 0.5 + (log5 - 0.5) * sampleWeight;
    modelProbAway = 1 - modelProbHome;
  }

  let edgeHome: number | null = null;
  let edgeAway: number | null = null;
  let bestPlay: string | null = null;
  let bestEdge: number | null = null;
  let expectedValue: number | null = null;
  let kellyFraction = 0;

  // Edges may be inspected internally, but no value recommendation is released
  // until this sport/model has passed chronological out-of-sample calibration.
  if (
    event.phase === "pre" &&
    modelProbHome !== null &&
    modelProbAway !== null &&
    hasOdds &&
    event.odds?.fairHome !== null && event.odds?.fairHome !== undefined &&
    event.odds?.fairAway !== null && event.odds?.fairAway !== undefined &&
    event.odds?.homeOdds !== null && event.odds?.homeOdds !== undefined &&
    event.odds?.awayOdds !== null && event.odds?.awayOdds !== undefined
  ) {
    edgeHome = modelProbHome - event.odds.fairHome;
    edgeAway = modelProbAway - event.odds.fairAway;
    const evHome = modelProbHome * event.odds.homeOdds - 1;
    const evAway = modelProbAway * event.odds.awayOdds - 1;
    // Keep raw comparisons for diagnostics only. A positive EV from an
    // unvalidated baseline is not evidence of a real edge and must not become a pick.
    void evHome;
    void evAway;
  }

  const favorite =
    modelProbHome !== null && modelProbAway !== null
      ? modelProbHome >= modelProbAway
        ? event.home
        : event.away
      : event.odds?.fairHome && event.odds?.fairAway
        ? event.odds.fairHome >= event.odds.fairAway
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
        ? `${event.linescores.home.length} período(s) · acumulado ${totalNow} vs linha O/U ${event.odds.overUnder}.`
        : `${event.linescores.home.length} período(s) registados · total parcial ${totalNow}.`;
  } else if (event.odds?.overUnder !== null && event.odds?.overUnder !== undefined) {
    paceNote = `Linha total publicada: ${event.odds.overUnder}${event.odds.details ? ` · ${event.odds.details}` : ""}.`;
  }

  const reliabilityScore = Math.min(
    100,
    (hasRecords ? Math.min(45, Math.min(hGames, aGames) * 2 + 15) : 10) +
      (hasOdds ? 35 : 0) +
      (event.leaders?.length ? 10 : 0) +
      (event.linescores ? 10 : 0)
  );

  const basis = hasRecords
    ? `Baseline exploratório Log5 com registos W-L oficiais (${hGames}j vs ${aGames}j)${hasOdds ? "; comparável com odds sem margem" : ""}. Ainda sem calibração histórica fora da amostra.`
    : hasOdds
      ? "Odds de mercado sem margem disponíveis; não existe modelo independente validado para este evento."
      : "Estatísticas descritivas de parciais/marcador; sem probabilidade validada.";

  let markovSets: MultiSportAnalysis["markovSets"] = null;
  if (event.sport === "tennis") {
    const baseProb = modelProbHome ?? event.odds?.fairHome ?? null;
    if (baseProb !== null) {
      const delta = (baseProb - 0.5) * 0.18;
      const mk = tennisMarkovMatchWin(0.62 + delta, 0.62 - delta, 3);
      markovSets = {
        setHome: mk.setHome,
        setAway: mk.setAway,
        expectedSets: mk.expectedSets,
      };
      if (!event.linescores) {
        paceNote = `Modelo Markov BO3: ${mk.expectedSets.toFixed(2)} sets esperados (${(mk.setHome * 100).toFixed(1)}% p/ set ${event.home}).`;
      }
    }
  }

  const liveStudy = buildMultiSportLiveStudy(event, modelProbHome, markovSets);

  return {
    reliabilityScore,
    favorite,
    modelProbHome,
    modelProbAway,
    edgeHome,
    edgeAway,
    bestPlay,
    bestEdge,
    expectedValue,
    kellyFraction,
    paceNote,
    basis,
    markovSets,
    liveStudy,
    validationStatus: "unvalidated",
    recommendationStatus: modelProbHome !== null && hasOdds ? "blocked_unvalidated" : "insufficient_data",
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
    const pMatch = detail.match(/(?:Q|P)?([1-4])(?:st|nd|rd|th)?\s+(\d{1,2}):(\d{2})/i);
    if (pMatch) {
      const p = Number(pMatch[1]);
      const rem = Number(pMatch[2]) + Number(pMatch[3]) / 60;
      const elapsedMin = Math.max(1, (p - 1) * perMin + Math.max(0, perMin - rem));
      return Math.min(0.97, Math.max(0.08, elapsedMin / (periodsTotal * perMin)));
    }
    if (linesCount > 0) {
      return Math.min(0.95, Math.max(0.16, (linesCount - 0.35) / periodsTotal));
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
  markovSets: MultiSportAnalysis["markovSets"]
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

  const sportNames: Record<OtherSport, string> = {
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

  if (event.sport === "tennis") {
    const hSets = (event.linescores?.home ?? []).map((x) => Number(x)).filter(Number.isFinite);
    const aSets = (event.linescores?.away ?? []).map((x) => Number(x)).filter(Number.isFinite);
    let homeSetsWon = 0;
    let awaySetsWon = 0;
    for (let i = 0; i < Math.min(hSets.length, aSets.length) - 1; i++) {
      if (hSets[i] > aSets[i]) homeSetsWon++;
      else if (aSets[i] > hSets[i]) awaySetsWon++;
    }
    const curIdx = Math.max(0, Math.min(hSets.length, aSets.length) - 1);
    const curH = hSets[curIdx] ?? 0;
    const curA = aSets[curIdx] ?? 0;
    const setProbHome = markovSets?.setHome ?? baseProbHome ?? 0.5;
    const pHomeMatch =
      homeSetsWon === 1 && awaySetsWon === 0
        ? Math.min(0.92, setProbHome + (1 - setProbHome) * setProbHome * 0.95)
        : awaySetsWon === 1 && homeSetsWon === 0
          ? Math.max(0.08, setProbHome * setProbHome)
          : Math.min(0.9, Math.max(0.1, setProbHome + (curH - curA) * 0.045));
    const winnerHome = pHomeMatch >= 0.5;
    const winnerProb = Number((winnerHome ? pHomeMatch : 1 - pHomeMatch).toFixed(4));
    const over25SetsProb =
      homeSetsWon === 1 && awaySetsWon === 1
        ? 0.99
        : Number(
            Math.max(
              0.22,
              Math.min(0.76, 1 - setProbHome * setProbHome - (1 - setProbHome) * (1 - setProbHome) + 0.08)
            ).toFixed(4)
          );
    const ops: MultiSportLiveOpportunity[] = [
      {
        market: winnerHome ? `Vencedor: ${event.home}` : `Vencedor: ${event.away}`,
        selection: winnerHome ? event.home : event.away,
        basisLabel: "Markov + Sets",
        leaningProb: winnerProb,
        fairOdds: Number((1 / Math.max(0.05, winnerProb)).toFixed(2)),
        score: Math.round(58 + Math.abs(pHomeMatch - 0.5) * 65),
        note: `Sets ganhos ${homeSetsWon}–${awaySetsWon} · parcial atual ${curH}–${curA} (${event.detail}).`,
      },
    ];
    if (homeSetsWon + awaySetsWon < 2) {
      ops.push({
        market: over25SetsProb >= 0.5 ? "Mais de 2,5 sets" : "Menos de 2,5 sets",
        selection: over25SetsProb >= 0.5 ? "Encontro vai a 3.º set" : "Decisão em 2 sets diretos",
        basisLabel: "Equilíbrio Markov",
        leaningProb: over25SetsProb >= 0.5 ? over25SetsProb : Number((1 - over25SetsProb).toFixed(4)),
        fairOdds: Number((1 / Math.max(0.05, over25SetsProb >= 0.5 ? over25SetsProb : 1 - over25SetsProb)).toFixed(2)),
        score: Math.round(55 + Math.abs(over25SetsProb - 0.5) * 50),
        note: `${markovSets ? `${markovSets.expectedSets.toFixed(2)} sets esperados` : "Parcial equilibrado"} com pressão no set ${curIdx + 1}.`,
      });
    }
    return {
      sportLabel: "Ténis",
      stateSummary: `Sets ${homeSetsWon}–${awaySetsWon} · Set atual ${curH}–${curA}`,
      paceLabel: Math.abs(curH - curA) <= 1 ? "Equilibrado" : "Acelerado",
      projectedTotal: null,
      bestPick: ops[0] ?? null,
      topOpportunities: ops,
      validationStatus: "unvalidated",
    };
  }

  const elapsed = parseMultiSportElapsedFraction(event);
  const totalNow = hNow + aNow;
  const lineOu = event.odds?.overUnder ?? null;
  let projectedTotal: number | null = null;
  if (elapsed !== null && elapsed > 0.08 && totalNow >= 0) {
    const rawProj = totalNow / elapsed;
    projectedTotal =
      lineOu !== null
        ? Number((elapsed * rawProj + (1 - elapsed) * (rawProj * 0.55 + lineOu * 0.45)).toFixed(1))
        : Number(rawProj.toFixed(1));
  }

  const paceRatio = projectedTotal !== null && lineOu ? projectedTotal / lineOu : 1;
  const paceLabel: MultiSportLiveStudy["paceLabel"] =
    paceRatio >= 1.05 ? "Acelerado" : paceRatio <= 0.95 ? "Travado" : "Equilibrado";

  const ops: MultiSportLiveOpportunity[] = [];
  if (projectedTotal !== null && lineOu !== null) {
    const diff = projectedTotal - lineOu;
    const isOver = diff >= 0;
    const scale = event.sport === "basketball" ? 18 : event.sport === "hockey" || event.sport === "futsal" ? 1.8 : 7;
    const prob = Number(Math.min(0.84, Math.max(0.51, 0.5 + (Math.abs(diff) / scale) * 0.34)).toFixed(4));
    ops.push({
      market: isOver ? `Over ${lineOu}` : `Under ${lineOu}`,
      selection: isOver ? `Mais de ${lineOu} pontos/golos` : `Menos de ${lineOu} pontos/golos`,
      basisLabel: "Ritmo em direto vs O/U",
      leaningProb: prob,
      fairOdds: Number((1 / prob).toFixed(2)),
      score: Math.min(92, Math.round(54 + (Math.abs(diff) / scale) * 38 + (elapsed ?? 0.3) * 14)),
      note: `Total atual ${totalNow} (${Math.round((elapsed ?? 0.5) * 100)}% decorrido) projeta ~${projectedTotal} vs linha ${lineOu}.`,
    });
  }

  const margin = hNow - aNow;
  const baseH = baseProbHome ?? event.odds?.fairHome ?? 0.5;
  const marginScale =
    event.sport === "basketball" ? 18 : event.sport === "american-football" ? 14 : event.sport === "handball" ? 6 : 2.8;
  const liveWinHome = Math.min(
    0.92,
    Math.max(0.08, 0.5 + (baseH - 0.5) * (1 - (elapsed ?? 0.4) * 0.7) + (margin / marginScale) * (0.25 + (elapsed ?? 0.4) * 0.35))
  );
  const homeLeads = liveWinHome >= 0.5;
  const mlProb = Number((homeLeads ? liveWinHome : 1 - liveWinHome).toFixed(4));
  if (mlProb >= 0.52 && mlProb <= 0.88) {
    ops.push({
      market: homeLeads ? `Moneyline Casa (${event.home})` : `Moneyline Fora (${event.away})`,
      selection: homeLeads ? `Vitória ${event.home}` : `Vitória ${event.away}`,
      basisLabel: "Diferencial + Prior",
      leaningProb: mlProb,
      fairOdds: Number((1 / mlProb).toFixed(2)),
      score: Math.min(90, Math.round(52 + (mlProb - 0.5) * 85)),
      note: `Parcial ${hNow}–${aNow} (${event.detail}) sustenta tendência para ${homeLeads ? event.home : event.away}.`,
    });
  }

  ops.sort((a, b) => b.score - a.score);
  return {
    sportLabel: sportNames[event.sport] ?? event.sport,
    stateSummary:
      projectedTotal !== null
        ? `Placar ${hNow}–${aNow} · Ritmo projeta ${projectedTotal}${lineOu ? ` vs O/U ${lineOu}` : ""}`
        : `Placar ${hNow}–${aNow} · ${event.detail}`,
    paceLabel,
    projectedTotal,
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

  const homeId = home?.team?.id ? String(home.team.id) : null;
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
    homeScore: home?.score ?? null,
    awayScore: away?.score ?? null,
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
    events.push({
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
    });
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
  date: string
): Promise<ProviderResult> {
  try {
    const response = await fetch(
      "https://site.api.espn.com/apis/site/v2/sports/" +
        config.espnSport +
        "/" +
        config.slug +
        "/scoreboard?dates=" +
        date.replace(/-/g, ""),
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(9000) }
    );
    if (!response.ok) return { events: [], ok: false, name: config.name };
    const payload = (await response.json()) as Payload;
    return {
      events: (payload.events ?? [])
        .map((event) => mapEvent(event, config))
        .filter((event): event is MultiSportEvent => Boolean(event)),
      ok: true,
      name: config.name,
    };
  } catch {
    return { events: [], ok: false, name: config.name };
  }
}

async function fetchProvider(
  url: string,
  name: string
): Promise<ProviderResult> {
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return { events: [], ok: false, name };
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

  const espnList = expanded
    ? [...CORE_COMPETITIONS, ...EXPANDED_COMPETITIONS]
    : CORE_COMPETITIONS;

  const results = await Promise.all([
    ...espnList.map((config) => fetchCompetition(config, date)),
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
  const board = {
    events,
    failedCompetitions,
    status,
    generatedAt: new Date().toISOString(),
  };
  const ttl = events.some((e) => e.phase === "in") ? 20_000 : 60_000;
  cache.set(cacheKey, { expires: Date.now() + ttl, board });
  return board;
}

export async function loadMultiSportStandings(
  sport: OtherSport,
  espnSport: string,
  slug: string
): Promise<MultiSportStandings> {
  const key = `${espnSport}:${slug}`;
  const hit = standingsCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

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

  try {
    const response = await fetch(
      `https://site.api.espn.com/apis/v2/sports/${espnSport}/${slug}/standings`,
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(9000) }
    );
    if (!response.ok) return fallback;
    const raw = (await response.json()) as Record<string, any>;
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
    standingsCache.set(key, { expires: Date.now() + 180_000, value });
    return value;
  } catch {
    return fallback;
  }
}

export async function loadMultiSportEventSummary(
  espnSport: string,
  slug: string,
  eventId: string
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

  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${slug}/summary?event=${encodeURIComponent(eventId)}`;
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) return empty;
    const raw = (await response.json()) as Record<string, any>;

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
              label: String(s.label ?? s.displayName ?? k),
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
          status: String(i.status ?? "Dúvida"),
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
    summaryCache.set(key, { expires: Date.now() + 90_000, value });
    return value;
  } catch {
    return empty;
  }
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
    competitions: ["NHL · Classificações, boxscore e odds"],
    status: "Ligado",
  },
  {
    sport: "Basebol",
    competitions: ["MLB · Classificações, parciais e líderes"],
    status: "Ligado",
  },
  {
    sport: "Futebol Americano",
    competitions: ["NFL", "NCAA Football · Matchup predictor e odds"],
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
