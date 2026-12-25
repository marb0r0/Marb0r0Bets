/**
 * Força das equipas atualizada jogo a jogo, com remates e golos.
 *
 * Cada resultado corrige o ataque e a defesa das duas equipas em proporção ao que surpreendeu.
 * O desempenho de um jogo é 40% golos e 60% golos esperados pelos remates, porque os remates
 * são menos sujeitos ao acaso. Sem remates publicados usa só os golos.
 * O total de golos recua para a média da liga: os remates da ESPN contam mais golos do que os que entram (2,95
 * esperados contra 2,77 reais). A diferença entre as equipas não muda. Ver "Mercados de golos" em docs/AGENT_ARCHITECTURE.md.
 * Parâmetros escolhidos com jogos de 2018 a junho de 2024 e verificados depois: descanso entre jogos,
 * recuo na mudança de época e desconto a equipas promovidas não melhoraram e ficaram de fora. Ver docs/AGENT_ARCHITECTURE.md.
 */
import type { HistoricalMatchResult, HistoricalStrengthEstimate, TeamStrengthFixture } from "./team-strength.ts";

const SHOT_WEIGHT = 0.6;
const GOALS_PER_SHOT_ON_TARGET = 0.27;
const GOALS_PER_SHOT_OFF_TARGET = 0.045;
const LEARNING_RATE = 0.03;
const NEW_TEAM_BOOST = 1.5;
const NEW_TEAM_FADE_MATCHES = 6;
/** Depois do defeso as equipas mudaram: os primeiros jogos ensinam mais. */
const SEASON_BREAK_MS = 45 * 86_400_000;
const SEASON_START_BOOST = 1;
const SEASON_START_FADE_MATCHES = 6;
const LEAGUE_LEARNING_RATE = 0.0015;
const LEAGUE_PRIOR_MATCHES = 40;
const PRIOR_HOME_GOALS = 1.52;
const PRIOR_AWAY_GOALS = 1.22;
/** Quanto do desvio do jogo face à média de golos da liga se mantém. */
const TOTAL_KEEP = 0.45;
export const SHOT_STRENGTH_RHO = -0.09;

const MIN_LEAGUE_MATCHES = 8;
const MIN_TEAM_MATCHES = 3;

const key = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

type PreparedRow = { at: number; home: string; away: string; row: HistoricalMatchResult };
const prepared = new WeakMap<HistoricalMatchResult[], { size: number; leagues: Map<string, PreparedRow[]> }>();

function leagueRows(records: HistoricalMatchResult[], leagueId: string): PreparedRow[] {
  let index = prepared.get(records);
  if (!index || index.size !== records.length) {
    const leagues = new Map<string, PreparedRow[]>();
    for (const row of records) {
      const at = Date.parse(row?.kickoff);
      if (!Number.isFinite(at) || !row.home || !row.away || !row.leagueId) continue;
      if (!(row.homeGoals >= 0 && row.homeGoals <= 30 && row.awayGoals >= 0 && row.awayGoals <= 30)) continue;
      const league = key(row.leagueId);
      const list = leagues.get(league) ?? [];
      list.push({ at, home: key(row.home), away: key(row.away), row });
      leagues.set(league, list);
    }
    for (const list of leagues.values()) list.sort((a, b) => a.at - b.at);
    index = { size: records.length, leagues };
    prepared.set(records, index);
  }
  return index.leagues.get(key(leagueId)) ?? [];
}

/** Golos que o desempenho merecia: mistura de golos reais e qualidade dos remates. */
export function performanceGoals(goals: number, onTarget?: number, total?: number): number {
  if (typeof onTarget !== "number" || typeof total !== "number" || !(total > 0) || onTarget > total) return goals;
  const fromShots = GOALS_PER_SHOT_ON_TARGET * onTarget + GOALS_PER_SHOT_OFF_TARGET * (total - onTarget);
  return (1 - SHOT_WEIGHT) * goals + SHOT_WEIGHT * fromShots;
}

/** Jogos desequilibrados têm mais golos do que a média, e os equilibrados menos. Mesma medição. */
export function stretchTotal(homeXg: number, awayXg: number): [number, number] {
  const gap = homeXg - awayXg, total = Math.max(homeXg + awayXg + 0.15 * Math.abs(gap) - 0.12, Math.abs(gap) + 0.3, 0.8);
  return [(total + gap) / 2, (total - gap) / 2];
}

/** Domínio em cantos, medido em 17 810 jogos de campeonato: ver "Cantos e domínio" em docs/AGENT_ARCHITECTURE.md. */
const CORNER_RATE = 0.05, GOALS_PER_CORNER = 0.105, MIN_CORNER_GAMES = 5;

