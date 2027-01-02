import { API_SPORTS_LIGADA } from "./fontes.ts";
import { lisbonDay } from "./hora.ts";
import { tidyName } from "./nome-equipa.ts";
import { WORLD_NAMES, worldEvent, type WorldGame } from "./basquete-mundo.ts";
import { isOwnSingles } from "./elo.ts";
import { leaguesOnDay, SPORT_LEAGUES } from "./ligas-modalidades.ts";
import { timeoutSignal } from "./timeout-signal.ts";
import { fetchCachedEspnJson, resetSharedEspnCacheForTests } from "./espn-cache.ts";
import { type OtherSport, type MultiSportLeader, type MultiSportEvent, type MultiSportBoard, type MultiSportStandingEntry, type MultiSportStandingsGroup, type MultiSportStandings, type MultiSportEventSummary } from "./multi-sport-types.ts";
import { parseWinLossRecord, parseOdds, translateInjuryStatus, translateMultiSportStatName } from "./multi-sport-odds.ts";
import { evaluateMultiSportEvent } from "./multi-sport-analysis.ts";

export type { MultiSportPrecisionShield } from "./multi-sport-agents.ts";

export type { OtherSport, MultiSportOdds, MultiSportAgentVote, MultiSportMarketCategory, MultiSportMarketOpportunity, MultiSportMatchStudy, MultiSportLiveOpportunity, MultiSportLiveStudy, MultiSportReliabilityBreakdown, MultiSportExploratoryEdge, MultiSportSupervisorDecision, MultiSportAnalysis, MultiSportLeader, MultiSportEvent, MultiSportBoard, MultiSportStandingEntry, MultiSportStandingsGroup, MultiSportStandings, MultiSportEventSummary, MultiSportEnrichment } from "./multi-sport-types.ts";
export { parseWinLossRecord } from "./multi-sport-odds.ts";
export { evaluateMultiSportEvent } from "./multi-sport-analysis.ts";

type EspnCompetitionConfig = {
  sport: OtherSport;
  espnSport: string;
  slug: string;
  name: string;
};
/** Basquetebol e ténis são o mínimo; as outras modalidades entram quando se pede o quadro completo. */
const competitionsOn = (day: string, expanded: boolean): EspnCompetitionConfig[] => leaguesOnDay(day).filter((l) => expanded || l.sport === "basketball" || l.sport === "tennis");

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
  team?: { id?: string; displayName?: string; shortDisplayName?: string; logo?: string };
  athlete?: { displayName?: string; flag?: { href?: string } };
  displayName?: string;
  probables?: Array<{ athlete?: { id?: string } }>;
};

