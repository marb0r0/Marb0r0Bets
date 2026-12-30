import assert from "node:assert/strict";
import test from "node:test";
import { applyManual, isManual, manualMultis, mergeManual, missingResults, type Manual } from "./resultado-manual.ts";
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