export function estimateShotStrength(
  records: HistoricalMatchResult[],
  fixture: TeamStrengthFixture
): HistoricalStrengthEstimate {
  const at = Date.parse(fixture.kickoff);
  const home = key(fixture.home);
  const away = key(fixture.away);
  const past = leagueRows(records, fixture.leagueId).filter((item) => item.at < at);
  const played = (team: string) => past.reduce((n, item) => n + (item.home === team || item.away === team ? 1 : 0), 0);
  const homeMatches = played(home);
  const awayMatches = played(away);
  const reason =
    !Number.isFinite(at) || !home || !away || home === away
      ? "Jogo de referência inválido."
      : past.length < MIN_LEAGUE_MATCHES
        ? "Histórico da liga insuficiente."
        : homeMatches < MIN_TEAM_MATCHES || awayMatches < MIN_TEAM_MATCHES
          ? "Histórico individual das equipas insuficiente."
          : null;
  if (reason) {
    return {
      eligible: false, reason, leagueMatches: past.length, homeMatches, awayMatches,
      homeAttack: null, homeDefence: null, awayAttack: null, awayDefence: null, homeXg: null, awayXg: null,
    };
  }

  const sum = (pick: (row: HistoricalMatchResult) => number) => past.reduce((s, item) => s + pick(item.row), 0);
  const leagueMean = (total: number, prior: number) =>
    Math.log((total + prior * LEAGUE_PRIOR_MATCHES) / (past.length + LEAGUE_PRIOR_MATCHES));
  const homeMean = leagueMean(sum((row) => row.homeGoals), PRIOR_HOME_GOALS);
  const awayMean = leagueMean(sum((row) => row.awayGoals), PRIOR_AWAY_GOALS);
  let homeBase = homeMean;
  let awayBase = awayMean;

  type Rating = { attack: number; defence: number; matches: number; last: number; sinceBreak: number; corners: number; cornerGames: number };
  let cornerHome = 0, cornerRows = 0;
  const ratings = new Map<string, Rating>();
  const rating = (team: string): Rating => {
    let value = ratings.get(team);
    if (!value) ratings.set(team, (value = { attack: 0, defence: 0, matches: 0, last: NaN, sinceBreak: Infinity, corners: 0, cornerGames: 0 }));
    return value;
  };
  const rate = (team: Rating) =>
    LEARNING_RATE * (1 + NEW_TEAM_BOOST * Math.exp(-team.matches / NEW_TEAM_FADE_MATCHES)
      + SEASON_START_BOOST * Math.exp(-team.sinceBreak / SEASON_START_FADE_MATCHES));

  const cornerRate = (team: Rating) => CORNER_RATE * (1 + 2 * Math.exp(-team.cornerGames / 6));

  for (const item of past) {
    const h = rating(item.home);
    const a = rating(item.away);
    const { row } = item;
    for (const team of [h, a]) if (item.at - team.last > SEASON_BREAK_MS) team.sinceBreak = 0;
    const homeError =
      performanceGoals(row.homeGoals, row.homeShotsOnTarget, row.homeTotalShots) - Math.exp(homeBase + h.attack + a.defence);
    const awayError =
      performanceGoals(row.awayGoals, row.awayShotsOnTarget, row.awayTotalShots) - Math.exp(awayBase + a.attack + h.defence);
    const homeRate = rate(h);
    const awayRate = rate(a);
    h.attack += homeRate * homeError;
    a.defence += awayRate * homeError;
    a.attack += awayRate * awayError;
    h.defence += homeRate * awayError;
    homeBase += LEAGUE_LEARNING_RATE * 2 * homeError;
    awayBase += LEAGUE_LEARNING_RATE * 2 * awayError;
    if (typeof row.homeCorners === "number" && typeof row.awayCorners === "number") {
      const error = row.homeCorners - row.awayCorners - (cornerHome + h.corners - a.corners);
      cornerRows += 1;
      cornerHome += error / Math.max(20, Math.min(cornerRows, 300));
      h.corners += cornerRate(h) * error;
      a.corners -= cornerRate(a) * error;
      h.cornerGames += 1;
      a.cornerGames += 1;
    }
    for (const team of [h, a]) {
      team.matches += 1;
      team.sinceBreak += 1;
      team.last = item.at;
    }
  }

  const h = rating(home);
  const a = rating(away);
  const rawHome = Math.exp(homeBase + h.attack + a.defence), rawAway = Math.exp(awayBase + a.attack + h.defence);
  // Quem ganha mais cantos do que os adversários domina mais do que os golos e remates mostram.
  const territory = h.cornerGames >= MIN_CORNER_GAMES && a.cornerGames >= MIN_CORNER_GAMES ? GOALS_PER_CORNER * (h.corners - a.corners) : 0;
  const leagueTotal = Math.exp(homeMean) + Math.exp(awayMean);
  const total = leagueTotal ** (1 - TOTAL_KEEP) * (rawHome + rawAway) ** TOTAL_KEEP;
  const gap = Math.min(total - 0.3, Math.max(0.3 - total, rawHome - rawAway + territory));
  const clampXg = (value: number) => Number(Math.min(6, Math.max(0.15, value)).toFixed(3));
  return {
    eligible: true, reason: null, leagueMatches: past.length, homeMatches, awayMatches,
    homeAttack: Math.exp(h.attack), homeDefence: Math.exp(h.defence),
    awayAttack: Math.exp(a.attack), awayDefence: Math.exp(a.defence),
    homeXg: clampXg((total + gap) / 2),
    awayXg: clampXg((total - gap) / 2),
    leagueHomeAvg: Number(Math.exp(homeBase).toFixed(3)),
    leagueAwayAvg: Number(Math.exp(awayBase).toFixed(3)),
    empiricalRho: SHOT_STRENGTH_RHO,
  };
}
