import {
  calculateLiveForecast,
  type LineupPlayer,
  type MatchDetail,
  type MatchView,
  type TeamLineup,
} from "./football.ts";
import { buildFixtureTelemetryProfile } from "./historical-team-stats.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import {
  fetchCompetitionTeams,
  fetchPlayerStatistics,
  fetchTeamSeasonStatistics,
  fetchTeamSquad,
  type PlayerStatistic,
  type SquadPlayer,
  type TeamSeasonMetric,
} from "./team-data.ts";

export type PropMarketCategory =
  | "Cantos"
  | "Remates enquadrados"
  | "Cartões"
  | "Jogador a marcar";

export type PropLineMarket = {
  id: string;
  category: PropMarketCategory;
  scope: "match" | "home" | "away" | "player";
  market: string;
  selection: string;
  line?: number;
  expectedValueMean: number;
  probability: number;
  fairOdds: number;
  basis: string;
  settledLive?: boolean;
  liveProgress?: {
    current: number;
    projectedTotal: number;
    minute: number;
  };
  playerInfo?: {
    playerId?: string;
    team: string;
    side: "home" | "away";
    position: string;
    starter: boolean;
    seasonGoals?: number;
    seasonApps?: number;
    scoredLive?: boolean;
  };
};

export type PropCategorySection = {
  available: boolean;
  sampleMatches: { home: number; away: number };
  expectedHome: number | null;
  expectedAway: number | null;
  expectedTotal: number | null;
  currentHome?: number;
  currentAway?: number;
  lines: PropLineMarket[];
  note: string;
};

export type GoalscorerSection = {
  available: boolean;
  source: "lineups-season" | "lineups-leaders" | "squad-season" | "indisponivel";
  homeTeamXg: number;
  awayTeamXg: number;
  players: PropLineMarket[];
  note: string;
};

export type MatchPropsForecast = {
  matchId: string;
  phase: MatchView["phase"];
  status: "completo" | "parcial" | "indisponivel";
  corners: PropCategorySection;
  shotsOnTarget: PropCategorySection;
  cards: PropCategorySection;
  goalscorers: GoalscorerSection;
  allHighlights: PropLineMarket[];
};

export type ScorerCandidateEvidence = {
  id: string;
  name: string;
  position: string;
  seasonGoals: number | null;
  seasonApps: number | null;
};

export type TeamTelemetryEvidence = {
  matchesSampled: number;
  cornersAvg: number | null;
  shotsOnTargetAvg: number | null;
  yellowCardsAvg: number | null;
};

export type MatchScorerAndTeamEvidence = {
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScorers: ScorerCandidateEvidence[];
  awayScorers: ScorerCandidateEvidence[];
  homeTelemetry: TeamTelemetryEvidence | null;
  awayTelemetry: TeamTelemetryEvidence | null;
  fetchedAt: string;
};

export type PropLeaderEntry = {
  side: "home" | "away";
  name: string;
  goals: number;
  appearances?: number | null;
};

export type BuildPropsInput = {
  match: MatchView;
  historicalResults?: HistoricalMatchResult[];
  adjustedXg?: { home: number; away: number } | null;
  lineups?: { home: TeamLineup | null; away: TeamLineup | null } | null;
  liveDetail?: MatchDetail | null;
  scorerLeaders?: PropLeaderEntry[] | null;
  standings?: {
    homeRank: number | null;
    awayRank: number | null;
  } | null;
  isDerby?: boolean;
  evidence?: MatchScorerAndTeamEvidence | null;
};

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Number(Math.max(0.01, Math.min(0.985, p)).toFixed(4));
}

function fairOddFromProb(p: number): number {
  const safe = Math.max(0.015, Math.min(0.985, p));
  return Number((1 / safe).toFixed(2));
}

export function poissonOver(lambda: number, line: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  const threshold = Math.floor(line) + 1;
  let term = Math.exp(-lambda);
  let cdf = term;
  for (let k = 1; k < threshold; k++) {
    term *= lambda / k;
    cdf += term;
  }
  return Math.max(0, Math.min(1, 1 - cdf));
}

