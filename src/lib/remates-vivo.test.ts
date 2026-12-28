import assert from "node:assert/strict";
import test from "node:test";
import { learnShotPace, setShotPace, shotLift, type ShotGame } from "./remates-vivo.ts";

/** Jogos inventados em que quem remata mais também marca mais, ou não. */
function season(n: number, link: boolean): ShotGame[] {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  return Array.from({ length: n }, (_, i) => {
    const golos: Array<[number, 0 | 1]> = [], remates: number[] = [];
    for (const s of [0, 1] as const) { const force = rnd() < 0.5 ? 0.7 : 1.3; for (let m = 1; m <= 90; m++) { if (rnd() < 0.135 * force) remates.push(m * 2 + s); if (rnd() < (1.35 / 90) * (link ? force : 1)) golos.push([m, s]); } }
    return { at: i, prior: [1.35, 1.35], golos, vermelhos: [], remates };
  });
}
test("só entra em uso quando os remates melhoram mesmo a previsão, e nunca com poucos jogos", () => {
  const good = learnShotPace(season(2600, true), true)!, none = learnShotPace(season(2600, false), true)!;
  assert.ok(good.ligado && good.b > 0.3 && good.ganho > good.margem);
  assert.equal(none.ligado, false);
  assert.equal(learnShotPace(season(1000, true), true)!.ligado, false);
  const held = learnShotPace(season(2600, true))!;
  assert.deepEqual([held.pronto, held.ligado], [true, false], "não se liga sozinho");
  try {
    setShotPace(none);
    assert.equal(shotLift(20, 1.35, 60), 1);
    setShotPace(good);
    assert.ok(shotLift(20, 1.35, 60) > 1.1 && shotLift(1, 1.35, 60) < 0.95 && shotLift(undefined, 1.35, 60) === 1 && shotLift(9, 1.35, 10) === 1);
    setShotPace({ ...good, b: 5 });
    assert.equal(shotLift(20, 1.35, 60), 1, "valores estragados não contam");
  } finally { setShotPace(null); }
});
