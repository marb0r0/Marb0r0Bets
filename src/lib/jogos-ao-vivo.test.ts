import assert from "node:assert/strict";
import test from "node:test";
import type { MatchView } from "./football.ts";
import { liveNow, sportsOf } from "./jogos-ao-vivo.ts";
import { rugbyDetail } from "./multi-sport.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { readSetLines } from "../../scripts/recolher-modalidades.ts";
import { measureSets, rugbyHalves } from "../../scripts/medir-vivo.ts";
import { livePlays, learnScoreRhythm, type ScoreSample } from "./distribuicoes.ts";
import { keepSame } from "./ao-vivo.ts";
import { lisbonDay, lisbonTime } from "./hora.ts";

const NOW = Date.parse("2026-12-27T18:00:00Z");
const event = (id: string, over: Partial<MultiSportEvent>) => ({ id, sport: "rugby", competition: "Top 14", home: "A", away: "B", start: "2026-12-27T17:00Z", phase: "in", detail: "41'", homeScore: "17", awayScore: "12", ...over }) as MultiSportEvent;

test("ao vivo: junta o futebol e todas as modalidades, sem jogos presos nem acabados", () => {
  const football = { id: "f", league: "Liga Portugal", home: "Braga", away: "Porto", kickoff: "2026-12-27T17:30Z", phase: "in", detail: "30'", homeScore: 1, awayScore: 0, vermelhos: [0, 1] } as unknown as MatchView;
  const { live, next } = liveNow([football], [event("r", {}), event("r", {}), event("velho", { start: "2026-12-27T08:00Z" }), event("fim", { phase: "post" }), event("t", { sport: "tennis", phase: "pre", start: "2026-12-27T20:00Z" })], NOW);
  assert.deepEqual(live.map((g) => [g.sport, g.home.score, g.away.reds]), [["rugby", "17", undefined], ["football", "1", 1]]);
  assert.deepEqual(next.map((g) => g.id), ["t"]);
  assert.deepEqual(sportsOf(live), [["football", 1], ["rugby", 1]]);
});

test("râguebi: o relógio parado em 1' não conta; vale a parte, a hora e o último lance", () => {
  const status = (period: number, shortDetail = "1'") => ({ period, type: { shortDetail } }), start = "2026-12-27T17:00Z", at = (minutes: number) => Date.parse(start) + minutes * 60_000;
  assert.equal(rugbyDetail(status(1), start, [{ clock: { value: 900 } }], at(10)), "15'");
  assert.equal(rugbyDetail(status(2), start, [{ clock: { value: 4021 } }], at(75)), "68'");
  assert.equal(rugbyDetail(status(2), start, [], at(200)), "80'");
  assert.equal(rugbyDetail(status(1), start, [], at(70)), "40'");
  assert.equal(rugbyDetail(status(1, "HT"), start, [], at(50)), "HT");
  assert.equal(rugbyDetail(status(2, "63'"), start, [{ clock: { value: 600 } }], at(90)), "63'");
});

test("sets: leem-se por ordem e medem-se só com o que se sabia antes", () => {
  const side = (homeAway: string, values: number[]) => ({ homeAway, linescores: values.map((value) => ({ value })) });
  const body = { events: [{ id: "1", status: { type: { completed: true } }, competitions: [{ competitors: [side("home", [25, 20, 25, 25]), side("away", [20, 25, 18, 22])] }] }, { id: "2", status: { type: { completed: false } }, competitions: [{ competitors: [side("home", [25, 1]), side("away", [20, 0])] }] }] };
  assert.deepEqual(readSetLines("womens-college-volleyball", body), [["1", [25, 20, 25, 25], [20, 25, 18, 22]]]);
  const periods = new Map([["x", ["x", [25, 25, 25], [20, 20, 20]] as [string, number[], number[]]]]);
  assert.deepEqual(measureSets("volleyball", "womens-college-volleyball", [["x", 1, "A", "B", 3, 0, "2026", 0]], periods, undefined), {});
});

test("futebol americano ao vivo: as hipóteses somam 1 e quem vai à frente por muito ganha quase sempre", () => {
  const samples: ScoreSample[] = Array.from({ length: 900 }, (_, i) => ({ left: 0.5, lead: (i % 5) * 7 - 14, pre: [23, 21], rest: [11 + (i % 7), 10 + (i % 6)] })), rhythm = learnScoreRhythm(samples, 8) ?? undefined;
  const cells = livePlays(23, 21, [31, 7], 0.25, rhythm), sum = cells.reduce((s, c) => s + c.p, 0), win = cells.reduce((s, c) => s + (c.h > c.a ? c.p : 0), 0);
  assert.ok(Math.abs(sum - 1) < 0.02, String(sum));
  assert.ok(win > 0.97, String(win));
  assert.ok(cells.every((c) => c.h >= 31 && c.a >= 7));
});

test("um quadro igual não obriga a app a desenhar tudo outra vez", () => {
  const list = [{ id: "a", phase: "in", homeScore: 1 }] as unknown as MatchView[];
  assert.equal(keepSame(structuredClone(list), list), list);
  assert.notEqual(keepSame([{ ...list[0], homeScore: 2 }], list), list);
  assert.equal(lisbonTime("2026-07-01T18:05:00Z"), "19:05");
  assert.equal(lisbonDay("2026-07-01T23:30:00Z"), "2026-07-02");
});

test("râguebi: só contam as partes que batem certo com o resultado", () => {
  const row = (id: string, hs: number, as: number) => [id, 1, "A", "B", hs, as, "2026", 0] as [string, number, string, string, number, number, string, number];
  const periods = new Map([["soma", ["soma", [14, 16], [9, 17]]], ["seguido", ["seguido", [13, 16], [7, 17]]], ["zeros", ["zeros", [0, 30], [0, 12]]], ["errado", ["errado", [3, 3], [3, 3]]]] as Array<[string, [string, number[], number[]]]>);
  assert.deepEqual([...rugbyHalves(periods, [row("soma", 30, 26), row("seguido", 16, 17), row("zeros", 30, 12), row("errado", 20, 20)]).values()], [["soma", [14, 16], [9, 17]], ["seguido", [13, 3], [7, 10]]]);
});
