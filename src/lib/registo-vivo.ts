/** O registo das escolhas com o marcador de agora por cima: o ficheiro só é escrito de meia em meia hora, os jogos não esperam. */
import { betNow, isExtraTime } from "./aposta-agora.ts";
import { loadBetLedger } from "./bet-ledger.ts";
import { addDays, dayOffset } from "./calendar-month.ts";
import type { CountFile } from "./contagem.ts";
import { readConversa } from "./conversa-client.ts";
import { counted, mergeTips, type LiveTip } from "./conversa.ts";
import { fetchLiveFile, fetchCounts, fetchPublicPicks, fetchSpecials, fetchSportPicks } from "./dados-client.ts";
import { allFootball, dayOf, settlePick, type SavedPick } from "./day-picks.ts";
import { isOpenSpecial, SPECIAL_SPORT } from "./especiais.ts";
import { settleSportPick, type SavedSportPick } from "./escolhas-modalidades.ts";
import { footballDateKey, loadBoard, refreshLiveMatches, type MatchView } from "./football.ts";
import { COMPETITION_NAMES, loadMultiSportBoard } from "./multi-sport.ts";
import type { AnySport, MultiSportEvent } from "./multi-sport-types.ts";
import { pt } from "../pt/texto.ts";

/** `decidida`: já ganha ou já perdida antes do fim. */
export type Now = { marcador: string; detalhe: string; decidida: boolean | null };
export type LivePick = SavedPick & { sport?: AnySport; liga?: string; selection?: string; vivo?: true; agora?: Now };
export type LiveGame = { desporto: AnySport; fase: "pre" | "in" | "post"; marcador: string; detalhe: string; casa: string; fora: string; golos: [number, number] | null; extra: boolean };
export type Registry = { pronto: boolean; /** Já se leram os marcadores: antes disso, uma aposta aberta pode só estar à espera deles. */ marcadores?: true; em: string; futebol: LivePick[]; outras: LivePick[]; /** Apostas enviadas com o jogo a decorrer. */ vivo: LivePick[]; contagem: CountFile | null; jogos: ReadonlyMap<string, LiveGame> };

const score = (h: unknown, a: unknown): [number, number] | null => { const pair: [number, number] = [Number(h), Number(a)]; return h === null || a === null || h === undefined || a === undefined || !pair.every(Number.isFinite) ? null : pair; };
const toGame = (g: { phase: LiveGame["fase"]; home: string; away: string; detail: string; homeScore: unknown; awayScore: unknown }, desporto: AnySport): LiveGame => {
  const golos = g.phase === "pre" ? null : score(g.homeScore, g.awayScore);
  return { desporto, fase: g.phase, casa: g.home, fora: g.away, golos, marcador: golos ? `${golos[0]}–${golos[1]}` : "", detalhe: g.phase === "in" ? pt(g.detail) || "Em direto" : "", extra: desporto === "football" && isExtraTime(g.detail) };
};
export function gamesOf(matches: readonly MatchView[], events: readonly MultiSportEvent[]): Map<string, LiveGame> {
  return new Map<string, LiveGame>([...events.map((e) => [e.id, toGame(e, e.sport)] as const), ...matches.map((m) => [m.id, toGame(m, "football")] as const)]);
}
/** Como vai uma aposta com o marcador de agora. */
export const decidedNow = (bet: { market: string; selection: string }, g: LiveGame): boolean | null =>
  betNow({ mercado: bet.market, selecao: bet.selection }, { sport: g.desporto, phase: g.fase, home: { name: g.casa, score: g.golos?.[0] ?? null }, away: { name: g.fora, score: g.golos?.[1] ?? null }, ...(g.extra ? { extra: true } : {}) });

/** Fecha o que já acabou e diz como vai o que está a decorrer. */
export function overlay<T extends LivePick>(picks: readonly T[], settle: (p: T) => T, games: ReadonlyMap<string, LiveGame>): T[] {
  return picks.map((p) => {
    if (p.won !== undefined) return p;
    const done = settle(p), g = games.get(p.matchId);
    if (done.won !== undefined || g?.fase !== "in") return done;
    return { ...done, agora: { marcador: g.marcador, detalhe: g.detalhe, decidida: decidedNow({ market: p.market, selection: p.selection ?? p.title }, g) } };
  });
}

const OLDEST = -3, compact = (day: string) => day.replace(/-/g, "");
type Due = { day: string; kickoff: string };
/** Dias com jogos começados e por fechar, em relação a hoje. */
export const dueOffsets = (items: readonly Due[], today: string, now: number): number[] =>
  [...new Set(items.filter((p) => Date.parse(p.kickoff) <= now).map((p) => dayOffset(compact(p.day), today)))].filter((n) => n >= OLDEST && n <= 1).sort((a, b) => b - a);

