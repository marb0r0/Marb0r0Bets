import assert from "node:assert/strict";
import test from "node:test";
import { canBoth } from "./coerencia.ts";
import { TIERS, tierOf } from "./bet-tiers.ts";
import { buildDayPicks, buildLongPicks, buildWidePicks, longPicks, pinPublicPicks, PICKS_SHOWN, pickReasons, tally, updateSavedPicks, WIDE_SHOWN, wideBraked, wideVerdict, type SavedPick } from "./day-picks.ts";
import type { MatchView } from "./football.ts";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const game = (id: number, extra: Partial<MatchView> = {}): MatchView => {
  const home = 0.35 + (id % 6) * 0.07, draw = 0.24, away = 1 - home - draw;
  return {
    id: `m${id}`, league: "Liga", leagueId: "por.1", home: `Casa ${id}`, away: `Fora ${id}`, kickoff: "2026-12-26T20:00:00Z", phase: "pre", detail: "",
    homeScore: null, awayScore: null, formHome: "WWDLW", formAway: "L", model: { home, draw, away, over25: 0.5, btts: 0.5 }, modelRaw: { home, draw, away }, markets: [],
    homeXg: 1.1 + (id % 6) * 0.2, awayXg: 1, odds: { home: 0.95 / home, draw: 0.95 / draw, away: 0.95 / away }, book: "Casa", modelSource: "historical-strength", historicalMatches: 40, ...extra,
  } as MatchView;
};
const day = Array.from({ length: 12 }, (_, i) => game(i));

test("cada nível tem apostas de jogos diferentes e sem repetir sempre o mesmo mercado", () => {
  const picks = buildDayPicks({ matches: day, now: NOW });
  for (const { id } of TIERS) {
    const list = picks[id];
    assert.ok(list.length >= PICKS_SHOWN, `${id}: ${list.length}`);
    assert.equal(new Set(list.map((p) => p.match.id)).size, list.length);
    for (const { bet } of list) assert.equal(tierOf(bet.bookOdds ?? bet.fairOdds), id);
    const counts = new Map<string, number>();
    for (const { bet } of list.slice(0, PICKS_SHOWN)) counts.set(bet.market, (counts.get(bet.market) ?? 0) + 1);
    assert.ok(Math.max(...counts.values()) <= 3, JSON.stringify([...counts]));
  }
});

test("jogos começados, terminados ou sem dados não entram", () => {
  const picks = buildDayPicks({ now: NOW, matches: [game(1, { phase: "in" }), game(2, { phase: "post" }), game(3, { kickoff: "2026-12-26T11:00:00Z" }), game(4, { odds: null, modelSource: "recent-form" })] as MatchView[] });
  assert.deepEqual(TIERS.map(({ id }) => picks[id].length), [0, 0, 0]);
});

test("as razões são factos do jogo", () => {
  const pick = buildDayPicks({ matches: day, now: NOW }).normais[0];
  const reasons = pickReasons(pick).join(" ");
  assert.match(reasons, /3 vitórias, 1 empate, 1 derrota nos últimos 5 jogos/);
  assert.doesNotMatch(reasons, /NaN|undefined/);
});

test("o registo congela no apito inicial e fecha com o resultado", () => {
  const shown = buildDayPicks({ matches: day, now: NOW }).normais.slice(0, 2);
  const [a, b] = shown;
  let saved = updateSavedPicks([], shown, day, NOW);
  assert.equal(saved.length, 2);
  // No próprio dia o que foi mostrado já não sai, mesmo que as contas de agora prefiram outra coisa.
  assert.deepEqual(updateSavedPicks(saved, [a], day, NOW).map((p) => p.matchId), saved.map((p) => p.matchId));
  // De véspera ainda se pode trocar.
  assert.deepEqual(updateSavedPicks(saved, [a], day, NOW - 86_400_000).map((p) => p.matchId), [a.match.id]);
  saved = updateSavedPicks([], shown, day, NOW);
  const after = NOW + 10 * 3_600_000;
  const over = day.map((m) => ({ ...m, phase: "post", homeScore: 3, awayScore: 0, detail: m.id === b.match.id ? "AET" : "FT" }) as MatchView);
  saved = updateSavedPicks(saved, [], over, after);
  assert.equal(typeof saved.find((p) => p.matchId === a.match.id)?.won, "boolean");
  assert.equal(saved.find((p) => p.matchId === b.match.id)?.won, undefined, "com prolongamento não se decide");
  assert.equal(tally(saved).done, 1);
  assert.equal(updateSavedPicks(saved, [], [], after + 40 * 86_400_000).length, 0);
});

test("as odds de 2 a 4 são de jogos e tipos diferentes, ficam à parte das arriscadas e não mudam depois de gravadas", () => {
  const long = buildLongPicks({ matches: day, now: NOW });
  assert.ok(long.length >= 3 && long.length <= 8, String(long.length));
  assert.equal(new Set(long.map((p) => p.match.id)).size, long.length);
  assert.ok(long.every(({ bet, grande }) => grande && bet.probability >= 0.25 && bet.probability <= 0.5 && bet.fairOdds >= 2 && bet.fairOdds <= 4));
  assert.equal(buildLongPicks({ matches: day.map((m) => ({ ...m, odds: null })), now: NOW }).length, 0, "só com odds publicadas");
  const usual = buildDayPicks({ matches: day, now: NOW }).arriscadas.slice(0, PICKS_SHOWN), saved = updateSavedPicks([], [...usual, ...long], day, NOW), again = updateSavedPicks(saved, [...usual, ...long], day, NOW);
  assert.deepEqual(again, saved);
  assert.equal(saved.filter((p) => !p.grande).length, PICKS_SHOWN);
  const shown = longPicks(saved, day, NOW);
  assert.deepEqual(shown.map((p) => p.bet.market).sort(), saved.filter((p) => p.grande).map((p) => p.market).sort());
  assert.ok(pinPublicPicks({ cautelosas: [], normais: [], arriscadas: [] }, saved, day, () => null, NOW).arriscadas.every((p) => !p.grande));
});

