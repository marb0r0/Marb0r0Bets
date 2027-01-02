import assert from "node:assert/strict";
import test from "node:test";
import { applyManual, groupMissing, isManual, lateGames, manualMultis, mergeManual, missingResults, outcomeFromScore, readScore, type Manual } from "./resultado-manual.ts";
import type { Multi } from "./multiplas.ts";

const NOW = Date.parse("2026-12-29T23:00:00Z"), at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const pick = (matchId: string, title: string, h: number, more = {}) => ({ matchId, title, match: "A – B", kickoff: at(h), ...more });
const by = (chave: string, more: Partial<Manual> = {}): Manual => ({ chave, won: true, em: at(-1), de: "dono", ...more });

test("só fecha o que estava por decidir, e o que não conta sai do registo", () => {
  const list = [pick("1", "X", -5), pick("2", "Y", -5, { won: false }), pick("3", "Z", -5)], manual = [by("1|X", { score: "2–1" }), by("2|Y"), by("3|Z", { won: undefined, nula: true })];
  assert.deepEqual(applyManual(list, manual).map((p) => [p.won, p.nula, p.posto]), [[true, undefined, "dono"], [false, undefined, undefined], [undefined, true, "dono"]] as never);
  assert.equal(applyManual(list, manual, true).length, 2);
  // Um engano do administrador corrige-se; o que veio da fonte habitual não.
  assert.equal(applyManual(applyManual(list, manual), [by("1|X", { won: false })])[0].won, false);
});
test("o administrador vale mais do que a outra fonte, e só entram pedidos válidos", () => {
  assert.equal(mergeManual([by("1|X")], [by("1|X", { won: false, de: "fonte", em: at(0) })])[0].won, true);
  assert.equal(mergeManual([by("1|X", { de: "fonte" })], [by("1|X", { won: false, em: at(-3) })])[0].won, false);
  assert.deepEqual([isManual(by("1|X")), isManual(by("1|X", { nula: true })), isManual({ ...by("1|X"), won: undefined }), isManual(by("1|X", { score: "<b>" })), isManual({ ...by("1|X"), de: "outro" })], [true, false, false, false, false]);
});
test("lista o que falta sem repetir, e a múltipla fecha com a perna posta à mão", () => {
  const list = [pick("1", "X", -5), pick("1", "X", -5), pick("2", "Y", -1), pick("3", "Z", -9), pick("4", "W", -9, { won: true })];
  assert.deepEqual(missingResults(list, NOW).map((m) => m.chave), ["3|Z", "1|X"]);
  const leg = (matchId: string, title: string, won?: boolean) => ({ ...pick(matchId, title, -5), market: "1", probability: 0.8, ...(won === undefined ? {} : { won }) }), multi = { id: "2026-12-29|1", day: "2026-12-29", em: at(-9), pernas: [leg("1", "X"), leg("9", "Q", true)] } as Multi;
  assert.equal(manualMultis([multi], [by("1|X")], NOW)[0].won, true);
  assert.equal(manualMultis([multi], [by("5|X")], NOW)[0], multi);
});

