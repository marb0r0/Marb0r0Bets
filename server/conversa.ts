/** O relógio da conversa das apostas ao vivo. Avança com o relógio da app (`relogio.ts`), mesmo sem ninguém a ter aberta. */
import { priceKey, readLivePrices } from "../src/lib/casas.ts";
import { advancePace, type PaceModel } from "../src/lib/conversa-cantos.ts";
import { advanceNba, isNbaTip, sportOfEvent, type LiveModels, type NbaBox, type NbaLive } from "../src/lib/conversa-nba.ts";
import { advanceSports } from "../src/lib/conversa-outras.ts";
import { advance, highProven, EMPTY_FEED, isSmall, isTip, liveGroupOf, makeTip, mergeTips, semRepetidos, umSoFim, SMALL, tipKey, type Feed, type Refs, type LivePrice, type LiveTip } from "../src/lib/conversa.ts";
import { onGameDay } from "../src/lib/hora.ts";
import { setElo } from "../src/lib/elo.ts";
import { leaguesOnDay } from "../src/lib/ligas-modalidades.ts";
import { loadMultiSportEventsForDateStr } from "../src/lib/multi-sport.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { setPoints } from "../src/lib/pontos.ts";
import { askApi } from "./api-sports.ts";
import { apiFootballKey } from "./env.ts";
import { isOpenSpecial, type SpecialPick } from "../src/lib/especiais.ts";
import { followPre, prePicks } from "../src/lib/pre-vivo.ts";
import { applyManual, lateGames, manualMultis } from "../src/lib/resultado-manual.ts";
import { experienceOf, TRIAL_CASES } from "../src/lib/experiencia.ts";
import { pausedTypes, typeStates } from "../src/lib/tipos.ts";
import { countMultis, isOpenMulti, isOpenLeg, mergeMultis, oneToGo, type Multi, type MultiFile } from "../src/lib/multiplas.ts";
import { followMultis } from "../src/lib/multiplas-vivo.ts";
import { marketTitle } from "../src/lib/bet-tiers.ts";
import { calledOff } from "../src/lib/percentagem.ts";
import { allFootball, dayOf } from "../src/lib/day-picks.ts";
import { footballDateKey, type Board, type MatchView } from "../src/lib/football.ts";
import { loadElo, loadLearning, loadLiveMeasure, loadLiveTest, loadLiveTips, loadMultis, loadNbaLive, loadPoints, loadPace, loadManual, loadPublicPicks, loadSportPicks } from "./dados.ts";
import { nbaBoxes } from "./nba-vivo.ts";
import { followSpecials, markTold, type Absent } from "./especiais.ts";
import { setShotPace } from "../src/lib/remates-vivo.ts";
import { isMeasured, LIVE_LEAGUES, type LiveMeasure } from "../src/lib/vivo-medida.ts";
import { recommendationsPaused } from "./acessos.ts";
import { cancelledLines } from "./cancelar.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const EVERY = 45_000, REFUSED = 10 * 60_000, SAME_PRICES = 3 * 60_000, KEEP = 10 * DAY, HOUR = 3_600_000;
export const conversaStore = (): Store => sharedStore("conversa-v1");
type Options = { manual?: typeof loadManual; pushLate?: (list: ReturnType<typeof lateGames>) => Promise<number>; picks?: typeof loadPublicPicks; sportPicks?: typeof loadSportPicks; players?: (sport: "nba" | "nhl") => Promise<NbaLive | null>; boxes?: (events: readonly MultiSportEvent[], tips: readonly LiveTip[], models: LiveModels) => Promise<Map<string, NbaBox>>; pace?: () => Promise<PaceModel | null>; specials?: () => Promise<{ escolhas: SpecialPick[]; ausentes?: Absent[] } | null>; pushOut?: (list: Absent[]) => Promise<number>; pushMulti?: (list: Multi[]) => Promise<number>; multis?: () => Promise<MultiFile | null>; now?: number; store?: Store; board?: (date: string) => Promise<Board | null>; prices?: (matches: readonly MatchView[], now: number) => Promise<LivePrice | null>; events?: (now: number, measure: LiveMeasure) => Promise<MultiSportEvent[]>; push?: (tips: LiveTip[]) => Promise<number>; cards?: (feed: Feed) => Promise<unknown> };
/** Há jogos ou apostas a decorrer? E quando começa o próximo jogo? É o que marca o passo do relógio. */
export type Pulse = { ativo: boolean; proximo: number | null; /** Só há outras modalidades a decorrer. */ semFutebol?: true };
let pulse: { em: number; valor: Pulse } | null = null;
export const lastPulse = (now = Date.now()): Pulse | null => (pulse && now - pulse.em < 90_000 ? pulse.valor : null);
export function pulseOf(feed: Feed, games: ReadonlyArray<{ phase: string; start: string; outra?: boolean }>, now: number): Pulse {
  const begun = (start: string) => Date.parse(start) <= now;
  // Um jogo que a fonte nunca fechou não pode manter o relógio acordado toda a noite.
  const recent = (start: string) => begun(start) && now - Date.parse(start) < 4 * HOUR;
  const ativo = games.some((g) => (g.phase === "in" && recent(g.start)) || (g.phase === "pre" && begun(g.start) && now - Date.parse(g.start) < HOUR / 2)) || feed.apostas.some((t) => t.won === undefined && !t.nula && recent(t.kickoff)) || (feed.multiplas ?? []).some((m) => isOpenMulti(m) && m.pernas.some((l) => l.won === undefined && !l.nula && recent(l.kickoff)));
  const next = games.filter((g) => g.phase === "pre" && !begun(g.start)).map((g) => Date.parse(g.start)).filter(Number.isFinite);
  const ball = games.some((g) => !g.outra && ((g.phase === "in" && recent(g.start)) || (g.phase === "pre" && Math.abs(now - Date.parse(g.start)) < HOUR / 2))) || feed.apostas.some((t) => !t.sport && t.won === undefined && !t.nula && recent(t.kickoff));
  return { ...(ativo && !ball ? { semFutebol: true as const } : {}), ativo, proximo: next.length ? Math.min(...next) : null };
}
/** Só se carrega quando é preciso: o quadro puxa metade do servidor. */
const liveBoard = async (date: string) => (await import("./handlers/football-board.ts")).currentBoard(date);

