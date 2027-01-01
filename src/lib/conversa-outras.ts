/** Apostas ao vivo das outras modalidades na mesma conversa do futebol: todas as provas que já foram medidas ao vivo. */
import { betNow } from "./aposta-agora.ts";
import { buildSportTiers, tierOf, type SportTierBet } from "./apostas-modalidades.ts";
import { TIERS } from "./bet-tiers.ts";
import { eventBets, eventId, HIGH_MAX_P, HIGH_MIN_P, MAX_GAME, tipKey, TIP_GAP, type Feed, type GameState, type LiveTip, type Refs } from "./conversa.ts";
import { dayOf } from "./day-picks.ts";
import { gridView, type Cell } from "./distribuicoes.ts";
import { settleSportPick, type SavedSportPick } from "./escolhas-modalidades.ts";
import type { MultiSportEvent, OtherSport } from "./multi-sport-types.ts";
import { elapsedShare, leagueKeyOf, liveCells, SPORT_UNIT } from "./sport-card.ts";
import { leagueData } from "./pontos.ts";
import type { Experience } from "./experiencia.ts";
import { allowed, isMeasured, LIVE_LEAGUES, type LiveLeague, type LiveMeasure } from "./vivo-medida.ts";

export type SportMoment = { sport: LiveLeague["sport"]; home: string; away: string; cells: Cell[]; /** Total habitual, para saber para que lado cai o jogo. */ mean: number; /** Sets que é preciso ganhar, no ténis e no voleibol. */ sets?: 2 | 3 };
export type SportChoice = Pick<SportTierBet, "market" | "title" | "selection" | "probability"> & { group: string };
const TRIAL_MIN_P = 0.76, MIN_P = 0.7, MAX_P = 0.88, IDEAL = 0.8;
/** As apostas possíveis com o marcador de agora, da que fica mais perto do ideal para a mais longe. */
export function sportChoices({ sport, home, away, cells, mean, sets }: SportMoment, high = false): SportChoice[] {
  const [low, top, ideal] = high ? [HIGH_MIN_P, HIGH_MAX_P, 0.55] : [MIN_P, MAX_P, IDEAL];
  const view = gridView(cells), lead = (c: Cell) => (c.sh === undefined ? c.h - c.a : c.sh - (c.sa ?? 0)), won = cells.reduce((s, c) => s + (lead(c) > 0 ? c.p : 0), 0), lost = cells.reduce((s, c) => s + (lead(c) < 0 ? c.p : 0), 0);
  if (!(won + lost > 0)) return [];
  const tiers = buildSportTiers({ home, away, unit: SPORT_UNIT[sport], pHome: won / (won + lost), ...(sets ? { view: null, sets: { toWin: sets, cells } } : { view }), over: view.mean.total >= mean });
  const seen = new Set<string>();
  return TIERS.flatMap(({ id }) => tiers[id]).filter((b) => b.probability >= low && b.probability <= top && !/^vence-/.test(b.kind) && !seen.has(`${b.market}|${b.title}`) && Boolean(seen.add(`${b.market}|${b.title}`)))
    .map(({ market, title, selection, probability, kind }) => ({ market, title, selection, probability, group: high ? `${kind}+` : kind }))
    .sort((a, b) => Math.abs(a.probability - ideal) - Math.abs(b.probability - ideal));
}

const MINUTE = 60_000, PER_GAME = 2, GAME_GAP = 25 * MINUTE, PER_DAY = 10, PER_HOUR = 3, HIGH_PER_DAY = 7, HIGH_PER_HOUR = 2, CONFIRM = 80_000;
const comma = (v: number) => String(Math.round(v)).replace(".", ",");
const done = (t: LiveTip) => t.won !== undefined || t.nula === true;
const usualTotal = (league: string): number | null => { const media = leagueData(league)?.ligas[league]?.media; return media ? media * 2 : null; };
const SPORTS = new Set<string>(LIVE_LEAGUES.map((l) => l.sport));
export const isLiveSport = (e: Pick<MultiSportEvent, "sport">): boolean => SPORTS.has(e.sport);
/** As dos jogadores da NBA têm as suas próprias contas e limites (`conversa-nba.ts`). */
const ours = (t: LiveTip) => Boolean(t.sport) && !/^JG /.test(t.market);
const isSets = (e: Pick<MultiSportEvent, "sport">) => e.sport === "tennis" || e.sport === "volleyball";
/** Sets que é preciso ganhar: nos quatro maiores torneios de ténis os homens jogam à melhor de cinco. */
const setsToWin = (e: MultiSportEvent): 2 | 3 | undefined => (e.sport === "volleyball" ? 3 : e.sport !== "tennis" ? undefined : e.espnSlug === "atp" && /australian open|roland garros|french open|wimbledon|us open/i.test(e.competition) ? 3 : 2);
/** Parte do jogo já jogada. Nos desportos por sets só se fala entre o primeiro set e o último que pode haver. */
export function playedShare(e: MultiSportEvent): number | null {
  const need = setsToWin(e);
  if (!need) return elapsedShare(e);
  const sets = Number(e.homeScore) + Number(e.awayScore);
  return Number.isInteger(sets) && sets >= 0 ? Math.min(1, sets / (need * 2 - 1)) : null;
}

