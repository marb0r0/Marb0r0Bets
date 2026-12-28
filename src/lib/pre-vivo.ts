/**
 * Os prognósticos de antes do jogo dentro da conversa ao vivo: um cartão azul, por jogo, na hora anterior ao começo.
 * Só contas, sem rede. São os mesmos da página Prognósticos e contam lá; aqui só se mostram e se diz como acabaram.
 */
import type { FeedEvent } from "./conversa.ts";
import { currentNumbers, settlePick, type SavedPick } from "./day-picks.ts";
import { settleSportPick, type SavedSportPick } from "./escolhas-modalidades.ts";
import { SPECIAL_SPORT, type SpecialPick } from "./especiais.ts";
import type { MatchView } from "./football.ts";
import type { MultiSportEvent, OtherSport } from "./multi-sport-types.ts";
import { calledOff } from "./percentagem.ts";

/** `esp`: cantos, remates, cartões e jogadores. `nula`: não conta, ou o jogador ficou de fora. */
export type PrePick = SavedPick & { sport?: OtherSport; selection?: string; liga?: string; ligaId?: string; esp?: true; nula?: true };
type PreEvent = Extract<FeedEvent, { tipo: "antes" }>;
type World = { matches: ReadonlyMap<string, MatchView>; events: readonly MultiSportEvent[] };
const MINUTE = 60_000, HOUR = 60 * MINUTE, GAP = 25 * MINUTE;
/** Apostas por cartão. Um jogo nunca se parte em dois. */
const PER_CARD = 8;
/** O nome diz a aposta: a mesma pode estar em duas categorias, e nas outras modalidades o mercado sozinho não chega. */
export const preKey = (p: Pick<SavedPick, "matchId" | "title">): string => `${p.matchId}|${p.title}`;
/** O mesmo identificador que a página Prognósticos usa no boletim. */
export const preSlipId = (p: PrePick): string => (p.esp ? `${p.matchId}:esp:${p.market}` : p.sport ? `ms:${p.matchId}:${p.selection ?? p.title}` : `${p.matchId}:pre:${p.market}`);

/** Junta as três listas da página Prognósticos, com emblemas, campeonato e a percentagem de agora. */
export function prePicks({ futebol, outras, especiais }: { futebol: readonly SavedPick[]; outras: readonly SavedSportPick[]; especiais: readonly SpecialPick[] }, { matches, events }: World): PrePick[] {
  const byId = new Map(events.map((e) => [e.id, e])), seen = new Set<string>();
  const base = ({ day, tier, matchId, match, kickoff, market, title, probability, odds, casa, logos }: SavedPick): PrePick => ({ day, tier, matchId, match, kickoff, market, title, probability, odds, ...(casa ? { casa } : {}), ...(logos ? { logos } : {}) });
  const dress = (p: PrePick): PrePick => {
    const m = p.sport ? undefined : matches.get(p.matchId), e = p.sport ? byId.get(p.matchId) : undefined;
    const logos = m ? [m.homeTeam?.logo ?? null, m.awayTeam?.logo ?? null] as [string | null, string | null] : p.logos ?? (e ? [e.homeLogo ?? null, e.awayLogo ?? null] as [string | null, string | null] : undefined);
    return { ...p, ...(logos ? { logos } : {}), ...(m ? { liga: m.league, ligaId: m.leagueId } : e && !p.liga ? { liga: e.competition } : {}) };
  };
  return [
    ...futebol.filter((p) => p.won === undefined).map((p) => { const now = currentNumbers(p, matches.get(p.matchId)); return dress({ ...base(p), probability: Number(now.probability.toFixed(4)), odds: Number(now.odds.toFixed(2)) }); }),
    ...outras.filter((p) => p.won === undefined).map((p) => dress({ ...base(p), sport: p.sport as OtherSport, ...(p.selection ? { selection: p.selection } : {}), ...(p.liga ? { liga: p.liga } : {}) })),
    ...especiais.filter((p) => p.won === undefined && !p.nula && !p.fora).map((p) => { const sport = SPECIAL_SPORT[p.fonte]; return dress({ ...base(p), ...(sport === "football" ? {} : { sport }), liga: p.liga, ...(p.ligaId ? { ligaId: p.ligaId } : {}), esp: true }); }),
  ].filter((p) => {
    // A hora gravada pode enganar: um jogo que já começou, ou que foi adiado, não entra.
    const game = p.sport ? byId.get(p.matchId) : matches.get(p.matchId);
    return !game || (game.phase === "pre" && !calledOff(game.detail));
  }).filter((p) => !seen.has(preKey(p)) && Boolean(seen.add(preKey(p))));
}

