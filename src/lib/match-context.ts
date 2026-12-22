import { COMPETITIONS, isEspnRateLimited, type LineupPlayer, type TeamLineup } from "./football.ts";
import { fetchSoccerSummaryRaw } from "./espn-cache.ts";
import { type PropLeaderEntry } from "./props-markets.ts";
import { type MatchAgentContext } from "./agent-types.ts";

/** Partes do resumo da ESPN que a app lê. Tudo é opcional: a fonte não é oficial e muda sem aviso. */
type SummaryTeam = { id?: string | number; displayName?: string; name?: string };
type Price = { open?: { odds?: string; line?: string }; close?: { odds?: string; line?: string } };
type StandingsEntry = {
  team?: SummaryTeam | string; note?: { description?: string };
  stats?: Array<{ name?: string; shortDisplayName?: string; displayValue?: string; value?: number }>;
};
type StandingsGroup = { standings?: { entries?: StandingsEntry[] } };
type LastFiveGame = { score?: string; gameResult?: string };
type LastFiveBlock = { team?: SummaryTeam; events?: LastFiveGame[] };
type RosterPlayer = {
  athlete?: { id?: string | number; displayName?: string; shortName?: string }; displayName?: string; jersey?: string | number | null;
  position?: { abbreviation?: string; displayName?: string }; starter?: boolean; subbedIn?: boolean; subbedOut?: boolean; yellowCard?: boolean; redCard?: boolean;
};
type RosterBlock = { homeAway?: string; team?: SummaryTeam; formation?: string; roster?: RosterPlayer[] };
type InjuryBlock = { homeAway?: string; team?: SummaryTeam; injuries?: Array<{ status?: string; athlete?: { displayName?: string } }> };
type BoxTeam = { homeAway?: string; team?: SummaryTeam; statistics?: Array<{ name?: string; abbreviation?: string; displayValue?: string }> };
type LeaderEntry = { displayValue?: string; value?: number; athlete?: { displayName?: string; shortName?: string } };
type LeaderCategory = { name?: string; displayName?: string; leaders?: LeaderEntry[] };
type LeaderBlock = { team?: SummaryTeam; leaders?: LeaderCategory[] };
type OddsPick = {
  provider?: { name?: string }; overUnder?: number; moneyline?: { home?: Price; draw?: Price; away?: Price };
  total?: { over?: Price; under?: Price }; pointSpread?: { home?: Price };
};
type SummaryPayload = {
  header?: { competitions?: Array<{ competitors?: Array<{ homeAway?: string; team?: SummaryTeam }>; odds?: OddsPick[]; status?: { type?: { state?: string } } }> };
  standings?: { groups?: StandingsGroup[] }; lastFiveGames?: LastFiveBlock[]; pickcenter?: OddsPick[]; odds?: OddsPick[];
  rosters?: RosterBlock[]; injuries?: InjuryBlock[]; boxscore?: { teams?: BoxTeam[] }; leaders?: LeaderBlock[];
  gameInfo?: { weather?: Record<string, unknown> };
};

function americanToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace("+", "");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
}

const contextCache = new Map<
  string,
  { expires: number; value: MatchAgentContext }
>();

const contextInflight = new Map<string, Promise<MatchAgentContext | null>>();

export function resetAgentContextCacheForTests(): void {
  contextCache.clear();
  contextInflight.clear();
}

