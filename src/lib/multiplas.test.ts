import assert from "node:assert/strict";
import test from "node:test";
import { collectMultis } from "../../scripts/multiplas.ts";
import type { SavedPick } from "./day-picks.ts";
import type { MatchView } from "./football.ts";
import { followMultis } from "./multiplas-vivo.ts";
import { buildMultis, closeMulti, countMultis, mergeMultis, multiChance, multiOdds, settleMultis, type Multi } from "./multiplas.ts";

const now = Date.parse("2026-12-28T09:00:00Z");
const pick = (n: number, probability: number, more: Partial<SavedPick> = {}): SavedPick => ({ day: "2026-12-28", tier: "normais", matchId: `4${n}`, match: `Casa${n} – Fora${n}`, kickoff: new Date(now + n * 3_600_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability, odds: 1.3, ...more });
const nine = [0.84, 0.86, 0.82, 0.72, 0.74, 0.71, 0.75, 0.73, 0.7].map((p, i) => pick(i + 1, p));

test("faz a dupla, a tripla e a quádrupla com jogos diferentes e sem repetir apostas", () => {
  const list = buildMultis(nine, [], now);
  assert.deepEqual(list.map((m) => [m.tipo, m.pernas.length]), [["dupla", 2], ["tripla", 3], ["quadrupla", 4]]);
  assert.equal(new Set(list.flatMap((m) => m.pernas.map((l) => l.matchId))).size, 9);
  assert.ok(multiChance(list[0]) > 0.5 && multiChance(list[2]) < 0.38);
  // A odd mínima paga exatamente o risco: nunca se arredonda para baixo.
  for (const m of list) assert.ok(multiOdds(m) * multiChance(m) >= 1 - 1e-9);
  assert.deepEqual(buildMultis(nine, list, now), [], "uma múltipla feita não muda nem se repete");
});
test("não faz múltiplas antes das 8, com o mesmo jogo, com tipos em pausa ou com jogos quase a começar", () => {
  assert.deepEqual(buildMultis(nine, [], Date.parse("2026-12-28T06:00:00Z")), []);
  assert.deepEqual(buildMultis([pick(1, 0.8), pick(1, 0.75, { market: "1X", title: "Casa1 ou empate" })], [], now), []);
  assert.deepEqual(buildMultis([pick(1, 0.8), pick(2, 0.75)], [], now, () => false), []);
  assert.deepEqual(buildMultis([pick(1, 0.8, { kickoff: new Date(now + 60_000).toISOString() }), pick(2, 0.75)], [], now), []);
  assert.deepEqual(buildMultis([pick(1, 0.55), pick(2, 0.95)], [], now), []);
});
const multi = (): Multi => buildMultis(nine, [], now)[1];
test("uma errada perde a múltipla logo e um jogo adiado só sai da conta", () => {
  const m = multi(), set = (at: number, more: object): Multi => ({ ...m, pernas: m.pernas.map((l, i) => (i === at ? { ...l, ...more } : l)) });
  assert.equal(closeMulti(set(0, { won: true }), now).won, undefined);
  assert.equal(closeMulti(set(0, { won: false }), now).won, false);
  const less = set(1, { nula: true }), rest = closeMulti({ ...less, pernas: less.pernas.map((l) => (l.nula ? l : { ...l, won: true })) }, now);
  assert.equal(rest.won, true);
  assert.ok(multiOdds(rest) < multiOdds(m));
  assert.equal(closeMulti({ ...m, pernas: m.pernas.map((l) => ({ ...l, nula: true as const })) }, now).nula, true);
});
test("segue os jogos ao minuto e fecha com o resultado final", () => {
  const m = multi(), game = (at: number, phase: "in" | "post", h: number, a: number, detail: string) => [m.pernas[at].matchId, { id: m.pernas[at].matchId, phase, homeScore: h, awayScore: a, detail, homeTeam: { logo: "x.png" } } as unknown as MatchView] as const;
  const [live] = followMultis([m], { matches: new Map([game(0, "in", 1, 0, "40'"), game(1, "post", 2, 1, "FT")]), now });
  assert.deepEqual([live.pernas[0].ao, live.pernas[0].minuto, live.pernas[1].won, live.pernas[1].score, live.won], [[1, 0], "40'", true, "2–1", undefined]);
  const [off] = followMultis([live], { matches: new Map([game(0, "post", 0, 0, "Postponed")]), now });
  assert.deepEqual([off.pernas[0].nula, off.pernas[0].ao], [true, undefined]);
  const [lost] = followMultis([off], { matches: new Map([game(2, "post", 1, 0, "FT")]), now });
  assert.equal(lost.won, false);
  // A cópia guardada pela recolha não apaga o que se viu ao vivo.
  assert.equal(mergeMultis([m], [live], now)[0].pernas[1].won, true);
  assert.equal(mergeMultis([m], [lost], now)[0].won, false);
});
test("um prolongamento nunca dá uma múltipla certa e um resultado vale mais do que um não conta", () => {
  const m = multi(), all = (last: string) => new Map(m.pernas.map((l, i) => [l.matchId, { id: l.matchId, phase: "post", homeScore: 2, awayScore: 1, detail: i ? "FT" : last } as unknown as MatchView]));
  const [extra] = followMultis([m], { matches: all("AET"), now });
  assert.deepEqual([extra.won, extra.nula, extra.pernas[0].incerta], [undefined, true, true]);
  const saved: Multi = { ...m, pernas: m.pernas.map((l, i) => ({ ...l, won: i > 0, score: "0–0" })) };
  const joined = mergeMultis([saved], [extra], now)[0];
  assert.deepEqual([joined.won, joined.nula, joined.pernas[0].incerta], [false, undefined, undefined]);
});
test("a recolha faz, fecha e conta as múltiplas", () => {
  const files = new Map<string, unknown>([["escolhas.json", { escolhas: nine }]]), tools = { read: <T,>(name: string, fallback: T) => (files.get(name) as T) ?? fallback, write: (name: string, value: unknown) => void files.set(name, value), log: () => undefined, paused: new Set<string>() };
  collectMultis({ ...tools, now });
  const first = files.get("multiplas.json") as { lista: Multi[] };
  assert.equal(first.lista.length, 3);
  files.set("escolhas.json", { escolhas: nine.map((p) => ({ ...p, won: true, score: "2–1" })) });
  collectMultis({ ...tools, now: now + 86_400_000 });
  const done = (files.get("multiplas.json") as { lista: Multi[] }).lista;
  assert.deepEqual([countMultis(done)!.n, countMultis(done)!.certas], [3, 3]);
  files.delete("escolhas.json");
  collectMultis({ ...tools, now: now + 86_400_000 });
  assert.equal((files.get("multiplas.json") as { lista: Multi[] }).lista, done, "sem o registo não mexe em nada");
  assert.equal(settleMultis(first.lista, [], now)[0].nula, true);
});
