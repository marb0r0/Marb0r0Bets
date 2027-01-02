/** Todos os prognósticos de um dia numa só lista: antes do jogo, ao vivo e de jogadores, juntos por jogo e por hora. */
import type { TierId } from "./bet-tiers.ts";
import { calledOff } from "./percentagem.ts";
import type { LiveTip } from "./conversa.ts";
import { outText, SPECIAL_SPORT, type SpecialPick } from "./especiais.ts";
import type { MatchView } from "./football.ts";
import type { AnySport, MultiSportEvent } from "./multi-sport-types.ts";
import type { LivePick } from "./registo-vivo.ts";

export type Origin = "antes" | "vivo" | "especial";
export type Entry = { key: string; /** O mesmo identificador que as outras páginas usam no boletim. */ slipId: string; origem: Origin; pick: LivePick; porque?: string; aviso?: string; /** Minuto e resultado quando saiu, nas apostas ao vivo. */ quando?: string };
export type Phase = "in" | "pre" | "post" | "espera";
export type GameInfo = { sport: AnySport; fase: "in" | "pre" | "post"; casa: string; fora: string; inicio: string; liga: string; logos: [string | null, string | null]; marcador: string; detalhe: string };
export type Group = { id: string; sport: AnySport; fase: Phase; casa: string; fora: string; inicio: string; liga: string; logos: [string | null, string | null]; marcador: string; detalhe: string; apostas: Entry[] };
export type Filter = { desporto: "all" | AnySport; tipo: "tudo" | Origin; risco: "all" | TierId | "desde150" | "fortes" };

export function infoOf(matches: readonly MatchView[], events: readonly MultiSportEvent[]): Map<string, GameInfo> {
  const score = (h: unknown, a: unknown, fase: string) => (fase === "pre" || h === null || a === null || h === undefined || a === undefined ? "" : `${h}–${a}`);
  return new Map<string, GameInfo>([
    ...events.map((e): [string, GameInfo] => [e.id, { sport: e.sport, fase: e.phase, casa: e.home, fora: e.away, inicio: e.start, liga: e.competition, logos: [e.homeLogo ?? null, e.awayLogo ?? null], marcador: score(e.homeScore, e.awayScore, e.phase), detalhe: e.detail }]),
    ...matches.map((m): [string, GameInfo] => [m.id, { sport: "football", fase: m.phase, casa: m.home, fora: m.away, inicio: m.kickoff, liga: m.league, logos: [m.homeTeam?.logo ?? null, m.awayTeam?.logo ?? null], marcador: score(m.homeScore, m.awayScore, m.phase), detalhe: m.detail }]),
  ]);
}
const isLong = (p: LivePick) => ("grande" in p && Boolean(p.grande)) || ("longa" in p && Boolean(p.longa));
/** Odd a partir da qual uma aposta simples é das fortes. */
export const STRONG_ODD = 2;
export const sportOf = (p: LivePick, origem: Origin): AnySport => (origem === "especial" ? SPECIAL_SPORT[(p as unknown as SpecialPick).fonte] : p.sport ?? "football");

export type Source = { day: string; futebol: readonly LivePick[]; outras: readonly LivePick[]; vivo: readonly LivePick[]; especiais: readonly SpecialPick[]; jogos: ReadonlyMap<string, GameInfo>; now: number };
/** A fonte às vezes só diz "2nd": no ténis é o set, no resto o período. */
const part = (t: LiveTip): string => t.minuto.replace(/^(\d)(?:st|nd|rd|th)$/i, `$1.º ${t.sport === "tennis" || t.sport === "volleyball" ? "set" : "período"}`);
const ORDER: Record<Origin, number> = { antes: 0, especial: 1, vivo: 2 };
export function entriesOf({ day, futebol, outras, vivo, especiais }: Omit<Source, "jogos" | "now">): Entry[] {
  const own = <T extends { day: string }>(list: readonly T[]) => list.filter((p) => p.day === day);
  return [
    ...own(futebol).map((p): Entry => ({ key: `f:${p.tier}:${p.matchId}:${p.market}`, slipId: `${p.matchId}:pre:${p.market}`, origem: "antes", pick: p })),
    ...own(outras).map((p): Entry => ({ key: `m:${p.tier}:${p.matchId}:${p.market}:${p.title}`, slipId: `ms:${p.matchId}:${p.selection ?? p.title}`, origem: "antes", pick: p })),
    ...own(especiais).filter((p) => !p.nula).map((p): Entry => ({ key: `e:${p.matchId}:${p.market}`, slipId: `${p.matchId}:esp:${p.market}`, origem: "especial", pick: p as unknown as LivePick, porque: p.porque, ...(p.fora ? { aviso: outText(p) } : p.troca ? { aviso: "Entrou no lugar de um ausente." } : {}) })),
    ...own(vivo).map((p): Entry => { const t = p as unknown as LiveTip; return { key: `v:${p.matchId}:${p.market}`, slipId: `${p.matchId}:live:${p.market}`, origem: "vivo", pick: p, porque: t.porque, quando: `${part(t)}, estava ${t.ao[0]}–${t.ao[1]}` }; }),
  ];
}
export const passes = (e: Entry, f: Filter): boolean => (f.desporto === "all" || sportOf(e.pick, e.origem) === f.desporto) && (f.tipo === "tudo" || e.origem === f.tipo) && (f.risco === "all" || (f.risco === "fortes" ? e.pick.odds >= STRONG_ODD : f.risco === "desde150" ? Math.round(e.pick.odds * 100) >= 150 : !isLong(e.pick) && e.pick.tier === f.risco));