/** Fetches real ESPN match summary details (standings, last 5 games, line movement, rosters/injuries) for deep agent reasoning. */
export async function loadMatchAgentContext(
  leagueId: string,
  eventId: string
): Promise<MatchAgentContext | null> {
  if (!/^\d+$/.test(eventId) || !COMPETITIONS.some((c) => c.id === leagueId)) {
    return null;
  }
  const key = `${leagueId}:${eventId}`;
  const cached = contextCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (isEspnRateLimited()) return cached?.value ?? null;

  const pending = contextInflight.get(key);
  if (pending) return pending;

  const task = (async (): Promise<MatchAgentContext | null> => {
    try {
      const raw = (await fetchSoccerSummaryRaw(leagueId, eventId, "pre")) as SummaryPayload;

    // Header teams for ID/name matching
    const competitors = raw.header?.competitions?.[0]?.competitors ?? [];
    const homeComp =
      competitors.find((c) => c.homeAway === "home") ?? competitors[0];
    const awayComp =
      competitors.find((c) => c.homeAway === "away") ?? competitors[1];
    const homeName = String(homeComp?.team?.displayName ?? "").toLowerCase();
    const awayName = String(awayComp?.team?.displayName ?? "").toLowerCase();
    const homeId = String(homeComp?.team?.id ?? "");
    const awayId = String(awayComp?.team?.id ?? "");

    const matchSide = (teamObj: SummaryTeam | string | null | undefined): "home" | "away" | null => {
      if (!teamObj) return null;
      const tid = typeof teamObj === "string" ? "" : String(teamObj.id ?? "");
      if (tid && homeId && tid === homeId) return "home";
      if (tid && awayId && tid === awayId) return "away";
      const tname = String(
        typeof teamObj === "string"
          ? teamObj
          : teamObj.displayName ?? teamObj.name ?? ""
      ).toLowerCase();
      if (tname && homeName && (tname === homeName || homeName.includes(tname)))
        return "home";
      if (tname && awayName && (tname === awayName || awayName.includes(tname)))
        return "away";
      return null;
    };

    // 1. Standings (check all groups to support multi-group competitions)
    let standings: MatchAgentContext["standings"] = null;
    const standingGroups: StandingsGroup[] = Array.isArray(raw.standings?.groups)
      ? raw.standings.groups
      : [];
    let matchedEntries: StandingsEntry[] = [];
    let hEntry: StandingsEntry | null = null;
    let aEntry: StandingsEntry | null = null;
    for (const grp of standingGroups) {
      const grpEntries: StandingsEntry[] = grp?.standings?.entries ?? [];
      if (!grpEntries.length) continue;
      let grpHome: StandingsEntry | null = null;
      let grpAway: StandingsEntry | null = null;
      for (const e of grpEntries) {
        const s = matchSide(e.team);
        if (s === "home") grpHome = e;
        else if (s === "away") grpAway = e;
      }
      if (grpHome || grpAway) {
        if ((grpHome && grpAway) || (!hEntry && !aEntry)) {
          matchedEntries = grpEntries;
          hEntry = grpHome ?? hEntry;
          aEntry = grpAway ?? aEntry;
          if (grpHome && grpAway) break;
        }
      }
    }
    if (hEntry || aEntry) {
      const statVal = (entry: StandingsEntry | null, name: string): string | null => {
        const st = (entry?.stats ?? []).find(
          (x) => x.name === name || x.shortDisplayName === name
        );
        return st?.displayValue !== undefined
          ? String(st.displayValue)
          : st?.value !== undefined
            ? String(st.value)
            : null;
      };
      const statNum = (entry: StandingsEntry | null, name: string): number | null => {
        const v = statVal(entry, name);
        if (v === null) return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      const homeRank = statNum(hEntry, "rank");
      const awayRank = statNum(aEntry, "rank");
      const homePlayed = statNum(hEntry, "gamesPlayed");
      const awayPlayed = statNum(aEntry, "gamesPlayed");
      const leagueSize = matchedEntries.length >= 2 ? matchedEntries.length : null;
      const roundsRemaining =
        leagueSize !== null && (homePlayed !== null || awayPlayed !== null)
          ? Math.max(0, (leagueSize - 1) * 2 - Math.max(homePlayed ?? 0, awayPlayed ?? 0))
          : null;

      // Extract real ESPN zone cutoffs ONLY when entries carry explicit note descriptors
      let topZoneCutoff: number | null = null;
      let relegationZoneCutoff: number | null = null;
      for (const entry of matchedEntries) {
        const desc = String(entry?.note?.description ?? "").trim();
        if (!desc) continue;
        const r = statNum(entry, "rank");
        if (r === null) continue;
        if (/relegat|desprom|descens|playout/i.test(desc)) {
          relegationZoneCutoff =
            relegationZoneCutoff === null ? r : Math.min(relegationZoneCutoff, r);
        } else if (/champion|europa|conference|promot|playoff|qualif|subida|t[ií]tulo/i.test(desc)) {
          topZoneCutoff = topZoneCutoff === null ? r : Math.max(topZoneCutoff, r);
        }
      }
      const inferObjectiveRank = (teamRank: number | null): number | null => {
        if (teamRank === null || (topZoneCutoff === null && relegationZoneCutoff === null)) {
          return null;
        }
        if (topZoneCutoff !== null && relegationZoneCutoff !== null) {
          return Math.abs(teamRank - topZoneCutoff) <= Math.abs(relegationZoneCutoff - teamRank)
            ? topZoneCutoff
            : relegationZoneCutoff;
        }
        return topZoneCutoff ?? relegationZoneCutoff;
      };
      const homeObjectiveRank = inferObjectiveRank(homeRank);
      const awayObjectiveRank = inferObjectiveRank(awayRank);

      standings = {
        homeRank,
        homePoints: statNum(hEntry, "points"),
        homePlayed,
        homeDiff: statVal(hEntry, "pointDifferential"),
        awayRank,
        awayPoints: statNum(aEntry, "points"),
        awayPlayed,
        awayDiff: statVal(aEntry, "pointDifferential"),
        ...(leagueSize !== null ? { leagueSize } : {}),
        ...(homeObjectiveRank !== null && awayObjectiveRank !== null
          ? { homeObjectiveRank, awayObjectiveRank }
          : {}),
        ...(roundsRemaining !== null ? { roundsRemaining } : {}),
      };
    }

    // 2. Last five games real goals
    let lastFive: MatchAgentContext["lastFive"] = null;
    const l5: LastFiveBlock[] = Array.isArray(raw.lastFiveGames) ? raw.lastFiveGames : [];
    if (l5.length) {
      const sumTeam = (side: "home" | "away") => {
        const block = l5.find((t) => matchSide(t.team) === side);
        const evs: LastFiveGame[] = Array.isArray(block?.events) ? block.events : [];
        let gf = 0;
        let ga = 0;
        let count = 0;
        for (const ev of evs) {
          const matchScore = String(ev.score ?? "").match(/(\d+)\s*-\s*(\d+)/);
          if (!matchScore) continue;
          const p0 = Number(matchScore[1]);
          const p1 = Number(matchScore[2]);
          if (!Number.isFinite(p0) || !Number.isFinite(p1)) continue;
          const win = ev.gameResult === "W";
          const draw = ev.gameResult === "D" || ev.gameResult === "T";
          const a = Math.max(p0, p1);
          const b = Math.min(p0, p1);
          if (draw) {
            gf += p0;
            ga += p1;
          } else if (win) {
            gf += a;
            ga += b;
          } else {
            gf += b;
            ga += a;
          }
          count++;
        }
        return { gf, ga, count };
      };
      const h = sumTeam("home");
      const a = sumTeam("away");
      if (h.count > 0 || a.count > 0) {
        lastFive = {
          homeGames: h.count,
          homeGoalsFor: h.gf,
          homeGoalsAgainst: h.ga,
          awayGames: a.count,
          awayGoalsFor: a.gf,
          awayGoalsAgainst: a.ga,
        };
      }
    }

    // 3. Odds / Pickcenter line movement + Over/Under line
    let lineMovement: MatchAgentContext["lineMovement"] = null;
    const pick =
      raw.pickcenter?.[0] ??
      raw.odds?.[0] ??
      raw.header?.competitions?.[0]?.odds?.[0];
    if (pick) {
      const ml = pick.moneyline;
      const tot = pick.total;
      const ouLineRaw = String(
        tot?.over?.close?.line ?? tot?.over?.open?.line ?? pick.overUnder ?? ""
      ).replace(/[^0-9.]/g, "");
      const ouLine = ouLineRaw ? Number(ouLineRaw) : null;
      lineMovement = {
        provider: pick.provider?.name ?? null,
        openHomeOdds: americanToDecimal(ml?.home?.open?.odds),
        closeHomeOdds: americanToDecimal(ml?.home?.close?.odds),
        openDrawOdds: americanToDecimal(ml?.draw?.open?.odds),
        closeDrawOdds: americanToDecimal(ml?.draw?.close?.odds),
        openAwayOdds: americanToDecimal(ml?.away?.open?.odds),
        closeAwayOdds: americanToDecimal(ml?.away?.close?.odds),
        overUnderLine: ouLine !== null && Number.isFinite(ouLine) ? ouLine : null,
        overOdds: americanToDecimal(tot?.over?.close?.odds),
        underOdds: americanToDecimal(tot?.under?.close?.odds),
        spreadLine:
          typeof pick.pointSpread?.home?.close?.line === "string"
            ? pick.pointSpread.home.close.line
            : null,
      };
    }

    // 4. Rosters, official matchday lineups & injuries
    const rosters: RosterBlock[] = Array.isArray(raw.rosters) ? raw.rosters : [];
    const injuriesArr: InjuryBlock[] = Array.isArray(raw.injuries) ? raw.injuries : [];
    const homeRoster =
      rosters.find((r) => r.homeAway === "home") ??
      rosters.find((r) => matchSide(r.team) === "home");
    const awayRoster =
      rosters.find((r) => r.homeAway === "away") ??
      rosters.find((r) => matchSide(r.team) === "away");
    const homeInj =
      injuriesArr.find((r) => r.homeAway === "home") ??
      injuriesArr.find((r) => matchSide(r.team) === "home");
    const awayInj =
      injuriesArr.find((r) => r.homeAway === "away") ??
      injuriesArr.find((r) => matchSide(r.team) === "away");
    const injuryNames = injuriesArr
      .flatMap((team) =>
        (team.injuries ?? []).map((i) =>
          `${i.athlete?.displayName ?? "Jogador"} (${i.status ?? "Dúvida"})`
        )
      )
      .slice(0, 6);

    const parseContextRoster = (block: RosterBlock | undefined): TeamLineup | null => {
      if (!block || !Array.isArray(block.roster) || !block.roster.length) return null;
      const players: LineupPlayer[] = block.roster
        .map((p, idx: number): LineupPlayer | null => {
          const name = String(
            p?.athlete?.displayName ?? p?.athlete?.shortName ?? p?.displayName ?? ""
          ).trim();
          if (!name) return null;
          return {
            id: String(p?.athlete?.id ?? idx),
            name,
            jersey: p?.jersey != null ? String(p.jersey) : "",
            position: String(p?.position?.abbreviation ?? p?.position?.displayName ?? ""),
            starter: Boolean(p?.starter),
            subbedIn: Boolean(p?.subbedIn),
            subbedOut: Boolean(p?.subbedOut),
            yellowCard: Boolean(p?.yellowCard),
            redCard: Boolean(p?.redCard),
            goals: 0,
          };
        })
        .filter((x: LineupPlayer | null): x is LineupPlayer => Boolean(x));
      if (!players.length) return null;
      const starters = players.filter((p) => p.starter);
      const substitutes = players.filter((p) => !p.starter);
      return {
        team: String(block.team?.displayName ?? block.team?.name ?? ""),
        formation:
          typeof block.formation === "string" && block.formation.trim()
            ? block.formation.trim()
            : null,
        starters,
        substitutes,
      };
    };
    const parsedHomeLineup = parseContextRoster(homeRoster);
    const parsedAwayLineup = parseContextRoster(awayRoster);
    const hasOfficialLineups =
      (parsedHomeLineup?.starters.length ?? 0) >= 11 ||
      (parsedAwayLineup?.starters.length ?? 0) >= 11;
    const lineups: MatchAgentContext["lineups"] = hasOfficialLineups
      ? { home: parsedHomeLineup, away: parsedAwayLineup }
      : null;

    const availability: MatchAgentContext["availability"] =
      rosters.length || injuriesArr.length
        ? {
            homeRosterCount: Array.isArray(homeRoster?.roster)
              ? homeRoster.roster.length
              : 0,
            awayRosterCount: Array.isArray(awayRoster?.roster)
              ? awayRoster.roster.length
              : 0,
            homeInjuries: Array.isArray(homeInj?.injuries)
              ? homeInj.injuries.length
              : 0,
            awayInjuries: Array.isArray(awayInj?.injuries)
              ? awayInj.injuries.length
              : 0,
            injuryNames,
          }
        : null;

    // 5. Boxscore season/match team goals
    const boxTeams: BoxTeam[] = Array.isArray(raw.boxscore?.teams)
      ? raw.boxscore.teams
      : [];
    let seasonStats: MatchAgentContext["seasonStats"] = null;
    if (boxTeams.length >= 2) {
      const hBox =
        boxTeams.find((t) => t.homeAway === "home") ??
        boxTeams.find((t) => matchSide(t.team) === "home") ??
        boxTeams[0];
      const aBox =
        boxTeams.find((t) => t.homeAway === "away") ??
        boxTeams.find((t) => matchSide(t.team) === "away") ??
        boxTeams[1];
      const findStat = (box: BoxTeam | undefined, key: string): string | null => {
        const s = (box?.statistics ?? []).find(
          (x) => x.name === key || x.abbreviation === key
        );
        return s?.displayValue ? String(s.displayValue) : null;
      };
      seasonStats = {
        homeGoals: findStat(hBox, "totalGoals"),
        homeConceded: findStat(hBox, "goalsConceded"),
        awayGoals: findStat(aBox, "totalGoals"),
        awayConceded: findStat(aBox, "goalsConceded"),
      };
    }

    // 6. Weather context (ESPN gameInfo.weather when published)
    const rawWeather = raw.gameInfo?.weather;
    let weather: MatchAgentContext["weather"] = null;
    if (rawWeather && typeof rawWeather === "object") {
      const tempRaw = Number(rawWeather.temperature ?? rawWeather.highTemperature);
      const windRaw = Number(rawWeather.windSpeed);
      const cond =
        typeof rawWeather.displayValue === "string"
          ? rawWeather.displayValue
          : typeof rawWeather.conditionDescription === "string"
            ? rawWeather.conditionDescription
            : null;
      if (Number.isFinite(tempRaw) || Number.isFinite(windRaw) || cond) {
        // ESPN US temperature is often in Fahrenheit (>45 typically unless warm Portugal summer); keep raw if <=45 else convert F->C
        const tempC = Number.isFinite(tempRaw)
          ? tempRaw > 45
            ? Number((((tempRaw - 32) * 5) / 9).toFixed(1))
            : tempRaw
          : null;
        const windKmh = Number.isFinite(windRaw) ? Math.round(windRaw * 1.60934) : null;
        weather = {
          tempC,
          windKmh,
          condition: cond,
          isRainOrWind: Boolean(
            (cond && /rain|storm|snow|chuva|wind|gale/i.test(cond)) ||
              (windKmh !== null && windKmh >= 28)
          ),
        };
      }
    }

    // 7. Team goalscorer leaders from ESPN summary (when published)
    const scorerLeaders: PropLeaderEntry[] = [];
    const leadersArr: LeaderBlock[] = Array.isArray(raw.leaders) ? raw.leaders : [];
    for (const teamBlock of leadersArr) {
      const side = matchSide(teamBlock?.team);
      if (!side) continue;
      const cats: LeaderCategory[] = Array.isArray(teamBlock?.leaders) ? teamBlock.leaders : [];
      const goalCat =
        cats.find((c) => /goal|scor|golo|marcador/i.test(String(c?.name ?? c?.displayName ?? ""))) ??
        cats[0];
      const entries: LeaderEntry[] = Array.isArray(goalCat?.leaders) ? goalCat.leaders : [];
      for (const entry of entries.slice(0, 4)) {
        const name = String(entry?.athlete?.displayName ?? entry?.athlete?.shortName ?? "").trim();
        const goalsVal = Number(entry?.value ?? String(entry?.displayValue ?? "").match(/\d+/)?.[0] ?? NaN);
        if (!name || !Number.isFinite(goalsVal) || goalsVal <= 0) continue;
        scorerLeaders.push({
          side,
          name,
          goals: Math.round(goalsVal),
          appearances: null,
        });
      }
    }

    const result: MatchAgentContext = {
      eventId,
      leagueId,
      fetchedAt: new Date().toISOString(),
      standings,
      lastFive,
      lineMovement,
      availability,
      lineups,
      seasonStats,
      weather,
      scorerLeaders: scorerLeaders.length ? scorerLeaders : null,
    };
    const rawState = raw.header?.competitions?.[0]?.status?.type?.state;
    const cacheTtlMs =
      rawState === "post"
        ? 24 * 60 * 60_000
        : rawState === "in"
          ? 30_000
          : hasOfficialLineups
            ? 10 * 60_000
            : 180_000;
    contextCache.set(key, { expires: Date.now() + cacheTtlMs, value: result });
    return result;
  } catch {
    return cached?.value ?? null;
  }
  })().finally(() => {
    contextInflight.delete(key);
  });

  contextInflight.set(key, task);
  return task;
}
