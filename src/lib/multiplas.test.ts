import assert from "node:assert/strict";
import test from "node:test";
import { collectMultis } from "../../scripts/multiplas.ts";
import type { MatchView } from "./football.ts";
import { followMultis } from "./multiplas-vivo.ts";
import { lisbonDay } from "./hora.ts";
import { braked, buildMultis, closeMulti, countMultis, FLOOR, mergeMultis, multiChance, multiName, multiOdds, oneToGo, settleMultis, type Multi, type MultiPick, buildBig, buildHigh, isBig } from "./multiplas.ts";

const now = Date.parse("2026-12-28T09:00:00Z");
const pick = (n: number, probability: number, more: Partial<MultiPick> = {}): MultiPick => ({ day: "2026-12-28", tier: "cautelosas", matchId: `4${n}`, match: `Casa${n} – Fora${n}`, kickoff: new Date(now + n * 3_600_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability, odds: 1.2, firme: true, ...more });
const nine = [0.84, 0.86, 0.82, 0.88, 0.85, 0.81, 0.9, 0.93, 0.83].map((p, i) => pick(i + 1, p));

test("nenhuma múltipla sai com menos de 65% de hipótese e um jogo só entra numa", () => {
  const list = buildMultis(nine, [], now);
  assert.equal(list.length, 3);
  assert.deepEqual(list.map(multiName), ["Múltipla 1", "Múltipla 2", "Múltipla 3"]);
  const games = list.flatMap((m) => m.pernas.map((l) => l.matchId));
  assert.equal(new Set(games).size, games.length);
  for (const m of list) {
    assert.ok(m.pernas.length >= 2 && multiChance(m) >= FLOOR && multiChance(m) <= 0.8, String(multiChance(m)));
    // A odd mínima paga exatamente o risco: nunca se arredonda para baixo.
    assert.ok(multiOdds(m) * multiChance(m) >= 1 - 1e-9);
  }
  assert.deepEqual(buildMultis(nine, list, now + 3_600_000), [], "as seguintes só horas depois");
  const later = buildMultis([...nine, pick(12, 0.85), pick(13, 0.86)], list, now + 3 * 3_600_000);
  assert.equal(later[0]?.id, "2026-12-28|4");
  assert.ok(later.every((m) => m.pernas.every((l) => !games.includes(l.matchId))));
});
test("junta mais jogos quando são quase certos e prefere o que os agentes também escolheram", () => {
  const [many] = buildMultis([1, 2, 3, 4, 5, 6].map((n) => pick(n, 0.93)), [], now);
  assert.equal(many.pernas.length, 5);
  const [first] = buildMultis([pick(1, 0.85), pick(2, 0.84), pick(3, 0.83, { agentes: true }), pick(4, 0.84, { agentes: true })], [], now);
  assert.ok(first.pernas.every((l) => l.agentes));
  const weak = buildMultis([1, 2, 3].map((n) => pick(n, 0.85, { firme: false })), [], now);
  assert.deepEqual(weak, [], "dois jogos sem odds publicadas não se juntam");
});
test("se as múltiplas falharem mais do que o azar explica, a regra aperta", () => {
  const past = (won: boolean, n: number): Multi => ({ id: `2026-12-2${n % 7}|${n}`, day: "2026-12-20", em: "2026-12-20T09:00:00Z", pernas: [pick(n, 0.83), pick(n + 50, 0.83)], won });
  const bad = Array.from({ length: 10 }, (_, i) => past(i < 3, i)), good = Array.from({ length: 10 }, (_, i) => past(i < 8, i));
  assert.equal(braked(bad), true);
  assert.equal(braked(good), false);
  const tight = buildMultis(nine, bad, now);
  assert.equal(tight.length, 1);
  assert.ok(multiChance(tight[0]) >= 0.72);
});
test("não faz múltiplas antes das 8, com o mesmo jogo, com tipos em pausa ou com jogos quase a começar", () => {
  assert.deepEqual(buildMultis(nine, [], Date.parse("2026-12-28T06:00:00Z")), []);
  assert.deepEqual(buildMultis([pick(1, 0.85), pick(1, 0.84, { market: "1X", title: "Casa1 ou empate" })], [], now), []);
  assert.deepEqual(buildMultis([pick(1, 0.85), pick(2, 0.84)], [], now, () => false), []);
  assert.deepEqual(buildMultis([pick(1, 0.85, { kickoff: new Date(now + 60_000).toISOString() }), pick(2, 0.84)], [], now), []);
  assert.deepEqual(buildMultis([pick(1, 0.7), pick(2, 0.97)], [], now), []);
});
const multi = (): Multi => ({ id: "2026-12-28|1", day: "2026-12-28", em: new Date(now).toISOString(), pernas: [pick(1, 0.88), pick(2, 0.87), pick(3, 0.86)].map(({ matchId, match, kickoff, market, title, probability }) => ({ matchId, match, kickoff, market, title, probability })) });
test("avisa só quando falta um jogo e os outros estão certos", () => {
  const m = multi(), set = (...won: Array<boolean | undefined>): Multi => ({ ...m, pernas: m.pernas.map((l, i) => (won[i] === undefined ? l : { ...l, won: won[i] })) });
  assert.deepEqual([set(), set(true), set(true, true), set(true, false), set(true, true, true)].map((x) => oneToGo([x]).length), [0, 0, 1, 0, 0]);
});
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
  const files = new Map<string, unknown>(), tools = { read: <T,>(name: string, fallback: T) => (files.get(name) as T) ?? fallback, write: (name: string, value: unknown) => void files.set(name, value), log: () => undefined, paused: new Set<string>(), pool: nine, ended: [] as MatchView[], voided: new Set<string>() };
  const saved = () => (files.get("multiplas.json") as { lista: Multi[] }).lista;
  collectMultis({ ...tools, now });
  assert.deepEqual(saved().map((m) => isBig(m)), [false, false, false, true]);
  const first = saved()[0], ended = nine.map((p) => ({ id: p.matchId, phase: "post", homeScore: 2, awayScore: 1, detail: "FT" }) as unknown as MatchView);
  collectMultis({ ...tools, pool: [], ended, now: now + 86_400_000 });
  assert.deepEqual([countMultis(saved())!.n, countMultis(saved())!.certas, countMultis(saved())!.grandes?.n], [3, 3, 1]);
  const known = { football: () => ({}), voided: new Set([first.pernas[0].matchId]), sports: null };
  assert.equal(settleMultis([first], known, now)[0].pernas[0].nula, true, "adiado sai da conta");
  assert.equal(settleMultis([first], { ...known, voided: new Set() }, now + 5 * 86_400_000)[0].nula, true, "sem resultado aos 90 não conta");
  const sport: Multi = { ...first, pernas: first.pernas.map((l) => ({ ...l, sport: "basketball" as const })) };
  assert.ok(settleMultis([sport], known, now + 5 * 86_400_000)[0].pernas.every((l) => !l.nula && !l.incerta), "sem o registo das modalidades não mexe");
});

