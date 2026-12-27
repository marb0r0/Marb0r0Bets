/** Escolhas do dia das outras modalidades: gravadas antes dos jogos, iguais para todos, e fechadas com o resultado. */
import { betOutcome, innerTotals, type SportTierBet } from "./apostas-modalidades.ts";
import { PER_TIER, TIERS, type TierId } from "./bet-tiers.ts";
import type { SavedPick } from "./day-picks.ts";
import type { MultiSportEvent, OtherSport } from "./multi-sport-types.ts";
import { leagueKeyOf, sportTiers } from "./sport-card.ts";

export type SavedSportPick = SavedPick & { sport: OtherSport; liga: string; selection: string };
export type PublicSportPicks = { em: string; desde: string; escolhas: SavedSportPick[] };
export type SportPick = { event: MultiSportEvent; bet: SportTierBet; tier: TierId };

/** Os campeonatos que mais interessam cá aparecem primeiro. */
const FIRST = ["liga-portuguesa-de-basquetebol", "portugal-basketball-cup", "euroleague", "nba", "nfl", "nhl", "atp", "wta", "eurocup-basketball", "spain-acb-league", "basketball-champions-league"];
const rank = (event: MultiSportEvent) => { const at = FIRST.indexOf(leagueKeyOf(event)); return at < 0 ? FIRST.length : at; };
const MIN_LEFT = 15 * 60_000;

/**
 * Quatro apostas por nível, de jogos diferentes e sem uma modalidade ocupar tudo quando há mais por onde escolher.
 * Nos dias com poucos jogos, o mesmo jogo pode aparecer em níveis diferentes.
 */
export function pickSports(events: MultiSportEvent[], options: { now?: number; taken?: ReadonlyArray<{ matchId: string; tier: TierId }>; room?: Partial<Record<TierId, number>> } = {}): Record<TierId, SportPick[]> {
  const now = options.now ?? Date.now(), used = new Set(options.taken?.map((t) => t.matchId));
  const out: Record<TierId, SportPick[]> = { cautelosas: [], normais: [], arriscadas: [] };
  const open = events.filter((e) => e.phase === "pre" && Date.parse(e.start) > now + MIN_LEFT).map((event) => ({ event, tiers: sportTiers(event) }));
  const sports = new Set(open.filter((o) => o.tiers).map((o) => o.event.sport)).size;
  for (const { id, target } of TIERS) {
    const room = options.room?.[id] ?? PER_TIER;
    const all = open.flatMap(({ event, tiers }) => (tiers?.[id] ?? []).map((bet) => ({
      event, bet, tier: id, score: Math.abs(bet.probability - 1 / target) * 2 + rank(event) * 0.015 - (event.odds?.homeOdds ? 0.06 : 0),
    }))).sort((a, b) => a.score - b.score || Date.parse(a.event.start) - Date.parse(b.event.start));
    const bySport = new Map<string, number>(), byKind = new Map<string, number>();
    const here = new Set(options.taken?.filter((t) => t.tier === id).map((t) => t.matchId));
    for (const pass of ["variada", "livre", "repetida"] as const) for (const { event, bet, tier } of all) {
      const strict = pass === "variada";
      if (out[id].length >= room || here.has(event.id) || (pass !== "repetida" && used.has(event.id))) continue;
      const sport = bySport.get(event.sport) ?? 0, kind = byKind.get(bet.kind) ?? 0;
      // Quatro apostas com a mesma percentagem e do mesmo tipo pareciam uma só.
      const same = out[id].some((p) => Math.abs(p.bet.probability - bet.probability) < 0.008);
      if (strict && ((sports > 1 && sport >= 2) || kind >= 1 || same)) continue;
      out[id].push({ event, bet, tier }); used.add(event.id); here.add(event.id);
      bySport.set(event.sport, sport + 1); byKind.set(bet.kind, kind + 1);
    }
    out[id].sort((a, b) => Date.parse(a.event.start) - Date.parse(b.event.start));
  }
  return out;
}

export const toSavedSportPick = ({ event, bet, tier }: SportPick, day: string): SavedSportPick => ({
  day, tier, matchId: event.id, match: `${event.home} – ${event.away}`, kickoff: event.start, market: bet.market, title: bet.title, selection: bet.selection,
  probability: Number(bet.probability.toFixed(4)), odds: Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), ...(bet.bookOdds !== null ? { casa: true as const } : {}), ...(bet.base ? { base: Number(bet.base.toFixed(4)) } : {}),
  sport: event.sport, liga: event.competition, ...(event.homeLogo || event.awayLogo ? { logos: [event.homeLogo ?? null, event.awayLogo ?? null] as [string | null, string | null] } : {}),
});

export function settleSportPick(pick: SavedSportPick, event: MultiSportEvent | undefined): SavedSportPick {
  if (pick.won !== undefined || event?.phase !== "post" || event.homeScore === null || event.awayScore === null) return pick;
  const hs = Number(event.homeScore), as = Number(event.awayScore);
  if (!Number.isFinite(hs) || !Number.isFinite(as) || hs + as === 0) return pick;
  // Uma desistência no ténis deixa os sets a meio: as casas costumam anular.
  if (event.sport === "tennis" && (/ret|walk|w\/o|desist/i.test(event.detail) || Math.max(hs, as) < 2)) return pick;
  const won = betOutcome(pick, { home: event.home, away: event.away, hs, as, parciais: innerTotals(event) });
  return won === null ? pick : { ...pick, won, score: `${hs}–${as}` };
}

const DAY = 86_400_000;
/** Uma escolha gravada já não muda: só se completam os lugares vazios do dia e se fecham os jogos acabados. */
export function updateSportPicks(saved: SavedSportPick[], events: MultiSportEvent[], today: string, options: { now: number; keepDays: number; /** Jogos do dia, quando já é hora de escolher. */ board: MultiSportEvent[] | null }): SavedSportPick[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  // Um jogo adiado sai do registo em vez de ficar por fechar para sempre.
  const off = (p: SavedSportPick) => { const e = byId.get(p.matchId); return e?.phase === "post" && e.homeScore === null && p.won === undefined; };
  const kept = saved.filter((p) => Date.parse(p.kickoff) > options.now - options.keepDays * DAY && !off(p)).map((p) => settleSportPick(p, byId.get(p.matchId)));
  if (!options.board) return kept;
  const own = kept.filter((p) => p.day === today), room = Object.fromEntries(TIERS.map(({ id }) => [id, PER_TIER - own.filter((p) => p.tier === id).length])) as Record<TierId, number>;
  const fresh = pickSports(options.board, { now: options.now, taken: kept, room });
  return [...kept, ...TIERS.flatMap(({ id }) => fresh[id].map((pick) => toSavedSportPick(pick, today)))];
}