test("mais jogos: cada jogo sem aposta de 1,50 ganha uma, mesmo quando as categorias já estão cheias", () => {
  const big = Array.from({ length: 45 }, (_, i) => game(i)), usualOf = (list: MatchView[]) => [...TIERS.flatMap(({ id }) => buildDayPicks({ matches: list, now: NOW })[id].slice(0, PICKS_SHOWN)), ...buildLongPicks({ matches: list, now: NOW })];
  const turn = (saved: SavedPick[], list: MatchView[]) => { const first = updateSavedPicks(saved, usualOf(list), list, NOW); return updateSavedPicks(first, buildWidePicks({ matches: list, now: NOW, past: saved, gravadas: first }), list, NOW); };
  const strong = (saved: SavedPick[]) => new Set(saved.filter((p) => p.odds >= 1.5).map((p) => p.matchId));
  const early = turn([], big.slice(0, 14));
  assert.equal(strong(early).size, 14, "todos os jogos ficam com uma");
  const later = turn(early, big.slice(0, 22));
  assert.equal(strong(later).size, 22, "e os que aparecem a meio do dia também");
  assert.deepEqual(later.slice(0, early.length), early, "o que está gravado não muda");
  let all = later;
  for (let i = 0; i < 6; i++) all = turn(all, big);
  const wide = all.filter((p) => p.mais);
  assert.ok(wide.length <= WIDE_SHOWN && new Set(wide.map((p) => p.matchId)).size === wide.length);
  assert.ok(wide.every((p) => p.odds >= 1.5 && p.probability >= 0.46 && p.tier === tierOf(p.odds) && all.filter((o) => o.matchId === p.matchId).every((o) => canBoth(o.market, p.market))));
  const kinds = new Map<string, number>();
  for (const p of wide) kinds.set(p.market, (kinds.get(p.market) ?? 0) + 1);
  assert.ok(Math.max(...kinds.values()) <= 4, "o limite por género vale para o dia todo");
  assert.ok(Object.values(pinPublicPicks({ cautelosas: [], normais: [], arriscadas: [] }, all, big, () => null, NOW)).flat().every((p) => !p.mais), "ficam à parte das três categorias");
});
test("mais jogos: sem odds só entram equipas com jogos que cheguem, e o travão corta para metade", () => {
  const blind = (games: number) => Array.from({ length: 20 }, (_, i) => game(i, { odds: null, season: { xg: [1.7, 1], base: [90, games, games] } })), now = NOW;
  assert.equal(buildWidePicks({ matches: blind(6), now }).length, 0);
  const some = buildWidePicks({ matches: blind(12), now }).length;
  assert.ok(some > 0 && some <= 8, String(some));
  let saved: SavedPick[] = [];
  for (let i = 0; i < 4; i++) saved = updateSavedPicks(saved, buildWidePicks({ matches: blind(12), now, gravadas: saved }), blind(12), now);
  assert.ok(saved.length <= 8 && saved.every((p) => p.semOdds), "o limite vale para o dia todo, e não para cada recolha");
  const past = (won: number) => Array.from({ length: 80 }, (_, i): SavedPick => ({ day: "2026-12-01", tier: "arriscadas", matchId: `p${i}`, match: "A – B", kickoff: "2026-12-01T20:00:00Z", market: "Over 2,5", title: "", probability: 0.58, odds: 1.72, mais: true, won: i < won }));
  assert.deepEqual([wideBraked(past(46)), wideBraked(past(30)), wideBraked(past(10).slice(0, 50))], [false, true, false]);
});

test("mais jogos: juntá-las não apaga as habituais de amanhã, que se refazem na recolha seguinte", () => {
  const next = Array.from({ length: 30 }, (_, i) => game(i, { kickoff: "2026-12-27T20:00:00Z" })), usual = TIERS.flatMap(({ id }) => buildDayPicks({ matches: next, now: NOW })[id].slice(0, PICKS_SHOWN));
  let saved: SavedPick[] = [];
  for (let i = 0; i < 3; i++) {
    const first = updateSavedPicks(saved, usual, next, NOW), both = updateSavedPicks(first, buildWidePicks({ matches: next, now: NOW, past: saved, gravadas: first }), next, NOW, 30, true);
    assert.equal(first.length, usual.length);
    assert.deepEqual(both.slice(0, first.length), first);
    assert.ok(both.some((p) => p.mais) && new Set(both.filter((p) => p.odds >= 1.5).map((p) => p.matchId)).size >= 28);
    saved = both;
  }
});

test("mais jogos: só se conclui ao fim de 100 decididas", () => {
  const past = (n: number, won: number) => Array.from({ length: n }, (_, i): SavedPick => ({ day: "2026-12-01", tier: "arriscadas", matchId: `p${i}`, match: "A – B", kickoff: "2026-12-01T20:00:00Z", market: "Over 2,5", title: "", probability: 0.58, odds: 1.72, mais: true, won: i < won }));
  assert.deepEqual([wideVerdict([]), wideVerdict(past(40, 5))?.estado, wideVerdict(past(120, 66))?.estado, wideVerdict(past(120, 50))?.estado], [null, "cedo", "cumpre", "falha"]);
});