type Turn = { events: readonly MultiSportEvent[]; before: Feed; measure: LiveMeasure | null; now: number; paused?: boolean; experience?: Experience | null; /** Só estes tipos se propõem. */ tipos?: (group: string) => boolean; /** Teste em segredo dos tipos em pausa, sem limites por hora. */ teste?: boolean; /** Apostas das múltiplas, por jogo. */ refs?: Refs };
/**
 * Segue, fecha e propõe nas outras modalidades, em cima do que o futebol já fez nesta volta. O futebol passa à frente:
 * quando ele envia uma aposta, as outras esperam pela volta seguinte.
 */
export function advanceSports(feed: Feed, { events, before, measure, now, paused, experience = null, tipos = () => true, teste = false, refs }: Turn): Feed {
  const em = new Date(now).toISOString(), jogos: Feed["jogos"] = { ...feed.jogos }, ready: Array<{ event: MultiSportEvent; cells: Cell[]; at: number }> = [];
  let apostas = feed.apostas, seguidos = feed.seguidos;
  const eventos = [...feed.eventos];
  for (const e of events) {
    if (!isLiveSport(e) || e.phase === "pre") continue;
    const mine = apostas.filter((t) => t.matchId === e.id && !done(t)), team = mine.filter(ours), h = Number(e.homeScore), a = Number(e.awayScore), old = before.jogos[e.id];
    if (e.homeScore === null || e.awayScore === null || !Number.isFinite(h) || !Number.isFinite(a) || (e.phase === "post" && !mine.length && !(before.jogos[e.id] && refs?.has(e.id)))) continue;
    const state: GameState = { h, a, f: e.phase, d: e.detail, v: [0, 0], g: old && (old.h !== h || old.a !== a) ? now : old?.g ?? 0 }, seen: NonNullable<GameState["x"]> = {};
    const about = teste ? [] : refs?.get(e.id) ?? [];
    if (old && !teste && mine.length + about.length) {
      const game = { sport: e.sport, phase: e.phase, home: { name: e.home, score: h }, away: { name: e.away, score: a } }, base = { em, jogo: e.id, minuto: e.phase === "post" ? "Fim" : e.detail, ao: [h, a] as [number, number], casa_: { nome: e.home, logo: e.homeLogo ?? null }, fora_: { nome: e.away, logo: e.awayLogo ?? null }, liga: e.competition, sport: e.sport };
      // Só no hóquei cada golo é notícia: nos outros desportos há pontos a toda a hora.
      if (e.sport === "hockey") for (const [equipa, gained] of [[e.home, h - old.h], [e.away, a - old.a]] as const) if (gained !== 0) eventos.push({ id: eventId(eventos, `${gained > 0 ? "g" : "x"}:${e.id}:${h}-${a}:${equipa}`), tipo: gained > 0 ? "golo" : "anulado", equipa, texto: `${gained > 0 ? "Golo" : "Golo anulado"}: ${equipa}`, ...base, apostas: eventBets([...mine, ...about], game), ...(about.length ? { falado: true as const } : {}) });
      if (e.phase === "post" && about.length) eventos.push({ id: `z:${e.id}`, tipo: "fim", equipa: "", texto: "Fim do jogo", ...base, apostas: eventBets(about, game) });
    }
    if (team.length) apostas = apostas.map((t) => {
      if (t.matchId !== e.id || done(t) || !ours(t)) return t;
      if (e.phase === "post") { const end = settleSportPick(t as unknown as SavedSportPick, e); return end.won === undefined ? t : { ...t, won: end.won, score: end.score, fim: em }; }
      const now_ = betNow({ mercado: t.market, selecao: t.selection ?? t.title }, { sport: e.sport, phase: "in", home: { name: e.home, score: h }, away: { name: e.away, score: a } }), was = old?.x?.[t.market];
      if (now_ === null) return t;
      const first = was && was[0] === Number(now_) ? was[1] : now;
      if (now - first < CONFIRM) { seen[t.market] = [now_ ? 1 : 0, first]; return t; }
      return { ...t, won: now_, score: `${h}–${a}`, fim: em, fimMinuto: e.detail };
    });
    if (Object.keys(seen).length) state.x = seen;
    // O futebol guarda os jogos que não são dele: um que acabou sai daqui, ou o último golo e o fim repetiam-se em cada volta.
    if (e.phase === "in" || apostas.some((t) => t.matchId === e.id && !done(t))) jogos[e.id] = state; else delete jogos[e.id];
    const league = leagueKeyOf(e), at = e.phase === "in" ? playedShare(e) : null;
    if (at === null || !isMeasured(measure, league)) continue;
    seguidos += 1;
    const cells = old ? liveCells(e) : null;
    // No início ainda não se viu nada; perto do fim já não há mercado.
    if (cells && at >= 0.2 && at <= 0.86) ready.push({ event: e, cells, at });
  }
  const had = new Set(before.apostas.map(tipKey)), footballSpoke = feed.apostas.some((t) => !t.sport && !had.has(tipKey(t))), wait = !teste && feed.apostas.some((t) => ours(t) && !t.bot && now - Date.parse(t.em) < TIP_GAP);
  const lastOne = feed.apostas.filter(ours).sort((a, b) => b.em.localeCompare(a.em))[0];
  // Alternam: depois de uma habitual, procura-se primeiro uma de odd alta.
  if (!paused && (teste || !footballSpoke) && !wait) for (const high of lastOne && !lastOne.alta ? [true, false] : [false, true]) {
    const today = dayOf(em), own = apostas.filter((t) => ours(t) && Boolean(t.alta) === high), [perHour, perDay] = high ? [HIGH_PER_HOUR, HIGH_PER_DAY] : [PER_HOUR, PER_DAY], ideal = high ? 0.55 : IDEAL;
    if (!teste && (own.filter((t) => now - Date.parse(t.em) < 3_600_000).length >= perHour || own.filter((t) => dayOf(t.em) === today).length >= perDay)) continue;
    const least = high ? HIGH_MIN_P : experience?.trial ? TRIAL_MIN_P : MIN_P;
    const [best] = ready.flatMap(({ event, cells, at }) => {
      const mine = apostas.filter((t) => t.matchId === event.id && ours(t)), alike = mine.filter((t) => Boolean(t.alta) === high);
      if (alike.length >= (high ? 1 : PER_GAME) || (!teste && apostas.filter((t) => t.matchId === event.id).length >= MAX_GAME) || mine.some((t) => now - Date.parse(t.em) < GAME_GAP)) return [];
      if (!tipos(high ? `${event.sport}+` : event.sport)) return [];
      const cut = experience?.cut(high ? `${event.sport}+` : event.sport) ?? 0, view = gridView(cells), league = leagueKeyOf(event);
      const choice = sportChoices({ sport: event.sport as SportMoment["sport"], home: event.home, away: event.away, cells, mean: usualTotal(league) ?? view.mean.total, sets: setsToWin(event) }, high)
        .map((c) => ({ ...c, probability: c.probability - cut })).find((c) => c.probability >= least && allowed(measure, league, at * 100, c.group) && !mine.some((t) => t.market.split(" ")[0] === c.market.split(" ")[0]));
      return choice ? [{ event, choice, view }] : [];
    }).sort((x, y) => Math.abs(x.choice.probability - ideal) - Math.abs(y.choice.probability - ideal));
    if (!best) continue;
    const { event, choice, view } = best, minimum = Math.ceil(100 / choice.probability - 1e-6) / 100, unit = SPORT_UNIT[event.sport as OtherSport];
    const tip: LiveTip = {
      day: dayOf(event.start), tier: tierOf(1 / minimum), matchId: event.id, match: `${event.home} – ${event.away}`, kickoff: event.start, market: choice.market, title: choice.title, selection: choice.selection, sport: event.sport, ...(high ? { alta: true as const } : {}),
      probability: Number(choice.probability.toFixed(4)), odds: minimum, vivo: true, em, minuto: event.detail, ao: [Number(event.homeScore), Number(event.awayScore)], liga: event.competition,
      casa_: { nome: event.home, logo: event.homeLogo ?? null }, fora_: { nome: event.away, logo: event.awayLogo ?? null }, porque: isSets(event) ? `Vai em ${event.homeScore}–${event.awayScore} em sets.` : `Contamos com um final perto de ${comma(view.mean.home)}–${comma(view.mean.away)} ${unit}.`,
    };
    if (!apostas.some((t) => tipKey(t) === tipKey(tip))) { apostas = [...apostas, tip]; break; }
  }
  for (const [id, state] of Object.entries(before.jogos)) if (!jogos[id] && apostas.some((t) => t.sport && t.matchId === id && !done(t))) jogos[id] = state;
  return { ...feed, apostas, eventos, jogos, seguidos };
}