/** Se a memória se perder, recomeça do que a recolha já guardou. */
async function readFeed(store: Store): Promise<Feed> {
  const kept = await store.get<Feed>("conversa");
  if (kept && Array.isArray(kept.apostas)) return { ...kept, apostas: onGameDay(kept.apostas) };
  const saved = await loadLiveTips().catch(() => null);
  return { ...EMPTY_FEED, apostas: (saved?.apostas ?? []).filter(isTip) };
}

/** As apostas do teste em segredo dos tipos em pausa. Não se mostram, não se enviam e não contam nos resultados. */
export async function readTest(store: Store = conversaStore()): Promise<Feed> {
  const kept = await store.get<Feed>("teste").catch(() => null);
  if (kept && Array.isArray(kept.apostas)) return kept;
  const saved = await loadLiveTest().catch(() => null);
  return { ...EMPTY_FEED, apostas: (saved?.apostas ?? []).filter(isTip) };
}

let running: Promise<Feed> | null = null;
export function conversaTurn(options: Options = {}): Promise<Feed> {
  running ??= turn(options).finally(() => { running = null; });
  return running;
}
async function turn(options: Options): Promise<Feed> {
  const now = options.now ?? Date.now(), store = options.store ?? conversaStore(), board = options.board ?? liveBoard;
  const kept_ = await readFeed(store), last = (await store.get<number>("volta").catch(() => null)) ?? 0;
  if (now - last < EVERY) return kept_;
  // Marca já a volta: dois servidores ao mesmo tempo não enviam a dobrar.
  await store.set("volta", now, DAY);
  const manual = await (options.manual ?? loadManual)().catch(() => []), closing = new Date(now).toISOString();
  // O que o administrador pôs, ou se encontrou noutra fonte, fecha também o que está na conversa.
  const feed: Feed = manual.length ? { ...kept_, apostas: applyManual(kept_.apostas, manual).map((t, i) => (t !== kept_.apostas[i] && !t.fim ? { ...t, fim: closing } : t)), ...(kept_.multiplas ? { multiplas: manualMultis(kept_.multiplas, manual, now) } : {}) } : kept_;
  const mark = stages();
  // Tudo o que não depende de outra leitura pede-se ao mesmo tempo: cada segundo aqui é um segundo a mais até ao Telegram.
  const early = { picks: (options.picks ?? loadPublicPicks)().catch(() => null), sports: (options.sportPicks ?? loadSportPicks)().catch(() => null), learning: loadLearning().catch(() => null), measure: loadLiveMeasure().catch(() => null), tips: loadLiveTips().catch(() => null), test: loadLiveTest().catch(() => null), pace: (options.pace ?? loadPace)().catch(() => null), multis: (options.multis ?? loadMultis)().catch(() => null) };
  const eventsSoon = early.measure.then((m) => (m && Object.keys(m.desportos ?? {}).length > 1 ? (options.events ?? sportEvents)(now, m).catch(() => []) : null)).catch(() => null);
  const picks = await early.picks, sportPicks = (await early.sports)?.escolhas ?? [], football = picks ? allFootball({ futebol: picks.escolhas, destaques: picks.destaques }) : [], talked = football.filter((p) => p.won === undefined && Date.parse(p.kickoff) < now && now - Date.parse(p.kickoff) < 5 * HOUR);
  const today = footballDateKey(0), open = feed.apostas.filter((t) => t.won === undefined && !t.nula);
  const days = [...new Set([today, ...[...open, ...talked, ...(feed.multiplas ?? []).filter(isOpenMulti).flatMap((m) => m.pernas.filter((l) => !l.sport))].map((t) => dayOf(t.kickoff).replace(/-/g, "")).filter((d) => d < today)])].slice(0, 3);
  const boards = await Promise.all(days.map((d) => board(d).catch(() => null)));
  mark("quadro");
  if (boards.every((b) => !b)) return feed;
  const byId = new Map<string, MatchView>();
  for (const b of boards) for (const m of b?.matches ?? []) if (!byId.has(m.id) || byId.get(m.id)!.phase === "pre") byId.set(m.id, m);
  const paused = await recommendationsPaused();
  setShotPace((await early.learning)?.remates ?? null);
  const measure = await early.measure, past = mergeTips(((await early.tips)?.apostas ?? []).filter(isTip), feed.apostas).filter((t) => !t.nula);
  // A memória só guarda dois dias e meio do teste; o resto está no registo, e sem ele um tipo libertado voltava a parar.
  const testing = await readTest(store), tried = mergeTips(((await early.test)?.apostas ?? []).filter(isTip), testing.apostas).filter((t) => !t.nula), small = (list: LiveTip[]) => list.filter((t) => isSmall(t.matchId)), states = [...typeStates(past, tried, liveGroupOf), ...typeStates(small(past), small(tried), () => SMALL)], off = pausedTypes(states);
  const sent = (group: string, little = false) => !off.has(group) && !(little && off.has(SMALL)), secret = (group: string, little = false) => off.has(group) || (little && off.has(SMALL));
  // Os jogadores da NBA têm a sua própria prova: não ensinam nada sobre as apostas das equipas.
  // O futebol e os outros desportos aprendem em separado; o teste ensina quanto descontar, mas a prova só conta o que se enviou.
  const learn = (sport: boolean) => { const mine = (list: LiveTip[]) => list.filter((t) => Boolean(t.sport) === sport && !isNbaTip(t)); return { ...experienceOf([...mine(past), ...mine(tried)], liveGroupOf), trial: mine(past).filter((t) => t.won !== undefined).length < TRIAL_CASES }; };
  // O que o preço acabou de recusar não se volta a pedir a cada minuto.
  const refused = Object.fromEntries(Object.entries((await store.get<Record<string, number>>("recusadas").catch(() => null)) ?? {}).filter(([, em]) => now - em < REFUSED));
  // Os jogos das múltiplas abertas e das escolhas de hoje também contam golos e expulsões. Os das que cobrem mais jogos não: num sábado eram dezenas de cartões.
  const refs: Refs = refsOf([...(feed.multiplas ?? []).filter(isOpenMulti).flatMap((m) => m.pernas.filter(isOpenLeg)), ...[...football, ...sportPicks].filter((p) => p.won === undefined && !p.mais && now - Date.parse(p.kickoff) < 5 * HOUR)]);
  const specials = await (options.specials ?? (() => followSpecials(now, (id) => byId.get(id)?.leagueId)))().catch(() => null);
  const events = await eventsSoon;
  mark("modalidades");
  const pre = prePicks({ futebol: football, outras: sportPicks, especiais: (specials?.escolhas ?? []).filter(isOpenSpecial) }, { matches: byId, events: events ?? [] });
  const experience = learn(false), sportExperience = learn(true), turnOf = { matches: [...byId.values()], picks: pre, now, paused, measure, experience, tipos: sent, folga: highProven(past), recusadas: new Set(Object.keys(refused)), refs };
  let next = advance(feed, turnOf);
  const had = new Set(feed.apostas.map(tipKey)), born = next.apostas.filter((t) => !had.has(tipKey(t)));
  if (born.length) {
    // Só se gasta um pedido de odds quando há mesmo uma aposta para enviar; com os preços à vista volta-se a escolher.
    const price = await (options.prices ?? livePrices)(turnOf.matches.filter((m) => m.phase === "in"), now).catch(() => null);
    if (price) {
      next = advance(feed, { ...turnOf, price });
      const kept = new Set(next.apostas.map(tipKey)), out = born.map(tipKey).filter((key) => !kept.has(key));
      if (out.length) await store.set("recusadas", { ...refused, ...Object.fromEntries(out.map((key) => [key, now])) }, DAY).catch(() => undefined);
    }
  }
  if (events) next = advanceSports(next, { events, before: feed, measure, now, paused, experience: sportExperience, tipos: sent, refs });
  const pace = await early.pace;
  // Um erro nestas contas não pode parar os golos nem os fechos das outras apostas.
  const withPace = (own: Feed, turn: Omit<Parameters<typeof advancePace>[1], "matches" | "model" | "now">): Feed => { try { return advancePace(own, { matches: turnOf.matches, model: pace, now, ...turn }); } catch (error) { console.error("cantos ao vivo", error); return own; } };
  next = withPace(next, { before: feed, paused, tipos: sent, evitar: new Set((specials?.escolhas ?? []).filter((p) => p.fonte === "equipas" && isOpenSpecial(p)).map((p) => p.matchId)) });
  const games = (events ?? []).filter((e) => sportOfEvent(e) !== null && e.phase !== "pre"), models: LiveModels = {};
  for (const sport of new Set(games.map((e) => sportOfEvent(e)!))) models[sport] = await (options.players ?? loadNbaLive)(sport).catch(() => null);
  const boxes = games.length ? await (options.boxes ?? nbaBoxes)(games, [...next.apostas, ...testing.apostas], models).catch(() => new Map<string, NbaBox>()) : new Map<string, NbaBox>();
  const withNba = (own: Feed, turn: Omit<Parameters<typeof advanceNba>[1], "events" | "boxes" | "models" | "now">): Feed => { try { return advanceNba(own, { events: games, boxes, models, now, ...turn }); } catch (error) { console.error("jogadores ao vivo", error); return own; } };
  next = withNba(next, { before: feed, paused, tipos: sent, evitar: new Set((specials?.escolhas ?? []).filter((p) => (p.fonte === "nba" || p.fonte === "nhl") && isOpenSpecial(p)).map((p) => `${p.matchId}|${p.quem}`)) });
  next = { ...next, tipos: states };
  const kept = await early.multis, since = now - 3 * 24 * HOUR;
  const recent = (list: Feed["multiplas"] = []) => list.filter((m) => Date.parse(m.em) > since), multis = followMultis(mergeMultis(recent(kept?.lista), recent(feed.multiplas), now), { matches: byId, events, specials: specials?.escolhas ?? [], now });
  const byMulti = new Map(multis.map((m) => [m.id, m])), record = countMultis([...(kept?.lista ?? []).map((m) => byMulti.get(m.id) ?? m), ...multis.filter((m) => !kept?.lista.some((k) => k.id === m.id))]);
  // Em pausa não se mostram as que estão por decidir.
  next = { ...next, multiplas: paused ? multis.filter((m) => !isOpenMulti(m)) : multis, multiplasConta: record };
  if (off.size || testing.apostas.some((t) => t.won === undefined && !t.nula)) {
    const only = { now, measure, tipos: secret, teste: true }, tested = advance(testing, { ...only, matches: turnOf.matches, experience });
    const both = events ? advanceSports(tested, { ...only, events, before: testing, experience: sportExperience }) : tested;
    await store.set("teste", { ...withNba(withPace(both, { before: testing, tipos: secret, teste: true }), { before: testing, tipos: secret, teste: true }), eventos: [] }, KEEP).catch(() => undefined);
  }
  next = { ...next, eventos: [...next.eventos, ...(await newlyDone(store, specials?.escolhas ?? [], now)), ...(specials?.ausentes?.length ? [{ id: `f:${new Date(now).toISOString()}`, em: new Date(now).toISOString(), tipo: "ausentes" as const, escolhas: specials.ausentes }] : [])] };
  try { next = { ...next, eventos: followPre(next.eventos, { matches: byId, events: events ?? [], saved: [...football, ...sportPicks, ...(specials?.escolhas ?? [])], now }) }; } catch (error) { console.error("pré live", error); }
  next = { ...next, eventos: umSoFim(semRepetidos(next.eventos), next.apostas, next.multiplas) };
  // Uma aposta do bot pode ter entrado enquanto se liam os jogos.
  const latest = await store.get<Feed>("conversa").catch(() => null), known = new Set(next.apostas.map(tipKey));
  const late = (latest?.apostas ?? []).filter((t) => !known.has(tipKey(t)) && now - Date.parse(t.em) < HOUR);
  const saved = late.length ? { ...next, apostas: mergeTips(next.apostas, late) } : next;
  mark("contas");
  await store.set("conversa", saved, KEEP);
  const beat = pulseOf(saved, [...turnOf.matches.map((m) => ({ phase: m.phase, start: m.kickoff })), ...(events ?? []).map((e) => ({ phase: e.phase, start: e.start, outra: true }))], now);
  pulse = { em: Date.now(), valor: beat };
  const fresh = saved.apostas.filter((t) => !had.has(tipKey(t)) && !t.bot && now - Date.parse(t.em) < 60_000);
  if (fresh.length) await (options.push ?? (async (tips) => (await import("./avisos.ts")).pushTips(tips, { now })))(fresh).catch(() => 0);
  // Um jogo de futebol que está no quadro, já devia ter acabado e continua sem marcador: o administrador fica a saber logo.
  const waits = (id: string) => { const m = byId.get(id); return m?.phase === "post" && m.homeScore === null && !calledOff(m.detail); };
  const stuck = lateGames([...football, ...saved.apostas.filter((t) => !t.sport), ...(saved.multiplas ?? []).filter(isOpenMulti).flatMap((m) => m.pernas.filter((l) => isOpenLeg(l) && !l.sport))].filter((p) => waits(p.matchId)), now);
  if (stuck.length) await (options.pushLate ?? (async (list) => (await import("./avisos.ts")).pushLate(list, { now })))(stuck).catch(() => 0);
  const almost = oneToGo(saved.multiplas ?? []);
  if (almost.length) await (options.pushMulti ?? (async (list) => (await import("./avisos.ts")).pushMultis(list, { now })))(almost).catch(() => 0);
  if (specials?.ausentes?.length) { await (options.specials ? Promise.resolve() : markTold(specials.ausentes)).catch(() => undefined); await (options.pushOut ?? (async (list) => (await import("./avisos.ts")).pushAbsent(list, { now })))(specials.ausentes).catch(() => 0); }
  await (options.cards ?? (async (value) => (await import("./telegram-cartoes.ts")).deliverCards(value, { escondidas: new Set(await cancelledLines()), later: beat.proximo !== null && dayOf(new Date(beat.proximo).toISOString()) === dayOf(new Date(now).toISOString()) })))(saved).catch(() => null);
  mark("envio");
  await store.set("etapas", mark.all, DAY).catch(() => undefined);
  return saved;
}
/** Segundos de relógio e de processador de cada parte da volta, para se saber onde se perde tempo. */
export type Stages = Record<string, [parede: number, processador: number]>;
function stages() {
  const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1e6; }, all: Stages = {};
  let at = Date.now(), used = cpu();
  return Object.assign((name: string) => { const t = Date.now(), c = cpu(); all[name] = [Number(((t - at) / 1000).toFixed(1)), Number((c - used).toFixed(2))]; at = t; used = c; }, { all });
}
export const lastStages = (): Promise<Stages | null> => conversaStore().get<Stages>("etapas").catch(() => null);
/** As dos mercados especiais que se decidiram desde a última vez, num só cartão. Na primeira vez só se toma nota. */
async function newlyDone(store: Store, list: readonly SpecialPick[], now: number): Promise<Feed["eventos"]> {
  const key = (p: SpecialPick) => `${p.matchId}|${p.market}`, closed = list.filter((p) => p.won !== undefined && now - Date.parse(p.kickoff) < 4 * 24 * HOUR), told = await store.get<string[]>("especiais-ditos").catch(() => null);
  if (!closed.length) { if (!told) await store.set("especiais-ditos", [], KEEP).catch(() => undefined); return []; }
  const known = new Set(told ?? []), fresh = closed.filter((p) => !known.has(key(p))), now_ = told ? fresh.slice(0, 12) : fresh, said = new Set(now_.map(key));
  if (!fresh.length) return [];
  // As que não couberem neste cartão saem na volta seguinte.
  await store.set("especiais-ditos", closed.map(key).filter((k) => known.has(k) || said.has(k)), KEEP);
  const em = new Date(now).toISOString();
  return told ? [{ id: `s:${em}`, em, tipo: "feitos", escolhas: now_ }] : [];
}
function refsOf(bets: ReadonlyArray<{ matchId: string; market: string; title: string; selection?: string }>): Refs {
  const out = new Map<string, Array<{ market: string; title: string; selection?: string }>>();
  for (const { matchId, market, title, selection } of bets) out.set(matchId, [...(out.get(matchId) ?? []), { market, title, ...(selection ? { selection } : {}) }]);
  return out;
}
const DATE = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
/** Jogos de hoje das provas com medição ao vivo. De madrugada ainda decorrem os americanos do dia anterior. */
async function sportEvents(now: number, measure: LiveMeasure): Promise<MultiSportEvent[]> {
  const measured = new Set(LIVE_LEAGUES.map((l) => l.slug).filter((slug) => isMeasured(measure, slug)));
  const [elo, points] = await Promise.all([loadElo(), loadPoints()]);
  setElo(elo); setPoints(points);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), days = hour < 10 ? [footballDateKey(-1), footballDateKey(0)] : [footballDateKey(0)];
  return (await Promise.all(days.map((day) => { const names = leaguesOnDay(DATE(day)).filter((l) => measured.has(l.slug)).map((l) => l.name); return names.length ? loadMultiSportEventsForDateStr(DATE(day), true, new Set(names)) : []; }))).flat();
}
/** Os pedidos do dia (100 no plano gratuito) repartem-se pelas horas: gastá-los de manhã deixava a noite sem preços. */
const pricesCap = (now: number) => Math.round(25 + 65 * (((now / 1000) % DAY) / DAY));
/** Que mercados trouxe a última leitura, para se poder conferir. */
export type PriceNote = { em: number; jogos: number; mercados: string[]; erro?: string };
/** As odds ao vivo de todos os jogos vêm num só pedido. */
async function livePrices(matches: readonly MatchView[], now: number): Promise<LivePrice | null> {
  const reach = { key: apiFootballKey() }, store = conversaStore();
  if (!reach.key) return null;
  type Row = Parameters<typeof readLivePrices>[0] & { fixture?: { id?: number } };
  type Table = ReturnType<typeof readLivePrices>;
  const note = (value: PriceNote) => store.set("odds", value, 3 * DAY).catch(() => undefined);
  // Cada leitura traz todos os jogos: serve também as voltas seguintes, e o resultado do jogo confirma se ainda está certa.
  const read = await store.get<{ em: number; tabelas: Record<string, Table> }>("tabelas").catch(() => null);
  let tables = read && now - read.em < SAME_PRICES ? read.tabelas : null;
  if (!tables) {
    const reply = await askApi<Row>("football", "odds/live", pricesCap(now), reach);
    if ("error" in reply) { await note({ em: now, jogos: 0, mercados: [], erro: reply.error }); return null; }
    await note({ em: now, jogos: reply.rows.length, mercados: [...new Set(reply.rows.flatMap((r) => (r.odds ?? []).map((o) => o.name ?? "")))].slice(0, 60) });
    const byId = new Map(reply.rows.map((r) => [r.fixture?.id, r])), { findFixture } = await import("./handlers/casas.ts");
    tables = {};
    for (const m of matches) { const id = await findFixture(m.home, m.away, Date.parse(m.kickoff), reach), row = id ? byId.get(id) : undefined; if (row) tables[m.id] = readLivePrices(row); }
    await store.set("tabelas", { em: now, tabelas: tables }, 600).catch(() => undefined);
  }
  const known = tables;
  return (match, market) => {
    const table = known[match.id], key = table && priceKey({ market, title: "" }, match.home, match.away);
    // Um golo que uma das fontes ainda não viu torna o preço errado.
    if (!table || !key || !table.golos || table.golos[0] !== match.homeScore || table.golos[1] !== match.awayScore) return null;
    return table.precos[key] ?? null;
  };
}
export const lastPrices = (): Promise<PriceNote | null> => conversaStore().get<PriceNote>("odds");

/** As jogadas ao vivo que o bot envia entram na mesma conversa e contam nos mesmos resultados. */
export async function noteBotTip(match: MatchView, market: string, probability: number, reason: string, options: { now?: number; store?: Store } = {}): Promise<boolean> {
  const now = options.now ?? Date.now(), store = options.store ?? conversaStore();
  if (match.phase !== "in" || !marketTitle(market) || !(probability > 0 && probability < 1)) return false;
  const feed = await readFeed(store), tip = makeTip(match, market, probability, reason, now, true);
  if (feed.apostas.some((t) => tipKey(t) === tipKey(tip))) return false;
  await store.set("conversa", { ...feed, apostas: [...feed.apostas, tip] }, KEEP);
  return true;
}
