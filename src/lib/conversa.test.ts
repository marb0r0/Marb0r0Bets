import assert from "node:assert/strict";
import test from "node:test";
import { experienceOf } from "./experiencia.ts";
import { advance, closeTip, counted, EMPTY_FEED, isTip, linesOf, liveGroupOf, mergeTips, type Feed, type LiveTip } from "./conversa.ts";
import type { MatchView } from "./football.ts";
import { updateCounts } from "./contagem.ts";
import { sealBlock, checkSeals, type SealBlock, type SealData } from "./selo.ts";
import { createHash } from "node:crypto";

const T0 = Date.parse("2026-12-27T20:30:00Z"), MIN = 60_000;
const game = (part: Partial<MatchView> = {}): MatchView => ({
  id: "1", leagueId: "por.1", league: "Liga Portugal", home: "Benfica", away: "Braga", kickoff: "2026-12-27T20:00:00Z", phase: "in", detail: "30'", homeScore: 0, awayScore: 0,
  homeXg: 1.8, awayXg: 1, homeTeam: null, awayTeam: null, odds: null, marketTotal: null, priorSource: "odds", modelSource: "historical-strength", historicalMatches: 30, formHome: "", formAway: "", markets: [], ...part,
}) as unknown as MatchView;
const run = (feed: Feed, m: MatchView, minutes: number, extra = {}) => advance(feed, { matches: [m], now: T0 + minutes * MIN, ...extra });

