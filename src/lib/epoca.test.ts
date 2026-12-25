import assert from "node:assert/strict";
import test from "node:test";
import { currentSeason, raceDates, SEASON_LEAGUES, simulateSeason, titleRace } from "./epoca.ts";
import { stretchTotal } from "./shot-strength.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

const N = 18, DAY = 86_400_000, START = Date.parse("2026-08-08T19:00:00Z"), name = (i: number) => `Equipa ${String(i).padStart(2, "0")}`;
/** Duas voltas completas; a equipa com o número mais baixo ganha sempre. */
const all: HistoricalMatchResult[] = [];
for (let round = 0; round < 2 * (N - 1); round++) for (let k = 0; k < N / 2; k++) {
  const r = round % (N - 1), x = k === 0 ? N - 1 : (r + k) % (N - 1), y = (r - k + (N - 1)) % (N - 1), swap = ((r + k) % 2 === 0) !== (round >= N - 1);
  const [h, a] = swap ? [y, x] : [x, y];
  all.push({ leagueId: "por.1", league: "Liga", kickoff: new Date(START + round * 7 * DAY).toISOString(), home: name(h), away: name(a), homeGoals: h < a ? 2 : 0, awayGoals: h < a ? 0 : 2 } as HistoricalMatchResult);
}

test("fim da época: as hipóteses somam os lugares, o líder vai à frente e o sorteio repete-se", () => {
  const at = START + 20 * 7 * DAY, table = simulateSeason(all, "por.1", at, { runs: 400, elo: () => null })!;
  assert.equal(table.length, N);
  for (const z of SEASON_LEAGUES["por.1"].zonas) assert.ok(Math.abs(table.reduce((s, r) => s + r.zonas[z.id], 0) - (Math.abs(z.ate - z.de) + 1)) < 0.02, z.id);
  assert.ok(table[0].equipa === name(0) && table[0].zonas.titulo > 0.5 && table[0].zonas.descida === 0);
  assert.deepEqual(simulateSeason(all, "por.1", at, { runs: 400, elo: () => null }), table);
});

test("fim da época: cala-se no início, no fim, com equipas a mais e em ligas sem duas voltas", () => {
  const run = (history: HistoricalMatchResult[], at: number, league = "por.1") => simulateSeason(history, league, at, { runs: 10, elo: () => null });
  assert.equal(run(all, START + 3 * 7 * DAY), null);
  assert.equal(run(all, START + 60 * 7 * DAY), null);
  assert.equal(run([...all, { ...all[0], home: "Intruso" }], START + 20 * 7 * DAY), null);
  assert.equal(run(all, START + 20 * 7 * DAY, "sco.1"), null);
  const old = { ...all[0], kickoff: new Date(START - 90 * DAY).toISOString() };
  assert.ok(!currentSeason([old, ...all], "por.1", START + 20 * 7 * DAY).includes(old), "a época passada não conta");
});

test("golos: um jogo desequilibrado sobe o total e a diferença não muda", () => {
  const [h, a] = stretchTotal(2.4, 0.6), [x, y] = stretchTotal(1.3, 1.3);
  assert.ok(Math.abs(h - a - 1.8) < 1e-9 && h + a > 3 && x + y < 2.6);
  assert.ok(stretchTotal(5, 0.15).every((v) => v > 0));
});

test("corrida ao título: cada ponto só conhece o passado e só aparecem as equipas que lutam por ele", () => {
  const now = START + 20 * 7 * DAY, dates = raceDates(all, "por.1", now);
  assert.ok(dates.length >= 18 && dates.every((d) => new Date(d).getUTCDay() === 1 && d < now));
  const points = Object.fromEntries(dates.slice(-3).map((d, i) => [new Date(d).toISOString().slice(0, 10), { [name(0)]: 0.5 + i / 10, [name(1)]: 0.3, [name(9)]: 0.01 }]));
  const today = simulateSeason(all, "por.1", now, { runs: 200, elo: () => null })!, race = titleRace(points, dates, today, now)!;
  assert.equal(race.datas.length, 4);
  assert.ok(race.equipas.length <= 4 && race.equipas[0].nome === name(0) && !race.equipas.some((t) => t.nome === name(9)));
  assert.ok(race.equipas.every((t) => t.valores.length === 4));
  assert.equal(titleRace({}, dates, today, now), null);
});
