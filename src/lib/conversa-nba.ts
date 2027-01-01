/** Jogadores da NBA e da NHL durante o jogo: segue as apostas que saíram e propõe outras nas pausas entre períodos. */
import { HIGH_MAX_P, HIGH_MIN_P, LONG_MAX_P, LONG_MIN_P, MAX_GAME, tipKey, type Feed, type LiveTip } from "./conversa.ts";
import { tierOf } from "./apostas-modalidades.ts";
import { dayOf } from "./day-picks.ts";
import { playerTitle, PLAYER_STATS, proven, type Stat } from "./especiais.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { breakBets, breakKey, type Break, type BreakBet, type BreakModel, type LiveSport } from "./nba-vivo.ts";

/** O que se esperava de cada jogador antes do jogo, pela ordem de `PLAYER_STATS.nba`. */
export type NbaGame = { inicio: number; j: Record<string, [nome: string, medias: Array<number | null>]> };
export type NbaLive = BreakModel & { em: string; medias: Record<string, NbaGame> };
export const isNbaLive = (raw: unknown): raw is NbaLive => { const m = raw as Partial<NbaLive> | null; return Boolean(m && [m.parte, m.folga, m.prova, m.medias].every((x) => x && typeof x === "object")); };
/** O que a tabela do jogo diz agora: números de quem já jogou. */
export type NbaBox = { pausa: Break | null; fim: boolean; j: ReadonlyMap<string, readonly number[]> };
/** Em que pausa está o jogo, pelo texto do marcador. */
export function breakOf(detail: string, sport: LiveSport = "nba"): Break | null {
  if (sport === "nba" && /^(halftime|intervalo|ht)\b/i.test(detail)) return 1;
  const m = /^(?:end of|fim do|0?0:00\s*-|0?:?0?0\.0\s*-)\s*(?:the )?([123])/i.exec(detail);
  // Na NBA o fim do 2.º é o intervalo; na NHL o fim do 3.º é o fim do jogo ou o prolongamento.
  return !m || m[1] === (sport === "nba" ? "2" : "3") ? null : ((Number(m[1]) - 1) as Break);
}
const MARKET = /^JG (pontos|triplos|ressaltos|assistencias|remates) (\d+) (\d+)$/;
export const nbaMarket = (estat: Stat, id: string, meta: number): string => `JG ${estat} ${id} ${meta}`;
export function readNbaMarket(market: string): { sport: LiveSport; stat: number; id: string; meta: number } | null {
  const m = MARKET.exec(market), sport: LiveSport = m?.[1] === "remates" ? "nhl" : "nba", stat = m ? PLAYER_STATS[sport].findIndex((s) => s.estat === m[1]) : -1;
  return m && stat >= 0 ? { sport, stat, id: m[2], meta: Number(m[3]) } : null;
}
export const isNbaTip = (t: Pick<LiveTip, "market">): boolean => readNbaMarket(t.market) !== null;
/** Cada tipo tem de cumprir em muitos casos de jogos que a conta não conhecia. */
export const BREAK_PROOF = 500;
const MINUTE = 60_000, GAP = 8 * MINUTE, PER_HOUR = 3, PER_DAY = 10, PER_GAME = 2;
type Band = "usual" | "alta" | "longa";
const RANGE: Record<Band, readonly [low: number, high: number, ideal: number]> = { usual: [0.7, 0.82, 0.77], alta: [HIGH_MIN_P, HIGH_MAX_P, 0.58], longa: [LONG_MIN_P, LONG_MAX_P, 0.42] };
const WORD: Record<LiveSport, string[]> = { nba: ["pontos", "triplos", "ressaltos", "assistências"], nhl: ["remates"] }, WHEN: Record<LiveSport, string[]> = { nba: ["no 1.º período", "até ao intervalo", "em três períodos"], nhl: ["no 1.º período", "em dois períodos"] };
export const sportOfEvent = (e: Pick<MultiSportEvent, "espnSlug">): LiveSport | null => (e.espnSlug === "nba" || e.espnSlug === "nhl" ? e.espnSlug : null);
export type LiveModels = Partial<Record<LiveSport, NbaLive | null>>;
const settled = (t: LiveTip) => t.won !== undefined || t.nula === true, comma = (v: number) => v.toFixed(1).replace(".", ",");
type Turn = { events: readonly MultiSportEvent[]; boxes: ReadonlyMap<string, NbaBox>; before: Feed; models: LiveModels; now: number; paused?: boolean; tipos?: (group: string) => boolean; teste?: boolean; /** Jogadores que já têm aposta dada antes do jogo: `jogo|jogador`. */ evitar?: ReadonlySet<string> };
export function advanceNba(feed: Feed, { events, boxes, before, models, now, paused = false, tipos = () => true, teste = false, evitar = new Set() }: Turn): Feed {
  const em = new Date(now).toISOString(), byId = new Map(events.map((e) => [e.id, e]));
  let apostas = feed.apostas.map((t) => {
    const bet = readNbaMarket(t.market), box = bet && boxes.get(t.matchId), e = byId.get(t.matchId);
    if (!bet || settled(t)) return t;
    // Sem números ao fim de muitas horas, não conta.
    if (!box) return now - Date.parse(t.kickoff) > 9 * 60 * MINUTE ? { ...t, nula: true as const, fim: em } : t;
    const done = box.j.get(bet.id)?.[bet.stat];
    if (done === undefined) return t;
    const won = done >= bet.meta ? true : box.fim ? false : null;
    return won === null ? t : { ...t, won, score: e ? `${e.homeScore}–${e.awayScore}` : undefined, fim: em, ...(box.fim || !e ? {} : { fimMinuto: e.detail }) };
  });
  if (paused || !(models.nba || models.nhl)) return { ...feed, apostas };
  const had = new Set(before.apostas.map(tipKey)), own = apostas.filter(isNbaTip), since = (ms: number) => own.filter((t) => now - Date.parse(t.em) < ms).length, today = dayOf(em);
  // Uma aposta de cada vez, e o futebol fala primeiro.
  if (!teste && (apostas.some((t) => !had.has(tipKey(t))) || since(GAP) || since(60 * MINUTE) >= PER_HOUR || own.filter((t) => dayOf(t.em) === today).length >= PER_DAY)) return { ...feed, apostas };
  const options = events.flatMap((e) => {
    const sport = sportOfEvent(e) ?? "nba", model = models[sport], box = boxes.get(e.id), game = model?.medias[e.id], h = Number(e.homeScore), a = Number(e.awayScore), mine = own.filter((t) => t.matchId === e.id);
    if (!model || e.phase !== "in" || !box || box.pausa === null || !game || e.homeScore === null || e.awayScore === null || !Number.isFinite(h) || !Number.isFinite(a) || mine.length >= PER_GAME || (!teste && feed.apostas.filter((t) => t.matchId === e.id).length >= MAX_GAME)) return [];
    const at = box.pausa;
    return Object.entries(game.j).flatMap(([id, [nome, medias]]) => {
      const seen = box.j.get(id);
      if (!seen || evitar.has(`${e.id}|${id}`) || mine.some((t) => readNbaMarket(t.market)?.id === id)) return [];
      return medias.flatMap((mean, stat) => (mean === null ? [] : breakBets(stat, at, mean, seen[stat] ?? 0, h - a, { ...model, desporto: sport }).filter((b) => { const cell = model.prova[breakKey(stat, at, b.band, sport)]; return (cell?.n ?? 0) >= BREAK_PROOF && proven(cell); }).map((b) => ({ e, sport, id, nome, seen: seen[stat] ?? 0, at, b }))));
    });
  });
  const order: Band[] = (["usual", "alta", "usual", "longa"] as const).slice(own.length % 4).concat(["usual", "alta", "longa"]);
  for (const band of order) {
    if (!tipos(`jogadores${band === "alta" ? "+" : band === "longa" ? "++" : ""}`)) continue;
    const [low, high, ideal] = RANGE[band], far = (b: BreakBet) => Math.abs(b.p - ideal), best = options.filter(({ b }) => b.p >= low && b.p <= high).sort((x, y) => far(x.b) - far(y.b) || x.id.localeCompare(y.id))[0];
    if (!best) continue;
    const { e, sport, id, nome, seen, at, b } = best, odds = Math.ceil(100 / b.p - 1e-6) / 100, title = playerTitle(nome, b.estat, b.meta);
    apostas = [...apostas, {
      day: dayOf(e.start), tier: tierOf(1 / odds), matchId: e.id, match: `${e.home} – ${e.away}`, kickoff: e.start, market: nbaMarket(b.estat, id, b.meta), title, selection: title, sport: e.sport, ...(band === "usual" ? {} : { alta: true as const }), ...(band === "longa" ? { longa: true as const } : {}),
      probability: Number(b.p.toFixed(4)), odds, vivo: true, em, minuto: e.detail, ao: [Number(e.homeScore), Number(e.awayScore)], liga: e.competition, casa_: { nome: e.home, logo: e.homeLogo ?? null }, fora_: { nome: e.away, logo: e.awayLogo ?? null },
      porque: `Leva ${seen} ${WORD[sport][b.stat]} ${WHEN[sport][at]}. Contamos com mais ${comma(b.falta)} até ao fim.`,
    }];
    break;
  }
  return { ...feed, apostas };
}