test("só propõe um jogo que já vinha a seguir, e uma vez por ideia", () => {
  const first = run(EMPTY_FEED, game(), 0);
  assert.equal(first.apostas.length, 0);
  assert.equal(first.seguidos, 1);
  const second = run(first, game({ detail: "31'" }), 1);
  assert.equal(second.apostas.length, 1);
  const [tip] = second.apostas;
  assert.ok(isTip(tip) && tip.probability >= 0.68 && tip.probability <= 0.88 && tip.odds * tip.probability >= 1);
  assert.deepEqual([tip.minuto, tip.ao], ["31'", [0, 0]]);
  assert.equal(run(second, game({ detail: "32'" }), 2).apostas.length, 1);
  assert.equal(run(first, game({ detail: "31'" }), 1, { paused: true }).apostas.length, 0);
});
test("logo a seguir a um golo não propõe nada, e no fim do jogo também não", () => {
  const first = run(EMPTY_FEED, game(), 0);
  const goal = run(first, game({ homeScore: 1, detail: "31'" }), 1);
  assert.equal(goal.apostas.length, 0);
  assert.equal(run(goal, game({ homeScore: 1, detail: "32'" }), 2).apostas.length, 0);
  assert.equal(run(run(EMPTY_FEED, game({ detail: "80'" }), 0), game({ detail: "81'" }), 1).apostas.length, 0);
});
const tipOf = (market: string): LiveTip => ({ day: "2026-12-27", tier: "normais", matchId: "1", match: "Benfica – Braga", kickoff: "2026-12-27T20:00:00Z", market, title: market, probability: 0.75, odds: 1.34, vivo: true, em: new Date(T0).toISOString(), minuto: "30'", ao: [0, 0], liga: "Liga Portugal", casa_: { nome: "Benfica", logo: null }, fora_: { nome: "Braga", logo: null }, porque: "" });
test("um golo anulado não dá a aposta como ganha", () => {
  const start: Feed = { ...EMPTY_FEED, apostas: [tipOf("Over 0,5")], jogos: { 1: { h: 0, a: 0, f: "in", d: "30'", v: [0, 0], g: 0 } } };
  const goal = run(start, game({ homeScore: 1 }), 1);
  assert.equal(goal.apostas[0].won, undefined);
  assert.equal(goal.eventos[0].tipo, "golo");
  assert.equal(run(goal, game({ homeScore: 0 }), 3).apostas[0].won, undefined);
  const kept = run(goal, game({ homeScore: 1, detail: "33'" }), 3);
  assert.deepEqual([kept.apostas[0].won, kept.apostas[0].score, kept.apostas[0].fimMinuto], [true, "1–0", "33'"]);
  assert.equal(linesOf(kept.apostas, kept.eventos).filter((l) => l.tipo === "fecho").length, 1);
});
test("fecha com o resultado final e o prolongamento não conta", () => {
  const end = closeTip(tipOf("Over 1,5"), game({ phase: "post", detail: "FT", homeScore: 1, awayScore: 0 }), T0);
  assert.equal(end.won, false);
  const extra = closeTip(tipOf("Over 1,5"), game({ phase: "post", detail: "AET", homeScore: 2, awayScore: 1 }), T0);
  assert.deepEqual([extra.won, extra.nula, counted([end, extra]).length], [undefined, true, 1]);
});
test("o que foi enviado não muda, só ganha o resultado, e conta na contagem", () => {
  const own = tipOf("Over 0,5"), other = { ...own, probability: 0.99, odds: 1.01, won: true, score: "1–0", fim: own.em };
  const [merged] = mergeTips([own], [other]);
  assert.deepEqual([merged.probability, merged.odds, merged.won], [0.75, 1.34, true]);
  assert.equal(mergeTips([merged], [{ ...other, won: false }])[0].won, true);
  assert.deepEqual({ ...updateCounts(null, [], [], T0, 60, [merged]).dias["2026-12-27"], g: undefined, gd: undefined }, { v: [1, 1, 0, 0.75], g: undefined, gd: undefined, d: { football: [1, 1, 0, 0.75] }, vd: { football: [1, 1, 0, 0.75] } });
});
test("uma aposta ao vivo fica selada quando chega e não pode mudar depois", () => {
  const hash = (text: string) => createHash("sha256").update(text).digest("hex"), late = T0 + 5 * 60 * MIN;
  const data = (vivo: LiveTip[]): SealData => ({ livros: {}, escolhas: [], vivo }), blocks: SealBlock[] = [sealBlock(hash, [], { livros: {}, escolhas: [{ ...tipOf("1"), matchId: "0" }] }, T0)!];
  const base = (vivo: LiveTip[]): SealData => ({ ...data(vivo), escolhas: [{ ...tipOf("1"), matchId: "0" }] }), own = tipOf("Over 0,5");
  blocks.push(sealBlock(hash, blocks, base([own]), late)!);
  assert.deepEqual(checkSeals(hash, blocks, base([own])).alterados, []);
  const done = { ...own, won: true, score: "1–0", fim: own.em, fimMinuto: "40'" };
  blocks.push(sealBlock(hash, blocks, base([done]), late + MIN)!);
  assert.deepEqual(checkSeals(hash, blocks, base([done])).alterados, []);
  assert.ok(checkSeals(hash, blocks, base([{ ...done, odds: 9 }])).alterados.length > 0);
  assert.equal(sealBlock(hash, blocks, base([{ ...done, odds: 9 }]), late + 2 * MIN), null);
});
test("em prova envia menos: só o que tem folga, com odd à vista e em campeonatos conhecidos", () => {
  const bad = experienceOf([...Array(12)].map((_, i) => ({ ...tipOf("Over 0,5"), matchId: `x${i}`, won: i < 5, probability: 0.76 })), liveGroupOf), fine = experienceOf([] as LiveTip[], liveGroupOf);
  assert.ok(bad.trial && bad.cut("golos") > 0.08);
  const first = run(EMPTY_FEED, game(), 0), next = (extra: object, part: Partial<MatchView> = {}) => run(first, game({ detail: "31'", ...part }), 1, extra).apostas;
  assert.ok(next({ experience: fine }).every((t) => t.probability >= 0.72));
  assert.ok(next({ experience: bad }).every((t) => t.probability >= 0.72 && !/^Over/.test(t.market)));
  assert.equal(next({ experience: fine, price: () => null }).length, 0, "as casas responderam e não têm este jogo");
  assert.equal(next({ experience: fine }, { leagueId: "gha.1" }).length, 0, "liga pequena sem odd à vista");
});
test("ao intervalo não saem mais de duas por hora", () => {
  const sent = [1, 2].map((n) => ({ ...tipOf("1X"), matchId: `h${n}`, minuto: "HT", em: new Date(T0 - 10 * MIN).toISOString() }));
  const first = run({ ...EMPTY_FEED, apostas: sent }, game({ detail: "HT" }), 0);
  assert.equal(run(first, game({ detail: "HT" }), 1).apostas.length, 2);
});
