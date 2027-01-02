import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
/**
 * Recolha gratuita de dados, corrida pelo GitHub Actions (.github/workflows/recolher-dados.yml).
 *
 * 1. Atualiza o histórico de resultados das ligas seguidas.
 * 2. Grava os prognósticos e os votos dos agentes antes de cada jogo.
 *    Guarda também as escolhas do dia e o Elo de clubes.
 * 3. Fecha os jogos terminados com o resultado e a odd de fecho.
 * 4. Lê a pressão e os onzes dos jogos recentes e cria o perfil de cada equipa.
 * 5. Mede a previsão e cada agente, e aprende com os jogos terminados.
 *
 * 6. Atualiza o Elo das outras modalidades (scripts/recolher-modalidades.ts).
 *
 * No fim sela o que gravou (scripts/selar.ts), para qualquer alteração posterior se notar.
 *
 * Só guarda dados públicos de jogos: nenhuma aposta, conta ou conversa.
 * Uso: node --experimental-strip-types scripts/recolher.ts --dir=dados
 */
import { withAbsentees, type AbsenceRow } from "../server/baixas-jogo.ts";
import { measureAbsences } from "../src/lib/baixas.ts";
import { applyManuals } from "./manuais.ts";
import { watchAgents } from "./vigiar-agentes.ts";
import { APP_URL } from "../src/lib/app-url.ts";
import fs from "node:fs";
import path from "node:path";
import { loadMatchAgentContext, runMatchAgents, type MatchAgentReport } from "../src/lib/agent-engine.ts";
import { TIERS } from "../src/lib/bet-tiers.ts";
import { buildClubElo, clubEloFor, hasClubElo, isClubCup, setClubElo, type ClubElo } from "../src/lib/club-elo.ts";
import { RACE_VERSION, raceDates, SEASON_LEAGUES, simulateSeason, titleRace, type RacePoint, type RaceStore, type SeasonFile } from "../src/lib/epoca.ts";
import { packHistory, parseMonth, unpackHistory, type HistoryRow, type MonthGame } from "../src/lib/espn-month.ts";
import { fetchSoccerSummaryRaw } from "../src/lib/espn-cache.ts";
import { buildSnapshot, fairFromOdds, recordForecast, summariseEvidence, triple, type EvidenceFile, type EvidenceRecord, type EvidenceResult } from "../src/lib/evidence.ts";
import { dayOf, allFootball, buildDayPicks, buildLongPicks, buildWidePicks, calledOffGames, inWideRange, wideChances, marketKey, toSavedPick, PICKS_SHOWN, PUBLIC_DAYS, updateSavedPicks, type DayPick, type PublicPicks, type SavedPick } from "../src/lib/day-picks.ts";
import { fetchFootballBoardByDateDirect, footballDateKey, forecastProbabilities, impliedTotalGoals, readOdds, type MatchView } from "../src/lib/football.ts";
import { analysePressure, type CompactPlays } from "../src/lib/match-pressure.ts";
import { COLLECTED_LEAGUE_IDS } from "../src/lib/priority-leagues.ts";
import { setCouncil, type CouncilFile } from "../src/lib/conselho.ts";
import { OPEN_LEAGUE_IDS, type OpenFile } from "../src/lib/open-leagues.ts";
import { dayBetCandidates, updateDayBets, type DayPrices } from "../src/lib/aposta-dia.ts";
import { learn } from "../src/lib/learning.ts";
import { resolveBinaryMarketOutcome } from "../src/lib/calibration.ts";
import type { SpecialFile, SpecialPick } from "../src/lib/especiais.ts";
import { PRIORITY_LEAGUE_IDS } from "../src/lib/priority-leagues.ts";
import { collectCards } from "./cartoes.ts";
import { collectMultis } from "./multiplas.ts";
import { collectSpecials } from "./especiais.ts";
import type { MultiFile, MultiPick } from "../src/lib/multiplas.ts";
import { pausedTypes, typeStates, type TypeRow } from "../src/lib/tipos.ts";
import { closingChance, closingGoalsChance } from "../src/lib/qualidade.ts";
import { hasReliableForecast } from "../src/lib/safest-line.ts";
import { buildProfiles, type GameSheet, type PlayerRef, type SideGame, type TeamProfile } from "../src/lib/team-profile.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import { collectPoints, collectSportPicks } from "./pontos-modalidades.ts";
import { measureLive } from "./medir-vivo.ts";
import { collectHalls } from "./pavilhoes.ts";
import { collectHallTables } from "./tabelas-pavilhao.ts";
import { collectFinals } from "./finais.ts";
import { collectOpen } from "./recolher-abertos.ts";
import { collectLive } from "./vivo.ts";
import { counted } from "../src/lib/conversa.ts";
import { collectPlaces } from "./lugares.ts";
import { learnCouncil } from "./aprender.ts";
import { collectPrices, notePrices, type PriceState } from "./mercado.ts";
import { MARKET_VERSION, setMarketRatings, type MarketFile, type PriceRow } from "../src/lib/market-strength.ts";
import { sealAll } from "./selar.ts";
import { updateCounts, type CountFile } from "../src/lib/contagem.ts";
import { archivePicks, EMPTY_MONTH, looksLost, type ArchiveIndex, type ArchiveMonth } from "../src/lib/arquivo.ts";
import { reviewPicks, updateEvolution, type Evolution } from "../src/lib/evolucao.ts";
import { setLearned } from "../src/lib/learned.ts";
import type { Learning } from "../src/lib/learning.ts";
import type { PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import { collectSports } from "./recolher-modalidades.ts";
import { addOpenGames } from "../server/open-games.ts";
import { fetchMatchPlays } from "../server/espn-proxy.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const HISTORY_MONTHS = 18, MONTH_REQUESTS = 300, CONTEXTS = 60, SETTLEMENTS = 120, SHEETS = 120, PRICE_REQUESTS = 900;
const PAUSE_MS = 120;

type State = { meses: Record<string, string>; ultima: string | null; semDados?: Record<string, string>; nomes?: Record<string, string>; odds?: PriceState };
type SheetFile = Record<string, GameSheet>;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Cantos e remates vêm do marcador; os amarelos só do resumo do jogo. */
function finalStats(result: MonthGame, raw: Record<string, unknown>): NonNullable<EvidenceResult["est"]> {
  type Team = { team?: { id?: string }; statistics?: Array<{ name?: string; displayValue?: string }> };
  const teams = (raw.boxscore as { teams?: Team[] } | undefined)?.teams ?? [];
  const yellow = (id: string) => Number(teams.find((t) => t.team?.id === id)?.statistics?.find((s) => s.name === "yellowCards")?.displayValue ?? NaN);
  const pair = (h: number | null | undefined, a: number | null | undefined): [number, number] | undefined =>
    Number.isInteger(h) && Number.isInteger(a) ? [h as number, a as number] : undefined;
  const cantos = pair(result.homeCorners, result.awayCorners), enquadrados = pair(result.homeShotsOnTarget, result.awayShotsOnTarget);
  const amarelos = pair(yellow(result.homeId), yellow(result.awayId));
  return { ...(cantos ? { cantos } : {}), ...(enquadrados ? { enquadrados } : {}), ...(amarelos ? { amarelos } : {}) };
}

/** As ausências pedem uma chave que só o servidor tem: a recolha lê-as da app publicada. */
async function readAppAbsences(day: string): Promise<AbsenceRow[]> {
  const response = await fetch(`${APP_URL}/api/casas?baixas=${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as { faltas?: AbsenceRow[] };
  return Array.isArray(body.faltas) ? body.faltas : [];
}

/** As casas comparam-se no servidor, que tem a chave; aqui só se lê o melhor preço das candidatas de hoje. */
type AppPrices = { melhores: DayPrices; /** Hipótese das casas perto do início de cada escolha. */ fechos: Record<string, number> };
async function readAppPrices(): Promise<AppPrices> {
  const response = await fetch(`${APP_URL}/api/casas?candidatas=1`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as Partial<AppPrices>;
  return { melhores: body.melhores ?? {}, fechos: body.fechos ?? {} };
}

export async function collect(options: { dir: string; now?: Date; version?: string; leagues?: string[]; sports?: boolean; pauseMs?: number; prices?: number; log?: (line: string) => void }) {
  const { dir } = options;
  const startedAt = Date.now();
  const now = options.now ?? new Date();
  const nowMs = now.getTime(), nowIso = now.toISOString();
  const leagues = options.leagues ?? COLLECTED_LEAGUE_IDS;
  const wait = options.pauseMs ?? PAUSE_MS;
  const log = options.log ?? ((line: string) => console.log(line));
  const read = <T>(name: string, fallback: T): T => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as T; }
    catch (error) {
      // Um ficheiro estragado não pode ser trocado por um vazio: isso apagava o registo.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
      throw new Error(`Ficheiro de dados ilegível: ${name}`);
    }
  };
  /** `kept`: o que valia da versão anterior, quando se retiraram de propósito linhas falsas. A proteção compara com isso. */
  const write = (name: string, value: unknown, kept?: unknown) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = JSON.stringify(value);
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* ficheiro novo */ }
    if (size && kept !== undefined) size = Buffer.byteLength(JSON.stringify(kept));
    if (looksLost(name, size, Buffer.byteLength(text))) { log(`protegido: ${name} ia passar de ${size} para ${Buffer.byteLength(text)} bytes; fica a versão anterior`); return; }
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
  };
  const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);
  const monthBack = (n: number) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1));
    return d.toISOString().slice(0, 7);
  };

  /** Um passo que falha não estraga os outros: os agentes dele ficam com o que já sabiam e tentam na próxima recolha. */
  const stuck: Record<string, string> = {};
  const failed = (step: string, error: unknown, ...agents: string[]) => { const text = error instanceof Error ? error.message : String(error); log(`${step}: ${text}`); for (const id of agents) stuck[id] = text.slice(0, 120); };

  await applyManuals({ read, write, log, now: nowMs });

  // 1. Histórico
  const state = read<State>("estado.json", { meses: {}, ultima: null });
  const recent = new Map<string, MonthGame>();
  const voided = new Set<string>();
  const history: HistoricalMatchResult[] = [];
  let requests = 0, failures = 0;
  // Os meses mais recentes de todas as ligas primeiro.
  const rows = new Map(leagues.map((l) => [l, new Map(read<HistoryRow[]>(`historico/${l}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]))]));
  for (let back = 0; back < HISTORY_MONTHS; back++) {
    const month = monthBack(back);
    for (const league of leagues) {
      const key = `${league}:${month}`;
      // Um mês fica fechado quando foi lido já depois de acabar, com folga para correções.
      const closedAt = Date.parse(`${monthBack(back - 1)}-01T00:00:00Z`) + 4 * DAY;
      const done = state.meses[key] && Date.parse(state.meses[key]) > closedAt;
      // A ESPN não publica algumas ligas: volta a tentar passada uma semana.
      const unsupported = nowMs - Date.parse(state.semDados?.[key] ?? "") < 7 * DAY;
      if ((done && back > 1) || unsupported || requests >= MONTH_REQUESTS) continue;
      requests += 1;
      try {
        const response = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${month.replace("-", "")}&limit=400`,
          { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
        if (response.status === 400 || response.status === 404) {
          (state.semDados ??= {})[key] = nowIso;
          await pause(wait);
          continue;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const parsed = parseMonth(await response.json(), league);
        const target = rows.get(league)!;
        for (const game of parsed.jogos) {
          target.set(`${game.kickoff}|${game.home}|${game.away}`, packHistory(game));
          if (back <= 1) recent.set(game.id, game);
        }
        parsed.anulados.forEach((id) => voided.add(id));
        state.meses[key] = nowIso;
      } catch (error) {
        failures += 1;
        if (failures <= 5) log(`histórico ${key}: ${error instanceof Error ? error.message : error}`);
      }
      await pause(wait);
    }
  }
  if (requests > 0 && failures === requests) throw new Error("A ESPN não respondeu a nenhum pedido.");
  for (const [league, map] of rows) {
    const list = [...map.values()].filter((r) => nowMs - Date.parse(r[0]) < (HISTORY_MONTHS + 1) * 31 * DAY).sort((a, b) => a[0].localeCompare(b[0]));
    if (list.length) write(`historico/${league}.json`, list);
    history.push(...unpackHistory(league, list));
  }
  const eloBefore = new Map<HistoricalMatchResult, ClubElo>();
  const clubElo = buildClubElo(history, nowIso, (g, elo) => { if (elo.games[0] + elo.games[1]) eloBefore.set(g, elo); });
  setClubElo(clubElo);
  if (Object.keys(clubElo.clubes).length) write("clubes.json", clubElo);
  const ligas = Object.fromEntries(Object.keys(SEASON_LEAGUES).flatMap((id) => { const table = simulateSeason(history, id, nowMs); return table ? [[id, table]] : []; }));
  const saved = read<RaceStore | null>("corrida.json", null);
  const race: RaceStore = saved?.v === RACE_VERSION ? saved : { v: RACE_VERSION, ligas: {} };
  const corrida: NonNullable<SeasonFile["corrida"]> = {};
  const eloAt = new Map<number, ReturnType<typeof buildClubElo>>();
  for (const [id, table] of Object.entries(ligas)) {
    const dates = raceDates(history, id, nowMs), old = race.ligas[id] ?? {};
    const points: Record<string, RacePoint> = {};
    for (const at of dates) {
      const day = new Date(at).toISOString().slice(0, 10);
      if (old[day]) { points[day] = old[day]; continue; }
      // Só com o que se sabia nessa segunda-feira.
      if (!eloAt.has(at)) eloAt.set(at, buildClubElo(history.filter((g) => Date.parse(g.kickoff) < at), day));
      setClubElo(eloAt.get(at)!);
      const rows = simulateSeason(history, id, at, { runs: 2000 });
      if (rows) points[day] = Object.fromEntries(rows.map((r) => [r.equipa, r.zonas.titulo ?? 0]));
    }
    race.ligas[id] = points;
    const line = titleRace(points, dates, table, nowMs);
    if (line) corrida[id] = line;
  }
  setClubElo(clubElo);
  write("corrida.json", race);
  write("epoca.json", { em: nowIso, ligas, corrida } satisfies SeasonFile);
  log(`histórico: ${history.length} jogos, ${requests} pedidos, ${failures} falhas`);

  // Odds dos jogos passados, para saber o que as casas viam e o modelo não. Sem elas fica o modelo.
  const priced = leagues.filter((id) => !isClubCup(id) && hasClubElo(id));
  const prices = await collectPrices({ read, write, leagues: priced, recent: [...recent.values()], state: (state.odds ??= { meses: {}, semOdds: {} }), now: nowMs, budget: options.prices ?? PRICE_REQUESTS, log })
    .catch((error) => { log(`odds passadas: ${error instanceof Error ? error.message : error}`); return new Map<string, Map<string, PriceRow>>(); });

  // O conselho aprende com todos os jogos acabados e fica logo pronto para os de hoje. Uma falha aqui não estraga o resto.
  try {
    const leagueRows = new Map(leagues.map((id) => [id, history.filter((g) => g.leagueId === id)] as const));
    const openRows = [...OPEN_LEAGUE_IDS].map((id) => [id, unpackHistory(id, read<HistoryRow[]>(`historico/${id}.json`, []))] as const);
    const council = learnCouncil({ prices: (id) => [...(prices.get(id)?.values() ?? read<PriceRow[]>(`mercado/${id}.json`, []))], eloAfter: clubEloFor, leagues: new Map([...leagueRows, ...openRows]), open: OPEN_LEAGUE_IDS, eloBefore: (g) => eloBefore.get(g) ?? null, before: read<CouncilFile | null>("conselho.json", null), now: nowIso });
    write("conselho.json", council.file);
    write("conselho-equipas.json", council.states);
    setCouncil(council.file, council.states);
    const market: MarketFile = { v: MARKET_VERSION, em: nowIso, odds: council.odds, grupos: council.market, ligas: council.ratings };
    write("mercado.json", market);
    setMarketRatings(market);
    log(`odds dos jogos anteriores: ${council.odds} jogos, ${Object.entries(council.market).map(([id, t]) => `${id} ${t.jogos} de teste ${t.ativa ? "em uso" : "fora"} (${(t.depois - t.antes).toFixed(4)})`).join(", ")}`);
    log(`conselho: ${Object.entries(council.file.grupos).map(([id, g]) => `${id} ${g.jogos} jogos ${g.ativa ? "em uso" : "a aprender"}${g.teste ? ` (${(g.teste.depois - g.teste.antes).toFixed(4)})` : ""}`).join(", ")}`);
  } catch (error) { failed("conselho", error, "conselho", "odds"); }

  // 2. Prognósticos antes do jogo
  const evidence = new Map<string, EvidenceFile>();
  const file = (month: string) => {
    if (!evidence.has(month)) evidence.set(month, read<EvidenceFile>(`previsoes/${month}.json`, { agentes: [], jogos: {} }));
    return evidence.get(month)!;
  };
  let contexts = 0;
  const leagueHistory = (league: string) => history.filter((row) => row.leagueId === league);
  const recordedIds = new Set<string>();
  // As mesmas escolhas que a página Prognósticos mostra, gravadas antes dos jogos para serem iguais para todos.
  const openFile = read<OpenFile | null>("abertos/jogos.json", null);
  // Dados parados há dias não servem para escolher; os resultados continuam a fechar o que já estava gravado.
  const openGames = await collectFinals({ read, write, games: openFile?.jogos ?? [], now: new Date(nowMs), log })
    .catch((error: unknown) => { log(`resultados finais: ${error instanceof Error ? error.message : error}`); return openFile?.jogos ?? []; });
  const openFresh = nowMs - Date.parse(openFile?.em ?? "") < 4 * DAY;
  const allSheets = [2, 1, 0].flatMap((n) => Object.values(read<SheetFile>(`fichas/${monthBack(n)}.json`, {}))), weight = measureAbsences(allSheets), profilesNow = read<Record<string, TeamProfile>>("equipas.json", {});
  write("baixas.json", { em: nowIso, ...weight });
  log(`peso das ausências: ataque ${weight.ataque}, defesa ${weight.defesa}, medido em ${weight.jogos} equipas`);
  const pastPicks = read<PublicPicks | null>("escolhas.json", null)?.escolhas ?? [];
  // Um tipo em pausa testa-se nos prognósticos gravados: a hipótese que se deu antes do jogo e o que aconteceu.
  file(monthKey(nowMs)); file(monthBack(1));
  type Tried = TypeRow & { market: string };
  // As de mais jogos têm tipos que o prognóstico não grava: refazem-se com os golos e as percentagens de antes do jogo.
  const wideTrial = (g: EvidenceRecord): Tried[] => {
    const { p: [home, draw, away], x, odds } = g.ultima, raw = { home, draw, away };
    return wideChances({ phase: "pre", homeXg: x[0], awayXg: x[1], modelRaw: raw, consensus: odds ? { ...raw } as MatchView["consensus"] : null, odds: odds ? { home: odds[0], draw: odds[1], away: odds[2] } as MatchView["odds"] : null, marketTotal: null }).flatMap(({ market, probability }) => {
      const won = inWideRange(probability) ? resolveBinaryMarketOutcome(market, g.resultado!.g[0], g.resultado!.g[1]) : null;
      return won === null ? [] : [{ market: `${market}+`, probability, won, kickoff: g.inicio }];
    });
  };
  const tried = [...evidence.values()].flatMap((book) => Object.values(book.jogos)).flatMap((g): Tried[] => (!g.resultado || g.anulado ? [] : [...wideTrial(g), ...Object.entries({ ...g.ultima.mk, "BTTS — Não": 1 - (g.ultima.mk["BTTS — Sim"] ?? 1) }).flatMap(([market, probability]) => {
    const won = probability >= 0.45 && probability <= 0.95 ? resolveBinaryMarketOutcome(market, g.resultado!.g[0], g.resultado!.g[1]) : null;
    const long = probability >= 0.25 && probability <= 0.5 ? resolveBinaryMarketOutcome(market, g.resultado!.g[0], g.resultado!.g[1]) : null;
    return [...(won === null ? [] : [{ market, probability, won, kickoff: g.inicio }]), ...(long === null ? [] : [{ market: `${market}++`, probability, won: long, kickoff: g.inicio }])];
  })]));
  const tipos = typeStates<Tried>(pastPicks.map((p) => ({ ...p, market: marketKey(p) })), tried, (r) => r.market), pausados = pausedTypes(tipos);
  if (pausados.size) log(`tipos de aposta em pausa: ${tipos.flatMap((t) => (t.pausa ? [`${t.tipo} (${t.pausa.antes.certas} em ${t.pausa.antes.n}; no teste ${t.pausa.teste.certas} em ${t.pausa.teste.n}, previstas ${t.pausa.teste.previstas})`] : [])).join(", ")}`);
  const multiPool: MultiPick[] = [];
  const allReports = new Map<string, MatchAgentReport>(), shownPicks: DayPick[] = [], pickMatches: MatchView[] = [], dayMatches: MatchView[] = [], learned = read<Learning | null>("aprendizagem.json", null);
  for (const offset of [0, 1]) {
    const board = await fetchFootballBoardByDateDirect(footballDateKey(offset), history, { leagueIds: leagues, workers: 3, pauseMs: wait });
    if (options.sports !== false) {
      const missing = await readAppAbsences(footballDateKey(offset)).catch((error: unknown) => { log(`ausências: ${error instanceof Error ? error.message : error}`); return []; });
      board.matches = withAbsentees(board.matches, missing, profilesNow, weight, leagueHistory);
      log(`ausências: ${missing.length} jogadores, ${board.matches.filter((m) => m.baixas).length} jogos com titulares de fora`);
    }
    const reports = new Map<string, MatchAgentReport>();
    for (const match of board.matches) {
      const left = Date.parse(match.kickoff) - Date.now();
      if (match.phase !== "pre" || !(left > 0) || left > 36 * HOUR || !hasReliableForecast(match) || recordedIds.has(match.id)) continue;
      // Onzes, lesões e tabela só interessam perto do jogo.
      const context = left < 8 * HOUR && contexts < CONTEXTS ? (contexts += 1, await loadMatchAgentContext(match.leagueId, match.id).catch(() => null)) : null;
      // Com o histórico o estudo inclui remates e cantos, como na aplicação.
      const report = runMatchAgents(match, context, null, { historicalResults: leagueHistory(match.leagueId) });
      reports.set(match.id, report);
      for (const vote of report.agentConsensus.votes) (state.nomes ??= {})[vote.id] = vote.agent;
      const target = file(monthKey(Date.parse(match.kickoff)));
      const snapshot = buildSnapshot({
        now: new Date().toISOString(), version: options.version ?? "local",
        forecast: forecastProbabilities(match), modelRaw: match.modelRaw, odds: match.odds, homeXg: match.homeXg, awayXg: match.awayXg,
        markets: match.markets, votes: report.agentConsensus.votes,
        bets: report.preMatchStudy?.topOpportunities, goalsOdds: impliedTotalGoals(match.marketTotal) !== null,
      }, target.agentes);
      if (recordForecast(target, match.id, { liga: match.leagueId, casa: match.home, fora: match.away, inicio: match.kickoff }, snapshot)) recordedIds.add(match.id);
    }
    const open = addOpenGames({ ...board, feedStatus: "available" }, openFresh ? openGames : [], footballDateKey(offset)).matches;
    // O que se aprendeu só entra nas escolhas: a prova continua a gravar os números de origem, senão aprendia consigo mesma.
    setLearned(learned);
    const day = buildDayPicks({ matches: open, reports, past: pastPicks, pausados });
    const long = buildLongPicks({ matches: open, reports, past: pastPicks, pausados });
    setLearned(null);
    // Um jogo pode entrar nas múltiplas com a aposta mais segura que lhe encontrámos.
    multiPool.push(...[...day.cautelosas, ...day.normais, ...day.arriscadas].map(({ match, bet, tier }): MultiPick => ({ ...toSavedPick(match, bet, tier), agentes: bet.fromAgents, firme: Boolean(match.odds), logos: [match.homeTeam?.logo ?? null, match.awayTeam?.logo ?? null] })));
    shownPicks.push(...TIERS.flatMap(({ id }) => day[id].slice(0, PICKS_SHOWN)), ...long);
    for (const [id, report] of reports) allReports.set(id, report);
    pickMatches.push(...open.filter((m) => m.phase === "pre"));
    dayMatches.push(...board.matches);
  }
  try { log(`odds de jogos por disputar: ${notePrices({ read, write, games: pickMatches, open: openGames, now: nowMs })} novas`); }
  catch (error) { log(`odds por disputar: ${error instanceof Error ? error.message : error}`); }
  const recorded = recordedIds.size;
  log(`prognósticos gravados: ${recorded}`);

  // 3. Resultados
  file(monthKey(nowMs)); file(monthBack(1));
  const summaries = new Map<string, Record<string, unknown>>();
  const summary = async (league: string, id: string) => {
    if (!summaries.has(id)) { summaries.set(id, await fetchSoccerSummaryRaw(league, id, "post")); await pause(wait); }
    return summaries.get(id)!;
  };
  const ended = [
    ...[...recent.values()].filter((g) => !g.prolongamento).map((g) => ({ id: g.id, homeScore: g.homeGoals, awayScore: g.awayGoals })),
    ...openGames.flatMap((g) => (g.resultado ? [{ id: g.id, homeScore: g.resultado[0], awayScore: g.resultado[1] }] : [])),
  ].map((g) => ({ ...g, phase: "post", detail: "FT" }) as MatchView);
  const before = read<PublicPicks | null>("escolhas.json", null);
  const off = calledOffGames(dayMatches, voided, before?.escolhas ?? [], nowMs);
  if (off.length) log(`jogos que não se fazem: ${off.length}`);
  const board = [...pickMatches, ...ended, ...off], first = updateSavedPicks(before?.escolhas ?? [], shownPicks, board, nowMs, PUBLIC_DAYS);
  let settled = 0;
  for (const book of evidence.values()) {
    for (const [id, game] of Object.entries(book.jogos)) {
      if (game.resultado || game.anulado || Date.parse(game.inicio) > nowMs - 2 * HOUR) continue;
      if (voided.has(id) || recent.get(id)?.prolongamento) { game.anulado = true; continue; }
      const result = recent.get(id);
      if (!result || settled >= SETTLEMENTS) continue;
      try {
        const raw = await summary(game.liga, id);
        const pick = raw.pickcenter as Array<Parameters<typeof readOdds>[0]> | undefined;
        const close = (Array.isArray(pick) ? pick : []).map((o) => readOdds(o)).find(Boolean) ?? null;
        game.resultado = { g: [result.homeGoals, result.awayGoals], fecho: close ? triple(close) : null, golos: result.golos, vermelhos: result.vermelhos, est: finalStats(result, raw) };
        settled += 1;
      } catch { /* fica para a próxima recolha */ }
    }
  }
  for (const [month, book] of evidence) if (Object.keys(book.jogos).length) write(`previsoes/${month}.json`, book);
  log(`jogos fechados: ${settled}`);
  const closing = new Map([...evidence.values()].flatMap((book) => Object.entries(book.jogos).map(([id, game]) => [id, fairFromOdds(game.resultado?.fecho)] as const)));
  // Fica a primeira odd vista: comparar com o fecho uma odd lida à mesma hora daria sempre vantagem.
  const bookOf = (best: { casa: string; odd: number } | undefined, p: SavedPick) => (best && !p.melhor ? { melhor: { casa: best.casa, odd: Number(best.odd.toFixed(2)) } } : {});
  const app = await readAppPrices().catch((): AppPrices => ({ melhores: {}, fechos: {} })), bestOdds = app.melhores;
  const closingGoals = new Map<string, PriceRow>([...prices.values()].flatMap((league) => [...league.values()].map((r): [string, PriceRow] => [`${r[0]}|${r[1]} – ${r[2]}`, r])));
  const withClose = <T extends SavedPick>(p: T): T => {
    const fechoP = p.won === undefined ? null : p.fechoP ?? closingChance(p.market, closing.get(p.matchId) ?? null) ?? closingGoalsChance(p.market, closingGoals.get(`${p.kickoff}|${p.match}`)) ?? app.fechos[`${p.matchId}|${p.market}`] ?? null;
    return fechoP === null ? p : { ...p, fechoP: Number(fechoP.toFixed(4)) };
  };
  const destaques = updateDayBets(before?.destaques ?? [], [...pickMatches, ...ended], voided, nowMs, PUBLIC_DAYS, bestOdds).map(withClose);
  // Os outros jogos ficam para o fim: já se sabe o que ficou mesmo gravado e qual é a aposta do dia.
  setLearned(learned);
  const wide = buildWidePicks({ matches: pickMatches, reports: allReports, now: nowMs, past: pastPicks, pausados, gravadas: [...first, ...destaques] });
  setLearned(null);
  const escolhas = updateSavedPicks(first, wide, board, nowMs, PUBLIC_DAYS, true);
  log(`mais jogos: ${escolhas.length - first.length} apostas novas de 1,50 para cima, em ${pickMatches.length} jogos por começar`);
  const signed = escolhas.map((p): SavedPick => {
    if (p.won === undefined) return Date.parse(p.kickoff) > nowMs ? { ...p, ...bookOf(app.melhores[`${p.matchId}|${p.market}`], p), v: options.version ?? "local" } : p;
    return withClose(p);
  });
  const candidatas = dayBetCandidates(pickMatches, dayOf(nowIso), nowMs);
  const latest = destaques[destaques.length - 1];
  log(`aposta do dia: ${latest ? `${latest.day} ${latest.title} (${latest.odds})` : "nenhuma"}`);
  if (signed.length || destaques.length) write("escolhas.json", { em: nowIso, desde: before?.desde ?? nowIso, escolhas: signed, destaques, candidatas, tipos } satisfies PublicPicks);

  // 4. Pressão, onzes e perfis
  const sheets = new Map([0, 1, 2].map((n) => [monthBack(n), read<SheetFile>(`fichas/${monthBack(n)}.json`, {})]));
  // Primeiro as equipas que jogam a seguir: é o perfil delas que faz falta agora.
  const next = new Set([...evidence.values()].flatMap((b) => Object.values(b.jogos)).filter((g) => Date.parse(g.inicio) > nowMs - 2 * HOUR).flatMap((g) => [g.casa, g.fora]));
  const urgent = (g: MonthGame) => Number(next.has(g.home) || next.has(g.away));
  const missing = [...recent.values()]
    .filter((g) => Date.parse(g.kickoff) < nowMs - 2.5 * HOUR && !sheets.get(monthKey(Date.parse(g.kickoff)))?.[g.id])
    .sort((a, b) => urgent(b) - urgent(a) || b.kickoff.localeCompare(a.kickoff)).slice(0, SHEETS);
  let read2 = 0;
  for (const game of missing) {
    try {
      const raw = await summary(game.leagueId, game.id);
      const lineup = (teamId: string): PlayerRef[] => {
        type Roster = { team?: { id?: string }; roster?: Array<{ starter?: boolean; athlete?: { id?: string; displayName?: string }; position?: { abbreviation?: string } }> };
        const block = (Array.isArray(raw.rosters) ? raw.rosters as Roster[] : []).find((r) => r.team?.id === teamId);
        return (block?.roster ?? []).flatMap((p): PlayerRef[] =>
          p.starter && p.athlete?.id ? [[p.athlete.id, p.athlete.displayName ?? "", p.position?.abbreviation ?? ""]] : []);
      };
      const plays = game.jogadas ? await fetchMatchPlays(game.leagueId, game.id, "post") : null;
      if (plays) await pause(wait);
      const pressure = plays?.status === 200 ? analysePressure(plays.body as CompactPlays, game.homeId, game.awayId) : null;
      const side = (own: "home" | "away"): SideGame => {
        const other = own === "home" ? "away" : "home";
        const tilt = pressure?.tilt ?? null;
        return {
          xgf: pressure?.[own].xg ?? null, xga: pressure?.[other].xg ?? null,
          dom: tilt === null ? null : Number((own === "home" ? tilt : 1 - tilt).toFixed(3)),
          onze: lineup(own === "home" ? game.homeId : game.awayId),
        };
      };
      const month = monthKey(Date.parse(game.kickoff));
      const target = sheets.get(month);
      if (!target) continue;
      target[game.id] = { inicio: game.kickoff, liga: game.leagueId, casa: game.homeId, fora: game.awayId, lados: [side("home"), side("away")] };
      read2 += 1;
    } catch { /* fica para a próxima recolha */ }
  }
  for (const [month, value] of sheets) if (Object.keys(value).length) write(`fichas/${month}.json`, value);
  const profiles = buildProfiles([...sheets.values()].flatMap((s) => Object.values(s)));
  write("equipas.json", profiles);
  log(`fichas novas: ${read2}; equipas com perfil: ${Object.keys(profiles).length}`);

  // 5. Medição
  const books = fs.existsSync(path.join(dir, "previsoes"))
    ? fs.readdirSync(path.join(dir, "previsoes")).filter((f) => f.endsWith(".json")).map((f) => read<EvidenceFile>(`previsoes/${f}`, { agentes: [], jogos: {} }))
    : [];
  const summaryFile = summariseEvidence(books, nowIso);
  for (const agent of summaryFile.agentes) agent.nome = state.nomes?.[agent.id];
  write("resumo.json", summaryFile);
  const lessons = learn(books, nowIso);
  const lastMonths = read<ArchiveIndex>("arquivo/indice.json", { em: "", meses: [] }).meses.slice(-12);
  lessons.revisao = reviewPicks(lastMonths.map((m) => read<ArchiveMonth>(`arquivo/${m}.json`, EMPTY_MONTH)));
  // O peso dos remates mede-se mais à frente, com os dados do minuto a minuto.
  write("aprendizagem.json", { ...lessons, ...(learned?.remates ? { remates: learned.remates } : {}) } satisfies Learning);
  log(`revisão das escolhas: ${Object.entries(lessons.revisao).map(([k, m]) => `${k} ${m.casos} casos, prometido ${Math.round(m.previsto * 100)}%, real ${Math.round(m.real * 100)}%${m.ativa ? ", em uso" : ""}`).join("; ") || "sem resultados"}`);
  log(`aprendizagem: ${lessons.jogos} jogos, ${Object.values(lessons.mercados).filter((m) => m.ativa).length} correções em uso`);
  // Campeonatos que a ESPN não tem. Uma falha aqui também não estraga o resto.
  if (options.sports !== false) {
    try { await collectOpen({ read, write, now, log }); }
    catch (error) { log(`campeonatos abertos: ${error instanceof Error ? error.message : error}`); }
  }

  // 6. Outras modalidades: uma falha aqui não estraga a recolha do futebol.
  let halls: MultiSportEvent[] = [];
  if (options.sports !== false) {
    try { await collectSports({ read, write, now, wait, log }); }
    catch (error) { failed("modalidades", error, "forca", "pontos"); }
    try { halls = await collectHalls({ read, write, now, log }); }
    catch (error) { log(`andebol e voleibol: ${error instanceof Error ? error.message : error}`); }
    try { await collectPoints({ read, write, now, log }); }
    catch (error) { failed("pontos das modalidades", error, "pontos", "basquetebol-europa"); }
    setLearned(lessons);
    try { await collectSportPicks({ read, write, now, log }); }
    catch (error) { log(`escolhas das modalidades: ${error instanceof Error ? error.message : error}`); }
    const file = read<PublicSportPicks | null>("escolhas-modalidades.json", null);
    if (file) write("escolhas-modalidades.json", { ...file, escolhas: file.escolhas.map((p) => {
      const key = `${p.matchId}|${p.market}|${p.title}`, close = p.won !== undefined && p.fechoP === undefined ? app.fechos[key] : undefined;
      return { ...p, ...(p.won === undefined && Date.parse(p.kickoff) > nowMs ? bookOf(app.melhores[key], p) : {}), ...(close === undefined ? {} : { fechoP: close }) };
    }) } satisfies PublicSportPicks);
  }
  setLearned(null);
  if (options.sports !== false) {
    try { await measureLive({ read, write, now, log, leagues, pause: () => pause(wait) }); }
    catch (error) { failed("medir ao vivo", error, "vivo"); }
    try { await collectPlaces({ read, write, now, log, leagues, ended: [...recent.values()], pause: () => pause(wait) }); }
    catch (error) { log(`lugares: ${error instanceof Error ? error.message : error}`); }
    try { await collectHallTables({ read, write, now, log, events: halls, pause: () => pause(wait) }); }
    catch (error) { log(`tabelas de pavilhão: ${error instanceof Error ? error.message : error}`); }
  }
  let specials: SpecialPick[] = read<SpecialFile | null>("especiais.json", null)?.escolhas ?? [];
  if (options.sports !== false) try { specials = await collectSpecials({ read, write, now: nowMs, log, leagues, ended: [...recent.values()], next: pickMatches, paused: process.env.RECOMMENDATIONS_PAUSED === "1", pause: () => pause(wait) }); }
  catch (error) { failed("mercados especiais", error, "especiais"); }
  if (options.sports !== false) try { await collectCards({ read, write, log, now: nowMs, leagues: [...leagues].sort((a, b) => Number(PRIORITY_LEAGUE_IDS.includes(b)) - Number(PRIORITY_LEAGUE_IDS.includes(a))), pause: () => pause(wait) }); }
  catch (error) { failed("cartões", error, "especiais"); }
  try { collectMultis({ read, write, log, now: nowMs, paused: pausados, pool: multiPool, ended, voided, specials }); }
  catch (error) { log(`múltiplas: ${error instanceof Error ? error.message : error}`); }
  const football = read<PublicPicks | null>("escolhas.json", null), sports = read<PublicSportPicks | null>("escolhas-modalidades.json", null);
  const live = counted(await collectLive({ read, write, now, log, ended, offline: options.sports === false }));
  write("contagem.json", updateCounts(read<CountFile | null>("contagem.json", null), allFootball({ futebol: football?.escolhas ?? [], destaques: football?.destaques ?? [] }), sports?.escolhas ?? [], nowMs, PUBLIC_DAYS, live, read<MultiFile | null>("multiplas.json", null)?.lista ?? [], specials));
  const archived = archivePicks({ futebol: football?.escolhas ?? [], destaques: football?.destaques ?? [], modalidades: sports?.escolhas ?? [], vivo: live }, (m) => read<ArchiveMonth>(`arquivo/${m}.json`, EMPTY_MONTH), nowMs);
  for (const [month, value] of archived) write(`arquivo/${month}.json`, value);
  // Um jogo da madrugada fica no arquivo do mês anterior: a evolução refaz-se com todos os meses, para nenhuma aposta contar duas vezes.
  const past = read<Evolution | null>("evolucao.json", null), everyMonth = new Set([...read<ArchiveIndex>("arquivo/indice.json", { em: "", meses: [] }).meses, ...archived.keys()]);
  if (archived.size || !past) write("evolucao.json", updateEvolution(new Map([...everyMonth].map((m) => [m, archived.get(m) ?? read<ArchiveMonth>(`arquivo/${m}.json`, EMPTY_MONTH)] as const)), nowIso));
  if (archived.size) {
    write("arquivo/indice.json", { em: nowIso, meses: [...new Set([...read<ArchiveIndex>("arquivo/indice.json", { em: "", meses: [] }).meses, ...archived.keys()])].sort() } satisfies ArchiveIndex);
    log(`arquivo: ${[...archived].map(([m, v]) => `${m} com ${v.futebol.length + v.destaques.length + v.modalidades.length} escolhas`).join(", ")}`);
  }
  // A vigia nunca pode travar a recolha.
  try { watchAgents({ read, write, log, now }, stuck); } catch (error) { log(`agentes: ${error instanceof Error ? error.message : error}`); }
  await sealAll({ dir, read, write, nowMs: nowMs + (Date.now() - startedAt), log, stamps: options.sports !== false });
  state.ultima = nowIso;
  write("estado.json", state);
  return { history: history.length, recorded, settled, sheets: read2, failures, summary: summaryFile };
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  const dir = process.argv.find((a) => a.startsWith("--dir="))?.slice(6) ?? "dados";
  await collect({ dir, version: process.env.GITHUB_SHA?.slice(0, 7) });
  process.exit(0);
}