test("uma correção troca um resultado já conhecido, guarda o antigo e pode desfazer-se", () => {
  const list = [pick("1", "X", -5, { won: false, score: "1–0" })];
  assert.equal(applyManual(list, [by("1|X")])[0].won, false, "sem ser correção, o que veio da fonte não muda");
  const fixed = applyManual(list, [by("1|X", { corrige: true, score: "1–1" })]);
  assert.deepEqual(fixed.map((p) => [p.won, p.score, p.posto, p.antes]) as unknown, [[true, "1–1", "dono", { won: false, score: "1–0" }]]);
  assert.deepEqual(applyManual(fixed, [by("1|X", { corrige: true, score: "1–1" })]), fixed, "aplicar outra vez não muda nada");
  assert.deepEqual(applyManual(fixed, [by("1|X", { corrige: true, won: false })]), list, "voltar ao que a fonte deu desfaz a correção");
const own = applyManual([pick("1", "X", -5)], [by("1|X", { won: false, score: "0–1" })]);
  assert.deepEqual(applyManual(own, [by("1|X", { corrige: true })])[0].antes as unknown, { won: false, score: "0–1" }, "também guarda o que o próprio administrador tinha posto");
  assert.equal(isManual(by("1|X", { corrige: true, won: undefined, nula: true })), false, "uma aposta decidida não se tira da conta");
  assert.deepEqual([isManual(by("1|X", { corrige: true })), isManual(by("1|X", { corrige: true, de: "fonte" }))], [true, false]);
});
test("a correção de uma perna volta a fechar a múltipla, e só ela", () => {
  const leg = (matchId: string, won: boolean) => ({ ...pick(matchId, "X", -5), market: "1", probability: 0.8, won, score: "1–0" }), multi = { id: "m", day: "2026-12-29", em: at(-9), pernas: [leg("1", false), leg("2", true)], won: false, fim: at(-2) } as Multi;
  assert.equal(manualMultis([multi], [by("1|X")], NOW)[0], multi);
  const next = manualMultis([multi], [by("1|X", { corrige: true })], NOW)[0];
  assert.deepEqual([next.won, next.fim, next.pernas[0].antes], [true, multi.fim, { won: false, score: "1–0" }] as never);
  assert.equal(manualMultis([next], [by("1|X", { corrige: true })], NOW)[0], next);
});
test("no futebol dos campeonatos abertos avisa-se mais cedo, e nunca com o jogo a decorrer", () => {
  const list = [pick("om-mar-1-x", "X", -2.5), pick("om-mar-1-y", "X", -2), pick("401", "X", -2.5), pick("om-sui-cup-z", "X", -2.5), pick("om-mar-1-w", "X", -2.5, { agora: {} }), pick("b", "X", -3, { sport: "basketball" }), pick("t", "X", -4, { sport: "tennis" }), pick("om-old", "X", -30)];
  assert.deepEqual(lateGames(list, NOW).map((g) => g.matchId), ["om-mar-1-x"]);
});
test("um resultado final fecha todas as apostas do jogo que dependem dele", () => {
  const bet = (matchId: string, title: string, market: string, more: object = {}) => ({ ...pick(matchId, title, -9), match: "Coastal – Mbeya", market, ...more });
  const missing = missingResults([bet("1", "Casa ou empate e menos de 3,5", "1X & Under 3,5"), bet("1", "Mais de 0,5 golos", "Over 0,5"), bet("1", "Casa sem cantos", "cedo · casa · menos · 0", { fonte: "equipas" }), bet("2", "Coastal faz 78 pontos", "Pontos Coastal", { sport: "volleyball", selection: "Coastal faz 78 ou mais pontos" }), bet("3", "Coastal vence", "Vencedor · Coastal", { sport: "basketball" })], NOW);
  const { jogos, soltas } = groupMissing(missing);
  assert.deepEqual(jogos.map((j) => [j.matchId, j.futebol, j.apostas.length]), [["1", true, 2], ["3", false, 1]]);
  assert.deepEqual(soltas.map((m) => m.title).sort(), ["Casa sem cantos", "Coastal faz 78 pontos"], "cantos e pontos de voleibol não se tiram do resultado");
  assert.deepEqual(jogos[0].apostas.map((m) => outcomeFromScore(m, 2, 0)), [true, true]);
  assert.deepEqual(jogos[0].apostas.map((m) => outcomeFromScore(m, 4, 0)), [false, true]);
  assert.deepEqual([outcomeFromScore(jogos[1].apostas[0], 90, 95), outcomeFromScore(jogos[1].apostas[0], 90, 90)], [false, null]);
  assert.deepEqual([readScore(" 2 – 0 "), readScore("2"), readScore("a-b")], [[2, 0], null, null]);
});