/** Os cartões a pôr na conversa agora: o que começa na próxima hora e ainda não se disse. De 25 em 25 minutos, para não a encher. */
export function preCards(eventos: readonly FeedEvent[], picks: readonly PrePick[], now: number): PreEvent[] {
  const before = eventos.filter((e): e is PreEvent => e.tipo === "antes");
  // Quem entra à última hora no lugar de um ausente não espera pelo cartão seguinte: o jogo começava antes.
  const most = now - before.reduce((at, e) => Math.max(at, Date.parse(e.em)), 0) < GAP ? GAP : HOUR;
  const told = new Set(before.flatMap((e) => e.escolhas.map(preKey)));
  const soon = picks.filter((p) => { const left = Date.parse(p.kickoff) - now; return left > 0 && left <= most && !told.has(preKey(p)); });
  const cards: PrePick[][] = [];
  for (const game of byGame(soon)) { const last = cards[cards.length - 1]; if (last && last.length + game.length <= PER_CARD) last.push(...game); else cards.push([...game]); }
  const em = new Date(now).toISOString();
  return cards.map((escolhas, i) => ({ id: `a:${em}${i ? `~${i}` : ""}`, em, tipo: "antes", pre: true, escolhas }));
}
/** Um grupo por jogo, por hora e com o futebol primeiro; em cada jogo, da mais segura para a menos segura. */
export function byGame<T extends PrePick>(picks: readonly T[]): T[][] {
  const games = new Map<string, T[]>();
  for (const p of picks) games.set(p.matchId, [...(games.get(p.matchId) ?? []), p]);
  return [...games.values()].map((g) => [...g].sort((a, b) => b.probability - a.probability)).sort((a, b) => Date.parse(a[0].kickoff) - Date.parse(b[0].kickoff) || Number(Boolean(a[0].sport)) - Number(Boolean(b[0].sport)) || a[0].match.localeCompare(b[0].match, "pt-PT"));
}

/**
 * Escreve nos cartões azuis como acabou cada aposta. As que não tiveram cartão de fim do jogo saem num só cartão de
 * resultados; cantos, remates e jogadores já têm o deles.
 */
export function followPre(eventos: readonly FeedEvent[], { matches, events, saved, now }: World & { /** O que o registo já fechou. */ saved: ReadonlyArray<SavedPick & { nula?: boolean; fora?: boolean }>; now: number }): FeedEvent[] {
  if (!eventos.some((e) => e.tipo === "antes" && e.escolhas.some((p) => p.won === undefined))) return [...eventos];
  const known = new Map(saved.map((p) => [preKey(p), p])), sports = new Map(events.map((e) => [e.id, e])), ended = new Set(eventos.flatMap((e) => (e.tipo === "fim" ? [e.jogo] : []))), fresh = new Map<string, PrePick>();
  const settle = (p: PrePick): PrePick => {
    const own = known.get(preKey(p)), { nula: _nula, ...rest } = p;
    if (own?.won !== undefined) return { ...rest, won: own.won, ...(own.score ? { score: own.score } : {}) };
    if (own?.nula || own?.fora) return { ...p, nula: true };
    if (p.esp) return p;
    const e = sports.get(p.matchId), m = matches.get(p.matchId), game = p.sport ? e : m, done = p.sport ? settleSportPick(rest as unknown as SavedSportPick, e) as unknown as PrePick : settlePick(rest as PrePick, m);
    // Prolongamento, desistência ou jogo que não se fez: não conta, a não ser que o registo venha a fechá-la.
    return done.won === undefined && game && (game.phase === "post" || calledOff(game.detail)) ? { ...p, nula: true } : done;
  };
  const out = eventos.map((e): FeedEvent => {
    if (e.tipo !== "antes") return e;
    let changed = false;
    const escolhas = e.escolhas.map((p) => {
      if (p.won !== undefined) return p;
      const next = settle(p);
      if (next.won === undefined && Boolean(next.nula) === Boolean(p.nula)) return p;
      changed = true;
      if (e.pre && next.won !== undefined && !next.esp && !ended.has(next.matchId)) fresh.set(preKey(next), next);
      return next;
    });
    return changed ? { ...e, escolhas } : e;
  });
  const em = new Date(now).toISOString(), list = [...fresh.values()];
  for (let i = 0; i < list.length; i += 12) out.push({ id: `p:${em}${i ? `~${i}` : ""}`, em, tipo: "feitos", pre: true, escolhas: list.slice(i, i + 12) });
  return out;
}

/** Os mesmos cartões só com as apostas que passam no filtro; os que ficam vazios saem. */
export const onlyPre = (eventos: readonly FeedEvent[], keep: (p: PrePick) => boolean): FeedEvent[] => eventos.flatMap((e): FeedEvent[] => { if (e.tipo !== "antes") return []; const escolhas = e.escolhas.filter(keep); return escolhas.length ? [{ ...e, escolhas }] : []; });