export function poissonUnder(lambda: number, line: number): number {
  return Math.max(0, Math.min(1, 1 - poissonOver(lambda, line)));
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function teamNameMatches(a: string, b: string): boolean {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  return na.includes(nb) || nb.includes(na);
}

function parseStatNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = raw.trim().replace(",", ".").match(/^\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function readDetailPair(
  detail: MatchDetail | null | undefined,
  patterns: RegExp[]
): { home: number; away: number } | null {
  if (!detail?.statistics?.length) return null;
  for (const stat of detail.statistics) {
    if (patterns.some((re) => re.test(stat.name))) {
      const h = parseStatNumber(stat.home);
      const a = parseStatNumber(stat.away);
      if (h !== null && a !== null) return { home: h, away: a };
    }
  }
  return null;
}

function parseLiveClockMinute(detailText: string): number {
  if (/\b(?:HT|intervalo|half.?time)\b/i.test(detailText)) return 45;
  if (/\bFT\b/i.test(detailText)) return 90;
  const plus = detailText.match(/(\d{1,3})\s*\+\s*(\d{1,2})/);
  if (plus) return Math.min(120, Number(plus[1]) + Number(plus[2]) * 0.5);
  const m = detailText.match(/(\d{1,3})/);
  return m ? Math.max(1, Math.min(95, Number(m[1]))) : 30;
}

function shrinkRate(sampleAvg: number, sampleN: number, leagueTeamPrior: number, priorStrength = 3): number {
  const n = Math.max(0, sampleN);
  return (sampleAvg * n + leagueTeamPrior * priorStrength) / (n + priorStrength);
}

function isGoalkeeperPosition(position: string): boolean {
  const p = normalizeText(position);
  return (
    p === "g" ||
    p === "gk" ||
    p.includes("goalkeeper") ||
    p.includes("guarda-redes") ||
    p.includes("guarda redes") ||
    p.includes("keeper")
  );
}

function positionScoreWeight(position: string): number {
  const p = normalizeText(position);
  if (isGoalkeeperPosition(p)) return 0.01;
  if (
    p === "f" ||
    p === "fw" ||
    p === "st" ||
    p === "cf" ||
    p === "lw" ||
    p === "rw" ||
    p === "lf" ||
    p === "rf" ||
    p === "ss" ||
    p.includes("forward") ||
    p.includes("striker") ||
    p.includes("attacker") ||
    p.includes("avan")
  ) {
    return 1.0;
  }
  if (
    p === "m" ||
    p === "mf" ||
    p === "am" ||
    p === "cam" ||
    p === "cm" ||
    p === "lm" ||
    p === "rm" ||
    p === "dm" ||
    p.includes("midfield") ||
    p.includes("medi") ||
    p.includes("médio")
  ) {
    return 0.42;
  }
  if (
    p === "d" ||
    p === "df" ||
    p === "cb" ||
    p === "lb" ||
    p === "rb" ||
    p === "wb" ||
    p === "lwb" ||
    p === "rwb" ||
    p.includes("defend") ||
    p.includes("back") ||
    p.includes("defes")
  ) {
    return 0.14;
  }
  return 0.32;
}

function buildTotalTeamLines(args: {
  category: "Cantos" | "Remates enquadrados" | "Cartões";
  prefix: string;
  noun: string;
  match: MatchView;
  expectedHome: number;
  expectedAway: number;
  totalLines: number[];
  homeTeamLine: number;
  awayTeamLine: number;
  basis: string;
  isLive: boolean;
  minute: number;
  currentHome?: number;
  currentAway?: number;
}): PropLineMarket[] {
  const {
    category,
    prefix,
    noun,
    match,
    expectedHome,
    expectedAway,
    totalLines,
    homeTeamLine,
    awayTeamLine,
    basis,
    isLive,
    minute,
    currentHome = 0,
    currentAway = 0,
  } = args;

  const expectedTotal = Math.max(0.05, expectedHome + expectedAway);
  const currentTotal = currentHome + currentAway;
  const remTotalLambda = Math.max(0.05, expectedTotal - currentTotal);
  const remHomeLambda = Math.max(0.02, expectedHome - currentHome);
  const remAwayLambda = Math.max(0.02, expectedAway - currentAway);
  const out: PropLineMarket[] = [];

  for (const line of totalLines) {
    const lineLabel = line.toFixed(1).replace(".", ",");
    const alreadyOver = isLive && currentTotal >= Math.floor(line) + 1;
    const needed = Math.max(0, Math.floor(line) + 1 - currentTotal);
    const pOver = alreadyOver
      ? 1
      : isLive
        ? poissonOver(remTotalLambda, Math.max(0, needed - 0.5))
        : poissonOver(expectedTotal, line);
    const pUnder = 1 - pOver;

    if (!alreadyOver && pOver >= 0.08 && pOver <= 0.96) {
      const prob = clampProb(pOver);
      out.push({
        id: `${prefix}-over-${line}`,
        category,
        scope: "match",
        market: `${prefix} Over ${lineLabel}`,
        selection: `Mais de ${lineLabel} ${noun}`,
        line,
        expectedValueMean: Number(expectedTotal.toFixed(2)),
        probability: prob,
        fairOdds: fairOddFromProb(prob),
        basis,
        ...(isLive
          ? {
              liveProgress: {
                current: currentTotal,
                projectedTotal: Number(expectedTotal.toFixed(2)),
                minute,
              },
            }
          : {}),
      });
    }

    if (!alreadyOver && pUnder >= 0.08 && pUnder <= 0.96) {
      const prob = clampProb(pUnder);
      out.push({
        id: `${prefix}-under-${line}`,
        category,
        scope: "match",
        market: `${prefix} Under ${lineLabel}`,
        selection: `Menos de ${lineLabel} ${noun}`,
        line,
        expectedValueMean: Number(expectedTotal.toFixed(2)),
        probability: prob,
        fairOdds: fairOddFromProb(prob),
        basis,
        ...(isLive
          ? {
              liveProgress: {
                current: currentTotal,
                projectedTotal: Number(expectedTotal.toFixed(2)),
                minute,
              },
            }
          : {}),
      });
    }
  }

  const homeLabel = homeTeamLine.toFixed(1).replace(".", ",");
  const homeSettled = isLive && currentHome >= Math.floor(homeTeamLine) + 1;
  if (!homeSettled) {
    const neededH = Math.max(0, Math.floor(homeTeamLine) + 1 - currentHome);
    const pHome = isLive
      ? poissonOver(remHomeLambda, Math.max(0, neededH - 0.5))
      : poissonOver(expectedHome, homeTeamLine);
    if (pHome >= 0.14 && pHome <= 0.95) {
      const prob = clampProb(pHome);
      out.push({
        id: `${prefix}-home-over-${homeTeamLine}`,
        category,
        scope: "home",
        market: `Casa ${prefix} Over ${homeLabel}`,
        selection: `${match.home} +${homeLabel} ${noun}`,
        line: homeTeamLine,
        expectedValueMean: Number(expectedHome.toFixed(2)),
        probability: prob,
        fairOdds: fairOddFromProb(prob),
        basis,
        ...(isLive
          ? {
              liveProgress: {
                current: currentHome,
                projectedTotal: Number(expectedHome.toFixed(2)),
                minute,
              },
            }
          : {}),
      });
    }
  }

  const awayLabel = awayTeamLine.toFixed(1).replace(".", ",");
  const awaySettled = isLive && currentAway >= Math.floor(awayTeamLine) + 1;
  if (!awaySettled) {
    const neededA = Math.max(0, Math.floor(awayTeamLine) + 1 - currentAway);
    const pAway = isLive
      ? poissonOver(remAwayLambda, Math.max(0, neededA - 0.5))
      : poissonOver(expectedAway, awayTeamLine);
    if (pAway >= 0.14 && pAway <= 0.95) {
      const prob = clampProb(pAway);
      out.push({
        id: `${prefix}-away-over-${awayTeamLine}`,
        category,
        scope: "away",
        market: `Fora ${prefix} Over ${awayLabel}`,
        selection: `${match.away} +${awayLabel} ${noun}`,
        line: awayTeamLine,
        expectedValueMean: Number(expectedAway.toFixed(2)),
        probability: prob,
        fairOdds: fairOddFromProb(prob),
        basis,
        ...(isLive
          ? {
              liveProgress: {
                current: currentAway,
                projectedTotal: Number(expectedAway.toFixed(2)),
                minute,
              },
            }
          : {}),
      });
    }
  }

  return out;
}

function extractGoalsAppsFromStats(stats: PlayerStatistic[]): { goals: number | null; apps: number | null } {
  let goals: number | null = null;
  let apps: number | null = null;
  for (const s of stats) {
    const name = normalizeText(s.name);
    const val = parseStatNumber(s.value);
    if (val === null) continue;
    if (
      goals === null &&
      (name === "totalgoals" || name === "goals" || name === "g" || name.includes("golos"))
    ) {
      goals = Math.round(val);
    } else if (
      apps === null &&
      (name === "appearances" || name === "gamesplayed" || name === "gp" || name.includes("jogos") || name === "matchesplayed")
    ) {
      apps = Math.round(val);
    }
  }
  return { goals, apps };
}

function parseTeamTelemetryFromMetrics(
  items: TeamSeasonMetric[],
  matchesSampled: number
): TeamTelemetryEvidence | null {
  if (!items.length || matchesSampled <= 0) return null;
  const pick = (patterns: RegExp[]): number | null => {
    for (const item of items) {
      if (patterns.some((re) => re.test(item.name))) {
        return Number.isFinite(item.average) ? item.average : null;
      }
    }
    return null;
  };
  const cornersAvg = pick([/corner|canto/i]);
  const shotsOnTargetAvg = pick([/shots?\s*on\s*(?:target|goal)|remates?\s*enquadrados?/i]);
  const yellowCardsAvg = pick([/yellow\s*card|cart[ãa]o.*amarel/i]);
  if (cornersAvg === null && shotsOnTargetAvg === null && yellowCardsAvg === null) return null;
  return {
    matchesSampled,
    cornersAvg,
    shotsOnTargetAvg,
    yellowCardsAvg,
  };
}

type EvidenceCacheEntry = {
  expiresAt: number;
  data: MatchScorerAndTeamEvidence;
};
const evidenceCache = new Map<string, EvidenceCacheEntry>();
const evidenceInflight = new Map<string, Promise<MatchScorerAndTeamEvidence>>();
const EVIDENCE_TTL_MS = 15 * 60_000;

async function collectTeamEvidence(
  leagueId: string,
  teamId: string
): Promise<{ scorers: ScorerCandidateEvidence[]; telemetry: TeamTelemetryEvidence | null }> {
  const [squadRes, teamStatsRes] = await Promise.all([
    fetchTeamSquad(leagueId, teamId).catch(() => ({ items: [] as SquadPlayer[], source: "", warning: null })),
    fetchTeamSeasonStatistics(leagueId, teamId, new Date().getUTCFullYear(), 8).catch(() => ({
      items: [] as TeamSeasonMetric[],
      matchesSampled: 0,
      season: new Date().getUTCFullYear(),
      source: "",
      warning: null,
    })),
  ]);

  const attackingCandidates = squadRes.items
    .filter((p) => !isGoalkeeperPosition(p.position))
    .sort((a, b) => positionScoreWeight(b.position) - positionScoreWeight(a.position))
    .slice(0, 6);

  const scorers: ScorerCandidateEvidence[] = [];
  await Promise.all(
    attackingCandidates.map(async (player) => {
      let goals: number | null = null;
      let apps: number | null = null;
      try {
        const stats = await fetchPlayerStatistics(leagueId, player.id);
        const extracted = extractGoalsAppsFromStats(stats.items);
        goals = extracted.goals;
        apps = extracted.apps;
      } catch {
        // Individual player stats can be unavailable on some ESPN divisions
      }
      scorers.push({
        id: player.id,
        name: player.name,
        position: player.position,
        seasonGoals: goals,
        seasonApps: apps,
      });
    })
  );

  scorers.sort((a, b) => {
    const ga = a.seasonGoals ?? -1;
    const gb = b.seasonGoals ?? -1;
    if (gb !== ga) return gb - ga;
    return positionScoreWeight(b.position) - positionScoreWeight(a.position);
  });

  const telemetry = parseTeamTelemetryFromMetrics(teamStatsRes.items, teamStatsRes.matchesSampled);
  return { scorers, telemetry };
}

/**
 * Fetches real ESPN squad goalscorer statistics & recent team corners/SoT/cards averages
 * for a match (cached 15 min per fixture to avoid repeated network bursts).
 */
export async function loadMatchScorerAndTeamEvidence(
  leagueId: string,
  homeName: string,
  awayName: string
): Promise<MatchScorerAndTeamEvidence> {
  const key = `${leagueId}::${normalizeText(homeName)}::${normalizeText(awayName)}`;
  const cached = evidenceCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const inflight = evidenceInflight.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<MatchScorerAndTeamEvidence> => {
    try {
      const teamsRes = await fetchCompetitionTeams(leagueId);
      const findTeam = (name: string) =>
        teamsRes.items.find((t) => teamNameMatches(t.name, name) || teamNameMatches(t.location, name)) ?? null;
      const homeTeam = findTeam(homeName);
      const awayTeam = findTeam(awayName);

      const [homeData, awayData] = await Promise.all([
        homeTeam ? collectTeamEvidence(leagueId, homeTeam.id) : Promise.resolve({ scorers: [], telemetry: null }),
        awayTeam ? collectTeamEvidence(leagueId, awayTeam.id) : Promise.resolve({ scorers: [], telemetry: null }),
      ]);

      const data: MatchScorerAndTeamEvidence = {
        homeTeamId: homeTeam?.id ?? null,
        awayTeamId: awayTeam?.id ?? null,
        homeScorers: homeData.scorers,
        awayScorers: awayData.scorers,
        homeTelemetry: homeData.telemetry,
        awayTelemetry: awayData.telemetry,
        fetchedAt: new Date().toISOString(),
      };
      evidenceCache.set(key, { expiresAt: Date.now() + EVIDENCE_TTL_MS, data });
      return data;
    } catch {
      return {
        homeTeamId: null,
        awayTeamId: null,
        homeScorers: [],
        awayScorers: [],
        homeTelemetry: null,
        awayTelemetry: null,
        fetchedAt: new Date().toISOString(),
      };
    } finally {
      evidenceInflight.delete(key);
    }
  })();

  evidenceInflight.set(key, task);
  return task;
}

function buildGoalscorerSection(input: BuildPropsInput, remHomeXg: number, remAwayXg: number): GoalscorerSection {
  const { match, lineups, liveDetail, scorerLeaders, evidence } = input;
  const isLive = match.phase === "in";
  const effectiveLineups = liveDetail?.lineups?.home || liveDetail?.lineups?.away
    ? liveDetail.lineups
    : lineups ?? null;

  const leaderBySide = {
    home: new Map<string, PropLeaderEntry>(),
    away: new Map<string, PropLeaderEntry>(),
  };
  for (const entry of scorerLeaders ?? []) {
    leaderBySide[entry.side].set(normalizeText(entry.name), entry);
  }

  const evidenceBySide = {
    home: new Map<string, ScorerCandidateEvidence>(),
    away: new Map<string, ScorerCandidateEvidence>(),
  };
  for (const p of evidence?.homeScorers ?? []) {
    evidenceBySide.home.set(normalizeText(p.name), p);
  }
  for (const p of evidence?.awayScorers ?? []) {
    evidenceBySide.away.set(normalizeText(p.name), p);
  }

  const buildSideScorers = (
    side: "home" | "away",
    teamName: string,
    teamXg: number,
    lineup: TeamLineup | null,
    squadEvidence: ScorerCandidateEvidence[]
  ): { players: PropLineMarket[]; usedLineup: boolean; usedSeason: boolean } => {
    const safeXg = Math.max(0.05, teamXg);
    const hasLineup = Boolean(lineup && lineup.starters.length >= 7);

    type RawPlayer = {
      id: string;
      name: string;
      position: string;
      starter: boolean;
      subbedOut: boolean;
      goalsScoredLive: number;
      seasonGoals: number | null;
      seasonApps: number | null;
      weight: number;
    };

    const rawList: RawPlayer[] = [];

    if (hasLineup && lineup) {
      const lineupPool: LineupPlayer[] = [
        ...lineup.starters,
        ...lineup.substitutes.slice(0, 6),
      ];
      for (const p of lineupPool) {
        if (isLive && p.subbedOut) continue;
        const nName = normalizeText(p.name);
        const ev = evidenceBySide[side].get(nName);
        const ld = leaderBySide[side].get(nName);
        const pos = p.position || ev?.position || "";
        if (isGoalkeeperPosition(pos) && !(ev?.seasonGoals && ev.seasonGoals > 0) && !ld) continue;

        const seasonGoals = ev?.seasonGoals ?? (ld ? ld.goals : null);
        const seasonApps = ev?.seasonApps ?? ld?.appearances ?? null;
        const posW = positionScoreWeight(pos);
        const empiricalRate =
          seasonGoals !== null && seasonApps && seasonApps > 0
            ? Math.min(1.1, seasonGoals / Math.max(1, seasonApps))
            : seasonGoals !== null && seasonGoals > 0
              ? Math.min(0.9, seasonGoals / 14)
              : null;
        const starterMult = p.starter ? 1.0 : p.subbedIn ? 0.65 : 0.34;
        const blendedRate =
          empiricalRate !== null
            ? empiricalRate * 0.72 + posW * 0.34 * 0.28
            : posW * 0.36;

        rawList.push({
          id: p.id || `${side}-${nName}`,
          name: p.name,
          position: pos || "Jogador",
          starter: p.starter || p.subbedIn,
          subbedOut: p.subbedOut,
          goalsScoredLive: p.goals ?? 0,
          seasonGoals,
          seasonApps,
          weight: Math.max(0.03, blendedRate * starterMult),
        });
      }
    } else if (squadEvidence.length > 0 || leaderBySide[side].size > 0) {
      const mergedMap = new Map<string, RawPlayer>();
      for (const p of squadEvidence) {
        if (isGoalkeeperPosition(p.position) && !(p.seasonGoals && p.seasonGoals > 0)) continue;
        const nName = normalizeText(p.name);
        const ld = leaderBySide[side].get(nName);
        const seasonGoals = p.seasonGoals ?? ld?.goals ?? null;
        const seasonApps = p.seasonApps ?? ld?.appearances ?? null;
        const posW = positionScoreWeight(p.position);
        const empiricalRate =
          seasonGoals !== null && seasonApps && seasonApps > 0
            ? Math.min(1.1, seasonGoals / Math.max(1, seasonApps))
            : seasonGoals !== null && seasonGoals > 0
              ? Math.min(0.9, seasonGoals / 14)
              : null;
        const blendedRate =
          empiricalRate !== null
            ? empiricalRate * 0.75 + posW * 0.32 * 0.25
            : posW * 0.34;

        mergedMap.set(nName, {
          id: p.id || `${side}-${nName}`,
          name: p.name,
          position: p.position || "Avançado/Médio",
          starter: true,
          subbedOut: false,
          goalsScoredLive: 0,
          seasonGoals,
          seasonApps,
          weight: Math.max(0.04, blendedRate),
        });
      }
      for (const [nName, ld] of leaderBySide[side].entries()) {
        if (mergedMap.has(nName)) continue;
        const empiricalRate = Math.min(0.95, Math.max(0.18, ld.goals / Math.max(4, ld.appearances ?? 14)));
        mergedMap.set(nName, {
          id: `${side}-leader-${nName}`,
          name: ld.name,
          position: "Líder ESPN",
          starter: true,
          subbedOut: false,
          goalsScoredLive: 0,
          seasonGoals: ld.goals,
          seasonApps: ld.appearances ?? null,
          weight: empiricalRate,
        });
      }
      rawList.push(...mergedMap.values());
    }

    if (!rawList.length) {
      return { players: [], usedLineup: false, usedSeason: false };
    }

    const totalWeight = rawList.reduce((sum, p) => sum + p.weight, 0) || 1;
    // If full XI isn't confirmed, allocate conservative ~76% of team xG across top squad attackers so teammate goals aren't over-assigned
    const teamCoverage = hasLineup ? 0.96 : Math.min(0.82, 0.42 + rawList.length * 0.06);
    const allocatableXg = safeXg * teamCoverage;

    const topPlayers = rawList
      .map((p) => {
        const lambda = allocatableXg * (p.weight / totalWeight);
        const alreadyScored = isLive && p.goalsScoredLive >= 1;
        const prob = alreadyScored ? 1 : clampProb(1 - Math.exp(-lambda));
        const basisParts = [
          hasLineup ? (p.starter ? "11 inicial" : "Suplente") : "Plantel ESPN",
          ...(p.seasonGoals !== null
            ? [`${p.seasonGoals}g${p.seasonApps ? `/${p.seasonApps}j` : " época"}`]
            : []),
          `xG ind. ${lambda.toFixed(2)}`,
        ];
        return {
          id: `scorer-${side}-${p.id}`,
          category: "Jogador a marcar" as const,
          scope: "player" as const,
          market: `Jogador a marcar: ${p.name}`,
          selection: `${p.name} marca (${teamName})`,
          expectedValueMean: Number(lambda.toFixed(3)),
          probability: prob,
          fairOdds: alreadyScored ? 1.0 : fairOddFromProb(prob),
          basis: basisParts.join(" · "),
          settledLive: alreadyScored,
          playerInfo: {
            playerId: p.id,
            team: teamName,
            side,
            position: p.position,
            starter: p.starter,
            ...(p.seasonGoals !== null ? { seasonGoals: p.seasonGoals } : {}),
            ...(p.seasonApps !== null ? { seasonApps: p.seasonApps } : {}),
            ...(alreadyScored ? { scoredLive: true } : {}),
          },
        } satisfies PropLineMarket;
      })
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 4);

    const usedSeason = rawList.some((p) => p.seasonGoals !== null) || leaderBySide[side].size > 0;
    return { players: topPlayers, usedLineup: hasLineup, usedSeason };
  };

  const homeSide = buildSideScorers(
    "home",
    match.home,
    remHomeXg,
    effectiveLineups?.home ?? null,
    evidence?.homeScorers ?? []
  );
  const awaySide = buildSideScorers(
    "away",
    match.away,
    remAwayXg,
    effectiveLineups?.away ?? null,
    evidence?.awayScorers ?? []
  );

  const combined = [...homeSide.players, ...awaySide.players].sort(
    (a, b) => Number(Boolean(a.settledLive)) - Number(Boolean(b.settledLive)) || b.probability - a.probability
  );

  if (!combined.length) {
    return {
      available: false,
      source: "indisponivel",
      homeTeamXg: Number(remHomeXg.toFixed(2)),
      awayTeamXg: Number(remAwayXg.toFixed(2)),
      players: [],
      note: "Onzes e marcadores de plantel ESPN ainda indisponíveis — abre o Raio-X ou aguarda convocatória.",
    };
  }

  const usedAnyLineup = homeSide.usedLineup || awaySide.usedLineup;
  const usedAnySeason = homeSide.usedSeason || awaySide.usedSeason;
  const source: GoalscorerSection["source"] = usedAnyLineup
    ? usedAnySeason
      ? "lineups-season"
      : "lineups-leaders"
    : "squad-season";

  return {
    available: true,
    source,
    homeTeamXg: Number(remHomeXg.toFixed(2)),
    awayTeamXg: Number(remAwayXg.toFixed(2)),
    players: combined,
    note:
      source === "lineups-season"
        ? "Calculado com 11 iniciais oficiais + taxa real de golos ESPN da época."
        : source === "lineups-leaders"
          ? "Calculado com 11 iniciais oficiais e partilha posicional do xG da equipa."
          : "Calculado com plantel e golos individuais reais ESPN (pré-onzes).",
  };
}

