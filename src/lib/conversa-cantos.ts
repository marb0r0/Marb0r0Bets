/** Cantos e remates ao vivo na conversa: segue os que já saíram e propõe os que a conta do momento permite. */
import { isExtraTime } from "./aposta-agora.ts";
import { PACE_STATS, paceBets, paceKey, type Curve, type PaceBet, type Spreads } from "./cantos-vivo.ts";
import { HIGH_MAX_P, HIGH_MIN_P, LONG_MAX_P, LONG_MIN_P, MAX_GAME, makeTip, tipKey, type Feed, type LiveTip } from "./conversa.ts";
import { dayOf } from "./day-picks.ts";
import { proven, type Cells } from "./especiais.ts";
import { readPaceMarket } from "./lances-nome.ts";
import type { MatchView } from "./football.ts";
import type { PaceStat } from "./ritmo.ts";

/** O que a recolha publica para o servidor fazer as contas ao minuto. */
export type PaceModel = { em: string; curvas: Record<PaceStat, Curve>; folgas: Spreads; prova: Cells; jogos: number; /** Médias esperadas nos jogos das próximas horas. */ medias: Record<string, Partial<Record<PaceStat, [number, number]>> & { inicio?: number }> };
export const isPaceModel = (raw: unknown): raw is PaceModel => { const m = raw as Partial<PaceModel> | null; return Boolean(m && [m.curvas, m.folgas, m.prova, m.medias].every((x) => x && typeof x === "object")); };
export const paceMarket = (b: Pick<PaceBet, "estat" | "quem" | "lado" | "meta">): string => `LC ${b.estat} ${b.quem} ${b.lado} ${b.meta}`;
export const isPaceMarket = (market: string): boolean => readPaceMarket(market) !== null;
type Counts = Partial<Record<PaceStat, [number, number]>>;
/** Como está a aposta com o que já se contou: decidida, ou ainda em aberto. */
export function paceState(market: string, seen: Counts | undefined, over: boolean): boolean | null {
  const m = readPaceMarket(market), pair = m && seen?.[m.estat];
  if (!m || !pair) return null;
  const n = m.quem === "casa" ? pair[0] : m.quem === "fora" ? pair[1] : pair[0] + pair[1];
  if (m.lado === "mais") return n >= m.meta ? true : over ? false : null;
  return n > m.meta ? false : over ? true : null;
}
/** Cada tipo mede-se sete vezes por jogo: pede-se mais do que nos outros para dar por provado. */
export const PACE_PROOF = 1500;
const MINUTE = 60_000, CONFIRM = 80_000, FIRST = 20, LAST = 75, GAP = 12 * MINUTE, PER_HOUR = 4, PER_DAY = 16, USUAL: readonly [number, number] = [0.7, 0.82];
type Band = "usual" | "alta" | "longa";
const RANGE: Record<Band, readonly [low: number, high: number, ideal: number]> = { usual: [...USUAL, 0.77], alta: [HIGH_MIN_P, HIGH_MAX_P, 0.58], longa: [LONG_MIN_P, LONG_MAX_P, 0.42] };
const settled = (t: LiveTip) => t.won !== undefined || t.nula === true;
const WORD: Record<PaceStat, string> = { cantos: "cantos", remates: "remates", alvo: "remates à baliza" };
/** Durante os descontos da 1.ª parte não se sabe quanto falta: espera-se pelo intervalo. */
const minuteNow = (detail: string): number | null => (/^(HT|Intervalo)/i.test(detail) ? 45 : /^45/.test(detail) ? null : /^(\d{1,2})/.test(detail) ? Number(/^(\d{1,2})/.exec(detail)![1]) : null);
const comma = (v: number) => v.toFixed(1).replace(".", ",");
/** Uma por jogo: assim nunca se contradizem. */
export function advancePace(feed: Feed, { matches, before, model, now, paused = false, tipos = () => true, teste = false, evitar = new Set() }: { matches: readonly MatchView[]; before: Feed; model: PaceModel | null; now: number; paused?: boolean; tipos?: (group: string) => boolean; teste?: boolean; /** Jogos que já têm uma aposta de cantos ou remates dada antes de começar. */ evitar?: ReadonlySet<string> }): Feed {
  const em = new Date(now).toISOString(), jogos: Feed["jogos"] = { ...feed.jogos }, byId = new Map(matches.map((m) => [m.id, m]));
  let apostas = feed.apostas.map((t) => {
    if (!isPaceMarket(t.market) || settled(t)) return t;
    const m = byId.get(t.matchId), old = before.jogos[t.matchId]?.x?.[t.market];
    if (!m || m.phase === "pre") return t;
    const post = m.phase === "post";
    // Sem os números finais ao fim de umas horas, ou com prolongamento, não conta.
    if (post && (isExtraTime(m.detail) || now - Date.parse(t.kickoff) > 5 * 60 * MINUTE)) { const last = isExtraTime(m.detail) ? null : paceState(t.market, m.lances, true); return last === null ? { ...t, nula: true as const, fim: em } : { ...t, won: last, fim: em }; }
    // O que se passa no prolongamento não conta para as casas: fica por decidir e no fim é anulada.
    if (!post && isExtraTime(m.detail)) return t;
    const won = paceState(t.market, m.lances, post);
    if (won === null) return t;
    const first = old && old[0] === Number(won) ? old[1] : now;
    // Um canto ou um remate pode ser corrigido: só conta se ainda lá estiver na leitura seguinte.
    if (now - first < CONFIRM) { const state = jogos[m.id]; if (state) jogos[m.id] = { ...state, x: { ...state.x, [t.market]: [won ? 1 : 0, first] } }; else jogos[m.id] = { h: m.homeScore ?? 0, a: m.awayScore ?? 0, f: m.phase, d: m.detail, v: m.vermelhos ?? [0, 0], g: 0, x: { [t.market]: [won ? 1 : 0, first] } }; return t; }
    return { ...t, won, score: `${m.homeScore}–${m.awayScore}`, fim: em, ...(post ? {} : { fimMinuto: m.detail }) };
  });
  if (paused || !model) return { ...feed, apostas, jogos };
  const had = new Set(before.apostas.map(tipKey)), own = apostas.filter((t) => isPaceMarket(t.market)), since = (ms: number) => own.filter((t) => now - Date.parse(t.em) < ms).length, today = dayOf(em);
  // Uma aposta de cada vez: se o futebol acabou de falar, os cantos esperam pela volta seguinte.
  if (!teste && (apostas.some((t) => !t.sport && !had.has(tipKey(t))) || since(GAP) || since(60 * MINUTE) >= PER_HOUR || own.filter((t) => dayOf(t.em) === today).length >= PER_DAY)) return { ...feed, apostas, jogos };
  const order: Band[] = (["usual", "alta", "usual", "longa"] as const).slice(own.length % 4).concat(["usual", "alta", "longa"]), groupOf = (band: Band) => `lances${band === "alta" ? "+" : band === "longa" ? "++" : ""}`;
  const options = matches.flatMap((m) => {
    const means = model.medias[m.id], minute = minuteNow(m.detail);
    if (m.phase !== "in" || !means || !m.lances || minute === null || evitar.has(m.id) || minute < FIRST || minute > LAST || isExtraTime(m.detail) || own.some((t) => t.matchId === m.id) || (!teste && feed.apostas.filter((t) => t.matchId === m.id).length >= MAX_GAME)) return [];
    const reds = m.vermelhos ?? [0, 0], short = reds[0] !== reds[1];
    // Dez contra dez, ou dois a menos: quase não há jogos assim para medir.
    if (Math.abs(reds[0] - reds[1]) > 1 || (!short && reds[0])) return [];
    return PACE_STATS.flatMap((stat) => {
      const mean = means[stat], seen = m.lances![stat], curve = model.curvas[stat];
      if (!mean || !seen || !curve) return [];
      return paceBets(stat, mean, curve, { minuto: minute, vistos: seen, golos: [m.homeScore ?? 0, m.awayScore ?? 0], vermelhos: reds }, model.folgas)
        .filter((b) => { const cell = model.prova[paceKey(b, short)]; return (cell?.n ?? 0) >= PACE_PROOF && proven(cell); }).map((b) => ({ m, b, stat, seen, short }));
    });
  });
  for (const band of order) {
    if (!tipos(groupOf(band))) continue;
    const [low, high, ideal] = RANGE[band], best = options.filter(({ b }) => b.p >= low && b.p <= high).sort((x, y) => Math.abs(x.b.p - ideal) - Math.abs(y.b.p - ideal) || x.m.id.localeCompare(y.m.id))[0];
    if (!best) continue;
    const { m, b, stat, seen } = best, n = b.quem === "casa" ? seen[0] : b.quem === "fora" ? seen[1] : seen[0] + seen[1];
    apostas = [...apostas, makeTip(m, paceMarket(b), b.p, `Já houve ${n}${best.short ? `, e ${(m.vermelhos?.[0] ?? 0) > (m.vermelhos?.[1] ?? 0) ? m.home : m.away} joga com menos um` : ""}. Contamos com mais ${comma(b.falta)} ${WORD[stat]} até ao fim.`, now, false, undefined, band === "usual" ? "" : band)];
    break;
  }
  return { ...feed, apostas, jogos };
}
