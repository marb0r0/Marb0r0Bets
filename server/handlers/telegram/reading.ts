import { lisbonDateKey } from "./helpers.ts";
import { calculateLiveForecast, parseLastGames, getLeaguePrior, scoreMatrix, topExactScores, type LiveForecast, type MatchDetail, type MatchView } from "../../../src/lib/football.ts";
import { buildPreLiveReading } from "../../../src/lib/telegram-forecast.ts";
import { fetchSoccerSummaryRaw } from "../../../src/lib/espn-cache.ts";
import { analysePressure, describePressure, type CompactPlays } from "../../../src/lib/match-pressure.ts";
import { fetchMatchPlays } from "../../espn-proxy.ts";
import { describeProfile, lineupSurprise } from "../../../src/lib/team-profile.ts";
import { loadProfiles } from "../../dados.ts";
import { type TelegramFormResult, type TelegramH2HMatch, type TelegramLiveReading, type TelegramLiveStatRow, type TelegramMatchProbs, type TelegramPreLiveReading, type TelegramRichContext, type TelegramTeamSnapshot } from "../../../src/lib/telegram-alerts.ts";
import { TELEGRAM_MIN_HISTORY } from "./store.ts";

function computeModelProbsFromMatch(match: MatchView): TelegramMatchProbs {
  const prior = getLeaguePrior(match.leagueId);
  const homeXg = Number.isFinite(match.homeXg) && match.homeXg >= 0 ? Math.min(8, match.homeXg) : 1.25;
  const awayXg = Number.isFinite(match.awayXg) && match.awayXg >= 0 ? Math.min(8, match.awayXg) : 1.1;
  const matrix = scoreMatrix(homeXg, awayXg, prior.rho, 8);
  let home = 0;
  let draw = 0;
  let away = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let btts = 0;
  matrix.forEach((row, h) =>
    row.forEach((p, a) => {
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      const tot = h + a;
      if (tot >= 2) over15 += p;
      if (tot >= 3) over25 += p;
      if (tot >= 4) over35 += p;
      if (h > 0 && a > 0) btts += p;
    })
  );
  const modal = topExactScores(matrix, 1)[0];
  return {
    homePct: home * 100,
    drawPct: draw * 100,
    awayPct: away * 100,
    over15Pct: over15 * 100,
    over25Pct: over25 * 100,
    over35Pct: over35 * 100,
    bttsPct: btts * 100,
    homeXg,
    awayXg,
    leagueAvgGoals: prior.totalXg,
    modalScore: modal?.label ?? null,
    modalScorePct: modal ? modal.probability * 100 : null,
  };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseFormFromString(raw: string): TelegramFormResult[] {
  return String(raw ?? "")
    .toUpperCase()
    .split("")
    .filter((c): c is TelegramFormResult => c === "W" || c === "D" || c === "L")
    .slice(-5);
}

function formatH2HDateShort(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

function pickStatNumber(stats: Array<Record<string, unknown>>, ...names: string[]): number | null {
  for (const n of names) {
    const found = stats.find(
      (s) => String(s.name ?? "").toLowerCase() === n.toLowerCase()
    );
    if (!found) continue;
    const raw = found.value ?? found.displayValue;
    const num = Number(String(raw ?? "").replace(/[^0-9.\-]/g, ""));
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function pickLiveStatDisplay(stats: Array<Record<string, unknown>>, patterns: RegExp[]): string | null {
  for (const pat of patterns) {
    const found = stats.find((s) => pat.test(String(s.name ?? s.label ?? "")));
    if (found && found.displayValue !== undefined && found.displayValue !== null) {
      return String(found.displayValue).trim();
    }
  }
  return null;
}

/** Onze oficial de uma equipa no resumo da ESPN; vazio enquanto não sai. */
function officialStarters(raw: Record<string, unknown>, teamId: string): Array<{ id: string; name: string }> {
  const block = (Array.isArray(raw.rosters) ? raw.rosters : []).map(asRecord).find((r) => String(asRecord(r?.team)?.id ?? "") === teamId);
  return (Array.isArray(block?.roster) ? block.roster as unknown[] : []).map(asRecord).flatMap((p) => {
    const athlete = asRecord(p?.athlete);
    return p?.starter === true && athlete?.id ? [{ id: String(athlete.id), name: String(athlete.displayName ?? "") }] : [];
  });
}

/**
 * Busca contexto rico real (classificação, forma, golos da época, H2H e estatísticas live)
 * a partir do endpoint summary da ESPN com cache integrado. Nunca lança exceção.
 */
export async function fetchTelegramRichContext(match: MatchView): Promise<TelegramRichContext> {
  const probs = computeModelProbsFromMatch(match);
  const baseContext: TelegramRichContext = {
    book: match.book,
    probs,
    homeTeam: {
      name: match.home,
      rank: null,
      points: null,
      played: null,
      goalsFor: null,
      goalsAgainst: null,
      form: parseFormFromString(match.formHome),
      venueLabel: "época",
    },
    awayTeam: {
      name: match.away,
      rank: null,
      points: null,
      played: null,
      goalsFor: null,
      goalsAgainst: null,
      form: parseFormFromString(match.formAway),
      venueLabel: "época",
    },
    h2h: [],
    liveStats: [],
  };
  if (!/^\d+$/.test(match.id) || !match.leagueId) return baseContext;

  try {
    const raw = await fetchSoccerSummaryRaw(match.leagueId, match.id, match.phase);
    const headerComp = asRecord(
      Array.isArray(asRecord(raw.header)?.competitions)
        ? (asRecord(raw.header)!.competitions as unknown[])[0]
        : null
    );
    const headerComps = Array.isArray(headerComp?.competitors)
      ? (headerComp!.competitors as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const homeHeader = headerComps.find((c) => c.homeAway === "home") ?? headerComps[0];
    const awayHeader = headerComps.find((c) => c.homeAway === "away") ?? headerComps[1];
    const homeTeamId = String(asRecord(homeHeader?.team)?.id ?? "");
    const awayTeamId = String(asRecord(awayHeader?.team)?.id ?? "");

    const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const homeNorm = normalizeName(match.home);
    const awayNorm = normalizeName(match.away);

    const isSameTeam = (entryId: string, entryName: string, targetId: string, targetNorm: string) => {
      if (entryId && targetId && entryId === targetId) return true;
      const eNorm = normalizeName(entryName);
      return Boolean(eNorm && targetNorm && (eNorm === targetNorm || eNorm.includes(targetNorm) || targetNorm.includes(eNorm)));
    };

    const standingsGroups = Array.isArray(asRecord(raw.standings)?.groups)
      ? (asRecord(raw.standings)!.groups as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const allEntries: Array<Record<string, unknown>> = [];
    for (const grp of standingsGroups) {
      const entries = asRecord(grp.standings)?.entries;
      if (Array.isArray(entries)) {
        for (const ent of entries) {
          const rec = asRecord(ent);
          if (rec) allEntries.push(rec);
        }
      }
    }

    const fillFromStanding = (target: TelegramTeamSnapshot, teamId: string, targetNorm: string) => {
      const found = allEntries.find((ent) =>
        isSameTeam(String(ent.id ?? ""), String(ent.team ?? ""), teamId, targetNorm)
      );
      if (!found || !Array.isArray(found.stats)) return;
      const stats = (found.stats as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x));
      target.rank = pickStatNumber(stats, "rank");
      target.points = pickStatNumber(stats, "points");
      target.played = pickStatNumber(stats, "gamesPlayed");
    };

    fillFromStanding(baseContext.homeTeam!, homeTeamId, homeNorm);
    fillFromStanding(baseContext.awayTeam!, awayTeamId, awayNorm);

    // Boxscore: pre-match gives season goalsFor / goalsAgainst; live gives match stats
    const boxTeams = Array.isArray(asRecord(raw.boxscore)?.teams)
      ? (asRecord(raw.boxscore)!.teams as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const homeBox = boxTeams.find((t) => t.homeAway === "home") ?? boxTeams[0];
    const awayBox = boxTeams.find((t) => t.homeAway === "away") ?? boxTeams[1];
    const homeStats = Array.isArray(homeBox?.statistics)
      ? (homeBox!.statistics as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const awayStats = Array.isArray(awayBox?.statistics)
      ? (awayBox!.statistics as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];

    if (match.phase === "pre") {
      const hGf = pickStatNumber(homeStats, "totalGoals");
      const hGa = pickStatNumber(homeStats, "goalsConceded");
      const aGf = pickStatNumber(awayStats, "totalGoals");
      const aGa = pickStatNumber(awayStats, "goalsConceded");
      if (hGf !== null) baseContext.homeTeam!.goalsFor = hGf;
      if (hGa !== null) baseContext.homeTeam!.goalsAgainst = hGa;
      if (aGf !== null) baseContext.awayTeam!.goalsFor = aGf;
      if (aGa !== null) baseContext.awayTeam!.goalsAgainst = aGa;
      if (baseContext.homeTeam!.played && baseContext.homeTeam!.played > 0 && hGf !== null && hGa !== null) {
        baseContext.homeTeam!.goalsForPerGame = hGf / baseContext.homeTeam!.played;
        baseContext.homeTeam!.goalsAgainstPerGame = hGa / baseContext.homeTeam!.played;
      }
      if (baseContext.awayTeam!.played && baseContext.awayTeam!.played > 0 && aGf !== null && aGa !== null) {
        baseContext.awayTeam!.goalsForPerGame = aGf / baseContext.awayTeam!.played;
        baseContext.awayTeam!.goalsAgainstPerGame = aGa / baseContext.awayTeam!.played;
      }
    } else if (match.phase === "in" && homeStats.length > 0 && awayStats.length > 0) {
      const defs: Array<{ label: string; patterns: RegExp[] }> = [
        { label: "Posse", patterns: [/^possessionPct$/i, /possession/i] },
        { label: "Remates à baliza", patterns: [/^shotsOnTarget$/i, /shots on target/i] },
        { label: "Remates totais", patterns: [/^totalShots$/i, /total shots/i] },
        { label: "Cantos", patterns: [/^wonCorners$/i, /corners/i] },
        { label: "Amarelos", patterns: [/^yellowCards$/i, /yellow cards/i] },
        { label: "Vermelhos", patterns: [/^redCards$/i, /red cards/i] },
      ];
      const liveRows: TelegramLiveStatRow[] = [];
      for (const def of defs) {
        const hv = pickLiveStatDisplay(homeStats, def.patterns);
        const av = pickLiveStatDisplay(awayStats, def.patterns);
        if (hv !== null && av !== null) liveRows.push({ label: def.label, home: hv, away: av });
      }
      baseContext.liveStats = liveRows;
    }

    // Last 5 games sorted oldest -> newest (most recent on the right, matching example)
    const lastFive = Array.isArray(raw.lastFiveGames)
      ? (raw.lastFiveGames as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const fillLastFive = (target: TelegramTeamSnapshot, teamId: string, targetNorm: string) => {
      const block = lastFive.find((b) => {
        const tm = asRecord(b.team);
        return isSameTeam(String(tm?.id ?? ""), String(tm?.displayName ?? ""), teamId, targetNorm);
      });
      if (!block || !Array.isArray(block.events)) return;
      const events = (block.events as unknown[])
        .map(asRecord)
        .filter((x): x is Record<string, unknown> => Boolean(x))
        .filter((ev) => ev.gameResult === "W" || ev.gameResult === "D" || ev.gameResult === "L")
        .sort((a, b) => Date.parse(String(a.gameDate ?? "")) - Date.parse(String(b.gameDate ?? "")));
      if (events.length > 0) {
        target.form = events.slice(-5).map((ev) => ev.gameResult as TelegramFormResult);
      }
    };
    fillLastFive(baseContext.homeTeam!, homeTeamId, homeNorm);
    fillLastFive(baseContext.awayTeam!, awayTeamId, awayNorm);
    baseContext.homeTeam!.lastGames = parseLastGames(raw, homeTeamId);
    baseContext.awayTeam!.lastGames = parseLastGames(raw, awayTeamId);
    const profiles = await loadProfiles([homeTeamId, awayTeamId]);
    const teams = [[match.home, homeTeamId], [match.away, awayTeamId]] as const;
    baseContext.perfis = teams.flatMap(([name, id]) => {
      const line = describeProfile(profiles[id]);
      return line ? [`${name}: ${line}`] : [];
    });
    if (match.phase === "pre") {
      baseContext.novidades = teams.flatMap(([name, id]) => {
        const surprise = lineupSurprise(profiles[id], officialStarters(raw, id));
        return surprise ? [`${name}: ${surprise.texto}`] : [];
      });
    }
    if (match.phase === "in") {
      const plays = await fetchMatchPlays(match.leagueId, match.id, "in");
      const pressure = plays.status === 200 ? analysePressure(plays.body as CompactPlays, homeTeamId, awayTeamId) : null;
      baseContext.pressure = pressure
        ? { xg: { home: pressure.home.xg, away: pressure.away.xg }, note: describePressure(pressure, match.home, match.away) }
        : null;
    }

    // Head-to-head (latest 4 finished matches)
    const series = Array.isArray(raw.seasonseries)
      ? (raw.seasonseries as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const h2hEvents = Array.isArray(series[0]?.events)
      ? (series[0]!.events as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
      : [];
    const h2h: TelegramH2HMatch[] = [];
    for (const ev of h2hEvents) {
      if (ev.status !== "post") continue;
      const comps = Array.isArray(ev.competitors)
        ? (ev.competitors as unknown[]).map(asRecord).filter((x): x is Record<string, unknown> => Boolean(x))
        : [];
      const h = comps.find((c) => c.homeAway === "home") ?? comps[0];
      const a = comps.find((c) => c.homeAway === "away") ?? comps[1];
      if (!h || !a) continue;
      const hName = String(asRecord(h.team)?.displayName ?? "");
      const aName = String(asRecord(a.team)?.displayName ?? "");
      const hScore = String(h.score ?? "");
      const aScore = String(a.score ?? "");
      if (!hName || !aName || !hScore || !aScore) continue;
      h2h.push({
        dateLabel: formatH2HDateShort(String(ev.date ?? "")),
        home: hName,
        score: `${hScore}-${aScore}`,
        away: aName,
      });
      if (h2h.length >= 4) break;
    }
    baseContext.h2h = h2h;
  } catch {
    // Keep base model context if ESPN summary is temporarily unavailable
  }

  return baseContext;
}

export function inferMarketCodeFromReading(pickLabel: string, home: string, away: string): string {
  if (pickLabel.includes("(1)")) return "1";
  if (pickLabel.includes("(X)")) return "X";
  if (pickLabel.includes("(2)")) return "2";
  if (pickLabel.toLowerCase().includes(home.toLowerCase())) return "1";
  if (pickLabel.toLowerCase().includes(away.toLowerCase())) return "2";
  return "X";
}

export function buildPreLiveReadings(
  matches: MatchView[],
  options: { onlyLisbonDate?: string } = {}
): TelegramPreLiveReading[] {
  const now = Date.now();
  return matches
    .filter((m) => !options.onlyLisbonDate || lisbonDateKey(m.kickoff) === options.onlyLisbonDate)
    .filter((m) => !(Date.parse(m.kickoff) < now - 5 * 60 * 1000))
    .flatMap((m) => buildPreLiveReading(m, now) ?? [])
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || b.fairProbPct - a.fairProbPct);
}

function buildStatsForLiveForecast(
  ctx: TelegramRichContext | undefined
): MatchDetail["statistics"] | undefined {
  if (!ctx?.liveStats?.length) return undefined;
  const rows: MatchDetail["statistics"] = [];
  for (const s of ctx.liveStats) {
    if (/posse/i.test(s.label)) rows.push({ name: "Possession", home: s.home, away: s.away, category: "Possession" });
    else if (/baliza/i.test(s.label)) rows.push({ name: "Shots on Target", home: s.home, away: s.away, category: "Shots" });
    else if (/totais/i.test(s.label)) rows.push({ name: "Total Shots", home: s.home, away: s.away, category: "Shots" });
    else if (/canto/i.test(s.label)) rows.push({ name: "Corners", home: s.home, away: s.away, category: "Corners" });
    else if (/amarelo/i.test(s.label)) rows.push({ name: "Yellow Cards", home: s.home, away: s.away, category: "Discipline" });
    else if (/vermelho/i.test(s.label)) rows.push({ name: "Red Cards", home: s.home, away: s.away, category: "Discipline" });
  }
  return rows.length > 0 ? rows : undefined;
}

export function computeLiveForecastSafe(
  match: MatchView,
  ctx?: TelegramRichContext
): LiveForecast | null {
  try {
    return calculateLiveForecast(match, buildStatsForLiveForecast(ctx));
  } catch {
    return null;
  }
}

export function parseRedCardsFromContext(ctx: TelegramRichContext | undefined): { home: number; away: number } | null {
  const row = ctx?.liveStats?.find((r) => /vermelho/i.test(r.label));
  if (!row) return null;
  const h = Number(String(row.home).replace(/[^0-9]/g, ""));
  const a = Number(String(row.away).replace(/[^0-9]/g, ""));
  if (!Number.isFinite(h) || !Number.isFinite(a)) return null;
  return { home: h, away: a };
}

export function parseShotsOnTargetTotal(ctx: TelegramRichContext | undefined): number {
  const row = ctx?.liveStats?.find((r) => /remates à baliza/i.test(r.label));
  if (!row) return 0;
  const h = Number(String(row.home).replace(/[^0-9]/g, ""));
  const a = Number(String(row.away).replace(/[^0-9]/g, ""));
  return (Number.isFinite(h) ? h : 0) + (Number.isFinite(a) ? a : 0);
}

export function buildLiveReading(
  match: MatchView,
  minute: number,
  score: string,
  liveOdds: { home: number; draw: number; away: number } | null,
  extras?: {
    eventBadge?: string;
    nextCallLabel?: string | null;
    nextCallReason?: string | null;
    liveForecast?: LiveForecast | null;
    pressureNote?: string | null;
  }
): TelegramLiveReading {
  const hs = Number(match.homeScore ?? 0);
  const as = Number(match.awayScore ?? 0);
  const diff = hs - as;
  const totalGoals = hs + as;
  const fc = extras?.liveForecast ?? null;

  let trendLabel = "Jogo equilibrado";
  if (diff >= 2) trendLabel = `${match.home} controla com margem confortável`;
  else if (diff === 1) trendLabel = minute >= 70 ? `${match.home} em vantagem na reta final` : `${match.home} em vantagem`;
  else if (diff <= -2) trendLabel = `${match.away} controla com margem confortável`;
  else if (diff === -1) trendLabel = minute >= 70 ? `${match.away} em vantagem na reta final` : `${match.away} em vantagem`;
  else if (totalGoals === 0 && minute >= 60) trendLabel = "Ritmo fechado (tendência Under / Empate)";
  else if (totalGoals >= 2 && minute <= 60) trendLabel = "Jogo aberto (tendência de mais golos)";

  const confidenceLabel =
    fc && liveOdds
      ? "modelo e odds ao vivo"
      : fc
        ? "modelo ao vivo"
        : match.historicalMatches >= TELEGRAM_MIN_HISTORY && liveOdds
          ? "modelo e odds ao vivo"
          : "estado do jogo";

  const remainingFactor = minute > 0 ? Math.max(0.15, (95 - Math.min(90, minute)) / 90) : 0.7;
  const fcOver25 = fc?.markets.find((mk) => mk.name === "Over 2,5")?.probability;
  const fcBtts = fc?.markets.find((mk) => mk.name === "BTTS — Sim")?.probability;
  const liveOver25 =
    totalGoals >= 3
      ? 100
      : typeof fcOver25 === "number"
        ? Math.round(fcOver25 * 100)
        : Math.min(96, Math.max(8, (match.model.over25 * 100) * (0.45 + 0.55 * remainingFactor) + (totalGoals * 22)));
  const liveBtts =
    hs > 0 && as > 0
      ? 100
      : typeof fcBtts === "number"
        ? Math.round(fcBtts * 100)
        : Math.min(95, Math.max(8, (match.model.btts * 100) * (0.4 + 0.6 * remainingFactor) + (totalGoals > 0 ? 18 : 0)));

  return {
    matchId: match.id,
    league: match.league,
    match: `${match.home} vs ${match.away}`,
    minute,
    score,
    detail: match.detail,
    trendLabel,
    confidenceLabel,
    over25Pct: liveOver25,
    bttsPct: liveBtts,
    liveOdds,
    historicalMatches: match.historicalMatches,
    eventBadge: extras?.eventBadge,
    nextCallLabel: extras?.nextCallLabel ?? null,
    nextCallReason: extras?.nextCallReason ?? null,
    liveProbPct: fc
      ? {
          home: fc.probabilities.home * 100,
          draw: fc.probabilities.draw * 100,
          away: fc.probabilities.away * 100,
        }
      : null,
    remainingXg: fc ? fc.remainingXg : null,
    momentumNote: extras?.pressureNote ?? fc?.momentumNote ?? null,
    varFreezeAlert: Boolean(fc?.varFreezeAlert),
    trustGrade: fc?.liveTrustGrade,
  };
}
