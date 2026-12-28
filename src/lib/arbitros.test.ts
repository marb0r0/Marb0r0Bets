import assert from "node:assert/strict";
import test from "node:test";
import { learnReferees, refereeOf, refKey } from "./arbitros.ts";

test("o mesmo árbitro com o nome escrito de formas diferentes", () => {
  assert.equal(refKey("Michael Oliver"), refKey("M. Oliver, England"));
  assert.equal(refKey("João Pinheiro"), "j pinheiro");
  assert.equal(refKey("Oliver"), "");
  assert.equal(refereeOf({ gameInfo: { officials: [{ displayName: "Ana Lima", position: { name: "Assistant Referee" } }, { displayName: "Rui Costa", position: { name: "Referee" } }] } }), "Rui Costa");
  assert.equal(refereeOf({ gameInfo: {} }), "");
});
test("só fica provado quando há mesmo árbitros mais severos", () => {
  let seed = 3; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const cards = (mean: number) => { let n = 0; for (let i = 0; i < 40; i++) if (rnd() < mean / 40) n += 1; return n; };
  const season = (spread: number) => Array.from({ length: 1600 }, (_, i) => { const who = i % 40, f = 1 + spread * (who % 2 ? 1 : -1); return { at: i, arbitro: `R ref${String.fromCharCode(97 + (who % 26))}${who > 25 ? "z" : "y"}`, vistos: cards(4.2 * f), esperados: 4.2 }; });
  assert.equal(learnReferees(season(0.25)).prova, true);
  assert.equal(learnReferees(season(0)).prova, false);
});