const sentAt = (e: Entry): number => Date.parse((e.pick as unknown as LiveTip).em ?? "") || 0;
/** As apostas ao vivo que o administrador não tirou. */
export const notCancelled = (vivo: readonly LivePick[], canceladas: readonly string[]): LivePick[] => { const gone = new Set(canceladas); return vivo.filter((p) => !gone.has(`t:${p.matchId}|${p.market}`)); };
/** Um grupo por jogo. A decorrer primeiro (futebol à frente), depois por hora, e no fim os acabados, do mais recente para o mais antigo. */
export function groupByGame(entries: readonly Entry[], jogos: ReadonlyMap<string, GameInfo>, now: number): Group[] {
  const byGame = new Map<string, Entry[]>();
  for (const e of entries) byGame.set(e.pick.matchId, [...(byGame.get(e.pick.matchId) ?? []), e]);
  const groups = [...byGame].map(([id, list]): Group => {
    const g = jogos.get(id), first = list[0], p = first.pick, sport = sportOf(p, first.origem), [casa = "", fora = ""] = p.match.split(" – "), going = list.find((e) => e.pick.agora)?.pick.agora, start = Date.parse(g?.inicio ?? p.kickoff);
    const fase: Phase = g && !(g.fase === "pre" && start <= now) ? g.fase : going ? "in" : list.every((e) => e.pick.won !== undefined) ? "post" : start > now ? "pre" : "espera";
    const ended = list.find((e) => e.origem !== "especial" && e.pick.score)?.pick.score ?? "", logos = g?.logos ?? list.flatMap((e) => { const own = (e.pick as { logos?: [string | null, string | null] }).logos; return own ? [own] : []; })[0] ?? [null, null];
    return {
      id, sport, fase, casa: g?.casa ?? casa, fora: g?.fora ?? fora, inicio: g?.inicio ?? p.kickoff, liga: g?.liga ?? p.liga ?? "", logos,
      marcador: g?.marcador || going?.marcador || (fase === "post" ? ended : ""), detalhe: fase === "in" ? going?.detalhe || g?.detalhe || "" : fase === "post" && calledOff(g?.detalhe) ? g!.detalhe : "",
      // Com o jogo a decorrer, a aposta ao vivo é a que ainda se pode fazer: vem primeiro, a mais recente à frente.
      apostas: [...list].sort((a, b) => (fase === "in" || fase === "espera" ? Number(b.origem === "vivo") - Number(a.origem === "vivo") : 0) || ORDER[a.origem] - ORDER[b.origem] || (a.origem === "vivo" ? sentAt(b) - sentAt(a) : 0) || b.pick.probability - a.pick.probability),
    };
  });
  const place: Record<Phase, number> = { in: 0, espera: 1, pre: 2, post: 3 }, ball = (g: Group) => (g.sport === "football" ? 0 : 1), at = (g: Group) => Date.parse(g.inicio);
  return groups.sort((a, b) => place[a.fase] - place[b.fase] || (a.fase === "in" ? ball(a) - ball(b) : 0) || (a.fase === "post" ? at(b) - at(a) : at(a) - at(b)) || ball(a) - ball(b) || a.casa.localeCompare(b.casa, "pt-PT"));
}
export type Tally = { total: number; certas: number; erradas: number; abertas: number };
export const tallyOf = (list: ReadonlyArray<{ won?: boolean }>): Tally => { const certas = list.filter((p) => p.won === true).length, erradas = list.filter((p) => p.won === false).length; return { total: list.length, certas, erradas, abertas: list.length - certas - erradas }; };
/** As múltiplas de hoje: a conversa só guarda os últimos dias, e um dia a meio estragava a contagem já feita. */
export const countsAs = <T extends { day: string }>(list: readonly T[], today: string): T[] => list.filter((m) => m.day === today);
