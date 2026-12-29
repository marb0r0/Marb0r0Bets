import assert from "node:assert/strict";
import test from "node:test";
import { fetchFootballBoardByDateDirect, quietFor, resetQuietForTests } from "./football.ts";

const T0 = Date.parse("2026-12-29T20:00:00Z"), at = (m: number) => new Date(T0 + m * 60_000).toISOString();
test("só descansa quem não tem jogo a decorrer nem quase a começar", () => {
  assert.equal(quietFor([{ phase: "in", kickoff: at(-30) }, { phase: "post", kickoff: at(-200) }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(5) }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(-10) }], T0), 0, "a hora passou e a fonte ainda não o deu como começado");
  assert.equal(quietFor([{ phase: "pre", kickoff: "" }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(60) }, { phase: "post", kickoff: at(-200) }], T0), 300_000);
  assert.equal(quietFor([], T0), 1_200_000);
});
test("o quadro do servidor não volta a pedir campeonatos vazios, e o resto da app continua a pedir tudo", async () => {
  const before = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => { asked += 1; return Response.json({ events: [] }); }) as typeof fetch;
  try {
    resetQuietForTests();
    await fetchFootballBoardByDateDirect("20261229", [], { quiet: true });
    const first = asked;
    const again = await fetchFootballBoardByDateDirect("20261229", [], { quiet: true });
    assert.ok(first > 10 && asked - first <= 2, `${first}, ${asked - first}`);
    assert.equal(again.feedStatus, "empty");
    const mid = asked;
    await fetchFootballBoardByDateDirect("20261229", []);
    assert.ok(asked - mid > 10);
  } finally { globalThis.fetch = before; resetQuietForTests(); }
});
