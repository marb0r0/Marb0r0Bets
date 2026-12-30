/** Escolhas do dia das outras modalidades: gravadas antes dos jogos, iguais para todos, e fechadas com o resultado. */
import { betOutcome, innerTotals, type SportTierBet } from "./apostas-modalidades.ts";
import { PER_TIER, TIERS, type TierId } from "./bet-tiers.ts";
import { wideBraked, type SavedPick } from "./day-picks.ts";
import type { MultiSportEvent, OtherSport } from "./multi-sport-types.ts";
import { measuredTiers } from "./pontos.ts";
import { leagueKeyOf, sportTiers } from "./sport-card.ts";

export type SavedSportPick = SavedPick & { sport: OtherSport; liga: string; selection: string };
export type PublicSportPicks = { em: string; desde: string; escolhas: SavedSportPick[] };
export type SportPick = { event: MultiSportEvent; bet: SportTierBet; tier: TierId; /** Das que cobrem mais jogos, de 1,50 para cima. */ mais?: true };

/** Os campeonatos que mais interessam cá aparecem primeiro. */
const FIRST = ["liga-portuguesa-de-basquetebol", "portugal-basketball-cup", "euroleague", "nba", "nfl", "nhl", "atp", "wta", "eurocup-basketball", "spain-acb-league", "basketball-champions-league"];
const rank = (event: MultiSportEvent) => { const at = FIRST.indexOf(leagueKeyOf(event)); return at < 0 ? FIRST.length : at; };
const MIN_LEFT = 15 * 60_000;

/**
 * Quatro apostas por nível, de jogos diferentes e sem uma modalidade ocupar tudo quando há mais por onde escolher.
 * Nos dias com poucos jogos, o mesmo jogo pode aparecer em níveis diferentes.
 */
export function pickSports(events: MultiSportEvent[], options: { now?: number; taken?: ReadonlyArray<{ matchId: string; tier: TierId; mais?: true }>; room?: Partial<Record<TierId, number>> } = {}): Record<TierId, SportPick[]> {
  const now = options.now ?? Date.now(), used = new Set(options.taken?.map((t) => t.matchId));
  const out: Record<TierId, SportPick[]> = { cautelosas: [], normais: [], arriscadas: [] };
  // Um jogo que já tem a aposta de mais jogos fica com essa: outra podia contradizê-la.
  const full = new Set(options.taken?.filter((t) => t.mais).map((t) => t.matchId));
  const open = events.filter((e) => !full.has(e.id) && e.phase === "pre" && Date.parse(e.start) > now + MIN_LEFT).map((event) => ({ event, tiers: sportTiers(event) }));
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

export const WIDE_SPORTS = 12, WIDE_SPORT_ODD = 1.5;
const WIDE_PER_SPORT = 6, WIDE_PER_KIND = 3, WIDE_CASES = 300, WIDE_GAP = 0.02, WIDE_IDEALS = [0.62, 0.55, 0.59, 0.52];
/** Só tipos de aposta que, nesse campeonato, ficaram a menos de 2 pontos do prometido em 300 jogos ou mais. */
const provenWide = (event: MultiSportEvent, kind: string, tier: TierId) => { const seen = measuredTiers(leagueKeyOf(event))?.[`${kind} ${tier}`]; return Boolean(seen && seen.n >= WIDE_CASES && seen.previsto - seen.certo <= WIDE_GAP); };
/** Uma aposta de 1,50 para cima em cada jogo que ainda não tem nenhuma. */
export function pickWideSports(events: MultiSportEvent[], { now, taken, room = WIDE_SPORTS }: { now: number; taken: ReadonlyArray<{ matchId: string }>; room?: number }): SportPick[] {
  const used = new Set(taken.map((t) => t.matchId)), out: SportPick[] = [], sports = new Map<string, number>(), kinds = new Map<string, number>();
  const games = events.filter((e) => e.phase === "pre" && !used.has(e.id) && Date.parse(e.start) > now + MIN_LEFT)
    .sort((a, b) => rank(a) - rank(b) || Number(Boolean(b.odds?.homeOdds)) - Number(Boolean(a.odds?.homeOdds)) || Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  for (const event of games) {
    if (out.length >= room) break;
    if ((sports.get(event.sport) ?? 0) >= WIDE_PER_SPORT) continue;
    const tiers = sportTiers(event), ideal = WIDE_IDEALS[out.length % WIDE_IDEALS.length];
    const best = (["normais", "arriscadas"] as const).flatMap((tier) => (tiers?.[tier] ?? []).map((bet) => ({ bet, tier })))
      .filter(({ bet, tier }) => Math.round((bet.bookOdds ?? bet.fairOdds) * 100) >= WIDE_SPORT_ODD * 100 && bet.probability >= 0.45 && (kinds.get(bet.kind) ?? 0) < WIDE_PER_KIND && provenWide(event, bet.kind, tier)
        // Com o preço à vista, só entra se chegar ao mínimo.
        && (bet.bookOdds === null || bet.bookOdds >= bet.fairOdds - 1e-9))
      .sort((a, b) => Math.abs(a.bet.probability - ideal) - Math.abs(b.bet.probability - ideal))[0];
    if (!best) continue;
    out.push({ event, ...best, mais: true });
    sports.set(event.sport, (sports.get(event.sport) ?? 0) + 1); kinds.set(best.bet.kind, (kinds.get(best.bet.kind) ?? 0) + 1);
  }
  return out;
}

export const toSavedSportPick = ({ event, bet, tier, mais }: SportPick, day: string): SavedSportPick => ({
  day, tier, matchId: event.id, match: `${event.home} – ${event.away}`, kickoff: event.start, market: bet.market, title: bet.title, selection: bet.selection,
  probability: Number(bet.probability.toFixed(4)), odds: Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), ...(bet.bookOdds !== null ? { casa: true as const } : {}), ...(bet.base ? { base: Number(bet.base.toFixed(4)) } : {}),
  ...(mais ? { mais } : {}), sport: event.sport, liga: event.competition, ...(event.homeLogo || event.awayLogo ? { logos: [event.homeLogo ?? null, event.awayLogo ?? null] as [string | null, string | null] } : {}),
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
  const own = kept.filter((p) => p.day === today), room = Object.fromEntries(TIERS.map(({ id }) => [id, PER_TIER - own.filter((p) => p.tier === id && !p.mais).length])) as Record<TierId, number>;
  const fresh = pickSports(options.board, { now: options.now, taken: kept, room });
  const usual = TIERS.flatMap(({ id }) => fresh[id].map((pick) => toSavedSportPick(pick, today)));
  const wide = pickWideSports(options.board, { now: options.now, taken: [...kept, ...usual], room: (wideBraked(kept) ? WIDE_SPORTS / 2 : WIDE_SPORTS) - own.filter((p) => p.mais).length });
  return [...kept, ...usual, ...wide.map((pick) => toSavedSportPick(pick, today))];
}