export type RawEvent = {
  /** No ténis cada evento é um torneio e os jogos vêm agrupados por prova. */
  groupings?: Array<{ grouping?: { slug?: string; displayName?: string }; competitions?: Array<NonNullable<RawEvent["competitions"]>[number] & { id?: string; date?: string; round?: { displayName?: string } }> }>;
  tournament?: string;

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

/** Fontes opcionais sem chave: guarda-se no aparelho, para não se voltar a pedir em cada abertura da app. */
const MISSING_KEY = "marb0ro-sem-chave";
const savedMissing = (): Array<[string, number]> => { try { const kept = JSON.parse(globalThis.localStorage?.getItem(MISSING_KEY) ?? "{}") as Record<string, unknown>; return Object.entries(kept).filter((e): e is [string, number] => typeof e[1] === "number"); } catch { return []; } };
const missingKeyNegativeCache = new Map<string, number>(savedMissing());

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

/** Emblema da equipa ou bandeira do atleta, só dos servidores da ESPN. */
function logoOf(c: RawCompetitor | undefined): string | null {
  const url = c?.team?.logo ?? c?.athlete?.flag?.href ?? "";
  return /^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(url) ? url : null;
}

function nameOf(c: RawCompetitor | undefined, fallback: string) {
  return tidyName(
    c?.team?.displayName ??
    c?.athlete?.displayName ??
    c?.displayName ??
    c?.team?.shortDisplayName ??
    fallback
  );
}

const isUnknownPlayer = (c: RawCompetitor) => /^(tbd|bye|qualifier|lucky loser)?$/i.test((c.athlete?.displayName ?? c.displayName ?? "").trim());

/** Passa os torneios de ténis para um evento por jogo de singulares do dia pedido. */
export function flattenTennis(events: RawEvent[], yyyymmdd: string, league: string): RawEvent[] {
  return events.flatMap((event) => {
    if (!event.groupings) return [event];
    return event.groupings
      .filter((g) => isOwnSingles(league, g.grouping?.slug))
      .flatMap((g) => g.competitions ?? [])
      .filter((c) => (c.date ?? "").slice(0, 10).replace(/-/g, "") === yyyymmdd && c.competitors?.length === 2 && !c.competitors.some(isUnknownPlayer))
      .map((c): RawEvent => ({
        id: c.id, date: c.date, name: event.name, tournament: event.name,
        status: c.status, competitions: [{ ...c, competitors: c.competitors!.map((p) => ({
          ...p, score: p.score ?? String((p.linescores ?? []).filter((s) => (s as { winner?: boolean }).winner).length),
        })) }],
      }));
  });
}

/** Uma gala de MMA vem como um só evento: passa a um jogo por combate, do principal para o primeiro. */
export function flattenFights(events: RawEvent[]): RawEvent[] {
  type Fight = NonNullable<RawEvent["competitions"]>[number] & { id?: string; date?: string };
  return events.flatMap((event) => ((event.competitions ?? []) as Fight[]).filter((c) => c.competitors?.length === 2 && !c.competitors.some(isUnknownPlayer)).reverse().map((c): RawEvent => {
    const done = (c.status ?? event.status)?.type?.state === "post", winner = c.competitors!.some((p) => (p as { winner?: boolean }).winner);
    return { id: c.id ?? event.id, date: c.date ?? event.date, name: event.name, tournament: event.name, status: c.status ?? event.status, competitions: [{ ...c, competitors: c.competitors!.map((p) => ({
      ...p, linescores: undefined, score: done && winner ? ((p as { winner?: boolean }).winner ? "1" : "0") : undefined,
    })) }] };
  }));
}

/** No ténis e no voleibol a ESPN escreve só "2nd": diz-se que é um set, e não um período. */
const withSet = (sport: string, said: string | undefined) => (sport === "tennis" || sport === "volleyball" ? said?.replace(/^(\d(?:st|nd|rd|th))$/i, "$1 Set") : said);
/**
 * No râguebi a ESPN deixa o relógio parado em "1'". O minuto certo tira-se da parte, da hora a que começou e do último
 * lance com minuto, que nunca pode ficar à frente do jogo.
 */
export function rugbyDetail(status: { period?: number; type?: { shortDetail?: string; detail?: string; description?: string } } | undefined, start: string, plays: ReadonlyArray<{ clock?: { value?: number } }>, now = Date.now()): string {
  const said = status?.type?.shortDetail ?? status?.type?.detail ?? "", half = status?.period ?? 1;
  if (/half-?time|\bHT\b/i.test(`${said} ${status?.type?.description ?? ""}`)) return "HT";
  const told = Number(/^(\d{1,3})\s*'/.exec(said)?.[1] ?? NaN), last = Math.ceil(Math.max(0, ...plays.map((p) => Number(p.clock?.value) || 0)) / 60);
  if (told > 1 && told >= last) return `${told}'`;
  // Primeira parte de 40 minutos com paragens; a segunda começa perto de uma hora depois do início.
  const gone = (now - Date.parse(start)) / 60_000, guess = half >= 2 ? 41 + Math.max(0, gone - 60) * 0.85 : Math.max(1, gone * 0.9);
  const minute = Math.round(Math.min(half >= 2 ? 80 : 40, Math.max(half >= 2 ? 41 : 1, last, Number.isFinite(guess) ? guess : 0)));
  return `${minute}'`;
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
    // Antes do jogo vêm zeros, e no râguebi as partes não somam o resultado.
    phase !== "pre" && config.sport !== "rugby" && hLines.length > 0 && aLines.length > 0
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
    competition: event.tournament ? `${config.name} · ${event.tournament}` : config.name,
    espnSport: config.espnSport,
    espnSlug: config.slug,
    home: nameOf(home, "Participante 1"),
    away: nameOf(away, "Participante 2"),
    start: event.date ?? "",
    phase,
    detail: phase === "in" && config.sport === "rugby" ? rugbyDetail(event.status ?? comp?.status, event.date ?? "", (comp as { details?: Array<{ clock?: { value?: number } }> } | undefined)?.details ?? []) :
      withSet(config.sport, status?.shortDetail) ??
      withSet(config.sport, status?.detail) ??
      (phase === "pre"
        ? "Agendado"
        : phase === "post"
          ? "Terminado"
          : "Em direto"),
    homeScore: unplayed ? null : home?.score ?? null,
    awayScore: unplayed ? null : away?.score ?? null,
    homeRecord: hRec.games ? hRecSummary : null,
    awayRecord: aRec.games ? aRecSummary : null,
    homeWinPct: hRec.winPct,
    awayWinPct: aRec.winPct,
    homeGamesPlayed: hRec.games,
    awayGamesPlayed: aRec.games,
    homeLogo: logoOf(home),
    awayLogo: logoOf(away),
    homeRank,
    awayRank,
    linescores,
    leaders: leaders.slice(0, 4),
    venue: comp?.venue?.fullName ?? null,
    broadcast: comp?.broadcasts?.[0]?.names?.[0] ?? null,
    odds,
    analysis: null,
  };
  const starters = config.sport === "baseball" ? [home, away].map((c) => c?.probables?.[0]?.athlete?.id) : [];
  if (starters[0] && starters[1]) mapped.titulares = [starters[0], starters[1]];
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
      events: (config.sport === "tennis" ? flattenTennis(payload.events ?? [], yyyymmdd, config.slug) : config.sport === "mma" ? flattenFights(payload.events ?? []) : payload.events ?? [])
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

/** Desportos americanos, com jogos depois da meia-noite em Portugal. */
const LATE_SPORTS = new Set<string>(["basketball", "hockey", "american-football", "baseball"]), LISBON_DAY = ":lx";
/** O último quadro deste dia guardado no aparelho, para a página não abrir vazia. */
export const savedMultiSportBoard = (offset: number): MultiSportBoard | null => readMultiSportSnapshot(`${dateKey(offset)}:expanded${LISBON_DAY}`, 6 * 60 * 60_000);

async function fetchProvider(
  url: string,
  name: string
): Promise<ProviderResult> {
  const cacheKey = url.replace(/&date=.*/, "");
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
          missingKeyNegativeCache.set(cacheKey, Date.now() + 6 * 3_600_000);
          try { globalThis.localStorage?.setItem(MISSING_KEY, JSON.stringify(Object.fromEntries(missingKeyNegativeCache))); } catch { /* sem espaço */ }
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

/** Basquetebol europeu e do resto do mundo, através do nosso servidor. */
async function fetchWorld(date: string): Promise<ProviderResult> {
  const name = "Basquetebol europeu";
  if (typeof window === "undefined") return { events: [], ok: true, name };
  try {
    const response = await fetch(`/api/modalidades?dia=${date}`, { headers: { accept: "application/json" }, signal: timeoutSignal(12_000) });
    if (!response.ok) return { events: [], ok: false, name };
    const { jogos } = (await response.json()) as { jogos?: WorldGame[] };
    return { events: (Array.isArray(jogos) ? jogos : []).map(worldEvent), ok: true, name };
  } catch {
    return { events: [], ok: false, name };
  }
}

/** ESPN scoreboards plus free-tier server-side provider proxies. Only real records & published odds are analyzed. */
export async function loadMultiSportBoard(
  offset = 0,
  force = false,
  options?: { includeExpandedSports?: boolean; /** Chamado a cada fonte que responde, para mostrar já o que há. */ onPartial?: (board: MultiSportBoard) => void }
): Promise<MultiSportBoard> {
  const expanded = Boolean(options?.includeExpandedSports);
  const date = dateKey(offset);
  const cacheKey = `${date}:${expanded ? "expanded" : "core"}${LISBON_DAY}`;
  const hit = cache.get(cacheKey);
  if (!force && hit && hit.expires > Date.now()) return hit.board;

  const pending = boardInflight.get(cacheKey);
  if (pending && !force) return pending;

  const task = (async (): Promise<MultiSportBoard> => {
    const espnList = competitionsOn(date, expanded), night = dateKey(offset - 1), nightList = competitionsOn(night, expanded).filter((c) => LATE_SPORTS.has(c.sport));
    // A ESPN conta o dia pelos Estados Unidos: os jogos da madrugada vêm na véspera, e os da madrugada seguinte vêm neste dia.
    const onThisDay = async (task: ReturnType<typeof fetchCompetition>) => { const result = await task; return { ...result, events: result.events.filter((e) => lisbonDay(e.start) === date) }; };

    const early = new Map<string, MultiSportEvent>();
    let told = 0;
    const seen = <T extends { events: MultiSportEvent[] }>(task: Promise<T>): Promise<T> => !options?.onPartial ? task : task.then((result) => {
      for (const event of result.events) early.set(event.id, event);
      if (result.events.length && Date.now() - told > 400) { told = Date.now(); options.onPartial!({ events: [...early.values()], failedCompetitions: [], status: "partial", generatedAt: new Date().toISOString() }); }
      return result;
    });
    const results = await Promise.all(([
      ...espnList.map((config) => (LATE_SPORTS.has(config.sport) ? onThisDay(fetchCompetition(config, date, force)) : fetchCompetition(config, date, force))),
      ...nightList.map((config) => onThisDay(fetchCompetition(config, night))),
      ...(typeof window === "undefined" ? [] : [fetchWorld(date)]),
      fetchProvider(
        "/api/multi-sport?sport=handball&date=" + date,
        "Andebol · chave gratuita"
      ),
      ...(API_SPORTS_LIGADA ? [fetchProvider("/api/multi-sport?sport=volleyball&date=" + date, "Voleibol · chave gratuita")] : []),
      fetchProvider(
        "/api/multi-sport?sport=futsal&date=" + date,
        "Futsal · chave gratuita"
      ),
      fetchProvider(
        "/api/multi-sport-live",
        "Resultados em direto · chave gratuita"
      ),
      fetchProvider("/api/cs2", "CS2 · chave gratuita"),
    ]).map(seen));

    const byId = new Map<string, MultiSportEvent>();
    for (const result of results) {
      for (const event of result.events) byId.set(event.id, event);
    }
    const events = [...byId.values()].sort((a, b) => {
      const rank = (p: MultiSportEvent["phase"]) =>
        p === "in" ? 0 : p === "pre" ? 1 : 2;
      return rank(a.phase) - rank(b.phase) || a.start.localeCompare(b.start);
    });
    const failedCompetitions = [...new Set(results.filter((x) => !x.ok).map((x) => x.name))];
    const status: MultiSportBoard["status"] =
      results.every((x) => !x.ok)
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

export const COMPETITION_NAMES: ReadonlySet<string> = new Set([...SPORT_LEAGUES.map((config) => config.name), ...WORLD_NAMES]);

/** Andebol e voleibol da Europa, para pedir só estes. */
export const API_SPORTS = { handball: "Andebol, fonte própria", volleyball: "Voleibol, fonte própria" } as const;

export async function loadMultiSportEventsForDateStr(
  dateYyyyMmDd: string,
  includeExpandedSports = true,
  onlyCompetitions?: ReadonlySet<string>,
  /** Cada prova que chega, para não se esperar pela mais lenta. */
  onPart?: (events: MultiSportEvent[]) => void
): Promise<MultiSportEvent[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYyyyMmDd)) return [];
  const espnList = competitionsOn(dateYyyyMmDd, includeExpandedSports).filter((config) => !onlyCompetitions || onlyCompetitions.has(config.name));
  const wantsWorld = !onlyCompetitions || [...onlyCompetitions].some((name) => WORLD_NAMES.has(name));
  const results = await Promise.all([
    ...espnList.map((config) => fetchCompetition(config, dateYyyyMmDd)),
    ...(wantsWorld ? [fetchWorld(dateYyyyMmDd)] : []),
    ...(typeof window === "undefined" || !API_SPORTS_LIGADA ? [] : (["handball", "volleyball"] as const).filter((sport) => !onlyCompetitions || onlyCompetitions.has(API_SPORTS[sport])).map((sport) => fetchProvider(`/api/multi-sport?sport=${sport}&date=${dateYyyyMmDd}`, API_SPORTS[sport]))),
  ].map((job) => (onPart ? job.then((result) => { onPart(result.events); return result; }) : job)));
  const byId = new Map<string, MultiSportEvent>();
  for (const result of results) {
    for (const event of result.events) byId.set(event.id, event);
  }
  return [...byId.values()];
}

type RawStat = { name?: string; label?: string; displayName?: string; shortDisplayName?: string; displayValue?: string; value?: number | string };
type RawStandingsEntry = { stats?: RawStat[]; team?: { displayName?: string; abbreviation?: string } };
type RawStandingsGroup = { name?: string; shortName?: string; standings?: { entries?: RawStandingsEntry[] } };
type StandingsPayload = { children?: RawStandingsGroup[]; standings?: RawStandingsGroup["standings"] };
type RawBoxTeam = { homeAway?: string; statistics?: RawStat[] };
type RawPrice = { open?: { line?: string; odds?: string }; close?: { line?: string; odds?: string } };
type EventSummaryPayload = {
  header?: { competitions?: Array<{ status?: { type?: { state?: string } } }> };
  boxscore?: { teams?: RawBoxTeam[] };
  injuries?: Array<{ team?: { displayName?: string }; injuries?: Array<{ status?: string; athlete?: { displayName?: string } }> }>;
  pickcenter?: Array<{ provider?: { name?: string }; pointSpread?: { home?: RawPrice }; total?: { over?: RawPrice }; moneyline?: { home?: RawPrice; away?: RawPrice } }>;
  predictor?: { homeTeam?: { gameProjection?: string | number }; awayTeam?: { gameProjection?: string | number } };
  seasonseries?: Array<{ summary?: string; title?: string }>;
};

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
      const raw = await fetchCachedEspnJson<StandingsPayload>({
        cacheKey: `ms:standings:${espnSport}:${slug}`,
        ttlMs: 30 * 60_000,
        staleTtlMs: 24 * 60 * 60_000,
        persist: true,
        proxyPath: `/api/espn/multi-sport/standings?espnSport=${encodeURIComponent(espnSport)}&slug=${encodeURIComponent(slug)}`,
        directUrl: `https://site.api.espn.com/apis/v2/sports/${espnSport}/${slug}/standings`,
        timeoutMs: 7500,
      });
      const children: RawStandingsGroup[] = Array.isArray(raw.children)
        ? raw.children
        : raw.standings
          ? [{ name: leagueMeta?.name ?? "Tabela", standings: raw.standings }]
          : [];

      const groups: MultiSportStandingsGroup[] = children.map((group) => {
        const entriesRaw: RawStandingsEntry[] = group?.standings?.entries ?? [];
        const entries: MultiSportStandingEntry[] = entriesRaw.map((entry, idx) => {
          const stats = Array.isArray(entry.stats) ? entry.stats : [];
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
          const wins = getNum(["wins"]), losses = getNum(["losses"]);
          // NHL, NFL e MLB publicam os pontos da época inteira: a análise precisa deles por jogo.
          const games = getNum(["gamesPlayed"]) ?? (wins ?? 0) + (losses ?? 0) + (getNum(["otLosses", "overtimeLosses"]) ?? 0) + (getNum(["ties"]) ?? 0);
          const perGame = (average: string, total: string) => {
            const known = getVal([average]);
            if (known !== null) return known;
            const sum = getNum([total]);
            return sum === null || games < 1 ? null : (sum / games).toFixed(2);
          };
          return {
            rank: getNum(["playoffSeed", "rank"]) ?? idx + 1,
            team: String(entry.team?.displayName ?? "Equipa"),
            abbreviation: String(entry.team?.abbreviation ?? ""),
            wins,
            losses,
            winPct: getNum(["winPercent", "leagueWinPercent"]),
            avgFor: perGame("avgPointsFor", "pointsFor"),
            avgAgainst: perGame("avgPointsAgainst", "pointsAgainst"),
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
      const raw = await fetchCachedEspnJson<EventSummaryPayload>({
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

      const boxTeams: RawBoxTeam[] = Array.isArray(raw.boxscore?.teams)
        ? raw.boxscore.teams
        : [];
      const teamStats: Array<{ name: string; home: string; away: string }> = [];
      if (boxTeams.length >= 2) {
        const home =
          boxTeams.find((t) => t.homeAway === "home") ?? boxTeams[0];
        const away =
          boxTeams.find((t) => t.homeAway === "away") ?? boxTeams[1];
        const mapStats = (t: RawBoxTeam) => {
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
        .map((team) => ({
          team: String(team.team?.displayName ?? "Equipa"),
          items: (team.injuries ?? []).slice(0, 6).map((i) => ({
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