export function buildMatchPropsForecast(input: BuildPropsInput): MatchPropsForecast {
  const { match, historicalResults = [], adjustedXg, liveDetail, evidence, standings, isDerby } = input;
  const isLive = match.phase === "in";
  const minute = isLive ? parseLiveClockMinute(match.detail) : 0;

  let effHomeXg = adjustedXg?.home ?? match.homeXg;
  let effAwayXg = adjustedXg?.away ?? match.awayXg;
  if (isLive) {
    const fc = calculateLiveForecast(match, liveDetail?.statistics, liveDetail?.timeline, liveDetail?.lineups);
    if (fc) {
      effHomeXg = fc.remainingXg.home;
      effAwayXg = fc.remainingXg.away;
    }
  }

  const telProfile = buildFixtureTelemetryProfile(historicalResults, {
    leagueId: match.leagueId,
    home: match.home,
    away: match.away,
    kickoff: match.kickoff,
  });

  const liveCorners = isLive
    ? readDetailPair(liveDetail, [/^cantos$/i, /corner/i])
    : null;
  const liveSot = isLive
    ? readDetailPair(liveDetail, [/^remates enquadrados$/i, /shots?\s*on\s*(?:target|goal)/i])
    : null;
  const liveYellows = isLive
    ? readDetailPair(liveDetail, [/^cart[õo]es amarelos$/i, /yellow\s*cards?/i])
    : null;

  const minHistSample = 2;
  const remFraction = isLive ? Math.max(0.06, Math.min(1, (92 - minute) / 90)) : 1;

  // ── 1. CANTOS (Corners) ──────────────────────────────────────────────────
  let cornersSection: PropCategorySection;
  const hasHistCorners =
    telProfile.cornerSample.home >= minHistSample &&
    telProfile.cornerSample.away >= minHistSample &&
    telProfile.homeCornersFor !== null &&
    telProfile.homeCornersAgainst !== null &&
    telProfile.awayCornersFor !== null &&
    telProfile.awayCornersAgainst !== null;
  const hasTeamSeasonCorners =
    evidence?.homeTelemetry?.cornersAvg !== null &&
    evidence?.homeTelemetry?.cornersAvg !== undefined &&
    evidence?.awayTelemetry?.cornersAvg !== null &&
    evidence?.awayTelemetry?.cornersAvg !== undefined;

  if (hasHistCorners || hasTeamSeasonCorners || liveCorners) {
    const lgHalf = (telProfile.leagueAvgCorners ?? 9.5) / 2;
    let preHomeC = lgHalf;
    let preAwayC = lgHalf;
    let basis = "Telemetria histórica ESPN";
    let sample = telProfile.cornerSample;

    if (hasHistCorners) {
      const hFor = shrinkRate(telProfile.homeCornersFor!, telProfile.cornerSample.home, lgHalf, 3);
      const hAg = shrinkRate(telProfile.homeCornersAgainst!, telProfile.cornerSample.home, lgHalf, 3);
      const aFor = shrinkRate(telProfile.awayCornersFor!, telProfile.cornerSample.away, lgHalf, 3);
      const aAg = shrinkRate(telProfile.awayCornersAgainst!, telProfile.cornerSample.away, lgHalf, 3);
      preHomeC = ((hFor + aAg) / 2) * 1.05;
      preAwayC = ((aFor + hAg) / 2) * 0.95;
      basis = `Histórico ESPN (${sample.home}j / ${sample.away}j)`;
    } else if (hasTeamSeasonCorners) {
      const hAvg = evidence!.homeTelemetry!.cornersAvg!;
      const aAvg = evidence!.awayTelemetry!.cornersAvg!;
      preHomeC = shrinkRate(hAvg, evidence!.homeTelemetry!.matchesSampled, 4.8, 3) * 1.05;
      preAwayC = shrinkRate(aAvg, evidence!.awayTelemetry!.matchesSampled, 4.6, 3) * 0.95;
      sample = {
        home: evidence!.homeTelemetry!.matchesSampled,
        away: evidence!.awayTelemetry!.matchesSampled,
      };
      basis = `Média época ESPN (${sample.home}j / ${sample.away}j)`;
    }

    let expHomeC = preHomeC;
    let expAwayC = preAwayC;
    if (isLive && liveCorners) {
      const elapsedFactor = Math.max(12, minute);
      const obsTotalRate = (liveCorners.home + liveCorners.away) * (90 / elapsedFactor);
      const obsHomeRate = liveCorners.home * (90 / elapsedFactor);
      const obsAwayRate = liveCorners.away * (90 / elapsedFactor);
      const liveW = minute / (minute + 28);
      const blendedHome90 =
        hasHistCorners || hasTeamSeasonCorners
          ? preHomeC * (1 - liveW) + obsHomeRate * liveW
          : Math.max(2.2, Math.min(10, obsHomeRate * 0.72 + lgHalf * 0.28));
      const blendedAway90 =
        hasHistCorners || hasTeamSeasonCorners
          ? preAwayC * (1 - liveW) + obsAwayRate * liveW
          : Math.max(2.0, Math.min(10, obsAwayRate * 0.72 + lgHalf * 0.28));
      expHomeC = liveCorners.home + Math.max(0.25, blendedHome90 * remFraction);
      expAwayC = liveCorners.away + Math.max(0.25, blendedAway90 * remFraction);
      void obsTotalRate;
      basis = `Direto min ${Math.round(minute)}' (${liveCorners.home}–${liveCorners.away}) + ritmo`;
    }

    const lines = buildTotalTeamLines({
      category: "Cantos",
      prefix: "Cantos",
      noun: "cantos",
      match,
      expectedHome: expHomeC,
      expectedAway: expAwayC,
      totalLines: [7.5, 8.5, 9.5, 10.5],
      homeTeamLine: 4.5,
      awayTeamLine: 3.5,
      basis,
      isLive,
      minute: Math.round(minute),
      currentHome: liveCorners?.home ?? 0,
      currentAway: liveCorners?.away ?? 0,
    });

    cornersSection = {
      available: lines.length > 0,
      sampleMatches: sample,
      expectedHome: Number(expHomeC.toFixed(2)),
      expectedAway: Number(expAwayC.toFixed(2)),
      expectedTotal: Number((expHomeC + expAwayC).toFixed(2)),
      ...(liveCorners ? { currentHome: liveCorners.home, currentAway: liveCorners.away } : {}),
      lines,
      note: basis,
    };
  } else {
    cornersSection = {
      available: false,
      sampleMatches: telProfile.cornerSample,
      expectedHome: null,
      expectedAway: null,
      expectedTotal: null,
      lines: [],
      note: "Sem amostra suficiente de cantos ESPN — clica 'Cantos, remates e cartões' ou abre o Raio-X.",
    };
  }

  // ── 2. REMATES ENQUADRADOS (Shots on Target) ────────────────────────────
  let sotSection: PropCategorySection;
  const hasHistSot =
    telProfile.sotSample.home >= minHistSample &&
    telProfile.sotSample.away >= minHistSample &&
    telProfile.homeSotFor !== null &&
    telProfile.homeSotAgainst !== null &&
    telProfile.awaySotFor !== null &&
    telProfile.awaySotAgainst !== null;
  const hasTeamSeasonSot =
    evidence?.homeTelemetry?.shotsOnTargetAvg !== null &&
    evidence?.homeTelemetry?.shotsOnTargetAvg !== undefined &&
    evidence?.awayTelemetry?.shotsOnTargetAvg !== null &&
    evidence?.awayTelemetry?.shotsOnTargetAvg !== undefined;

  if (hasHistSot || hasTeamSeasonSot || liveSot) {
    const lgHalfSot = (telProfile.leagueAvgSot ?? 8.4) / 2;
    let preHomeS = lgHalfSot;
    let preAwayS = lgHalfSot;
    let basis = "Remates enquadrados ESPN";
    let sample = telProfile.sotSample;

    if (hasHistSot) {
      const hFor = shrinkRate(telProfile.homeSotFor!, telProfile.sotSample.home, lgHalfSot, 3);
      const hAg = shrinkRate(telProfile.homeSotAgainst!, telProfile.sotSample.home, lgHalfSot, 3);
      const aFor = shrinkRate(telProfile.awaySotFor!, telProfile.sotSample.away, lgHalfSot, 3);
      const aAg = shrinkRate(telProfile.awaySotAgainst!, telProfile.sotSample.away, lgHalfSot, 3);
      preHomeS = ((hFor + aAg) / 2) * 1.04;
      preAwayS = ((aFor + hAg) / 2) * 0.96;
      basis = `Histórico ESPN (${sample.home}j / ${sample.away}j)`;
    } else if (hasTeamSeasonSot) {
      preHomeS = shrinkRate(evidence!.homeTelemetry!.shotsOnTargetAvg!, evidence!.homeTelemetry!.matchesSampled, 4.3, 3);
      preAwayS = shrinkRate(evidence!.awayTelemetry!.shotsOnTargetAvg!, evidence!.awayTelemetry!.matchesSampled, 3.9, 3);
      sample = {
        home: evidence!.homeTelemetry!.matchesSampled,
        away: evidence!.awayTelemetry!.matchesSampled,
      };
      basis = `Média época ESPN (${sample.home}j / ${sample.away}j)`;
    }

    let expHomeS = preHomeS;
    let expAwayS = preAwayS;
    if (isLive && liveSot) {
      const elapsedFactor = Math.max(12, minute);
      const obsHome90 = liveSot.home * (90 / elapsedFactor);
      const obsAway90 = liveSot.away * (90 / elapsedFactor);
      const liveW = minute / (minute + 26);
      const blendedH =
        hasHistSot || hasTeamSeasonSot
          ? preHomeS * (1 - liveW) + obsHome90 * liveW
          : Math.max(1.8, Math.min(9.5, obsHome90 * 0.7 + lgHalfSot * 0.3));
      const blendedA =
        hasHistSot || hasTeamSeasonSot
          ? preAwayS * (1 - liveW) + obsAway90 * liveW
          : Math.max(1.5, Math.min(9.5, obsAway90 * 0.7 + lgHalfSot * 0.3));
      expHomeS = liveSot.home + Math.max(0.2, blendedH * remFraction);
      expAwayS = liveSot.away + Math.max(0.2, blendedA * remFraction);
      basis = `Direto min ${Math.round(minute)}' (${liveSot.home}–${liveSot.away}) + ritmo`;
    }

    const lines = buildTotalTeamLines({
      category: "Remates enquadrados",
      prefix: "Remates Enq.",
      noun: "rem. enquadrados",
      match,
      expectedHome: expHomeS,
      expectedAway: expAwayS,
      totalLines: [6.5, 7.5, 8.5, 9.5],
      homeTeamLine: 3.5,
      awayTeamLine: 2.5,
      basis,
      isLive,
      minute: Math.round(minute),
      currentHome: liveSot?.home ?? 0,
      currentAway: liveSot?.away ?? 0,
    });

    sotSection = {
      available: lines.length > 0,
      sampleMatches: sample,
      expectedHome: Number(expHomeS.toFixed(2)),
      expectedAway: Number(expAwayS.toFixed(2)),
      expectedTotal: Number((expHomeS + expAwayS).toFixed(2)),
      ...(liveSot ? { currentHome: liveSot.home, currentAway: liveSot.away } : {}),
      lines,
      note: basis,
    };
  } else {
    sotSection = {
      available: false,
      sampleMatches: telProfile.sotSample,
      expectedHome: null,
      expectedAway: null,
      expectedTotal: null,
      lines: [],
      note: "Sem amostra ESPN de remates enquadrados — sincroniza estatísticas ou abre o Raio-X.",
    };
  }

  // ── 3. CARTÕES (Yellow Cards) ────────────────────────────────────────────
  let cardsSection: PropCategorySection;
  const hasHistCards =
    telProfile.cardSample.home >= minHistSample &&
    telProfile.cardSample.away >= minHistSample &&
    telProfile.homeYellowAvg !== null &&
    telProfile.awayYellowAvg !== null;
  const hasTeamSeasonCards =
    evidence?.homeTelemetry?.yellowCardsAvg !== null &&
    evidence?.homeTelemetry?.yellowCardsAvg !== undefined &&
    evidence?.awayTelemetry?.yellowCardsAvg !== null &&
    evidence?.awayTelemetry?.yellowCardsAvg !== undefined;

  if (hasHistCards || hasTeamSeasonCards || liveYellows) {
    const lgTeamY = (telProfile.leagueAvgYellows ?? 4.1) / 2;
    const rankTension =
      standings?.homeRank && standings?.awayRank && Math.abs(standings.homeRank - standings.awayRank) <= 4
        ? 0.14
        : 0;
    const derbyBoost = isDerby ? 0.28 : 0;

    let preHomeY = lgTeamY + rankTension + derbyBoost;
    let preAwayY = lgTeamY + rankTension + derbyBoost;
    let basis = "Disciplina ESPN";
    let sample = telProfile.cardSample;

    if (hasHistCards) {
      preHomeY = shrinkRate(telProfile.homeYellowAvg!, telProfile.cardSample.home, lgTeamY, 3) + rankTension + derbyBoost;
      preAwayY = shrinkRate(telProfile.awayYellowAvg!, telProfile.cardSample.away, lgTeamY, 3) + rankTension + derbyBoost;
      basis = `Histórico ESPN (${sample.home}j / ${sample.away}j)${isDerby ? " + dérbi" : ""}`;
    } else if (hasTeamSeasonCards) {
      preHomeY =
        shrinkRate(evidence!.homeTelemetry!.yellowCardsAvg!, evidence!.homeTelemetry!.matchesSampled, 2.0, 3) +
        rankTension +
        derbyBoost;
      preAwayY =
        shrinkRate(evidence!.awayTelemetry!.yellowCardsAvg!, evidence!.awayTelemetry!.matchesSampled, 2.1, 3) +
        rankTension +
        derbyBoost;
      sample = {
        home: evidence!.homeTelemetry!.matchesSampled,
        away: evidence!.awayTelemetry!.matchesSampled,
      };
      basis = `Média época ESPN (${sample.home}j / ${sample.away}j)`;
    }

    let expHomeY = preHomeY;
    let expAwayY = preAwayY;
    if (isLive && liveYellows) {
      const elapsedFactor = Math.max(15, minute);
      const obsHome90 = liveYellows.home * (90 / elapsedFactor);
      const obsAway90 = liveYellows.away * (90 / elapsedFactor);
      const liveW = minute / (minute + 32);
      const scoreTightMult =
        match.homeScore !== null && match.awayScore !== null && Math.abs(match.homeScore - match.awayScore) <= 1 && minute >= 60
          ? 1.12
          : 1;
      const blendedH =
        (hasHistCards || hasTeamSeasonCards
          ? preHomeY * (1 - liveW) + obsHome90 * liveW
          : Math.max(1.1, Math.min(4.8, obsHome90 * 0.65 + lgTeamY * 0.35))) * scoreTightMult;
      const blendedA =
        (hasHistCards || hasTeamSeasonCards
          ? preAwayY * (1 - liveW) + obsAway90 * liveW
          : Math.max(1.2, Math.min(4.8, obsAway90 * 0.65 + lgTeamY * 0.35))) * scoreTightMult;
      // Cards cluster in second half: weight remaining fraction slightly higher in 2H
      const cardRemFrac = minute < 45 ? Math.max(0.55, remFraction * 1.12) : Math.max(0.08, remFraction * 1.18);
      expHomeY = liveYellows.home + Math.max(0.15, blendedH * cardRemFrac);
      expAwayY = liveYellows.away + Math.max(0.15, blendedA * cardRemFrac);
      basis = `Direto min ${Math.round(minute)}' (${liveYellows.home}–${liveYellows.away}) + tensão`;
    }

    const lines = buildTotalTeamLines({
      category: "Cartões",
      prefix: "Cartões",
      noun: "cartões amarelos",
      match,
      expectedHome: expHomeY,
      expectedAway: expAwayY,
      totalLines: [2.5, 3.5, 4.5, 5.5],
      homeTeamLine: 1.5,
      awayTeamLine: 1.5,
      basis,
      isLive,
      minute: Math.round(minute),
      currentHome: liveYellows?.home ?? 0,
      currentAway: liveYellows?.away ?? 0,
    });

    cardsSection = {
      available: lines.length > 0,
      sampleMatches: sample,
      expectedHome: Number(expHomeY.toFixed(2)),
      expectedAway: Number(expAwayY.toFixed(2)),
      expectedTotal: Number((expHomeY + expAwayY).toFixed(2)),
      ...(liveYellows ? { currentHome: liveYellows.home, currentAway: liveYellows.away } : {}),
      lines,
      note: basis,
    };
  } else {
    cardsSection = {
      available: false,
      sampleMatches: telProfile.cardSample,
      expectedHome: null,
      expectedAway: null,
      expectedTotal: null,
      lines: [],
      note: "Sem amostra ESPN de cartões amarelos — sincroniza estatísticas ou abre o Raio-X.",
    };
  }

  // ── 4. JOGADOR A MARCAR (Anytime Goalscorer) ────────────────────────────
  const goalscorers = buildGoalscorerSection(input, effHomeXg, effAwayXg);

  // Build ranked cross-category highlights (only confident open markets)
  const rawHighlights: PropLineMarket[] = [
    ...cornersSection.lines.filter((l) => l.probability >= 0.56 && l.probability <= 0.86),
    ...sotSection.lines.filter((l) => l.probability >= 0.56 && l.probability <= 0.86),
    ...cardsSection.lines.filter((l) => l.probability >= 0.56 && l.probability <= 0.86),
    ...goalscorers.players.filter((p) => !p.settledLive && p.probability >= 0.24),
  ];

  const allHighlights = rawHighlights
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 8);

  const availCount = [
    cornersSection.available,
    sotSection.available,
    cardsSection.available,
    goalscorers.available,
  ].filter(Boolean).length;

  return {
    matchId: match.id,
    phase: match.phase,
    status: availCount === 4 ? "completo" : availCount > 0 ? "parcial" : "indisponivel",
    corners: cornersSection,
    shotsOnTarget: sotSection,
    cards: cardsSection,
    goalscorers,
    allHighlights,
  };
}