test("as grandes têm de 7 a 10 jogos seguros, uma de cada vez e sem repetir jogos entre elas", () => {
  const day = lisbonDay(new Date(now).toISOString()), many = Array.from({ length: 24 }, (_, i): MultiPick => ({ day, tier: "cautelosas", matchId: `b${i}`, match: `C${i} – F${i}`, kickoff: new Date(now + 5 * 3_600_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.9 - i * 0.002, odds: 1.1, firme: true }));
  const [one] = buildBig(many, [], now), second = buildBig(many, [one], now + 3 * 3_600_000);
  assert.equal(one.pernas.length, 8);
  assert.equal(multiName(one), "Múltipla grande 1");
  assert.equal(second[0].pernas.length, 10);
  assert.ok(!second[0].pernas.some((l) => one.pernas.some((o) => o.matchId === l.matchId)));
  assert.equal(buildBig(many, [one], now).length, 0, "logo a seguir não se faz outra");
  assert.equal(buildBig(many, [one, ...second], now + 6 * 3_600_000).length, 0, "duas por dia");
  assert.equal(buildBig(many.slice(0, 6), [], now).length, 0, "sem sete jogos não há grande");
  assert.equal(buildBig(many.map((p) => ({ ...p, firme: false })), [], now).length, 0, "sem odds publicadas só entram dois");
});

test("as altas juntam 4 a 6 jogos até à odd pedida, contam-se à parte e não mexem no travão das outras", () => {
  const T = Date.parse("2026-12-30T10:00:00Z"), day = "2026-12-30";
  const own = (i: number, probability: number, more: Partial<MultiPick> = {}): MultiPick => ({ day, tier: "normais", matchId: `h${i}`, match: "A – B", kickoff: `${day}T19:00:00Z`, market: `m${i % 5}`, title: `t${i}`, probability, odds: 1.5, firme: true, ...more });
  const picks = Array.from({ length: 24 }, (_, i) => own(i, 0.56 + (i % 12) * 0.02)), first = buildHigh(picks, [], T);
  assert.deepEqual(first.map(multiName), ["Múltipla alta 1", "Múltipla alta 2"]);
  assert.ok(first.every((m) => m.pernas.length >= 4 && m.pernas.length <= 6 && m.pernas.every((l) => l.probability >= 0.55 && l.probability <= 0.8)));
  assert.ok(Math.abs(Math.log(multiOdds(first[0]) / 5)) < 0.24 && Math.abs(Math.log(multiOdds(first[1]) / 8)) < 0.24, first.map(multiOdds).join());
  assert.equal(new Set(first.flatMap((m) => m.pernas.map((l) => l.matchId))).size, first.flatMap((m) => m.pernas).length, "um jogo só entra numa");
  assert.equal(buildHigh(picks, first, T + 60_000).length, 0);
  assert.equal(buildHigh(picks, first, T + 3 * 3_600_000).length, 1, "no máximo três por dia");
  assert.equal(buildHigh(picks.map((p) => ({ ...p, market: "12" })), [], T).length, 0, "tipos que prometem a mais ficam de fora");
  const lost = Array.from({ length: 12 }, (_, i): Multi => ({ ...first[0], id: `${day}|A${i + 1}`, won: false }));
  assert.equal(braked(lost), false);
  assert.deepEqual([countMultis(lost)!.n, countMultis(lost)!.altas?.n], [0, 12]);
});