let state: Registry = { pronto: false, em: "", futebol: [], outras: [], vivo: [], contagem: null, jogos: new Map() };
const listeners = new Set<() => void>();
let timer = 0, running = false;
async function turn(): Promise<void> {
  const [football, sports, contagem, file, feed, specials] = await Promise.all([fetchPublicPicks(), fetchSportPicks(), fetchCounts(), fetchLiveFile(), readConversa(), fetchSpecials().catch(() => null)]);
  const now = Date.now(), today = footballDateKey(0).replace(/-/g, "");
  const f: SavedPick[] = football ? allFootball({ futebol: football.escolhas, destaques: football.destaques }) : state.futebol, s = sports?.escolhas ?? (state.outras as SavedSportPick[]);
  // As apostas que a pessoa registou também se acompanham, mesmo em jogos que não escolhemos.
  const pending = loadBetLedger(window.localStorage).filter((b) => b.status === "pending"), own = pending.map((b) => ({ day: dayOf(b.kickoff), kickoff: b.kickoff, outro: COMPETITION_NAMES.has(b.league) }));
  const vivo = counted(mergeTips(file?.apostas ?? (state.vivo as unknown as LiveTip[]), feed?.apostas ?? []));
  const open = (p: SavedPick) => p.won === undefined;
  // Na primeira vez mostra-se já o que está guardado: os marcadores juntam-se a seguir.
  if (!state.pronto && (football || sports || vivo.length)) {
    state = { ...state, pronto: true, em: new Date().toISOString(), futebol: f as LivePick[], outras: s as LivePick[], vivo: vivo as unknown as LivePick[], contagem };
    for (const tell of listeners) tell();
  }
  // Jogos com apostas de jogadores, cantos e cartões por decidir: também se acompanha o marcador.
  const extra = (specials?.escolhas ?? []).filter(isOpenSpecial), ball = extra.filter((p) => SPECIAL_SPORT[p.fonte] === "football"), other = extra.filter((p) => SPECIAL_SPORT[p.fonte] !== "football");
  const nights = own.filter((b) => b.outro).flatMap((b) => [b, { ...b, day: addDays(compact(b.day), -1) }]);
  const [boards, events] = await Promise.all([
    Promise.all(dueOffsets([...f.filter(open), ...ball, ...own.filter((b) => !b.outro)], today, now).map((n) => loadBoard(n).then((b) => b.matches).catch(() => []))),
    Promise.all(dueOffsets([...s.filter(open), ...other, ...nights], today, now).map((n) => loadMultiSportBoard(n, false, { includeExpandedSports: true }).then((b) => b.events).catch(() => []))),
  ]);
  // Os jogos a decorrer pedem-se à parte: o quadro do dia pode ter mais de um minuto.
  const board = boards.flat(), wanted = new Set([...[...f.filter(open), ...ball].map((p) => p.matchId), ...pending.map((b) => b.matchId)]);
  const live = board.filter((m) => wanted.has(m.id) && (m.phase === "in" || (m.phase === "pre" && Date.parse(m.kickoff) <= now)));
  const newer = new Map((live.length ? await refreshLiveMatches(live).catch(() => []) : []).map((m) => [m.id, m]));
  const matches = board.map((m) => { const next = newer.get(m.id); return next && !(m.phase === "post" && next.phase !== "post") ? next : m; }), games = events.flat(), byMatch = new Map(matches.map((m) => [m.id, m])), byEvent = new Map(games.map((e) => [e.id, e])), jogos = gamesOf(matches, games);
  state = {
    pronto: true, marcadores: true, em: new Date().toISOString(), jogos,
    futebol: overlay(f as LivePick[], (p) => settlePick(p, byMatch.get(p.matchId)), jogos),
    outras: overlay(s as LivePick[], (p) => settleSportPick(p as SavedSportPick, byEvent.get(p.matchId)), jogos),
    vivo: vivo.map((t): LivePick => { const g = feed?.jogos[t.matchId]; return t.won !== undefined || g?.f !== "in" ? t : { ...t, agora: { marcador: `${g.h}–${g.a}`, detalhe: pt(g.d), decidida: null } }; }),
    contagem: contagem ?? state.contagem,
  };
  for (const tell of listeners) tell();
}
const EVERY = 30_000;
async function loop(): Promise<void> {
  window.clearTimeout(timer);
  if (running) return;
  running = true;
  try { if (!document.hidden) await turn(); }
  catch { if (!state.pronto) { state = { ...state, pronto: true }; for (const tell of listeners) tell(); } }
  finally { running = false; }
  window.clearTimeout(timer);
  if (listeners.size) timer = window.setTimeout(() => void loop(), EVERY);
}
const back = () => { if (!document.hidden) void loop(); };
/** Só trabalha enquanto houver uma página a mostrar resultados. */
export function subscribeRegistry(tell: () => void): () => void {
  listeners.add(tell);
  if (listeners.size === 1) { void loop(); document.addEventListener("visibilitychange", back); window.addEventListener("marb0ro:state-updated", back); }
  return () => {
    listeners.delete(tell);
    if (!listeners.size) { window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); window.removeEventListener("marb0ro:state-updated", back); }
  };
}
export const readRegistry = (): Registry => state;