function parseLineNumber(market: string): number | null {
  const m = market.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Evaluates a finished match's prop bet outcome against confirmed ESPN statistics/lineups/timeline.
 * Returns null if the required telemetry is unavailable so pending tips are never mis-settled.
 */
export function evaluatePropMarketOutcome(
  marketLabel: string,
  stats: {
    detail?: MatchDetail | null;
    historical?: HistoricalMatchResult | null;
  },
  selection?: string
): "won" | "lost" | null {
  const m = marketLabel
    .trim()
    .replace(/\s*·.*$/, "")
    .replace(/\s*\(ESPN\)\s*$/i, "")
    .trim();
  const lower = normalizeText(m);
  const det = stats.detail ?? null;
  const hist = stats.historical ?? null;

  // 1. Jogador a marcar: <Name> (or fallback from selection when market omits name)
  const scorerMatch = m.match(/^Jogador a marcar:\s*(.+)$/i);
  const fallbackPlayer =
    !scorerMatch && /^Jogador a marcar$/i.test(m) && selection
      ? selection
          .trim()
          .replace(/\s+marca\b.*$/i, "")
          .replace(/\s*\([^)]*\)\s*$/, "")
          .trim()
      : "";
  const rawPlayerName = scorerMatch ? scorerMatch[1] : fallbackPlayer;
  if (rawPlayerName) {
    const playerName = normalizeText(rawPlayerName);
    if (!playerName || !det) return null;
    const allPlayers = [
      ...(det.lineups.home?.starters ?? []),
      ...(det.lineups.home?.substitutes ?? []),
      ...(det.lineups.away?.starters ?? []),
      ...(det.lineups.away?.substitutes ?? []),
    ];
    const matchedPlayer = allPlayers.find((p) => {
      const pn = normalizeText(p.name);
      return pn === playerName || pn.includes(playerName) || playerName.includes(pn);
    });
    if (matchedPlayer && matchedPlayer.goals > 0) return "won";
    const scoredInTimeline = det.timeline.some(
      (ev) =>
        ev.type === "goal" &&
        !/own goal|auto-?golo/i.test(ev.text) &&
        normalizeText(ev.text).includes(playerName)
    );
    if (scoredInTimeline) return "won";
    // Require confirmed lineups or finished timeline before marking a goalscorer tip as lost
    if (allPlayers.length > 0 || det.timeline.length > 0) {
      return "lost";
    }
    return null;
  }

  // 2. Cantos (Corners)
  if (lower.startsWith("cantos ") || lower.startsWith("casa cantos ") || lower.startsWith("fora cantos ")) {
    const line = parseLineNumber(m);
    if (line === null) return null;
    const pair =
      readDetailPair(det, [/^cantos$/i, /corner/i]) ??
      (typeof hist?.homeCorners === "number" && typeof hist?.awayCorners === "number"
        ? { home: hist.homeCorners, away: hist.awayCorners }
        : null);
    if (!pair) return null;
    const targetVal = lower.startsWith("casa ")
      ? pair.home
      : lower.startsWith("fora ")
        ? pair.away
        : pair.home + pair.away;
    const isUnder = /\bunder\b|\bmenos\b/i.test(lower);
    return isUnder ? (targetVal < line ? "won" : "lost") : targetVal > line ? "won" : "lost";
  }

  // 3. Remates Enquadrados (Shots on Target)
  if (
    lower.startsWith("remates enq.") ||
    lower.startsWith("remates enquadrados") ||
    lower.startsWith("casa rem. enq.") ||
    lower.startsWith("fora rem. enq.") ||
    lower.startsWith("casa remates enq.") ||
    lower.startsWith("fora remates enq.") ||
    lower.startsWith("casa remates enquadrados") ||
    lower.startsWith("fora remates enquadrados")
  ) {
    const line = parseLineNumber(m);
    if (line === null) return null;
    const pair =
      readDetailPair(det, [/^remates enquadrados$/i, /shots?\s*on\s*(?:target|goal)/i]) ??
      (typeof hist?.homeShotsOnTarget === "number" && typeof hist?.awayShotsOnTarget === "number"
        ? { home: hist.homeShotsOnTarget, away: hist.awayShotsOnTarget }
        : null);
    if (!pair) return null;
    const targetVal = lower.startsWith("casa ")
      ? pair.home
      : lower.startsWith("fora ")
        ? pair.away
        : pair.home + pair.away;
    const isUnder = /\bunder\b|\bmenos\b/i.test(lower);
    return isUnder ? (targetVal < line ? "won" : "lost") : targetVal > line ? "won" : "lost";
  }

  // 4. Cartões (Yellow Cards)
  if (lower.startsWith("cartoes ") || lower.startsWith("casa cartoes ") || lower.startsWith("fora cartoes ")) {
    const line = parseLineNumber(m);
    if (line === null) return null;
    const pair =
      readDetailPair(det, [/^cart[õo]es amarelos$/i, /yellow\s*cards?/i]) ??
      (typeof hist?.homeYellowCards === "number" && typeof hist?.awayYellowCards === "number"
        ? { home: hist.homeYellowCards, away: hist.awayYellowCards }
        : null);
    if (!pair) return null;
    const targetVal = lower.startsWith("casa ")
      ? pair.home
      : lower.startsWith("fora ")
        ? pair.away
        : pair.home + pair.away;
    const isUnder = /\bunder\b|\bmenos\b/i.test(lower);
    return isUnder ? (targetVal < line ? "won" : "lost") : targetVal > line ? "won" : "lost";
  }

  return null;
}
