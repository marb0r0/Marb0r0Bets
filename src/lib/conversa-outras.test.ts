import assert from "node:assert/strict";
import test from "node:test";
import { advanceSports, sportChoices } from "./conversa-outras.ts";
import { bookChance, closeSportTip, EMPTY_FEED, isTip, summaryLines, summaryNote, type Feed, type LiveTip } from "./conversa.ts";
import { learnRhythm, livePoints } from "./distribuicoes.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { allowed, bucketOf, type LiveMeasure } from "./vivo-medida.ts";

const cell = (previsto: number, certo: number, n = 900) => ({ n, previsto, certo });
test("um tipo que promete mais do que cumpre não se envia, e nos outros desportos é preciso prova", () => {
  const file: LiveMeasure = { em: "", jogos: {}, desportos: { football: { "tudo|2|golos": cell(0.77, 0.77), "tudo|2|dupla": cell(0.77, 0.7), "tudo|3|golos": cell(0.77, 0.6, 40) }, nba: { "tudo|1|total": cell(0.77, 0.76) } } };
  assert.equal(allowed(file, "football", 45, "golos"), true);
  assert.equal(allowed(file, "football", 45, "dupla"), false);
  assert.equal(allowed(file, "football", 55, "golos"), true);
  assert.equal(allowed(file, "nba", 50, "total"), true);
  assert.equal(allowed(file, "nba", 80, "total"), false);
  assert.equal(allowed(null, "nhl", 50, "total"), false);
  assert.equal(allowed(null, "football", 50, "golos"), true);
  assert.equal(bucketOf("football", 45), "2");
});
const cells = livePoints({ margin: 4, total: 226 }, { total: 18, margem: 13 }, [62, 55], 0.5);
test("as escolhas do basquetebol ficam entre 68% e 88% e fecham-se com o resultado", () => {
  const list = sportChoices({ sport: "basketball", home: "Lakers", away: "Suns", cells, mean: 226 });
  assert.ok(list.length > 0 && list.every((c) => c.probability >= 0.68 && c.probability <= 0.88));
});
test("uma aposta de basquetebol passa na conversa, fecha no fim e entra no resumo do dia", () => {
  const [choice] = sportChoices({ sport: "basketball", home: "Lakers", away: "Suns", cells, mean: 226 });
  const tip = { day: "2026-12-26", tier: "normais", matchId: "77", match: "Lakers – Suns", kickoff: "2026-12-26T18:00:00Z", market: choice.market, title: choice.title, selection: choice.selection, sport: "basketball", probability: 0.77, odds: 1.3, vivo: true, em: "2026-12-26T19:00:00Z", minuto: "Q2", ao: [62, 55], liga: "NBA", casa_: { nome: "Lakers", logo: null }, fora_: { nome: "Suns", logo: null }, porque: "" } as unknown as LiveTip;
  assert.equal(isTip(tip), true);
  const feed: Feed = { ...EMPTY_FEED, apostas: [tip] }, event = { id: "77", sport: "basketball", leagueKey: "nba", home: "Lakers", away: "Suns", homeScore: "121", awayScore: "104", phase: "post", detail: "Final", start: tip.kickoff } as unknown as MultiSportEvent;
  const now = Date.parse("2026-12-26T21:00:00Z"), after = advanceSports(feed, { events: [event], before: feed, measure: null, now });
  assert.equal(typeof after.apostas[0].won, "boolean");
  assert.equal(after.apostas[0].won, closeSportTip(tip, 121, 104, now).won);
  assert.equal(summaryLines([tip], "2026-12-27", true).length, 0);
  const [line] = summaryLines(after.apostas, "2026-12-27", false);
  assert.equal(line.tipo, "resumo");
  assert.equal(summaryLines(after.apostas, "2026-12-26", false).length, 0);
  assert.equal(summaryLines(after.apostas, "2026-12-26", true).length, 1);
});

test("o ritmo aprende quanto da vantagem se perde e quanto falta decidir", () => {
  const wave = (i: number) => Math.sin(i * 12.9898) * 1.4142, samples = Array.from({ length: 1500 }, (_, i) => { const left = [0.75, 0.5, 0.25][i % 3], lead = ((i * 7) % 31) - 15; return { left, lead, pre: { margin: 0, total: 220 }, sd: { total: 18, margem: 13 }, rest: { margin: -0.3 * lead * left + wave(i) * 13 * Math.sqrt(left), total: 220 * left + wave(i + 5) * 18 * Math.sqrt(left) } }; });
  const rhythm = learnRhythm(samples)!;
  assert.ok(Math.abs(rhythm.volta - 0.3) < 0.08, String(rhythm.volta));
  assert.ok(rhythm.margem[0] > 0.7 && rhythm.margem[0] < 1.3);
  const lead = (r?: typeof rhythm) => livePoints({ margin: 0, total: 220 }, { total: 18, margem: 13 }, [70, 58], 0.4, r).reduce((s, c) => s + (c.h > c.a ? c.p : 0), 0);
  assert.ok(lead(rhythm) < lead());
  assert.equal(learnRhythm(samples.slice(0, 100)), null);
});
test("com a casa à vista, os campeonatos sem odds antes do jogo contam com ela", () => {
  const match = { id: "1", home: "A", away: "B" } as never, prices: Record<string, number> = { "Over 1,5": 1.4, "Under 1,5": 2.8, "1X": 1.2 };
  const price = (_: unknown, market: string) => prices[market] ?? null;
  assert.ok(Math.abs(bookChance(match, "Over 1,5", price)! - 2 / 3) < 1e-9);
  assert.ok(Math.abs(bookChance(match, "1X", price)! - 1 / 1.2 / 1.06) < 1e-9);
  assert.equal(bookChance(match, "12", price), null);
});

test("o resumo do dia separa as habituais das de odd alta", () => {
  const base = { certas: 10, erradas: 3, previstas: 8.6, melhor: null };
  assert.equal(summaryNote(base), "Contávamos com 9.");
  assert.equal(summaryNote({ ...base, altas: { certas: 2, total: 5 } }), "Habituais: 8 em 8. Odd alta: 2 em 5.");
  assert.equal(summaryNote({ ...base, certas: 1, erradas: 0, altas: { certas: 1, total: 1 } }), "Odd alta: 1 em 1.");
});
