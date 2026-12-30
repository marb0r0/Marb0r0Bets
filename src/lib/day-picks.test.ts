import assert from "node:assert/strict";
import test from "node:test";
import { TIERS, tierOf } from "./bet-tiers.ts";
import { buildDayPicks, buildLongPicks, longPicks, pinPublicPicks, PICKS_SHOWN, pickReasons, tally, updateSavedPicks } from "./day-picks.ts";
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
